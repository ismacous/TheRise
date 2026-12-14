const { open, OUT } = require('./common.cjs');
(async () => {
  const { browser, page } = await open();
  await page.waitForTimeout(3000);
  const r = await page.evaluate(async () => {
    const g = window.theRise.game; g.setSpeed(0); g.world.time.dayFraction = 0.5; document.getElementById('ui-root').style.display = 'none';
    const gr = g.renderer; const R = gr.renderer; const gl = R.getContext();
    const wait = () => new Promise(r => setTimeout(r, 300));
    await wait();
    // pick ground under screen point and read terrain vertex color nearest
    const p = gr.pickGround(200, 800);
    const m = g.world.map; const tx = Math.floor(p.x), ty = Math.floor(p.z);
    const read = () => { gr.render(); const px = new Uint8Array(4); gl.readPixels(200, R.domElement.height - 800, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return Array.from(px.slice(0, 3)); };
    const lit = read();
    const T = window.theRise.game.renderer.terrain;
    const mat = T.material;
    const THREE_Basic = gr.markers.ringMat.constructor; // MeshBasicMaterial
    const basic = new THREE_Basic({ vertexColors: true });
    T.meshes.forEach(ms => ms.material = basic);
    const unlitTone = read();
    R.toneMapping = 0; basic.needsUpdate = true;
    const unlitRaw = read();
    return { tile: [tx, ty], terrain: m.terrain[m.idx(tx, ty)], road: m.road[m.idx(tx, ty)], lit, unlitTone, unlitRaw, grassPalette: gr.palette.grass.getHexString(), sunColor: gr.sun.color.getHexString(), sunPos: gr.sun.position.clone().sub(gr.controls.target).normalize().toArray().map(v => +v.toFixed(2)) };
  });
  console.log(JSON.stringify(r));
  await browser.close();
})();
