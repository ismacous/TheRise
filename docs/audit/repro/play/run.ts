import { writeFileSync } from 'node:fs';
import { createNewGame, computeStats, type Simulation } from '../../../../src/sim/simulation';
import { serialize, deserialize } from '../../../../src/sim/save';
import { BUILDINGS } from '../../../../src/data/buildings';
import { outputRates } from '../../../../src/sim/output';
import { unlockedTier } from '../../../../src/sim/research';
import { DAY_SECONDS } from '../../../../src/sim/world';
import { STUCK_LIMIT } from '../../../../src/sim/villagers';
import { reachable, botTime } from './bot';
import { attribute } from './attrib';
const attribLog: string[] = [];
let attribCount = 0;
import { decide, log, failures, blockedWish, tradeLog, relocations, relocFail } from './bot';

const seed = process.argv[2] ?? 'the-rise';
const days = Number(process.argv[3] ?? 72);
const out = process.argv[4] ?? `audit-out/play/out-${seed}.json`;
const saveEvery = Number(process.argv[5] ?? 0); // days; 0 = never round-trip

let sim: Simulation = createNewGame({ seed });
const GEN = { seed };

const deaths: Record<string, number> = {};
let births = 0;
const eventsSeen: Record<string, number> = {};
const seenEventIds = new Set<number>();
function hook(s: Simulation) {
  s.world.emitter.on('villagerDied', ({ cause }: any) => (deaths[cause] = (deaths[cause] ?? 0) + 1));
  s.world.emitter.on('villagerBorn', () => births++);
  s.world.emitter.on('buildingDestroyed', (b: any) => (destroyed[b.def] = (destroyed[b.def] ?? 0) + 1));
}
const destroyed: Record<string, number> = {};
hook(sim);

const samples: any[] = [];
const sig = new Map<number, { s: string; x: number; y: number; t: number }>();
const stagnant: Record<string, number> = {};
const stagnantExamples: string[] = [];
const bInfo = new Map<number, { def: string; activeSince: number | null; produced: boolean; staffedSecs: number }>();
let tickMs = 0;
let ticks = 0;
const DT = 0.1;
const total = Math.round((days * DAY_SECONDS) / DT);
let decideTimer = 0;
let sampleTimer = 0;
let saveTimer = saveEvery * DAY_SECONDS;
const roundTrips: any[] = [];

