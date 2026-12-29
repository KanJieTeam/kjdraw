import { test, expect } from '@playwright/test'

test('a large drawing can start and reset chat without scanning the pattern catalog or reusing a session', async ({ page }) => {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  await page.evaluate(async () => {
    const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
    const { createAgentChat } = await import('/apps/playground/agent-chat.js')
    const sdk = createKJDrawSDK()
    const small = sdk.createDocument({ documentId: 'normal', units: 'millimeter' })
    const large = sdk.createDocument({ documentId: 'large', units: 'meter' })
    const host = document.createElement('section')
    document.body.replaceChildren(host)

    await large.transact('Existing line', tx => tx.createEntity('LINE', { start: [0, 0, 0], end: [10, 0, 0] }))
    const state = window.budget = { small, large, current: small, locale: 'en' }
    large.snapshot = () => { throw new Error('Unexpected full snapshot') }
    large.listEntities = () => { throw new Error('Unexpected entity scan at session start') }
    state.chat = createAgentChat(host, {
      locale: () => state.locale, getContext: () => ({ sdk, document: state.current }),
      getSelected: () => [], onPreview() {}, onBeforeRun() { throw new Error('Unexpected model call') },
    })
  })
  const input = page.locator('#chat-input')
  const warning = page.locator('#chat-messages [role=status]')
  await expect(input).toBeEnabled()
  await input.fill('prior drawing')
  await page.evaluate(() => {
    budget.current = budget.large
    budget.chat.syncContext()
    budget.chat.syncContext()
  })
  await expect(warning).toHaveCount(0)
  await expect(input).toHaveValue('')
  for (const selector of ['#chat-input', '#chat-send', '.chat-new', '#chat-attach-data']) {
    await expect(page.locator(selector)).toBeEnabled()
  }
  await input.fill('new drawing')
  await page.locator('.chat-new').click()
  await expect(input).toHaveValue('')
  await expect(input).toBeEnabled()
  expect(await page.evaluate(() => {
    budget.locale = 'zh'
    document.dispatchEvent(new Event('kjdraw:language'))
    return [budget.large.revision, budget.small.revision, budget.chat.preview]
  })).toEqual([1, 0, null])
  await expect(page.locator('#chat-send')).toBeEnabled()
  await input.fill('large drawing')
  await page.evaluate(() => { budget.current = budget.small; budget.chat.syncContext() })
  await expect(input).toHaveValue('')
  await expect(input).toBeEnabled()
  await page.evaluate(() => budget.chat.destroy())
})
