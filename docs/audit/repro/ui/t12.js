const { start, shot } = require('./common');
(async () => {
  const { browser, page } = await start();
  const built = await page.evaluate(() => {
    const { game: g, RESEARCH, createVillager } = window.theRise; const w = g.world;
    w.treasury = 500000; for (const id of Object.keys(RESEARCH)) w.research.completed.add(id);
    const defs = ['cottage','house','shack','storehouse','sawmill','woodcutter_camp','gatherer_hut','forester_hut','market','bakery','windmill','wheat_field','carpenter','weaver','tavern','chapel','blacksmith','brewery'];
    let placed = 0, attempt = 0;
    for (let r = 4; r < 80 && placed < 240; r++) for (let a = 0; a < 72 && placed < 240; a++) {
      const ang = (a/72)*Math.PI*2; const x = Math.round(w.startX + Math.cos(ang)*r), y = Math.round(w.startY + Math.sin(ang)*r);
      const def = defs[attempt++ % defs.length]; if (!w.canPlace(def, x, y).ok) continue; if (w.place(def, x, y, placed % 4, true)) placed++;
    }
    for (let i = 0; i < 400; i++) createVillager(w, w.startX + (Math.random()-0.5)*30, w.startY + (Math.random()-0.5)*30, 18 + Math.random()*25);
    for (const b of w.buildingList) { while (w.assignWorker(b.id)) {} }
    return { placed, pop: w.villagers.length };
  });
  console.log(built);
  await page.evaluate(() => window.game.setSpeed(2)); await page.waitForTimeout(5000);
  // measure cost of renderSheetContents per sheet
  const res = await page.evaluate(async () => {
    const g = window.game; const ui = g.ui; const out = {};
    const th = g.world.buildingList.find(b => b.def==='town_hall');
    const ids = ['village','people','research','trade','economy','stock','build'];
    for (const id of ids) {
      g.openSheet(id);
      await new Promise(r => setTimeout(r, 300));
      const t0 = performance.now(); let n = 0;
      for (let i = 0; i < 10; i++) { ui.renderSheetContents(id); void document.querySelector('.sheet-body').offsetHeight; n++; }
      out[id] = { ms: +((performance.now() - t0)/n).toFixed(2), nodes: document.querySelector('.sheet-body').getElementsByTagName('*').length };
    }
    g.selectBuilding(th.id); await new Promise(r => setTimeout(r, 300));
    { const t0 = performance.now(); for (let i = 0; i < 10; i++) ui.renderSheetContents('building'); out['building(hdv)'] = { ms: +((performance.now()-t0)/10).toFixed(2), nodes: document.querySelector('.sheet-body').getElementsByTagName('*').length }; }
    // full ui.update cost over 3 s with village open (includes forced layout?)
    g.openSheet('village');
    let total = 0, calls = 0; const orig = ui.update.bind(ui);
    ui.update = (...a) => { const t = performance.now(); orig(...a); total += performance.now() - t; calls++; };
    await new Promise(r => setTimeout(r, 3000));
    ui.update = orig;
    out.uiUpdateVillage = { totalMsPerSec: +(total/3).toFixed(1), calls };
    g.closeSheet();
    total = 0; calls = 0; ui.update = (...a) => { const t = performance.now(); orig(...a); total += performance.now() - t; calls++; };
    await new Promise(r => setTimeout(r, 3000)); ui.update = orig;
    out.uiUpdateNoSheet = { totalMsPerSec: +(total/3).toFixed(1), calls };
    return out;
  });
  console.log(JSON.stringify(res, null, 1));
  await page.evaluate(() => window.game.openSheet('people')); await page.waitForTimeout(700);
  await shot(page, '44-grande-cite-village');
  await page.evaluate(() => window.game.closeSheet()); await page.waitForTimeout(700);
  await shot(page, '45-grande-cite');
  await browser.close();
})();
