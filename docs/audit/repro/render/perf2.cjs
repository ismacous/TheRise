const { open, buildCity, OUT } = require('./common.cjs');
(async () => {
  const { browser, page } = await open();
  await page.waitForTimeout(3000);
  const res = {};
  res.city = await buildCity(page);
  await page.evaluate(() => window.theRise.game.setSpeed(1));
  await page.waitForTimeout(8000);
  const countDraws = () => page.evaluate(() => {
    const gr = window.theRise.game.renderer; const R = gr.renderer; const G = window.__gl;
    const sum = () => G.drawArrays + G.drawElements + G.drawArraysInstanced + G.drawElementsInstanced;
    const a = sum(); gr.render(); const withShadow = sum() - a;
    R.shadowMap.enabled = false; const b = sum(); gr.render(); const noShadow = sum() - b; R.shadowMap.enabled = true;
    return { glDrawCallsWithShadow: withShadow, glDrawCallsNoShadow: noShadow, infoCalls: R.info.render.calls, distance: +gr.controls.distance.toFixed(1) };
  });
  for (const d of [20, 40, 70, 105]) {
    await page.evaluate((d) => { const g = window.theRise.game; g.renderer.controls.snapTo(g.world.startX, g.world.startY, d); }, d);
    await page.waitForTimeout(800);
    res['draws_d' + d] = await countDraws();
  }
  // CPU-side vertex memory retained by BufferAttributes in the scene
  res.attrMemory = await page.evaluate(() => {
    const gr = window.theRise.game.renderer; const seen = new Set(); const by = {};
    gr.scene.traverse(o => { if (!o.geometry || seen.has(o.geometry)) return; seen.add(o.geometry); const grp = (o.parent && o.parent.name) || o.name; let bytes = 0; for (const k in o.geometry.attributes) bytes += o.geometry.attributes[k].array.byteLength; if (o.isInstancedMesh) { bytes += o.instanceMatrix.array.byteLength + (o.instanceColor ? o.instanceColor.array.byteLength : 0); } const key = grp.startsWith('building-') ? 'buildings' : grp; by[key] = (by[key] || 0) + bytes; });
    const out = {}; let tot = 0; for (const k in by) { out[k] = +(by[k] / 1048576).toFixed(2); tot += by[k]; } out.TOTAL_MB = +(tot / 1048576).toFixed(2); return out;
  });
  // season change hitch: mark all props+terrain dirty, measure per-frame flush time
  res.seasonChange = await page.evaluate(async () => {
    const gr = window.theRise.game.renderer; const times = [];
    const pf = gr.props.flush.bind(gr.props), tf = gr.terrain.flush.bind(gr.terrain);
    let cur = 0; gr.props.flush = (n) => { const t = performance.now(); pf(n); cur += performance.now() - t; }; gr.terrain.flush = (n) => { const t = performance.now(); tf(n); cur += performance.now() - t; };
    gr.lastSeason = ''; // forces setPalette on all chunks next update
    for (let i = 0; i < 40; i++) { await new Promise(r => requestAnimationFrame(r)); times.push(+cur.toFixed(1)); cur = 0; }
    gr.props.flush = pf; gr.terrain.flush = tf;
    const nz = times.filter(t => t > 0.5);
    return { framesAffected: nz.length, maxMs: Math.max(...times), meanMsAffected: +(nz.reduce((a, b) => a + b, 0) / Math.max(1, nz.length)).toFixed(1), series: times };
  });
  // villager color parse cost
  res.colorParse = await page.evaluate(() => {
    const C = window.theRise.game.renderer.villagers.color.constructor; const c = new C(); const t = performance.now();
    for (let i = 0; i < 410 * 3 * 60; i++) c.set('#a86b3c').convertSRGBToLinear();
    return { msPerSecondAt60fps_410villagers: +(performance.now() - t).toFixed(1) };
  });
  console.log(JSON.stringify(res, null, 1));
  require('fs').writeFileSync(`${OUT}/perf2.json`, JSON.stringify(res, null, 1));
  await browser.close();
})();
