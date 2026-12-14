/*
 * Audit des données d'équilibrage de The Rise.
 * Script d'audit hors dépôt : importe les données et la simulation par chemin
 * absolu, ne modifie rien. Lancer depuis la racine du dépôt :
 *   npx vitest run --root audit-out/data
 */
import { describe, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { BUILDINGS, ALL_BUILDING_IDS, type BuildingId, type BuildingDef, type Recipe } from '../../../../src/data/buildings';
import { GOODS, ALL_GOOD_IDS, type GoodId } from '../../../../src/data/goods';
import { RESEARCH, ALL_RESEARCH_IDS, MAX_TIER, type ResearchId } from '../../../../src/data/research';
import { TRADE_PARTNERS } from '../../../../src/data/trade';
import { PROFESSIONS } from '../../../../src/data/professions';
import { OBJECTIVES } from '../../../../src/sim/objectives';
import { NODE_GOOD, NUTRITION_PER_DAY, BASE_SPEED, OLD_AGE, ADULT_AGE } from '../../../../src/sim/villagers';
import { DAY_SECONDS, DAYS_PER_SEASON } from '../../../../src/sim/clock';
import { createNewGame } from '../../../../src/sim/simulation';
import { computeModifiers } from '../../../../src/sim/modifiers';
import { upgradeTargetOf } from '../../../../src/sim/levels';
import { World } from '../../../../src/sim/world';

const out: string[] = [];
const log = (s = '') => out.push(s);
const problems: Array<{ sev: string; msg: string }> = [];
const flag = (sev: string, msg: string) => problems.push({ sev, msg });

const recipesOf = (d: BuildingDef): Recipe[] => (d.recipes && d.recipes.length ? d.recipes : d.recipe ? [d.recipe] : []);
const eraOfBuilding = (id: BuildingId): number => (BUILDINGS[id].requires ? RESEARCH[BUILDINGS[id].requires!].tier : 0);

describe('audit données', () => {
  it('références', () => {
    log('## 1. Intégrité des références');
    const goodSet = new Set<string>(ALL_GOOD_IDS);
    const check = (ctx: string, g: string) => {
      if (!goodSet.has(g)) flag('CRIT', `${ctx}: bien inconnu ${g}`);
    };
    for (const id of ALL_BUILDING_IDS) {
      const d = BUILDINGS[id];
      if (d.id !== id) flag('CRIT', `${id}: id interne ${d.id}`);
      if (!PROFESSIONS[d.profession]) flag('CRIT', `${id}: profession inconnue ${d.profession}`);
      if (d.requires && !RESEARCH[d.requires]) flag('CRIT', `${id}: requires inconnu ${d.requires}`);
      if (d.requires && !RESEARCH[d.requires].unlocks.includes(id))
        flag('MAJ', `${id}.requires=${d.requires} mais cette étude ne le liste pas dans unlocks`);
      if (d.upgradesTo && !BUILDINGS[d.upgradesTo]) flag('CRIT', `${id}: upgradesTo inconnu`);
      if (d.placement.kind === 'within') for (const h of d.placement.hosts) if (!BUILDINGS[h]) flag('CRIT', `${id}: hôte inconnu ${h}`);
      for (const g of Object.keys(d.cost)) check(`${id}.cost`, g);
      for (const r of recipesOf(d)) {
        for (const g of Object.keys(r.inputs)) check(`${id}.recipe.in`, g);
        for (const g of Object.keys(r.outputs)) check(`${id}.recipe.out`, g);
        // Les entrées/sorties doivent être acceptées par le stock du bâtiment
        for (const g of [...Object.keys(r.inputs), ...Object.keys(r.outputs)])
          if (d.storage?.accepts && !d.storage.accepts.includes(g as GoodId))
            flag('MAJ', `${id}: recette utilise ${g} absent de storage.accepts`);
      }
      if (d.gather) {
        for (const g of Object.keys(d.gather.outputs)) check(`${id}.gather.out`, g);
        for (const g of Object.keys(d.gather.consumes ?? {})) check(`${id}.gather.consumes`, g);
        for (const g of [...Object.keys(d.gather.outputs), ...Object.keys(d.gather.consumes ?? {})])
          if (d.storage?.accepts && !d.storage.accepts.includes(g as GoodId))
            flag('MAJ', `${id}: gather utilise ${g} absent de storage.accepts`);
      }
      for (const g of d.storage?.accepts ?? []) check(`${id}.storage`, g);
      if ((d.workers > 0) !== (d.profession !== 'idle')) flag('MIN', `${id}: workers=${d.workers} / profession=${d.profession}`);
    }
    for (const id of ALL_RESEARCH_IDS) {
      const r = RESEARCH[id];
      if (r.id !== id) flag('CRIT', `${id}: id interne ${r.id}`);
      for (const b of r.unlocks) {
        if (!BUILDINGS[b]) flag('CRIT', `${id}: débloque un id inconnu ${b}`);
        else if (BUILDINGS[b].requires !== id) flag('MAJ', `${id} liste ${b} mais ${b}.requires=${BUILDINGS[b].requires}`);
      }
      if (r.unlocks.length === 0 && r.effects.length === 0) flag('MAJ', `${id}: ne débloque rien et n'a aucun effet`);
    }
    for (const p of TRADE_PARTNERS) for (const o of [...p.sells, ...p.buys]) check(`trade ${p.id}`, o.good);
    // Paires de couleurs
    const colors = new Map<string, string>();
    for (const g of ALL_GOOD_IDS) {
      const c = GOODS[g].color.toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(c)) flag('MIN', `${g}: couleur invalide ${c}`);
      if (colors.has(c)) flag('MIN', `couleur dupliquée ${c}: ${colors.get(c)} / ${g}`);
      colors.set(c, g);
    }
    log(`Bâtiments: ${ALL_BUILDING_IDS.length}, biens: ${ALL_GOOD_IDS.length}, études: ${ALL_RESEARCH_IDS.length}`);
  });

  it('graphe de production', () => {
    log('\n## 2. Graphe production / consommation');
    const producers = new Map<GoodId, string[]>();
    const consumers = new Map<GoodId, string[]>();
    const add = (m: Map<GoodId, string[]>, g: GoodId, who: string) => {
      if (!m.has(g)) m.set(g, []);
      if (!m.get(g)!.includes(who)) m.get(g)!.push(who);
    };
    for (const id of ALL_BUILDING_IDS) {
      const d = BUILDINGS[id];
      for (const r of recipesOf(d)) {
        for (const g of Object.keys(r.inputs) as GoodId[]) add(consumers, g, `${id}(recette)`);
        for (const g of Object.keys(r.outputs) as GoodId[]) add(producers, g, id);
      }
      if (d.gather) {
        const outs = Object.keys(d.gather.outputs) as GoodId[];
        if (outs.length === 0) for (const n of d.gather.nodes) add(producers, NODE_GOOD[n], id);
        for (const g of outs) add(producers, g, id);
        for (const g of Object.keys(d.gather.consumes ?? {}) as GoodId[]) add(consumers, g, `${id}(consomme)`);
      }
      for (const g of Object.keys(d.cost) as GoodId[]) add(consumers, g, `${id}(construction)`);
    }
    for (const g of ALL_GOOD_IDS) {
      if (GOODS[g].nutrition > 0) add(consumers, g, 'repas');
      if ((GOODS[g].comfort ?? 0) > 0) add(consumers, g, 'marché(confort)');
    }
    for (const p of TRADE_PARTNERS) for (const o of p.buys) add(consumers, o.good, `vente:${p.id}(palier ${p.tier})`);
    for (const p of TRADE_PARTNERS) for (const o of p.sells) add(producers, o.good, `achat:${p.id}(palier ${p.tier})`);
    log('| Bien | Producteurs | Consommateurs |');
    log('|---|---|---|');
    for (const g of ALL_GOOD_IDS) {
      const pr = producers.get(g) ?? [];
      const co = consumers.get(g) ?? [];
      log(`| ${g} | ${pr.join(', ') || '**aucun**'} | ${co.join(', ') || '**aucun**'} |`);
      if (pr.length === 0) flag('CRIT', `${g}: jamais produit`);
      if (co.length === 0) flag('MAJ', `${g}: jamais consommé`);
      const nonTradeCons = co.filter((c) => !c.startsWith('vente:'));
      if (co.length > 0 && nonTradeCons.length === 0) flag('MIN', `${g}: seulement vendu, aucun usage dans le village`);
    }
  });

  it('disponibilité par ère', () => {
    log('\n## 3. Ère de disponibilité réelle (point fixe)');
    // Ère où le joueur peut avoir trade tier t
    const tradeTierEra = (t: number): number => {
      let best = Infinity;
      for (const id of ALL_RESEARCH_IDS) for (const e of RESEARCH[id].effects) if (e.kind === 'trade_tier' && e.value >= t) best = Math.min(best, RESEARCH[id].tier);
      return best;
    };
    for (let t = 1; t <= 4; t++) log(`Palier commercial ${t}: ère ${tradeTierEra(t)}`);
    for (const p of TRADE_PARTNERS) if (tradeTierEra(p.tier) === Infinity) flag('CRIT', `partenaire ${p.id} (palier ${p.tier}) inatteignable : aucune étude ne donne trade_tier ${p.tier}`);

    const start = new Set<GoodId>(['logs', 'planks', 'stone', 'berries', 'bread']);
    const run = (withTrade: boolean) => {
      const goodEra = new Map<GoodId, number>();
      const bEra = new Map<BuildingId, { buildable: number; operational: number }>();
      for (let era = 0; era <= MAX_TIER; era++) {
        let changed = true;
        while (changed) {
          changed = false;
          const avail = (g: GoodId) => (goodEra.get(g) ?? Infinity) <= era;
          for (const id of ALL_BUILDING_IDS) {
            const d = BUILDINGS[id];
            if (eraOfBuilding(id) > era) continue;
            // town_hall pré-existe ; les bâtiments de départ aussi
            const costOk = Object.keys(d.cost).every((g) => avail(g as GoodId) || start.has(g as GoodId));
            const hostOk = d.placement.kind !== 'within' || d.placement.hosts.some((h) => (bEra.get(h)?.buildable ?? Infinity) <= era);
            if (!costOk || !hostOk) continue;
            const cur = bEra.get(id);
            if (!cur) { bEra.set(id, { buildable: era, operational: Infinity }); changed = true; }
            const rs = recipesOf(d);
            const consumesOk = Object.keys(d.gather?.consumes ?? {}).every((g) => avail(g as GoodId));
            const produce = (outs: GoodId[]) => {
              for (const g of outs) if (!goodEra.has(g)) { goodEra.set(g, era); changed = true; }
            };
            let operational = false;
            if (d.gather && consumesOk) {
              const outs = Object.keys(d.gather.outputs) as GoodId[];
              produce(outs.length ? outs : d.gather.nodes.map((n) => NODE_GOOD[n]));
              operational = true;
            }
            for (const r of rs) {
              if (Object.keys(r.inputs).every((g) => avail(g as GoodId))) {
                produce(Object.keys(r.outputs) as GoodId[]);
                operational = true;
              }
            }
            if (!d.gather && rs.length === 0) operational = true;
            const e = bEra.get(id)!;
            if (operational && e.operational === Infinity) { e.operational = era; changed = true; }
          }
          if (withTrade) {
            const postOk = (bEra.get('trade_post')?.buildable ?? Infinity) <= era;
            if (postOk) for (const p of TRADE_PARTNERS) if (tradeTierEra(p.tier) <= era) for (const o of p.sells) if (!goodEra.has(o.good)) { goodEra.set(o.good, era); changed = true; }
          }
        }
      }
      return { goodEra, bEra };
    };
    const noTrade = run(false);
    const withTrade = run(true);
    log('\n### Bâtiments : ère de déblocage vs ère où il devient constructible / opérationnel');
    log('(0 = disponible dès le départ ; « stock » = coût couvert seulement par le stock de départ)');
    log('| Bâtiment | Étude | Ère déblocage | Constructible (sans commerce) | Opérationnel (sans commerce) | Constructible (avec commerce) | Opérationnel (avec commerce) |');
    log('|---|---|---|---|---|---|---|');
    for (const id of ALL_BUILDING_IDS) {
      const u = eraOfBuilding(id);
      const a = noTrade.bEra.get(id);
      const b = withTrade.bEra.get(id);
      const f = (x?: number) => (x === undefined || x === Infinity ? '**jamais**' : String(x));
      log(`| ${id} | ${BUILDINGS[id].requires ?? '—'} | ${u} | ${f(a?.buildable)} | ${f(a?.operational)} | ${f(b?.buildable)} | ${f(b?.operational)} |`);
      const bb = b?.buildable ?? Infinity;
      const bo = b?.operational ?? Infinity;
      const ab = a?.buildable ?? Infinity;
      if (bb > u) flag('MAJ', `${id}: débloqué ère ${u} mais constructible au plus tôt ère ${bb === Infinity ? 'jamais' : bb} (même avec commerce) ; sans commerce ${ab === Infinity ? 'jamais' : ab}`);
      else if (ab > u) flag('MIN', `${id}: débloqué ère ${u}, constructible ère ${u} uniquement via commerce (sans commerce: ${ab === Infinity ? 'jamais' : ab})`);
      if (bo > Math.max(u, bb)) flag('MAJ', `${id}: constructible ère ${bb} mais opérationnel ère ${bo === Infinity ? 'jamais' : bo}`);
    }
    log('\n### Biens : première ère de production');
    log('| Bien | Sans commerce | Avec commerce | Dans le stock de départ |');
    log('|---|---|---|---|');
    for (const g of ALL_GOOD_IDS) {
      const f = (x?: number) => (x === undefined ? '**jamais**' : String(x));
      log(`| ${g} | ${f(noTrade.goodEra.get(g))} | ${f(withTrade.goodEra.get(g))} | ${start.has(g) ? 'oui' : ''} |`);
    }
  });

  it('arbre de recherche', () => {
    log('\n## 4. Arbre de recherche');
    log('| Ère | Études | Coût total | Coût moyen | Durée totale (s) |');
    log('|---|---|---|---|---|');
    for (let t = 1; t <= MAX_TIER; t++) {
      const ds = ALL_RESEARCH_IDS.map((i) => RESEARCH[i]).filter((d) => d.tier === t);
      const c = ds.reduce((s, d) => s + d.cost, 0);
      const du = ds.reduce((s, d) => s + d.duration, 0);
      log(`| ${t} | ${ds.length} | ${c} | ${Math.round(c / ds.length)} | ${du} |`);
    }
    // Effets sans consommateur
    const recipeProfessions = new Set<string>();
    const gatherProfessions = new Set<string>();
    for (const id of ALL_BUILDING_IDS) {
      const d = BUILDINGS[id];
      if (d.gather) gatherProfessions.add(d.profession);
      if (recipesOf(d).length) recipeProfessions.add(d.profession);
    }
    for (const id of ALL_RESEARCH_IDS) {
      for (const e of RESEARCH[id].effects) {
        if (e.kind === 'gather_yield' && e.profession && !gatherProfessions.has(e.profession))
          flag('CRIT', `${id}: gather_yield sur '${e.profession}' mais aucun bâtiment de cueillette n'emploie ce métier (les champs sont des recettes) → effet nul`);
      }
    }
    const kinds = new Set(ALL_RESEARCH_IDS.flatMap((i) => RESEARCH[i].effects.map((e) => e.kind)));
    for (const k of ['craft_yield', 'research_rate', 'work_speed', 'gather_yield', 'move_speed', 'carry_capacity', 'happiness', 'food_upkeep', 'trade_tier', 'deposit_richness', 'fire_risk', 'disease_resist', 'build_speed', 'storage', 'taxation', 'building_level'])
      if (!kinds.has(k as never)) flag('MIN', `type d'effet '${k}' déclaré mais jamais utilisé par une étude`);
    log('\n| Étude | Ère | Coût | Durée | Débloque | Effets |');
    log('|---|---|---|---|---|---|');
    for (const id of ALL_RESEARCH_IDS) {
      const r = RESEARCH[id];
      log(`| ${id} | ${r.tier} | ${r.cost} | ${r.duration} | ${r.unlocks.join(', ') || '—'} | ${r.effects.map((e) => JSON.stringify(e)).join(' ') || '—'} |`);
    }
  });

  it('commerce', () => {
    log('\n## 5. Commerce');
    const sold = new Set(TRADE_PARTNERS.flatMap((p) => p.sells.map((o) => o.good)));
    const bought = new Set(TRADE_PARTNERS.flatMap((p) => p.buys.map((o) => o.good)));
    for (const g of sold) if (bought.has(g)) flag('CRIT', `${g} vendu ET acheté dans le réseau`);
    // Bornes de prix : achat minimal (relation 100, saison la plus basse), vente maximale (relation 100, rang 6, saison la plus haute)
    const seasonsF = (g: GoodId) => (GOODS[g].nutrition > 0 ? [1.15, 1, 0.85, 1.45] : [1, 1, 1, 1]);
    const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
    log('| Conversion (1 lot) | Atelier | Coût achat min | Revente max | Revente min | Marge min | Travail |');
    log('|---|---|---|---|---|---|---|');
    const minBuy = (g: GoodId) => {
      let best = Infinity;
      for (const p of TRADE_PARTNERS) for (const o of p.sells) if (o.good === g)
        seasons.forEach((s, i) => { best = Math.min(best, GOODS[g].value * o.priceMul * 1.15 * 0.88 * seasonsF(g)[i] * (p.seasonBias?.[s] ?? 1)); });
      return best;
    };
    const maxSell = (g: GoodId, worst = false) => {
      let best = worst ? Infinity : 0;
      for (const p of TRADE_PARTNERS) for (const o of p.buys) if (o.good === g)
        seasons.forEach((s, i) => {
          const v = GOODS[g].value * o.priceMul * 0.92 * (worst ? 1 : 1.18 * (1 + 5 * 0.045)) * seasonsF(g)[i] * (p.seasonBias?.[s] ?? 1);
          best = worst ? Math.min(best, v) : Math.max(best, v);
        });
      return best;
    };
    for (const id of ALL_BUILDING_IDS) {
      for (const r of recipesOf(BUILDINGS[id])) {
        const ins = Object.entries(r.inputs) as Array<[GoodId, number]>;
        const outs = Object.entries(r.outputs) as Array<[GoodId, number]>;
        if (!ins.length) continue;
        const cost = ins.reduce((s, [g, n]) => s + minBuy(g) * n, 0);
        const rev = outs.reduce((s, [g, n]) => s + (maxSell(g) === 0 ? 0 : maxSell(g)) * n, 0);
        const revWorst = outs.reduce((s, [g, n]) => s + (maxSell(g, true) === Infinity ? 0 : maxSell(g, true)) * n, 0);
        if (cost === Infinity || rev === 0) continue;
        log(`| ${ins.map(([g, n]) => `${n} ${g}`).join(' + ')} → ${outs.map(([g, n]) => `${n} ${g}`).join(' + ')} | ${id} | ${cost.toFixed(1)} | ${rev.toFixed(1)} | ${revWorst.toFixed(1)} | ${(revWorst - cost).toFixed(1)} | ${r.work} |`);
      }
    }
  });

  it('niveaux', () => {
    log('\n## 6. Rendement des niveaux I/II/III (sortie par lot, arrondie comme en jeu)');
    log('| Bâtiment | Sortie I | Sortie II | Sortie III | Ouvriers I/II/III |');
    log('|---|---|---|---|---|');
    for (const id of ALL_BUILDING_IDS) {
      const d = BUILDINGS[id];
      if (d.upgradesTo) continue;
      const outs: Array<[string, number]> = [];
      for (const r of recipesOf(d).slice(0, 1)) for (const [g, n] of Object.entries(r.outputs)) outs.push([g, n as number]);
      if (d.gather) {
        const e = Object.entries(d.gather.outputs);
        if (e.length === 0) outs.push(['(filon)', 3]);
        for (const [g, n] of e) outs.push([g, n as number]);
      }
      if (!outs.length) continue;
      const lv = (l: number) => outs.map(([g, n]) => `${Math.max(1, Math.round(n * (1 + (l - 1) * 0.35)))} ${g}`).join(', ');
      log(`| ${id} | ${lv(1)} | ${lv(2)} | ${lv(3)} | ${d.workers}/${d.workers + 1}/${d.workers + 2} |`);
      for (const [g, n] of outs) if (Math.max(1, Math.round(n * 1.35)) === n) flag('MIN', `${id}: niveau II ne change pas la sortie de ${g} (${n} → ${n} par lot, arrondi)`);
    }
  });

  it('chiffres DESIGN', () => {
    log('\n## 7. Chiffres de DESIGN.md vs code');
    const sim = createNewGame({ seed: 'audit' });
    const w = sim.world;
    log(`DAY_SECONDS=${DAY_SECONDS} (DESIGN §6: 120 s ; §10: 720 s)`);
    log(`DAYS_PER_SEASON=${DAYS_PER_SEASON} (DESIGN §6: 6 jours, année 24)`);
    log(`NUTRITION_PER_DAY=${NUTRITION_PER_DAY.toFixed(2)} (DESIGN: ≈8,5)`);
    log(`Pain: ${GOODS.bread.nutrition} nutrition = ${(GOODS.bread.nutrition / NUTRITION_PER_DAY).toFixed(2)} jour (DESIGN: ~1,7 jour)`);
    log(`Trésor de départ createNewGame=${w.treasury} ; World.treasury par défaut=${new World({ seed: 'x' }).treasury} (DESIGN: 150)`);
    const food = (w.stock.berries ?? 0) + (w.stock.bread ?? 0);
    const nut = (w.stock.berries ?? 0) * GOODS.berries.nutrition + (w.stock.bread ?? 0) * GOODS.bread.nutrition;
    log(`Larder: ${food} unités, ${nut} nutrition = ${(nut / (w.villagers.length * NUTRITION_PER_DAY)).toFixed(2)} jours pour ${w.villagers.length}`);
    log(`Bûcherons: ${JSON.stringify(BUILDINGS.woodcutter_camp.gather!.outputs)} / ${BUILDINGS.woodcutter_camp.gather!.work} travail (DESIGN: 7 rondins / ~15)`);
    log(`BASE_SPEED=${BASE_SPEED}, ADULT_AGE=${ADULT_AGE}, OLD_AGE=${OLD_AGE}`);
    log(`Storehouse ${BUILDINGS.storehouse.storage!.capacity}/${BUILDINGS.storehouse.storage!.collect}, granary ${BUILDINGS.granary.storage!.capacity}, warehouse ${BUILDINGS.warehouse.storage!.capacity}/${BUILDINGS.warehouse.storage!.collect}`);
  });

  it('objectifs', () => {
    log('\n## 8. Objectifs');
    log('| # | id | Récompense |');
    log('|---|---|---|');
    OBJECTIVES.forEach((o, i) => log(`| ${i + 1} | ${o.id} | ${o.reward.gold} |`));
    log(`Total récompenses: ${OBJECTIVES.reduce((s, o) => s + o.reward.gold, 0)}`);
  });

  it('dynamique : taverne, chandelles, ruines, mine profonde', () => {
    log('\n## 9. Vérifications dynamiques (simulation headless)');
    // Ruines : quelle part de chaumières ?
    const ruinDefs: Record<string, number> = {};
    for (let i = 0; i < 15; i++) {
      const s = createNewGame({ seed: `ruin-${i}` });
      for (const b of s.world.buildingList) if (b.state === 'ruined') ruinDefs[b.def] = (ruinDefs[b.def] ?? 0) + 1;
    }
    log(`Ruines sur 15 parties: ${JSON.stringify(ruinDefs)}`);

    // Taverne + chandelles
    const sim = createNewGame({ seed: 'tavern-audit' });
    const w = sim.world;
    w.research.completed = new Set(ALL_RESEARCH_IDS);
    w.modifiers = computeModifiers(w.research.completed);
    w.treasury = 100000;
    const placeAround = (def: BuildingId) => {
      for (let r = 4; r < 60; r++) for (let a = 0; a < 64; a++) {
        const x = Math.round(w.startX + Math.cos((a / 64) * Math.PI * 2) * r);
        const y = Math.round(w.startY + Math.sin((a / 64) * Math.PI * 2) * r);
        if (!w.canPlace(def, x, y).ok) continue;
        const b = w.place(def, x, y, 0, true);
        if (b) return b;
      }
      return null;
    };
    const tavern = placeAround('tavern')!;
    const uni = placeAround('university')!;
    w.addToStock('ale', 60);
    w.addToStock('candles', 40);
    w.refreshStockCache();
    w.assignWorker(tavern.id); w.assignWorker(tavern.id);
    w.assignWorker(uni.id);
    let maxAle = 0;
    let maxUniCandles = 0;
    let tavernIncome = 0;
    const t0 = w.treasury;
    for (let i = 0; i < 3000; i++) {
      sim.tick(0.1);
      maxAle = Math.max(maxAle, tavern.inv.ale ?? 0);
      maxUniCandles = Math.max(maxUniCandles, uni.inv.candles ?? 0);
    }
    tavernIncome = w.history ? 0 : 0;
    log(`Taverne (2 aubergistes, 60 bières en dépôt, 300 s): ale max en taverne = ${maxAle}, stall = ${tavern.stall}, ouvriers = ${tavern.workers.length}`);
    if (maxAle === 0) flag('CRIT', 'Taverne: aucune bière livrée en 300 s malgré 60 en stock (aucun mécanisme ne l\'approvisionne)');
    const candlesBefore = uni.inv.candles ?? 0;
    for (let i = 0; i < 3000; i++) sim.tick(0.1);
    log(`Université: chandelles max ${maxUniCandles}, avant/après 300 s supplémentaires: ${candlesBefore} → ${uni.inv.candles ?? 0}`);
    if (candlesBefore > 0 && (uni.inv.candles ?? 0) >= candlesBefore) flag('MAJ', 'Université: les chandelles ne sont jamais consommées (bonus ×1,35 permanent)');
    void t0; void tavernIncome;

    // Mine de fer → mine profonde
    const sim2 = createNewGame({ seed: 'deep-audit' });
    const w2 = sim2.world;
    w2.research.completed = new Set(ALL_RESEARCH_IDS);
    w2.modifiers = computeModifiers(w2.research.completed);
    w2.treasury = 100000;
    let tried = 0, refused: Record<string, number> = {};
    for (const n of w2.nodes.values()) {
      if (n.kind !== 'iron_vein' && n.kind !== 'gold_vein') continue;
      const def: BuildingId = n.kind === 'iron_vein' ? 'iron_mine' : 'gold_mine';
      for (const [dx, dy] of [[-1, -1], [-2, -1], [-1, -2], [0, 0], [-2, -2]]) {
        const x = Math.floor(n.x) + dx, y = Math.floor(n.y) + dy;
        if (!w2.canPlace(def, x, y).ok) continue;
        const b = w2.place(def, x, y, 0, true);
        if (!b) continue;
        for (const g of ['planks', 'iron_ingot', 'tools'] as GoodId[]) w2.addToStock(g, 50);
        w2.refreshStockCache();
        const r = w2.canUpgrade(b).reason || 'ok';
        refused[r] = (refused[r] ?? 0) + 1;
        tried++;
        break;
      }
      if (tried >= 25) break;
    }
    log(`Mines de fer/or posées: ${tried}, résultat canUpgrade → mine profonde: ${JSON.stringify(refused)}`);
    void upgradeTargetOf;
  }, 120000);

  it('rapport', () => {
    log('\n## 10. Problèmes détectés automatiquement');
    for (const p of problems) log(`- [${p.sev}] ${p.msg}`);
    writeFileSync('audit-out/data/audit-output.md', out.join('\n'));
    console.log(`${problems.length} problèmes ; sortie dans audit-output.md`);
  });
});
