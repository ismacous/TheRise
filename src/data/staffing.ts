import type { BuildingCategory, BuildingDef, BuildingId } from './buildings';
import { GOODS, type GoodId } from './goods';

/**
 * Qui travaille où, quand le joueur ne dit rien.
 *
 * L'affectation est automatique par défaut : les adultes libres vont aux
 * bâtiments qui ont des postes vides, par ordre de priorité. Le joueur garde
 * la main de deux façons, depuis la fiche du bâtiment :
 *
 * - une **priorité** (haute, normale, basse, aucune) ; « aucune » veut dire
 *   que l'automate n'y envoie personne ;
 * - une **affectation à la main**, épinglée : l'automate ne la défait jamais.
 *
 * Quand les bras manquent, un poste de priorité plus haute prend un ouvrier
 * non épinglé à un bâtiment de priorité plus basse. La nourriture passe
 * d'abord : c'est ce qui manquait au joueur qui ne savait pas qu'il fallait
 * affecter, et dont le village mourait de faim au quatrième jour.
 */

export type WorkPriority = 'high' | 'normal' | 'low' | 'none';

export const PRIORITY_ORDER: WorkPriority[] = ['high', 'normal', 'low', 'none'];

/** Plus grand = servi d'abord. `none` ne reçoit jamais personne. */
export const PRIORITY_RANK: Record<WorkPriority, number> = {
  high: 3,
  normal: 2,
  low: 1,
  none: 0,
};

export const PRIORITY_LABEL: Record<WorkPriority, string> = {
  high: 'Haute',
  normal: 'Normale',
  low: 'Basse',
  none: 'Aucune',
};

/** Priorité par défaut d'une catégorie de bâtiment. */
const CATEGORY_PRIORITY: Partial<Record<BuildingCategory, WorkPriority>> = {
  // Les dépôts et l'hôtel de ville emploient des porteurs, qui bâtissent et
  // transportent aussi : ils cèdent leurs gens à la production.
  civic: 'low',
  storage: 'low',
};

/** Tout ce qui récolte ou fabrique de quoi manger passe en premier. */
export const FOOD_PRIORITY: WorkPriority = 'high';

/** Exceptions explicites, bâtiment par bâtiment. */
const BUILDING_PRIORITY: Partial<Record<BuildingId, WorkPriority>> = {};

function feeds(goods: Partial<Record<GoodId, number>> | undefined): boolean {
  if (!goods) return false;
  for (const g of Object.keys(goods)) if (GOODS[g as GoodId].nutrition > 0) return true;
  return false;
}

/** La priorité qu'a un bâtiment tant que le joueur n'y a pas touché. */
export function defaultPriority(def: BuildingDef): WorkPriority {
  const explicit = BUILDING_PRIORITY[def.id];
  if (explicit) return explicit;
  if (feeds(def.gather?.outputs)) return FOOD_PRIORITY;
  if (def.recipe && feeds(def.recipe.outputs)) return FOOD_PRIORITY;
  if (def.recipes?.some((r) => feeds(r.outputs))) return FOOD_PRIORITY;
  // Champs et pâturages nourrissent même quand leur produit doit encore
  // passer au moulin ou à la boucherie.
  if (def.category === 'farming') return FOOD_PRIORITY;
  return CATEGORY_PRIORITY[def.category] ?? 'normal';
}

export const STAFFING = {
  /** Secondes entre deux passes de l'automate. */
  interval: 3,
  /**
   * Une fois un chantier terminé, l'automate passe dans ce délai plutôt
   * qu'à la prochaine échéance : un bâtiment neuf ne reste pas vide.
   */
  afterCompletion: 0.3,
  /**
   * Adultes laissés libres pour bâtir et transporter : le plus grand des deux.
   * Les postes de priorité haute (la nourriture) peuvent puiser dedans.
   */
  reserveMin: 2,
  reserveShare: 0.15,
  /** Ouvriers déplacés d'un bâtiment à un autre par passe, au plus. */
  maxMovesPerPass: 4,
};
