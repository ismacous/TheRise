const { launch, shot } = require('./lib');
(async () => {
  const { browser, page, logs } = await launch();
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:4175/');
  await page.waitForTimeout(800);
  await shot(page, '00-boot');
  await page.waitForFunction(() => window.theRise, null, { timeout: 60000 });
  console.log('boot ms', Date.now() - t0);
  await page.waitForTimeout(1500);
  await shot(page, '01-founding-dialog');
  const info = await page.evaluate(() => {
    const g = window.game; const r = g.renderer.renderer;
    return { webgl: !!r.getContext(), calls: r.info.render.calls, pop: g.world.stats.population, gold: g.world.treasury };
  });
  console.log(info);
  console.log(logs.join('\n'));
  await browser.close();
})();
