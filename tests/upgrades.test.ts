import { describe, expect, it } from 'vitest';
import { ALL_BUILDING_IDS, BUILDINGS, type BuildingId } from '../src/data/buildings';
import type { GoodId } from '../src/data/goods';
import { ALL_RESEARCH_IDS, type ResearchId } from '../src/data/research';
import { startBumperCrop, startWanderingFamily } from '../src/sim/events';
import { housingCapacity, workerSlots } from '../src/sim/levels';
import { computeModifiers } from '../src/sim/modifiers';
import { batchOutputs } from '../src/sim/recipes';
import { researchSpeed } from '../src/sim/research';
import { computeStats, createNewGame } from '../src/sim/simulation';
import type { Building, ResourceNode } from '../src/sim/types';
import {
  ADULT_AGE,
  createVillager,
  extraYields,
  happinessTarget,
  OLD_AGE,
  yieldFromNode,
} from '../src/sim/villagers';
import type { World } from '../src/sim/world';

function study(w: World, ...ids: ResearchId[]): void {
  for (const id of ids) w.research.completed.add(id);
  w.modifiers = computeModifiers(w.research.completed);
}

/** First spot around the start, ring by ring, where `accept` agrees too. */
function placeAround(
  w: World,
  def: BuildingId,
  accept: (x: number, y: number) => boolean = () => true,
  from = 4,
): Building | null {
  for (let r = from; r < 70; r++) {
    for (let a = 0; a < 72; a++) {
      const x = Math.round(w.startX + Math.cos((a / 72) * Math.PI * 2) * r);
      const y = Math.round(w.startY + Math.sin((a / 72) * Math.PI * 2) * r);
      if (!w.canPlace(def, x, y).ok || !accept(x, y)) continue;
      const b = w.place(def, x, y, 0, true);
      if (b) return b;
    }
  }
  return null;
}

function staff(w: World, b: Building): Building {
  while (b.workers.length < workerSlots(b)) if (!w.assignWorker(b.id)) break;
  return b;
}

/**
 * A new game whose storehouse has room to become a warehouse, staffed, with
 * the materials in stock. Not every seed leaves the room.
 */
function depotReadyToGrow(seed: string) {
  for (let i = 0; i < 12; i++) {
    const sim = createNewGame({ seed: `${seed}-${i}` });
    const w = sim.world;
    study(w, 'r_logistics');
    w.addToStock('planks', 60);
    w.addToStock('stone', 40);
    w.refreshStockCache();
    w.treasury = 200;
    const store = w.buildingList.find((b) => b.def === 'storehouse')!;
    if (!w.canUpgrade(store).ok) continue;
    staff(w, store);
    return { sim, w, store };
  }
  throw new Error(`aucune graine ${seed}-* ne laisse grandir l'entrepôt`);
}

/**
 * An improvement used to be paid twice: once when the builders started, and
 * again when the new building was "placed" at the end. If the treasury had
 * been spent in between, the second charge failed and the improvement was
 * simply lost — coin, materials and porters with it, without a word.
 */
