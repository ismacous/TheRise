const { start, shot } = require('./common');
async function drag(page, cdp, sel, getter, ms) {
  let box=null; for(let k=0;k<20&&!box;k++){ box = await page.locator(sel).first().boundingBox({timeout:500}).catch(()=>null); }
  const y = box.y + box.height/2, x0 = box.x + box.width*0.5, x1 = box.x + box.width*0.9;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  const steps = 30;
  for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1-x0)*i/steps, y }] }); await page.waitForTimeout(ms/steps); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  return page.evaluate(getter);
}
(async () => {
  const { browser, page } = await start();
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => window.game.openSheet('settings')); await page.waitForTimeout(600);
  console.log('volume (static sheet) 1500ms drag 50->90 :', await drag(page, cdp, '.slider', () => Math.round(window.game.sound.volume*100), 1500));
  await page.evaluate(() => { const w = window.game.world; w.modifiers.taxation = true; w.taxRate = 0.5; });
  const th = await page.evaluate(() => window.game.world.buildingList.find(b => b.def==='town_hall').id);
  await page.evaluate((id) => window.game.selectBuilding(id), th); await page.waitForTimeout(800);
  console.log('tax (live sheet) 1500ms drag 50->90 :', await drag(page, cdp, '.slider', () => Math.round(window.game.world.taxRate*100), 1500));
  await page.evaluate(() => window.game.world.taxRate = 0.5); await page.waitForTimeout(600);
  console.log('tax (live sheet) 300ms drag 50->90 :', await drag(page, cdp, '.slider', () => Math.round(window.game.world.taxRate*100), 300));
  await shot(page, '28-hdv-impots');
  await browser.close();
})();
