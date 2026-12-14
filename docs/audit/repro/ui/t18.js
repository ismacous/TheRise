const { start, shot } = require('./common');
(async () => {
  const { browser, page } = await start();
  // naive player: builds what objectives ask, never taps "Affecter"
  const r = await page.evaluate(async () => {
    const g = window.game; const w = g.world; g.setSpeed(4);
    const th = w.buildingList.find(b => b.def==='town_hall');
    const placeNear = (def) => { for (let r = 5; r < 40; r++) for (let a = 0; a < 48; a++) { const x = Math.round(th.x + Math.cos(a/48*6.28)*r), y = Math.round(th.y + Math.sin(a/48*6.28)*r); if (w.canPlace(def, x, y, 0).ok) { const b = w.place(def, x, y, 0); if (b) return b; } } return null; };
    placeNear('woodcutter_camp'); placeNear('gatherer_hut'); placeNear('sawmill');
    const log = [];
    const t0 = performance.now();
    for (let step = 0; step < 200000; step++) {
      g.sim.update(0.1);
      if (step % 3000 === 0) log.push(`j${w.time.day} ${(w.time.dayFraction*24).toFixed(0)}h pop=${w.stats.population} vivres=${w.stats.foodDays.toFixed(1)} bonheur=${Math.round(w.stats.happiness)} employés=${w.stats.employed}`);
      if (w.time.day >= 6 || performance.now() - t0 > 100000) break;
    }
    g.setSpeed(1);
    return log;
  });
  console.log(r.join('\n'));
  await page.waitForTimeout(1000);
  await shot(page, '55-joueur-naif');
  await browser.close();
})();
