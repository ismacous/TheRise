// Targeted reproductions. Run: npx vite-node repro.ts
import { createNewGame, computeStats } from '../../../../src/sim/simulation';
import { BUILDINGS, type BuildingId } from '../../../../src/data/buildings';
import { RESEARCH, ALL_RESEARCH_IDS } from '../../../../src/data/research';
import { TRADE_PARTNERS } from '../../../../src/data/trade';
import { computeModifiers } from '../../../../src/sim/modifiers';
import { workerSlots } from '../../../../src/sim/levels';
import { DAY_SECONDS } from '../../../../src/sim/world';
import { findSpot } from './bot';
import type { World } from '../../../../src/sim/world';

function study(w: World, ...ids: string[]) {
  for (const id of ids) w.research.completed.add(id as any);
  w.modifiers = computeModifiers(w.research.completed);
}

// 1. Tier-swap upgrade charges the gold twice, and can delete/strand the building.
{
  const sim = createNewGame({ seed: 'the-rise' });
  const w = sim.world;
  study(w, 'r_cottages');
  const shack = w.buildingList.find((b) => b.def === 'shack' && b.state === 'active')!;
  const residents = [...shack.residents];
  w.addToStock('planks', 50);
  w.addToStock('stone', 50);
  w.refreshStockCache();
  w.treasury = 25;
  const ok = w.startUpgrade(shack.id);
  const afterStart = w.treasury;
  shack.upgrade!.progress = shack.upgrade!.total;
  w.finishUpgrade(shack.id);
  const cottage = w.buildingList.find((b) => b.def === 'cottage' && b.state === 'active');
  console.log('[1a] shacks active now:', w.buildingList.filter((b) => b.def === 'shack' && b.state === 'active').length, '(3 au départ)');
  console.log('[1a] shack->cottage start ok=', ok, 'gold 25 ->', afterStart, '-> after finish', w.treasury, '| cottage exists:', !!cottage, '| shack still there:', w.buildings.has(shack.id), '| residents before', residents.length, 'now', cottage?.residents.length ?? 'n/a');
  // Now with enough gold: double charge.
  const sim2 = createNewGame({ seed: 'the-rise' });
  const w2 = sim2.world;
  study(w2, 'r_cottages');
  const s2 = w2.buildingList.find((b) => b.def === 'shack' && b.state === 'active')!;
  w2.addToStock('planks', 50);
  w2.addToStock('stone', 50);
  w2.refreshStockCache();
  w2.treasury = 100;
  w2.startUpgrade(s2.id);
  const g1 = w2.treasury;
  s2.upgrade!.progress = s2.upgrade!.total;
  w2.finishUpgrade(s2.id);
  console.log('[1b] cottage goldCost=', BUILDINGS.cottage.goldCost, ' gold 100 -> start', g1, '-> finish', w2.treasury, '(paid', 100 - w2.treasury, ')');
  // Worst case: a tier-swap whose old def also costs gold (quarry 10 -> great_quarry 90).
  const sim3 = createNewGame({ seed: 'the-rise' });
  const w3 = sim3.world;
  study(w3, ...ALL_RESEARCH_IDS);
  w3.treasury = 5000;
  const spot = findSpot(w3, 'quarry');
  const q = spot ? w3.place('quarry', spot[0], spot[1], 0, true) : null;
  if (q) {
    while (q.workers.length < workerSlots(q) && w3.assignWorker(q.id)) {}
    q.inv.stone = 40;
    w3.addToStock('planks', 100);
    w3.addToStock('tools', 20);
    w3.refreshStockCache();
    const target = 90; // great quarry gold
    w3.treasury = target + 5; // enough to start, not to pay twice
    const started = w3.startUpgrade(q.id);
    q.upgrade!.progress = q.upgrade!.total;
    const workers = [...q.workers];
    w3.finishUpgrade(q.id);
    const gq = w3.buildingList.find((b) => b.def === 'great_quarry');
    const back = w3.buildingList.find((b) => b.def === 'quarry');
    const vs = workers.map((id) => w3.villagerById.get(id)!);
    // control: same thing with plenty of gold
    const sim4 = createNewGame({ seed: 'the-rise' });
    const w4 = sim4.world;
    study(w4, ...ALL_RESEARCH_IDS);
    w4.treasury = 5000;
    const q4 = w4.place('quarry', spot![0], spot![1], 0, true)!;
    w4.addToStock('planks', 100); w4.addToStock('tools', 20); w4.refreshStockCache();
    w4.treasury = 1000;
    w4.startUpgrade(q4.id); const gs = w4.treasury; q4.upgrade!.progress = q4.upgrade!.total; w4.finishUpgrade(q4.id);
    console.log('[1c-ctrl] with 1000 gold: start ->', gs, 'finish ->', w4.treasury, 'great_quarry:', w4.buildingList.some((b) => b.def === 'great_quarry'));
    console.log('[1c] quarry->great_quarry started=', started, 'treasury now', w3.treasury, '| great_quarry:', !!gq, '| quarry restored:', !!back, back ? `inv=${JSON.stringify(back.inv)} workers=${back.workers.length}` : '', '| ex-workers workId:', vs.map((v) => v.workId).join(','));
  }
}

