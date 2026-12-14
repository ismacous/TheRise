import { computeModifiers } from './modifiers';
import { Simulation } from './simulation';
import { RESEARCH, type ResearchId } from '../data/research';
import { BUILDINGS } from '../data/buildings';
import type { GoodId } from '../data/goods';
import type { Building, ResourceNode, Villager } from './types';
import type { WorldGenOptions } from './worldgen';
import { createPartnerRuntime } from './economy';
import { History } from './history';
import { emptyMeter } from './output';
import { DesirePaths } from './paths';
import { TRADE_PARTNERS } from '../data/trade';
import { NATURAL_ID_BASE, type IdCounters } from './world';

/**
 * Save format version, and the journal of what each one changed.
 *
 * A save is never thrown away because the game moved on: every change of
 * format bumps `SAVE_VERSION` **and** adds the step `MIGRATIONS[old]` that
 * turns an old snapshot into the new one. `tests/fixtures/save-v8.json` is
 * loaded through the whole chain by the test suite.
 *
 * The node diff assumes the valley regenerates identically from its seed:
 * `tests/worldgen.test.ts` holds a fingerprint of the generator. If it
 * changes, saved villages sit on a different valley — bump the version and
 * write the migration (or start saving the terrain).
 *
 *  3  first save that survived the coordinate fix (`41a157e`).
 *  4  manual hiring and in-place upgrades: `level`, `upgrade` on buildings.
 *  5  research in five eras paid by tax.
 *  6  economy rework: the ledger and the rolling curves, new food thresholds.
 *  7  the research tree keeps its queue.
 *  8  storehouse sorting (`sorting`, null for "everything").
 *  9  every id counter is saved (`nextIds`), so is the random generator
 *     (`rng`); `nodes.changed` carries `maxAmount`; buildings no longer carry
 *     their measured output or their cached entrance.
 *
 * Versions 3 to 7 cannot be read any more: they were written before
 * migrations existed and none was kept.
 */
export const SAVE_VERSION = 9;
/** The oldest version the migrations still read. */
export const OLDEST_READABLE_VERSION = 8;

export type SaveErrorCode = 'damaged' | 'too-old' | 'too-new';

/** A snapshot the game cannot use, with the reason the player is shown. */
export class SaveFormatError extends Error {
  constructor(
    readonly code: SaveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SaveFormatError';
  }
}

interface NodeDiff {
  /** Ids present in the freshly generated world that no longer exist. */
  removed: number[];
  /**
   * [id, amount, growth, maxAmount] for nodes that changed but still exist.
   * Version 8 saves have no `maxAmount`.
   */
  changed: Array<[number, number, number, number?]>;
  /** Nodes created during play (saplings, respawned wildlife). */
  added: ResourceNode[];
}

/** What a building keeps in a save: the measured output and cached entrance go. */
export type SavedBuilding = Omit<Building, 'output' | 'entrance' | 'entranceVersion'>;

export interface SaveData {
  version: number;
  savedAt: number;
  gen: Partial<WorldGenOptions>;
  time: { elapsed: number; day: number; dayFraction: number; season: string; year: number };
  weather: string;
  weatherTimer: number;
  villageName: string;
  treasury: number;
  history: ReturnType<History['toJSON']>;
  taxRate: number;
  comfortPool: number;
  eventCooldown: number;
  objectives: string[];
  research: {
    completed: ResearchId[];
    active: ResearchId | null;
    progress: number;
    queue: ResearchId[];
  };
  buildings: SavedBuilding[];
  villagers: Villager[];
  nodes: NodeDiff;
  /** Sparse road paint: [tileIndex, level]. Level 3 is a worn trail. */
  roads: Array<[number, number]>;
  /** Accumulated footfall behind those trails: [tileIndex, wear]. */
  wear: Array<[number, number]>;
  contracts: unknown[];
  partners: Array<[string, { stock: Record<string, number>; demand: Record<string, number>; relation: number }]>;
  events: unknown[];
  /** The next id of each kind, so nothing ever gets an id twice. */
  nextIds: IdCounters;
  /** State of the world's random generator; null keeps the seed's (migrated saves). */
  rng: number | null;
}

