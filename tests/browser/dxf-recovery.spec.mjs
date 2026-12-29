import { test, expect } from '@playwright/test'

test('a Worker import keeps the recovery source private and saves only after confirmation', async ({ page }) => {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  const result = await page.evaluate(async () => {
    const { createKJDrawEditor } = await import('/packages/kjdraw-sdk/src/index.js')
    const host = document.createElement('div')
    host.style.cssText = 'height:640px;width:1100px'
    document.body.replaceChildren(host)
    const editor = createKJDrawEditor(host, { document: 'blank' })
    await editor.ready
    const raw = [0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1032',0,'ENDSEC',0,'SECTION',2,'ENTITIES',
      0,'LINE',5,'A1',102,'{ACAD_REACTORS',330,'FADE',102,'}',100,'AcDbEntity',8,'0',100,'AcDbLine',
      10,10,20,20,30,0,11,30,21,40,31,0,0,'ENDSEC',0,'EOF',''].join('\r\n')
    const doc = await editor.open(new File([raw], 'broken.dxf'), { dxfWorker: true })
    const wb = editor.workbench
    await wb.sdk.executeCommand('MOVE', { ids: [doc.listEntities()[0].id], dx: 2, dy: 3 }, { document: doc })
    const button = wb.root.querySelector('[data-action="save-dxf"]')
    const downloads = [], prompts = []
    const create = URL.createObjectURL.bind(URL)
    const blobs = new Map()
    URL.createObjectURL = data => {
      const url = create(data)
      blobs.set(url, data)
      return url
    }
    HTMLAnchorElement.prototype.click = function () { downloads.push([this.download, blobs.get(this.href)]) }
    window.confirm = message => { prompts.push(message); return prompts.length > 1 }
    button.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    const cancelled = downloads.length === 0
    button.click()
    for (let i = 0; i < 100 && !downloads.length; i++) await new Promise(resolve => setTimeout(resolve, 20))
    const text = await downloads[0]?.[1]?.text()
    editor.dispose()
    return { cancelled, prompts, count: downloads.length, name: downloads[0]?.[0], text }
  })
  expect(result.cancelled).toBe(true)
  expect(result.prompts).toHaveLength(2)
  expect(result.prompts[0]).toContain('missing references')
  expect(result.count).toBe(1)
  expect(result.name).toBe('broken-recovered.dxf')
  expect(result.text).toContain('330\r\nFADE')
  expect(result.text).toContain('10\r\n12\r\n20\r\n23\r\n30\r\n0\r\n11\r\n32\r\n21\r\n43')
})
