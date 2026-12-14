const { start, tapText, shot, tapSel } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  await tapText(page, '.dock-btn', 'Bâtir');
  await page.waitForTimeout(400);
  await tapText(page, '.card', 'Camp de bûcherons');
  await page.waitForTimeout(600);
  await shot(page, '04-placement-banner');
  const banner = await page.evaluate(() => {
    const out=[]; for (const n of document.querySelectorAll('.build-banner .btn, .build-banner')) { const r=n.getBoundingClientRect(); out.push(`${n.className} ${n.textContent.slice(0,30)} ${Math.round(r.width)}x${Math.round(r.height)} @${Math.round(r.x)},${Math.round(r.y)}`);} return out; });
  console.log(banner.join('\n'));
  console.log(await page.evaluate(() => window.game.placementInfo));
  // tap some forest spots until valid
  const tries = [[206,300],[120,350],[300,350],[206,250],[100,250],[320,250]];
  for (const [x,y] of tries) {
    await page.touchscreen.tap(x,y); await page.waitForTimeout(300);
    const info = await page.evaluate(() => window.game.placementInfo);
    console.log(x,y,info);
    if (info && info.valid) break;
  }
  await shot(page, '05-placement-aimed');
  await tapText(page, '.build-banner .btn', 'Construire ici');
  await page.waitForTimeout(600);
  await shot(page, '06-after-confirm');
  console.log(await page.evaluate(() => ({ sheet: window.game.openSheetId, b: window.game.world.buildingList.map(b => b.def + ':' + b.state) })));
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
