const { open, heap, info, buildCity, OUT } = require('./common.cjs');
(async () => {
  const { browser, page, errors, cdp } = await open();
  const res = {};
  await page.waitForTimeout(4000);
  // 1. props chunk rebuild cost
  res.propChunk = await page.evaluate(() => {
    const p = window.theRise.game.renderer.props;
    let best = -1, bestV = 0;
    p.meshes.forEach((m, i) => { if (m) { const v = m.geometry.attributes.position.count; if (v > bestV) { bestV = v; best = i; } } });
    const t = performance.now(); for (let i = 0; i < 10; i++) p.rebuildChunk(best); const ms = (performance.now() - t) / 10;
    let total = 0; p.meshes.forEach(m => { if (m) total += m.geometry.attributes.position.count; });
    return { chunk: best, vertices: bestV, msPerRebuild: +ms.toFixed(2), totalPropVertices: total, totalPropTris: total / 3 };
  });
  // 2. terrain season repaint: buffer create/delete balance
  res.terrainRepaint = await page.evaluate(async () => {
    const gr = window.theRise.game.renderer; const g0 = { ...window.__gl };
    gr.terrain.markAllDirty();
    const t = performance.now(); let n = 0;
    while (gr.terrain.dirty.size > 0) { gr.terrain.flush(64); n++; }
    const ms = performance.now() - t;
    gr.render();
    return { createBuffer: window.__gl.createBuffer - g0.createBuffer, deleteBuffer: window.__gl.deleteBuffer - g0.deleteBuffer, msAll64Chunks: +ms.toFixed(1) };
  });
  // 3. paused JS heap stability (render-only)
  await page.evaluate(() => window.theRise.game.setSpeed(0));
  res.pausedHeap = [];
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(5000); res.pausedHeap.push(await heap(cdp)); }
  // 4. listeners before restart
  res.listenersBefore = await page.evaluate(() => ({ ...window.__listeners }));
  res.heapBeforeRestart = await heap(cdp);
  res.glBefore = await page.evaluate(() => ({ ...window.__gl }));
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { window.theRise.game.restart('audit-' + Math.random()); window.theRise.closeDialogs(); });
    await page.waitForTimeout(3000);
  }
  await page.evaluate(() => window.theRise.closeDialogs());
  res.heapAfter3Restarts = await heap(cdp);
  res.listenersAfter = await page.evaluate(() => ({ ...window.__listeners }));
  res.glAfter = await page.evaluate(() => ({ ...window.__gl }));
  res.infoAfter = await info(page);
  // 5. Space key toggles pause twice?
  res.spaceKey = await page.evaluate(() => {
    const g = window.theRise.game; g.setSpeed(1); const before = g.speed;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    return { before, after: g.speed };
  });
  res.errors = errors;
  require('fs').writeFileSync(`${OUT}/leaks.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})();
