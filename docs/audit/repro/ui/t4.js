const { start, tapText, shot, tapSel, placeViaUi, GRID } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  await placeViaUi(page, 'Camp de bûcherons', GRID);
  const id = await page.evaluate(() => window.game.selectedBuildingId);
  await tapSel(page, '.sheet-close');
  await tapSel(page, '.speed-btn[data-speed="4"]');
  const t0 = Date.now();
  await page.waitForFunction((id) => window.game.world.buildings.get(id)?.state === 'active', id, { timeout: 180000, polling: 1000 });
  console.log('built in real s', (Date.now()-t0)/1000, await page.evaluate(() => window.game.world.time.day));
  await page.waitForTimeout(2500);
  await shot(page, '07-after-built-toast');
  // does anything tell the player to staff it?
  console.log('objective chip:', await page.evaluate(() => document.querySelector('.objective-chip')?.textContent));
  console.log('toasts:', await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t=>t.textContent)));
  await tapSel(page, '.speed-btn[data-speed="1"]');
  // open the building panel through the map tap: use selectBuilding via projecting? use API focus then tap center
  await page.evaluate((id) => { const b = window.game.world.buildings.get(id); window.game.focusOn(b.cx, b.cy, 18); }, id);
  await page.waitForTimeout(1200);
  const vp = page.viewportSize();
  await page.touchscreen.tap(vp.width/2, vp.height/2);
  await page.waitForTimeout(600);
  console.log('sheet after map tap', await page.evaluate(() => [window.game.openSheetId, window.game.selectedBuildingId, window.game.selectedVillagerId]));
  await page.evaluate((id) => window.game.selectBuilding(id), id);
  await page.waitForTimeout(600);
  await shot(page, '08-camp-panel-unstaffed');
  console.log(await page.evaluate(() => { const o=[]; for (const n of document.querySelectorAll('.sheet .slot, .sheet .btn')) { const r=n.getBoundingClientRect(); o.push(`${n.className} "${n.textContent}" ${Math.round(r.width)}x${Math.round(r.height)}`);} return o.join('\n'); }));
  // tap "Affecter" with a long press spanning a live re-render and a little finger jitter (CDP)
  const cdp = await page.context().newCDPSession(page);
  const results = [];
  for (let i = 0; i < 8; i++) {
    const before = await page.evaluate((id) => window.game.world.buildings.get(id).workers.length, id);
    let box=null; for (let k=0;k<10&&!box;k++){ box = await page.locator('.slot.empty').first().boundingBox({timeout:1000}).catch(()=>null); }
    if (!box) { results.push('no empty slot'); break; }
    const x = box.x + box.width/2, y = box.y + box.height/2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(150 + i*120);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x+2, y: y+1 }] });
    await page.waitForTimeout(80);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);
    const after = await page.evaluate((id) => window.game.world.buildings.get(id).workers.length, id);
    results.push(`hold ${230 + i*120}ms: ${before}->${after}`);
    if (after > before) {
      await page.evaluate((id) => { const b = window.game.world.buildings.get(id); window.game.world.unassignWorker(b.id, b.workers[0]); }, id);
      await page.waitForTimeout(700);
    }
  }
  console.log(results.join('\n'));
  await tapSel(page, '.slot.empty');
  await page.waitForTimeout(300);
  await tapSel(page, '.slot.empty');
  await page.waitForTimeout(700);
  await shot(page, '09-camp-panel-staffed');
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
