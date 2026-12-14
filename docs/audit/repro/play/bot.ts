// Headless "reasonable player" for The Rise. Never touches the repo: imports only.
import { createNewGame, computeStats, type Simulation } from '../../../../src/sim/simulation';
import { BUILDINGS, type BuildingId } from '../../../../src/data/buildings';
import { RESEARCH, type ResearchId } from '../../../../src/data/research';
import { GOODS, type GoodId } from '../../../../src/data/goods';
import { TRADE_PARTNERS } from '../../../../src/data/trade';
import { workerSlots, housingCapacity, upgradeTargetOf } from '../../../../src/sim/levels';
import { startResearch, availableResearch, unlockedTier, canStartResearch } from '../../../../src/sim/research';
import { orderBuy, orderSell, sellPrice, buyPrice, hasTradePost } from '../../../../src/sim/economy';
import { DAY_SECONDS } from '../../../../src/sim/world';
import type { World } from '../../../../src/sim/world';
import type { Building } from '../../../../src/sim/types';

export const log: string[] = [];
function note(w: World, s: string) {
  log.push(`d${w.time.day.toString().padStart(3)} ${(w.time.dayFraction * 24).toFixed(0).padStart(2)}h | ${s}`);
}

export function count(w: World, def: BuildingId, any = true): number {
  return w.buildingList.filter((b) => b.def === def && (any ? b.state !== 'ruined' : b.state === 'active')).length;
}
function countActive(w: World, defs: BuildingId[]) {
  return w.buildingList.filter((b) => defs.includes(b.def) && b.state === 'active').length;
}
function sitesOpen(w: World) {
  return w.buildingList.filter((b) => b.state === 'planned' || b.state === 'building' || b.upgrade).length;
}
function canAfford(w: World, def: BuildingId, reserveGold = 0): boolean {
  const d = BUILDINGS[def];
  if (d.requires && !w.research.completed.has(d.requires)) return false;
  if (w.treasury - reserveGold < d.goldCost) return false;
  for (const [g, n] of Object.entries(d.cost)) if (w.stockOf(g as GoodId) < (n as number)) return false;
  return true;
}

function nodesNear(w: World, x: number, y: number, r: number, kind: string): number {
  let n = 0;
  w.nodeGrid.query(x, y, r, (c) => {
    if (c.kind === kind && c.alive) n++;
  });
  return n;
}

// Tiles reachable on foot from the town hall door, refreshed per decision.
let reachTick = -1;
let reach = new Uint8Array(0);
export function reachable(w: World): Uint8Array {
  if (reachTick === w.tickCount) return reach;
  reachTick = w.tickCount;
  reach = new Uint8Array(w.map.width * w.map.height);
  const hall = w.buildingList.find((b) => b.def === 'town_hall');
  if (!hall) return reach;
  const e = w.entranceOf(hall);
  const q = [w.map.idx(Math.floor(e.x), Math.floor(e.y))];
  reach[q[0]] = 1;
  while (q.length) {
    const c = q.pop()!;
    const x = c % w.map.width, y = (c / w.map.width) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!w.map.walkable(nx, ny)) continue;
      const k = w.map.idx(nx, ny);
      if (reach[k]) continue;
      reach[k] = 1;
      q.push(k);
    }
  }
  return reach;
}

