import type { BuildingId, NodeKind } from '../data/buildings';
import type { GoodId } from '../data/goods';
import type { OutputMeter } from './output';
import type { ProfessionId } from '../data/professions';
import type { ResearchId } from '../data/research';
import type { WorkPriority } from '../data/staffing';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const SEASON_LABEL: Record<Season, string> = {
  spring: 'Printemps',
  summer: 'Été',
  autumn: 'Automne',
  winter: 'Hiver',
};

export type WeatherKind = 'clear' | 'rain' | 'storm' | 'snow' | 'fog';

export interface GameTime {
  /** Total elapsed simulated seconds. */
  elapsed: number;
  /** Whole days since the founding. */
  day: number;
  /** 0..1 through the current day. */
  dayFraction: number;
  season: Season;
  year: number;
}

export type TerrainType = 0 | 1 | 2 | 3 | 4 | 5;
export const TERRAIN = {
  GRASS: 0 as TerrainType,
  FOREST: 1 as TerrainType,
  ROCK: 2 as TerrainType,
  SAND: 3 as TerrainType,
  DIRT: 4 as TerrainType,
  WATER: 5 as TerrainType,
};

/**
 * 0 bare ground, 1 dirt path, 2 cobbled road, 3 a trail worn by feet.
 * A worn trail is the one the player never laid: see `sim/paths.ts`.
 */
export type RoadLevel = 0 | 1 | 2 | 3;

export interface ResourceNode {
  id: number;
  kind: NodeKind;
  /** Tile coordinates (integers) for static nodes; floats for roaming animals. */
  x: number;
  y: number;
  /** Remaining harvestable amount. */
  amount: number;
  maxAmount: number;
  /** Visual variety index. */
  variant: number;
  /** Scale 0..1, used for saplings growing into trees. */
  growth: number;
  alive: boolean;
  /** Set while a worker is on the way, to avoid two workers on one tree. */
  claimedBy: number;
  /** Roaming animals only. */
  vx?: number;
  vy?: number;
  wanderTimer?: number;
}

export type BuildingState = 'planned' | 'building' | 'active' | 'paused' | 'burning' | 'ruined';

export interface Building {
  id: number;
  def: BuildingId;
  /** Top-left tile of the footprint. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Centre in world tile coordinates (float). */
  cx: number;
  cy: number;
  rotation: number;
  state: BuildingState;
  /** Construction progress in work units. */
  buildProgress: number;
  /**
   * True while this site is a ruin being put back on its feet rather than a
   * new building going up: it costs a share of the price and of the work.
   */
  repairing: boolean;
  /** Set while builders are pulling the building down. */
  demolish: { progress: number; total: number } | null;
  /**
   * In-place level, 1 upward. Buildings with a tier chain swap to the next
   * definition instead; either way the player sees a single "improve" button.
   */
  level: number;
  /** Set while builders are working on an improvement. */
  upgrade: { toDef: BuildingId | null; toLevel: number; progress: number; total: number } | null;
  /** Materials delivered to the site so far. */
  delivered: Partial<Record<GoodId, number>>;
  /** Local inventory (inputs and outputs). */
  inv: Partial<Record<GoodId, number>>;
  /**
   * What this depot has been told to hold, or null for "whatever it can".
   *
   * Null rather than a full list on purpose: a depot built before a good
   * existed should still take it once the study lands, and a saved game
   * should not freeze the catalogue as it stood the day it was saved.
   */
  sorting: GoodId[] | null;
  /** Villager ids currently employed here. */
  workers: number[];
  /** Villager ids living here (housing). */
  residents: number[];
  /** Production progress in work units toward the current batch. */
  work: number;
  /** Selected recipe for workshops that offer several. */
  recipeIndex: number;
  /** Rolling efficiency 0..1 used by the UI. */
  efficiency: number;
  /** Measured output, in units per minute. See `sim/output.ts`. */
  output: OutputMeter;
  /** Seconds this building has been idle for lack of input/target. */
  idleTime: number;
  /** Fire intensity 0..1 while burning. */
  fire: number;
  /** Per-building upgrade level applied on top of the def tier. */
  active: boolean;
  /** Player toggle for pausing production. */
  enabled: boolean;
  /** Livestock head count for pastures. */
  herd: number;
  /** Last reason the building could not work, for the UI. */
  stall: string | null;
  /**
   * Staffing priority set by the player; absent means the default for the
   * building's kind (`data/staffing.ts`). Optional so that older saves load.
   */
  priority?: WorkPriority;
  /** Workers the player assigned by hand: the automaton never moves them. */
  pinned?: number[];
  /**
   * Slots the automaton may fill, when the player has closed some by taking
   * a worker off by hand. Absent means every slot.
   */
  staffCap?: number;
  /** Logs salvaged from the trees cleared for this site (not refunded on cancel). */
  salvage?: number;
  /** Cached walkable "door" tile, invalidated when the layout changes. */
  entrance?: { x: number; y: number };
  entranceVersion?: number;
}

