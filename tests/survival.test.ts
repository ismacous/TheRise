import { describe, expect, it } from 'vitest';
import { GOODS, type GoodId } from '../src/data/goods';
import { RELIEF } from '../src/data/relief';
import { findFoodSource } from '../src/sim/behaviour';
import { igniteBuilding } from '../src/sim/events';
import { removeVillager } from '../src/sim/population';
import { deserialize, serialize } from '../src/sim/save';
import { computeStats, createNewGame, type Simulation } from '../src/sim/simulation';
import { priorityOf, setPriority } from '../src/sim/staffing';
import { createVillager } from '../src/sim/villagers';
import type { BuildingId } from '../src/data/buildings';
import type { Building } from '../src/sim/types';
import type { World } from '../src/sim/world';

function run(sim: Simulation, seconds: number, each?: () => void): void {
  const steps = Math.round(seconds / 0.1);
  for (let i = 0; i < steps; i++) {
    sim.tick(0.1);
    each?.();
  }
}

function spotNear(w: World, def: BuildingId, cx: number, cy: number, rmin = 2): [number, number] | null {
  for (let r = rmin; r < 40; r++) {
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        if (Math.abs(i) !== r && Math.abs(j) !== r) continue;
        const x = Math.round(cx + i);
        const y = Math.round(cy + j);
        if (w.canPlace(def, x, y).ok) return [x, y];
      }
    }
  }
  return null;
}

function placeNear(w: World, def: BuildingId, cx: number, cy: number, instant = true): Building {
  const s = spotNear(w, def, cx, cy);
  if (!s) throw new Error(`no spot for ${def}`);
  const b = w.place(def, s[0], s[1], 0, instant);
  if (!b) throw new Error(`could not place ${def}`);
  return b;
}

/** Counts everything a building turns out; its meter resets every window. */
function counter(b: Building, good: GoodId): { tick(): void; total: number } {
  let prev = 0;
  const c = {
    total: 0,
    tick(): void {
      const cur = b.output.tally[good] ?? 0;
      c.total += cur >= prev ? cur - prev : cur;
      prev = cur;
    },
  };
  return c;
}

function hallOf(w: World): Building {
  return w.buildingList.find((b) => b.def === 'town_hall')!;
}

function emptyLarders(w: World, keep: Building[] = []): void {
  for (const b of w.buildingList) {
    if (keep.includes(b)) continue;
    for (const g of Object.keys(b.inv)) if (GOODS[g as GoodId].nutrition > 0) delete b.inv[g as GoodId];
  }
  w.refreshStockCache();
}

describe('famine (SIM-C1, JEU-M7)', () => {
  /**
   * Sous 32 de satiété, la faim préemptait tout le monde à chaque tick : sans
   * nourriture dans les dépôts, plus personne ne cueillait et le village
   * s'éteignait avec des baies plein les huttes.
   */
  it('empty depots and everyone starving: the village recovers', () => {
    const sim = createNewGame({ seed: 'famine' });
    const w = sim.world;
    // Le convoi de l'abbaye sauverait le village à lui seul : on le tient à
    // l'écart pour vérifier que les villageois s'en sortent par eux-mêmes.
    w.reliefCooldown = 1e9;
    const hall = hallOf(w);
    const huts: Building[] = [];
    for (let k = 0; k < 2; k++) {
      const hut = placeNear(w, 'gatherer_hut', hall.cx + 10, hall.cy + 8 * k - 4);
      w.assignWorker(hut.id);
      w.assignWorker(hut.id);
      huts.push(hut);
    }
    emptyLarders(w, huts);
    huts[0].inv.berries = 10;
    for (const v of w.villagers) v.satiety = 31;
    const deaths: string[] = [];
    w.emitter.on('villagerDied', ({ cause }) => deaths.push(cause));

    const picked = huts.map((h) => counter(h, 'berries'));
    run(sim, 900, () => picked.forEach((c) => c.tick()));
    computeStats(w);

    expect(picked[0].total + picked[1].total).toBeGreaterThan(100);
    expect(deaths.filter((c) => c === 'faim')).toEqual([]);
    expect(w.stats.population).toBeGreaterThanOrEqual(8);
    expect(w.totalFood()).toBeGreaterThan(20);
  }, 60000);

  it('eats on the spot from a hut when no depot holds food', () => {
    const sim = createNewGame({ seed: 'onsite' });
    const w = sim.world;
    const hall = hallOf(w);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 6, hall.cy);
    emptyLarders(w, [hut]);
    hut.inv.berries = 30;
    const v = w.villagers.find((x) => x.profession !== 'child')!;
    expect(findFoodSource(w, v)).toBe(hut);
    // Un dépôt qui a de quoi manger reste la première adresse.
    w.addToStock('bread', 10);
    expect(findFoodSource(w, v)).not.toBe(hut);
  });

  /** Affamés, ils changeaient de destination à chaque tick et piétinaient. */
  it('does not retarget starving villagers every tick', () => {
    const sim = createNewGame({ seed: 'retarget' });
    const w = sim.world;
    w.reliefCooldown = 1e9;
    for (let i = 0; i < 30; i++) createVillager(w, w.startX + (i % 6) - 3, w.startY + Math.floor(i / 6) - 3, 10);
    run(sim, 10);
    emptyLarders(w);
    const targets = new Map<number, string>();
    let retargets = 0;
    run(sim, 60, () => {
      for (const v of w.villagers) {
        v.satiety = Math.min(v.satiety, 20);
        const k = `${v.targetX.toFixed(1)},${v.targetY.toFixed(1)}`;
        if (targets.get(v.id) !== k) {
          retargets++;
          targets.set(v.id, k);
        }
      }
    });
    // Avant : 10,7 changements par villageois et par seconde.
    expect(retargets / w.villagers.length / 60).toBeLessThan(1);
  }, 30000);
});