/** Spiral search for a legal spot, optionally requiring nearby nodes. */
export function findSpot(
  w: World,
  def: BuildingId,
  opts: { node?: string; min?: number; r?: number; host?: Building; maxR?: number; minR?: number } = {},
): [number, number] | null {
  const rule = BUILDINGS[def].placement;
  let ox = w.startX;
  let oy = w.startY;
  if (opts.host) {
    ox = opts.host.cx;
    oy = opts.host.cy;
  } else if (rule.kind === 'within') {
    const host = w.buildingList.find((b) => (rule as any).hosts.includes(b.def) && b.state === 'active' && !w.buildingList.some((o) => o.def === def && Math.hypot(o.cx - b.cx, o.cy - b.cy) < 10));
    if (!host) return null;
    ox = host.cx;
    oy = host.cy;
  }
  const maxR = opts.maxR ?? 55;
  for (let r = opts.minR ?? 3; r < maxR; r++) {
    const steps = Math.max(16, Math.round(r * 4));
    for (let a = 0; a < steps; a++) {
      const ang = (a / steps) * Math.PI * 2;
      const x = Math.round(ox + Math.cos(ang) * r);
      const y = Math.round(oy + Math.sin(ang) * r);
      if (!w.canPlace(def, x, y).ok) continue;
      if (opts.node) {
        if (nodesNear(w, x, y, opts.r ?? 12, opts.node) < (opts.min ?? 1)) continue;
      }
      // Keep a 1-tile margin around other buildings for access (a sensible player leaves lanes).
      const [fw, fh] = w.footprint(def, 0);
      let crowded = false;
      for (let j = y - 1; j <= y + fh && !crowded; j++)
        for (let i = x - 1; i <= x + fw && !crowded; i++) if (w.map.inBounds(i, j) && w.map.occupancy[w.map.idx(i, j)] !== -1) crowded = true;
      if (crowded && BUILDINGS[def].placement.kind !== 'within') continue;
      // A careful player only builds where people can walk to: at least 3 ring tiles reachable from the hall.
      const rm = reachable(w);
      let ok = 0;
      for (let i = x - 1; i <= x + fw; i++) for (const j of [y - 1, y + fh]) if (w.map.inBounds(i, j) && rm[w.map.idx(i, j)]) ok++;
      for (let j = y; j < y + fh; j++) for (const i of [x - 1, x + fw]) if (w.map.inBounds(i, j) && rm[w.map.idx(i, j)]) ok++;
      if (ok < 3) continue;
      return [x, y];
    }
  }
  return null;
}

const noSpotUntil: Record<string, number> = {};
export function build(w: World, def: BuildingId, opts: Parameters<typeof findSpot>[2] = {}): Building | null {
  if ((noSpotUntil[def] ?? 0) > w.time.elapsed) return null;
  const spot = findSpot(w, def, opts);
  if (!spot) {
    failures[def] = (failures[def] ?? 0) + 1;
    noSpotUntil[def] = w.time.elapsed + 240;
    return null;
  }
  const b = w.place(def, spot[0], spot[1], 0, false);
  if (b) note(w, `pose ${def} #${b.id}`);
  return b;
}
export const failures: Record<string, number> = {};

// ── Staffing ────────────────────────────────────────────────────────────────
const PRIORITY: BuildingId[] = [
  'fisher_hut', 'fishing_pier', 'fishing_dock', 'chicken_coop', 'gatherer_hut', 'hunter_camp', 'hunting_lodge', 'butcher',
  'windmill', 'bakery', 'smokehouse', 'wheat_field',
  'woodcutter_camp', 'lumber_camp', 'sawmill', 'university', 'charcoal_burner', 'quarry', 'great_quarry',
  'forester_hut', 'storehouse', 'granary', 'warehouse', 'sheep_pasture', 'weaver', 'tailor', 'market',
  'coal_mine', 'smelter', 'blacksmith', 'iron_mine', 'clay_pit', 'brick_kiln', 'carpenter', 'tannery', 'cobbler',
  'trade_post', 'chapel', 'brewery', 'tavern', 'healer_hut', 'firewatch', 'fletcher', 'chandlery', 'builders_yard',
  'cattle_pasture', 'flax_field', 'goldsmith', 'gold_mine', 'deep_mine', 'water_sawmill', 'grand_market', 'theatre', 'town_hall',
];
const MAX_STAFF: Partial<Record<BuildingId, number>> = { storehouse: 1, town_hall: 0, university: 3, granary: 1, warehouse: 2, trade_post: 1 };

