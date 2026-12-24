// Explicit, billable integration test. No file inputs other than the public
// fixture, Skill instructions and the bundled KJCore artifact. No raw logs.
import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual as same } from 'node:util'
import {
  KJAgentToolSession, KJDocument, createDXFFileAdapter, createKJCoreDocumentAuthority,
  createKJDrawSDK, createKJModelAdapter, readPlate, registerPlateAgent, runKJAgentTask,
} from '../packages/kjdraw-sdk/src/index.js'

const tools = ['cad_read_drawing', 'cad_read_plate', 'cad_propose_plate']
const reviewer = 'synthetic-plate-allowlist'
const instructions = [
  '请在原点 [0,0] 创建 A1 安装板，宽 200、高 120，2 行 3 列，孔径 10，边距 20，单位毫米。请明确传入原点。',
  '将 A1 的 2 号孔中心移至绝对坐标 (110, 28) 毫米，其余保持不变。',
  '仅将 A1 板宽改为 250 毫米，保留手动调整的孔位。',
  '在 A1 坐标表中，将 3 号孔的数据行改为 X=205，Y=21 毫米。请使用表格编辑操作。',
  '将 A1 的 1 号和 4 号孔的直径改成 14 毫米，保留其他孔径。',
]
const state = { stage: 'configuration', round: 0, requests: 0, responses: 0, httpStatus: null }
const report = data => console.log(JSON.stringify(data))
function check(value) { if (!value) throw new Error('Check failed') }

