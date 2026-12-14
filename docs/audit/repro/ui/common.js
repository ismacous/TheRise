const { launch, shot, tapSel } = require('./lib');
async function start(opts, { seed = true, found = true } = {}) {
  const ctx = await launch(opts);
  const { page } = ctx;
  if (seed) await page.addInitScript(() => {
    const real = Date.now.bind(Date);
    Date.now = () => (window.__seedUsed ? real() : (window.__seedUsed = true, 1700000000000));
  });
  await page.goto('http://127.0.0.1:4175/');
  await page.waitForFunction(() => window.theRise && document.querySelector('.dialog-input'), null, { timeout: 60000 });
  await page.waitForTimeout(400);
  if (found) { await tapSel(page, '.dialog .btn.primary'); await page.waitForTimeout(500); }
  return ctx;
}
async function tapText(page, sel, text) {
  const loc = page.locator(sel, { hasText: text }).first();
  let box = null;
  for (let i = 0; i < 10 && !box; i++) { box = await loc.boundingBox({ timeout: 2000 }).catch(() => null); if (!box) await page.waitForTimeout(100); }
  if (!box) throw new Error('no box ' + sel + ' ' + text);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}
async function placeViaUi(page, cardText, candidates) {
  await tapText(page, '.dock-btn', 'Bâtir');
  await page.waitForTimeout(300);
  await tapText(page, '.card', cardText);
  await page.waitForTimeout(400);
  for (const [x, y] of candidates) {
    await page.touchscreen.tap(x, y); await page.waitForTimeout(250);
    const info = await page.evaluate(() => window.game.placementInfo);
    if (info && info.valid) { await tapText(page, '.build-banner .btn', 'Construire ici'); await page.waitForTimeout(300); return page.evaluate(() => window.game.selectedBuildingId); }
  }
  throw new Error('no valid spot for ' + cardText);
}
const GRID = []; for (let y = 260; y < 760; y += 45) for (let x = 40; x < 400; x += 45) GRID.push([x, y]);
module.exports = { start, tapText, shot, tapSel, placeViaUi, GRID };
