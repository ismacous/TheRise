import { clamp } from '../core/util';
import { BUILDINGS } from '../data/buildings';
import { GOODS, type GoodId } from '../data/goods';
import { RELIEF } from '../data/relief';
import { SEASONS, type Building, type WeatherKind } from './types';
import { ADULT_AGE, NUTRITION_PER_DAY, createVillager, OLD_AGE } from './villagers';
import type { World } from './world';

// ── Weather ────────────────────────────────────────────────────────────────

/**
 * Each season has its own sky. Spring is showery, summer is long and dry,
 * autumn turns grey, winter brings snow. The player should be able to tell the
 * season from the weather alone.
 */
const SEASON_WEATHER: Record<string, Array<[WeatherKind, number]>> = {
  spring: [
    ['clear', 0.56],
    ['rain', 0.28],
    ['fog', 0.11],
    ['storm', 0.05],
  ],
  summer: [
    ['clear', 0.84],
    ['rain', 0.09],
    ['storm', 0.05],
    ['fog', 0.02],
  ],
  autumn: [
    ['clear', 0.46],
    ['rain', 0.31],
    ['fog', 0.16],
    ['storm', 0.07],
  ],
  winter: [
    ['clear', 0.52],
    ['snow', 0.33],
    ['fog', 0.11],
    ['storm', 0.04],
  ],
};

export function updateWeather(world: World, dt: number): void {
  world.weatherTimer -= dt;
  if (world.weatherTimer <= 0) {
    const table = SEASON_WEATHER[world.time.season];
    const roll = world.rng.next();
    let acc = 0;
    let picked: WeatherKind = 'clear';
    for (const [kind, p] of table) {
      acc += p;
      if (roll <= acc) {
        picked = kind;
        break;
      }
    }
    if (picked !== world.weather) {
      world.weather = picked;
      if (picked === 'rain') {
        world.notify('La pluie tombe : récoltes accélérées, moral en baisse', 'rain', 'neutral');
      } else if (picked === 'storm') {
        world.notify('Orage sur la vallée : tout le monde ralentit', 'storm', 'bad');
      } else if (picked === 'snow') {
        world.notify('La neige recouvre les toits', 'snow', 'neutral');
      }
    }
    // Weather holds for a good while: a sky that flips every minute reads as
    // noise rather than as a season.
    world.weatherTimer = world.rng.range(170, 420);
  }
  const wet = world.weather === 'rain' ? 1 : world.weather === 'storm' ? 0.85 : world.weather === 'snow' ? 0.4 : 0;
  world.wetness += (wet - world.wetness) * Math.min(1, dt * 0.35);
}

// ── Fires ──────────────────────────────────────────────────────────────────

export function updateFires(world: World, dt: number): void {
  // Ignition.
  const dryness = world.weather === 'rain' || world.weather === 'storm' ? 0.15 : world.weather === 'snow' ? 0.5 : 1;
  const summer = world.time.season === 'summer' ? 1.6 : 1;
  for (const b of world.buildingList) {
    if (b.state !== 'active') continue;
    const def = BUILDINGS[b.def];
    if (def.fireRisk <= 0) continue;
    const protection = world.fireProtectionAt(b.cx, b.cy);
    const p =
      0.0000034 *
      dt *
      def.fireRisk *
      dryness *
      summer *
      world.modifiers.fireRisk *
      (1 / (1 + protection * 1.4));
    if (world.rng.next() < p) igniteBuilding(world, b);
  }

  // Burning. Villagers douse fires during their own update, which runs before
  // this pass, so the extinction test needs an epsilon: comparing against zero
  // exactly left buildings smouldering forever at the growth rate added below.
  const OUT = 0.05;
  for (const b of world.buildingList) {
    if (b.state !== 'burning') continue;
    const protection = world.fireProtectionAt(b.cx, b.cy);
    const spreadRate = 0.019 * (world.weather === 'rain' ? 0.45 : 1) * (1 / (1 + protection * 0.5));

    if (b.fire <= OUT) {
      b.state = 'active';
      b.fire = 0;
      world.notify(`Incendie maîtrisé : ${BUILDINGS[b.def].name}`, 'water', 'good', b.cx, b.cy);
      continue;
    }
    b.fire = clamp(b.fire + spreadRate * dt, 0, 1);

    // Only a well-established blaze throws sparks at its neighbours.
    if (b.fire > 0.35 && world.rng.chance(dt * 0.04 * b.fire)) {
      for (const other of world.buildingList) {
        if (other === b || other.state !== 'active') continue;
        const d2 = (other.cx - b.cx) ** 2 + (other.cy - b.cy) ** 2;
        if (d2 < 30 && BUILDINGS[other.def].fireRisk > 0 && world.rng.chance(0.3)) {
          igniteBuilding(world, other);
          break;
        }
      }
    }

    if (b.fire >= 1) {
      world.notify(`${BUILDINGS[b.def].name} détruit par les flammes`, 'fire', 'bad', b.cx, b.cy);
      world.removeBuilding(b.id, false);
    }
  }

  dispatchFirefighters(world);
}