describe('a family upgrade', () => {
  it('costs its price once', () => {
    const sim = createNewGame({ seed: 'upgrade-once' });
    const w = sim.world;
    study(w, 'r_cottages');
    w.addToStock('planks', 40);
    w.addToStock('stone', 40);
    w.refreshStockCache();
    const shack = w.buildingList.find((b) => b.def === 'shack' && b.state === 'active')!;
    w.treasury = 100;

    expect(w.startUpgrade(shack.id)).toBe(true);
    w.finishUpgrade(shack.id);

    expect(w.buildingList.some((b) => b.def === 'cottage')).toBe(true);
    expect(100 - w.treasury).toBe(BUILDINGS.cottage.goldCost);
  });

  it('still finishes when the treasury was spent while the builders worked', () => {
    const { w, store } = depotReadyToGrow('upgrade-spent');
    const porters = store.workers.length;
    expect(porters).toBeGreaterThan(0);
    w.treasury = BUILDINGS.warehouse.goldCost;

    expect(w.startUpgrade(store.id)).toBe(true);
    w.treasury = 0;
    w.finishUpgrade(store.id);

    const warehouse = w.buildingList.find((b) => b.def === 'warehouse');
    expect(warehouse).toBeTruthy();
    expect(warehouse!.workers.length).toBe(porters);
    expect(w.treasury).toBe(0);
  });

  it('gives everything back, and says so, when the ground was taken meanwhile', () => {
    const { w, store } = depotReadyToGrow('upgrade-blocked');
    const porters = [...store.workers];
    const planks = w.stockOf('planks');
    const stone = w.stockOf('stone');

    expect(w.startUpgrade(store.id)).toBe(true);
    // Something goes up on the strip the bigger depot needed.
    const [nw, nh] = BUILDINGS.warehouse.size;
    const nx = store.x - Math.floor((nw - store.w) / 2);
    const ny = store.y - Math.floor((nh - store.h) / 2);
    let blocked: [number, number] | null = null;
    for (let j = ny; j < ny + nh && !blocked; j++) {
      for (let i = nx; i < nx + nw && !blocked; i++) {
        const inside = i >= store.x && i < store.x + store.w && j >= store.y && j < store.y + store.h;
        if (!inside) blocked = [i, j];
      }
    }
    w.map.setOccupancy(blocked![0], blocked![1], 1, 1, 999_999);
    const notes = w.notifications.length;
    w.finishUpgrade(store.id);

    // The depot is still there, the same one, with its people…
    expect(w.buildings.get(store.id)?.def).toBe('storehouse');
    expect(w.buildingList.some((b) => b.def === 'warehouse')).toBe(false);
    expect(store.workers).toEqual(porters);
    // …and the bill is back in the coffers.
    w.refreshStockCache();
    expect(w.treasury).toBe(200);
    expect(w.stockOf('planks')).toBe(planks);
    expect(w.stockOf('stone')).toBe(stone);
    expect(w.notifications.length).toBeGreaterThan(notes);
    expect(w.notifications[w.notifications.length - 1].tone).toBe('bad');
  });

  it('is refunded when the player calls the builders off', () => {
    const sim = createNewGame({ seed: 'upgrade-cancel' });
    const w = sim.world;
    study(w, 'r_cottages');
    w.addToStock('planks', 40);
    w.addToStock('stone', 40);
    w.refreshStockCache();
    const shack = w.buildingList.find((b) => b.def === 'shack' && b.state === 'active')!;
    w.treasury = 100;
    const planks = w.stockOf('planks');

    expect(w.startUpgrade(shack.id)).toBe(true);
    w.cancelUpgrade(shack.id);
    w.refreshStockCache();

    expect(w.treasury).toBe(100);
    expect(w.stockOf('planks')).toBe(planks);
  });
});

/**
 * A building with a next tier only ever climbed by becoming that tier. Where
 * the tier could not stand — a water sawmill away from the river, a deep mine
 * that wanted coal under an iron mine — it never climbed at all.
 */
describe('a building whose next tier cannot stand where it is', () => {
  it('takes in-place levels instead: the inland sawmill', () => {
    const sim = createNewGame({ seed: 'inland-sawmill' });
    const w = sim.world;
    study(w, 'r_master_builders', 'r_water_power');
    w.treasury = 5000;
    w.addToStock('logs', 100);
    w.refreshStockCache();
    const mill = placeAround(w, 'sawmill', (x, y) => !w.map.touchesWater(x - 1, y - 1, 5, 5))!;
    expect(mill).toBeTruthy();

    expect(w.climbsInPlace(mill)).toBe(true);
    expect(w.upgradeTarget(mill)?.toDef).toBeNull();
    expect(w.upgradeTarget(mill)?.toLevel).toBe(2);
    expect(w.canUpgrade(mill).ok).toBe(true);
    expect(w.startUpgrade(mill.id)).toBe(true);
    w.finishUpgrade(mill.id);
    expect(mill.level).toBe(2);
    expect(mill.def).toBe('sawmill');
  });

  it('keeps the tier swap where the tier fits: the riverside sawmill', () => {
    const sim = createNewGame({ seed: 'river-sawmill' });
    const w = sim.world;
    study(w, 'r_master_builders', 'r_water_power');
    const mill = placeAround(w, 'sawmill', (x, y) => w.map.touchesWater(x, y, 3, 3))!;
    expect(mill).toBeTruthy();
    expect(w.climbsInPlace(mill)).toBe(false);
    expect(w.upgradeTarget(mill)?.toDef).toBe('water_sawmill');
  });

  it('digs any vein deeper, not only coal', () => {
    const sim = createNewGame({ seed: 'deep-veins' });
    const w = sim.world;
    study(w, ...ALL_RESEARCH_IDS);
    w.treasury = 100_000;
    let tried = 0;
    for (const n of w.nodes.values()) {
      if (tried >= 12) break;
      if (n.kind !== 'iron_vein' && n.kind !== 'gold_vein') continue;
      const def: BuildingId = n.kind === 'iron_vein' ? 'iron_mine' : 'gold_mine';
      for (const [dx, dy] of [[-1, -1], [-2, -1], [-1, -2], [0, 0], [-2, -2]]) {
        const x = Math.floor(n.x) + dx;
        const y = Math.floor(n.y) + dy;
        if (!w.canPlace(def, x, y).ok) continue;
        const mine = w.place(def, x, y, 0, true);
        if (!mine) continue;
        for (const g of ['planks', 'iron_ingot', 'tools'] as GoodId[]) w.addToStock(g, 40);
        w.refreshStockCache();
        tried++;
        const reason = w.canUpgrade(mine).reason;
        expect(reason, `${def} en ${x},${y}`).not.toMatch(/gisement/);
        // Either it becomes a deep mine, or it climbs where it is.
        expect(w.upgradeTarget(mine), `${def} en ${x},${y} ne progresse plus`).toBeTruthy();
        break;
      }
    }
    expect(tried).toBeGreaterThan(3);
  });
});

