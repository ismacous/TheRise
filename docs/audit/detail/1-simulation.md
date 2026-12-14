# Audit du cœur de simulation — The Rise (`src/sim/`)

> **Note de reprise.** Rapport produit par un agent d'audit le 14/12/2026 sur le commit `4f97bbb`. Les scripts cités sont versionnés dans `docs/audit/repro/` et se lancent depuis la racine du dépôt avec `node docs/audit/repro/run.mjs <dossier>/<script>.ts` (TypeScript headless). Les captures et sorties JSON citées sous `audit-out/` ne sont pas versionnées : relancez le script correspondant pour les régénérer. Synthèse et plan de reprise : `docs/AUDIT.md`.

Périmètre : `world.ts`, `behaviour.ts`, `villagers.ts`, `economy.ts`, `supply.ts`,
`logistics.ts`, `population.ts`, `pathfinding.ts`, `paths.ts`, `simulation.ts`,
`events.ts`, `nature.ts`, `modifiers.ts`, `history.ts`, `tilemap.ts`, `types.ts`
(plus `levels.ts`, `build.ts`, `recipes.ts`, `research.ts`, `output.ts`, `save.ts` lus au passage).

Aucun fichier du dépôt n'a été modifié (`git status` vide). Les preuves sont des scripts
TypeScript autonomes, bundlés avec l'esbuild du dépôt et exécutés sous Node :

```
docs/audit/repro/sim/run.sh <probe.ts>
```

(`common.ts` contient `totalGood()` — somme d'un bien dans tous les inventaires, chantiers
et dos de villageois — et `findSpot()`.)

**Légende** : **PROUVÉ** = reproduit par un script (nom du script indiqué) ;
**PROUVÉ (lecture)** = certain à la lecture, vérifié par grep/calcul ; **SUSPECTÉ** = lecture
de code seulement, non reproduit.

Règle d'architecture n°1 : **respectée**. Aucun fichier de `src/sim/` n'importe `src/render/`,
`src/ui/` ni `three` (grep vide). Seul import dynamique : `@capacitor/preferences` dans `save.ts`.

---

## Synthèse