for (let i = 0; i < total; i++) {
  const t0 = performance.now();
  sim.tick(DT);
  tickMs += performance.now() - t0;
  ticks++;
  const w = sim.world;
  decideTimer -= DT;
  if (decideTimer <= 0) {
    decideTimer = 10;
    decide(sim);
  }
  // Stagnation: walking/hauling but no movement for 300 s.
  if (i % 50 === 0) {
    for (const v of w.villagers) {
      const s = `${v.task.kind}:${v.task.targetId ?? v.task.toId ?? ''}:${v.task.phase ?? ''}:${v.state}`;
      const p = sig.get(v.id);
      if (!p || p.s !== s || Math.hypot(p.x - v.x, p.y - v.y) > 1.5) {
        sig.set(v.id, { s, x: v.x, y: v.y, t: w.time.elapsed });
      } else if (w.time.elapsed - p.t > 300 && (v.state === 'walking' || v.state === 'hauling' || (v.state === 'idle' && v.workId !== 0))) {
        stagnant[s.split(':')[0] + '/' + v.state] = (stagnant[s.split(':')[0] + '/' + v.state] ?? 0) + 1;
        if (stagnantExamples.length < 40) stagnantExamples.push(`d${w.time.day} v${v.id} ${v.profession} ${s} at ${v.x.toFixed(1)},${v.y.toFixed(1)} work=${v.workId} sat=${v.satiety.toFixed(0)}`);
        p.t = w.time.elapsed; // count once per 300 s
      }
    }
    for (const b of w.buildingList) {
      let info = bInfo.get(b.id);
      if (!info) bInfo.set(b.id, (info = { def: b.def, activeSince: null, produced: false, staffedSecs: 0 }));
      if (b.state === 'active' && info.activeSince === null) info.activeSince = w.time.day;
      if (b.workers.length > 0 && b.state === 'active') info.staffedSecs += 5;
      if (!info.produced && b.output.measured && outputRates(b).length > 0) info.produced = true;
    }
  }
  sampleTimer -= DT;
  if (sampleTimer <= 0) {
    sampleTimer = DAY_SECONDS / 2;
    computeStats(w);
    const st = w.stats;
    const stalls: Record<string, number> = {};
    let longStalls = 0;
    for (const b of w.buildingList) {
      if (b.stall && b.state === 'active') {
        const k = `${b.def}:${b.stall}`;
        stalls[k] = (stalls[k] ?? 0) + 1;
        if (b.idleTime > DAY_SECONDS) longStalls++;
      }
    }
    const tasks: Record<string, number> = {};
    let stuck = 0;
    let starving = 0;
    let homeless = 0;
    let sick = 0;
    let unassigned = 0;
    for (const v of w.villagers) {
      tasks[v.task.kind] = (tasks[v.task.kind] ?? 0) + 1;
      if (v.stuckTimer > STUCK_LIMIT / 2) stuck++;
      if (v.satiety < 5) starving++;
      if (!v.homeId) homeless++;
      if (v.sick > 0) sick++;
      if (v.profession === 'idle') unassigned++;
    }
    for (const e of w.activeEvents) if (!seenEventIds.has(e.id)) {
      seenEventIds.add(e.id);
      eventsSeen[e.kind] = (eventsSeen[e.kind] ?? 0) + 1;
    }
    const rm = reachable(w);
    let cutB = 0, cutV = 0, planted = 0;
    for (const b of w.buildingList) { const en = w.entranceOf(b); if (!rm[w.map.idx(Math.floor(en.x), Math.floor(en.y))]) cutB++; }
    for (const v of w.villagers) if (!rm[w.map.idx(Math.floor(v.x), Math.floor(v.y))]) cutV++;
    for (const n of w.nodes.values()) if (n.kind === 'tree' && n.id >= 1_000_000) planted++;
    const stock: Record<string, number> = {};
    for (const [k, v] of Object.entries(w.stock)) if ((v as number) >= 1) stock[k] = Math.round(v as number);
    const states: Record<string, number> = {};
    for (const b of w.buildingList) states[b.state] = (states[b.state] ?? 0) + 1;
    samples.push({
      day: +(w.time.elapsed / DAY_SECONDS).toFixed(1),
      season: w.time.season,
      year: w.time.year,
      pop: st.population,
      adults: st.adults,
      kids: st.children,
      employed: st.employed,
      unassigned,
      housing: st.housingCapacity,
      homeless,
      foodDays: +st.foodDays.toFixed(2),
      happy: +st.happiness.toFixed(1),
      health: +st.health.toFixed(1),
      gold: Math.round(w.treasury),
      tier: st.tier,
      era: unlockedTier(w),
      studies: w.research.completed.size,
      activeStudy: w.research.active,
      store: `${Math.round(w.stockUsed)}/${w.stockCapacity}`,
      stock,
      states,
      buildings: w.buildingList.length,
      stalls,
      longStalls,
      tasks,
      stuck,
      cutB,
      cutV,
      planted,
      starving,
      sick,
      deaths: { ...deaths },
      births,
      tickMs: +(tickMs / Math.max(1, ticks)).toFixed(3),
    });
    if (tickMs / Math.max(1, ticks) > 8 && attribCount < 6) {
      attribCount++;
      const rep = `d${(w.time.elapsed / DAY_SECONDS).toFixed(1)} pop=${w.villagers.length} food=${w.stats.foodDays.toFixed(2)}\n` + attribute(sim, 300);
      attribLog.push(rep);
      console.log(rep);
    }
    tickMs = 0;
    ticks = 0;
    const last = samples[samples.length - 1];
    console.log(
      (samples.length % 4 === 0 ? (dump(), '') : '') + `${seed} d${last.day} ${last.season} pop=${last.pop}(${last.adults}a/${last.kids}k) emp=${last.employed} un=${last.unassigned} house=${last.housing} food=${last.foodDays}d happy=${last.happy} gold=${last.gold} tier=${last.tier} era=${last.era} st=${last.studies} store=${last.store} stalls=${Object.keys(last.stalls).length} stuck=${last.stuck} cut=${last.cutB}b/${last.cutV}v planted=${last.planted} starv=${last.starving} tick=${last.tickMs}ms bot=${(botTime.ms/1000).toFixed(1)}s`,
    );
  }
  if (saveEvery > 0) {
    saveTimer -= DT;
    if (saveTimer <= 0) {
      saveTimer = saveEvery * DAY_SECONDS;
      computeStats(w);
      const before = { pop: w.stats.population, gold: w.treasury, food: w.totalFood(), b: w.buildingList.length, used: w.stockUsed };
      const data = JSON.parse(JSON.stringify(serialize(sim, GEN)));
      const ns = deserialize(data);
      computeStats(ns.world);
      const after = { pop: ns.world.stats.population, gold: ns.world.treasury, food: ns.world.totalFood(), b: ns.world.buildingList.length, used: ns.world.stockUsed };
      roundTrips.push({ day: w.time.day, before, after, bytes: JSON.stringify(data).length });
      ns.speed = sim.speed;
      sim = ns;
      hook(sim);
    }
  }
}

function dump() {
const w = sim.world;
const never: Record<string, number> = {};
for (const [id, info] of bInfo) {
  const b = w.buildings.get(id);
  if (!b) continue;
  const def = BUILDINGS[b.def];
  const producer = !!(def.gather || def.recipe || def.recipes);
  if (producer && b.state === 'active' && !info.produced && info.staffedSecs > DAY_SECONDS) never[`${b.def}:${b.stall ?? '-'}`] = (never[`${b.def}:${b.stall ?? '-'}`] ?? 0) + 1;
}
const finalBuildings: Record<string, number> = {};
for (const b of w.buildingList) finalBuildings[`${b.def}${b.level > 1 ? '@' + b.level : ''}:${b.state}`] = (finalBuildings[`${b.def}${b.level > 1 ? '@' + b.level : ''}:${b.state}`] ?? 0) + 1;
writeFileSync(
  out,
  JSON.stringify({ seed, days, samples, deaths, births, eventsSeen, destroyed, stagnant, stagnantExamples, never, finalBuildings, failures, blockedWish, tradeLog, relocations, relocFail, attribLog, roundTrips, research: [...w.research.completed], log }, null, 1),
);
}
dump();
console.log('DONE', seed, JSON.stringify({ deaths, births, eventsSeen, stagnant, failures, tradeLog, relocations, relocFail }));