/**
 * Output used to be rounded batch by batch, and the rounding ate the levels:
 * a smelter makes one ingot a batch, 1 × 1.35 rounds back to 1, and level II
 * bought a worker's slot and nothing else. The fraction is carried now.
 */
describe('a level', () => {
  const sim = createNewGame({ seed: 'levels-output' });
  const w = sim.world;
  const BATCHES = 30;

  function madeAt(id: BuildingId, level: number): Map<GoodId, number> {
    const def = BUILDINGS[id];
    const b = { def: id, level } as Building;
    const total = new Map<GoodId, number>();
    const add = (g: GoodId, n: number) => total.set(g, (total.get(g) ?? 0) + n);
    for (let i = 0; i < BATCHES; i++) {
      const recipe = def.recipes?.[0] ?? def.recipe;
      if (recipe) for (const [g, n] of batchOutputs(w.modifiers, b, recipe)) add(g, n);
      if (def.gather) {
        const node = { kind: def.gather.nodes[0], amount: 99, maxAmount: 99 } as ResourceNode;
        const out = yieldFromNode(w, b, node);
        add(out.good, out.amount);
        for (const [g, n] of extraYields(w, b)) add(g, n);
      }
    }
    return total;
  }

  it('II makes strictly more than I, and III more than II, of everything', () => {
    for (const id of ALL_BUILDING_IDS) {
      const one = madeAt(id, 1);
      if (one.size === 0) continue;
      const two = madeAt(id, 2);
      const three = madeAt(id, 3);
      for (const [g, n] of one) {
        expect(two.get(g)!, `${id} : ${g} au niveau II`).toBeGreaterThan(n);
        expect(three.get(g)!, `${id} : ${g} au niveau III`).toBeGreaterThan(two.get(g)!);
      }
    }
  });
});

describe('crop rotation', () => {
  it('puts more grain in every field', () => {
    // It cost 4 620 coins and changed nothing: the harvest study only touched
    // gatherers, and a field is a recipe.
    const sim = createNewGame({ seed: 'rotation' });
    const w = sim.world;
    const field = { def: 'wheat_field', level: 1 } as Building;
    const recipe = BUILDINGS.wheat_field.recipe!;
    let before = 0;
    for (let i = 0; i < 20; i++) before += batchOutputs(w.modifiers, field, recipe)[0][1];
    study(w, 'r_crop_rotation');
    let after = 0;
    for (let i = 0; i < 20; i++) after += batchOutputs(w.modifiers, field, recipe)[0][1];
    expect(after).toBeGreaterThan(before * 1.4);
  });
});

/**
 * One candle used to buy ×1.35 study speed for the rest of the game: nothing
 * ever burned it. And the chapel took deliveries it did nothing with.
 */
