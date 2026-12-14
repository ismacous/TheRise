const { start, shot, tapSel } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  await page.evaluate(() => { const w = window.game.world; w.modifiers.taxation = true; w.taxRate = 0.5; });
  const th = await page.evaluate(() => window.game.world.buildingList.find(b => b.def==='town_hall').id);
  await page.evaluate((id) => window.game.selectBuilding(id), th); await page.waitForTimeout(800);
  await shot(page, '28-hdv-impots');
  let box=null; for(let k=0;k<20&&!box;k++){ box = await page.locator('.slider').first().boundingBox({timeout:500}).catch(()=>null); }
  console.log('slider box', box);
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + box.height/2;
  const x0 = box.x + box.width*0.5, x1 = box.x + box.width*0.9;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  const steps = 30;
  const trace = [];
  for (let i = 1; i <= steps; i++) {
    const x = x0 + (x1 - x0) * i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await page.waitForTimeout(50);
    if (i % 5 === 0) trace.push(await page.evaluate(() => Math.round(window.game.world.taxRate*100)));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  console.log('taxRate trace during 1.5s drag 50%->90%:', trace, 'final', await page.evaluate(() => Math.round(window.game.world.taxRate*100)));
  // same drag in a quick 200ms gesture
  await page.evaluate(() => window.game.world.taxRate = 0.5); await page.waitForTimeout(700);
  let box2=null; for(let k=0;k<20&&!box2;k++){ box2 = await page.locator('.slider').first().boundingBox({timeout:500}).catch(()=>null); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box2.x + box2.width*0.5, y: box2.y + box2.height/2 }] });
  for (let i = 1; i <= 5; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box2.x + box2.width*(0.5+0.08*i), y: box2.y + box2.height/2 }] }); await page.waitForTimeout(30); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  console.log('quick drag final', await page.evaluate(() => Math.round(window.game.world.taxRate*100)));
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
