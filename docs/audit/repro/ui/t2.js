const { launch, shot, tapSel } = require('./lib');
(async () => {
  const { browser, page, logs } = await launch();
  await page.goto('http://127.0.0.1:4175/');
  await page.waitForFunction(() => window.theRise && document.querySelector('.dialog-input'), null, { timeout: 60000 });
  await page.waitForTimeout(500);
  await page.locator('.dialog-input').fill('');
  await page.keyboard.type('Bourg 2 rives b');
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ val: document.querySelector('.dialog-input').value, speed: window.game.speed, sheet: window.game.openSheetId }));
  console.log('after typing', st);
  await shot(page, '02-typing-in-dialog');
  await tapSel(page, '.dialog .btn.primary');
  await page.waitForTimeout(800);
  await shot(page, '03-first-screen');
  // measure HUD
  const m = await page.evaluate(() => {
    const out = [];
    for (const sel of ['.speed-btn', '.dock-btn', '.res-chip', '.res-gauge', '.map-button', '.objective-chip', '.vital', '.sheet-close']) {
      for (const n of document.querySelectorAll(sel)) { const r = n.getBoundingClientRect(); out.push(`${sel} ${n.textContent.trim().slice(0,20)} ${Math.round(r.width)}x${Math.round(r.height)} @${Math.round(r.x)},${Math.round(r.y)}`); }
    }
    return out;
  });
  console.log(m.join('\n'));
  console.log(await page.evaluate(() => ({ name: window.game.world.villageName, speed: window.game.speed })));
  console.log(logs.filter(l => !l.includes('GL Driver')).join('\n'));
  await browser.close();
})();