| # | Gravité | Constat | Statut |
|---|---|---|---|
| C1 | Critique | Famine irrécupérable : tout villageois sous 32 de satiété cesse de travailler, personne ne produit plus de nourriture, le village meurt jusqu'au dernier | PROUVÉ |
| M1 | Majeur | La production part au néant quand aucun dépôt n'a de place / ne l'accepte | PROUVÉ |
| M2 | Majeur | Démolir un entrepôt détruit tout son contenu (le remboursement retombe dans le dépôt démoli) | PROUVÉ |
| M3 | Majeur | Clés de dédoublonnage du tableau de transport jamais égales : tout le vivier court après la même charge | PROUVÉ |
| M4 | Majeur | Une tâche interrompue (faim, affectation, désaffectation, démolition, incendie) garde la charge sur le dos, puis l'écrase | PROUVÉ |
| M5 | Majeur | Tâche de tableau réclamée par un villageois réaffecté : réservation éternelle, marché privé d'une denrée pour toujours | PROUVÉ |
| M6 | Majeur | Après un incendie maîtrisé, le bâtiment perd tous ses ouvriers et ne les récupère jamais | PROUVÉ |
| M7 | Majeur | Amélioration par changement de définition : or prélevé deux fois ; échec silencieux qui perd or + matériaux + équipe | PROUVÉ |
| M8 | Majeur | La taverne n'est jamais approvisionnée en bière | PROUVÉ |
| M9 | Majeur | Coût d'un tick proportionnel à chantiers × villageois (`findSiteJob`/`countBuildersOn`) | PROUVÉ |
| M10 | Majeur | Collision d'identifiants de nœuds naturels après rechargement de partie | PROUVÉ |
| M11 | Majeur | Améliorer une demeure sur place rend ses habitants malheureux (surpeuplement calculé sur la capacité de base) | PROUVÉ |
| M12 | Majeur | Charbon de mine inutilisable par four, fonderie, four à briques, fumoir (contredit DESIGN §3) | PROUVÉ (lecture) |
| m1 | Mineur | Préférence pour le marché appliquée au seul axe Y (précédence d'opérateurs) | PROUVÉ |
| m2 | Mineur | Les chandelles ne brûlent jamais : une seule donne ×1,35 pour toujours | PROUVÉ |
| m3 | Mineur | Les animaux bougent mais restent indexés à leur case de naissance dans `nodeGrid` (piège CLAUDE.md) | PROUVÉ |
| m4 | Mineur | `assignWorker` choisit des villageois inaptes (âge ≥ 38) qui sont renvoyés 2 s plus tard ; le poste ne se remplit jamais | PROUVÉ |
| m5 | Mineur | Les villageois ne dorment que 5,6 s par nuit (énergie créditée deux fois, et l'énergie n'a aucun effet) | PROUVÉ |
| m6 | Mineur | Le bonheur des services dépend de l'endroit où l'on se tient, pas de celui où l'on habite | PROUVÉ |
| m7 | Mineur | Vente contre un cache de stock périmé : biens fantômes payés | PROUVÉ |
| m8 | Mineur | La fièvre peut tuer seule, et la mort est étiquetée « vieillesse » | PROUVÉ (lecture) |
| m9 | Mineur | Natalité non remise à l'échelle de la journée de 720 s ; fenêtre de fécondité chevauchant la vieillesse | PROUVÉ (calcul) |
| m10 | Mineur | Divers : `foodDays` ignore l'hiver, biens fractionnaires, ruines « chaumière » jamais posées, troupeau décoratif, etc. | mixte |
| m11 | Mineur | Écarts DESIGN.md ↔ code (durée du jour/saison, bourse 140 vs 150, quota de porteurs, chiffres du camp…) | PROUVÉ (lecture) |
| m12 | Mineur | Chiffres d'équilibrage en dur dans la logique (règle 2) | PROUVÉ (lecture) |
| m13 | Mineur | Tas binaire de l'A* : clé écrasée lors d'une ré-insertion | SUSPECTÉ |

---

## Critique

### C1 — Famine irrécupérable : plus personne ne travaille, le village s'éteint

- **Où** : `src/sim/behaviour.ts:54-58` (surcharge de survie) et `:680-690` (`doEat` sans source).

```ts
if (v.task.kind !== 'eat' && v.satiety < 32) {
  releaseNode(world, v); clearTask(v);
  v.task = { kind: 'eat', phase: 0 };
}
...
if (!source) {                     // doEat, phase 0
  v.task = { kind: 'wander' };     // au tick suivant, la surcharge remet 'eat'
```

- **Mécanisme** : sous 32 de satiété, la tâche est forcée à `eat` à chaque tick. Sans
  nourriture dans un dépôt ou un marché, `doEat` bascule en `wander`, et le tick suivant
  la surcharge remet `eat`. `pickTask` n'est jamais atteint : cueilleurs, chasseurs,
  pêcheurs, porteurs ne font plus rien. Les baies déjà cueillies restent dans les huttes
  (`findFoodSource` ne regarde que dépôts et marchés). L'exode s'arrête à 3 habitants
  (`population.ts:261`), qui meurent ensuite de faim.
- **Preuve** (`p14_famine.ts`) : deux huttes de cueilleurs avec 2 ouvriers chacune,
  dépôts vidés de nourriture, 10 baies dans une hutte.
  - satiété de départ 60 : 631 baies cueillies en 15 min, 10 habitants, 380 de nourriture en dépôt ;
  - satiété de départ 31 : **0 baie cueillie, population 0**, 10 départs ou morts (« départ », « faim »), les 10 baies toujours dans la hutte.
- **Contradiction** : DESIGN §1 dit « aucun échec définitif… un hiver mal préparé, et le
  village s'en remet ».
- **Correction possible** : ne pas préempter un travailleur de la chaîne alimentaire quand
  aucune nourriture n'est accessible. Par exemple, `doEat` sans source rend la main à
  `pickTask` avec un `taskCooldown`, au lieu de `wander`. Permettre aussi de manger dans
  l'inventaire de son propre atelier ou de la hutte la plus proche (baies, gibier
  exclu), ou faire porter en priorité vers les dépôts la nourriture des ateliers quand
  `foodDays` est proche de 0. Ajouter un test « dépôts vides et tout le monde affamé :
  la population survit ».

---

## Majeur

### M1 — La production disparaît quand aucun dépôt ne peut la recevoir

- **Où** : `behaviour.ts:573-582` (`doHaul`, aucun dépôt : `v.carrying = null`). La valeur de
  retour de `world.addToStock()` est ignorée aux lignes `behaviour.ts:400`, `:517` et
  `:596`, ainsi que dans `villagers.ts:399-410` (`dropCarried` jette le reste si l'atelier
  est plein).
- **Scénario** (`p7_void.ts`) : camp de bûcherons avec 2 ouvriers, et le joueur règle ses
  deux dépôts sur « nourriture seulement » (le même chemin de code sert quand tous les
  dépôts sont simplement pleins, situation courante en fin de partie). En 5 minutes, le
  camp produit 144 rondins et **150 rondins sont détruits**. Le stock total passe de 245
  à 239. Le camp n'affiche aucun blocage (`stall: null`).
- **Correction possible** : ne jamais vider le dos d'un porteur sans destination. Il
  faut garder la charge, la rendre à l'atelier source, ou poser `b.stall = 'Dépôts
  pleins'` et ne pas lancer la soupape tant que `findStoreForDeposit` renvoie `null`. Les
  appelants doivent traiter le reste renvoyé par `addToStock`.