export function staff(w: World): void {
  const adults = w.villagers.filter((v) => v.profession !== 'child' && v.age < 38 && v.sick < 2);
  const reserve = Math.max(3, Math.ceil(adults.length * 0.25));
  let employed = adults.filter((v) => v.workId !== 0).length;
  const target = adults.length - reserve;
  // Free hands if too many employed (lowest priority first).
  if (employed > target) {
    const order = [...w.buildingList].filter((b) => b.workers.length > 0).sort((a, b) => PRIORITY.indexOf(b.def) - PRIORITY.indexOf(a.def));
    for (const b of order) {
      while (employed > target && b.workers.length > 0) {
        w.unassignWorker(b.id, b.workers[b.workers.length - 1]);
        employed--;
      }
      if (employed <= target) break;
    }
  }
  // Fill by priority. Round-robin: first one worker everywhere, then fill.
  const list = w.buildingList.filter((b) => b.state === 'active' && workerSlots(b) > 0 && b.enabled && !b.demolish);
  list.sort((a, b) => {
    const pa = PRIORITY.indexOf(a.def);
    const pb = PRIORITY.indexOf(b.def);
    return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb);
  });
  for (const pass of [1, 99]) {
    for (const b of list) {
      const cap = Math.min(workerSlots(b), MAX_STAFF[b.def] ?? 99, pass);
      while (employed < target && b.workers.length < cap) {
        if (!w.assignWorker(b.id)) break;
        employed++;
      }
    }
  }
}

// ── Research ────────────────────────────────────────────────────────────────
const RESEARCH_PREF: ResearchId[] = [
  'r_taxation', 'r_forestry', 'r_hunting', 'r_fishing', 'r_cottages', 'r_quarrying', 'r_paths', 'r_marketplace',
  'r_agriculture', 'r_charcoal', 'r_milling', 'r_food_preservation', 'r_husbandry_fowl', 'r_master_builders', 'r_carpentry', 'r_village_adornment', 'r_lumber_camp',
  'r_weaving', 'r_husbandry_sheep', 'r_trade_post', 'r_mining', 'r_nets', 'r_faith', 'r_tanning', 'r_cobbled_roads',
];
export function research(w: World): void {
  if (w.research.active || w.research.queue.length) return;
  const avail = availableResearch(w);
  if (!avail.length) return;
  avail.sort((a, b) => {
    const ia = RESEARCH_PREF.indexOf(a);
    const ib = RESEARCH_PREF.indexOf(b);
    return (ia < 0 ? 100 + RESEARCH[a].cost / 100 : ia) - (ib < 0 ? 100 + RESEARCH[b].cost / 100 : ib);
  });
  const id = avail[0];
  // Keep a small buffer for construction.
  if (canStartResearch(w, id).ok && w.treasury - RESEARCH[id].cost >= (w.modifiers.taxation ? 30 : 0)) {
    startResearch(w, id);
    note(w, `étude ${id} (${RESEARCH[id].cost} po)`);
  }
}

