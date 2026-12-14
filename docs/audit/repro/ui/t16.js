const { start } = require('./common');
(async () => {
  const { browser, page } = await start();
  await page.evaluate(() => { const T = window.theRise; const w = window.game.world; w.modifiers.taxation = true; w.modifiers.tradeTier = 1; w.research.completed.add(T.BUILDINGS.trade_post.requires); w.research.queue.push('r_paths');
    const th = w.buildingList.find(b => b.def==='town_hall');
    for (let r = 4; r < 40; r++) for (let dx = -r; dx <= r; dx++) for (const dy of [-r, r]) { const x = th.x+dx, y = th.y+dy; if (w.canPlace('trade_post', x, y, 0).ok) { const b = w.place('trade_post', x, y, 0); if (b) { b.state='active'; r = 99; break; } } }
  });
  const sheets = ['build','research','trade','people','village','stock','settings','economy'];
  const small = new Map();
  for (const s of sheets) {
    await page.evaluate((s) => window.game.openSheet(s), s); await page.waitForTimeout(400);
    const r = await page.evaluate(() => [...document.querySelectorAll('#ui-root button, #ui-root .card, #ui-root .villager-row, #ui-root input')].filter(n => n.offsetParent).map(n => { const b = n.getBoundingClientRect(); return { c: n.className.split(' ')[0] || n.tagName, w: Math.round(b.width), h: Math.round(b.height), t: (n.textContent||'').trim().slice(0,14) }; }).filter(x => x.h < 44 || x.w < 44));
    for (const x of r) { const k = x.c; const prev = small.get(k); if (!prev || x.h < prev.h) small.set(k, { ...x, sheet: s }); }
  }
  const th = await page.evaluate(() => window.game.world.buildingList.find(b => b.def==='town_hall').id);
  await page.evaluate((id) => window.game.selectBuilding(id), th); await page.waitForTimeout(400);
  const r = await page.evaluate(() => [...document.querySelectorAll('#ui-root button, #ui-root input')].filter(n => n.offsetParent).map(n => { const b = n.getBoundingClientRect(); return { c: n.className.split(' ')[0] || n.tagName, w: Math.round(b.width), h: Math.round(b.height), t: (n.textContent||'').trim().slice(0,14) }; }).filter(x => x.h < 44 || x.w < 44));
  for (const x of r) { const k = x.c; const prev = small.get(k); if (!prev || x.h < prev.h) small.set(k, { ...x, sheet: 'building' }); }
  for (const [k, v] of small) console.log(`${k.padEnd(14)} ${v.w}x${v.h}  "${v.t}"  (${v.sheet})`);
  await browser.close();
})();
