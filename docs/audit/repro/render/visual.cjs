const { open, info, OUT } = require('./common.cjs');
(async () => {
  const { browser, page, errors } = await open();
  await page.waitForTimeout(3000);
  const setup = await page.evaluate(() => {
    const { game: g, RESEARCH } = window.theRise;
    const w = g.world; g.setSpeed(0); w.treasury = 5e6;
    for (const r of Object.keys(RESEARCH)) w.research.completed.add(r);
    const defs = ['cottage', 'house', 'carpenter', 'bakery', 'blacksmith', 'sawmill', 'windmill', 'weaver', 'tavern', 'storehouse', 'woodcutter_camp', 'wheat_field', 'chapel', 'brewery', 'shack', 'manor'];
    const placed = [];
    let k = 0;
    for (let r = 5; r < 30 && placed.length < 26; r++) for (let a = 0; a < 40 && placed.length < 26; a++) {
      const ang = a / 40 * Math.PI * 2; const x = Math.round(w.startX + Math.cos(ang) * r), y = Math.round(w.startY + Math.sin(ang) * r);
      const def = defs[k % defs.length];
      if (!w.canPlace(def, x, y).ok) continue;
      const b = w.place(def, x, y, 0, true); if (b) { placed.push({ def, x: b.cx, y: b.cy, id: b.id }); k++; }
    }
    for (let i = 0; i < 30; i++) window.theRise.createVillager(w, w.startX + (Math.random() - .5) * 10, w.startY + (Math.random() - .5) * 10, 25);
    for (const b of w.buildingList) for (let j = 0; j < 3; j++) w.assignWorker(b.id);
    document.getElementById('ui-root').style.display = 'none';
    g.renderer.controls.limits.minDistance = 2;
    return { placed: placed.length, list: placed };
  });
  const shot = async (name, fn, arg, wait = 1500) => { await page.evaluate(fn, arg); await page.waitForTimeout(wait); await page.screenshot({ path: `${OUT}/${name}.png` }); };
  const view = (a) => { const g = window.theRise.game; const c = g.renderer.controls; c.snapTo(a.x, a.y, a.d); if (a.yaw !== undefined) { c.yaw = c.desiredYaw = a.yaw; } if (a.pitch !== undefined) { c.pitch = c.desiredPitch = a.pitch; } c.update(0.016); };
  const time = (f) => { const w = window.theRise.game.world; w.time.dayFraction = f; };
  const sx = await page.evaluate(() => [window.theRise.game.world.startX, window.theRise.game.world.startY]);
  await page.evaluate(time, 0.45);
  await shot('10-day-village', view, { x: sx[0], y: sx[1], d: 30 });
  // close-up of each kind
  const want = ['cottage', 'carpenter', 'bakery', 'blacksmith', 'house'];
  for (const d of want) {
    const p = setup.list.find(q => q.def === d); if (!p) continue;
    await shot(`11-close-${d}`, view, { x: p.x, y: p.y, d: 5, yaw: Math.PI * 0.25, pitch: 0.5 }, 1200);
  }
  // night
  await page.evaluate(time, 0.95);
  await shot('20-night-village', view, { x: sx[0], y: sx[1], d: 30 }, 2500);
  const cot = setup.list.find(q => q.def === 'cottage') || setup.list[0];
  await shot('21-night-close-yaw0', view, { x: cot.x, y: cot.y, d: 7, yaw: 0, pitch: 0.42 }, 1500);
  await shot('22-night-close-yawPI', view, { x: cot.x, y: cot.y, d: 7, yaw: Math.PI, pitch: 0.42 }, 1500);
  const res = {};
  res.glowYaw = await page.evaluate(async (c) => {
    const g = window.theRise.game; const out = {};
    for (const yaw of [0, Math.PI / 2, Math.PI]) { const ct = g.renderer.controls; ct.snapTo(c.x, c.y, 7); ct.yaw = ct.desiredYaw = yaw; ct.pitch = ct.desiredPitch = 0.42; await new Promise(r => setTimeout(r, 400)); out[yaw.toFixed(2)] = g.renderer.buildings.glow.count; }
    return out;
  }, cot);
  // water day vs night pixel: find a water tile
  res.water = await page.evaluate(() => {
    const w = window.theRise.game.world; const m = w.map;
    for (let r = 5; r < 90; r++) for (let a = 0; a < 64; a++) { const x = Math.round(w.startX + Math.cos(a / 64 * 6.283) * r), y = Math.round(w.startY + Math.sin(a / 64 * 6.283) * r); if (m.inBounds(x, y) && m.terrain[m.idx(x, y)] === 1) return { x, y }; }
    return null;
  });
  // storm
  await page.evaluate(time, 0.45);
  await page.evaluate(() => { const w = window.theRise.game.world; w.weather = 'storm'; w.wetness = 1; w.weatherTimer = 9999; });
  await shot('30-storm-day', view, { x: sx[0], y: sx[1], d: 30 }, 3000);
  await page.evaluate(() => { const w = window.theRise.game.world; w.weather = 'snow'; w.wetness = 0; });
  await shot('31-snow-day', view, { x: sx[0], y: sx[1], d: 30 }, 3000);
  await page.evaluate(() => { const w = window.theRise.game.world; w.weather = 'clear'; });
  res.info = await info(page);
  res.setup = setup.placed;
  res.errors = errors;
  require('fs').writeFileSync(`${OUT}/visual.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})();