// ── Building plan ───────────────────────────────────────────────────────────
export function plan(w: World): void {
  const s = w.stats;
  const maxSites = s.population < 20 ? 2 : s.population < 60 ? 3 : 5;
  if (sitesOpen(w) >= maxSites) return;
  const has = (d: BuildingId) => count(w, d);
  const R = (id: ResearchId) => w.research.completed.has(id);
  const reserve = w.research.active ? 0 : 20;
  foodTrend.push(w.totalFood());
  if (foodTrend.length > 36) foodTrend.shift();
  const falling = foodTrend.length >= 36 && foodTrend[foodTrend.length - 1] < foodTrend[0] * 0.9;
  const foodOk = s.foodDays > 3 && !falling;

  const wish: Array<[boolean, BuildingId, Parameters<typeof findSpot>[2]?]> = [
    [has('woodcutter_camp') + has('lumber_camp') < 1, 'woodcutter_camp', { node: 'tree', min: 55, r: 15, minR: 24 }],
    [has('gatherer_hut') < 1, 'gatherer_hut', { node: 'berry_bush', min: 6, r: 13 }],
    [has('sawmill') < 1, 'sawmill'],
    [has('university') < 1, 'university'],
    [!process.env.NO_FORESTER && R('r_forestry') && has('forester_hut') < has('woodcutter_camp') + has('lumber_camp'), 'forester_hut'],
    // Food
    [s.foodDays < 4 && has('gatherer_hut') < Math.ceil(s.population / 14), 'gatherer_hut', { node: 'berry_bush', min: 6, r: 13 }],
    [R('r_hunting') && has('hunter_camp') < Math.min(3, Math.ceil(s.population / 25)), 'hunter_camp', { node: 'wild_animal', min: 2, r: 20 }],
    [R('r_hunting') && has('hunter_camp') > 0 && has('butcher') < Math.ceil(has('hunter_camp') / 2), 'butcher'],
    [R('r_fishing') && has('fisher_hut') + has('fishing_pier') < Math.min(8, 1 + Math.ceil(s.population / 15)), 'fisher_hut', { node: 'fish_shoal', min: 2, r: 12 }],
    // Housing
    [foodOk && s.housingCapacity - s.population < 4 && !R('r_cottages'), 'shack'],
    [foodOk && s.housingCapacity - s.population < 6 && R('r_cottages'), 'cottage'],
    [foodOk && s.housingCapacity - s.population < 8 && R('r_masonry_homes') && w.stockOf('bricks') > 30, 'house'],
    // Storage
    [w.stockUsed > w.stockCapacity * 0.65 && w.globalStores().length < 12, R('r_logistics') && w.stockOf('stone') > 40 ? 'warehouse' : 'storehouse'],
    // Wood/stone
    [s.population >= 12 && has('woodcutter_camp') + has('lumber_camp') < Math.min(5, 2 + Math.floor(s.population / 30)), 'woodcutter_camp', { node: 'tree', min: 55, r: 15, minR: 24 }],
    [!process.env.NO_FORESTER && R('r_forestry') && has('forester_hut') < has('woodcutter_camp') + has('lumber_camp'), 'forester_hut'],
    [R('r_quarrying') && has('quarry') + has('great_quarry') < Math.min(3, 1 + Math.floor(s.population / 50)), 'quarry'],
    [s.population > 30 && has('sawmill') < 1 + Math.floor(s.population / 50), 'sawmill'],
    [has('well') < Math.floor(w.buildingList.length / 14), 'well'],
    // Era 2
    [R('r_agriculture') && has('wheat_field') < (has('windmill') + has('chicken_coop') + has('sheep_pasture') + has('brewery') > 0 ? Math.min(8, 1 + Math.floor(s.population / 20)) : 2), 'wheat_field'],
    [R('r_charcoal') && has('charcoal_burner') < Math.min(3, 1 + Math.floor(s.population / 60)), 'charcoal_burner'],
    [R('r_milling') && has('windmill') < Math.min(has('wheat_field'), 1 + Math.floor(s.population / 60)), 'windmill'],
    [R('r_milling') && has('bakery') < Math.max(1, has('windmill')), 'bakery'],
    [R('r_food_preservation') && has('granary') < 1 && s.population > 25, 'granary'],
    [R('r_food_preservation') && has('smokehouse') < 1 && has('fisher_hut') + has('fishing_pier') > 0, 'smokehouse'],
    [R('r_husbandry_fowl') && has('chicken_coop') < 2 + Math.floor(s.population / 40), 'chicken_coop'],
    [R('r_carpentry') && has('carpenter') < 1 && s.population > 40, 'carpenter'],
    [R('r_village_adornment') && has('village_green') < Math.floor(s.population / 60), 'village_green'],
    [R('r_village_adornment') && has('bench') + has('flower_bed') < Math.floor(s.population / 15), 'bench'],
    // Era 3
    [R('r_husbandry_sheep') && has('sheep_pasture') < 1 + Math.floor(s.population / 90), 'sheep_pasture'],
    [R('r_weaving') && has('weaver') < 1, 'weaver'],
    [R('r_weaving') && has('tailor') < 1 && s.population > 50, 'tailor'],
    [R('r_marketplace') && has('market') < Math.ceil(s.population / 70), 'market'],
    [R('r_trade_post') && has('trade_post') < 1, 'trade_post'],
    [R('r_mining') && has('coal_mine') < 1, 'coal_mine'],
    [R('r_faith') && has('chapel') < Math.ceil(s.population / 120), 'chapel'],
    [R('r_tanning') && has('tannery') < 1 && s.population > 60, 'tannery'],
    [R('r_tanning') && has('cobbler') < 1 && has('tannery') > 0, 'cobbler'],
    // Era 4
    [R('r_iron_working') && has('smelter') < 1, 'smelter'],
    [R('r_blacksmithing') && has('blacksmith') < 1, 'blacksmith'],
    [R('r_iron_working') && has('iron_mine') < 1, 'iron_mine'],
    [R('r_clay_working') && has('clay_pit') < 1, 'clay_pit'],
    [R('r_clay_working') && has('brick_kiln') < 1, 'brick_kiln'],
    [R('r_brewing') && has('brewery') < 1, 'brewery'],
    [R('r_brewing') && has('tavern') < 1, 'tavern'],
    [R('r_herbalism') && has('healer_hut') < 1, 'healer_hut'],
    [R('r_firewatch') && has('firewatch') < Math.floor(s.population / 120), 'firewatch'],
    [R('r_fletching') && has('fletcher') < 1, 'fletcher'],
    // Era 5
    [R('r_chandlery') && has('chandlery') < 1, 'chandlery'],
    [R('r_gold_prospecting') && has('gold_mine') < 1, 'gold_mine'],
    [R('r_goldsmithing') && has('goldsmith') < 1, 'goldsmith'],
  ];
  for (const [want, def, opts] of wish) {
    if (!want) continue;
    const logCost = (BUILDINGS[def].cost as any).logs ?? 0;
    if (logCost > 0 && !['woodcutter_camp', 'forester_hut', 'fisher_hut', 'chicken_coop', 'gatherer_hut', 'hunter_camp', 'smokehouse'].includes(def) && w.stockOf('logs') < logCost + 25) {
      blockedWish[def + '(réserve bois)'] = (blockedWish[def + '(réserve bois)'] ?? 0) + 1;
      continue;
    }
    if (!canAfford(w, def, reserve)) {
      blockedWish[def] = (blockedWish[def] ?? 0) + 1;
      continue;
    }
    if (build(w, def, opts ?? {})) return; // one placement per decision
  }
}
export const blockedWish: Record<string, number> = {};
const foodTrend: number[] = [];

