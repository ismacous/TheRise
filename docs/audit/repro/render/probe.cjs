const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error'||m.type()==='warning') errors.push(m.text()); });
  await page.goto('http://127.0.0.1:4176/', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.theRise, null, { timeout: 60000 });
  const r = await page.evaluate(() => {
    const g = window.theRise.game; const R = g.renderer.renderer;
    const gl = R.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return { gl: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?', quality: g.quality, pr: R.getPixelRatio(), dpr: devicePixelRatio, mem: navigator.deviceMemory, cores: navigator.hardwareConcurrency, shadows: R.shadowMap.enabled };
  });
  console.log(JSON.stringify({ r, errors }, null, 1));
  await browser.close();
})();
