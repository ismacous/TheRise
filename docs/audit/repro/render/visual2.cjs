const { open, OUT } = require('./common.cjs');
(async () => {
  const { browser, page, errors } = await open({ dsf: 2 });
  await page.waitForTimeout(3000);
  const res = {};
  const info = await page.evaluate(() => {
    const { game: g, RESEARCH } = window.theRise; const w = g.world; g.setSpeed(0); w.treasury = 5e6;
    for (const r of Object.keys(RESEARCH)) w.research.completed.add(r);
    document.getElementById('ui-root').style.display = 'none';
    g.renderer.controls.limits.minDistance = 2;
    // find a free spot for cottage rotation 2 and a carpenter rotation 0
    const out = {};
    for (const [def, rot] of [['cottage', 2], ['carpenter', 0], ['house', 2]]) {
      let done = false;
      for (let r = 6; r < 40 && !done; r++) for (let a = 0; a < 48 && !done; a++) {
        const x = Math.round(w.startX + Math.cos(a / 48 * 6.283) * r), y = Math.round(w.startY + Math.sin(a / 48 * 6.283) * r);
        if (!w.canPlace(def, x, y, rot).ok) continue;
        const b = w.place(def, x, y, rot, true); if (b) { out[def] = { x: b.cx, y: b.cy, id: b.id, rot: b.rotation }; done = true; }
      }
    }
    for (let i = 0; i < 8; i++) window.theRise.createVillager(w, w.startX, w.startY, 25);
    for (const b of w.buildingList) for (let j = 0; j < 3; j++) w.assignWorker(b.id);
    return out;
  });
  res.placed = info;
  const view = (a) => { const g = window.theRise.game; const c = g.renderer.controls; c.snapTo(a.x, a.y, a.d); c.yaw = c.desiredYaw = a.yaw; c.pitch = c.desiredPitch = a.pitch; c.update(0.016); if (a.f !== undefined) g.world.time.dayFraction = a.f; };
  const shot = async (name, a, wait = 1500) => { await page.evaluate(view, a); await page.waitForTimeout(wait); await page.screenshot({ path: `${OUT}/${name}.png` }); };
  // z-fighting: cottage corner close, two slightly different yaw
  const c = info.cottage, k = info.carpenter;
  if (c) { await shot('50-cottage-corner-a', { ...c, d: 4.5, yaw: Math.PI + 0.6, pitch: 0.35, f: 0.45 }); await shot('50-cottage-corner-b', { ...c, d: 4.5, yaw: Math.PI + 0.62, pitch: 0.36, f: 0.45 }); }
  if (k) { await shot('51-carpenter-front', { ...k, d: 6, yaw: 0.5, pitch: 0.45, f: 0.45 }); }
  // glow: cottage rotation 2 (front faces -z) seen from yaw PI (camera at -z)
  if (c) {
    await shot('52-night-rot2-yawPI', { ...c, d: 8, yaw: Math.PI, pitch: 0.42, f: 0.95 }, 2000);
    await shot('53-night-rot2-yawPI-high', { ...c, d: 8, yaw: Math.PI, pitch: 1.1, f: 0.95 }, 2000);
  }
  // water day / night
  const wt = await page.evaluate(() => { const w = window.theRise.game.world, m = w.map; for (let r = 5; r < 100; r++) for (let a = 0; a < 64; a++) { const x = Math.round(w.startX + Math.cos(a / 64 * 6.283) * r), y = Math.round(w.startY + Math.sin(a / 64 * 6.283) * r); if (m.inBounds(x, y) && m.terrain[m.idx(x, y)] === 1 && m.terrain[m.idx(x + 3, y)] === 1 && m.terrain[m.idx(x, y + 3)] === 1) return { x, y }; } return null; });
  res.water = wt;
  if (wt) {
    await shot('54-water-day', { ...wt, d: 25, yaw: 0.8, pitch: 0.8, f: 0.5 }, 1500);
    await shot('55-water-night', { ...wt, d: 25, yaw: 0.8, pitch: 0.8, f: 0.95 }, 1500);
    await shot('56-water-night-far', { ...wt, d: 90, yaw: 0.8, pitch: 0.5, f: 0.95 }, 1500);
  }
  res.errors = errors;
  console.log(JSON.stringify(res));
  await browser.close();
})();