async function live() {
  const key = process.env.DEEPSEEK_API_KEY?.trim()
  const modelName = process.env.DEEPSEEK_MODEL ?? 'deepseek-flash'
  const endpoint = new URL(process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com')
  check(key && /^deepseek-[A-Za-z0-9._-]{1,64}$/.test(modelName) && !modelName.includes(key))
  check(endpoint.protocol === 'https:' && !endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash)
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '')
  if (!endpoint.pathname.endsWith('/chat/completions')) endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/chat/completions'

  const file = path => readFile(new URL('../' + path, import.meta.url))
  const operations = JSON.parse(await file('skills/kjdraw-mounting-plate/assets/operations.json'))
  const skill = (await file('skills/kjdraw-mounting-plate/SKILL.md')).toString('utf8')
  const { instance } = await WebAssembly.instantiate(await file('web/public/kjcore/kjcore.wasm'), {})
  const sdk = createKJDrawSDK({ documentAuthority: createKJCoreDocumentAuthority(instance) })
  const unregister = registerPlateAgent(sdk)
  const doc = sdk.createDocument({ units: 'millimeter' })
  const session = new KJAgentToolSession(sdk, doc)
  check(doc.hasAuthoritativeBackend && operations.length === instructions.length)
  const model = createKJModelAdapter({
    protocol: 'chat-completions', model: modelName, maxOutputTokens: 1024,
    chatRequestExtensions: { thinking: { type: 'disabled' } },
    async request({ body, signal }) {
      state.stage = 'transport'
      state.httpStatus = null
      state.requests++
      const response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
      })
      state.httpStatus = response.status
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('HTTP error')
      }
      const chunks = []
      let size = 0
      for await (const chunk of response.body) {
        size += chunk.byteLength
        check(size <= 2 ** 20)
        chunks.push(chunk)
      }
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      check(typeof value.id === 'string' && value.id.length > 0 && typeof value.model === 'string')
      state.responses++
      state.stage = 'model-tools'
      return value
    },
  })
  report({ phase: 'start', requestedModel: modelName, officialEndpoint: endpoint.origin === 'https://api.deepseek.com',
    synthetic: true, review: 'automated exact-operation allowlist', authority: 'Rust/WASM' })
  try {
    for (const [i, instruction] of instructions.entries()) {
      state.round = i + 1
      const before = doc.serialize()
      const previousResponses = state.responses
      const run = await runKJAgentTask({
        session, model, toolNames: tools, expectReadEvidence: true, expectProposal: true,
        maxTurns: 6, maxToolCalls: 7, maxRepairAttempts: 2, timeoutMs: 120000,
        prompt: skill + '\n\nUse one tool per turn in the prescribed order. The drawing and the plate read return all facts needed for this edit.\n' + instruction,
      })
      const successful = run.outputs.filter(output => output.result.ok)
      const names = successful.map(output => output.name)
      const read = names.indexOf(tools[0]), plate = names.indexOf(tools[1]), proposal = names.indexOf(tools[2])
      report({ phase: 'run', ...state, status: run.status, turns: run.turns, failedToolCalls: run.failedToolCalls,
        tokens: run.measurements.totals.totalTokens, ms: Math.round(run.measurements.runWallMs),
        read: read >= 0, plate: plate >= 0, proposed: proposal >= 0 })
      let reviewed = false
      try {
        check(run.status === 'awaiting-approval' && run.proposalIds.length === 1 && state.responses > previousResponses)
        state.stage = 'host-review'
        check(read >= 0 && plate > read && proposal > plate && doc.serialize() === before)
        const plan = successful[proposal].result.value
        check(plan.planId === run.proposalIds[0] && plan.command === 'PLATEEDIT' && plan.status === 'awaiting-host-approval')
        check(plan.expectedRevision === i && plan.units === 'millimeter' && plan.preview.after.length > 0)
        check(same(plan.arguments.plateOperation, operations[i]))
        check(plan.engineeringEvidence.verification.checkedHoles === 6 && plan.engineeringEvidence.verification.warningCount === 0)
        state.stage = 'approval'
        reviewed = true
        const receipt = await session.approve(plan.planId, reviewer)
        if (!receipt.ok) {
          const reason = receipt.error.message
          state.stage = reason.includes('fingerprint') || reason.includes('differs from the reviewed plate') ? 'fingerprint'
            : reason.includes('differs from the reviewed preview') ? 'geometry-preview'
            : reason.includes('do not match') ? 'approval-arguments'
            : reason.includes('verification') ? 'approval-verification'
            : reason.includes('registered session') ? 'approval-registration'
            : reason.includes('revision') ? 'approval-revision'
            : 'approval-execute'
          state.committed = doc.revision === i + 1
          check(false)
        }
        state.stage = 'approval-receipt'
        check(receipt.value.status === 'committed' && doc.revision === i + 1)
        state.stage = 'approval-evidence'
        check(same(receipt.value.engineeringEvidence, plan.engineeringEvidence))
      } finally {
        if (!reviewed) for (const id of run.proposalIds) session.reject(id, reviewer)
      }
      state.stage = 'kjd'
      const plateState = readPlate(KJDocument.open(doc.serialize()), 'A1')
      check(same(plateState, readPlate(doc, 'A1')))
      const grid = i < 2 ? [20, 100, 180] : [20, 125, 230]
      const expected = Array.from({ length: 6 }, (_, index) => [
        ...(index === 1 && i >= 1 ? [110, 28] : index === 2 && i >= 3 ? [205, 21] : [grid[index % 3], index < 3 ? 20 : 100]),
        i === 4 && (index === 0 || index === 3) ? 14 : 10,
      ])
      check(same(plateState.holes.map(hole => [hole.x, hole.y, hole.diameter]), expected))
      check(same(plateState.quantities.map(q => [q.diameter, q.count]), i === 4 ? [[10, 4], [14, 2]] : [[10, 6]]))
      state.stage = 'dxf'
      const adapter = createDXFFileAdapter()
      const drawing = await adapter.read(await adapter.write(doc, { version: '2018' }))
      const circles = drawing.listEntities({ type: 'CIRCLE' }).map(({ payload }) => [...payload.center.slice(0, 2), payload.radius * 2])
      check(same(circles.sort(), expected.sort()))
      const measurements = drawing.listEntities({ type: 'DIMENSION' }).map(entity => entity.payload.measurement)
      check(same(measurements.sort(), [120, i < 2 ? 200 : 250]))
      const labels = document => document.listEntities({ type: 'TEXT' }).map(entity => entity.payload.text).sort()
      // DXF also includes each dimension's display text in its graphics block.
      check(same(labels(drawing), [...labels(doc), ...measurements.map(String)].sort()))
      report({ phase: 'verified', round: state.round, revision: doc.revision, kjd: true, dxfCircles: circles.length,
        dxfDimensions: measurements.length, dxfText: labels(drawing).length })
    }
    report({ ok: true, rounds: state.round, requests: state.requests, responses: state.responses, approved: doc.revision })
  } finally {
    unregister()
    doc.unbindAuthority()
  }
}

if (process.argv.length === 3 && process.argv[2] === '--run') {
  try { await live() } catch {
    report({ ok: false, ...state })
    process.exitCode = 1
  }
} else {
  report({ requests: 0, usage: 'Set DEEPSEEK_API_KEY in the process environment. Only --run enables five billable rounds. Optional DEEPSEEK_MODEL and DEEPSEEK_BASE_URL.' })
  if (process.argv.length > 2) process.exitCode = 1
}