export function igniteBuilding(world: World, b: Building): void {
  if (b.state !== 'active') return;
  b.state = 'burning';
  b.fire = 0.12;
  world.notify(`Au feu ! ${BUILDINGS[b.def].name} brûle`, 'fire', 'bad', b.cx, b.cy);
  world.pushEvent({
    kind: 'fire',
    title: 'Incendie',
    body: `${BUILDINGS[b.def].name} a pris feu. Envoyez du monde, ou construisez des puits.`,
    duration: 90,
    severity: 1,
    targets: [b.id],
    icon: 'fire',
    tone: 'bad',
  });
}

function dispatchFirefighters(world: World): void {
  const burning = world.buildingList.filter((b) => b.state === 'burning');
  if (burning.length === 0) return;
  for (const b of burning) {
    let assigned = 0;
    for (const v of world.villagers) {
      if (v.task.kind === 'douse' && v.task.targetId === b.id) assigned++;
    }
    // A bigger blaze pulls in more hands.
    const want = b.fire > 0.5 ? 7 : 5;
    if (assigned >= want) continue;
    // Wardens first, then anyone close enough to matter.
    const candidates = world.villagers
      .filter((v) => v.profession !== 'child' && v.task.kind !== 'douse')
      .map((v) => ({
        v,
        d: (v.x - b.cx) ** 2 + (v.y - b.cy) ** 2 - (v.profession === 'firewarden' ? 6000 : 0),
      }))
      .filter((c) => c.d < 1600)
      .sort((a, z) => a.d - z.d);
    for (const c of candidates.slice(0, want - assigned)) {
      c.v.task = { kind: 'douse', targetId: b.id, phase: 0 };
      c.v.path = null;
    }
  }
}

// ── Random village events ──────────────────────────────────────────────────

export function updateVillageEvents(world: World, dt: number): void {
  for (let i = world.activeEvents.length - 1; i >= 0; i--) {
    const e = world.activeEvents[i];
    e.remaining -= dt;
    if (e.remaining <= 0) {
      world.activeEvents.splice(i, 1);
      world.emitter.emit('eventEnded', e);
    }
  }

  updateReliefConvoy(world, dt);

  world.eventCooldown -= dt;
  if (world.eventCooldown > 0) return;
  // A village down to a handful of people only gets the events that help it
  // back on its feet. It used to get none at all, so a village that emptied
  // never saw the wandering family that could have restarted it.
  if (world.stats.population < RELIEF.populationFloor) {
    world.eventCooldown = world.rng.range(120, 240);
    if (world.rng.next() < 0.65) startWanderingFamily(world, true);
    else startMerchantVisit(world);
    return;
  }
  world.eventCooldown = world.rng.range(420, 900);

  // Nothing bad happens to a village that is still finding its feet. A fever
  // in the first ten minutes lands on ten people with no herbalist, no study
  // and nothing to spare, and there is no decision in it — only a villager
  // in bed while the player is still working out where the sawmill goes.
  const settled = world.time.day >= SAFE_DAYS && world.stats.population >= SAFE_POPULATION;

  // Disease scales with the village. Twenty people living on top of each
  // other is not an epidemic risk; four hundred is.
  const diseaseChance = settled
    ? clamp(0.04 + world.stats.population / 2600, 0.04, 0.16)
    : 0;

  const roll = world.rng.next();
  if (roll < diseaseChance) startDisease(world);
  else if (roll < 0.3) startBlessing(world);
  else if (roll < 0.58) startBumperCrop(world);
  else if (roll < 0.74) startWanderingFamily(world);
  else if (roll < 0.88) startMerchantVisit(world);
  else if (settled) startHarshSeason(world);
  else startBumperCrop(world);
}

/** A village is past its founding after this many days… */
const SAFE_DAYS = 4;
/** …and this many people. Both, not either. */
const SAFE_POPULATION = 14;

function startDisease(world: World): void {
  const healers = world.buildingList.filter((b) => b.def === 'healer_hut' && b.state === 'active').length;
  const severity = clamp(0.6 * world.modifiers.diseaseResist * (1 - healers * 0.25), 0.12, 1);
  const count = Math.max(1, Math.round(world.stats.population * 0.08 * severity));
  const shuffled = world.rng.shuffle([...world.villagers]);
  for (const v of shuffled.slice(0, count)) v.sick = 1;
  world.pushEvent({
    kind: 'disease',
    title: 'Fièvre au village',
    body: `${count} villageois sont alités. Une herboriste réduirait la durée et la gravité.`,
    duration: 180,
    severity,
    targets: [],
    icon: 'illness',
    tone: 'bad',
  });
}

function startBlessing(world: World): void {
  world.weather = 'rain';
  world.weatherTimer = 150;
  world.pushEvent({
    kind: 'rain_blessing',
    title: 'Pluies bienfaisantes',
    body: "Les champs et les forêts poussent bien plus vite, mais l'humeur est morose.",
    duration: 150,
    severity: 1,
    targets: [],
    icon: 'rain',
    tone: 'neutral',
  });
}