// ── Migrations ─────────────────────────────────────────────────────────────

type RawSave = Record<string, unknown> & { version: number };
type Migration = (data: RawSave) => RawSave;

const nextAfter = (list: unknown, floor: number): number => {
  let next = floor;
  if (Array.isArray(list)) {
    for (const item of list) {
      const id = (item as { id?: unknown } | null)?.id;
      if (typeof id === 'number' && Number.isFinite(id)) next = Math.max(next, id + 1);
    }
  }
  return next;
};

/**
 * `MIGRATIONS[v]` turns a version `v` snapshot into a version `v + 1` one.
 * A step never mutates its input and never needs the live game: it works on
 * the JSON alone.
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  8: (d) => {
    // Version 8 kept two counters, worked out as "largest id + 1"; the others
    // lived in module variables that restarted with the app. Rebuild them the
    // only way the JSON allows. A demolished building's id may still come
    // back once, which is harmless: nothing points at it any more.
    const old = (d.nextIds ?? {}) as Partial<IdCounters>;
    const nodes = d.nodes as NodeDiff | undefined;
    return {
      ...d,
      version: 9,
      nextIds: {
        building: old.building ?? nextAfter(d.buildings, 1),
        villager: old.villager ?? nextAfter(d.villagers, 1),
        // Haul jobs are not saved: the board is rebuilt within a second.
        job: 1,
        event: nextAfter(d.events, 1),
        natural: nextAfter(nodes?.added, NATURAL_ID_BASE),
        contract: nextAfter(d.contracts, 1),
      } satisfies IdCounters,
      // The generator state was not saved: keep the seed's, as version 8 did.
      rng: null,
    };
  },
};

/**
 * Brings any readable snapshot up to `SAVE_VERSION`. Throws a
 * `SaveFormatError` saying why when it cannot.
 */
export function migrate(raw: unknown): SaveData {
  if (!raw || typeof raw !== 'object' || typeof (raw as { version?: unknown }).version !== 'number') {
    throw new SaveFormatError('damaged', 'Ce fichier n’est pas une sauvegarde.');
  }
  let data = raw as RawSave;
  if (data.version > SAVE_VERSION) {
    throw new SaveFormatError('too-new', 'Cette sauvegarde vient d’une version plus récente du jeu.');
  }
  if (data.version < OLDEST_READABLE_VERSION) {
    throw new SaveFormatError('too-old', 'Cette sauvegarde est trop ancienne pour être relue.');
  }
  while (data.version < SAVE_VERSION) {
    const step = MIGRATIONS[data.version];
    if (!step) throw new SaveFormatError('too-old', `Aucune migration depuis la version ${data.version}.`);
    const from = data.version;
    data = step(data);
    if (data.version !== from + 1) throw new Error(`La migration ${from} doit produire la version ${from + 1}`);
  }
  for (const key of ['buildings', 'villagers', 'roads', 'wear', 'contracts', 'events'] as const) {
    if (!Array.isArray(data[key])) throw new SaveFormatError('damaged', `Sauvegarde incomplète (${key}).`);
  }
  if (!data.nodes || !data.time || !data.research || !data.nextIds) {
    throw new SaveFormatError('damaged', 'Sauvegarde incomplète.');
  }
  return data as unknown as SaveData;
}

/** Reads a stored snapshot: JSON, then the migrations. */
export function parseSave(text: string): SaveData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveFormatError('damaged', 'Le fichier de sauvegarde est endommagé.');
  }
  return migrate(raw);
}

// ── Snapshot ───────────────────────────────────────────────────────────────