### M2 — Démolir un entrepôt détruit son contenu

- **Où** : `world.ts:530-547` (`removeBuilding`). Le remboursement `addToStock(...)` est
  fait **avant** de retirer le bâtiment. Or `globalStores()` est mis en cache par
  `layoutVersion` et contient encore le dépôt démoli, qui a encore de la place puisque
  son inventaire n'est pas vidé. Les biens retombent donc dans le dépôt, qui est ensuite
  supprimé.
- **Preuve** (`p11_demolish.ts`) : l'entrepôt A contient 51 baies et 45 pains, et un
  second entrepôt B vide (300 places) est posé. Après `finishDemolish(A)` : baies 120 →
  69, pain 45 → 0, rondins −20 (le remboursement de 50 % est perdu aussi). B reste vide
  avec 300 places libres.
- **Impact** : déplacer un dépôt, ou le remplacer dans le cadre d'un « quartier », vide
  la réserve de nourriture, ce qui peut déclencher C1.
- **Correction possible** : retirer le bâtiment des listes (ou vider son `inv` et
  incrémenter `layoutVersion`) avant de rembourser, puis rembourser en passant `b.cx`
  et `b.cy` comme point de dépôt.

### M3 — Le tableau de transport re-publie sans fin la même charge (« logistique qui tourne en rond »)

- **Où** : `logistics.ts:51-53`, `:99-100`, `:133`, `:193`. Les tâches conservées ont des
  extrémités **résolues** (`push` remplace `-1` par l'id d'un dépôt, l. 29-40), mais les
  vérifications cherchent des clés contenant `-1` :

```ts
const claimedKey = new Set(kept.map((j) => `${j.fromId}:${j.toId}:${j.good}`)); // "12:2:logs"
...
const key = `${b.id}:-1:${g}`;                                                   // "12:-1:logs" -> jamais présent
if (claimedKey.has(key)) continue;
```

- **Preuve** (`p3_dupjobs.ts`) : un camp éloigné contient 20 rondins. Le tableau compte
  jusqu'à **9 tâches simultanées** pour ces mêmes 20 rondins, chacune de 20 unités et
  réclamée par un villageois différent (8 porteurs en route). En 2 minutes, **280
  allers-retours** sont abandonnés à l'arrivée faute de chargement (`take <= 0`).
- **Correction possible** : construire les clés de recherche après résolution, ou
  indexer les tâches réclamées par `fromId:good` (sortie) et `toId:good` (entrée). Le
  plus simple est de soustraire, pour chaque source, la quantité déjà réclamée,
  `countInFlight` côté source, avant de re-publier.

### M4 — Une tâche interrompue garde la charge sur le dos, puis l'écrase

- **Où** : la plupart des remises à zéro de tâche passent par `clearTask` ou
  `v.task = { kind: 'none' }`, qui n'appellent ni `dropCarried`, ni `releaseJob`, ni
  `releaseNode` :
  - surcharge de faim : `behaviour.ts:54-58` ;
  - `World.assignWorker` (`world.ts:760`), `unassignWorker` (`:775`), `removeBuilding` (`:523`), `startDemolish` (`:601`), `finishUpgrade` (`:722`) ;
  - `dispatchFirefighters` (`events.ts:171`).

  Les sites qui écrasent ensuite la charge sont `doHaul` (`behaviour.ts:564`) et
  `doHarvest` (`:377`). Seuls `abandonTask`, `updateEmployment` et `removeVillager`
  rendent la charge correctement.
- **Preuves** :
  - `p1_hunger_drop.ts` : des bâtisseurs portent des rondins vers deux chantiers, sans aucun producteur ni consommateur de rondins. Dans la partie témoin, le stock reste à 207 → 207. Si chaque porteur a faim en route : 207 → 183, soit **24 rondins perdus**, et 11 autres restent sur des dos après 3 minutes ;
  - `p2_assign.ts` : le joueur affecte à une hutte de cueilleur un villageois qui porte 5 rondins vers un chantier. La charge reste sur son dos (`task=none carrying=logs`), puis devient « 5 baies » à la première cueillette. Bilan : **5 rondins perdus**.
  - En partie ordinaire, la faim seule interrompt peu de livraisons (1 en 30 min dans
    `p21_normal.ts`). Le risque vient surtout des actions du joueur et des incendies.
- **Effets secondaires (SUSPECTÉ)** :
  - les arbres et animaux réclamés (`node.claimedBy`) restent réservés à un villageois qui ne viendra plus (`findHarvestNode` les ignore pour tous les autres) ;
  - un villageois qui garde une charge sans tâche marche à 0,82 de sa vitesse indéfiniment.
