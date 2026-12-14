const { start, shot, tapSel, tapText } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  await page.evaluate(() => window.game.openSheet('settings')); await page.waitForTimeout(500);
  await tapText(page, '.btn', 'Charger'); await page.waitForTimeout(800);
  console.log('toasts after Charger w/o save:', await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent)));
  await tapText(page, '.btn', 'Sauvegarder'); await page.waitForTimeout(800);
  await shot(page, '35-sauvegarde-toast');
  console.log('toasts after save:', await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent)));
  // keyboard pause before load
  await page.keyboard.press('Space'); await page.waitForTimeout(200);
  console.log('speed after Space (before load):', await page.evaluate(() => window.game.speed));
  await page.keyboard.press('Space'); await page.waitForTimeout(200);
  await page.evaluate(() => window.game.openSheet('settings')); await page.waitForTimeout(400);
  await tapText(page, '.btn', 'Charger'); await page.waitForTimeout(2500);
  console.log('after load: sheet', await page.evaluate(() => [window.game.openSheetId, window.game.world.villageName]));
  await shot(page, '36-apres-chargement');
  await page.keyboard.press('Space'); await page.waitForTimeout(200);
  console.log('speed after Space (after 1 load):', await page.evaluate(() => window.game.speed));
  await page.evaluate(() => window.game.openSheet('settings')); await page.waitForTimeout(400);
  await tapText(page, '.btn', 'Charger'); await page.waitForTimeout(2500);
  await page.keyboard.press('Space'); await page.waitForTimeout(200);
  console.log('speed after Space (after 2 loads):', await page.evaluate(() => window.game.speed));
  await page.keyboard.press('r'); 
  // count handleTap calls per tap
  await page.evaluate(() => { const g = window.game; g.__taps = 0; const orig = g.handleTap.bind(g); g.handleTap = (x, y) => { g.__taps++; return orig(x, y); }; });
  await page.touchscreen.tap(200, 400); await page.waitForTimeout(300);
  console.log('handleTap calls for one tap after 2 loads:', await page.evaluate(() => window.game.__taps));
  // Nouvelle vallée -> native confirm?
  await page.evaluate(() => window.game.openSheet('settings')); await page.waitForTimeout(400);
  await tapText(page, '.btn', 'Nouvelle vallée'); await page.waitForTimeout(2500);
  await shot(page, '37-nouvelle-vallee');
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
