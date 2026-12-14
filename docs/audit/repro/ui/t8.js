const { start, shot, tapSel, tapText, GRID } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  await tapSel(page, '.dock-btn[data-sheet="research"]'); await page.waitForTimeout(500);
  await tapText(page, '.btn', 'Construire une université'); await page.waitForTimeout(500);
  let ok = false;
  for (const [x,y] of GRID) { await page.touchscreen.tap(x,y); await page.waitForTimeout(150); const i = await page.evaluate(() => window.game.placementInfo); if (i && i.valid) { ok = true; break; } }
  console.log('valid spot', ok);
  await shot(page, '29-univ-placement');
  await tapText(page, '.build-banner .btn', 'Construire ici'); await page.waitForTimeout(500);
  const id = await page.evaluate(() => window.game.selectedBuildingId);
  await shot(page, '30-univ-chantier');
  console.log('univ', id, await page.evaluate((id) => { const b = window.game.world.buildings.get(id); return [b.def, b.state, JSON.stringify(b.delivered)]; }, id));
  await page.evaluate(() => window.game.setSpeed(4));
  const t0 = Date.now();
  try { await page.waitForFunction((id) => window.game.world.buildings.get(id)?.state === 'active', id, { timeout: 240000, polling: 1000 }); } catch (e) { console.log('not built in time', await page.evaluate((id) => { const b = window.game.world.buildings.get(id); return [b.state, JSON.stringify(b.delivered), b.buildProgress]; }, id)); }
  console.log('built after real s', (Date.now()-t0)/1000);
  await page.evaluate(() => window.game.setSpeed(1));
  await page.evaluate((id) => window.game.selectBuilding(id), id); await page.waitForTimeout(600);
  await shot(page, '31-univ-panel');
  await tapSel(page, '.slot.empty'); await page.waitForTimeout(400);
  await tapSel(page, '.slot.empty'); await page.waitForTimeout(400);
  await page.evaluate(() => window.game.openSheet('research')); await page.waitForTimeout(600);
  await shot(page, '32-savoir-ready');
  console.log('gold', await page.evaluate(() => window.game.world.treasury));
  await tapText(page, '.res-card .btn', 'Étudier'); await page.waitForTimeout(700);
  await shot(page, '33-savoir-active');
  console.log('active', await page.evaluate(() => [window.game.world.research.active, window.game.world.research.queue]));
  // queue another
  await tapText(page, '.res-card .btn', "Mettre en file"); await page.waitForTimeout(700);
  console.log('queue', await page.evaluate(() => [window.game.world.research.active, window.game.world.research.queue, window.game.world.treasury]));
  await shot(page, '34-savoir-queue');
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