- **Correction possible** : une seule fonction `cancelTask(world, v)` qui enchaîne
  `dropCarried`, `releaseNode`, `releaseJob` et `clearTask`, appelée partout (y compris
  dans la surcharge de survie et dans `World.*Worker`). En garde-fou, `doHaul` et
  `doHarvest` appellent `dropCarried` avant d'affecter `v.carrying`.

### M5 — Réservation de tâche éternelle : un marché privé d'une denrée pour toujours

- **Où** : `logistics.ts:51` conserve toute tâche dont `claimedBy !== 0` sans vérifier que
  le villageois existe encore ou qu'il fait toujours cette tâche. `completeJob`
  (`behaviour.ts:609`) ne nettoie que si ce même villageois finit plus tard une livraison.
  Pour le marché, `countInFlight` (`logistics.ts:130`) compte la tâche orpheline comme en
  route.
- **Preuve** (`p10_stale.ts`) : v1 réserve « 9 pains vers le marché », a faim, puis le
  joueur l'affecte au marché (un vendeur ne transporte jamais rien). 5 minutes plus tard,
  la tâche est toujours réservée par v1, et le marché ne contient que des baies, **jamais
  de pain** : `have 0 + inFlight 9 >= perGood 9`.
- **Correction possible** : dans `rebuildHaulJobs`, ne garder une tâche réclamée que si
  `villagerById.get(claimedBy)?.task` est un `haul` sur ce même couple `fromId`/`toId`.
  Sinon, la remettre à `claimedBy = 0`. Cela corrige aussi les fuites vers `MAX_JOBS`
  (160).

### M6 — Un incendie maîtrisé licencie définitivement l'équipe

- **Où** : `population.ts:33-46` (`updateEmployment` retire tout ouvrier d'un bâtiment non
  `active`, donc aussi `burning`) et `events.ts:104-108` (le retour à `active` ne réaffecte
  personne). L'affectation est manuelle (DESIGN §4), donc rien ne réembauche.
- **Preuve** (`p4_fire.ts`) : une hutte avec 2 ouvriers prend feu, l'incendie est
  maîtrisé en **3 s**, et l'état final est `active`, avec 0 ouvrier et aucun blocage
  affiché (`stall: null`).
- **Contradiction** : DESIGN §1 dit « la partie tourne toute seule : on peut poser le
  téléphone et revenir ». Chaque incendie arrête silencieusement un atelier pour toujours.
- **Correction possible** : dans `updateEmployment`, considérer `burning` (et une
  amélioration en cours) comme valide, ou mémoriser l'équipe et la restaurer à
  l'extinction. À défaut, poser `stall = 'Sans personnel'`.

### M7 — Amélioration par changement de définition : double facturation, et échec silencieux

- **Où** : `world.ts:662-672` (`startUpgrade` prélève `target.goldCost`, c'est-à-dire le
  `goldCost` de la définition suivante) puis `world.ts:708-714` (`finishUpgrade` appelle
  `this.place(toDef, …, instant)`, qui **re-prélève** `def.goldCost`, l. 438-439). Si le
  trésor ne suffit plus à la fin, `place` renvoie `null` : l'ancien bâtiment est reposé,
  or et matériaux perdus, ouvriers renvoyés, aucune notification.
- **Preuve** (`p9_upgrade.ts`) :
  - cabane → chaumière avec un trésor de 100 : 80 après le lancement, **60** à la fin (20 prélevés deux fois) ;
  - entrepôt → grand entrepôt avec un trésor de 70 : 10 après le lancement, 60 d'or + 32 planches + 20 pierres pris ; à la fin, toujours un `storehouse`, **0 ouvrier**, trésor 10, aucun message. Le lancement prend lui-même l'or : il faut donc **deux fois** le prix pour que l'amélioration aboutisse.
- **Correction possible** : ajouter à `place` un paramètre `free`/`prepaid` (pas de
  contrôle ni de dépense d'or, pas de vérification `canPlace` déjà faite dans
  `canUpgrade`). En cas d'échec, rembourser et prévenir. `removeBuilding` émet aussi
  `buildingDestroyed` pendant une simple amélioration (SUSPECTÉ : effet côté rendu et UI
  à vérifier).

### M8 — La taverne ne reçoit jamais de bière

- **Où** : la taverne (`data/buildings.ts:1228`) n'a pas de recette, donc
  `currentInputs` est vide et ses ouvriers ne vont rien chercher
  (`supply.ts:174-175`). Le tableau ne livre que les marchés (règle 4) et les chandelles
  (règle 6, `logistics.ts:115-197`). Personne n'apporte de bière.
