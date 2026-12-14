import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDING_IDS,
  BUILDINGS,
  type BuildingDef,
  type BuildingId,
  type Recipe,
} from '../src/data/buildings';
import { ALL_GOOD_IDS, GOODS, type GoodId } from '../src/data/goods';
import { PROFESSIONS } from '../src/data/professions';
import { ALL_RESEARCH_IDS, MAX_TIER, RESEARCH } from '../src/data/research';
import { TRADE_PARTNERS } from '../src/data/trade';
import { computeModifiers } from '../src/sim/modifiers';
import { createNewGame } from '../src/sim/simulation';
import { NODE_GOOD } from '../src/sim/villagers';
import { describeEffect } from '../src/ui/describe';

/**
 * The static half of the data audit (`docs/audit/repro/data/audit.repro.ts`),
 * turned into tests.
 *
 * The old era test only looked at recipe inputs. That is how the market came
 * to cost cloth two eras before anyone could weave, and the iron mine tools
 * that only iron could make: both passed, because a building cost is not a
 * recipe. What a player meets is « débloqué, mais impossible à construire ».
 */

const recipesOf = (d: BuildingDef): Recipe[] =>
  d.recipes && d.recipes.length > 0 ? d.recipes : d.recipe ? [d.recipe] : [];

const unlockEra = (id: BuildingId): number =>
  BUILDINGS[id].requires ? RESEARCH[BUILDINGS[id].requires!].tier : 0;

describe('references', () => {
  it('point at things that exist, both ways', () => {
    const goods = new Set<string>(ALL_GOOD_IDS);
    const good = (ctx: string, g: string) => expect(goods.has(g), `${ctx} : bien inconnu ${g}`).toBe(true);

    for (const id of ALL_BUILDING_IDS) {
      const d = BUILDINGS[id];
      expect(d.id, `${id} : id interne`).toBe(id);
      expect(PROFESSIONS[d.profession], `${id} : métier ${d.profession}`).toBeTruthy();
      expect((d.workers > 0) === (d.profession !== 'idle'), `${id} : postes / métier`).toBe(true);
      if (d.requires) {
        expect(RESEARCH[d.requires], `${id} : étude ${d.requires}`).toBeTruthy();
        expect(RESEARCH[d.requires].unlocks, `${d.requires} ne débloque pas ${id}`).toContain(id);
      }
      if (d.upgradesTo) expect(BUILDINGS[d.upgradesTo], `${id} : palier suivant`).toBeTruthy();
      if (d.placement.kind === 'within') {
        for (const h of d.placement.hosts) expect(BUILDINGS[h], `${id} : hôte ${h}`).toBeTruthy();
      }
      for (const g of Object.keys(d.cost)) good(`${id}.cost`, g);
      for (const g of d.storage?.accepts ?? []) good(`${id}.storage`, g);
      for (const r of recipesOf(d)) {
        for (const g of [...Object.keys(r.inputs), ...Object.keys(r.outputs)]) {
          good(`${id}.recipe`, g);
          if (d.storage?.accepts) {
            expect(d.storage.accepts, `${id} : sa recette utilise ${g}, que son stock refuse`).toContain(g);
          }
        }
      }
      if (d.gather) {
        for (const g of [...Object.keys(d.gather.outputs), ...Object.keys(d.gather.consumes ?? {})]) {
          good(`${id}.gather`, g);
          if (d.storage?.accepts) expect(d.storage.accepts, `${id} : ${g}`).toContain(g);
        }
      }
      if (d.burns) good(`${id}.burns`, d.burns.good);
    }

    for (const id of ALL_RESEARCH_IDS) {
      const r = RESEARCH[id];
      expect(r.id, `${id} : id interne`).toBe(id);
      for (const b of r.unlocks) expect(BUILDINGS[b]?.requires, `${id} débloque ${b}`).toBe(id);
    }

    for (const p of TRADE_PARTNERS) {
      for (const o of [...p.sells, ...p.buys]) good(`commerce ${p.id}`, o.good);
    }
  });

  it('gives every good a real, distinct colour', () => {
    const seen = new Map<string, GoodId>();
    for (const g of ALL_GOOD_IDS) {
      const c = GOODS[g].color.toLowerCase();
      expect(c, `${g} : couleur invalide`).toMatch(/^#[0-9a-f]{6}$/);
      expect(seen.get(c), `${g} a la couleur de ${seen.get(c)}`).toBeUndefined();
      seen.set(c, g);
    }
  });
});

/**
 * For each era, everything the eras up to it can produce — the founders'
 * stock included, for building costs only — iterated until nothing changes.
 * A building unlocked in era N must be buildable, and able to work, in era N
 * with that alone. No trade: a chain that only runs on imports is a chain the
 * village does not have.
 */
function reachability() {
  const start = createNewGame({ seed: 'data-reach' }).world;
  const stocked = new Set(ALL_GOOD_IDS.filter((g) => start.stockOf(g) > 0));
  const made = new Map<GoodId, number>();
  const buildable = new Map<BuildingId, number>();
  const working = new Map<BuildingId, number>();

  for (let era = 0; era <= MAX_TIER; era++) {
    const has = (g: GoodId) => (made.get(g) ?? Infinity) <= era;
    const produce = (g: GoodId) => {
      if (made.has(g)) return false;
      made.set(g, era);
      return true;
    };
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of ALL_BUILDING_IDS) {
        if (unlockEra(id) > era) continue;
        const d = BUILDINGS[id];
        if (!buildable.has(id)) {
          const paid = Object.keys(d.cost).every((g) => has(g as GoodId) || stocked.has(g as GoodId));
          const hosted =
            d.placement.kind !== 'within' ||
            d.placement.hosts.some((h) => (buildable.get(h) ?? Infinity) <= era);
          if (!paid || !hosted) continue;
          buildable.set(id, era);
          changed = true;
        }
        let works = !d.gather && recipesOf(d).length === 0;
        if (d.gather && Object.keys(d.gather.consumes ?? {}).every((g) => has(g as GoodId))) {
          const outs = Object.keys(d.gather.outputs) as GoodId[];
          for (const g of outs.length > 0 ? outs : d.gather.nodes.map((n) => NODE_GOOD[n])) {
            changed = produce(g) || changed;
          }
          works = true;
        }
        for (const r of recipesOf(d)) {
          if (!Object.keys(r.inputs).every((g) => has(g as GoodId))) continue;
          for (const g of Object.keys(r.outputs) as GoodId[]) changed = produce(g) || changed;
          works = true;
        }
        if (works && !working.has(id)) {
          working.set(id, era);
          changed = true;
        }
      }
    }
  }
  return { buildable, working, made };
}

