const { open, OUT } = require('./common.cjs');
(async () => {
  const { browser, page } = await open({ dsf: 2 });
  await page.waitForTimeout(3000);
  const placed = await page.evaluate(() => {
    const { game: g, RESEARCH } = window.theRise; const w = g.world; g.setSpeed(0); w.treasury = 5e6; w.time.dayFraction = 0.45;
    for (const r of Object.keys(RESEARCH)) w.research.completed.add(r);
    document.getElementById('ui-root').style.display = 'none';
    g.renderer.controls.limits.minDistance = 2;
    const out = {};
    for (const [def, lv] of [['bakery', 1], ['smelter', 1], ['cottage', 2], ['shack', 1]]) {
      let done = false;
      for (let r = 6; r < 50 && !done; r++) for (let a = 0; a < 48 && !done; a++) {
        const x = Math.round(w.startX + Math.cos(a / 48 * 6.283) * r), y = Math.round(w.startY + Math.sin(a / 48 * 6.283) * r);
        if (!w.canPlace(def, x, y, 0).ok) continue;
        const b = w.place(def, x, y, 0, true); if (b) { b.level = lv; out[def] = { x: b.cx, y: b.cy }; done = true; }
      }
    }
    return out;
  });
  for (const [def, p] of Object.entries(placed)) {
    await page.evaluate((p) => { const c = window.theRise.game.renderer.controls; c.snapTo(p.x, p.y, 6); c.yaw = c.desiredYaw = Math.PI / 2; c.pitch = c.desiredPitch = 0.3; c.update(0.016); }, p);
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `${OUT}/70-side-${def}.png` });
    await page.evaluate((p) => { const c = window.theRise.game.renderer.controls; c.snapTo(p.x, p.y, 6); c.yaw = c.desiredYaw = 0.35; c.pitch = c.desiredPitch = 0.75; c.update(0.016); }, p);
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `${OUT}/71-front-${def}.png` });
  }
  console.log(JSON.stringify(placed));
  await browser.close();
})();