describe('no definitive failure (JEU-C3)', () => {
  it('repopulates a village that has lost everyone', () => {
    const sim = createNewGame({ seed: 'ghost-town' });
    const w = sim.world;
    for (const v of [...w.villagers]) removeVillager(w, v, 'départ');
    emptyLarders(w);
    computeStats(w);
    expect(w.stats.population).toBe(0);
    run(sim, 600);
    computeStats(w);
    expect(w.stats.population).toBeGreaterThan(0);
    expect(w.totalFood()).toBeGreaterThan(0);
  }, 60000);

  it('stops the exodus at the population floor', () => {
    const sim = createNewGame({ seed: 'exodus' });
    const w = sim.world;
    emptyLarders(w);
    w.reliefCooldown = 1e9;
    w.eventCooldown = 1e9;
    run(sim, 900, () => {
      for (const v of w.villagers) {
        v.happiness = 5;
        v.happinessTarget = 5;
        v.satiety = Math.min(v.satiety, 20);
        v.health = 100;
      }
    });
    computeStats(w);
    expect(w.stats.population).toBeGreaterThanOrEqual(RELIEF.populationFloor);
  }, 60000);

  it('sends a relief convoy when the larder is empty', () => {
    const sim = createNewGame({ seed: 'convoy' });
    const w = sim.world;
    emptyLarders(w);
    run(sim, 5);
    expect(w.totalFood()).toBeGreaterThanOrEqual(RELIEF.convoyMinFood);
    expect(w.activeEvents.some((e) => e.kind === 'relief_convoy')).toBe(true);
  });
});

describe('berry bushes (JEU-M2)', () => {
  it('a stripped bush lies bare for a while, then grows back', () => {
    const sim = createNewGame({ seed: 'bushes' });
    const w = sim.world;
    const hall = hallOf(w);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy);
    w.assignWorker(hut.id);
    w.assignWorker(hut.id);
    const inRange = (): number => {
      let n = 0;
      w.nodeGrid.query(hut.cx, hut.cy, 13, (node) => {
        if (node.kind === 'berry_bush' && node.alive) n++;
      });
      return n;
    };
    const before = inRange();
    expect(before).toBeGreaterThan(0);
    let stripped = 0;
    run(sim, 1500, () => {
      if (w.tickCount % 50 === 0) {
        w.nodeGrid.query(hut.cx, hut.cy, 13, (node) => {
          if (node.kind === 'berry_bush' && node.growth < 1) stripped++;
        });
      }
    });
    // Avant : un buisson perdu toutes les six minutes, 9 → 3 en 36 minutes.
    expect(inRange()).toBe(before);
    expect(stripped).toBeGreaterThan(0);
  }, 120000);
});