// ── Upgrades ────────────────────────────────────────────────────────────────
export function upgrades(w: World): void {
  if (w.buildingList.some((b) => b.upgrade)) return; // one at a time
  const cands = w.buildingList.filter((b) => b.state === 'active' && w.canUpgrade(b).ok);
  const pref: BuildingId[] = ['shack', 'cottage', 'woodcutter_camp', 'storehouse', 'gatherer_hut', 'sawmill', 'university', 'fisher_hut', 'quarry', 'hunter_camp', 'wheat_field', 'bakery', 'windmill', 'house'];
  cands.sort((a, b) => (pref.indexOf(a.def) < 0 ? 99 : pref.indexOf(a.def)) - (pref.indexOf(b.def) < 0 ? 99 : pref.indexOf(b.def)));
  for (const b of cands) {
    if (pref.indexOf(b.def) < 0) continue;
    const t = upgradeTargetOf(b, w.modifiers.buildingLevel)!;
    if (w.treasury - t.goldCost < 60) continue;
    if (w.startUpgrade(b.id)) {
      note(w, `amélioration ${b.def}#${b.id} -> ${t.toDef ?? 'niv ' + t.toLevel} (${t.goldCost} po)`);
      return;
    }
  }
}

// ── Ruins ───────────────────────────────────────────────────────────────────
export function ruins(w: World): void {
  const r = w.buildingList.find((b) => b.state === 'ruined' && !b.demolish);
  if (!r) return;
  if (w.canRepair(r).ok && w.treasury > 80 && w.stats.housingCapacity - w.stats.population < 6) {
    if (w.startRepair(r.id)) note(w, `répare ruine ${r.def}#${r.id}`);
  }
}

