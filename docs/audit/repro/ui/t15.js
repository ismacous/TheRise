const { start, shot } = require('./common');
(async () => {
  const { browser, page } = await start();
  const ua = await page.evaluate(() => navigator.userAgent);
  console.log(ua);
  await page.evaluate(() => window.game.openSheet('research')); await page.waitForTimeout(600);
  const before = await page.evaluate(() => [window.game.world.research.active, window.game.world.research.queue.slice()]);
  let box = null; for (let k=0;k<20&&!box;k++) box = await page.locator('.res-card .btn[disabled]').first().boundingBox({timeout:500}).catch(()=>null);
  await page.touchscreen.tap(box.x + box.width/2, box.y + box.height/2); await page.waitForTimeout(600);
  console.log('disabled research tap: before', before, 'after', await page.evaluate(() => [window.game.world.research.active, window.game.world.research.queue.slice(), window.game.world.treasury]));
  // disabled pointer events fire?
  console.log(await page.evaluate(() => { const b = document.createElement('button'); b.disabled = true; let n = 0; b.addEventListener('pointerup', () => n++); document.body.append(b); b.dispatchEvent(new PointerEvent('pointerup', {bubbles:true})); b.remove(); return 'synthetic pointerup on disabled fires: ' + n; }));
  await browser.close();
})();