describe('wood at the opening (JEU-M3)', () => {
  it('placing a site on trees and cancelling it yields no free logs', () => {
    const sim = createNewGame({ seed: 'the-rise' });
    const w = sim.world;
    w.refreshStockCache();
    const before = w.stockOf('logs');
    let cycles = 0;
    for (let r = 6; r < 40 && cycles < 10; r++) {
      for (let a = 0; a < 48 && cycles < 10; a++) {
        const x = Math.round(w.startX + Math.cos((a / 48) * Math.PI * 2) * r);
        const y = Math.round(w.startY + Math.sin((a / 48) * Math.PI * 2) * r);
        if (!w.canPlace('storehouse', x, y).ok) continue;
        let trees = 0;
        const [fw, fh] = w.footprint('storehouse', 0);
        for (let j = y; j < y + fh; j++) {
          for (let i = x; i < x + fw; i++) {
            const n = w.nodes.get(w.map.blocker[w.map.idx(i, j)]);
            if (n && n.kind === 'tree') trees++;
          }
        }
        if (trees < 3) continue;
        const b = w.place('storehouse', x, y, 0, false);
        if (!b) continue;
        w.startDemolish(b.id);
        cycles++;
      }
    }
    w.refreshStockCache();
    expect(cycles).toBeGreaterThan(3);
    // Avant : 30 poses et annulations rapportaient 97 rondins.
    expect(w.stockOf('logs')).toBeLessThanOrEqual(before);
  });

  it('the felled timber goes into the site it was cleared for', () => {
    const sim = createNewGame({ seed: 'the-rise' });
    const w = sim.world;
    for (let r = 6; r < 40; r++) {
      for (let a = 0; a < 48; a++) {
        const x = Math.round(w.startX + Math.cos((a / 48) * Math.PI * 2) * r);
        const y = Math.round(w.startY + Math.sin((a / 48) * Math.PI * 2) * r);
        if (!w.canPlace('shack', x, y).ok) continue;
        const [fw, fh] = w.footprint('shack', 0);
        let trees = 0;
        for (let j = y; j < y + fh; j++) {
          for (let i = x; i < x + fw; i++) {
            const n = w.nodes.get(w.map.blocker[w.map.idx(i, j)]);
            if (n && n.kind === 'tree') trees++;
          }
        }
        if (trees < 2) continue;
        const b = w.place('shack', x, y, 0, false)!;
        expect(b.delivered.logs).toBe(trees);
        return;
      }
    }
    throw new Error('no wooded plot found');
  });

  it('the sawmill leaves a reserve of logs for building sites', () => {
    const sim = createNewGame({ seed: 'reserve' });
    const w = sim.world;
    const hall = hallOf(w);
    const mill = placeNear(w, 'sawmill', hall.cx + 7, hall.cy + 5);
    w.assignWorker(mill.id);
    w.assignWorker(mill.id);
    for (const b of w.buildingList) delete b.inv.logs;
    w.refreshStockCache();
    w.addToStock('logs', 15);
    w.refreshStockCache();
    const planks = counter(mill, 'planks');
    run(sim, 90, () => planks.tick());
    w.refreshStockCache();
    expect(w.stockOf('logs')).toBe(15);
    expect(planks.total).toBe(0);

    w.addToStock('logs', 30);
    run(sim, 120, () => planks.tick());
    w.refreshStockCache();
    expect(planks.total).toBeGreaterThan(0);
    expect(w.stockOf('logs')).toBeGreaterThanOrEqual(20);
  }, 30000);
});