// ── Trade ───────────────────────────────────────────────────────────────────
const KEEP: Partial<Record<GoodId, number>> = { planks: 120, logs: 120, stone: 100, bread: 200, tools: 30, charcoal: 60, cloth: 40, coal: 60, iron_ingot: 30 };
export function trade(w: World): void {
  if (!hasTradePost(w)) return;
  if (w.contracts.length > 6) return;
  // Sell surplus.
  for (const p of TRADE_PARTNERS) {
    if (p.tier > w.modifiers.tradeTier) continue;
    for (const o of p.buys) {
      const keep = KEEP[o.good] ?? 30;
      const have = w.stockOf(o.good);
      if (have > keep + 20) {
        const r = orderSell(w, p.id, o.good, Math.floor(have - keep));
        if (r.ok) { tradeLog.sold += 1; note(w, `vend ${o.good} à ${p.id} @${sellPrice(w, p, o.good)}`); return; }
      }
    }
  }
  // Buy what chains lack.
  const needs: Array<[GoodId, boolean]> = [
    ['wool', count(w, 'weaver') > 0 && w.stockOf('wool') < 10 && w.stockOf('cloth') < 20],
    ['iron_ore', count(w, 'smelter') > 0 && w.stockOf('iron_ore') < 10],
    ['coal', count(w, 'blacksmith') > 0 && w.stockOf('coal') < 10],
    ['wheat', count(w, 'bakery') > 0 && w.stockOf('wheat') < 10 && w.stockOf('flour') < 10],
  ];
  for (const [g, want] of needs) {
    if (!want) continue;
    for (const p of TRADE_PARTNERS) {
      if (p.tier > w.modifiers.tradeTier) continue;
      if (!p.sells.some((o) => o.good === g)) continue;
      if (w.treasury < buyPrice(w, p, g) * 20 + 100) continue;
      const r = orderBuy(w, p.id, g, 20);
      if (r.ok) { tradeLog.bought += 1; note(w, `achète 20 ${g} à ${p.id}`); return; }
    }
  }
}
export const tradeLog = { sold: 0, bought: 0 };

// A reasonable player watches the wood and the depleted camps.
const stalledSince = new Map<number, number>();
export function housekeeping(w: World): void {
  const logs = w.stockOf('logs');
  for (const b of w.buildingList) {
    if (b.def === 'sawmill' || b.def === 'charcoal_burner') {
      if (b.enabled && logs < 50) { b.enabled = false; }
      else if (!b.enabled && logs > 90) { b.enabled = true; }
    }
    if (b.def === 'wheat_field') {
      const wheat = w.stockOf('wheat');
      if (b.enabled && wheat > 400) b.enabled = false;
      else if (!b.enabled && wheat < 150) b.enabled = true;
    }
    if ((b.def === 'woodcutter_camp' || b.def === 'gatherer_hut' || b.def === 'hunter_camp' || b.def === 'quarry' || b.def === 'fisher_hut') && b.state === 'active' && !b.demolish) {
      if (b.stall === 'Aucune ressource à portée') {
        const t0 = stalledSince.get(b.id) ?? w.time.elapsed;
        stalledSince.set(b.id, t0);
        if (w.time.elapsed - t0 > DAY_SECONDS / 3) {
          // Relocate: a careful player opens the new site first, then knocks the old one down.
          const opts: any = b.def === 'woodcutter_camp' ? { node: 'tree', min: 55, r: 15, minR: 24 } : b.def === 'gatherer_hut' ? { node: 'berry_bush', min: 6, r: 13 } : b.def === 'hunter_camp' ? { node: 'wild_animal', min: 2, r: 20 } : b.def === 'fisher_hut' ? { node: 'fish_shoal', min: 2, r: 12 } : {};
          if (canAfford(w, b.def) && build(w, b.def, opts)) {
            w.startDemolish(b.id);
            relocations[b.def] = (relocations[b.def] ?? 0) + 1;
            note(w, `démolit ${b.def}#${b.id} épuisé (remplacé)`);
            stalledSince.delete(b.id);
          } else relocFail[b.def] = (relocFail[b.def] ?? 0) + 1;
        }
      } else stalledSince.delete(b.id);
    }
  }
}
export const relocations: Record<string, number> = {};
export const relocFail: Record<string, number> = {};

export const botTime = { ms: 0 };
export function decide(sim: Simulation): void {
  const t0 = performance.now();
  try { decideInner(sim); } finally { botTime.ms += performance.now() - t0; }
}
function decideInner(sim: Simulation): void {
  const w = sim.world;
  computeStats(w);
  housekeeping(w);
  research(w);
  plan(w);
  upgrades(w);
  ruins(w);
  staff(w);
  trade(w);
}
