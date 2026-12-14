# The Rise — audit « en jouant » (parties longues headless)

> **Note de reprise.** Rapport produit par un agent d'audit le 14/12/2026 sur le commit `4f97bbb`. Les scripts cités sont versionnés dans `docs/audit/repro/` et se lancent depuis la racine du dépôt avec `node docs/audit/repro/run.mjs <dossier>/<script>.ts` (TypeScript headless). Les captures et sorties JSON citées sous `audit-out/` ne sont pas versionnées : relancez le script correspondant pour les régénérer. Synthèse et plan de reprise : `docs/AUDIT.md`.

Date : 2026-12-14 · Dépôt : `la racine du dépôt` (commit 4f97bbb), **aucun fichier du dépôt n'a été modifié**.
Tout le matériel est dans `docs/audit/repro/play/`.

## 0. Méthode

- **Joueur automatique** `play/bot.ts` (importe `src/sim/*`, exécuté par `npx vite-node`). Toutes les 10 s de jeu il :
  recherche (impôt d'abord, puis l'ère courante, la moins chère d'abord), pose des bâtiments **non instantanés**
  (les bâtisseurs transportent vraiment les matériaux), affecte les ouvriers avec `world.assignWorker` (priorité à
  la nourriture, 25 % des adultes laissés libres pour bâtir et porter), répare les ruines, améliore (chaumières,
  camps…), commerce dès qu'un comptoir existe.
- Trois générations de bot, chacune corrigeant un comportement « bête » pour aller plus loin :
  - **v0 « tutoriel »** : suit l'ordre suggéré par les objectifs (camp, cueilleur, scierie, université…).
  - **v1** : + garde une réserve de rondins (met la scierie en pause sous 50 rondins), déplace les camps épuisés
    (pose le nouveau *avant* de démolir l'ancien), ne bâtit qu'aux endroits reliés à pied à l'hôtel de ville.
  - **v2** : + « nourriture d'abord » (pas de nouveaux logements si les vivres baissent ou < 3 jours), pêche en
    priorité, champs de blé limités à 2 tant que rien ne consomme le blé et mis en pause au-delà de 400 blé,
    poulaillers prioritaires.
  - Variante `NO_FORESTER=1` : le bot ne pose pas de forestier (voir C2 : sinon le tick devient inexploitable).
- `play/run.ts <graine> <jours> <sortie.json> [aller-retour-save-tous-les-N-jours]` enregistre toutes les ½ journées :
  population (adultes/enfants), non-affectés, lits, sans-abri, vivres (jours), bonheur, santé, or, rang, ère,
  études, dépôts utilisés/capacité, stocks, bâtiments par état, ateliers à l'arrêt **et la raison**, tâches des
  villageois, villageois bloqués (`stuckTimer`), villageois et bâtiments coupés de l'hôtel de ville (BFS),
  arbres plantés, morts par cause, naissances, événements, coût moyen du tick. Si un tick moyen dépasse 8 ms,
  le harnais instrumente `PathFinder.find` pendant 300 ticks et attribue le coût par tâche (`play/attrib.ts`).
- Graines : `the-rise`, `vallee-1`, `vallee-2`, `vallee-3`. Durée : jusqu'à 36 jours de jeu = **3 ans**
  (le code a `DAYS_PER_SEASON = 3`, donc une année = 12 jours = 2 h 24 de jeu réel ; un jour = 720 s).
- Reproductions ciblées : `repro.ts`, `repro2.ts`, `shoals.ts`, `famine.ts`, `saveA.ts`+`loadB.ts`, `fork.ts`,
  `pathdbg.ts`, `bigcity.ts`.

Légende : **PROUVÉ** = reproduit, avec graine et date de jeu ; **SUSPECTÉ** = mécanisme lu dans le code et/ou
signal mesuré mais non isolé.

---

## 1. Synthèse

Sur **7 parties longues** jouées par un bot raisonnable (3 en v1, 4 en v2), **5 se terminent par la mort
définitive du village** (population 0, plus jamais d'arrivant), les 2 autres deviennent injouables par le coût
du tick (25-42 ms/tick pour 140-200 habitants). Aucune n'atteint le rang 3. Les causes se combinent :

1. la nourriture des ères 1-2 ne passe pas à l'échelle (baies non renouvelables, chasse faible, pain
   inconstructible avant l'ère 3, pêcheurs qui tournent en rond sur des bancs inaccessibles) ;
2. aucun plancher : quand les vivres tombent sous 0,75 jour, l'exode puis la faim vident le village en ~1,5 jour
   et l'immigration ne reprend jamais (elle exige 2 jours de vivres) ;
3. deux comportements de villageois saturent le pathfinding (pêcheurs, forestiers) et multiplient le coût du tick
   par 50 à 100.

L'or, lui, ne dérive pas (min 11, max 1 534 sur toutes les parties) et la sauvegarde est fidèle dans un même
processus — mais pas après un redémarrage de l'application (M5).

---

## 2. Constats triés par gravité

### CRITIQUE

#### C1 — Les pêcheurs s'acharnent sur des bancs hors de portée : production ≈ 0 et tick × 100 — **PROUVÉ**

- **Reproduction**
  - `vallee-3`, bot v2, **j9,5 → j12 (hiver an 1)** : le tick passe de 0,2-0,3 ms à **20-30 ms** pour 137 habitants.
    Attribution automatique (`play/v3-vallee-3.log`) : `harvest/0/walking : 1 557 recherches A*, 8 995 nœuds en
    moyenne, 1 556 au plafond, 1 555 sans chemin` — exemple `v14 fisher (148,73)->(143,75) cible=fisher_hut
    terrain_cible=5 (eau)`. Les vivres tombent de 2,3 à 0,26 jour : famine.
  - `vallee-2`, bot v2, **j24,5 → j25 (printemps an 3)**, juste après l'amélioration des 6 cabanes en pontons
    (rayon 12 → 17) : 0,30 ms → **26-42 ms** (pire valeur 41 ms) pour 200 habitants. Même signature :
    `2 023 recherches, 2 011 au plafond`, `v48 fisher (88,114)->(83,109) cible=fishing_pier terrain_cible=5`.
  - Statique (`play/shoals.ts`) : **61/83 (the-rise), 65/88 (vallee-1), 68/79 (vallee-2), 108/137 (vallee-3)
    bancs** sont à plus de 3 cases de toute rive. Une cabane posée près d'un tel banc (vallee-3, (5,3)) pêche
    **9 poissons en 10 minutes** (≈ 90/jour/ouvrier attendus) et lance 783 A* explorant 2,5 M nœuds.
- **Cause**
  - `src/sim/villagers.ts:266-278` `harvestStandPoint` cherche une case praticable à ≤ 3 cases du banc, sinon
    renvoie **la position du banc lui-même (dans l'eau)**.
  - `src/sim/villagers.ts:233` `findHarvestNode` choisit le banc le plus proche sans vérifier qu'on peut
    l'atteindre, et les bancs (9 999 unités) ne sont jamais réservés.
  - `src/sim/behaviour.ts:48` / `:98` : au bout de 12 s, `abandonTask` lâche la tâche… et `pickTask` redonne
    immédiatement la même récolte vers le même banc. Boucle infinie, un A* plafonné (9 000 nœuds) toutes les
    ~0,6 s par pêcheur ; avec 14 recherches autorisées par tick (`pathfinding.ts:81`) le budget est mangé en
    entier : 14 × 9 000 = 126 000 nœuds par tick.
- **Piste** : précalculer pour chaque banc un « poste de pêche » (BFS depuis le banc jusqu'à 6-8 cases, première
  case praticable) et ignorer les bancs sans poste ; mémoriser par ouvrier le dernier nœud échoué (comme
  `doEat` le fait avec `fromId`) ; à défaut, faire pêcher « depuis la rive la plus proche » dans le rayon. Test :
  une cabane posée au bord d'un grand lac doit produire ≥ N poissons en 10 minutes.

#### C2 — Les forestiers emmurent le village : bâtiments et villageois coupés, tick × 30 à × 100 — **PROUVÉ**

- **Reproduction**
  - `the-rise`, bot v1 avec forestiers, **j3,6 (été an 1)** (`play/evidence-pathfinding-pockets.txt`) :
    **688 arbres plantés en 1,4 jour** par 3 huttes, dont 215 collés à un bâtiment ; **10 bâtiments sur 49
    n'ont plus aucune case praticable autour** ; **9 bâtiments dont 5 entrepôts sont coupés de l'hôtel de ville**,
    7 villageois sur 39 enfermés. Tick moyen **27,8 ms pour 39 habitants** (0,3 ms la veille) : sommeil (1 296 A*,
    8 453 nœuds en moyenne), flânerie (765 A*, tous au plafond), transports, repas.
  - Cité de 400 habitants avec 4 forestiers (`play/bigcity.ts the-rise forest`) : 1,15 ms → **20-29 ms de
    moyenne, pires ticks 55-84 ms** au bout de 6 minutes de jeu (≈ 300 arbres plantés). Sans forestier, la même
    cité reste à **0,9-1,6 ms**. Attribution : `wander 2 723 A*, 1 555 au plafond` ; `sleep 790 A*, 486 au
    plafond` — p.ex. `v280 sleep (80,142)->(81,144) d=2` : son logement est à 2 cases, mais muré.
- **Cause** : `src/sim/nature.ts:44-55` `plantSapling` plante dans un rayon de 15 autour de la hutte en
  n'excluant que l'eau, la roche, le sable, les cases occupées, les routes et les nœuds : **aucune distance aux
  bâtiments, aucune vérification de connexité, aucune densité maximale**, une pousse toutes les 4 s par forestier,
  sans fin. Comme la hutte doit être *dans* le cercle d'un camp et que le premier camp est près du village, le
  village est dans la zone de plantation. Les murs d'arbres sont des `blocker` ; `hasAccess`
  (`world.ts:1045`) n'est vérifié qu'à la pose et seulement localement.
- **Piste** : ne jamais planter à moins de 2 cases d'un bâtiment, d'une entrée ou d'une route ; plafonner la
  densité (p.ex. 40 % des cases du cercle) ; ne pas planter sur une case dont l'occupation couperait un passage
  (vérifier que les 4 voisins praticables restent reliés) ; planter de préférence là où le camp a coupé.
  Côté pathfinding, voir M8.

#### C3 — Un village peut mourir définitivement, contre l'intention « aucun échec définitif » — **PROUVÉ**

- **Reproduction** (bot raisonnable, sans intervention extérieure) :

  | Partie | Pic de pop. | Effondrement | Bilan |
  |---|---|---|---|
  | the-rise v1 | 96 (j9,5) | j10,5 → j12,5 (hiver → printemps an 2) | 56 départs, 40 morts de faim, **pop 0 de j12,5 à j36** |
  | vallee-1 v1 | 91 | → pop 0 à j11,5 (hiver an 1) | 53 départs, 38 morts de faim, pop 0 jusqu'à j36 |
  | vallee-2 v1 | 76 | → pop 0 à j14,5 (printemps an 2) | 39 départs, 36 morts de faim, pop 0 jusqu'à j36 |
  | the-rise v2 | 150 (j18) | j28 → j30 (été-automne an 3) | 73 vieillesse, 63 départs, 33 faim, **pop 0** |
  | vallee-1 v2 | 135 | j14,5 → j16 (printemps an 2) | 88 départs, 45 morts de faim en **1,5 jour**, pop 0 |
  | vallee-3 v2 | 138 | vivres 0,26 j à j12 (C1) | arrêté (tick 28 ms) |
  | vallee-2 v2 | 208 | — | arrêté à j26 (tick 41 ms, C1) |

- **Mécanique** : sous `FOOD_EXODUS_DAYS = 0,75`, `updateEmigration` fait partir un villageois affamé par tick
  (jusqu'à 10/s) ; l'exode s'arrête à 3 villageois (`population.ts:261`) mais **la faim continue et tue les
  derniers**. À population 0 : `updateImmigration` exige `foodDays ≥ 2` (jamais vrai : il n'y a plus personne pour
  produire) et `updateVillageEvents` ne tire plus rien sous 6 habitants (`events.ts:191`) — pas de « famille sur
  les routes ». Le village est mort pour toujours, entrepôts pleins de blé, de pierre ou de plumes.
  Bonus macabre : les incendies continuent dans le village vide, sans personne pour les éteindre
  (vallee-1 v2, j29,5 : 14 bâtiments en feu en même temps, 42 bâtiments perdus dont l'hôtel de ville).
- **Piste** : un plancher explicite (sous N habitants, pas de mort de faim mais un « secours » : une caravane de
  vivres de l'hôtel de ville, ou l'immigration autorisée même sans vivres avec un pécule de nourriture) ;
  ralentir l'exode (un départ toutes les X secondes, pas un par tick) ; un test « jouer 3 ans sans rien faire
  après l'ouverture » qui exige pop > 0.

### MAJEUR

#### M1 — Le moulin (ère 2) et le marché (ère 1) coûtent du tissu, introuvable avant l'ère 3 — **PROUVÉ** (statique + parties)

- `repro.ts [3]` : `windmill (ère 2) coûte cloth (dispo ère 3)`, `market (ère 1) coûte cloth (dispo ère 3)`,
  `lumber_camp (ère 2) coûte tools (dispo ère 4)`. `src/data/buildings.ts:955` (moulin), `:1160` (marché), `:386`
  (exploitation). Le tissu ne vient que du tisserand (ère 3) avec de la laine (bergerie ère 3, ou achat au
  comptoir — ère 3 aussi). Aucun stock de départ ni ruine n'en donne.
- **Conséquences mesurées** : l'ère 2 « Le pain quotidien » ne produit **pas de pain** ; les boulangeries
  restent `Manque Farine` toute la partie (bakery présente dans `never` de 5 parties sur 7) ; le blé s'empile
  sans débouché (the-rise v1 : **4 186 blé = 89 % des dépôts** à j11, juste avant la famine) ; le rang 3 exige
  deux services parmi marché/chapelle/taverne/université/grand marché, donc vallee-2 reste **rang 2 avec
  208 habitants**. Les objectifs « Construire un marché » et « 20 pains » sont inatteignables pendant 1-2 ans.
- **Cause du trou de test** : `tests/simulation.repro.ts` « never unlocks a building before the era that supplies
  its inputs » ne regarde que les **recettes**, pas les **coûts de construction**.
- **Piste** : remplacer `cloth` par planches/pierre dans le moulin et le marché (ou déplacer l'étude), `tools`
  dans l'exploitation forestière ; étendre le test aux `cost`.

#### M2 — Les buissons de baies meurent quand on les vide et ne repoussent jamais — **PROUVÉ**

- `repro2.ts [b]`, `the-rise`, une cabane de cueilleur à 2 ouvriers : buissons vivants dans le rayon
  9 → 7 → 6 → 5 → 4 → 3 en 36 minutes (un buisson perdu toutes les ~6 min). Dans les parties : 22 à 86
  déménagements de cueilleurs par partie, et 6 à 11 huttes `Aucune ressource à portée` à la fin.
- **Cause** : `src/sim/behaviour.ts:375` `if (consumedWhole || node.amount <= 0) world.killNode(...)` tue un
  buisson à 0 ; `nature.ts:13-18` ne fait repousser que les buissons encore vivants. Le commentaire de
  `nature.ts` dit pourtant « Everything that regrows on its own ».
- **Piste** : ne pas tuer les nœuds non abattables (`!g.fells`) à 0 — les laisser à 0 et repousser ; ou
  plafonner la cueillette à `amount - 1`.

#### M3 — Blocage du bois à l'ouverture (« soft-lock ») — **PROUVÉ**

- `the-rise`, joueur v0 (ordre du tutoriel) : le camp de bûcherons a vidé son rayon de 15 cases dès **j0,5** ;
  la scierie a transformé tous les rondins en planches (rondins 0, **planches 187** à j1) ; impossible de poser un
  nouveau camp (8 rondins) ni un entrepôt ; famine à j5 (8 morts de faim, 17 départs, `naive-the-rise.json`).
  `the-rise` v1 première version : camp épuisé en **18 h de jeu** malgré 55 arbres dans son rayon, rondins bloqués
  à 4 jusqu'à la mort du village.
- **Cause** : un camp abat 12 rondins par arbre et vide son cercle en moins d'un jour ; la scierie va chercher
  ses rondins directement au camp et au dépôt (`supply.ts` `findInputSource`) avant les chantiers, sans réserve ;
  la seule source de rondins coûte des rondins. Le forestier (qui coûte 10 rondins) est la seule parade, et il
  provoque C2.
- **Échappatoire non documentée (exploit, `repro.ts [4]`)** : poser un chantier sur des arbres rapporte 1 rondin
  par arbre (`world.ts` `place`, « salvage »), et l'annuler est gratuit : 30 poses/annulations → **+97 rondins**
  sans ouvrier, sans temps, sans or.
- **Piste** : réserve de rondins par défaut sur la scierie et la charbonnière (ne puisent pas sous X au
  dépôt) ; un camp de bûcherons gratuit en bois si le village n'en a plus ; ou récupérer le bois de récupération
  seulement à la *construction* effective.

#### M4 — Une amélioration par changement de bâtiment paie l'or deux fois, et peut détruire le bâtiment — **PROUVÉ**

- `repro.ts [1b]` : cabane → chaumière avec 100 or : 100 → 80 au lancement → **60 à la fin** (payé 40 pour un
  coût de 20). `[1c-ctrl]` carrière → grande carrière : 1 000 → 910 → **820**.
- `[1a]` : 25 or, la chaumière ne peut pas être « posée » à la fin des travaux → la cabane est reposée, les
  matériaux et les 20 or sont perdus, les habitants sont délogés.
- `[1c]` : carrière (gisement, 10 or) → grande carrière (90 or) avec 95 or : à la fin, ni grande carrière ni
  carrière : **le bâtiment disparaît**, son stock (40 pierres) et ses 24 planches + 6 outils aussi, les 3 ouvriers
  redeviennent journaliers.
- **Cause** : `src/sim/world.ts:709` et `:711` (`finishUpgrade`) appellent `this.place(...)`, qui revérifie et
  **débite** `def.goldCost` (`world.ts:438`) alors que `startUpgrade` a déjà payé `target.goldCost`.
- **Piste** : un `place(..., { free: true })` ou une fonction interne de remplacement qui ne touche pas au trésor
  et ne peut pas échouer pour une raison d'or ; restaurer `workers`/`residents` aussi dans la branche de repli.

#### M5 — Recharger une partie dans un nouveau processus corrompt les arbres plantés et le gibier — **PROUVÉ**

- `saveA.ts vallee-3 3.5` puis `loadB.ts` dans **un autre processus** (c'est ce qui arrive quand on relance
  l'appli) : 460 nœuds « naturels » sauvegardés ; après **1 jour** de jeu : **80 collisions d'identifiant**, 80
  entrées de grille orphelines, **24 cases bloquées par un arbre qui n'existe plus** (murs invisibles), 27
  bloqueurs pointant vers un nœud situé ailleurs.
- **Cause** : `src/sim/nature.ts:6` `let nextNaturalId = 1_000_000` est une variable de module, jamais
  sauvegardée ni recalée au chargement ; `addNode` / `nodes.set` écrasent un nœud existant de même id. Même
  défaut, sans gravité, pour `economy.ts:13` `nextContractId`.
- **Piste** : allouer ces ids depuis `World` et sauvegarder le compteur (ou le recaler sur `max(id)+1` dans
  `deserialize`). Test : sérialiser, remettre le module à zéro (`vi.resetModules`), recharger, jouer, vérifier
  qu'aucun `blocker` ne pointe dans le vide.

#### M6 — Dépôts saturés par des biens sans débouché ; la nourriture produite est détruite — **PROUVÉ** (saturation) / **SUSPECTÉ** (ampleur des pertes)

- the-rise v2 : dépôts **pleins à 100 % de j10 à j28** (pierre 2 735, plumes 1 055, baies, blé) ; vallee-2 v2 :
  pleins de j22 à j26 (poisson 2 738 + **baies 1 409 jamais mangées**) ; vallee-3 : pleins dès j4.
- **Mécanique** : quand un camp est plein, l'ouvrier porte lui-même au dépôt ; si aucun dépôt n'a de place,
  `behaviour.ts:576` « Nowhere to put it » **met `carrying` à null : la charge disparaît**, en boucle. Aucune
  priorité n'est donnée à la nourriture dans les dépôts généraux. `bestFoodIn` fait toujours manger l'aliment
  le plus nourrissant, donc les baies s'accumulent dès qu'il y a du poisson.
- **Piste** : ne jamais détruire une charge (la laisser dans l'atelier, qui s'arrête « Stock plein ») ; arrêter
  automatiquement un producteur quand le stock global de son produit dépasse un seuil réglable ; réserver une
  part des dépôts aux vivres ; faire manger d'abord l'aliment le plus abondant ou le moins nourrissant.

#### M7 — Pendant une famine, les villageois changent de destination à chaque tick — **PROUVÉ** (comportement) / **SUSPECTÉ** (coût)

- `famine.ts`, vallee-1, 84 villageois affamés sans vivres : **11,5 changements de cible par villageois et par
  seconde** (un par tick), toutes les tâches `wander`. Ils piétinent sur place au lieu d'aller où que ce soit.
- **Cause** : `behaviour.ts:54` remet `eat` dès que satiété < 32 ; `doEat` (`:679-690`) ne trouve rien et
  repasse en `wander` avec une nouvelle cible ; au tick suivant, `eat` à nouveau… La nouvelle cible réinitialise
  le chemin, donc un A* dès que la cible n'est pas en ligne droite. Corrélé à vallee-1 v2 j13,5-14,5 : tick
  **21-25 ms** pendant la famine (0,2 ms avant), non attribué formellement.
- **Piste** : quand aucune source n'existe, garder la flânerie (ou une tâche « attendre au dépôt ») pendant
  quelques secondes avec un `taskCooldown`.

#### M8 — Le pathfinding a un plafond par recherche, pas par villageois ni par cible impossible — **PROUVÉ**

- Pire cas par tick : `budgetPerTick = 14` × `maxNodes = 9000` (`pathfinding.ts:69,81`) = 126 000 nœuds,
  soit **30-40 ms**, atteint dans C1, C2 et en cité de 400 avec forestiers (pires ticks 84 ms). Une flânerie vers
  une case inaccessible (`wanderTarget` ne vérifie que la case, pas la connexité) n'a pas de sortie : `wander`
  est exclu du chien de garde (`behaviour.ts:48`) et relance un A* plafonné toutes les ~0,6 s. Le sommeil
  vers un logement muré est abandonné au bout de 12 s puis relancé 1,5 s plus tard, toute la nuit.
- **Piste** : étiqueter les composantes connexes de la carte (mise à jour incrémentale quand un nœud ou un
  bâtiment change) et refuser en O(1) une cible hors de la composante du villageois ; mémoriser (départ, cible)
  impossibles quelques secondes ; budget en **nœuds** par tick plutôt qu'en recherches.

#### M9 — `hasAccess` ne regarde que les cases voisines : on peut bâtir dans une poche inaccessible — **PROUVÉ**

- `world.ts:1045` : une seule case praticable adjacente suffit. Dans `the-rise` j3,6 (C2), 5 entrepôts sont
  dans des poches ; le bot v0 en posait en forêt dense. Les bâtisseurs n'y arrivent jamais, les porteurs non plus.
- **Piste** : vérifier à la pose que l'entrée est dans la composante de l'hôtel de ville (même outil que M8) et
  afficher la raison.

### MINEUR

| # | Constat | Statut | Où | Piste |
|---|---|---|---|---|
| m1 | Les partenaires de palier 4 (Oasis de Khared, Thulmark) sont **inaccessibles** : la meilleure étude donne `trade_tier` 3 (`repro.ts [2]`). DESIGN §8 annonce 4 paliers. | PROUVÉ | `research.ts:702`, `trade.ts` | Une étude « palier 4 » ou passer ces partenaires au palier 3 |
| m2 | La « famille sur les routes » amène des adultes de **22 à 38 jours** alors que la vieillesse commence à 26 et le travail cesse à 38 : 75 % arrivent déjà vieux. Le correctif « jeunes adultes » n'a été fait que pour l'immigration. | PROUVÉ (code) | `events.ts:281` | `range(6, 16)` comme la fondation |
| m3 | Le gibier bouge mais la grille spatiale n'est jamais mise à jour : **29 à 36 animaux sur 46** sont dans la mauvaise cellule après 6 minutes (`repro2.ts [a]`, vallee-1). Les chasseurs ne voient que les bêtes dont la cellule *d'apparition* recoupe leur rayon ; un animal tué ailleurs reste dans la grille. | PROUVÉ (grille) / SUSPECTÉ (impact chasse : 22-40 déménagements de chasseurs par partie, bouchers « Manque Gibier ») | `nature.ts:73-96`, `world.ts:790` | `nodeGrid.move()` quand un animal change de cellule |
| m4 | Préférence pour le marché mal parenthésée : `(dx)² + (dy)² * 0.35` ne pondère que l'axe vertical. | PROUVÉ (code) | `behaviour.ts:737` | `((dx)²+(dy)²) * k` |
| m5 | Sauvegarde : l'état du RNG n'est pas sauvegardé (après chaque chargement la suite aléatoire repart de la graine, mêmes tirages d'événements) ; `lastTierNotified` et les minuteries de `Simulation` repartent à zéro ; `deserialize` exécute un tick (on a vu −1 baie au chargement) ; les réservations de nœuds sont perdues (2 → 0) ; `maxAmount` des filons enrichis n'est pas sauvegardé. | PROUVÉ | `save.ts` | Sauver `rng.state` ; ne pas ticker dans `deserialize` |
| m6 | Bois gratuit : poser un chantier sur la forêt puis l'annuler rapporte 1 rondin par arbre, sans coût (+97 rondins en 30 cycles). | PROUVÉ | `world.ts` `place` / `startDemolish` | Créditer le bois au début réel des travaux |
| m7 | Le feu continue de prendre et se propage sans limite dans un village vide (vallee-1 v2, j29,5 : 14 foyers simultanés, 42 bâtiments dont l'hôtel de ville détruits). | PROUVÉ | `events.ts` `updateFires` | Pas d'allumage sans habitants, ou extinction naturelle |
| m8 | `scripts/stress.mjs` mesure un village **sans aucun ouvrier affecté** : 0,30 ms/tick à 403 habitants. Une cité de 400 réellement affectée (`bigcity.ts`) coûte **0,9 à 1,6 ms** en moyenne avec des **pics de 10-17 ms** ; avec forestiers 20-30 ms. Le chiffre de CLAUDE.md (1,1 ms) n'est valable que sans forestier ni pêcheur au bord d'un lac. | PROUVÉ | `scripts/stress.mjs` | Affecter les ouvriers dans le stress test, mesurer aussi le pire tick |
| m9 | `updateNature` parcourt **tous** les nœuds à chaque tick (~20 % du tick d'un petit village). | PROUVÉ (profil) | `nature.ts:13` | Liste des pousses et buissons entamés, ou toutes les N ticks |
| m10 | DESIGN incohérent avec le code : §6 « un jour = 120 s, une saison = 6 jours, une année = 24 jours » vs `DAY_SECONDS = 720`, `DAYS_PER_SEASON = 3` (année = 12 jours) ; §2 « bourse de fondation 150 » vs `createNewGame` 140 ; §10 « Porteurs 25 % des adultes au maximum » alors que §4 dit ce quota supprimé. | PROUVÉ | `clock.ts:12-13`, `simulation.ts:234` | Mettre la doc à jour |
| m11 | Avec 92 adultes non affectés (vallee-2, 200 hab.), le rang reste 2 faute de second service (cf. M1). | PROUVÉ | `economy.ts` `computeTier` | Conséquence de M1 |

### Ce qui va bien (vérifié)

- **Or** : ni explosion ni effondrement — min 11, max 1 534 sur toutes les parties ; la recherche absorbe
  l'impôt. Le trésor ne devient jamais négatif dans le jeu normal.
- **Sauvegarde dans un même processus** : 9 allers-retours tous les 2 jours sur vallee-2 (`sl-vallee-2.json`) —
  population, or, vivres, bâtiments et stock identiques avant/après (à 1 unité près, mangée par le tick de
  `deserialize`). Trajectoire ensuite légèrement différente (pop 191 contre 208 à j18) : attendu, le RNG
  repartant de la graine à chaque chargement (m5) ; pas de dérive systématique démontrée sur une seule graine.
- **Maladies** : 1-2 épidémies par partie, aucune mort de maladie observée.
- **Villageois réellement coincés** (`stuckTimer`) : 0-12 à la fois, toujours liés à C1/C2 ; aucun ne reste
  dans un état figé hors de ces deux causes (les « idle » durables sont des ouvriers dont l'atelier est à
  l'arrêt, avec la raison affichée).

---

## 3. Coût du tick

| Situation | Population | Tick moyen | Pire tick | Source |
|---|---|---|---|---|
| `scripts/stress.mjs` (vite preview :4174, aucun ouvrier affecté) | 403 | **0,30 ms** | — | navigateur, swiftshader, 5,5 fps de rendu logiciel |
| Cité affectée, sans forestier | 405-443 | **0,9-1,6 ms** (jusqu'à 6,8 ms sous charge CPU concurrente) | 10-23 ms | `bigcity.ts the-rise noforest` |
| Cité affectée, 4 forestiers, +6 min | 424-434 | **20-29 ms** | 55-84 ms | `bigcity.ts the-rise forest` |
| Partie v1 avec forestiers, j3,6 | 39 | **27,8 ms** | — | `evidence-pathfinding-pockets.txt` |
| vallee-3 v2, pêcheurs (C1), j10-12 | 137 | **20-30 ms** | — | `v3-vallee-3.log` |
| vallee-2 v2, pontons (C1), j25-26 | 200 | **26-42 ms** | — | `v3-vallee-2.log` |
| vallee-1 v2, famine (M7), j13,5-14,5 | 131-135 | **21-25 ms** | — | `v2-vallee-1.json` |
| Village sain (tout le reste) | 10-208 | 0,2-1,5 ms | — | toutes les parties |

À la vitesse ×4 (40 ticks/s), 25 ms par tick représentent une seconde de calcul par seconde réelle : le jeu ne
peut plus suivre et `MAX_CATCHUP_TICKS` jette du temps. Les trois causes (C1, C2, M7) passent toutes par le même
défaut structurel (M8).

---

## 4. Courbes résumées

Colonnes : jour de jeu, saison, population (adultes/enfants), adultes non affectés (bâtisseurs/porteurs), lits,
jours de vivres, bonheur moyen, or, rang, ère ouverte, études faites, dépôts utilisés/capacité, 4 plus gros
stocks, nombre d'ateliers à l'arrêt, tick moyen (ms). Les morts/naissances/événements sont les totaux de la partie.

#### the-rise (bot v2, sans forestier) — 36 jours
| Jour | Saison | Pop (adultes/enfants) | Non affectés | Lits | Vivres (j) | Bonheur | Or | Rang | Ère | Études | Dépôts | Stocks principaux | Ateliers à l'arrêt | Tick (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | spr | 10 (10/0) | 9 | 9 | 3 | 60 | 140 | 1 | 1 | 0 | 287/500 | berries 120, logs 74, bread 45, planks 24 | 0 | 21.065 |
| 2 | spr | 36 (36/0) | 9 | 37 | 4.5 | 66.7 | 94 | 2 | 2 | 10 | 1809/2600 | berries 979, wheat 402, fish 244, stone 126 | 4 | 0.875 |
| 4 | sum | 68 (67/1) | 17 | 74 | 5.06 | 68.9 | 49 | 2 | 2 | 10 | 3797/4100 | berries 1742, fish 813, wheat 402, stone 307 | 5 | 1.067 |
| 6 | aut | 109 (104/5) | 26 | 115 | 3.41 | 60.6 | 160 | 2 | 2 | 10 | 4100/4100 | berries 2237, fish 664, stone 467, wheat 402 | 14 | 2.612 |
| 8 | aut | 139 (126/13) | 32 | 140 | 2.44 | 66.1 | 130 | 2 | 2 | 12 | 4585/4700 | berries 2705, stone 696, fish 562, wheat 402 | 19 | 0.306 |
| 10 | win | 143 (130/13) | 33 | 140 | 2.91 | 64.6 | 81 | 2 | 2 | 14 | 4700/4700 | berries 2612, stone 1212, wheat 402, fish 393 | 17 | 0.281 |
| 12 | spr | 143 (139/4) | 36 | 140 | 2.41 | 70.4 | 112 | 2 | 2 | 15 | 4698/4700 | berries 2135, stone 1796, wheat 361, fish 344 | 24 | 0.374 |
| 14 | spr | 142 (142/0) | 39 | 140 | 2.19 | 72.5 | 48 | 2 | 3 | 17 | 4700/4700 | stone 2087, berries 1831, fish 340, wheat 205 | 25 | 0.552 |
| 16 | sum | 140 (140/0) | 35 | 140 | 1.77 | 74.7 | 482 | 2 | 3 | 19 | 4698/4700 | stone 2271, berries 1395, wheat 382, fish 292 | 25 | 0.25 |
| 18 | aut | 150 (132/18) | 33 | 140 | 1.51 | 74.5 | 539 | 2 | 3 | 20 | 4700/4700 | stone 2481, berries 1236, feathers 378, fish 263 | 26 | 0.247 |
| 20 | aut | 146 (128/18) | 32 | 140 | 1.14 | 70.2 | 71 | 2 | 3 | 21 | 4698/4700 | stone 2713, berries 849, feathers 462, wheat 345 | 28 | 0.242 |
| 22 | win | 136 (136/0) | 38 | 140 | 0.59 | 69.1 | 309 | 2 | 3 | 23 | 4395/4700 | stone 2725, berries 570, feathers 533, wheat 356 | 29 | 0.591 |
| 24 | spr | 129 (129/0) | 35 | 140 | 1.24 | 74.4 | 499 | 2 | 3 | 24 | 4696/4700 | stone 2725, feathers 605, berries 549, fish 348 | 29 | 0.251 |
| 26 | spr | 117 (117/0) | 33 | 140 | 1.43 | 72.7 | 786 | 2 | 4 | 25 | 4700/4700 | stone 2730, feathers 693, berries 549, fish 293 | 31 | 0.444 |
| 28 | sum | 108 (108/0) | 34 | 140 | 0.48 | 67.8 | 1534 | 2 | 4 | 25 | 4363/4700 | stone 2735, feathers 914, wheat 326, berries 316 | 35 | 0.371 |
| 30 | aut | 6 (6/0) | 4 | 140 | 0 | 44.9 | 424 | 1 | 4 | 26 | 4042/4700 | stone 2735, feathers 1055, wheat 245, hide 6 | 35 | 0.567 |
| 32 | aut | 0 (0/0) | 0 | 140 | 0 | 50 | 426 | 1 | 4 | 26 | 4042/4700 | stone 2735, feathers 1055, wheat 245, hide 6 | 35 | 0.055 |

Morts: {'vieillesse': 73, 'départ': 63, 'faim': 33} Naissances: 36 Événements: {'bumper_crop': 1, 'harsh_winter': 4, 'rain_blessing': 3, 'disease': 1, 'merchant_visit': 1, 'fire': 1}

#### vallee-1 (bot v2, sans forestier) — 36 jours
| Jour | Saison | Pop (adultes/enfants) | Non affectés | Lits | Vivres (j) | Bonheur | Or | Rang | Ère | Études | Dépôts | Stocks principaux | Ateliers à l'arrêt | Tick (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | spr | 10 (10/0) | 9 | 9 | 3 | 60 | 140 | 1 | 1 | 0 | 294/500 | berries 120, logs 82, bread 45, planks 24 | 0 | 34.531 |
| 2 | spr | 45 (45/0) | 12 | 60 | 4.47 | 68.3 | 43 | 2 | 2 | 8 | 1918/2900 | berries 1041, fish 403, planks 255, logs 164 | 4 | 16.422 |
| 4 | sum | 95 (95/0) | 24 | 109 | 3.76 | 65.7 | 76 | 2 | 2 | 8 | 3500/3500 | berries 1420, fish 1159, planks 656, stone 193 | 10 | 0.292 |
| 6 | aut | 132 (126/6) | 38 | 130 | 2.55 | 65.1 | 152 | 2 | 2 | 10 | 3494/3500 | berries 1713, fish 822, planks 554, stone 332 | 14 | 0.276 |
| 8 | aut | 135 (126/9) | 44 | 130 | 2.04 | 64.7 | 233 | 2 | 2 | 12 | 3500/3500 | berries 1613, stone 575, planks 524, wheat 414 | 17 | 0.474 |
| 10 | win | 135 (132/3) | 49 | 130 | 1.26 | 62.2 | 58 | 2 | 2 | 14 | 3422/3500 | berries 1373, stone 832, planks 504, wheat 414 | 18 | 0.254 |
| 12 | spr | 135 (135/0) | 52 | 130 | 1.55 | 65.5 | 508 | 2 | 3 | 17 | 3498/3500 | berries 1247, stone 1058, planks 504, wheat 414 | 18 | 0.215 |
| 14 | spr | 132 (132/0) | 49 | 130 | 0.5 | 67.9 | 234 | 2 | 3 | 19 | 2959/3500 | stone 1529, planks 504, berries 461, wheat 414 | 24 | 21.014 |
| 16 | sum | 0 (0/0) | 0 | 130 | 0 | 50 | 660 | 1 | 3 | 19 | 2733/3500 | stone 1794, planks 504, wheat 414, hide 20 | 23 | 0.122 |

Morts: {'départ': 88, 'vieillesse': 2, 'faim': 45} Naissances: 9 Événements: {'rain_blessing': 1, 'harsh_winter': 3, 'bumper_crop': 1, 'fire': 8}

#### vallee-2 (bot v2, sans forestier) — arrêté à j26 (tick > 40 ms)
| Jour | Saison | Pop (adultes/enfants) | Non affectés | Lits | Vivres (j) | Bonheur | Or | Rang | Ère | Études | Dépôts | Stocks principaux | Ateliers à l'arrêt | Tick (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | spr | 10 (9/1) | 8 | 9 | 3 | 60 | 140 | 1 | 1 | 0 | 288/500 | berries 120, logs 75, bread 45, planks 24 | 0 | 54.559 |
| 2 | spr | 24 (24/0) | 6 | 26 | 4.43 | 58.8 | 188 | 1 | 1 | 6 | 1331/2300 | berries 848, logs 273, planks 173, fish 27 | 4 | 0.824 |
| 4 | sum | 54 (51/3) | 14 | 61 | 5.24 | 59.8 | 78 | 2 | 2 | 8 | 3403/3800 | berries 2074, logs 587, planks 399, fish 238 | 7 | 1.261 |
| 6 | aut | 99 (88/11) | 23 | 120 | 3.65 | 62.7 | 153 | 2 | 2 | 8 | 3800/3800 | berries 2738, planks 561, fish 242, stone 219 | 17 | 1.404 |
| 8 | aut | 127 (111/16) | 28 | 125 | 2.47 | 60 | 249 | 2 | 2 | 10 | 3800/3800 | berries 2619, planks 521, stone 397, wheat 212 | 21 | 0.468 |
| 10 | win | 127 (118/9) | 31 | 125 | 2.52 | 61.4 | 217 | 2 | 2 | 13 | 3634/4400 | berries 2009, planks 493, wheat 415, stone 385 | 26 | 0.206 |
| 12 | spr | 126 (126/0) | 37 | 125 | 2.41 | 65.2 | 46 | 2 | 2 | 15 | 3378/4400 | berries 1553, fish 554, planks 473, wheat 415 | 26 | 0.264 |
| 14 | spr | 155 (147/8) | 56 | 150 | 2.67 | 71.2 | 225 | 2 | 3 | 17 | 3742/4400 | berries 1409, fish 1259, wheat 415, planks 339 | 27 | 0.35 |
| 16 | sum | 167 (146/21) | 55 | 150 | 2.91 | 74.3 | 546 | 2 | 3 | 18 | 4129/4400 | fish 1650, berries 1409, wheat 415, planks 335 | 27 | 0.437 |
| 18 | aut | 208 (173/35) | 79 | 190 | 2.58 | 77.2 | 646 | 2 | 3 | 19 | 4217/4400 | fish 1928, berries 1409, wheat 415, stone 248 | 28 | 0.498 |
| 20 | aut | 202 (180/22) | 84 | 190 | 2.18 | 77.3 | 67 | 2 | 3 | 22 | 3588/4800 | berries 1409, fish 1399, wheat 415, stone 228 | 28 | 0.316 |
| 22 | win | 208 (198/10) | 96 | 200 | 3.29 | 71.8 | 340 | 2 | 3 | 23 | 4800/4800 | fish 2738, berries 1409, wheat 415, stone 215 | 25 | 0.265 |
| 24 | spr | 201 (190/11) | 90 | 200 | 3.41 | 78.7 | 430 | 2 | 4 | 25 | 4800/4800 | fish 2738, berries 1409, wheat 415, stone 215 | 25 | 0.444 |

Morts: {'vieillesse': 37} Naissances: 78 Événements: {'harsh_winter': 4, 'rain_blessing': 2, 'bumper_crop': 1, 'disease': 2, 'fire': 1}

#### vallee-3 (bot v2, sans forestier) — arrêté à j12 (tick ≈ 28 ms, vivres 0,26 j)
| Jour | Saison | Pop (adultes/enfants) | Non affectés | Lits | Vivres (j) | Bonheur | Or | Rang | Ère | Études | Dépôts | Stocks principaux | Ateliers à l'arrêt | Tick (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | spr | 10 (9/1) | 8 | 9 | 3 | 60 | 140 | 1 | 1 | 0 | 288/500 | berries 120, logs 76, bread 45, planks 24 | 0 | 6.919 |
| 1 | spr | 21 (21/0) | 6 | 30 | 3.14 | 59.1 | 355 | 1 | 1 | 4 | 680/1100 | berries 491, logs 113, planks 47, bread 23 | 1 | 1.482 |
| 2 | spr | 30 (30/0) | 8 | 32 | 5 | 64.2 | 14 | 2 | 2 | 8 | 1645/2600 | berries 1064, logs 294, planks 141, fish 134 | 2 | 0.997 |
| 3 | sum | 41 (41/0) | 11 | 42 | 6.91 | 65.2 | 30 | 2 | 2 | 9 | 3433/4100 | berries 1647, logs 666, fish 525, planks 281 | 4 | 1.72 |
| 4 | sum | 63 (63/0) | 16 | 72 | 5.13 | 66.5 | 33 | 2 | 2 | 9 | 4100/4100 | berries 1706, logs 759, fish 744, wheat 422 | 5 | 1.401 |
| 5 | sum | 76 (74/2) | 20 | 81 | 4.27 | 64.6 | 80 | 2 | 2 | 9 | 4100/4100 | berries 1791, fish 694, logs 589, wheat 422 | 5 | 0.734 |
| 6 | aut | 101 (97/4) | 25 | 112 | 3.65 | 67.4 | 63 | 2 | 2 | 9 | 4087/4100 | berries 1857, fish 916, planks 590, wheat 422 | 10 | 1.762 |
| 7 | aut | 119 (112/7) | 32 | 130 | 3.11 | 67.7 | 103 | 2 | 2 | 9 | 4100/4100 | berries 1959, fish 848, planks 510, wheat 422 | 12 | 1.438 |
| 8 | aut | 137 (123/14) | 37 | 135 | 2.47 | 68.1 | 226 | 2 | 2 | 10 | 4100/4100 | berries 1895, fish 703, stone 584, planks 488 | 21 | 0.259 |
| 9 | win | 138 (125/13) | 37 | 135 | 2.29 | 62.6 | 244 | 2 | 2 | 11 | 4098/4100 | berries 1825, stone 745, fish 620, planks 478 | 23 | 0.277 |
| 10 | win | 137 (126/11) | 37 | 135 | 1.88 | 60.6 | 58 | 2 | 2 | 12 | 3699/4700 | berries 1486, stone 978, planks 454, wheat 422 | 28 | 26.623 |
| 11 | win | 137 (129/8) | 40 | 135 | 1.01 | 60.8 | 66 | 2 | 2 | 14 | 3090/4700 | stone 1221, berries 816, planks 447, wheat 422 | 27 | 25.672 |

Morts: {'vieillesse': 2} Naissances: 15 Événements: {'bumper_crop': 1, 'rain_blessing': 1}

#### the-rise (bot v1 : champs de blé non bridés) — 36 jours
| Jour | Saison | Pop (adultes/enfants) | Non affectés | Lits | Vivres (j) | Bonheur | Or | Rang | Ère | Études | Dépôts | Stocks principaux | Ateliers à l'arrêt | Tick (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | spr | 10 (10/0) | 9 | 9 | 3 | 60 | 140 | 1 | 1 | 0 | 287/500 | berries 120, logs 74, bread 45, planks 24 | 0 | 15.503 |
| 1 | spr | 22 (22/0) | 6 | 29 | 3.97 | 62.9 | 228 | 1 | 1 | 5 | 864/1700 | berries 660, logs 104, planks 69, bread 25 | 2 | 0.803 |
| 2 | spr | 32 (32/0) | 8 | 42 | 3.78 | 68.2 | 52 | 2 | 2 | 10 | 1390/2600 | berries 895, wheat 151, planks 109, logs 95 | 5 | 0.754 |
| 3 | sum | 47 (47/0) | 13 | 54 | 2.48 | 65.5 | 41 | 2 | 2 | 10 | 2604/4100 | berries 1163, wheat 723, planks 205, logs 196 | 5 | 0.929 |
| 4 | sum | 55 (55/0) | 14 | 69 | 3.95 | 64.1 | 57 | 2 | 2 | 10 | 4098/4100 | berries 1513, wheat 1488, planks 279, stone 258 | 7 | 0.948 |
| 5 | sum | 71 (69/2) | 18 | 83 | 2.88 | 64.6 | 48 | 2 | 2 | 10 | 4100/4100 | wheat 1763, berries 1505, stone 275, planks 250 | 12 | 0.819 |
| 6 | aut | 78 (76/2) | 19 | 85 | 2.24 | 63.6 | 296 | 2 | 2 | 10 | 4100/4100 | wheat 1986, berries 1379, stone 302, planks 218 | 9 | 1.065 |
| 7 | aut | 91 (83/8) | 21 | 100 | 1.5 | 64 | 85 | 2 | 2 | 11 | 4099/4100 | wheat 2378, berries 1073, stone 301, planks 151 | 10 | 1.542 |
| 8 | aut | 93 (83/10) | 21 | 100 | 0.67 | 66.5 | 43 | 2 | 2 | 11 | 4093/4100 | wheat 2789, berries 689, stone 329, planks 135 | 12 | 1.312 |
| 9 | win | 93 (85/8) | 22 | 100 | 0.7 | 61.5 | 214 | 2 | 2 | 12 | 4694/4700 | wheat 3647, stone 358, berries 337, charcoal 126 | 12 | 1.003 |
| 10 | win | 96 (87/9) | 22 | 125 | 0.34 | 54 | 38 | 2 | 2 | 12 | 4696/4700 | wheat 3943, stone 377, berries 227, charcoal 103 | 11 | 1.244 |
| 11 | win | 89 (87/2) | 23 | 125 | 0 | 40.8 | 80 | 1 | 2 | 14 | 4697/4700 | wheat 4180, stone 422, charcoal 88, planks 4 | 15 | 2.117 |
| 12 | spr | 4 (4/0) | 3 | 125 | 0 | 27.5 | 169 | 1 | 2 | 14 | 4700/4700 | wheat 4186, stone 422, charcoal 85, planks 4 | 16 | 2.028 |
| 13 | spr | 0 (0/0) | 0 | 125 | 0 | 50 | 170 | 1 | 2 | 14 | 4700/4700 | wheat 4186, stone 422, charcoal 85, planks 4 | 16 | 0.329 |

Morts: {'départ': 56, 'faim': 40} Naissances: 10 Événements: {'rain_blessing': 3, 'harsh_winter': 2, 'bumper_crop': 1, 'disease': 1, 'fire': 8}

#### the-rise (joueur « tutoriel » naïf, v0) — 6 jours
| Jour | Saison | Pop (adultes/enfants) | Non affectés | Lits | Vivres (j) | Bonheur | Or | Rang | Ère | Études | Dépôts | Stocks principaux | Ateliers à l'arrêt | Tick (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | spr | 10 (10/0) | 9 | 9 | 3 | 60 | 140 | 1 | 1 | 0 | 287/500 | berries 120, logs 74, bread 45, planks 24 | 0 | 3.821 |
| 1 | spr | 21 (21/0) | 7 | 29 | 3.8 | 49.3 | 121 | 1 | 2 | 8 | 794/800 | berries 571, planks 187, bread 36 | 2 | 0.123 |
| 2 | spr | 29 (29/0) | 15 | 29 | 2.69 | 53.8 | 192 | 2 | 2 | 8 | 800/800 | berries 588, planks 187, bread 25 | 2 | 0.06 |
| 3 | sum | 29 (29/0) | 15 | 29 | 2.03 | 53.6 | 44 | 2 | 2 | 9 | 658/800 | berries 456, planks 187, bread 15 | 4 | 0.079 |
| 4 | sum | 29 (29/0) | 15 | 29 | 1.03 | 50.1 | 121 | 2 | 2 | 9 | 441/800 | berries 254, planks 187 | 4 | 0.063 |
| 5 | sum | 29 (29/0) | 15 | 29 | 0.03 | 49.9 | 196 | 2 | 2 | 9 | 195/800 | planks 187, berries 8 | 4 | 0.056 |

Morts: {'départ': 17, 'faim': 8} Naissances: 0 Événements: {'rain_blessing': 1}

#### Partie avec forestiers (the-rise, bot v1) — arrêtée à j4 (coût du tick)

| Jour | Pop | Vivres (j) | Bâtiments coupés | Villageois coupés | Arbres plantés | Tick (ms) |
|---|---|---|---|---|---|---|
| 2 | 25 | 4,86 | 0 | 0 | 0 | 0,69 |
| 2,5 | 32 | 4,23 | 0 | 0 | 173 | 0,85 |
| 3 | 38 | 4,11 | 1 | 0 | 383 | 0,97 |
| 3,5 | 47 | 4,05 | 1 | 1 | 642 | 2,0 |
| 3,6 (rejoué, `pathdbg.ts`) | 39 | — | 9 (dont 5 entrepôts) | 7 | 688 | **27,8** |
| 4 | 56 | 3,55 | 3 | 4 | 900 | 3,6 (moyenne de la ½ journée) |

---

## 5. Reproduire

Depuis `la racine du dépôt` (aucune modification du dépôt n'est nécessaire) :

```bash
P=audit-out/play
NO_FORESTER=1 npx vite-node $P/run.ts vallee-3 13 $P/x.json        # C1 : tick ~27 ms à j10, famine j11-12
NO_FORESTER=1 npx vite-node $P/run.ts vallee-1 17 $P/x.json        # C3 : effondrement j14,5-16
npx vite-node $P/pathdbg.ts the-rise 3.6                            # C2 : forestiers, poches, 28 ms/tick
npx vite-node $P/shoals.ts                                          # C1 : bancs inaccessibles + cabane à 9 poissons/10 min
npx vite-node $P/repro.ts                                           # M4, m1, M1, exploit bois, m2
npx vite-node $P/repro2.ts                                          # m3 (gibier/grille), M2 (buissons)
npx vite-node $P/saveA.ts vallee-3 3.5 $P/s.json && npx vite-node $P/loadB.ts $P/s.json   # M5
npx vite-node $P/famine.ts                                          # M7
H=6 npx vite-node $P/bigcity.ts the-rise forest 400                 # coût du tick, cité de 400
NO_FORESTER=1 npx vite-node $P/run.ts vallee-2 20 $P/x.json 2       # allers-retours de sauvegarde tous les 2 jours
```

Le bot et le harnais sont déterministes pour une graine donnée (vérifié : vallee-3 et vallee-2 rejouées à
l'identique jusqu'à j10 et j25).

Fichiers de résultats : `v2-*.json` (bot v2), `v1-*.json` (bot v1), `naive-the-rise.json` (v0),
`sl-vallee-2.json` (sauvegardes), `v3-*.log` (attributions A*), `evidence-pathfinding-pockets.txt`,
`diag-vallee2-d25.txt`, `audit-out/stress/big-village.png`.

## 6. Limites de l'audit

- Le bot n'a pas dépassé l'ère 4 (vallee-2, j24) : les ères 4-5 (fer, or, demeures, port), le commerce à grande
  échelle et les améliorations au niveau III n'ont pas été éprouvés en partie longue. Une seule vente a eu lieu
  (vallee-2) : le comptoir arrive tard et le bot manquait de bois pour le poser.
- Les parties v2 ont été jouées sans forestier (C2 rendait le tick inexploitable) ; une partie « réelle » avec
  forestier cumulerait C1, C2 et M3.
- Le bot n'utilise ni le tri des dépôts ni les routes ; un joueur attentif limiterait une partie de M6.
- Le coût du tick a été mesuré en Node (V8) sur une machine partagée par 2 à 4 simulations ; les valeurs
  absolues sur téléphone seront plus élevées, les rapports restent valables.