describe('staffing (SIM-M6, SIM-m4, automatic assignment)', () => {
  it('keeps the crew after a fire is put out', () => {
    const sim = createNewGame({ seed: 'opening' });
    const w = sim.world;
    const hall = hallOf(w);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4);
    const a = w.assignWorker(hut.id)!;
    const b = w.assignWorker(hut.id)!;
    run(sim, 5);
    igniteBuilding(w, hut);
    let out = false;
    run(sim, 300, () => {
      if (hut.state === 'active') out = true;
    });
    expect(out).toBe(true);
    expect(hut.workers).toContain(a.id);
    expect(hut.workers).toContain(b.id);
  }, 30000);

  it('never offers a villager too old to work', () => {
    const sim = createNewGame({ seed: 'opening' });
    const w = sim.world;
    const hall = hallOf(w);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 12, hall.cy);
    const elder = createVillager(w, hut.cx + 1.5, hut.cy + 1.5, 39);
    expect(w.availableWorkers(hut)).not.toContain(elder);
    expect(w.assignWorker(hut.id)).not.toBe(elder);
  });

  it('staffs new buildings without the player lifting a finger', () => {
    const sim = createNewGame({ seed: 'auto' });
    const w = sim.world;
    const hall = hallOf(w);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4);
    const camp = placeNear(w, 'woodcutter_camp', hall.cx - 10, hall.cy + 6);
    run(sim, 10);
    expect(hut.workers.length).toBe(2);
    expect(camp.workers.length).toBeGreaterThan(0);
  });

  it('feeds first when hands are short', () => {
    const sim = createNewGame({ seed: 'short', startingVillagers: 4 });
    const w = sim.world;
    const hall = hallOf(w);
    const camp = placeNear(w, 'woodcutter_camp', hall.cx - 10, hall.cy + 6);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4);
    expect(priorityOf(hut)).toBe('high');
    expect(priorityOf(camp)).toBe('normal');
    run(sim, 10);
    expect(hut.workers.length).toBe(2);
  });

  it('never undoes a manual assignment', () => {
    const sim = createNewGame({ seed: 'pinned', startingVillagers: 4 });
    const w = sim.world;
    const hall = hallOf(w);
    const store = w.buildingList.find((b) => b.def === 'storehouse')!;
    for (const id of [...store.workers]) w.unassignWorker(store.id, id);
    store.staffCap = undefined;
    const pinned = w.assignWorker(store.id)!;
    expect(pinned).not.toBeNull();
    // Une hutte de cueilleur (priorité haute) en manque de bras : l'automate
    // ira chercher ailleurs, mais pas chez l'ouvrier affecté à la main.
    const huts = [
      placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4),
      placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy - 6),
    ];
    run(sim, 30);
    expect(store.workers).toContain(pinned.id);
    expect(pinned.workId).toBe(store.id);
    // Everyone else who can work went to the huts, poached from the hall and
    // the depot if need be: the automaton did run, it just left the pin alone.
    const able = w.villagers.filter((v) => v.profession !== 'child' && v.age < 38).length;
    const atHuts = huts.reduce((n, h) => n + h.workers.length, 0);
    expect(atHuts).toBe(Math.min(4, able - 1));
  });

  it('leaves a building at priority "none" empty', () => {
    const sim = createNewGame({ seed: 'none' });
    const w = sim.world;
    const hall = hallOf(w);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4);
    setPriority(w, hut, 'none');
    run(sim, 15);
    expect(hut.workers.length).toBe(0);
    setPriority(w, hut, 'normal');
    run(sim, 5);
    expect(hut.workers.length).toBeGreaterThan(0);
    setPriority(w, hut, 'none');
    expect(hut.workers.length).toBe(0);
  });

  it('a player who only stacks buildings, never assigning anyone, survives and produces', () => {
    const sim = createNewGame({ seed: 'naive' });
    const w = sim.world;
    const hall = hallOf(w);
    const deaths: string[] = [];
    w.emitter.on('villagerDied', ({ cause }) => deaths.push(cause));
    const camp = placeNear(w, 'woodcutter_camp', hall.cx - 10, hall.cy + 6, false);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4, false);
    const mill = placeNear(w, 'sawmill', hall.cx + 4, hall.cy - 8, false);
    const berries = counter(hut, 'berries');
    const logs = counter(camp, 'logs');
    // Deux journées de jeu, sans rien affecter.
    run(sim, 1440, () => {
      berries.tick();
      logs.tick();
    });
    computeStats(w);
    expect(camp.state).toBe('active');
    expect(hut.state).toBe('active');
    expect(mill.state).toBe('active');
    expect(berries.total).toBeGreaterThan(0);
    expect(logs.total).toBeGreaterThan(0);
    expect(deaths.filter((c) => c === 'faim')).toEqual([]);
    expect(w.stats.population).toBeGreaterThanOrEqual(10);
  }, 120000);

  it('remembers priorities, pins and closed slots across a save', () => {
    const sim = createNewGame({ seed: 'saved-staff' });
    const w = sim.world;
    const hall = hallOf(w);
    const hut = placeNear(w, 'gatherer_hut', hall.cx + 8, hall.cy + 4);
    const camp = placeNear(w, 'woodcutter_camp', hall.cx - 10, hall.cy + 6);
    setPriority(w, camp, 'low');
    const pinned = w.assignWorker(hut.id)!;
    run(sim, 5);
    const store = w.buildingList.find((b) => b.def === 'storehouse')!;
    if (store.workers.length > 0) w.unassignWorker(store.id, store.workers[0]);
    const cap = store.staffCap;

    const back = deserialize(JSON.parse(JSON.stringify(serialize(sim, { seed: 'saved-staff' })))).world;
    expect(priorityOf(back.buildings.get(camp.id)!)).toBe('low');
    expect(back.buildings.get(hut.id)!.pinned).toContain(pinned.id);
    expect(back.buildings.get(store.id)!.staffCap).toBe(cap);
  });
});