/** Serialises a running simulation into a compact, replayable snapshot. */
export function serialize(sim: Simulation, gen: Partial<WorldGenOptions>): SaveData {
  const w = sim.world;

  // Node diff against the valley as it was generated, remembered at startup.
  const base = sim.baseline;
  const removed: number[] = [];
  const changed: Array<[number, number, number, number]> = [];
  const added: ResourceNode[] = [];
  for (const id of base.ids()) {
    const live = w.nodes.get(id);
    if (!live) removed.push(id);
    else if (!base.unchanged(live)) changed.push([id, live.amount, live.growth, live.maxAmount]);
  }
  for (const [id, n] of w.nodes) {
    if (!base.has(id)) added.push({ ...n, claimedBy: 0 });
  }

  const roads: Array<[number, number]> = [];
  for (let i = 0; i < w.map.road.length; i++) {
    if (w.map.road[i] !== 0) roads.push([i, w.map.road[i]]);
  }

  return {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    gen,
    time: { ...w.time },
    weather: w.weather,
    weatherTimer: w.weatherTimer,
    villageName: w.villageName,
    treasury: w.treasury,
    history: w.history.toJSON(),
    taxRate: w.taxRate,
    comfortPool: w.comfortPool,
    eventCooldown: w.eventCooldown,
    objectives: [...w.completedObjectives],
    research: {
      completed: [...w.research.completed],
      active: w.research.active,
      progress: w.research.progress,
      queue: [...w.research.queue],
    },
    buildings: w.buildingList.map(saveBuilding),
    villagers: w.villagers.map((v) => ({ ...v, path: null })),
    nodes: { removed, changed, added },
    roads,
    wear: w.desirePaths.toJSON(),
    contracts: w.contracts.map((c) => ({ ...c })),
    partners: [...w.partners.entries()].map(([id, rt]) => [
      id,
      {
        stock: rt.stock as Record<string, number>,
        demand: rt.demand as Record<string, number>,
        relation: rt.relation,
      },
    ]),
    events: w.activeEvents.map((e) => ({ ...e })),
    nextIds: w.idCounters(),
    rng: w.rng.serialize(),
  };
}

function saveBuilding(b: Building): SavedBuilding {
  const copy: Partial<Building> = { ...b, workers: [...b.workers], residents: [...b.residents] };
  // Measured output is rebuilt by half a minute of play, and a cached
  // entrance is only valid against the layout counter of the session that
  // computed it.
  delete copy.output;
  delete copy.entrance;
  delete copy.entranceVersion;
  return copy as SavedBuilding;
}

/**
 * Rebuilds a simulation from a snapshot of any readable version. Throws when
 * the save is unusable. Runs no tick: the village comes back exactly as it was.
 */
