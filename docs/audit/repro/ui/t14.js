const { start, shot } = require('./common');
(async () => {
  {
    const { browser, page } = await start();
    await page.addStyleTag({ content: ':root{--safe-top:40px !important;--safe-bottom:24px !important;}' });
    await page.waitForTimeout(500);
    await shot(page, '49-safe-area-simulee');
    await page.evaluate(() => window.game.openSheet('research')); await page.waitForTimeout(600);
    await shot(page, '50-safe-area-savoir');
    await browser.close();
  }
  {
    const { browser, page } = await start({ viewport: { width: 915, height: 412 } });
    await page.waitForTimeout(500);
    await shot(page, '51-paysage');
    await page.evaluate(() => window.game.openSheet('build')); await page.waitForTimeout(600);
    await shot(page, '52-paysage-batir');
    await browser.close();
  }
})();
