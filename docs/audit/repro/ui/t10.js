const { start, shot, tapSel, tapText } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  await page.evaluate(() => { window.game.world.time.dayFraction = 0.93; });
  await page.waitForTimeout(2500);
  await shot(page, '38-nuit');
  await page.evaluate(() => window.game.openSheet('build')); await page.waitForTimeout(600);
  await shot(page, '39-nuit-panneau');
  await page.evaluate(() => window.game.closeSheet());
  // trade unlocked: place a trade post via API + tier 2
  await page.evaluate(() => {
    const w = window.game.world; w.modifiers.tradeTier = 2; w.treasury = 500;
    for (const g of ['planks','bread','tools','furniture']) { try { w.addToStock ? 0 : 0; } catch(e){} }
  });
  const placed = await page.evaluate(() => {
    const w = window.game.world;
    const th = w.buildingList.find(b => b.def==='town_hall');
    for (let r = 4; r < 30; r++) for (let dx = -r; dx <= r; dx++) for (const dy of [-r, r]) {
      const x = th.x + dx, y = th.y + dy;
      if (w.canPlace('trade_post', x, y, 0).ok) { const b = w.place('trade_post', x, y, 0); if (b) { b.state = 'active'; b.buildProgress = 1e9; return [x, y, b.id]; } }
    }
    return null;
  });
  console.log('trade post', placed);
  await page.waitForTimeout(500);
  await tapSel(page, '.dock-btn[data-sheet="trade"]'); await page.waitForTimeout(700);
  await shot(page, '40-commerce');
  await page.evaluate(() => document.querySelector('.sheet-body').scrollTop = 600); await page.waitForTimeout(700);
  await shot(page, '41-commerce-scroll');
  const btns = await page.evaluate(() => [...document.querySelectorAll('.mini-btn')].slice(0,4).map(b => { const r = b.getBoundingClientRect(); return `${b.textContent} ${Math.round(r.width)}x${Math.round(r.height)} disabled=${b.disabled} title=${b.title}`; }));
  console.log(btns.join('\n'));
  // buy x10 first enabled
  const before = await page.evaluate(() => [window.game.world.treasury, window.game.world.contracts.length]);
  const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('.mini-btn.buy')].find(b => !b.disabled); if (!b) return false; const r = b.getBoundingClientRect(); window.__bx = [r.x + r.width/2, r.y + r.height/2]; return true; });
  if (ok) { const [x,y] = await page.evaluate(() => window.__bx); await page.touchscreen.tap(x,y); await page.waitForTimeout(700); }
  console.log('buy before/after', before, await page.evaluate(() => [window.game.world.treasury, window.game.world.contracts.length, [...document.querySelectorAll('.toast')].map(t=>t.textContent)]));
  await page.evaluate(() => document.querySelector('.sheet-body').scrollTop = 0); await page.waitForTimeout(700);
  await shot(page, '42-commerce-caravane');
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
