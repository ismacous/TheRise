import { BUILDINGS, type BuildingId } from '../data/buildings';
import type { GoodId } from '../data/goods';
import { rankProgress } from './economy';
import type { World } from './world';

export interface Objective {
  id: string;
  title: string;
  hint: string;
  icon: string;
  reward: { gold: number };
  /** Current progress as [done, target]; used for the bar. */
  progress: (w: World) => [number, number];
}

const countBuildings = (w: World, def: BuildingId, states = ['active']): number =>
  w.buildingList.filter((b) => b.def === def && states.includes(b.state)).length;

const anyOf = (w: World, defs: BuildingId[]): number =>
  defs.reduce((n, d) => n + countBuildings(w, d), 0);

const stock = (w: World, good: GoodId): number => w.stockOf(good);

/** Shelters standing at the founding (see `createNewGame`). */
const FOUNDING_SHELTERS = 3;

const countHousing = (w: World): number =>
  w.buildingList.filter((b) => b.state === 'active' && BUILDINGS[b.def].housing).length;

const obj = (
  id: string,
  icon: string,
  title: string,
  hint: string,
  reward: Objective['reward'],
  progress: Objective['progress'],
): Objective => ({ id, icon, title, hint, reward, progress });

/**
 * The guided path through the first hours. Objectives are checked in order and
 * three are shown at a time, so the player always has something to aim at
 * without being handed a checklist the length of an arm.
 */
