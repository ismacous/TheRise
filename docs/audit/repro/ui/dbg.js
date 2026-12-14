const { start, tapText, shot, tapSel, placeViaUi, GRID } = require('./common');
(async () => {
  const { browser, page, logs } = await start();
  const id = await placeViaUi(page, 'Camp de bûcherons', GRID);
  console.log(id, await page.evaluate(() => [window.game.openSheetId, document.querySelector('.sheet').className, document.querySelectorAll('.sheet-close').length]));
  await shot(page, 'dbg');
  await browser.close();
})();
