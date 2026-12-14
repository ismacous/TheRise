// Stress test: grows a large village, staffs it, then measures frame time,
// draw calls and simulation cost. Runs against software WebGL, so real
// hardware is faster.
//
// The village is *staffed*, foresters and fishermen included: an unstaffed
// one costs a third of a working one and hid every pathfinding problem the
// audit found (a fisherman casting at a shoal out in a lake, foresters walling
// in a storehouse). Watch the worst tick as well as the mean.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const outDir = process.argv[3] ?? '/tmp/claude-0/stress';
mkdirSync(outDir, { recursive: true });

// Playwright finds its own Chromium; CHROME_PATH overrides it if needed.
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
const page = await browser.newPage({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => !!window.game, null, { timeout: 30000 });
// A fresh valley opens with the "name your village" prompt. Nobody is here to
// answer it, and it would sit over every capture.
await page.evaluate(() => window.theRise?.closeDialogs?.());

const built = await page.evaluate(() => {
  const { game: g, RESEARCH, createVillager, workerSlots } = window.theRise;
  const w = g.world;
  w.treasury = 500000;
  for (const id of Object.keys(RESEARCH)) w.research.completed.add(id);

  const defs = [
    'cottage', 'house', 'shack', 'storehouse', 'sawmill', 'woodcutter_camp',
    'gatherer_hut', 'forester_hut', 'market', 'bakery', 'windmill', 'wheat_field',
    'carpenter', 'weaver', 'tavern', 'chapel', 'blacksmith', 'brewery',
  ];
  let placed = 0;
  let attempt = 0;
  for (let r = 4; r < 80 && placed < 240; r += 1) {
    for (let a = 0; a < 72 && placed < 240; a++) {
      const ang = (a / 72) * Math.PI * 2;
      const x = Math.round(w.startX + Math.cos(ang) * r);
      const y = Math.round(w.startY + Math.sin(ang) * r);
      const def = defs[attempt++ % defs.length];
      if (!w.canPlace(def, x, y).ok) continue;
      if (w.place(def, x, y, placed % 4, true)) placed++;
    }
  }

  // Fishermen and foresters need a shore and a camp: look for them on purpose
  // rather than hoping the ring above happens to land on one.
  const extra = (def, count, maxR) => {
    let n = 0;
    for (let r = 4; r < maxR && n < count; r++) {
      for (let a = 0; a < 96 && n < count; a++) {
        const ang = (a / 96) * Math.PI * 2;
        const x = Math.round(w.startX + Math.cos(ang) * r);
        const y = Math.round(w.startY + Math.sin(ang) * r);
        if (!w.canPlace(def, x, y).ok) continue;
        if (w.buildingList.some((b) => b.def === def && Math.hypot(b.cx - x, b.cy - y) < 10)) continue;
        if (w.place(def, x, y, 0, true)) n++;
      }
    }
    return n;
  };
  const fishers = extra('fisher_hut', 6, 90);
  const foresters = extra('forester_hut', 4, 90);

  // Populate directly: growing 400 villagers through births would take hours.
  // Hunger is staggered as in a village that grew: four hundred people created
  // in the same instant all get hungry in the same tick, which measures the
  // larder search four hundred times over rather than the village.
  for (let i = 0; i < 400; i++) {
    const v = createVillager(w, w.startX + (Math.random() - 0.5) * 30, w.startY + (Math.random() - 0.5) * 30, 18 + Math.random() * 25);
    v.satiety = 40 + Math.random() * 60;
    v.energy = 50 + Math.random() * 50;
  }

  // Hiring is the player's job, so a script must do it: three adults in four
  // get a post, fishermen and foresters first so they are never left out.
  const adults = w.villagers.filter((v) => v.profession !== 'child').length;
  const order = [...w.buildingList].sort((a, b) => (a.def === 'fisher_hut' || a.def === 'forester_hut' ? -1 : 0) - (b.def === 'fisher_hut' || b.def === 'forester_hut' ? -1 : 0));
  let employed = 0;
  for (const b of order) {
    if (b.def === 'town_hall') continue;
    while (employed < adults * 0.75 && b.workers.length < workerSlots(b) && w.assignWorker(b.id)) employed++;
  }
  const huts = (def) => w.buildingList.filter((b) => b.def === def);
  const staffed = (def) => huts(def).reduce((n, b) => n + b.workers.length, 0);
  return {
    placed: placed + fishers + foresters,
    buildings: w.buildingList.length,
    population: w.villagers.length,
    employed,
    fisherHuts: huts('fisher_hut').length,
    fishermen: staffed('fisher_hut'),
    foresterHuts: huts('forester_hut').length,
    foresters: staffed('forester_hut'),
  };
});

await page.evaluate(() => window.game.setSpeed(4));
await page.waitForTimeout(25000);

// Then let the village live a few minutes of game time, headless and fast:
// foresters wall villages in and fishermen give up on shoals over minutes, not
// seconds, and a measure taken straight after the founding sees none of it.
const warmupTicks = Number(process.env.STRESS_WARMUP_TICKS ?? 3000);
await page.evaluate((n) => {
  for (let i = 0; i < n; i++) window.game.sim.tick(0.1);
}, warmupTicks);

const sample = await page.evaluate(async (warmupTicks) => {
  const g = window.game;
  const w = g.world;

  // Measure simulation cost alone: the mean and the worst tick.
  const ticks = 300;
  let worst = 0;
  const searches0 = w.pathfinder.searches;
  const t0 = performance.now();
  for (let i = 0; i < ticks; i++) {
    const a = performance.now();
    g.sim.tick(0.1);
    worst = Math.max(worst, performance.now() - a);
  }
  const simMs = (performance.now() - t0) / ticks;

  // Measure frame time over two seconds of real rendering.
  const frames = [];
  await new Promise((resolve) => {
    let last = performance.now();
    let n = 0;
    const step = (now) => {
      frames.push(now - last);
      last = now;
      if (++n < 120) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
  frames.sort((a, b) => a - b);
  const median = frames[Math.floor(frames.length / 2)];
  const p95 = frames[Math.floor(frames.length * 0.95)];

  return {
    warmupMinutes: Number(((warmupTicks / 600) + 100 / 60).toFixed(1)),
    population: w.stats.population,
    buildings: w.buildingList.length,
    nodes: w.nodes.size,
    haulJobs: w.haulJobs.length,
    simMsPerTick: Number(simMs.toFixed(3)),
    simWorstTickMs: Number(worst.toFixed(2)),
    pathSearchesPerTick: Number(((w.pathfinder.searches - searches0) / ticks).toFixed(2)),
    pathRefused: w.pathfinder.rejected,
    medianFrameMs: Number(median.toFixed(2)),
    p95FrameMs: Number(p95.toFixed(2)),
    fps: Number((1000 / median).toFixed(1)),
    drawCalls: g.renderer.renderer.info.render.calls,
    triangles: g.renderer.renderer.info.render.triangles,
    geometries: g.renderer.renderer.info.memory.geometries,
    textures: g.renderer.renderer.info.memory.textures,
  };
}, warmupTicks);

await page.evaluate(() => window.game.focusOn(window.game.world.startX, window.game.world.startY, 60));
await page.waitForTimeout(2500);
await page.screenshot({ path: `${outDir}/big-village.png` });

console.log(JSON.stringify({ built, sample, errors: errors.slice(0, 5) }, null, 2));
await browser.close();
