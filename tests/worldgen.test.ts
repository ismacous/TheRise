import { describe, it, expect } from 'vitest';
import { generateWorld } from '../src/sim/worldgen';
import { TERRAIN } from '../src/sim/types';

describe('worldgen shape', () => {
  it('keeps water, forest and buildable land in a playable band', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'the-rise', 'vallee-1', 'vallee-2', 'vallee-3']) {
      const { map, nodes, startX, startY } = generateWorld({ seed });
      const total = map.width * map.height;
      let water = 0;
      let forest = 0;
      let grass = 0;
      let rock = 0;
      for (let i = 0; i < total; i++) {
        const t = map.terrain[i];
        if (t === TERRAIN.WATER) water++;
        else if (t === TERRAIN.FOREST) forest++;
        else if (t === TERRAIN.GRASS) grass++;
        else if (t === TERRAIN.ROCK) rock++;
      }
      const trees = nodes.filter((n) => n.kind === 'tree').length;
      const ores = nodes.filter((n) => n.kind === 'iron_vein' || n.kind === 'coal_vein').length;
      // Fishing and the shoreside workshops should be reachable from the start.
      const shore = map.touchesWater(startX - 20, startY - 20, 40, 40);
      console.log(
        `${seed}: water ${(water / total * 100).toFixed(0)}% forest ${(forest / total * 100).toFixed(0)}% ` +
        `grass ${(grass / total * 100).toFixed(0)}% rock ${(rock / total * 100).toFixed(0)}% ` +
        `trees ${trees} ore ${ores} waterNearStart=${shore}`,
      );
      expect(water / total).toBeGreaterThan(0.02);
      expect(water / total).toBeLessThan(0.35);
      expect(grass / total).toBeGreaterThan(0.1);
      expect(trees).toBeGreaterThan(2000);
      expect(ores).toBeGreaterThan(20);
      const gold = nodes.filter((n) => n.kind === 'gold_vein').length;
      expect(gold).toBeGreaterThan(0);
      expect(shore, `${seed} has no water near the start`).toBe(true);
    }
  }, 60000);

  /**
   * Every ore on the map used to live in a single rocky biome, and that biome
   * was usually a corner: the first wall a player ever built meant a trek
   * across the valley. Stone belongs everywhere, concentrations are welcome,
   * and only gold may be genuinely far away.
   */
  it('scatters ordinary stone across the map instead of piling it in a corner', () => {
    for (const seed of ['a', 'b', 'c', 'the-rise', 'vallee-1', 'vallee-2']) {
      const { map, nodes, startX, startY } = generateWorld({ seed });
      const stone = nodes.filter((n) => n.kind === 'stone_rock');

      // Some within a short walk of the founding village.
      const near = stone.filter((n) => Math.hypot(n.x - startX, n.y - startY) < 45).length;
      expect(near, `${seed}: aucune pierre près du village`).toBeGreaterThan(3);

      // And present in most of the map, not bunched into one region. Quarters
      // rather than halves, because a lake can legitimately empty one.
      const quarters = [0, 0, 0, 0];
      for (const n of stone) {
        quarters[(n.x < map.width / 2 ? 0 : 1) + (n.y < map.height / 2 ? 0 : 2)]++;
      }
      const lived = quarters.filter((q) => q > 2).length;
      expect(lived, `${seed}: pierre dans ${lived} quart(s) seulement`).toBeGreaterThanOrEqual(3);

      // Coal and iron keep concentrations, but not a single one.
      const ore = nodes.filter((n) => n.kind === 'coal_vein' || n.kind === 'iron_vein');
      const oreQuarters = [0, 0, 0, 0];
      for (const n of ore) {
        oreQuarters[(n.x < map.width / 2 ? 0 : 1) + (n.y < map.height / 2 ? 0 : 2)]++;
      }
      expect(
        oreQuarters.filter((q) => q > 0).length,
        `${seed}: minerai dans un seul quart de carte`,
      ).toBeGreaterThanOrEqual(2);
    }
  }, 60000);
});

/**
 * A save only stores what changed since the valley was generated: the terrain
 * and the nodes are regenerated from the seed on load, and the saved diff is
 * applied by node id. If the generator changes, every saved village lands on
 * a different valley — buildings on new relief, "felled" ids applied to other
 * trees. It already happened twice unnoticed (`849872b`, `00a8b13`).
 *
 * So the generator's output is pinned here. If this test fails because you
 * meant to change the valley, bump `SAVE_VERSION` in `src/sim/save.ts` and
 * write a migration that keeps old villages on the valley they were built on
 * (or start saving the terrain), then update the fingerprints.
 */
describe('worldgen fingerprint', () => {
  // What `src/main.ts` passes for a new valley.
  const GAME_GEN = { width: 208, height: 208, forestDensity: 0.62, waterAmount: 0.55, relief: 0.5 };

  function fingerprint(seed: string): string {
    const { map, nodes, startX, startY } = generateWorld({ ...GAME_GEN, seed });
    let h = 0x811c9dc5;
    const eat = (bytes: Uint8Array): void => {
      for (let i = 0; i < bytes.length; i++) {
        h ^= bytes[i];
        h = Math.imul(h, 16777619);
      }
    };
    const bytesOf = (a: ArrayBufferView): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    eat(bytesOf(map.elevation));
    eat(bytesOf(map.terrain));
    eat(bytesOf(map.fertility));
    eat(bytesOf(map.blocker));
    const kinds = new Map<string, number>();
    const row = new Float64Array(8);
    for (const n of nodes) {
      if (!kinds.has(n.kind)) kinds.set(n.kind, kinds.size);
      row.set([n.id, kinds.get(n.kind)!, n.x, n.y, n.amount, n.maxAmount, n.variant, n.growth]);
      eat(bytesOf(row));
    }
    eat(new TextEncoder().encode([...kinds.keys()].join(',')));
    eat(bytesOf(new Float64Array([startX, startY, nodes.length])));
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  it('regenerates the same valley from the same seed', () => {
    const prints = Object.fromEntries(['vallee-1', 'the-rise', 'save-test'].map((s) => [s, fingerprint(s)]));
    expect(prints).toEqual({
      'vallee-1': 'a4574ee6',
      'the-rise': 'ea130260',
      'save-test': '3dde90e5',
    });
  }, 60000);
});
