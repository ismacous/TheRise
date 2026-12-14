const { start, shot } = require('./common');
(async () => {
  const { browser, page } = await start();
  const info = await page.evaluate(() => {
    const w = window.game.world;
    const th = w.buildingList.find(b => b.def==='town_hall');
    const sh = w.buildingList.find(b => b.def==='storehouse');
    // staff everyone
    while (w.assignWorker(th.id)) {} while (w.assignWorker(sh.id)) {}
    let site = null;
    for (let r = 5; r < 40 && !site; r++) for (let dx = -r; dx <= r && !site; dx++) { const x = th.x+dx, y = th.y-r; if (w.canPlace('sawmill', x, y, 0).ok) site = w.place('sawmill', x, y, 0); }
    // also assign remaining villagers to a camp
    let camp = null;
    for (let r = 8; r < 40 && !camp; r++) for (let dx = -r; dx <= r && !camp; dx++) { const x = th.x+dx, y = th.y+r; if (w.canPlace('woodcutter_camp', x, y, 0).ok) { camp = w.place('woodcutter_camp', x, y, 0); } }
    if (camp) { camp.state = 'active'; while (w.assignWorker(camp.id)) {} }
    for (let r = 10; r < 60; r++) for (let dx = -r; dx <= r; dx++) { if (!w.villagers.some(v => v.workId === 0 && v.profession !== 'child')) break; const x = th.x+dx, y = th.y+r; if (w.canPlace('gatherer_hut', x, y, 0).ok) { const g = w.place('gatherer_hut', x, y, 0); if (g) { g.state = 'active'; while (w.assignWorker(g.id)) {} } } }
    const idle = w.villagers.filter(v => v.workId === 0 && v.profession !== 'child').length;
    return { site: site && site.id, idle, camp: camp && camp.id };
  });
  console.log(info);
  await page.evaluate(() => window.game.setSpeed(4)); await page.waitForTimeout(15000); await page.evaluate(() => window.game.setSpeed(1));
  await page.evaluate((id) => window.game.selectBuilding(id), info.site); await page.waitForTimeout(700);
  await shot(page, '53-chantier-sans-batisseur');
  console.log(await page.evaluate((id) => { const b = window.game.world.buildings.get(id); return [b.state, b.buildProgress, JSON.stringify(b.delivered), b.stall]; }, info.site));
  await page.evaluate(() => window.game.openSheet('village')); await page.waitForTimeout(700);
  await page.evaluate(() => document.querySelector('.sheet-body').scrollTop = 900); await page.waitForTimeout(700);
  await shot(page, '54-village-a-surveiller');
  await browser.close();
})();
