import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createKJDrawSDK } from '../packages/kjdraw-sdk/src/sdk.js'

const root = new URL('../', import.meta.url)
const folder = 'docs/media/fixture-plate/'
const bytes = file => readFile(new URL(folder + file, root))
const recordings = JSON.parse(await bytes('recordings.json'))

for (const [lang, readme, page, count, title] of [
  ['en', 'README.md', 'index.html', 106, 'Workbench Fixture'],
  ['zh', 'README.zh-CN.md', 'zh.html', 84, '工作台定位板'],
]) {
  const recording = recordings.sessions[lang]
  test(lang + ' README links one recorded highlight to its localized footage and downloads', async () => {
    const markdown = await readFile(new URL(readme, root), 'utf8')
    const lead = markdown.split('\n## ')[0]
    assert.doesNotMatch(lead, /\*\*v\d+\.\d+\*\*/)
    const links = [...lead.matchAll(/<a href="([^"]+)">\s*<img src="([^"]+\.gif)"/g)]
    assert.equal(links.length, 1)
    assert.equal(links[0][1], 'https://kanjieteam.github.io/kjdraw/' + folder + (lang === 'zh' ? page : ''))
    assert.equal(links[0][2], folder + lang + '.gif')
    const html = (await bytes(page)).toString()
    for (const prompt of recording.prompts) assert.ok(html.includes(prompt))
    assert.ok(lead.includes(recording.prompts[0]))
    assert.ok(html.includes('src="' + lang + '.webm" type="video/webm"'))
    assert.equal(Object.keys(recording.sha256).length, 4)
    for (const suffix of ['.gif', '.webm', '-restored.dxf', '-created.dxf']) {
      const name = lang + suffix
      const data = await bytes(name)
      assert.equal(createHash('sha256').update(data).digest('hex'), recording.sha256[name], name)
      if (suffix === '.gif') {
        assert.equal(data.subarray(0, 6).toString(), 'GIF89a')
        assert.deepEqual([data.readUInt16LE(6), data.readUInt16LE(8)], [1240, 616])
        assert.ok(data.includes('NETSCAPE2.0'))
      } else assert.ok(html.includes('download href="' + name + '"'))
    }
    assert.equal(recording.sha256BeforeUndo, recording.sha256[lang + '-restored.dxf'])
  })

  test(lang + ' DXFs reopen with eight native dimensions and exactly one revised title', async () => {
    const sdk = createKJDrawSDK()
    const states = []
    try {
      for (const stage of ['created', 'restored']) {
        const doc = await sdk.readDocument((await bytes(lang + '-' + stage + '.dxf')).toString(), { format: 'DXF' })
        assert.equal(doc.validate().valid, true)
        const model = doc.listEntities({ ownerId: doc.spaces.modelSpaceId })
        assert.equal(model.length, count)
        assert.equal(model.filter(e => e.type === 'DIMENSION').length, 8)
        assert.equal(model.filter(e => e.type === 'CIRCLE').length, recording[stage].types.CIRCLE)
        assert.equal(recording[stage].errors + recording[stage].repairs, 0)
        const titles = model.filter(e => e.type === 'TEXT' && e.payload.text === title)
        assert.equal(titles.length, stage === 'restored' ? 1 : 0)
        states.push(model.map(e => [e.type, e.payload.text]))
      }
      assert.equal(states[0].filter((e, i) => e[1] !== states[1][i][1]).length, 1)
    } finally {
      for (const id of [...sdk.documents.keys()]) sdk.closeDocument(id)
    }
  })
}