describe('the eras', () => {
  const { buildable, working } = reachability();

  it('let the village build what they unlock, with what they produce', () => {
    for (const id of ALL_BUILDING_IDS) {
      const era = unlockEra(id);
      const at = buildable.get(id);
      expect(
        at,
        `${id} : débloqué à l'ère ${era}, constructible ${at === undefined ? 'jamais' : `à l'ère ${at}`} sans commerce`,
      ).toBe(era);
    }
  });

  it('let what they unlock actually run, without trade', () => {
    for (const id of ALL_BUILDING_IDS) {
      const era = unlockEra(id);
      const at = working.get(id);
      expect(
        at,
        `${id} : débloqué à l'ère ${era}, ne tourne ${at === undefined ? 'jamais' : `qu'à l'ère ${at}`} sans commerce`,
      ).toBe(era);
    }
  });

  it('give a fuelled workshop the mine as well as the charcoal burner', () => {
    // DESIGN §3 : « la charbonnière le fournit tôt, la mine plus tard et en
    // quantité ». A recipe that only takes charcoal leaves the coal mine with
    // nothing to feed.
    for (const id of ALL_BUILDING_IDS) {
      const recipes = recipesOf(BUILDINGS[id]);
      for (const r of recipes) {
        if (!r.inputs.charcoal) continue;
        const twin = recipes.find(
          (o) =>
            o !== r &&
            !o.inputs.charcoal &&
            o.inputs.coal === r.inputs.charcoal &&
            JSON.stringify(o.outputs) === JSON.stringify(r.outputs),
        );
        expect(twin, `${id} : « ${r.label ?? 'recette'} » n'a pas de variante au charbon de mine`).toBeTruthy();
      }
    }
  });
});

describe('trade tiers', () => {
  it('can each be reached by research', () => {
    const everything = computeModifiers(ALL_RESEARCH_IDS);
    for (const p of TRADE_PARTNERS) {
      expect(everything.tradeTier, `${p.name} (palier ${p.tier}) reste fermé à vie`).toBeGreaterThanOrEqual(p.tier);
    }
  });

  it('open in order, whatever order the era is studied in', () => {
    // Two studies of the same era give tiers 3 and 4. Taking the second first
    // must not skip the first.
    const fourth = ALL_RESEARCH_IDS.find((id) =>
      RESEARCH[id].effects.some((e) => e.kind === 'trade_tier' && e.value === 4),
    );
    expect(fourth).toBeTruthy();
    const without = ALL_RESEARCH_IDS.filter(
      (id) => !RESEARCH[id].effects.some((e) => e.kind === 'trade_tier' && e.value === 3),
    );
    expect(computeModifiers(without).tradeTier).toBe(2);
  });
});

describe('research cards', () => {
  it('describe every effect they have', () => {
    for (const id of ALL_RESEARCH_IDS) {
      for (const e of RESEARCH[id].effects) {
        expect(describeEffect(e).trim(), `${id} : pastille vide pour ${e.kind}`).not.toBe('');
      }
    }
  });
});
