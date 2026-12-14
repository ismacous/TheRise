import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { BuildingId } from '../src/data/buildings';
import type { World } from '../src/sim/world';

/**
 * Reopening the app is a fresh module context: every counter kept at module
 * level starts over while the save still holds the ids it handed out. These
 * tests reload in a brand new module graph (`vi.resetModules()`), which is the
 * only way to catch that in a single test process.
 */
async function freshModules() {
  vi.resetModules();
  const simulation = await import('../src/sim/simulation');
  const save = await import('../src/sim/save');
  const economy = await import('../src/sim/economy');
  const levels = await import('../src/sim/levels');
  const world = await import('../src/sim/world');
  return { ...simulation, ...save, ...economy, ...levels, DAY_SECONDS: world.DAY_SECONDS };
}

type Modules = Awaited<ReturnType<typeof freshModules>>;

const NATURAL = 1_000_000;

function place(m: Modules, w: World, def: BuildingId, node?: string, minNodes = 6) {
  for (let r = 3; r < 60; r++) {
    for (let a = 0; a < 48; a++) {
      const ang = (a / 48) * Math.PI * 2;
      const x = Math.round(w.startX + Math.cos(ang) * r);
      const y = Math.round(w.startY + Math.sin(ang) * r);
      if (!w.canPlace(def, x, y).ok) continue;
      if (node) {
        let n = 0;
        w.nodeGrid.query(x, y, 12, (c) => {
          if (c.kind === node && c.alive) n++;
        });
        if (n < minNodes) continue;
      }
      const b = w.place(def, x, y, 0, true);
      if (b) {
        while (b.workers.length < m.workerSlots(b) && w.assignWorker(b.id)) { /* staff it */ }
        return b;
      }
    }
  }
  return null;
}

/**
 * Plays a full day on a freshly loaded world and checks that no id handed out
 * after the load lands on one the save already held.
 */
function playDayAndCheck(m: Modules, sim: InstanceType<Modules['Simulation']>) {
  const w = sim.world;
  const loaded = new Map([...w.nodes].map(([id, n]) => [id, n]));
  const maxLoadedNatural = Math.max(NATURAL - 1, ...[...loaded.keys()].filter((id) => id >= NATURAL));

  let collisions = 0;
  const set = w.nodes.set.bind(w.nodes);
  w.nodes.set = (id, n) => {
    const there = w.nodes.get(id);
    if (there && there !== n) collisions++;
    return set(id, n);
  };

  for (let i = 0; i < m.DAY_SECONDS / 0.1; i++) sim.tick(0.1);

  let replaced = 0;
  for (const [id, n] of loaded) {
    const now = w.nodes.get(id);
    if (now && now !== n) replaced++;
  }
  // A tile blocked by a node that is gone, or sits elsewhere, is an invisible
  // wall that never clears.
  let ghostWalls = 0;
  for (let i = 0; i < w.map.blocker.length; i++) {
    const id = w.map.blocker[i];
    if (id === -1) continue;
    const n = w.nodes.get(id);
    if (!n || w.map.idx(Math.floor(n.x), Math.floor(n.y)) !== i) ghostWalls++;
  }
  const newNatural = [...w.nodes.keys()].filter((id) => id >= NATURAL && !loaded.has(id));

  expect(collisions, 'ids de nœuds réattribués après rechargement').toBe(0);
  expect(replaced, 'nœuds sauvegardés écrasés par un nouveau de même id').toBe(0);
  expect(ghostWalls, 'cases bloquées par un nœud fantôme').toBe(0);
  expect(newNatural.length, 'le forestier n’a rien planté').toBeGreaterThan(0);
  for (const id of newNatural) expect(id).toBeGreaterThan(maxLoadedNatural);
}

describe('reload in a fresh module context', () => {
  it('plays a full day after a reload without a single id collision', async () => {
    // ── First run of the app ───────────────────────────────────────────────
    let m = await freshModules();
    const gen = { seed: 'reload', width: 128, height: 128 };
    const sim = m.createNewGame(gen);
    const w = sim.world;
    w.research.completed.add('r_forestry');
    w.research.completed.add('r_trade_post');
    w.modifiers.tradeTier = 1;
    expect(place(m, w, 'trade_post')).toBeTruthy();
    place(m, w, 'woodcutter_camp', 'tree', 30);
    expect(place(m, w, 'forester_hut', 'tree', 10)).toBeTruthy();
    for (let i = 0; i < 600; i++) sim.tick(0.1);
    w.addToStock('planks', 40);
    w.refreshStockCache();
    expect(m.orderSell(w, 'aubepine', 'planks', 5).ok).toBe(true);
    const oldContracts = w.contracts.map((c) => c.id);
    // The newest building goes: its id must stay retired.
    const shack = place(m, w, 'shack')!;
    w.removeBuilding(shack.id, false);
    const savedNatural = [...w.nodes.keys()].filter((id) => id >= NATURAL);
    expect(savedNatural.length, 'aucune pousse avant la sauvegarde').toBeGreaterThan(0);
    const json = JSON.stringify(m.serialize(sim, gen));

    // ── The app is reopened ────────────────────────────────────────────────
    m = await freshModules();
    const loaded = m.deserialize(JSON.parse(json));
    const lw = loaded.world;
    expect(lw.contracts.map((c) => c.id)).toEqual(oldContracts);

    const again = place(m, lw, 'shack')!;
    expect(again.id, 'id de bâtiment démoli réutilisé').toBeGreaterThan(shack.id);
    lw.addToStock('planks', 40);
    lw.refreshStockCache();
    expect(m.orderSell(lw, 'aubepine', 'planks', 5).ok).toBe(true);
    const fresh = lw.contracts[lw.contracts.length - 1];
    expect(oldContracts, 'id de caravane réutilisé').not.toContain(fresh.id);

    playDayAndCheck(m, loaded);
  }, 120_000);
});

describe('reference save', () => {
  /**
   * `tests/fixtures/save-v8.json` was written by the version 8 code, before
   * the save format had migrations. It must keep loading in every later
   * version: if this test breaks, a migration is missing or wrong — do not
   * regenerate the fixture to make it pass.
   */
  it('loads the frozen version 8 save through the migrations', async () => {
    const raw = JSON.parse(readFileSync(new URL('./fixtures/save-v8.json', import.meta.url), 'utf8'));
    expect(raw.version).toBe(8);
    const m = await freshModules();
    const sim = m.deserialize(raw);
    const w = sim.world;
    expect(w.buildingList.length).toBe(18);
    expect(w.villagers.length).toBe(11);
    expect(w.contracts.length).toBe(1);
    expect(w.contracts[0].good).toBe('planks');
    expect(w.buildingList.some((b) => b.def === 'forester_hut')).toBe(true);
    expect(w.research.queue).toEqual(['r_paths']);
    expect([...w.research.completed].sort()).toEqual(['r_forestry', 'r_trade_post']);
    // Every villager still points at buildings that exist.
    for (const v of w.villagers) {
      if (v.homeId) expect(w.buildings.has(v.homeId)).toBe(true);
      if (v.workId) expect(w.buildings.has(v.workId)).toBe(true);
    }
    playDayAndCheck(m, sim);
    expect(w.villagers.length).toBeGreaterThan(0);
  }, 120_000);
});