export function deserialize(raw: unknown): Simulation {
  const data = migrate(raw);
  for (const b of data.buildings) {
    if (!BUILDINGS[b.def]) throw new SaveFormatError('damaged', `Bâtiment inconnu dans la sauvegarde : ${b.def}`);
  }
  const sim = new Simulation(data.gen);
  const w = sim.world;

  // ── Nodes ───────────────────────────────────────────────────────────────
  for (const id of data.nodes.removed) w.killNode(id);
  for (const [id, amount, growth, maxAmount] of data.nodes.changed) {
    const n = w.nodes.get(id);
    if (!n) continue;
    n.amount = amount;
    n.growth = growth;
    if (typeof maxAmount === 'number') n.maxAmount = maxAmount;
  }
  for (const n of data.nodes.added) {
    if (w.nodes.has(n.id)) continue;
    w.nodes.set(n.id, { ...n, claimedBy: 0 });
    const x = Math.floor(n.x);
    const y = Math.floor(n.y);
    if ((n.kind === 'tree' || n.kind === 'stone_rock') && w.map.inBounds(x, y)) {
      w.map.blocker[w.map.idx(x, y)] = n.id;
    }
  }
  w.animals = [...w.nodes.values()].filter((n) => n.kind === 'wild_animal');
  w.rebuildNodeGrid();
  // Blockers were written straight into the map above.
  w.connectivity.invalidate();
  w.nodeChanges.length = 0;

  // ── Roads ───────────────────────────────────────────────────────────────
  w.map.road.fill(0);
  for (const [i, level] of data.roads) w.map.road[i] = level;
  w.desirePaths = DesirePaths.fromJSON(data.wear);

  // ── Buildings ───────────────────────────────────────────────────────────
  w.buildings.clear();
  w.buildingList.length = 0;
  w.map.occupancy.fill(-1);
  for (const raw of data.buildings) {
    const b: Building = {
      ...raw,
      x: Math.round(raw.x),
      y: Math.round(raw.y),
      delivered: { ...raw.delivered },
      inv: { ...raw.inv },
      workers: [...raw.workers],
      residents: [...raw.residents],
      recipeIndex: raw.recipeIndex ?? 0,
      level: raw.level ?? 1,
      upgrade: raw.upgrade ? { ...raw.upgrade } : null,
      sorting: raw.sorting ? [...raw.sorting] : null,
      repairing: raw.repairing ?? false,
      demolish: raw.demolish ? { ...raw.demolish } : null,
      // Measured output is not worth saving: half a minute of play rebuilds it,
      // and a stale rate read from a save would be worse than none.
      output: emptyMeter(),
      // Version 8 saves carry an entrance cached against the old session's
      // layout counter, which restarts at 1: it could pass for current.
      entrance: undefined,
      entranceVersion: undefined,
    };
    w.map.flatten(b.x, b.y, b.w, b.h);
    w.map.setOccupancy(b.x, b.y, b.w, b.h, b.id);
    w.buildings.set(b.id, b);
    w.buildingList.push(b);
  }
  w.terrainChanges.length = 0;

  // ── Villagers ───────────────────────────────────────────────────────────
  w.villagers.length = 0;
  w.villagerById.clear();
  for (const raw of data.villagers) {
    const v: Villager = {
      ...raw,
      path: null,
      pathIndex: 0,
      task: { ...raw.task },
      happinessTarget: raw.happinessTarget ?? raw.happiness,
      taskCooldown: 0,
      stuckTimer: 0,
      bestDist: Infinity,
      prevX: raw.x,
      prevY: raw.y,
      prevAngle: raw.angle,
    };
    w.villagers.push(v);
    w.villagerById.set(v.id, v);
  }

  // ── Scalar state ────────────────────────────────────────────────────────
  Object.assign(w.time, data.time);
  w.weather = data.weather as never;
  w.weatherTimer = data.weatherTimer;
  w.villageName = data.villageName || w.villageName;
  w.treasury = data.treasury;
  w.history = History.fromJSON(data.history);
  w.taxRate = data.taxRate ?? 0.5;
  w.comfortPool = data.comfortPool ?? 0;
  w.eventCooldown = data.eventCooldown ?? 200;
  w.completedObjectives = new Set(data.objectives ?? []);
  // A study withdrawn from the catalogue is dropped rather than refusing the
  // whole village over it.
  const known = (id: ResearchId | null): id is ResearchId => id !== null && id in RESEARCH;
  w.research.completed = new Set(data.research.completed.filter(known));
  w.research.active = known(data.research.active) ? data.research.active : null;
  w.research.progress = w.research.active ? data.research.progress : 0;
  w.research.queue = data.research.queue.filter(known);
  w.modifiers = computeModifiers(w.research.completed);
  w.contracts = data.contracts as never;
  w.activeEvents = data.events as never;

  w.partners.clear();
  for (const p of TRADE_PARTNERS) w.partners.set(p.id, createPartnerRuntime(p));
  for (const [id, rt] of data.partners ?? []) {
    const runtime = w.partners.get(id);
    if (!runtime) continue;
    runtime.stock = rt.stock as Partial<Record<GoodId, number>>;
    runtime.demand = rt.demand as Partial<Record<GoodId, number>>;
    runtime.relation = rt.relation;
  }

  // ── Id counters and dice ────────────────────────────────────────────────
  // The saved counters are the truth; the floors only guard against a save
  // edited by hand or written by a buggy version.
  const ids: Partial<IdCounters> = data.nextIds;
  w.restoreIdCounters({
    building: Math.max(ids.building ?? 1, nextAfter(w.buildingList, 1)),
    villager: Math.max(ids.villager ?? 1, nextAfter(w.villagers, 1)),
    job: Math.max(ids.job ?? 1, 1),
    event: Math.max(ids.event ?? 1, nextAfter(w.activeEvents, 1)),
    natural: Math.max(ids.natural ?? NATURAL_ID_BASE, nextAfter(data.nodes.added, NATURAL_ID_BASE)),
    contract: Math.max(ids.contract ?? 1, nextAfter(w.contracts, 1)),
  });
  if (typeof data.rng === 'number') w.rng.restore(data.rng);

  sim.primeAfterLoad();
  return sim;
}
