const { start, shot, tapSel } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  const placed = await page.evaluate(() => {
    const T = window.theRise; const w = window.game.world;
    const req = T.BUILDINGS.trade_post.requires; if (req) w.research.completed.add(req);
    w.modifiers.tradeTier = 2; w.treasury = 500;
    const th = w.buildingList.find(b => b.def==='town_hall');
    for (let r = 4; r < 40; r++) for (let dx = -r; dx <= r; dx++) for (const dy of [-r, r]) {
      const x = th.x + dx, y = th.y + dy; const c = w.canPlace('trade_post', x, y, 0);
      if (c.ok) { const b = w.place('trade_post', x, y, 0); if (b) { b.state = 'active'; return [req, x, y, b.id]; } }
    }
    return [req, w.canPlace('trade_post', th.x+6, th.y, 0).reason];
  });
  console.log('trade post', placed);
  await page.waitForTimeout(800);
  await tapSel(page, '.dock-btn[data-sheet="trade"]'); await page.waitForTimeout(700);
  const ok = await page.evaluate(() => { const b = [...document.querySelectorAll('.mini-btn.buy')].find(b => !b.disabled); if (!b) return false; const r = b.getBoundingClientRect(); window.__bx = [r.x + r.width/2, r.y + r.height/2]; return b.parentElement.textContent; });
  console.log('buy target', ok);
  const before = await page.evaluate(() => [Math.round(window.game.world.treasury), window.game.world.contracts.length]);
  if (ok) { const [x,y] = await page.evaluate(() => window.__bx); await page.touchscreen.tap(x,y); await page.waitForTimeout(700); }
  console.log('buy before/after', before, await page.evaluate(() => [Math.round(window.game.world.treasury), window.game.world.contracts.length, [...document.querySelectorAll('.toast')].map(t=>t.textContent)]));
  await shot(page, '42-commerce-caravane');
  // sell planks x10
  const s = await page.evaluate(() => { const b = [...document.querySelectorAll('.mini-btn.sell')].find(b => !b.disabled); if (!b) return false; const r = b.getBoundingClientRect(); window.__bx = [r.x + r.width/2, r.y + r.height/2]; return b.parentElement.textContent; });
  console.log('sell target', s);
  if (s) { const [x,y] = await page.evaluate(() => window.__bx); await page.touchscreen.tap(x,y); await page.waitForTimeout(700); }
  console.log('after sell', await page.evaluate(() => [Math.round(window.game.world.treasury), window.game.world.contracts.map(c => c.direction + ' ' + c.amount + ' ' + c.good), window.game.world.stockOf('planks'), [...document.querySelectorAll('.toast')].map(t=>t.textContent)]));
  await shot(page, '43-commerce-vente');
  await browser.close();
})();
