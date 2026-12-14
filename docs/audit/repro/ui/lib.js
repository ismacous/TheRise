const { chromium } = require('playwright');
const OUT = 'audit-out/ui';
async function launch(opts = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: 'fr-FR', ...opts,
  });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('dialog', async (d) => { logs.push(`[native-dialog ${d.type()}] ${d.message()}`); await d.accept(); });
  return { browser, context, page, logs };
}
async function shot(page, name) { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name); }
async function tapSel(page, sel) {
  let box = null;
  for (let i = 0; i < 10 && !box; i++) { box = await page.locator(sel).first().boundingBox({ timeout: 2000 }).catch(() => null); if (!box) await page.waitForTimeout(100); }
  if (!box) throw new Error('no box ' + sel);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
module.exports = { launch, shot, tapSel, OUT };
