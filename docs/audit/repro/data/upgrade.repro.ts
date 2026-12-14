import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createNewGame } from '../../../../src/sim/simulation';
import { computeModifiers } from '../../../../src/sim/modifiers';
import { ALL_RESEARCH_IDS } from '../../../../src/data/research';
import { BUILDINGS } from '../../../../src/data/buildings';
import { activeObjectives } from '../../../../src/sim/objectives';

const OUT = 'audit-out/data/upgrade-output.md';
it('coût en or d\'une montée de famille (cabane → chaumière, entrepôt → grand entrepôt)', () => {
  const lines: string[] = ['## Montée de famille : or débité'];
  for (const [from, extra] of [['shack', {}], ['storehouse', {}]] as const) {
    const sim = createNewGame({ seed: 'upg-' + from });
    const w = sim.world;
    w.research.completed = new Set(ALL_RESEARCH_IDS);
    w.modifiers = computeModifiers(w.research.completed);
    w.treasury = 1000;
    for (const g of ['planks', 'stone'] as const) w.addToStock(g, 100);
    w.refreshStockCache();
    const b = w.buildingList.find((x) => x.def === from && x.state === 'active')!;
    const to = BUILDINGS[from].upgradesTo!;
    const before = w.treasury;
    const ok = w.startUpgrade(b.id);
    const afterStart = w.treasury;
    w.finishUpgrade(b.id);
    const after = w.treasury;
    const created = w.buildingList.find((x) => x.def === to);
    lines.push(`${from} → ${to} (goldCost ${BUILDINGS[to].goldCost}) : startUpgrade=${ok}, débité au lancement ${before - afterStart}, débité à la fin ${afterStart - after}, total ${before - after}, bâtiment créé=${!!created}`);
    void extra;
  }
  // Cas trésor insuffisant à la fin
  const sim = createNewGame({ seed: 'upg-poor' });
  const w = sim.world;
  w.research.completed = new Set(ALL_RESEARCH_IDS);
  w.modifiers = computeModifiers(w.research.completed);
  w.treasury = 60;
  for (const g of ['planks', 'stone'] as const) w.addToStock(g, 100);
  w.refreshStockCache();
  const st = w.buildingList.find((x) => x.def === 'storehouse')!;
  const workersBefore = st.workers.length;
  const ok = w.startUpgrade(st.id);
  w.finishUpgrade(st.id);
  const wh = w.buildingList.find((x) => x.def === 'warehouse');
  const sh = w.buildingList.find((x) => x.def === 'storehouse');
  lines.push(`Entrepôt → Grand entrepôt avec 60 pièces : startUpgrade=${ok}, trésor final ${w.treasury}, grand entrepôt=${!!wh}, entrepôt restauré=${!!sh} (ouvriers ${workersBefore} → ${sh?.workers.length})`);

  // Objectifs actifs au début de l'ère 2 (ère 1 terminée, marché impossible)
  lines.push('\n## Objectifs affichés quand le village a fini les objectifs 1-7 et 9-10');
  const s2 = createNewGame({ seed: 'obj' });
  for (const id of ['wood', 'sawmill', 'food', 'houses', 'university', 'research', 'forester', 'pop20', 'stone']) s2.world.completedObjectives.add(id);
  lines.push('Actifs : ' + activeObjectives(s2.world).map((o) => o.id).join(', '));
  appendFileSync(OUT, lines.join('\n') + '\n');
});
