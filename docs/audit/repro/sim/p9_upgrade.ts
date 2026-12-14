import { createNewGame } from '../../../../src/sim/simulation';
import { computeModifiers } from '../../../../src/sim/modifiers';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
for (const r of ['r_cottages', 'r_logistics']) w.research.completed.add(r as any);
w.modifiers = computeModifiers(w.research.completed);
w.addToStock('planks', 60); w.addToStock('stone', 40); w.refreshStockCache();
// Case 1: shack -> cottage, plenty of coin.
const shack = w.buildingList.find(b => b.def === 'shack' && b.state === 'active')!;
w.treasury = 100;
console.log('canUpgrade', w.canUpgrade(shack));
w.startUpgrade(shack.id);
console.log('after startUpgrade treasury', w.treasury);
w.finishUpgrade(shack.id);
console.log('after finishUpgrade treasury', w.treasury, '(cottage goldCost 20, charged twice?)');
// Case 2: storehouse -> warehouse, the coin is spent elsewhere while the builders work.
const store = w.buildingList.find(b => b.def === 'storehouse')!;
store.workers.push(...[]);
w.assignWorker(store.id); w.assignWorker(store.id);
w.treasury = 70;
const ok = w.startUpgrade(store.id);
console.log('\nstorehouse upgrade started', ok, 'treasury', w.treasury, 'stock planks', w.stockOf('planks'));
w.treasury = 10; // research bought meanwhile
const invBefore = JSON.stringify(store.inv);
w.finishUpgrade(store.id);
const after = w.buildingList.filter(b => b.def === 'storehouse' || b.def === 'warehouse');
console.log('result:', after.map(b => `${b.def} id=${b.id} workers=${b.workers.length}`), 'treasury', w.treasury);
console.log('inventory kept:', JSON.stringify(after[0]?.inv) === invBefore);
