const { open, heap, info, buildCity, OUT } = require('./common.cjs');
(async () => {
  const { browser, page, errors, cdp } = await open();
  const res = {};
  await page.waitForTimeout(6000);
  res.freshInfo = await info(page);
  res.freshHeap = await heap(cdp);
  // shadows off for one frame to isolate shadow pass draw calls
  res.freshNoShadow = await page.evaluate(() => {
    const gr = window.theRise.game.renderer; const R = gr.renderer;
    R.shadowMap.enabled = false; gr.render(); const c = R.info.render.calls, t = R.info.render.triangles;
    R.shadowMap.enabled = true; gr.render(); return { calls: c, triangles: t, withShadow: R.info.render.calls, triWithShadow: R.info.render.triangles };
  });
  await page.screenshot({ path: `${OUT}/01-fresh-day.png` });
  res.city = await buildCity(page);
  await page.evaluate(() => window.theRise.game.setSpeed(4));
  // memory over time
  res.heapSeries = [];
  res.glSeries = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(5000);
    res.heapSeries.push({ t: (i + 1) * 5, ...(await heap(cdp)) });
    res.glSeries.push(await page.evaluate(() => ({ ...window.__gl, frames: window.theRise.game.renderer.renderer.info.render.frame })));
  }
  res.cityInfo = await info(page);
  // breakdown of renderer.update by sub-renderer
  res.breakdown = await page.evaluate(async () => {
    const gr = window.theRise.game.renderer;
    const parts = { 'buildings.sync': [gr.buildings, 'sync'], 'buildings.update': [gr.buildings, 'update'], 'villagers.update': [gr.villagers, 'update'], 'pins.update': [gr.pins, 'update'], 'fauna.update': [gr.fauna, 'update'], 'particles.spawnFromWorld': [gr.particles, 'spawnFromWorld'], 'particles.update': [gr.particles, 'update'], 'terrain.flush': [gr.terrain, 'flush'], 'props.flush': [gr.props, 'flush'], 'renderer.render': [gr, 'render'], 'renderer.update(total)': [gr, 'update'] };
    const acc = {};
    for (const [k, [obj, m]] of Object.entries(parts)) {
      const o = obj[m].bind(obj); acc[k] = 0;
      obj[m] = (...a) => { const t = performance.now(); const r = o(...a); acc[k] += performance.now() - t; return r; };
    }
    const sim = window.theRise.game.sim; const so = sim.update.bind(sim); acc['sim.update'] = 0;
    sim.update = (...a) => { const t = performance.now(); const r = so(...a); acc['sim.update'] += performance.now() - t; return r; };
    const frames = [];
    await new Promise(res => { let last = performance.now(), n = 0; const st = now => { frames.push(now - last); last = now; if (++n < 120) requestAnimationFrame(st); else res(); }; requestAnimationFrame(st); });
    const out = {}; for (const k in acc) out[k] = +(acc[k] / 120).toFixed(3);
    frames.sort((a, b) => a - b);
    out.medianFrame = +frames[60].toFixed(1); out.p95 = +frames[114].toFixed(1);
    return out;
  });
  res.cityNoShadow = await page.evaluate(() => {
    const gr = window.theRise.game.renderer; const R = gr.renderer;
    R.shadowMap.enabled = false; gr.render(); const c = R.info.render.calls, t = R.info.render.triangles;
    R.shadowMap.enabled = true; gr.render(); return { calls: c, triangles: t, withShadow: R.info.render.calls, triWithShadow: R.info.render.triangles };
  });
  // zoomed out max
  await page.evaluate(() => { const g = window.theRise.game; g.renderer.controls.snapTo(g.world.startX, g.world.startY, 105); });
  await page.waitForTimeout(1500);
  res.zoomOutInfo = await info(page);
  await page.screenshot({ path: `${OUT}/02-city-zoomout.png` });
  await page.evaluate(() => { const g = window.theRise.game; g.renderer.controls.snapTo(g.world.startX, g.world.startY, 40); });
  await page.waitForTimeout(1500);
  res.city40Info = await info(page);
  await page.screenshot({ path: `${OUT}/03-city-40.png` });
  res.counts = await page.evaluate(() => {
    const gr = window.theRise.game.renderer; let meshes = 0, casters = 0;
    gr.scene.traverse(o => { if (o.isMesh || o.isPoints) { meshes++; if (o.castShadow) casters++; } });
    return { meshes, casters, buildingEntries: gr.buildings.entries.size, spawnTimers: gr.particles.spawnTimers.size, particles: gr.particles.pool.length };
  });
  res.errors = errors.slice(0, 10);
  require('fs').writeFileSync(`${OUT}/perf.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})();
