import { PROFESSIONS } from '../data/professions';
import type { ResearchEffect } from '../data/research';

/**
 * The chip text under a study card for one of its effects.
 *
 * Exhaustive on purpose: three studies used to show an empty chip, because a
 * new kind of effect fell through to a `default` nobody saw.
 */
export function describeEffect(e: ResearchEffect): string {
  const pct = (m: number): string => `${m >= 1 ? '+' : ''}${Math.round((m - 1) * 100)} %`;
  const who = (p?: keyof typeof PROFESSIONS): string => (p ? ` (${PROFESSIONS[p].name})` : '');
  switch (e.kind) {
    case 'work_speed':
      return `Travail ${pct(e.mul)}${who(e.profession)}`;
    case 'gather_yield':
      return `Rendement ${pct(e.mul)}${who(e.profession)}`;
    case 'craft_yield':
      return `Production ${pct(e.mul)}`;
    case 'move_speed':
      return `Déplacement ${pct(e.mul)}`;
    case 'carry_capacity':
      return `Portage ${pct(e.mul)}`;
    case 'happiness':
      return `Bonheur +${e.add}`;
    case 'food_upkeep':
      return `Consommation ${pct(e.mul)}`;
    case 'trade_tier':
      return `Route de commerce ${e.value}`;
    case 'deposit_richness':
      return `Filons ${pct(e.mul)}`;
    case 'research_rate':
      return `Recherche ${pct(e.mul)}`;
    case 'fire_risk':
      return `Risque d'incendie ${pct(e.mul)}`;
    case 'disease_resist':
      return `Maladies ${pct(e.mul)}`;
    case 'build_speed':
      return `Chantiers ${pct(e.mul)}`;
    case 'storage':
      return `Stockage ${pct(e.mul)}`;
    case 'taxation':
      return "Ouvre l'impôt";
    case 'building_level':
      return `Bâtiments niveau ${'I'.repeat(e.value)}`;
  }
}