export const OBJECTIVES: Objective[] = [
  obj(
    'wood',
    'tree',
    'Ouvrir un camp de bûcherons',
    "Placez-le au milieu des arbres : le rayon de coupe compte plus que la distance au village. Les villageois libres y prennent les postes d'eux-mêmes ; sa fiche règle la priorité.",
    { gold: 50 },
    (w) => [anyOf(w, ['woodcutter_camp', 'lumber_camp']), 1],
  ),
  obj(
    'ruins',
    'home',
    'Relevez deux cabanes',
    'Dix colons pour neuf lits. Les ruines autour de l’hôtel de ville se relèvent pour quelques rondins : touchez-en une.',
    { gold: 40 },
    (w) => [Math.min(2, Math.max(0, countHousing(w) - FOUNDING_SHELTERS)), 2],
  ),
  obj(
    'sawmill',
    'tool',
    'Construire une scierie',
    'Les rondins ne servent à rien tels quels. Les planches, si.',
    { gold: 80 },
    (w) => [anyOf(w, ['sawmill', 'water_sawmill']), 1],
  ),
  obj(
    'food',
    'harvest',
    'Nourrir le village',
    'Une hutte de cueilleur près des buissons à baies suffit pour commencer. Elle passe en priorité haute : ses postes sont servis avant les autres.',
    { gold: 60 },
    (w) =>
      [
        w.buildingList.some(
          (b) =>
            ['gatherer_hut', 'fisher_hut', 'hunter_camp', 'wheat_field'].includes(b.def) &&
            b.state === 'active' &&
            b.workers.length > 0,
        )
          ? 1
          : 0,
        1,
      ],
  ),
  obj(
    'houses',
    'home',
    'Loger tout le monde',
    'Un villageois sans lit est un villageois malheureux — et qui ne fondera pas de famille.',
    { gold: 110 },
    (w) => [Math.min(w.stats.housingCapacity, w.stats.population + 4), w.stats.population + 4],
  ),
  obj(
    'university',
    'research',
    'Fonder une université',
    "Aucune étude n'est possible sans elle. Des érudits s'y installent d'eux-mêmes : chacun accélère la recherche.",
    { gold: 60 },
    (w) => [countBuildings(w, 'university'), 1],
  ),
  obj(
    'research',
    'scroll',
    'Financer votre première étude',
    "Ouvrez « Savoir » : chaque étude coûte des pièces et s'achève au bout d'un moment. Rien ne se débloque sans ça.",
    { gold: 40 },
    (w) => [w.research.completed.size, 1],
  ),
  obj(
    'forester',
    'tree',
    'Planter une hutte de forestier',
    'Sans replantation, vos bûcherons finiront par annoncer « aucune ressource à portée ».',
    { gold: 120 },
    (w) => [countBuildings(w, 'forester_hut'), 1],
  ),
  obj(
    'market',
    'trade',
    'Ouvrir un marché',
    'Les foyers viennent y chercher vivres et confort. Sans marché, le bonheur plafonne.',
    { gold: 200 },
    (w) => [anyOf(w, ['market', 'grand_market']), 1],
  ),
  obj(
    'pop20',
    'people',
    'Atteindre 20 habitants',
    'Plus de bras, plus de métiers possibles.',
    { gold: 260 },
    (w) => [w.stats.population, 20],
  ),
  obj(
    'stone',
    'stone',
    'Exploiter la pierre',
    "Cherchez un affleurement rocheux : la carrière se bâtit directement dessus.",
    { gold: 180 },
    (w) => [anyOf(w, ['quarry', 'great_quarry']), 1],
  ),
  obj(
    'bread',
    'food',
    'Faire cuire du pain',
    'Champ → moulin → boulangerie. Trois bâtiments, et la famine appartient au passé.',
    { gold: 380 },
    (w) => [Math.min(stock(w, 'bread'), 20), 20],
  ),
  obj(
    'trade',
    'trade',
    'Ouvrir une route commerciale',
    'Le comptoir de commerce transforme vos surplus en or.',
    { gold: 310 },
    (w) => [countBuildings(w, 'trade_post'), 1],
  ),
  obj(
    'clothes',
    'box',
    'Habiller vos villageois',
    'Élevage → laine → tissu → vêtements. La première vraie chaîne de confort.',
    { gold: 450 },
    (w) => [Math.min(stock(w, 'clothes'), 10), 10],
  ),
  obj(
    'iron',
    'anvil',
    'Couler un lingot de fer',
    'Mine de fer, charbon et fonderie. Le fer ouvre les outils, la mer et les grands bâtiments.',
    { gold: 570 },
    (w) => [Math.min(stock(w, 'iron_ingot'), 10), 10],
  ),
  obj(
    'pop60',
    'home',
    'Devenir un gros bourg',
    '60 habitants, 50 % de bonheur et deux services.',
    { gold: 800 },
    // The rank, not the head count: the text has always promised the
    // happiness and the services too, and only the population was checked.
    (w) => (w.stats.tier >= 3 ? [3, 3] : rankProgress(w, 3)),
  ),
  obj(
    'tools',
    'build',
    'Forger des outils',
    "Lingot, planche et charbon à la forge. Les mines d'or et profondes en réclament, et les marchands les paient bien.",
    { gold: 650 },
    (w) => [Math.min(stock(w, 'tools'), 15), 15],
  ),
  obj(
    'jewel',
    'gem',
    "Façonner de l'orfèvrerie",
    "Or, fonderie, atelier d'orfèvre : trois pièces en réserve. L'objet le plus cher du jeu.",
    { gold: 1300 },
    (w) => [Math.min(stock(w, 'jewellery'), 3), 3],
  ),
  obj(
    'city',
    'village',
    'Fonder une cité',
    '220 habitants, 60 % de bonheur, cinq services. Le sommet de la vallée.',
    { gold: 2300 },
    (w) => [w.stats.tier, 5],
  ),
];

/** The next three unfinished objectives, in order. */
export function activeObjectives(w: World): Objective[] {
  return OBJECTIVES.filter((o) => !w.completedObjectives.has(o.id)).slice(0, 3);
}

export function updateObjectives(w: World): void {
  for (const o of activeObjectives(w)) {
    const [done, target] = o.progress(w);
    if (done < target) continue;
    w.completedObjectives.add(o.id);
    w.earn(o.reward.gold, 'gift');
    w.notify(
      `Objectif atteint : ${o.title} (+${o.reward.gold} pièces)`,
      'star',
      'good',
    );
  }
}