export function startBumperCrop(world: World): void {
  // Fields only — a henhouse has no harvest — and none at all is no event:
  // it used to be announced to villages that had never sown a seed.
  const fields = world.buildingList.filter(
    (b) => b.state === 'active' && BUILDINGS[b.def].category === 'farming' && !BUILDINGS[b.def].livestock,
  );
  if (fields.length === 0) return;
  for (const f of fields) f.work += BUILDINGS[f.def].recipe?.work ?? 0;
  world.pushEvent({
    kind: 'bumper_crop',
    title: 'Récolte exceptionnelle',
    body: 'Les champs donnent une moisson entière en prime.',
    duration: 30,
    severity: 1,
    targets: fields.map((f) => f.id),
    icon: 'wheat',
    tone: 'good',
  });
}

export function startWanderingFamily(world: World, desperate = false): void {
  const free = world.stats.housingCapacity - world.stats.population;
  if (free < 3 && !desperate) return;
  const hall = world.buildingList.find((b) => b.def === 'town_hall');
  const ex = hall ? hall.cx : world.startX;
  const ey = hall ? hall.cy : world.startY;
  const adults = 2;
  const kids = world.rng.int(1, 3);
  // Ages in game days: adulthood at ADULT_AGE, old age at OLD_AGE. The
  // family used to arrive aged 22 to 38 — most of them already old — with
  // "children" who were mostly adults.
  for (let i = 0; i < adults; i++) {
    const age = world.rng.range(ADULT_AGE + 4, OLD_AGE - 8);
    createVillager(world, ex + world.rng.range(-2, 2), ey + world.rng.range(-2, 2), age, i === 0);
  }
  for (let i = 0; i < kids; i++) {
    const age = world.rng.range(0.5, ADULT_AGE - 0.5);
    createVillager(world, ex + world.rng.range(-2, 2), ey + world.rng.range(-2, 2), age);
  }
  world.pushEvent({
    kind: 'wandering_family',
    title: 'Une famille sur les routes',
    body: `${adults} adultes et ${kids} enfants demandent asile. Ils rejoignent le village.`,
    duration: 25,
    severity: 1,
    targets: [],
    icon: 'family',
    tone: 'good',
  });
}

function startMerchantVisit(world: World): void {
  const bonus = Math.round(20 + world.stats.population * 1.4);
  world.earn(bonus, 'gift');
  world.pushEvent({
    kind: 'merchant_visit',
    title: 'Colporteur de passage',
    body: `Un marchand ambulant a fait halte au village et laissé ${bonus} pièces.`,
    duration: 25,
    severity: 1,
    targets: [],
    icon: 'merchant',
    tone: 'good',
  });
}

function startHarshSeason(world: World): void {
  const idx = SEASONS.indexOf(world.time.season);
  const isCold = idx === 3;
  world.pushEvent({
    kind: 'harsh_winter',
    title: isCold ? 'Hiver rigoureux' : 'Saison difficile',
    body: 'Les réserves fondent plus vite que prévu. Surveillez la nourriture.',
    duration: 240,
    severity: 1.35,
    targets: [],
    icon: 'snow',
    tone: 'bad',
  });
}

/**
 * The abbey's convoy: when the larder is all but empty, food arrives — at
 * most once every couple of days. A famine is a management problem, not a
 * defeat (DESIGN §1); this gives the player the days they need to put
 * gatherers back to work, whatever the size of the village.
 */
function updateReliefConvoy(world: World, dt: number): void {
  if (world.reliefCooldown > 0) {
    world.reliefCooldown -= dt;
    return;
  }
  if (world.stats.foodDays >= RELIEF.convoyFoodDays) return;
  world.reliefCooldown = RELIEF.convoyCooldown;
  const mouths = Math.min(world.stats.population, RELIEF.convoyMaxMouths);
  const nutrition = Math.max(RELIEF.convoyMinFood, mouths * NUTRITION_PER_DAY * RELIEF.convoyDays);
  const hall = world.buildingList.find((b) => b.def === 'town_hall');
  const ex = hall ? hall.cx : world.startX;
  const ey = hall ? hall.cy : world.startY;
  const brought: string[] = [];
  for (const [good, share] of Object.entries(RELIEF.convoyGoods)) {
    const g = good as GoodId;
    const amount = Math.round((nutrition * (share as number)) / GOODS[g].nutrition);
    if (amount <= 0) continue;
    const leftover = world.addToStock(g, amount, ex, ey);
    if (amount - leftover > 0) brought.push(`${Math.round(amount - leftover)} ${GOODS[g].name.toLowerCase()}`);
  }
  world.refreshStockCache();
  world.pushEvent({
    kind: 'relief_convoy',
    title: "Un convoi de l'abbaye",
    body: `Les moines ont eu vent de la disette : ${brought.join(', ') || 'des vivres'}. Remettez cueilleurs et chasseurs au travail.`,
    duration: 40,
    severity: 1,
    targets: [],
    icon: 'harvest',
    tone: 'good',
  });
}

/** Multiplier applied to food consumption by active events. */
export function eventFoodMultiplier(world: World): number {
  let m = 1;
  for (const e of world.activeEvents) {
    if (e.kind === 'harsh_winter') m *= e.severity;
  }
  return m;
}
