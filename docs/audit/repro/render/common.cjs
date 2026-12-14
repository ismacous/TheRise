const { chromium } = require('playwright');
const OUT = 'audit-out/render';
const URL = 'http://127.0.0.1:4176/';
// Counts GL object creation/deletion, audio node creation.
const INIT = () => {
  window.__gl = { createBuffer: 0, deleteBuffer: 0, createTexture: 0, deleteTexture: 0, createProgram: 0, deleteProgram: 0, createVertexArray: 0, deleteVertexArray: 0, createFramebuffer: 0, deleteFramebuffer: 0, drawElements: 0, drawArrays: 0, drawArraysInstanced: 0, drawElementsInstanced: 0, bufferData: 0, bufferSubData: 0 };
  for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
    for (const k of Object.keys(window.__gl)) {
      const orig = C.prototype[k];
      if (!orig) continue;
      C.prototype[k] = function (...a) { window.__gl[k]++; return orig.apply(this, a); };
    }
  }
  window.__audio = { nodes: 0, disconnect: 0, contexts: 0 };
  const AC = window.AudioContext;
  if (AC) {
    for (const k of ['createGain', 'createBiquadFilter', 'createOscillator', 'createBufferSource']) {
      const o = AC.prototype[k];
      AC.prototype[k] = function (...a) { window.__audio.nodes++; return o.apply(this, a); };
    }
    const d = AudioNode.prototype.disconnect;
    AudioNode.prototype.disconnect = function (...a) { window.__audio.disconnect++; return d.apply(this, a); };
    window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__audio.contexts++; window.__audio.ctx = this; } };
  }
  // Track window/document listeners count by type.
  window.__listeners = {};
  for (const T of [window, document]) {
    const add = T.addEventListener.bind(T); const rem = T.removeEventListener.bind(T);
    const name = T === window ? 'window' : 'document';
    T.addEventListener = (type, fn, opt) => { const k = name + ':' + type; window.__listeners[k] = (window.__listeners[k] || 0) + 1; return add(type, fn, opt); };
    T.removeEventListener = (type, fn, opt) => { const k = name + ':' + type; window.__listeners[k] = (window.__listeners[k] || 0) - 1; return rem(type, fn, opt); };
  }
  const cadd = HTMLCanvasElement.prototype.addEventListener;
  const crem = HTMLCanvasElement.prototype.removeEventListener;
  HTMLCanvasElement.prototype.addEventListener = function (type, fn, opt) { const k = 'canvas:' + type; window.__listeners[k] = (window.__listeners[k] || 0) + 1; return cadd.call(this, type, fn, opt); };
  HTMLCanvasElement.prototype.removeEventListener = function (type, fn, opt) { const k = 'canvas:' + type; window.__listeners[k] = (window.__listeners[k] || 0) - 1; return crem.call(this, type, fn, opt); };
};
async function open(opts = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: opts.dsf ?? 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('ReadPixels')) errors.push(`[${m.type()}] ${m.text()}`); });
  if (!opts.noInit) await page.addInitScript(INIT);
  await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.theRise, null, { timeout: 60000 });
  await page.evaluate(() => window.theRise.closeDialogs());
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  return { browser, ctx, page, errors, cdp };
}
async function heap(cdp, gc = true) {
  if (gc) await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map(x => [x.name, x.value]));
  return { usedMB: +(m.JSHeapUsedSize / 1048576).toFixed(2), totalMB: +(m.JSHeapTotalSize / 1048576).toFixed(2), nodes: m.Nodes, listeners: m.JSEventListeners };
}
const info = (page) => page.evaluate(() => {
  const R = window.theRise.game.renderer.renderer;
  return { calls: R.info.render.calls, triangles: R.info.render.triangles, points: R.info.render.points, geometries: R.info.memory.geometries, textures: R.info.memory.textures, programs: R.info.programs.length, pr: R.getPixelRatio(), canvas: [R.domElement.width, R.domElement.height] };
});
const buildCity = (page, n = 240, pop = 400) => page.evaluate(([n, pop]) => {
  const { game: g, RESEARCH, createVillager } = window.theRise;
  const w = g.world;
  w.treasury = 500000;
  for (const id of Object.keys(RESEARCH)) w.research.completed.add(id);
  const defs = ['cottage', 'house', 'shack', 'storehouse', 'sawmill', 'woodcutter_camp', 'gatherer_hut', 'forester_hut', 'market', 'bakery', 'windmill', 'wheat_field', 'carpenter', 'weaver', 'tavern', 'chapel', 'blacksmith', 'brewery'];
  let placed = 0, attempt = 0;
  for (let r = 4; r < 80 && placed < n; r++) for (let a = 0; a < 72 && placed < n; a++) {
    const ang = (a / 72) * Math.PI * 2;
    const x = Math.round(w.startX + Math.cos(ang) * r), y = Math.round(w.startY + Math.sin(ang) * r);
    const def = defs[attempt++ % defs.length];
    if (!w.canPlace(def, x, y).ok) continue;
    if (w.place(def, x, y, placed % 4, true)) placed++;
  }
  for (let i = 0; i < pop; i++) createVillager(w, w.startX + (Math.random() - 0.5) * 30, w.startY + (Math.random() - 0.5) * 30, 18 + Math.random() * 25);
  for (const b of w.buildingList) { try { for (let k = 0; k < 4; k++) w.assignWorker(b.id); } catch (e) {} }
  return { placed, buildings: w.buildingList.length, population: w.villagers.length };
}, [n, pop]);
module.exports = { open, heap, info, buildCity, OUT };