- **Preuve** (`p20_tavern.ts`) : taverne avec 2 ouvriers, 80 bières en dépôt. Après 10
  minutes : 0 bière dans la taverne, `stall = 'Plus de bière'`, **0 pièce de revenu**
  taverne. La chaîne « blé → brasserie → bière → taverne → bonheur » (DESIGN §3) est donc
  coupée à son dernier maillon. Comme la taverne est « à l'arrêt », ses ouvriers n'ont
  que +2 de bonheur au lieu de +7.
- **Correction possible** : ajouter dans `logistics.ts` une règle « services
  consommateurs » (taverne : `ale`, chapelle : `candles`) pilotée par `storage.accepts`,
  ou donner aux services un champ `consumes` en données, lu par `computeErrand`.

### M9 — Coût d'un tick proportionnel à chantiers × villageois

- **Où** : `behaviour.ts:219-261`. `findSiteJob` appelle `countBuildersOn` (boucle sur
  tous les villageois) pour **chaque** chantier, pour chaque villageois inoccupé qui
  cherche une tâche. `siteErrand` appelle à son tour `builderCarriersFor` (encore tous
  les villageois) par matériau (`supply.ts:223-229`). C'est le premier piège listé dans
  CLAUDE.md.
- **Preuve** (`p8_perf.ts`, 410 habitants, chantiers posés sans rondins disponibles,
  cas fréquent quand le joueur empile les plans) :

| Chantiers | ms par tick |
|---|---|
| 0 | 0,35 |
| 30 | 1,33 |
| 80 | **3,63** |

  Le profil CPU (`p8b.ts --cpu-prof`) attribue **62 %** du temps propre à `findSiteJob`.
  Référence CLAUDE.md : 1,1 ms pour 410 habitants.
- **Correction possible** : calculer une fois par reconstruction du tableau (toutes les
  1,1 s) un `Map<siteId, builders>` et un `Map<siteId:good, carriers>`, mis à jour à
  l'attribution, comme `supplyPlan`. Ne pas trier tous les chantiers : sélectionner
  seulement les 6 plus proches.

### M10 — Collision d'identifiants de nœuds naturels après rechargement

- **Où** : `nature.ts:6` déclare `let nextNaturalId = 1_000_000;`, un compteur de module
  jamais sauvegardé ni restauré (`save.ts` ne le touche pas). À la réouverture de l'app,
  les nouveaux jeunes arbres et animaux reprennent à 1 000 000 alors que la sauvegarde
  contient déjà ces identifiants. `world.addNode` écrase alors l'entrée de `nodes`, mais
  l'ancien objet reste dans `nodeGrid` et son `blocker`.
