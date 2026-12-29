import { test, expect } from '@playwright/test'

test('a catalog refusal disables only this drawing’s Agent and never reuses an earlier session', async ({ page }) => {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  await page.evaluate(async () => {
    const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
    const { createAgentChat } = await import('/apps/playground/agent-chat.js')
    const sdk = createKJDrawSDK()
    const small = sdk.createDocument({ documentId: 'normal', units: 'millimeter' })
    const large = sdk.createDocument({ documentId: 'large', units: 'meter' })
    const host = document.createElement('section')
    document.body.replaceChildren(host)

    // Exercise the real session constructor and catalog guard, without
    // materializing 250k entities in each browser during UI regression.
    const list = large.listEntities.bind(large)
    const state = window.budget = { small, large, current: small, locale: 'en', count: 250001, checks: 0 }
    large.listEntities = filter => {
      if (filter) return list(filter)
      state.checks++
      return new Array(state.count)
    }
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
  await expect(warning).toContainText('Agent unavailable for this drawing')
  await expect(input).toHaveValue('')
  for (const selector of ['#chat-input', '#chat-send', '.chat-new', '#chat-attach-data', '#chat-task-run']) {
    await expect(page.locator(selector)).toBeDisabled()
  }
  expect(await page.evaluate(async () => {
    const { large, chat } = budget
    await large.transact('Manual line', tx => tx.createEntity('LINE', { start: [0, 0, 0], end: [10, 0, 0] }))
    chat.syncContext()
    budget.locale = 'zh'
    document.dispatchEvent(new Event('kjdraw:language'))
    return { lines: large.listEntities({ type: 'LINE' }).length, revision: large.revision,
      oldRevision: budget.small.revision, preview: chat.preview, checks: budget.checks }
  })).toEqual({ lines: 1, revision: 1, oldRevision: 0, preview: null, checks: 1 })
  await expect(warning).toContainText('仍可手动编辑')
  await expect(page.locator('#chat-send')).toBeDisabled()

  await page.evaluate(() => { budget.current = budget.small; budget.chat.syncContext() })
  await expect(warning).toHaveCount(0)
  await expect(input).toBeEnabled()
  await expect(page.locator('#chat-send')).toBeEnabled()
  await page.locator('.chat-new').click()
  await expect(input).toBeEnabled()
  await page.evaluate(() => {
    budget.count = 250000
    budget.current = budget.large
    budget.chat.syncContext()
  })
  await expect(input).toBeEnabled()
  await expect(warning).toHaveCount(0)
  await page.evaluate(() => {
    budget.count++
    document.querySelector('.chat-new').click()
  })
  await expect(warning).toContainText('Agent 暂不可用')
  await expect(input).toBeDisabled()
  expect(await page.evaluate(() => {
    budget.current = budget.small
    budget.chat.syncContext()
    budget.current = budget.large
    budget.large.listEntities = () => { throw new Error('Unrelated drawing failure') }
    try { budget.chat.syncContext() }
    catch (error) { return error.message }
    finally { budget.chat.destroy() }
  })).toBe('Unrelated drawing failure')
})
