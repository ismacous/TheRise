import { createNewGame } from '../../../../src/sim/simulation';
import { orderSell } from '../../../../src/sim/economy';
import { TRADE_PARTNERS } from '../../../../src/data/trade';
import { totalGood, findSpot } from './common';
const sim = createNewGame({ seed: 'opening' });
const w = sim.world;
w.research.completed.add('r_trade_post' as any);
w.modifiers.tradeTier = 4;
const hall = w.buildingList.find(b => b.def === 'town_hall')!;
const s = findSpot(w, 'trade_post', hall.cx + 10, hall.cy, 2)!;
w.place('trade_post', s[0], s[1], 0, true);
const p = TRADE_PARTNERS.find(p => p.buys.some(o => o.good === 'bread'))!;
w.refreshStockCache();
console.log('cached bread', w.stockOf('bread'), 'real', totalGood(w, 'bread').inv);
// Within the same half-second, villagers eat or carry off 30 loaves straight from the shelves
// (doEat / doHaul write b.inv directly and do not touch the cache).
let left = 30;
for (const b of w.depotList) { const t = Math.min(left, b.inv.bread ?? 0); b.inv.bread = (b.inv.bread ?? 0) - t; left -= t; if (!b.inv.bread) delete b.inv.bread; }
console.log('after villagers: cached bread', w.stockOf('bread'), 'real', totalGood(w, 'bread').inv);
const t0 = w.treasury;
console.log(orderSell(w, p.id, 'bread', 999));
const c = w.contracts[w.contracts.length - 1];
console.log('contract amount', c.amount, 'x', c.unitPrice, 'gold; bread really shipped =', 45 - 30, '; real bread left', totalGood(w, 'bread').inv);
for (let i = 0; i < 20000 && w.contracts.length; i++) sim.tick(0.1);
console.log('treasury gain from the sale', (w.treasury - t0).toFixed(1));
