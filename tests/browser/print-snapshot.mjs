// A real window.print() can keep the native Chromium dialog active even
// after beforeprint fires. CDP cannot start a second job on that page.
// Preserve the real print dispatch assertions and render the same static
// print document in a separate page only when Chromium reports this race.
export async function printSnapshotPdf(popup, options) {
  try {
    return await popup.pdf(options)
  } catch (error) {
    if (!error.message.includes('Page.printToPDF): Page is already being printed')) throw error
  }
  const html = await popup.content()
  const copy = await popup.context().newPage()
  try {
    await copy.setContent(html)
    await copy.evaluate(() => document.fonts.ready.then(() => true))
    return await copy.pdf(options)
  } finally {
    await copy.close()
  }
}
