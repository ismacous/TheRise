import type { BuildingId } from './buildings';
import type { GoodId } from './goods';

/**
 * Les filets de sécurité. DESIGN §1 promet « aucun échec définitif » : un
 * village mal géré doit maigrir, jamais mourir. Chaque chiffre ici sert à
 * tenir cette promesse, et un test vérifie qu'un village affamé se rétablit.
 */
export const RELIEF = {
  /**
   * Un villageois affamé qui ne trouve rien à manger reprend son travail
   * pendant ce délai (en secondes, tiré au hasard dans l'intervalle) avant de
   * chercher à nouveau. Sans lui, la faim préemptait tout le monde à chaque
   * tick, plus personne ne cueillait, et le village s'éteignait.
   */
  hungerRetry: [10, 20] as [number, number],

  /**
   * Sous ce nombre d'habitants : l'exode s'arrête, des nouveaux venus
   * arrivent sans condition de vivres ni de bonheur, et seuls les événements
   * qui aident peuvent se produire.
   */
  populationFloor: 6,
  /** Chance par seconde qu'un groupe arrive quand le village est sous le plancher. */
  floorArrivalPerSecond: 1 / 45,
  /** Ce que chaque nouveau venu apporte dans sa besace. */
  newcomerProvisions: { berries: 14 } as Partial<Record<GoodId, number>>,

  /**
   * Le convoi de l'abbaye : quand les réserves tombent sous ce seuil (en
   * jours de vivres), des vivres arrivent, au plus une fois par délai.
   */
  convoyFoodDays: 0.35,
  /** Secondes minimum entre deux convois (deux journées de jeu). */
  convoyCooldown: 1440,
  /** Jours de vivres apportés, pour au plus `convoyMaxMouths` bouches. */
  convoyDays: 1.5,
  convoyMaxMouths: 30,
  /** Plancher du convoi, même pour un village vide. */
  convoyMinFood: 40,
  /** Ce que le convoi apporte, en proportion. */
  convoyGoods: { berries: 0.6, bread: 0.4 } as Partial<Record<GoodId, number>>,

  /**
   * Un buisson de baies dépouillé ne meurt pas : il reste nu pendant ce
   * délai (secondes de croissance, ralenties en hiver) puis repousse.
   */
  berryRegrowDelay: 240,
};

/**
 * Ce qu'un atelier laisse au dépôt pour les chantiers : une scierie ne vient
 * plus chercher de rondins quand le village en a moins que ça. Sans réserve,
 * elle transformait le dernier rondin en planche et plus rien ne permettait
 * de poser un nouveau camp de bûcherons (8 rondins).
 */
export const INPUT_RESERVE: Partial<Record<BuildingId, Partial<Record<GoodId, number>>>> = {
  sawmill: { logs: 20 },
  water_sawmill: { logs: 20 },
  charcoal_burner: { logs: 20 },
};
