const { open, info, OUT } = require('./common.cjs');
(async () => {
  const res = {};
  // ---- A. DPR 3.5 + device-like navigator (S25 Ultra: deviceMemory 8, 8 cores)
  {
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 412, height: 891 }, deviceScaleFactor: 3.5, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.addInitScript(() => { Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 }); Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }); });
    await page.goto('http://127.0.0.1:4176/', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.theRise, null, { timeout: 60000 });
    await page.evaluate(() => window.theRise.closeDialogs());
    await page.waitForTimeout(3000);
    res.s25 = await page.evaluate(() => { const g = window.theRise.game; const R = g.renderer.renderer; return { quality: g.quality, dpr: devicePixelRatio, pixelRatio: R.getPixelRatio(), canvas: [R.domElement.width, R.domElement.height], antialias: R.getContextAttributes().antialias, shadowMap: g.renderer.sun.shadow.mapSize.x, shadowType: R.shadowMap.type, megapixels: +(R.domElement.width * R.domElement.height / 1e6).toFixed(2) }; });
    await browser.close();
  }
  const { browser, page, errors, cdp } = await open();
  await page.waitForTimeout(3000);
  // ---- B. glow quad facing for rotated buildings
  res.glowFacing = await page.evaluate(() => {
    const g = window.theRise.game; g.setSpeed(0); g.world.time.dayFraction = 0.95;
    // replicate the dummy rotation used in BuildingRenderer.update
    const Obj = g.renderer.buildings.glowDummy.constructor; const d = new Obj(); d.rotation.set(-Math.PI / 3, 0, 0); d.updateMatrix();
    const n = { x: 0, y: 0, z: 1 }; const e = d.matrix.elements; const nx = e[8], ny = e[9], nz = e[10];
    const out = {};
    for (const rot of [0, 1, 2, 3]) {
      // building front faces local +z, rotated by rot*90deg about Y -> world front direction
      const yaw = rot * Math.PI / 2; const fx = Math.sin(yaw), fz = Math.cos(yaw);
      // camera looking at the front: camera yaw such that camera is on the front side
      const camYaw = Math.atan2(fx, fz);
      for (const pitch of [0.42, 0.64]) {
        const cx = Math.sin(camYaw) * Math.cos(pitch), cy = Math.sin(pitch), cz = Math.cos(camYaw) * Math.cos(pitch);
        out[`rot${rot}_pitch${pitch}`] = +(nx * cx + ny * cy + nz * cz).toFixed(3);
      }
    }
    return { quadNormal: [nx, ny, nz].map(v => +v.toFixed(3)), dotNormalToCameraWhenFacingFront: out };
  });
  // ---- C. Audio: unlock via tap, mute, visibility
  await page.touchscreen.tap(206, 600);
  await page.waitForTimeout(1500);
  res.audio = {};
  res.audio.afterUnlock = await page.evaluate(() => ({ state: window.__audio.ctx?.state, nodes: window.__audio.nodes, contexts: window.__audio.contexts }));
  await page.evaluate(() => window.theRise.game.setSpeed(4));
  await page.waitForTimeout(20000);
  res.audio.after20s = await page.evaluate(() => ({ state: window.__audio.ctx?.state, nodes: window.__audio.nodes, disconnect: window.__audio.disconnect, voices: window.theRise.game.sound.voices }));
  // param automation events: count setTargetAtTime calls per second
  res.audio.automation = await page.evaluate(async () => {
    let n = 0; const o = AudioParam.prototype.setTargetAtTime; AudioParam.prototype.setTargetAtTime = function (...a) { n++; return o.apply(this, a); };
    await new Promise(r => setTimeout(r, 5000)); AudioParam.prototype.setTargetAtTime = o; return { setTargetAtTimePer5s: n };
  });
  await page.evaluate(() => window.theRise.game.sound.setMuted(true));
  await page.waitForTimeout(1500);
  res.audio.muted = await page.evaluate(() => ({ state: window.__audio.ctx?.state, masterGain: window.theRise.game.sound.master?.gain.value }));
  await page.evaluate(() => window.theRise.game.sound.setMuted(false));
  // visibility hidden simulation
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(1000);
  res.audio.hidden = await page.evaluate(() => ({ state: window.__audio.ctx?.state }));
  // rAF / render keep running while hidden? (in headless rAF continues; check if the game guards)
  const f0 = await page.evaluate(() => window.theRise.game.renderer.renderer.info.render.frame);
  await page.waitForTimeout(2000);
  const f1 = await page.evaluate(() => window.theRise.game.renderer.renderer.info.render.frame);
  res.framesWhileHidden2s = f1 - f0;
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(800);
  res.audio.visibleAgain = await page.evaluate(() => ({ state: window.__audio.ctx?.state }));
  // ---- D. WebGL context loss / restore
  await page.evaluate(() => window.theRise.game.setSpeed(1));
  res.ctxLoss = await page.evaluate(async () => {
    const g = window.theRise.game; const R = g.renderer.renderer; const gl = R.getContext();
    const ext = gl.getExtension('WEBGL_lose_context');
    const errs = []; const oe = console.error; console.error = (...a) => { errs.push(String(a[0]).slice(0, 160)); oe(...a); };
    const ev = []; R.domElement.addEventListener('webglcontextlost', e => ev.push('lost defaultPrevented=' + e.defaultPrevented));
    R.domElement.addEventListener('webglcontextrestored', () => ev.push('restored'));
    ext.loseContext();
    await new Promise(r => setTimeout(r, 1500));
    const whileLost = { isContextLost: gl.isContextLost(), frame: R.info.render.frame };
    ext.restoreContext();
    await new Promise(r => setTimeout(r, 2500));
    return { ev, whileLost, after: { isContextLost: gl.isContextLost(), frame: R.info.render.frame, calls: R.info.render.calls, triangles: R.info.render.triangles, programs: R.info.programs.length }, errs: errs.slice(0, 5) };
  });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/60-after-context-restore.png` });
  // ---- E. touch pinch via CDP
  const pinch = async (from, to, steps = 10) => {
    const c = { x: 206, y: 450 };
    const pts = (r) => [{ x: c.x - r, y: c.y, id: 1 }, { x: c.x + r, y: c.y, id: 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(from) });
    for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(from + (to - from) * i / steps) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await page.evaluate(() => { const g = window.theRise.game; g.renderer.controls.snapTo(g.world.startX, g.world.startY, 34); window.__taps = 0; const ot = g.renderer.controls.onTap; g.renderer.controls.onTap = (x, y) => { window.__taps++; ot(x, y); }; });
  const d0 = await page.evaluate(() => window.theRise.game.renderer.controls.desiredDistance);
  await pinch(60, 160);
  const d1 = await page.evaluate(() => window.theRise.game.renderer.controls.desiredDistance);
  await pinch(160, 60);
  const d2 = await page.evaluate(() => window.theRise.game.renderer.controls.desiredDistance);
  // tiny pinch (< 10 px) => tap fired ?
  await pinch(80, 83, 2);
  await page.waitForTimeout(300);
  res.pinch = { d0, afterSpread: d1, afterPinch: d2, tapsFromTinyPinch: await page.evaluate(() => window.__taps) };
  res.errors = errors.slice(0, 10);
  require('fs').writeFileSync(`${OUT}/lifecycle.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
})();
