import type { ResourceNode } from './types';

/**
 * How every generated node looked before the first tick: what a save diffs
 * against. Taken once when the valley is generated, so a save no longer has to
 * generate the whole valley a second time to find out what changed (that was
 * a 100 ms stall on a desktop, several times that on a phone, every autosave).
 *
 * Generated ids count up from 1 with no gaps, so a flat array indexed by id is
 * both the smallest and the fastest form.
 */
export class NodeBaseline {
  /** amount, growth, maxAmount for each id; NaN where no node was generated. */
  private readonly data: Float64Array;

  constructor(nodes: Iterable<ResourceNode>) {
    let maxId = 0;
    const list = [...nodes];
    for (const n of list) maxId = Math.max(maxId, n.id);
    this.data = new Float64Array((maxId + 1) * 3).fill(NaN);
    for (const n of list) {
      const k = n.id * 3;
      this.data[k] = n.amount;
      this.data[k + 1] = n.growth;
      this.data[k + 2] = n.maxAmount;
    }
  }

  /** True when the node was part of the generated valley. */
  has(id: number): boolean {
    const k = id * 3;
    return Number.isInteger(id) && id >= 0 && k < this.data.length && !Number.isNaN(this.data[k]);
  }

  /** True when a generated node still looks exactly as it was generated. */
  unchanged(n: ResourceNode): boolean {
    const k = n.id * 3;
    return this.data[k] === n.amount && this.data[k + 1] === n.growth && this.data[k + 2] === n.maxAmount;
  }

  /** Every generated id, in order. */
  *ids(): IterableIterator<number> {
    for (let id = 0, k = 0; k < this.data.length; id++, k += 3) {
      if (!Number.isNaN(this.data[k])) yield id;
    }
  }
}
