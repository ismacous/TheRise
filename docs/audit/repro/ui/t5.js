const { start, tapText, shot, tapSel, placeViaUi, GRID } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  // Savoir before any university
  await tapText(page, '.dock-btn', 'Savoir'); await page.waitForTimeout(500);
  await shot(page, '10-savoir-no-university');
  await page.mouse.wheel(0, 0);
  await page.evaluate(() => document.querySelector('.sheet-body').scrollTop = 600); await page.waitForTimeout(700);
  await shot(page, '11-savoir-scrolled');
  await tapSel(page, '.sheet-close'); await page.waitForTimeout(300);
  await tapText(page, '.dock-btn', 'Commerce'); await page.waitForTimeout(500);
  await shot(page, '12-commerce-locked');
  await tapText(page, '.dock-btn', 'Villageois').catch(e => console.log('dock hidden by sheet?', e.message));
  await page.waitForTimeout(500);
  console.log('after tapping Villageois while Commerce open:', await page.evaluate(() => window.game.openSheetId));
  await page.evaluate(() => window.game.closeSheet());
  await tapText(page, '.dock-btn', 'Villageois'); await page.waitForTimeout(500);
  await shot(page, '13-villageois');
  // tap a villager row
  await tapSel(page, '.villager-row'); await page.waitForTimeout(700);
  await shot(page, '14-villager-sheet');
  // tap empty ground to deselect
  await page.touchscreen.tap(206, 300); await page.waitForTimeout(700);
  console.log('after ground tap', await page.evaluate(() => [window.game.openSheetId, window.game.selectedVillagerId, document.querySelector('.sheet-body').textContent.slice(0,80)]));
  await shot(page, '15-villager-after-ground-tap');
  await page.evaluate(() => window.game.closeSheet());
  await tapText(page, '.dock-btn', 'Village'); await page.waitForTimeout(500);
  await shot(page, '16-village');
  await page.evaluate(() => document.querySelector('.sheet-body').scrollTop = 700); await page.waitForTimeout(700);
  await shot(page, '17-village-scrolled');
  await page.evaluate(() => document.querySelector('.sheet-body').scrollTop = 5000); await page.waitForTimeout(700);
  await shot(page, '18-village-bottom');
  await tapText(page, '.btn', 'Options et sauvegarde'); await page.waitForTimeout(500);
  await shot(page, '19-options');
  await tapText(page, '.btn', 'Économie').catch(()=>{});
  await page.evaluate(() => window.game.openSheet('economy')); await page.waitForTimeout(600);
  await shot(page, '20-economie');
  await page.evaluate(() => window.game.closeSheet());
  await tapSel(page, '.res-gauge'); await page.waitForTimeout(500);
  await shot(page, '21-ressources');
  // tap a gold vital -> economy
  await page.evaluate(() => window.game.closeSheet());
  await tapSel(page, '.vital[data-k="gold"]'); await page.waitForTimeout(500);
  console.log('gold vital opens', await page.evaluate(() => window.game.openSheetId));
  await page.evaluate(() => window.game.closeSheet());
  await tapSel(page, '.map-button'); await page.waitForTimeout(600);
  await shot(page, '22-carte');
  await tapSel(page, '.map-overlay .sheet-close'); await page.waitForTimeout(400);
  // town hall panel
  const th = await page.evaluate(() => window.game.world.buildingList.find(b => b.def==='town_hall').id);
  await page.evaluate((id) => window.game.selectBuilding(id), th); await page.waitForTimeout(600);
  await shot(page, '23-hotel-de-ville');
  // warehouse panel
  const sh = await page.evaluate(() => window.game.world.buildingList.find(b => b.def==='storehouse').id);
  await page.evaluate((id) => window.game.selectBuilding(id), sh); await page.waitForTimeout(600);
  await shot(page, '24-entrepot');
  await page.evaluate(() => document.querySelector('.sheet-body').scrollTop = 5000); await page.waitForTimeout(700);
  await shot(page, '25-entrepot-tri');
  // ruined shack
  const ru = await page.evaluate(() => window.game.world.buildingList.find(b => b.state==='ruined').id);
  await page.evaluate((id) => window.game.selectBuilding(id), ru); await page.waitForTimeout(600);
  await shot(page, '26-ruine');
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