- **Preuve** (`p17a_save.ts` puis `p17b_load.ts`, dans deux processus distincts comme une
  réouverture d'app) : 47 nœuds naturels sauvegardés. Après 30 s de jeu, **25 ont été
  remplacés** par un nouveau nœud de même id, et **16 cases restent bloquées** par un id
  qui pointe désormais ailleurs (cases infranchissables, arbres fantômes que
  `findHarvestNode` trouve encore dans la grille). Ces cases ne se débloqueront jamais.
- **Même défaut, sans conséquence grave** : `nextContractId` (`economy.ts:13`).
- **Correction possible** : stocker le compteur dans `World` et le sauvegarder, ou le
  réinitialiser au chargement à `max(id) + 1`.

### M11 — Améliorer une demeure rend ses habitants malheureux

- **Où** : `villagers.ts:341-342` calcule le surpeuplement sur
  `def.housing.capacity` (capacité de base), alors que `updateHousing` remplit jusqu'à
  `housingCapacity(b)`, qui augmente avec le niveau (`levels.ts:245-249`).
- **Preuve** (`p18_manor.ts`) : demeure pleine au niveau I (12 habitants), bonheur
  cible **70,5**. Au niveau III (22 habitants), bonheur cible **49,7**, soit −21 points
  pour avoir payé une amélioration.
- **Correction possible** : utiliser `housingCapacity(home)` dans `happinessTarget`.

### M12 — Le charbon de mine ne sert pas au combustible (DESIGN §3)

- **Où** : `data/buildings.ts:850, 868-871, 944, 980`. Four à briques, fonderie, fumoir et
  boulangerie n'acceptent que `charcoal` en entrée. `coal` figure dans leur
  `storage.accepts`, mais jamais dans leurs recettes. À l'inverse, forge et orfèvre
  exigent `coal`.
- **Contradiction** : DESIGN §3 dit « Boulangerie, fonderie, four à briques et fumoir
  veulent du charbon. La charbonnière le fournit tôt, **la mine plus tard et en
  quantité** ». En l'état, la mine ne soulage jamais ce goulot : la boulangerie dépend
  à vie de la charbonnière.
- **Correction possible** : prévoir des recettes alternatives `coal` (champ `recipes`)
  ou un mécanisme de bien substituable. À trancher côté design.

---

## Mineur

### m1 — Préférence « marché » appliquée au seul axe Y

- **Où** : `behaviour.ts:737`.

```ts
const d = (b.cx - v.x) ** 2 + (b.cy - v.y) ** 2 * (isMarket ? 0.35 : 1.8);
```

  Le poids ne multiplie que `dy²`.
- **Preuve** (`p6_food.ts`) : dans un carré de 41×41 cases autour d'un marché, **43
  positions sur 351** choisissent un autre garde-manger que celui voulu par l'intention.
  Exemple : à marché + (−20, −14), le villageois va à l'hôtel de ville.
- **Correction** : `((dx)**2 + (dy)**2) * (isMarket ? 0.35 : 1.8)`.

### m2 — Les chandelles ne brûlent jamais

- **Où** : `research.ts:40` lit `inv.candles` sans jamais le décrémenter. Aucun code ne
  consomme les chandelles de l'université ou de la chapelle (grep), et la chapelle n'en
  tire aucun effet.
- **Preuve** (`p15_candles.ts`) : avec 1 chandelle, la vitesse passe de 1,2 à 1,62 et
  reste à 1,62 après 20 min, toujours avec 1 chandelle. DESIGN §2 présente les
  chandelles comme une consommation.
- **Correction** : consommer `dt * k` chandelles par érudit présent ; donner un effet à
  la chapelle ou ne plus l'approvisionner.

### m3 — Les animaux ne sont jamais ré-indexés dans `nodeGrid`

- **Où** : `nature.ts:73-96` déplace `a.x` et `a.y` sans mettre à jour la grille.
  `killNode` (`world.ts:790`) appelle `nodeGrid.remove(n)` avec la position *actuelle*,
  ce qui échoue si l'animal a changé de cellule.
- **Preuve** (`p5_animals.ts`) : après 10 min, 6 animaux sur 46 se sont éloignés de plus
  de 16 cases de leur naissance, et **aucun des 6** n'est trouvé par une requête de
  rayon 4 à sa vraie position. Un animal tué reste dans la grille à sa cellule de
  naissance. C'est exactement le piège décrit dans CLAUDE.md (« Retirer un nœud… »).
  Les chasseurs ne voient pas le gibier entré dans leur rayon, et la grille accumule
  des cadavres.
- **Correction** : `nodeGrid.remove` puis `insert` quand l'animal change de cellule.

### m4 — `assignWorker` choisit des inaptes

- **Où** : `world.ts:737-748` (`availableWorkers` ne filtre pas `canWork`) contre
  `population.ts:36`.
- **Preuve** (`p13_elder.ts`) : un villageois de 39 jours se tient près d'une hutte.
  Trois clics sur « affecter » l'affectent trois fois, et chaque fois le poste est vide
  2 s plus tard. Les familles errantes arrivent avec des adultes de 22 à 38 jours
  (`events.ts:281`), le cas n'est donc pas rare. Par ailleurs, `canWork` teste
  `v.sick < 2` alors que `sick` vaut au plus 1 : condition morte.
- **Correction** : filtrer `canWork(v)` dans `availableWorkers`.

### m5 — Nuits de 5,6 secondes

- **Où** : l'énergie est créditée deux fois, à `population.ts:124-125` et à
  `behaviour.ts:781` (soit 18/s). Le réveil se fait à 99. `energy` n'intervient nulle
  part ailleurs, ni dans `workRate`, ni dans `speedOf`, ni dans le bonheur.
- **Preuve** (`p12_sleep.ts`) : les adultes dorment **4,5 %** de la nuit, par tranches de
  5,6 s. Le commentaire « streets empty out at night » et DESIGN §4 (« dormir, la
  nuit ») ne sont pas tenus. De plus, `isNight` (0,9 → 0,2) ne coïncide pas avec
  `DAWN`/`DUSK` (0,15 / 0,85).
- **Correction** : un seul crédit, et un sommeil jusqu'à l'aube plutôt que jusqu'à
  99 d'énergie, ou donner un effet réel à l'énergie.

### m6 — Bonheur des services pris à la position courante

- **Où** : `villagers.ts:363`, `h += world.serviceBonusAt(v.x, v.y)`.
- **Preuve** (`p15_candles.ts`) : même villageois, même cabane à 6 cases du marché :
  bonheur cible **52,5** au marché, **45,8** à 60 cases. DESIGN §7 bis dit « plus on
  **habite** près, plus on est heureux ». Le bonheur fluctue avec les trajets, et un
  bûcheron logé contre la chapelle n'en profite jamais.
- **Correction** : échantillonner à `home.cx`/`home.cy` (ou à la position actuelle s'il
  n'a pas de foyer).

### m7 — Biens fantômes à la vente (cache de stock périmé)

- **Où** : `economy.ts:155-161`. `orderSell` calcule `qty` sur `stockOf` (cache
  rafraîchi toutes les 0,5 s, que `doEat` et `doHaul` ne mettent pas à jour) et ignore
  le retour de `takeFromStock`. Le même schéma existe dans `canUpgrade`/`startUpgrade`
  (`world.ts:649-670`), et dans `place` pour la route pavée, qui prend 1 pierre sans
  vérifier le stock (`world.ts:446`).
- **Preuve** (`p16_sell.ts`) : cache 45 pains, réel 15. La vente de 40 pains est
  acceptée et paie **464 pièces**, dont 25 pains qui n'existent pas. La fenêtre réelle
  est d'une demi-seconde : l'ampleur est faible en jeu, mais le défaut est systématique.
- **Correction** : `const taken = takeFromStock(...)` et un contrat de `taken` unités, ou
  `refreshStockCache()` avant toute transaction du joueur.

### m8 — La fièvre peut tuer seule, et la mort est mal étiquetée

- **Où** : `population.ts:188-190`. `if (v.sick > 0.7) dieChance += 0.00004 * dt * …`, et
  la cause vaut alors `'vieillesse'` (`health > 0`), donc aucune notification. DESIGN
  §7 dit que la fièvre « ne tue jamais à elle seule ». Le risque est faible, environ
  0,3 % par malade et par épisode, mais la mort est silencieuse et mal attribuée.

### m9 — Démographie non remise à l'échelle de la journée de 720 s

- **Où** : `population.ts:217-220`. `p = 0.0016 * dt * (h/100)` donne au mieux une
  conception toutes les ~625 s, soit 0,87 jour, plus 0,7 jour de grossesse : environ
  **1,6 jour par enfant**, et non « un enfant tous les huit jours » (commentaire et
  DESIGN §4). Le chiffre correspondait à la journée de 120 s, comme les seuils de vivres
  que DESIGN raconte avoir dû corriger.
- **Fenêtre de fécondité** : 18 à 42 jours (`:209-210`), alors que la vieillesse commence
  à 26 et que les fondateurs ont 6 à 16 jours. Aucune naissance n'est possible pendant
  la première heure, et plus de la moitié de la fenêtre tombe dans la vieillesse. La
  natalité réelle est en pratique bornée par les lits.

### m10 — Divers

- **`foodDays` ignore l'hiver (SUSPECTÉ)** : `simulation.ts:205` n'applique pas le ×1,25
  hivernal de `satietyDecayPerSecond` (`villagers.ts:499`). Les réserves paraissent
  25 % plus longues en hiver, et les seuils d'exode et d'immigration sont faussés.
- **Biens fractionnaires (observé)** : un buisson qui repousse a un `amount`
  fractionnaire, donc la cueillette prend des fractions (`behaviour.ts:373`).
  `addToStock` fait un `Math.floor` et perd la partie décimale ; l'UI peut afficher
  des décimales.
- **Ruines « chaumière » jamais posées (PROUVÉ, `p0_newgame.ts`)** : `scatterRuins` tire
  une chaumière dans 40 % des cas, mais `canPlace` exige `r_cottages`. Résultat : 7
  ruines de cabane, 0 ruine de chaumière.
- **Troupeau décoratif (lecture)** : `b.herd` n'influence jamais la production
  (`nature.ts:130-138` ; aucun autre usage que l'UI).
- **Bâtiments franchissables (lecture)** : `TileMap.walkable` ignore `occupancy` depuis le
  premier commit. Les villageois traversent les murs, et les commentaires et garde-fous
  « emmuré par ses voisins » (`world.ts:1028`, `villagers.ts:177`, `:415`) protègent
  contre un cas qui n'existe pas. La vérification « Aucun accès » ne concerne donc que
  l'eau et les arbres.
- **Soupape de récolte (lecture)** : `behaviour.ts:309` prend la capacité brute de la
  définition, alors que `buildingSpace` utilise la capacité au niveau courant. Au
  niveau III, la soupape se déclenche à 80 % au lieu de 60 % (DESIGN §4). Même écart
  dans `dropCarried` (`villagers.ts:403`).
- **Partie récolte (lecture)** : les biens qui débordent du camp sont téléportés dans le
  dépôt le plus proche (`behaviour.ts:400`, `:517`), sans porteur.
- **Forestier (lecture)** : rayon de plantation fixe de 15 cases autour de la hutte
  (`nature.ts:39`), et non le rayon du camp hôte (22 pour une exploitation, plus avec
  le niveau).

### m11 — Écarts DESIGN.md ↔ code (lecture)

- §6 : « un jour = 120 s, une saison = 6 jours, une année = 24 jours ». Le code a
  720 s, 3 jours et 12 jours (`clock.ts:12-13`). `history.ts:72` dit aussi « 48
  demi-journées = un an » alors que cela fait deux ans.
- §2 : « bourse de fondation (150) ». `createNewGame` la fixe à **140**
  (`simulation.ts:234`), qui écrase les 150 de `World`. 140 couvre encore université et
  registre (110).
- §10 : « Porteurs : 25 % des adultes au maximum ». C'est contredit par §4, qui dit que
  ce quota n'existe plus.
- §10 : « Camp de bûcherons : 7 rondins / ~15 unités ». Les données disent 12 / 26
  (même rendement, chiffres faux).
- §5 : « un marché stocke environ un jour de consommation par denrée ». Le code en
  stocke `0,9 × population` unités (`logistics.ts:122`), soit environ 0,3 jour en pain
  et 0,1 jour en baies.
- §3 (charbon) : voir M12. §7 (fièvre) : voir m8. §7 bis (bonheur de proximité) : voir m6.

### m12 — Chiffres d'équilibrage en dur dans la logique (règle 2 de CLAUDE.md, lecture)

DESIGN §10 tolère `src/sim/villagers.ts`, mais on trouve aussi des valeurs en dur dans :

- `economy.ts:264-272` : seuils de rang (25, 60, 120, 220, 380 habitants) et liste des services codée en dur ;
- `events.ts` : taux d'ignition, propagation, 5 à 7 pompiers, probabilités d'événements, `SAFE_DAYS`/`SAFE_POPULATION` ;
- `world.ts:1121-1150` : plafonds et facteurs du champ de bonheur par type de service ;
- `research.ts:37-40` : 0,6 par érudit, ×1,35 pour les chandelles ;
- `population.ts` : taux de natalité, mortalité, exode et immigration, `SICK_HEALTH_FLOOR` ;
- `logistics.ts` : seuils de stock des marchés et des chandelles, `MAX_JOBS` ;
- `nature.ts` : intervalle de plantation de 4 s, rayon de 15.

À regrouper dans `src/data/` (par exemple `data/balance.ts`).

### m13 — Tas binaire de l'A* (SUSPECTÉ)

`pathfinding.ts:20-21`. `push` écrit `keys[node] = key` : quand un nœud est ré-inséré
avec une meilleure clé, l'ancienne entrée encore dans le tas change de clé sans
« remonter ». L'invariant du tas est rompu, ce qui donne des chemins sous-optimaux
mais pas de boucle, puisque le plafond de 9 000 nœuds et le budget de 14 recherches
par tick sont bien présents. Correction : stocker la clé dans l'entrée (paires
`[node, key]`) plutôt que dans un tableau indexé par nœud.

---

## Ce qui a été vérifié et tient

- Les plafonds de pathfinding existent : `maxNodes = 9000`, budget de 14 recherches par
  tick, chemin partiel à défaut de chemin complet.
- `updateNature` parcourt tous les nœuds à chaque tick, mais pour 0,05 ms avec 6 700
  nœuds (`p19_nature.ts`) : négligeable.
- `planSupply` (une fois par seconde), le bonheur étalé sur 10 ticks et les champs de
  service recalculés une fois par seconde sont conformes aux recommandations de
  CLAUDE.md.
- Rendement fiscal (2,2 par adulte et par jour au taux neutre) et amplitude de ±13 :
  conformes à DESIGN §2.
- Seuils de vivres : ils sont uniquement dans `villagers.ts` et conformes au tableau
  DESIGN §4. La réserve de départ de 165 unités donne environ 3 jours pour 10 personnes.
- `removeVillager` libère correctement tâches, nœuds et charge.

## Scripts de preuve

Tous dans `docs/audit/repro/sim/` (lancer avec `./run.sh <fichier>`).

| Script | Constat |
|---|---|
| `p0_newgame.ts` | État initial (or 140, ruines) |
| `p1_hunger_drop.ts`, `p1b.ts` | M4 faim, avec partie témoin |
| `p2_assign.ts` | M4 affectation |
| `p3_dupjobs.ts` | M3 |
| `p4_fire.ts` | M6 |
| `p5_animals.ts` | m3 |
| `p6_food.ts` | m1 |
| `p7_void.ts` | M1 |
| `p8_perf.ts`, `p8b.ts` | M9 (avec profil CPU) |
| `p9_upgrade.ts` | M7 |
| `p10_stale.ts` | M5 |
| `p11_demolish.ts` | M2 |
| `p12_sleep.ts` | m5 |
| `p13_elder.ts` | m4 |
| `p14_famine.ts` | C1 |
| `p15_candles.ts` | m2 et m6 |
| `p16_sell.ts` | m7 |
| `p17a_save.ts` + `p17b_load.ts` | M10 |
| `p18_manor.ts` | M11 |
| `p19_nature.ts` | Coût d'`updateNature` |
| `p20_tavern.ts` | M8 |
| `p21_normal.ts` | Fréquence naturelle de M4 |