export type VillagerState =
  | 'idle'
  | 'walking'
  | 'working'
  | 'hauling'
  | 'eating'
  | 'sleeping'
  | 'relaxing'
  | 'fleeing';

export type TaskKind =
  | 'none'
  | 'harvest'
  | 'produce'
  | 'haul'
  | 'build'
  | 'eat'
  | 'sleep'
  | 'wander'
  | 'douse';

export interface VillagerTask {
  kind: TaskKind;
  /** Target node for harvesting. */
  nodeId?: number;
  /** Source and destination buildings for hauling. */
  fromId?: number;
  toId?: number;
  good?: GoodId;
  amount?: number;
  /** Generic building target (workplace, construction site, market). */
  targetId?: number;
  /** Phase within a multi-leg task. */
  phase?: number;
}

export interface Villager {
  id: number;
  name: string;
  surname: string;
  female: boolean;
  /** Age in game days. */
  age: number;
  skin: number;
  hair: number;
  hairStyle: number;
  bodyScale: number;
  profession: ProfessionId;
  homeId: number;
  workId: number;
  x: number;
  y: number;
  /**
   * Position at the start of the current tick. The simulation runs at 10 Hz
   * and the screen at 60, so the renderer interpolates between the two to
   * avoid the stepping that made villagers look like they teleported.
   */
  prevX: number;
  prevY: number;
  prevAngle: number;
  /** Facing angle in radians. */
  angle: number;
  state: VillagerState;
  task: VillagerTask;
  path: Int32Array | null;
  pathIndex: number;
  pathCooldown: number;
  /** Back-off before an idle villager rescans the job board. */
  taskCooldown: number;
  /** Seconds spent failing to get closer to the current destination. */
  stuckTimer: number;
  /** Closest this villager has been to its destination since setting it. */
  bestDist: number;
  /**
   * The last resource node this worker gave up reaching. Skipped by the next
   * search, or the same unreachable shoal is handed straight back.
   */
  failedNodeId?: number;
  targetX: number;
  targetY: number;
  carrying: GoodId | null;
  carryAmount: number;
  /** 0 (starving) .. 100 (full). */
  satiety: number;
  /** 0 (exhausted) .. 100 (rested). */
  energy: number;
  /** 0..100 */
  happiness: number;
  health: number;
  sick: number;
  /** Accumulated work toward the current action. */
  work: number;
  /** Cosmetic bob phase so the crowd does not move in lockstep. */
  phase: number;
  /** Seconds since last successful job assignment, drives idle chatter. */
  idleFor: number;
  pregnant: number;
  /**
   * Happiness is an expensive score, so it is recomputed on a stagger and
   * merely damped toward on the ticks in between.
   */
  happinessTarget: number;
  /**
   * Seconds before a hungry villager who found nothing to eat looks again.
   * Optional so that older saves load.
   */
  hungerWait?: number;
}

export interface HaulJob {
  id: number;
  good: GoodId;
  amount: number;
  /** -1 means "any global storehouse holding the good". */
  fromId: number;
  toId: number;
  priority: number;
  claimedBy: number;
}

export interface ResearchState {
  completed: Set<ResearchId>;
  /** Currently studied topic. */
  active: ResearchId | null;
  progress: number;
  queue: ResearchId[];
}

export interface TradeContract {
  id: number;
  partnerId: string;
  /** Positive amount = we sell, negative = we buy. */
  direction: 'sell' | 'buy';
  good: GoodId;
  amount: number;
  unitPrice: number;
  /** Seconds remaining until the caravan arrives. */
  eta: number;
  totalTravel: number;
  state: 'outbound' | 'done' | 'cancelled';
}

export type VillageEventKind =
  | 'fire'
  | 'disease'
  | 'rain_blessing'
  | 'harsh_winter'
  | 'bumper_crop'
  | 'wandering_family'
  | 'merchant_visit'
  | 'relief_convoy'
  | 'wolves';

export interface ActiveEvent {
  id: number;
  kind: VillageEventKind;
  title: string;
  body: string;
  /** Seconds remaining. */
  remaining: number;
  duration: number;
  severity: number;
  /** Buildings involved, when relevant. */
  targets: number[];
  icon: string;
  tone: 'good' | 'bad' | 'neutral';
}

export interface Notification {
  id: number;
  text: string;
  icon: string;
  tone: 'good' | 'bad' | 'neutral';
  time: number;
  /** Optional camera focus. */
  fx?: number;
  fy?: number;
}

export interface VillageStats {
  population: number;
  adults: number;
  children: number;
  employed: number;
  idle: number;
  housingCapacity: number;
  foodStock: number;
  foodDays: number;
  happiness: number;
  health: number;
  gold: number;
  goldPerMinute: number;
  researchRate: number;
  /** 1..6, drives trade reputation and milestones. */
  tier: number;
}
