import { describe, expect, it } from 'vitest';
import { computeStats, createNewGame } from '../../src/sim/simulation';
import { DAY_SECONDS } from '../../src/sim/world';
import { decide } from '../../docs/audit/repro/play/bot';

/**
 * Trois ans de partie, joués par le bot « joueur raisonnable » de l'audit.
 *
 * Lent (plusieurs minutes par graine) : ne tourne qu'avec THERISE_SLOW=1.
 *
 *   THERISE_SLOW=1 npx vitest run tests/slow
 *
 * Avant le lot 2, les deux graines finissaient à 0 habitant (famine
 * irrécupérable, JEU-C3). Le forestier est écarté tant que le lot 3 n'a pas
 * réglé le coût du pathfinding qu'il provoque (JEU-C2).
 */
const SLOW = !!process.env.THERISE_SLOW;
const YEARS = 3;
const DAYS = YEARS * 12;

describe.skipIf(!SLOW)('three years of a reasonable player', () => {
  for (const seed of ['the-rise', 'vallee-1']) {
    it(`keeps ${seed} alive for ${YEARS} years`, () => {
      process.env.NO_FORESTER = '1';
      const sim = createNewGame({ seed });
      const w = sim.world;
      const steps = Math.round((DAYS * DAY_SECONDS) / 0.1);
      let minPop = Infinity;
      let decideTimer = 0;
      const t0 = performance.now();
      for (let i = 0; i < steps; i++) {
        sim.tick(0.1);
        decideTimer -= 0.1;
        if (decideTimer <= 0) {
          decideTimer = 10;
          decide(sim);
          minPop = Math.min(minPop, w.villagers.length);
        }
        if (i % 36000 === 0) {
          const ms = (performance.now() - t0) / Math.max(1, i);
          console.log(`${seed} day ${w.time.day}: population ${w.villagers.length}, ${ms.toFixed(2)} ms/tick`);
        }
      }
      computeStats(w);
      console.log(`${seed}: day ${w.time.day}, population ${w.stats.population} (min ${minPop}), tier ${w.stats.tier}`);
      expect(w.time.day).toBeGreaterThanOrEqual(DAYS);
      expect(w.stats.population).toBeGreaterThan(0);
      expect(minPop).toBeGreaterThan(0);
    }, 3_600_000);
  }
});