describe('candles', () => {
  it('burn while the scholars study, and the bonus goes with them', () => {
    const sim = createNewGame({ seed: 'candles-uni' });
    const w = sim.world;
    w.treasury = 5000;
    const uni = staff(w, placeAround(w, 'university')!);
    expect(uni.workers.length).toBeGreaterThan(0);
    w.research.active = 'r_forestry';
    w.research.progress = 0;
    const dark = researchSpeed(w);
    uni.inv.candles = 6;
    expect(researchSpeed(w)).toBeGreaterThan(dark);

    for (let i = 0; i < 6000 && (uni.inv.candles ?? 0) > 0; i++) {
      w.research.active = 'r_forestry';
      w.research.progress = 0;
      sim.tick(0.1);
    }
    expect(uni.inv.candles ?? 0).toBe(0);
    expect(researchSpeed(w)).toBeCloseTo(dark, 5);
  });

  it('strengthen the chapel while they last', () => {
    const sim = createNewGame({ seed: 'candles-chapel' });
    const w = sim.world;
    study(w, 'r_faith');
    w.treasury = 5000;
    const chapel = staff(w, placeAround(w, 'chapel')!);
    expect(chapel.workers.length).toBe(1);

    w.rebuildServiceFields();
    const plain = w.serviceBonusAt(chapel.cx + 6, chapel.cy);
    chapel.inv.candles = 4;
    w.rebuildServiceFields();
    expect(w.serviceBonusAt(chapel.cx + 6, chapel.cy)).toBeGreaterThan(plain);

    for (let i = 0; i < 12000 && (chapel.inv.candles ?? 0) > 0; i++) sim.tick(0.1);
    expect(chapel.inv.candles ?? 0).toBe(0);
  });
});

describe('a manor improved to level III', () => {
  it('is not crowded by the beds it was improved to hold', () => {
    const sim = createNewGame({ seed: 'manor' });
    const w = sim.world;
    study(w, 'r_burgher_manors');
    w.treasury = 1000;
    const manor = placeAround(w, 'manor', () => true, 12)!;
    const v = createVillager(w, manor.cx, manor.cy + 3, 10);
    v.homeId = manor.id;
    v.satiety = 80;
    const full = (level: number) => {
      manor.level = level;
      manor.residents = [];
      for (let i = 0; i < housingCapacity(manor); i++) manor.residents.push(i === 0 ? v.id : -1 - i);
      return happinessTarget(w, v);
    };
    expect(full(3)).toBeCloseTo(full(1), 5);
  });
});

describe('the valley at the start', () => {
  it('has cottage ruins as well as shacks', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      for (const b of createNewGame({ seed: `ruins-${i}` }).world.buildingList) {
        if (b.state === 'ruined') seen.add(b.def);
      }
    }
    expect(seen.has('cottage')).toBe(true);
    expect(seen.has('shack')).toBe(true);
  });
});

describe('events', () => {
  it('give no bumper crop to a village without fields, and none to pastures', () => {
    const sim = createNewGame({ seed: 'bumper' });
    const w = sim.world;
    study(w, 'r_husbandry_fowl');
    w.treasury = 1000;
    const coop = placeAround(w, 'chicken_coop')!;
    const events = w.activeEvents.length;
    startBumperCrop(w);
    expect(coop.work).toBe(0);
    expect(w.activeEvents.filter((e) => e.kind === 'bumper_crop')).toHaveLength(0);
    expect(w.activeEvents.length).toBeLessThanOrEqual(events + 1);
  });

  it('bring a family of young adults and real children', () => {
    const sim = createNewGame({ seed: 'family' });
    const w = sim.world;
    computeStats(w);
    w.stats.housingCapacity = w.stats.population + 20;
    const before = new Set(w.villagers.map((v) => v.id));
    startWanderingFamily(w);
    const arrived = w.villagers.filter((v) => !before.has(v.id));
    expect(arrived.length).toBeGreaterThanOrEqual(3);
    const adults = arrived.filter((v) => v.age >= ADULT_AGE);
    const kids = arrived.filter((v) => v.age < ADULT_AGE);
    expect(adults).toHaveLength(2);
    expect(kids.length).toBe(arrived.length - 2);
    for (const a of adults) expect(a.age).toBeLessThan(OLD_AGE);
  });
});
