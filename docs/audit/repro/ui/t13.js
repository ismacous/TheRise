const { start, shot } = require('./common');
(async () => {
  for (const vp of [{ width: 412, height: 915 }, { width: 360, height: 780 }]) {
    const { browser, page } = await start({ viewport: vp });
    await page.evaluate(() => { const w = window.game.world; w.treasury = 494321; w.stats.population = 408; });
    // fake large values in vitals: set via world stats each frame
    await page.evaluate(() => { const w = window.game.world; const s = w.stats; Object.defineProperty(s, 'population', { get: () => 408, set: () => {} }); Object.defineProperty(s, 'housingCapacity', { get: () => 1268, set: () => {} }); });
    await page.waitForTimeout(800);
    const m = await page.evaluate(() => {
      const r = (s) => { const n = document.querySelector(s); const b = n.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width), right: Math.round(b.right), sw: n.scrollWidth, cw: n.clientWidth }; };
      return { vitals: r('.vitals'), clock: r('.clock'), resources: r('.resources'), gold: r('.vital[data-k="gold"]') };
    });
    console.log(vp.width, JSON.stringify(m));
    await shot(page, `46-hud-grands-nombres-${vp.width}`);
    await page.evaluate(() => window.game.openSheet('people')); await page.waitForTimeout(600);
    await shot(page, `47-villageois-${vp.width}`);
    await page.evaluate(() => window.game.closeSheet());
    await page.evaluate(() => window.game.beginPlacement('woodcutter_camp')); await page.waitForTimeout(600);
    await shot(page, `48-placement-${vp.width}`);
    await browser.close();
  }
})();