// 2. Trade tier 4 partners can never be reached.
{
  let maxTier = 0;
  for (const id of ALL_RESEARCH_IDS) for (const e of RESEARCH[id].effects) if (e.kind === 'trade_tier') maxTier = Math.max(maxTier, e.value);
  const unreachable = TRADE_PARTNERS.filter((p) => p.tier > maxTier).map((p) => `${p.id}(tier ${p.tier})`);
  const m = computeModifiers(ALL_RESEARCH_IDS as any);
  console.log('[2] max trade tier with every study =', m.tradeTier, '| unreachable partners:', unreachable.join(', '));
}

// 3. Construction costs that need a good no earlier era (nor the start stock, nor trade) can provide.
{
  const era: Record<string, number> = {};
  const setEra = (g: string, t: number) => (era[g] = Math.min(era[g] ?? 99, t));
  for (const g of ['logs', 'planks', 'stone', 'berries', 'bread']) setEra(g, 0); // start stock
  for (const def of Object.values(BUILDINGS) as any[]) {
    const t = def.requires ? RESEARCH[def.requires].tier : 0;
    for (const r of def.recipes ?? (def.recipe ? [def.recipe] : [])) for (const g of Object.keys(r.outputs)) setEra(g, t);
    for (const g of Object.keys(def.gather?.outputs ?? {})) setEra(g, t);
  }
  // Trade: needs a trade post (era 3) and the partner tier's study.
  const tierStudy: Record<number, number> = {};
  for (const id of ALL_RESEARCH_IDS) for (const e of RESEARCH[id].effects) if (e.kind === 'trade_tier') tierStudy[e.value] = Math.min(tierStudy[e.value] ?? 99, RESEARCH[id].tier);
  for (const p of TRADE_PARTNERS) for (const o of p.sells) setEra(o.good, Math.max(3, tierStudy[p.tier] ?? 99));
  const out: string[] = [];
  for (const def of Object.values(BUILDINGS) as any[]) {
    const t = def.requires ? RESEARCH[def.requires].tier : 0;
    for (const g of Object.keys(def.cost)) if ((era[g] ?? 99) > t) out.push(`${def.id} (ère ${t}) coûte ${g} (dispo ère ${era[g] ?? '∞'})`);
  }
  console.log('[3] costs ahead of their era:\n   ' + out.join('\n   '));
}

// 4. Free logs: placing a site on trees salvages them, cancelling refunds the plan.
{
  const sim = createNewGame({ seed: 'the-rise' });
  const w = sim.world;
  const before = w.stockOf('logs');
  let cycles = 0;
  for (let r = 6; r < 40 && cycles < 30; r++) {
    for (let a = 0; a < 48 && cycles < 30; a++) {
      const x = Math.round(w.startX + Math.cos((a / 48) * Math.PI * 2) * r);
      const y = Math.round(w.startY + Math.sin((a / 48) * Math.PI * 2) * r);
      if (!w.canPlace('storehouse', x, y).ok) continue;
      let trees = 0;
      const [fw, fh] = w.footprint('storehouse', 0);
      for (let j = y; j < y + fh; j++) for (let i = x; i < x + fw; i++) {
        const n = w.nodes.get(w.map.blocker[w.map.idx(i, j)]);
        if (n && n.kind === 'tree') trees++;
      }
      if (trees < 3) continue;
      const b = w.place('storehouse', x, y, 0, false);
      if (b) {
        w.startDemolish(b.id); // a plan nobody started is cancelled outright
        cycles++;
      }
    }
  }
  w.refreshStockCache();
  console.log('[4] place+cancel on forest x', cycles, ': logs', before, '->', w.stockOf('logs'), '(no worker, no time, no gold)');
}

// 5. Wandering family adults arrive past OLD_AGE.
{
  const sim = createNewGame({ seed: 'family' });
  const w = sim.world;
  console.log('[5] wandering family adult age range 22..38 days vs OLD_AGE=26, canWork < 38 (see events.ts)');
}
