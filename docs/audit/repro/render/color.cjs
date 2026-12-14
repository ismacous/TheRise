const { open, OUT } = require('./common.cjs');
(async () => {
  const { browser, page } = await open();
  await page.waitForTimeout(3000);
  await page.evaluate(() => { const g = window.theRise.game; g.setSpeed(0); g.world.time.dayFraction = 0.5; document.getElementById('ui-root').style.display = 'none'; });
  const variants = {
    default: () => {},
    noShadow: () => { const gr = window.theRise.game.renderer; gr.renderer.shadowMap.enabled = false; gr.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); },
    noTone: () => { const gr = window.theRise.game.renderer; gr.renderer.toneMapping = 0; gr.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); },
  };
  const out = {};
  for (const [k, fn] of Object.entries(variants)) {
    await page.evaluate(fn);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/40-color-${k}.png` });
    out[k] = await page.evaluate(() => { const gr = window.theRise.game.renderer; return { exposure: gr.renderer.toneMappingExposure, sun: gr.sun.intensity, amb: gr.ambient.intensity, hemi: gr.hemi.intensity, ambColor: gr.ambient.color.getHexString(), daylight: gr.world.daylight() }; });
  }
  console.log(JSON.stringify(out));
  await browser.close();
})();
