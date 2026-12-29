import { test, expect } from '@playwright/test'

// Keep the large allocation opt-in. The default browser test still exercises
// the actual file picker and both responses to the one-file consent dialog.
test('large DXF opens only after confirmation and leaves ordinary file limits intact', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'Desktop DXF load and memory test')
  test.setTimeout(240000)
  const million = process.env.KJDRAW_DESKTOP_MILLION === '1'
  const count = million ? 1000000 : process.env.KJDRAW_DESKTOP_AGENT === '1' ? 250001 : 1
  const expectedCount = count.toLocaleString('en-US') + ' entities'
  // Observe the real chat session in this test only. Keep the SDK,
  // document, session constructor and tool handlers unmodified.
  await page.route('**/apps/playground/agent-chat.js', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace('export function createAgentChat(container, options) {',
      '$&\n  window.currentChatTools = () => tools\n  window.showDesktopProposal = showProposal')
    await route.fulfill({ response, body })
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.workbench')).toHaveAttribute('data-demo-state', 'ready')
  const countLabel = page.locator('#entity-count')
  const before = await countLabel.textContent()
  const choose = (count, name = 'large.dxf') => page.locator('#file-input').evaluate((input, {count, name}) => {
    function fixture() {
      const chunks = ['0\nSECTION\n2\nENTITIES\n']
      const cols = Math.ceil(Math.sqrt(count))
      let batch = ''
      for (let i = 0; i < count; ++i) {
        const x = i % cols * 10, y = Math.floor(i / cols) * 10
        batch += '0\nLINE\n8\n0\n10\n' + x + '\n20\n' + y + '\n11\n' + (x + 6) + '\n21\n' + (y + 3) + '\n'
        if (i % 8192 === 8191) { chunks.push(batch); batch = '' }
      }
      return new Blob([...chunks, batch, '0\nENDSEC\n0\nEOF\n'])
    }

    const small = new Blob(['0\nSECTION\n2\nENTITIES\n', ('999\n' + 'a'.repeat(4096) + '\n').repeat(5120),
      '0\nLINE\n8\n0\n10\n1\n20\n2\n11\n12\n21\n15\n0\nENDSEC\n0\nEOF\n'])
    const transfer = new DataTransfer()
    transfer.items.add(new File([count > 1 ? fixture() : small], name, { type: 'application/dxf' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, {count, name})
  const dialog = page.locator('#app-dialog')
  await choose(1)
  await expect(dialog).toBeVisible()
  await expect(page.locator('#dialog-description')).toContainText('64 MiB')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(countLabel).toHaveText(before)
  await choose(count)
  await expect(dialog).toBeVisible({ timeout: 60000 })
  const started = Date.now()
  await page.locator('#dialog-submit').click()
  await expect(page.locator('#top-file-name')).toHaveText('large.dxf', { timeout: 180000 })
  await expect(countLabel).toHaveText(expectedCount)
  await expect(page.locator('#file-open-error')).toBeHidden()
  console.log(JSON.stringify({ million, count, desktopOpenMs: Date.now() - started }))
  if (million) {
    const result = await page.locator('#canvas').evaluate(async canvas => {
      const frame = () => new Promise(r => requestAnimationFrame(r))
      const rect = canvas.getBoundingClientRect()
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
      canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaY: -Math.log(8) * 1000 }))
      await frame()
      await frame()
      const ctx = canvas.getContext('2d'), clear = ctx.clearRect
      let scenePaints = 0, hits = 0
      ctx.clearRect = function (...args) { scenePaints++; return clear.apply(this, args) }
      const events = []
      const t = await frame()
      for (let i = 0; i <= 120; i++) {
        const start = performance.now()
        canvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse',
          clientX: x + Math.sin(i / 18) * 130, clientY: y + Math.cos(i / 22) * 65 }))
        events.push(performance.now() - start)
        if (document.querySelector('.workbench').dataset.snapMode) hits++
        await frame()
      }
      ctx.clearRect = clear
      return { hits, scenePaints, firstMs: events[0], warmP95: events.slice(1).sort((a,b) => a - b)[113],
        callbacksPerSecond: 121000 / (performance.now() - t) }
    })
    console.log(JSON.stringify(result))
    expect(result.scenePaints).toBe(0)
    expect(result.hits).toBe(121)
    await page.locator('.ribbon-group [data-tool="line"]').first().click()
    for (const value of ['11,15','33,35']) {
      await page.locator('#command-input').fill(value)
      await page.locator('#command-input').press('Enter')
    }
    await expect(countLabel).toHaveText('1,000,001 entities', { timeout: 30000 })
    await page.keyboard.press('Escape')
    await page.locator('#undo').click()
    await expect(countLabel).toHaveText('1,000,000 entities', { timeout: 30000 })
  }
  await page.locator('#ai-assistant-launcher').click()
  await expect(page.locator('#chat-input')).toBeEnabled()
  await expect(page.locator('#chat-send')).toBeEnabled()
  await page.locator('.chat-new').click()
  const report = await page.evaluate(async count => {
    const session = window.currentChatTools()
    const call = async (name, args) => {
      const response = await session.call(name, args)
      if (!response.ok) throw new Error(name + ' failed: ' + JSON.stringify(response.error))
      return response.value
    }
    const started = performance.now()
    const first = await call('cad_read_drawing', {})
    const query = { expectedRevision: first.revision, filters: { types: ['LINE'] },
      offset: count - 1, layerOffset: 0, limit: 1, maxLayers: 0, maxBytes: 4096 }
    const tail = await call('cad_query_drawing', query)
    const readMs = performance.now() - started
    const patterns = await call('cad_read_hatch_patterns', { expectedRevision: first.revision, limit: 1 })
    const stale = await session.call('cad_query_drawing', { ...query, expectedRevision: first.revision + 1 })
    return { firstPageLines: first.pageEntityCounts.LINE, next: first.nextOffset,
      lastPageLines: tail.pageEntityCounts.LINE, lastNext: tail.nextOffset,
      id: tail.entities[0].id, revision: first.revision, units: first.units, lastEnd: tail.entities[0].geometry.end.slice(0, 2),
      lastStart: tail.entities[0].geometry.start.slice(0, 2),
      bytes: new TextEncoder().encode(JSON.stringify(tail)).length, readMs,
      patterns: patterns.patterns.length, staleAccepted: stale.ok }
  }, count)
  console.log(JSON.stringify({ agent: report }))
  const cols = Math.ceil(Math.sqrt(count))
  expect(report).toMatchObject({
    firstPageLines: Math.min(50, count), next: count > 50 ? 50 : null,
    lastPageLines: 1, lastNext: null, patterns: 1, staleAccepted: false,
    lastStart: count === 1 ? [1, 2] : [((count - 1) % cols) * 10, Math.floor((count - 1) / cols) * 10],
  })
  expect(report.bytes).toBeLessThanOrEqual(4096)
  if (process.env.KJDRAW_DESKTOP_EDIT === '1') {
    // Route a real SDK proposal to the host's existing review card without
    // introducing a model transport. Only the host buttons apply and undo it.
    const { id, revision, units, lastStart: start, lastEnd: end } = report
    const moved = point => [point[0] + 5, point[1] - 3]
    const original = [{ id, start, end }]
    const translated = [{ id, start: moved(start), end: moved(end) }]
    const read = expectedRevision => page.evaluate(async ({ id, expectedRevision }) => {
      const response = await window.currentChatTools().call('cad_query_drawing', {
        expectedRevision, filters: { ids: [id] }, offset: 0, layerOffset: 0, limit: 1, maxLayers: 0, maxBytes: 4096,
      })
      if (!response.ok) throw new Error(JSON.stringify(response.error))
      return response.value.entities.map(({ id, geometry }) => ({
        id, start: geometry.start.slice(0, 2), end: geometry.end.slice(0, 2),
      }))
    }, { id, expectedRevision })
    const preview = await page.evaluate(async ({ id, revision, units }) => {
      const started = performance.now()
      const result = await window.currentChatTools().call('cad_propose_move', {
        expectedRevision: revision, units, ids: [id], dx: 5, dy: -3,
      })
      if (!result.ok) throw new Error(JSON.stringify(result.error))
      const proposeMs = performance.now() - started
      window.showDesktopProposal(result.value)
      const extract = ({ id, payload }) => ({ id, start: payload.start.slice(0, 2), end: payload.end.slice(0, 2) })
      const { before, after } = result.value.preview
      return { proposeMs, before: before.map(extract), after: after.map(extract) }
    }, { id, revision, units })
    expect(preview.before).toEqual(original)
    expect(preview.after).toEqual(translated)
    expect(await read(revision)).toEqual(original)
    const status = page.locator('.chat-proposal-state')
    const applying = Date.now()
    await page.getByRole('button', { name: 'Apply changes', exact: true }).click()
    await expect(status).toContainText('Changes applied · REV ' + (revision + 1), { timeout: 60000 })
    const approveUiMs = Date.now() - applying
    expect(await read(revision + 1)).toEqual(translated)
    const undoing = Date.now()
    await page.getByRole('button', { name: 'Undo this change', exact: true }).click()
    await expect(status).toHaveText('Change undone.', { timeout: 60000 })
    const undoUiMs = Date.now() - undoing
    expect(await read(revision + 2)).toEqual(original)
    await expect(countLabel).toHaveText(expectedCount)
    console.log(JSON.stringify({ agentMove: { count, proposeMs: preview.proposeMs, approveUiMs, undoUiMs } }))
  }
  await page.locator('#ai-chat-hide').click()
  await choose(1, 'large.kjd')
  await expect(page.locator('#file-open-error')).toBeVisible()
  await expect(page.locator('#file-open-error')).toContainText('20 MiB')
  await expect(dialog).toBeHidden()
  await expect(countLabel).toHaveText(expectedCount)
  // A failed file selection must not damage the session. A successful one
  // must point the same chat UI to the replacement document.
  await page.locator('#file-input').setInputFiles({
    name: 'replacement.dxf', mimeType: 'application/dxf',
    buffer: Buffer.from('0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n91\n20\n92\n11\n95\n21\n98\n0\nENDSEC\n0\nEOF\n'),
  })
  await expect(page.locator('#top-file-name')).toHaveText('replacement.dxf')
  await expect(page.locator('#chat-input')).toBeEnabled()
  expect(await page.evaluate(async () => {
    const result = await window.currentChatTools().call('cad_read_drawing', {})
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    return result.value.entities.map(item => item.geometry.start.slice(0, 2))
  })).toEqual([[91, 92]])
  expect(errors).toEqual([])
})
