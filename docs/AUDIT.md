# The Rise — audit complet et plan de reprise

**Date :** 14 décembre 2026 · **Commit audité :** `4f97bbb` (branche `main`)
**Méthode :** six agents spécialisés, chacun sur un axe, avec preuves reproduites par script.
**Destinataire :** la session Claude Code qui reprend le projet en local, sur le PC, avec le S25 Ultra branché.

Ce document est la synthèse. Le détail de chaque constat (extraits de code, chiffres, scénarios) est dans
`docs/audit/detail/`, et les scripts qui reproduisent les bugs sont dans `docs/audit/repro/`.

---

## Sommaire

0. Comment utiliser ce document
1. Verdict en une page
2. Méthode, périmètre et limites
3. Ce qui est sain (ne pas casser)
4. Les bloquants, expliqués
5. Inventaire complet par domaine
6. Documentation désynchronisée du code
7. Plan de reprise, lot par lot
8. Mise en place sur le PC Windows et le S25 Ultra
9. Index des rapports détaillés et des scripts de preuve

---

## 0. Comment utiliser ce document

- **Identifiants.** Chaque constat a un identifiant stable : `SIM-` (simulation), `DAT-` (données et
  équilibrage), `JEU-` (parties jouées), `REN-` (rendu, audio, perfs graphiques), `UI-` (interface),
  `TEC-` (technique, Android, sauvegarde). Il est suivi d'une lettre de gravité : `C` critique, `M` majeur,
  `m` mineur. Exemple : `SIM-C1`. Les doublons trouvés par plusieurs agents sont fusionnés en section 5,
  avec les deux identifiants.
- **Gravité.**
  - **Critique** : la partie se bloque, meurt, perd des données, ou ne peut pas être publiée.
  - **Majeur** : un système ne fait pas ce qu'il promet, ou le jeu devient pénible.
  - **Mineur** : finition, cohérence, dette.
- **Statut.**
  - **PROUVÉ** : reproduit par un script, mesuré, ou certain à la lecture du code.
  - **SUSPECTÉ** : déduit du code, non reproduit. À confirmer avant de corriger.
- **Ordre de travail.** Suivez les lots de la section 7 dans l'ordre. Chaque lot dit quoi corriger, quel
  test ajouter et comment vérifier. Après chaque lot : `npm run typecheck && npm test`.
- **Reproduire un bug avant de le corriger.** Depuis la racine du dépôt :

  ```bash
  node docs/audit/repro/run.mjs sim/p14_famine.ts
  ```

  Chaque script affiche l'état « avant ». Après correction, il doit montrer le comportement attendu, et le
  scénario doit devenir un vrai test dans `tests/`.

---

## 1. Verdict en une page

**Le socle technique est solide, mais le jeu n'est pas jouable de bout en bout.**

Le code compile en TypeScript strict. Les 76 tests passent, l'architecture est respectée (la simulation
n'importe jamais le rendu) et le contenu est riche : 68 bâtiments, 34 ressources, 51 recherches réparties
en 5 ères, 10 partenaires commerciaux et 18 objectifs. Le projet a été écrit en deux jours (18 et 19
septembre 2026, 39 commits), puis laissé en l'état environ trois mois.

Le jeu ne tient pas une partie longue. Sur **7 parties de jusqu'à 3 ans de jeu**, jouées par un bot
raisonnable sur 4 cartes :

- **5 finissent avec un village mort pour de bon** (population 0, plus jamais d'arrivant) ;
- **2 deviennent injouables** : un tick de simulation à 25-42 ms au lieu de ~1 ms ;
- **aucune n'atteint le rang 3**.

Les causes se renforcent les unes les autres :

1. **La faim tue sans retour.** Un village affamé cesse de cueillir et de transporter, et rien ne le
   repeuple (SIM-C1, JEU-C3). Les buissons de baies épuisés ne repoussent jamais (JEU-M2).
2. **La progression est bloquée par les coûts de construction.**
   - Le marché (ère 1) et le moulin (ère 2) coûtent du tissu, produit seulement à l'ère 3. Il n'y a donc
     pas de pain avant l'ère 3 (DAT-C2).
   - La mine de fer coûte des outils, alors que les outils demandent du fer. Sans commerce avancé,
     10 bâtiments ne se construisent jamais (DAT-C3).
3. **Deux métiers saturent le pathfinding.**
   - Les pêcheurs visent des bancs inaccessibles (JEU-C1).
   - Les forestiers plantent des arbres jusqu'à emmurer le village (JEU-C2).
4. **La logistique détruit des biens.** La production se perd quand les dépôts sont pleins, démolir un
   entrepôt détruit son contenu, et une charge interrompue est perdue (SIM-M1, M2, M4).
5. **Le joueur n'est pas guidé sur l'essentiel.** Rien n'explique qu'il faut affecter les ouvriers à la
   main. Sans affectation, le village est vide au jour 6 (UI-C2).
6. **Les sauvegardes ne survivent pas aux mises à jour.**
   - Chaque changement de format efface la partie sans prévenir (TEC-C3).
   - Après un redémarrage de l'application, des arbres et des bêtes « fantômes » apparaissent (SIM-M10).
7. **Le rendu est faux.** Toutes les couleurs sont linéarisées deux fois, donc trop sombres et saturées, et
   l'eau est noire en plein jour (REN-M1, REN-C1).
8. **La publication est impossible en l'état.** La release n'est pas signée, la cible est le SDK 34 alors
   que le Play Store exige 35 ou plus, et il n'y a pas d'AAB (TEC-C1, C2, M2, M3).

**Bonne nouvelle :** presque tous ces défauts sont localisés et peu coûteux à corriger. La plupart tiennent
en quelques lignes, et chacun a déjà un script qui le reproduit. Comptez **9 lots de travail**
(section 7). Les lots 1 à 5 rendent le jeu jouable de bout en bout. Les lots 6 et 7 le rendent agréable
sur le S25. Le lot 8 le rend publiable.

### Les 15 corrections qui changent le plus le jeu

| # | Id | Quoi | Où | Effort |
|---|---|---|---|---|
| 1 | SIM-C1 / JEU-C3 | Sortir de la boucle « manger → flâner → manger », et ajouter un plancher de population | `sim/behaviour.ts:54,680` ; `sim/population.ts:261` ; `sim/events.ts:191` | S |
| 2 | DAT-C2 | Retirer le tissu du coût du marché et du moulin | `data/buildings.ts:955,1160` | XS |
| 3 | DAT-C3 | Retirer les outils du coût de la mine de fer et de l'exploitation forestière | `data/buildings.ts:631,386` | XS |
| 4 | UI-C2 | Apprendre au joueur à affecter des ouvriers (objectif, textes, alerte) | `sim/objectives.ts`, `ui/panels.ts:1445` | S |
| 5 | JEU-C1 | Ne viser que les bancs de poissons qui ont un poste de pêche accessible | `sim/villagers.ts:233,266` | S |
| 6 | JEU-C2 | Interdire aux forestiers de planter près des bâtiments et des passages | `sim/nature.ts:44` | S |
| 7 | TEC-C3 | Migrations de sauvegarde et copie de secours avant écriture | `sim/save.ts`, `main.ts`, `game.ts` | M |
| 8 | SIM-M10 | Porter les compteurs d'identifiants dans `World` et les sauvegarder | `sim/nature.ts:6`, `economy.ts:13`, `world.ts:212` | S |
| 9 | SIM-M4 | Une fonction `cancelTask` unique qui rend la charge et libère tout | `sim/behaviour.ts`, `world.ts`, `events.ts:171` | M |
| 10 | SIM-M1 / M2 | Ne plus jamais détruire un bien (dépôts pleins, démolition) | `sim/behaviour.ts:573`, `world.ts:530` | S |
| 11 | DAT-C1 | Une amélioration ne débite l'or qu'une fois et n'échoue jamais en silence | `sim/world.ts:662-714` | S |
| 12 | UI-C1 | Ne plus reconstruire les panneaux toutes les 0,5 s | `ui/shell.ts:28,213,529` | M |
| 13 | REN-M1 + REN-C1 | Retirer la double linéarisation, corriger le shader de l'eau, puis réajuster les lumières | `render/palette.ts:24`, `render/water.ts:57` | M |
| 14 | UI-M2 / REN-M6 | Câbler les entrées une seule fois et libérer le GPU entre deux parties | `game.ts:124,403` | S |
| 15 | TEC-C1/C2/M2/M3 | Clé de signature stable, SDK 35 ou plus, AAB, `versionCode` qui augmente | `android/`, `.github/workflows/android.yml` | M |

Effort : XS = moins d'une heure, S = une demi-journée, M = une journée, L = plusieurs jours.

---

## 2. Méthode, périmètre et limites

### État de départ vérifié

- `npm run typecheck` : OK (`strict`, `noUnusedLocals`, `noUnusedParameters`).
- `npm test` : 10 fichiers, **76 tests, tous verts**, en ~12 s.
- `npm run build:fast` : OK. Bundle principal 336 kB (108 kB gzip), three.js 476 kB (120 kB gzip).
- Git : 39 commits les 18 et 19/09/2026, aucun tag, rien depuis. Aucun fichier modifié par l'audit, en
  dehors de l'ajout de `docs/AUDIT.md`, `docs/audit/` et d'une ligne `audit-out/` dans `.gitignore`.

### Les six agents

| Agent | Axe | Moyens | Rapport détaillé |
|---|---|---|---|
| 1 | Cœur de simulation (`src/sim/`) | Lecture + 24 scripts de preuve headless | `detail/1-simulation.md` |
| 2 | Données, équilibrage, progression (`src/data/`, recherche, objectifs) | Contrôle statique du graphe, calcul de point fixe des ères, simulations | `detail/2-donnees-equilibrage.md` |
| 3 | Parties longues jouées par un bot | 7 parties jusqu'à 3 ans, 4 graines, séries temporelles, profilage du tick | `detail/3-parties-jouees.md` |
| 4 | Rendu 3D, audio, perfs client | Playwright + instrumentation WebGL et Web Audio, cité de 410 habitants, captures | `detail/4-rendu-audio-perf.md` |
| 5 | Interface et expérience joueur | Playwright en téléphone portrait (412×915, tactile), 61 captures, joueur naïf simulé | `detail/5-interface.md` |
| 6 | Technique, Android, sauvegarde, historique | Lecture Gradle, CI et manifeste, couverture v8, `npm audit` et `outdated`, sondes de sauvegarde | `detail/6-technique-android-sauvegarde.md` |

### Ce que l'audit n'a PAS pu vérifier

Ces points sont pour la session locale, qui a le téléphone.

- **Aucun test sur appareil réel.**
  - Le rendu a été mesuré dans Chromium headless (SwiftShader, rendu logiciel) : les FPS sont pessimistes,
    et les temps JS sont ceux d'un CPU de bureau.
  - Sur le S25 Ultra, il faut mesurer : FPS réels, chauffe, batterie, zone de sécurité de la caméra
    (UI-M11), bouton retour (TEC-M4), clavier Gboard (UI-M3) et TalkBack.
- **Pas de compilation Android.** Le SDK n'est pas installable dans l'environnement cloud. La compilation
  Gradle, la signature et le passage au SDK 35 ou plus sont à valider en local.
- **Le bot n'a pas dépassé l'ère 4,** et il a très peu commercé (une seule vente). L'ère 5 et l'équilibre
  du commerce de fin de partie restent à éprouver.
- **Les durées sur téléphone sont extrapolées** à partir des mesures sur PC (sauvegarde : ~100 ms sur PC,
  probablement 300 à 600 ms sur mobile).

---

## 3. Ce qui est sain (ne pas casser)

- **Architecture.**
  - Aucun import de `src/render`, `src/ui` ou `three` dans `src/sim`.
  - Aucun `Math.random` dans `src/sim`, `src/data` ou `src/core` : la simulation est déterministe.
- **Intégrité des données.**
  - Aucun identifiant inexistant référencé ; les liens `requires` / `unlocks` sont cohérents dans les
    deux sens.
  - Tous les biens sont produits et consommés.
  - Aucun bien n'est à la fois acheté et vendu chez les partenaires.
  - Aucune boucle d'argent par démolition, annulation ou revente.
- **Économie.** L'or ne dérive pas en jeu : entre 11 et 1 534 pièces sur toutes les parties. L'impôt et les
  seuils de vivres fonctionnent.
- **Pathfinding.** L'A* a bien un plafond par recherche et un budget par tick. `updateNature` ne coûte que
  0,05 ms.
- **Sauvegarde dans un même processus.** Un aller-retour sérialisation / chargement est fidèle. Le fichier
  pèse ~22 Ko.
- **Cycle de vie.**
  - Le son est suspendu en arrière-plan (`visibilitychange`, `pagehide`, `freeze`) et repris au retour.
  - three.js gère seul la perte de contexte WebGL et le rendu reprend.
  - Le pixel ratio est plafonné à 2.
  - `touch-action: none` est bien posé, le pincement fonctionne et `pointercancel` est géré.
- **Mémoire JS.** De 6,8 à 11,7 Mo au fil d'une partie, stable en pause : pas de fuite JS notable.
- **Interface.**
  - Aucun emoji, aucun framework, tous les textes en français.
  - La bannière de pose est claire : validité, ressources à portée, coûts manquants.
  - Le commerce donne un vrai retour : toast, caravanes suivies avec barre de progression.
  - La carte est lisible.
- **Capacitor cohérent.** core, cli et android en 6.2.2, preferences en 6.0.4.
- **Couverture de tests.** `src/data` à 100 %, `src/sim` à 86 %.

---

## 4. Les bloquants, expliqués

Cette section raconte comment chaque bloquant se manifeste pour le joueur, avant l'inventaire sec de la
section 5.

### 4.1 La famine tue le village pour de bon — SIM-C1, JEU-C3, JEU-M2, JEU-M7 (PROUVÉ)

**Mécanisme**

1. Sous 32 de satiété, `behaviour.ts:54-58` force la tâche « manger » à chaque tick.
2. `doEat` (`behaviour.ts:680-690`) cherche une source de nourriture (dépôt ou marché).
3. S'il n'y en a pas, le villageois passe en « flâner »… et au tick suivant, la surcharge le remet en
   « manger ».
4. Plus personne ne cueille, ne chasse ni ne transporte. Les baies restent dans les huttes des cueilleurs,
   où personne ne vient les chercher.
5. Les villageois changent de destination 11,5 fois par seconde et piétinent sur place, ce qui coûte en
   plus 21-25 ms par tick (JEU-M7).

**Aggravants**

- Sous 0,75 jour de vivres, un villageois part à chaque tick. L'exode s'arrête à 3 habitants
  (`population.ts:261`), mais la faim tue les 3 derniers.
- Une fois le village vide, rien ne le repeuple :
  - l'immigration exige 2 jours de vivres ;
  - aucun événement n'a lieu sous 6 habitants (`events.ts:191`).
- Les buissons de baies qui tombent à 0 meurent et ne repoussent jamais (`behaviour.ts:375`) : `nature.ts`
  ne fait repousser que les buissons vivants. On passe de 9 à 3 buissons en 36 minutes.

**Mesure** (script `sim/p14_famine.ts`)

| Satiété de départ | Baies cueillies en 15 min | Population finale |
|---|---|---|
| 60 | 631 | 10 |
| 31 | 0 | 0 |

En partie réelle (vallee-1, jours 14,5 à 16) : 88 départs et 45 morts de faim en 1,5 jour, puis
population 0 jusqu'au jour 36.

**Contradiction avec le design.** DESIGN.md §1 promet « aucun échec définitif ».

**Correction attendue**

1. Quand aucune source de nourriture n'existe, rendre la main à `pickTask` pendant un délai, pour que les
   cueilleurs cueillent et que les porteurs portent.
2. Permettre de manger directement dans la hutte de cueillette ou à l'atelier qui contient de la nourriture.
3. Un plancher, au choix :
   - une aide en vivres sous N habitants ;
   - une immigration autorisée sans condition sous N habitants ;
   - un exode plus lent.
4. Les buissons à 0 repoussent après un délai.
5. Tests :
   - « dépôts vides, tout le monde affamé ⇒ le village se rétablit » ;
   - « 3 ans de bot ⇒ population > 0 ».

### 4.2 La progression est murée — DAT-C2, DAT-C3, JEU-M1 (PROUVÉ)

**Tissu trop tôt**

- Le **marché** (ère 1, `buildings.ts:1160`, `cost: { planks: 16, cloth: 4 }`) et le **moulin à vent**
  (ère 2, `buildings.ts:955`, `cloth: 4`) coûtent du tissu. Le tissu n'est produit qu'à l'ère 3.
- Conséquences :
  - en ère 2 (« pain quotidien »), les 3 objectifs affichés (marché, pain, commerce) sont impossibles ;
  - le blé n'a aucun débouché : 4 186 blé, soit 89 % des dépôts ;
  - vallee-2 plafonne au rang 2 avec 208 habitants.

**Fer et outils en cercle**

- La **mine de fer** coûte 3 outils (`buildings.ts:631`). Les outils viennent de la forge, qui a besoin de
  lingots, qui ont besoin du minerai de la mine de fer.
- Sans commerce, ces 10 bâtiments ne sont jamais constructibles : mines de fer, d'or et profonde,
  exploitation forestière, scierie hydraulique, appontement, port, grande carrière, orfèvre, lampadaire.
- La seule issue est d'acheter du minerai au palier 2, qui demande « Routes marchandes » (ère 4,
  2 200 pièces).
- L'**exploitation forestière** est débloquée en ère 2, mais coûte des outils (`buildings.ts:386`) : elle
  n'est constructible qu'en ère 4.

**Pourquoi les tests ne l'ont pas vu.** Le test des ères (`tests/simulation.test.ts:67`) ne vérifie que les
recettes, pas les coûts de construction.

**Correction attendue**

1. Remplacer le tissu et les outils par planches et pierre dans ces 4 coûts.
2. Étendre le test des ères aux `cost`, avec le calcul de point fixe de
   `docs/audit/repro/data/audit.repro.ts`, à transformer en vrai test.

### 4.3 Pêcheurs et forestiers saturent le pathfinding — JEU-C1, JEU-C2 (PROUVÉ)

**Pêcheurs**

- Entre 61 et 79 % des bancs de poissons sont à plus de 3 cases d'une rive.
- Dans ce cas, `harvestStandPoint` (`villagers.ts:266-278`) renvoie la position du banc lui-même, dans
  l'eau.
- `findHarvestNode` (`villagers.ts:233`) ne vérifie pas qu'on peut atteindre ce point.
- Après abandon (`behaviour.ts:48/98`), `pickTask` redonne immédiatement le même banc.
- Chaque essai lance un A* à son plafond de 9 000 nœuds, 14 fois par tick, soit 126 000 nœuds par tick.
- Résultat : 9 poissons en 10 minutes au lieu d'environ 900, et un tick à 20-42 ms.

**Forestiers**

- `plantSapling` (`nature.ts:44-55`) plante sans distance minimale aux bâtiments, sans vérifier les
  passages et sans plafond de densité.
- Mesure sur the-rise :
  - 688 arbres en 1,4 jour ;
  - 10 bâtiments sans aucune case praticable autour, dont 9 coupés de l'hôtel de ville (5 entrepôts) ;
  - 7 villageois enfermés ;
  - un tick à 27,8 ms pour 39 habitants.

**Correction attendue**

1. Précalculer un « poste de pêche » accessible par banc, et ignorer les bancs qui n'en ont pas.
2. Mémoriser par ouvrier le dernier nœud raté.
3. Forestier : garder 2 cases libres autour des bâtiments et de leurs entrées, plafonner la densité, et ne
   jamais planter sur une case qui couperait une composante connexe.
4. En général (JEU-M8) :
   - précalculer les composantes connexes ;
   - mettre en cache les cibles impossibles ;
   - compter le budget par tick en nœuds explorés, pas en nombre de recherches.

### 4.4 Le joueur ne sait pas qu'il doit affecter les ouvriers — UI-C2, UI-M9 (PROUVÉ)

**Le problème.** L'affectation est manuelle (`world.assignWorker`), mais :

- l'objectif se valide dès que le bâtiment est construit, même sans ouvrier ;
- aucun message ne parle du bouton « Affecter » ;
- la page Village affiche « Aucun villageois disponible » alors que 10 sont libres, et conseille de
  « construire des ateliers » au lieu d'« affecter ».

**Mesure.** Un joueur naïf (camp, cueilleur, scierie, sans affecter personne) n'a plus de vivres au jour 4
et plus aucun habitant au jour 6, sans aucune explication à l'écran.

**Le départ est déjà tendu**

- On commence en alerte rouge : 10 habitants pour 9 lits, et 3 jours de vivres.
- Les 8 cabanes en ruine, réparables pour 7 rondins, ne sont signalées nulle part.
- L'écran Savoir met « Sentiers battus » en premier au lieu de « Registre et dîme ».
- La page Économie conseille une recherche alors qu'il n'y a pas encore d'université.

**Correction attendue**

1. Un objectif « Affectez deux bûcherons ».
2. Ouvrir la fiche du bâtiment à la fin du chantier, avec le bouton Affecter en évidence.
3. Corriger les deux textes de la page Village.
4. Une alerte forte sous un jour de vivres.
5. Un objectif « Relevez deux cabanes ».
6. Mettre « Registre et dîme » en avant.

*Question de design à trancher :* faut-il revenir à une affectation automatique par défaut, avec une
priorité manuelle possible ? DESIGN §4 se contredit encore sur ce point.

### 4.5 Les sauvegardes ne survivent ni aux mises à jour ni aux redémarrages — TEC-C3, SIM-M10, TEC-M5, TEC-M6 (PROUVÉ)

**Pas de migration** (`save.ts:134`, `:315-325`, `main.ts:43-53`, `game.ts:452,563`)

- Une version différente fait renvoyer `null` à `readSave`. Une erreur de lecture ne produit qu'un
  `console.warn`.
- Une partie neuve démarre alors, et écrase l'ancienne sauvegarde 120 s plus tard ou dès le passage en
  arrière-plan.
- `SAVE_VERSION` est passé de 3 à 8 en deux jours : 5 effacements. Les clés `therise.save.v3` à `v7`
  traînent encore dans le stockage.
- Le bouton « Charger » remplace la partie sans confirmation.

**Collision d'identifiants**

- `let nextNaturalId = 1_000_000` est une variable de module (`nature.ts:6`), jamais sauvegardée.
- Après un redémarrage, les nouveaux arbres et bêtes reprennent des identifiants déjà pris.
- Mesure : 80 collisions et 24 « murs invisibles » en un jour de jeu.
- Même défaut, sans effet visible aujourd'hui : `nextContractId` (`economy.ts:13`), `nextJobId` et
  `nextEventId` (`world.ts:212-213`).

**Coût de la sauvegarde.** `serialize` régénère toute la vallée (`save.ts:69`, `new Simulation(gen)`) :
~100 ms sur PC, probablement 300 à 600 ms sur téléphone, toutes les 2 minutes. Au passage en
arrière-plan, la sauvegarde est même faite deux fois.

**Fragilité.** La sauvegarde suppose que la vallée se régénère à l'identique depuis la graine. C'est déjà
cassé deux fois (`849872b`, `00a8b13`) sans que `SAVE_VERSION` soit monté, et aucun test ne protège ce
point.

**Correction attendue**

1. Chaîne de migrations `vN → vN+1`.
2. Copie de secours avant chaque écriture.
3. Dialogue en cas d'échec de lecture, et pas d'autosave tant que le problème n'est pas réglé.
4. Compteurs d'identifiants portés par `World` et sauvegardés.
5. État d'origine des nœuds mémorisé une fois au démarrage.
6. Test d'empreinte de la génération pour quelques graines.
7. Sauvegarde de référence figée dans `tests/fixtures/`, rechargée par un test.

### 4.6 Le rendu n'a pas les couleurs voulues — REN-M1, REN-C1 (PROUVÉ)

**Double linéarisation**

- `palette.ts:24` : `new Color(hex).convertSRGBToLinear()`. `convertSRGBToLinear` apparaît 116 fois au
  total dans `src/`.
- En three r169, `ColorManagement` est actif par défaut : `new Color('#hex')` convertit **déjà** en
  linéaire. La conversion est donc faite deux fois.
- Exemple : l'herbe `#6d9e48` s'affiche `#275711`.

**Eau noire.** Le shader personnalisé de l'eau (`water.ts:57`) n'applique ni conversion sRGB, ni tone
mapping, ni exposition, ni brouillard. Mesure en plein jour : RGB (1,11,22) au lieu d'environ (45,100,128).

**Correction attendue**

1. Retirer toutes les conversions manuelles.
2. Inclure dans le shader de l'eau les chunks `fog`, `tonemapping` et `colorspace` de three.
3. **Puis réajuster exposition et lumières**, qui ont sans doute été réglées pour compenser.

À faire **avant** tout autre réglage visuel, et à valider sur le S25.

### 4.7 L'APK ne peut pas être publié — TEC-C1, C2, M2, M3 (PROUVÉ, sauf C2 SUSPECTÉ fort)

- **Release non signée.** Sur un tag `v*`, la CI joint `app-debug.apk` et `app-release-unsigned.apk`
  (`build.gradle:19-24`, pas de `signingConfig`). Le second ne s'installe nulle part.
- **Clé de debug différente à chaque compilation** (C2, suspecté fort). Chaque exécution de CI génère un
  `debug.keystore` neuf. Un testeur ne peut pas faire de mise à jour : il doit désinstaller, et perd son
  village.
- **SDK trop ancien.** `targetSdk 34` (`variables.gradle`), alors que le Play Store exige au moins 35, et
  sans doute 36 depuis août 2026 (à vérifier dans la console). Capacitor 6 doit passer en 7 puis en 8 ou
  plus.
- **Aucun artefact publiable.** Pas d'AAB, et `versionCode 1` / `versionName "1.0"` sont en dur.

---

## 5. Inventaire complet par domaine

Le détail, les extraits de code et les preuves de chaque ligne sont dans le rapport de l'agent concerné.
« Repro » donne le script, à lancer avec `node docs/audit/repro/run.mjs <script>` ; les scripts `ui/` et
`render/` sont du Playwright, à lancer autrement (voir section 9).

### 5.1 Simulation — `src/sim/` (détail : `audit/detail/1-simulation.md`)

| Id | Grav. | Constat | Où | Statut | Repro |
|---|---|---|---|---|---|
| SIM-C1 | C | Famine irrécupérable : boucle manger → flâner, plus personne ne travaille (voir §4.1) | `behaviour.ts:54-58, 680-690` | PROUVÉ | `sim/p14_famine.ts` |
| SIM-M1 | M | La production part au néant quand aucun dépôt n'a de place ou n'accepte le bien ; le retour d'`addToStock` est ignoré | `behaviour.ts:573-582` ; retour ignoré l. 400, 517, 596 | PROUVÉ (150 rondins perdus en 5 min) | `sim/p7_void.ts` |
| SIM-M2 | M | Démolir un entrepôt détruit son contenu : le remboursement retombe dans le dépôt démoli (cache `globalStores`) | `world.ts:530-547` | PROUVÉ (51 baies et 45 pains perdus, 300 places libres ailleurs) | `sim/p11_demolish.ts` |
| SIM-M3 | M | Le tableau de transport republie la même charge sans fin : les clés contiennent `-1`, les tâches gardées ont des extrémités résolues | `logistics.ts:51-53, 99, 133, 193` | PROUVÉ (9 tâches pour 20 rondins, 280 trajets à vide en 2 min) | `sim/p3_dupjobs.ts` |
| SIM-M4 | M | Une tâche interrompue (faim, (dés)affectation, démolition, amélioration, incendie) garde la charge puis l'écrase ; aucune fonction d'annulation commune | `clearTask` ; `events.ts:171` ; `world.ts` (assign, remove, demolish, finishUpgrade) | PROUVÉ (24 rondins perdus ; 5 rondins devenus 5 baies) | `sim/p1_hunger_drop.ts`, `sim/p2_assign.ts` |
| SIM-M5 | M | Réservation éternelle : une tâche réservée par un villageois réaffecté n'est jamais libérée, et un marché ne reçoit plus jamais de pain | `logistics.ts:51` | PROUVÉ | `sim/p10_stale.ts` |
| SIM-M6 | M | Un incendie maîtrisé licencie l'équipe pour toujours : le bâtiment en feu n'est pas `active`, donc ses ouvriers sont renvoyés, sans réaffectation automatique ni épingle | `population.ts:33-46` | PROUVÉ | `sim/p4_fire.ts` |
| SIM-M7 = DAT-C1 = JEU-M4 | C | Une amélioration par changement de bâtiment débite l'or deux fois ; si l'or manque à la fin, bâtiment, stock, matériaux et ouvriers sont perdus | `world.ts:662-714` (`finishUpgrade` → `place()` → l. 438) | PROUVÉ | `sim/p9_upgrade.ts`, `data/upgrade.repro.ts` |
| SIM-M8 = DAT-M2 | M | La taverne ne reçoit jamais de bière (pas de recette, aucune règle de livraison) : 0 revenu | `population.ts:103-115` ; `recipes.ts:40-52` | PROUVÉ | `sim/p20_tavern.ts` |
| SIM-M9 | M | Coût du tick proportionnel à chantiers × villageois : `findSiteJob`, `countBuildersOn`, `builderCarriersFor` | `behaviour.ts:219-261` | PROUVÉ (0,35 → 3,63 ms avec 80 chantiers ; 62 % du profil) | `sim/p8_perf.ts` |
| SIM-M10 = TEC-M1 | M | Collision d'identifiants de nœuds après rechargement (compteur de module jamais sauvegardé) ; même défaut pour contrats, jobs, événements | `nature.ts:6, 57, 107` ; `economy.ts:13` ; `world.ts:212-213` | PROUVÉ | `sim/p17a_save.ts` puis `sim/p17b_load.ts` ; `play/saveA.ts` puis `play/loadB.ts` |
| SIM-M11 | M | Améliorer une demeure rend ses habitants malheureux : le surpeuplement est calculé sur la capacité de base | `villagers.ts:341` | PROUVÉ (bonheur 70,5 → 49,7) | `sim/p18_manor.ts` |
| SIM-M12 = DAT-M4 | M | Le charbon de mine ne remplace pas le charbon de bois : les 5 ateliers à combustible n'acceptent que `charcoal` (contredit DESIGN §3) | `data/buildings.ts:850, 868, 944, 980, 1147` | PROUVÉ | — |
| SIM-m1 | m | Préférence pour le marché pondérée sur l'axe Y seulement (précédence d'opérateurs) : mauvais garde-manger dans 43 cas sur 351 | `behaviour.ts:737` | PROUVÉ | `sim/p6_food.ts` |
| SIM-m2 = DAT-M5 | M | Chandelles jamais consommées : une seule donne ×1,35 de vitesse d'étude à vie ; la chapelle n'en tire rien malgré sa description | `research.ts:40` ; `buildings.ts:1225` | PROUVÉ | `sim/p15_candles.ts` |
| SIM-m3 | m | Les animaux bougent sans être réindexés dans `nodeGrid` (29 à 36 sur 46 dans la mauvaise cellule), et `killNode` laisse le cadavre dans la grille (piège listé dans CLAUDE.md) | `nature.ts`, `fauna` | PROUVÉ | `sim/p5_animals.ts` |
| SIM-m4 | m | `availableWorkers` ne filtre pas `canWork` : un villageois trop âgé est affecté puis renvoyé à chaque clic | `population.ts` / `world.ts` | PROUVÉ | `sim/p13_elder.ts` |
| SIM-m5 | m | Énergie créditée deux fois : les adultes dorment 5,6 s par nuit, et l'énergie n'a aucun effet de jeu | `behaviour.ts` | PROUVÉ | `sim/p12_sleep.ts` |
| SIM-m6 | m | Bonheur des services pris à la position courante et non au foyer (52,5 contre 45,8 pour le même habitant ; contredit DESIGN §7 bis) | `villagers.ts` | PROUVÉ | — |
| SIM-m7 | m | `orderSell` vend sur un cache de stock périmé et ignore le retour de `takeFromStock` (25 pains fantômes payés) ; même schéma dans `startUpgrade` et la route pavée | `economy.ts` | PROUVÉ | `sim/p16_sell.ts` |
| SIM-m8 | m | La fièvre peut tuer seule, et la mort est étiquetée « vieillesse » | `population.ts:188-190` | Lecture | — |
| SIM-m9 | m | Démographie non remise à l'échelle de la journée de 720 s (~1,6 jour par enfant au lieu de 8) ; la fenêtre de fécondité (18-42 jours) chevauche la vieillesse (26) | `population.ts` | Calcul | — |
| SIM-m10 | m | Divers : `foodDays` ignore le ×1,25 de l'hiver ; biens fractionnaires perdus au `floor` ; troupeau décoratif ; bâtiments franchissables ; soupape à 80 % au niveau III | voir détail | Mixte | — |
| SIM-m13 | m | Tas binaire de l'A* : la clé d'une entrée est écrasée à la réinsertion, d'où des chemins sous-optimaux | `pathfinding.ts:20-21` | SUSPECTÉ | — |

### 5.2 Données, équilibrage, progression (détail : `audit/detail/2-donnees-equilibrage.md`)

Le rapport détaillé contient aussi :

- le **tableau de la chaîne de production** : pour chaque bâtiment, l'ère de déblocage et l'ère où il
  devient réellement constructible ;
- l'**arbre de recherche** complet ;
- les rendements des niveaux I, II et III.

| Id | Grav. | Constat | Où | Statut |
|---|---|---|---|---|
| DAT-C1 | C | Double débit d'or des améliorations (voir SIM-M7) | `world.ts:667, 709 → 438` | PROUVÉ |
| DAT-C2 | C | Marché (ère 1) et moulin (ère 2) coûtent du tissu, produit à l'ère 3 ; exploitation forestière (ère 2) coûte des outils, disponibles à l'ère 4 | `buildings.ts:1160, 955, 386` | PROUVÉ |
| DAT-C3 | C | Cycle fer ↔ outils : 10 bâtiments jamais constructibles sans commerce de palier 2 | `buildings.ts:631` | PROUVÉ |
| DAT-M1 | M | Palier commercial 4 inatteignable : aucune étude ne donne `trade_tier` 4. Kharel et Thulmark sont verrouillés à vie, lingots et cuir n'ont aucun acheteur (les tests forcent `tradeTier = 4`) | `research.ts:390, 539, 702` | PROUVÉ |
| DAT-M2 | M | Taverne sans bière (voir SIM-M8) | | PROUVÉ |
| DAT-M3 | M | « Assolement triennal » (4 620 pièces) sans effet : `gather_yield` ne touche que la cueillette, or les champs sont des recettes | `research.ts:726` ; `behaviour.ts:512` | PROUVÉ |
| DAT-M4 | M | Charbon de mine inutilisable (voir SIM-M12) | | PROUVÉ |
| DAT-M5 | M | Chandelles jamais consommées (voir SIM-m2) | | PROUVÉ |
| DAT-M6 | M | Bâtiments bloqués au niveau I selon l'emplacement : un bâtiment avec `upgradesTo` ne monte jamais de niveau sur place. Aucune scierie améliorable sur 48 posées à l'intérieur des terres ; la mine profonde exige un filon de charbon sous l'emprise (7 refus sur 25) | `levels.ts:227` ; `buildings.ts:674` | PROUVÉ |
| DAT-M7 | M | L'arrondi par lot annule des niveaux. Le II n'apporte rien à la fonderie, l'orfèvre et la menuiserie (1 → 1) ; le III ne fait pas mieux que le II pour 8 ateliers (2 → 3 → 3). Piste : cumuler la fraction de production par bâtiment | `behaviour.ts:512` | PROUVÉ |
| DAT-M8 | M | Textes contredits par les données. Les outils « accélèrent les récolteurs » (aucun code ne lit le stock) ; les bottes rendraient « plus rapide » (confort seulement) ; scierie hydraulique « ×2 » au lieu de ×1,33 ; mine profonde « ×2 » au lieu de ×1 pour le charbon ; textes de conservation sans péremption existante | `goods.ts:180, 234` ; `objectives.ts:162` ; `buildings.ts:685, 818` | PROUVÉ |
| DAT-M9 | M | L'impôt ne finance quasiment rien. Ères 4 et 5 : 89 460 pièces, soit ~50 h d'impôt à 120 habitants. Une boucherie sur gibier acheté rapporte 30 à 40 fois l'impôt, et l'ère 4 coûte 4,5 fois l'ère 3 | `economy.ts:228` ; `data/research.ts` | SUSPECTÉ |
| DAT-m1 | m | DESIGN.md périmé (voir section 6) | | PROUVÉ |
| DAT-m2 | m | Chiffres d'équilibrage en dur dans `src/sim/` (levels, economy, events, population, world:1121-1150, tilemap, logistics, nature, research), contre la règle 2 de CLAUDE.md | | PROUVÉ |
| DAT-m3 | m | La « famille sur les routes » arrive avec des adultes de 22 à 38 jours (75 % déjà vieux) et des « enfants » à 73 % adultes | `events.ts:281, 284` | PROUVÉ |
| DAT-m4 | m | Les ruines ne sont jamais des chaumières : 97 sur 97 sont des cabanes | `simulation.ts:324` | PROUVÉ |
| DAT-m5 | m | `craft_yield` et `research_rate` ne servent à aucune étude ; 3 études affichent une pastille d'effet vide (dont « Registre et dîme ») | `panels.ts:666, 699` | PROUVÉ |
| DAT-m6 | m | Objectifs : l'aide de `pop60` annonce des conditions non vérifiées (bonheur, services) ; `jewel` dit « Vendre » mais compte le stock. Le code a 18 objectifs, la ROADMAP en annonce 17 | `objectives.ts` | PROUVÉ |
| DAT-m7 | m | Des dépôts acceptent des biens qui ne servent à rien sur place | `data/buildings.ts` | PROUVÉ |
| DAT-m8 | m | « Récolte exceptionnelle » se déclenche sans champ, et s'applique aussi aux pâturages | `events.ts` | PROUVÉ |
| DAT-m9 | m | Cinq études ne débloquent rien de visible, contre DESIGN §1 | `data/research.ts` | PROUVÉ |
| DAT-m10 | m | Couleur du blé invalide : `'#d8b martian'`, corrigée seulement à l'exécution | `data/goods.ts` | PROUVÉ |
| DAT-m11 | m | La chaîne du pain rapporte moins par unité de travail que les baies | | SUSPECTÉ |
| DAT-m12 | m | La relation commerciale monte de +2,5 par contrat, même pour une seule unité (achats unitaires en rafale) | `economy.ts` | SUSPECTÉ |
| DAT-m13 | m | La route pavée se pose sans vérifier qu'il reste de la pierre | | SUSPECTÉ |
| DAT-m14 | m | Monter un service de niveau sans ajouter d'employé baisse son effet | | SUSPECTÉ |

### 5.3 Parties jouées (détail : `audit/detail/3-parties-jouees.md`)

Le rapport contient les séries temporelles par graine : population, vivres, bonheur, or, dépôts, ateliers
à l'arrêt et pourquoi.

| Id | Grav. | Constat | Où | Statut | Repro |
|---|---|---|---|---|---|
| JEU-C1 | C | Pêcheurs sur bancs inaccessibles : production ≈ 0, tick ×100 (voir §4.3) | `villagers.ts:233, 266-278` ; `behaviour.ts:48, 98` | PROUVÉ | `play/shoals.ts`, `play/repro2.ts` |
| JEU-C2 | C | Les forestiers emmurent le village (voir §4.3) | `nature.ts:44-55` | PROUVÉ | `play/repro.ts`, `play/pathdbg.ts` |
| JEU-C3 | C | Mort définitive du village : pas de plancher, pas de repeuplement (voir §4.1) | `population.ts:261` ; `events.ts:191` | PROUVÉ | `play/famine.ts` |
| JEU-M1 | M | Tissu et outils trop tôt (voir DAT-C2) : 89 % des dépôts remplis de blé | | PROUVÉ | `play/run.ts` |
| JEU-M2 | M | Les buissons de baies épuisés meurent et ne repoussent jamais (9 → 3 en 36 min) ; 22 à 86 déménagements de cueilleurs par partie | `behaviour.ts:375` ; `nature.ts` | PROUVÉ | `play/run.ts` |
| JEU-M3 | M | Blocage du bois au départ : camp épuisé au jour 0,5, la scierie transforme tout (0 rondin, 187 planches), impossible de reposer un camp, famine au jour 5. **Exploit :** poser un chantier sur des arbres puis l'annuler rapporte du bois gratuit (+97 rondins en 30 cycles) | `world.ts` (pose et annulation), scierie | PROUVÉ | `play/repro.ts` |
| JEU-M4 | C | Amélioration double débit et destruction (voir SIM-M7) | | PROUVÉ | |
| JEU-M5 | M | Rechargement dans un nouveau processus : 80 collisions et 24 murs invisibles en 1 jour (voir SIM-M10) | | PROUVÉ | `play/saveA.ts` puis `play/loadB.ts` |
| JEU-M6 | M | Dépôts saturés de biens sans débouché (the-rise pleine à 100 % du jour 10 au jour 28 : pierre, plumes, baies jamais mangées). Combiné à SIM-M1, la production est détruite | | Saturation PROUVÉE, pertes SUSPECTÉES | `play/run.ts` |
| JEU-M7 | M | En famine, les villageois changent de destination à chaque tick (11,5 fois par seconde) ; coût 21-25 ms par tick | `behaviour.ts` | PROUVÉ | `play/famine.ts` |
| JEU-M8 | M | Le pathfinding n'est plafonné que par recherche : flâneries et sommeil vers une case inaccessible relancent l'A* en boucle | `pathfinding.ts:81` | PROUVÉ | `play/pathdbg.ts` |
| JEU-M9 | M | On peut bâtir dans une poche inaccessible : `hasAccess` ne regarde que les cases voisines | `world.ts:1045` | PROUVÉ | `play/pathdbg.ts` |
| JEU-m1 | m | Les incendies se propagent librement dans un village vide (42 bâtiments perdus, dont l'hôtel de ville) | `events.ts` | PROUVÉ | |
| JEU-m2 | m | État du RNG non sauvegardé, et `deserialize` exécute un tick | `save.ts` ; `core/rng.ts:66-74` | PROUVÉ | `play/fork.ts` |
| JEU-m3 | m | `updateNature` parcourt tous les nœuds à chaque tick | `nature.ts` | PROUVÉ | |

**Coût du tick mesuré**

| Situation | Coût |
|---|---|
| `scripts/stress.mjs` (403 habitants, **aucun ouvrier affecté** : ce test est trompeur) | 0,30 ms |
| Cité de 400 habitants réellement affectés | 0,9-1,6 ms en moyenne, pics de 10-23 ms |
| Avec forestiers ou pêcheurs près d'un lac | 20-42 ms |

`stress.mjs` doit être corrigé pour affecter les ouvriers, sinon il ne mesure rien d'utile.

### 5.4 Rendu, audio, perfs graphiques (détail : `audit/detail/4-rendu-audio-perf.md`)

Les mesures ont été faites sous SwiftShader (rendu logiciel), sur la cité de `stress.mjs` : 253 bâtiments,
410 habitants.

**Appels de dessin réels**

| Distance caméra | Avec ombres | Sans ombres |
|---|---|---|
| 20 | 367 | 80 |
| 40 | 426 | 136 |
| 105 (zoom max) | 625 | 307 |

`renderer.info` ignore la passe d'ombre : `stress.mjs` sous-estime donc d'environ 2×.

**Géométrie et coût par image**

- Props : 973 000 sommets non indexés. La géométrie de la scène occupe 42 Mo, dont 31,7 Mo de props.
- `renderer.update` prend 6,3 ms par image, dont 4,1 ms pour reconstruire les props.

| Id | Grav. | Constat | Où | Statut |
|---|---|---|---|---|
| REN-C1 | C | Eau noire en plein jour (voir §4.6) ; lignes d'écume parfaitement droites | `render/water.ts:54, 57` | PROUVÉ |
| REN-M1 | M | Toutes les couleurs linéarisées deux fois (voir §4.6) | `render/palette.ts:24` (116 occurrences dans `src/`) | PROUVÉ |
| REN-M2 | M | Un appel de dessin par bâtiment, doublé par la passe d'ombre. Villageois, faune, pins et particules ont `frustumCulled=false` et sont aussi dessinés dans la passe d'ombre. Piste : `InstancedMesh`/`BatchedMesh` par clé de cache, ombres mises à jour à la demande | `render/buildingRenderer.ts:103-121` | PROUVÉ |
| REN-M3 | M | Props reconstruits en permanence : chaque arbre abattu ou planté reconstruit tout un chunk (5,15 ms pour un chunk dense) | `render/props.ts:69-117` | PROUVÉ |
| REN-M4 | M | Ombres 2048 en PCFSoft recalculées à chaque image, aucun plafond de FPS. Impact sur un écran 120 Hz (chauffe, batterie) à mesurer sur le S25 | `render/renderer.ts:40, 133` ; `game.ts:416-426` | Config PROUVÉE, impact SUSPECTÉ |
| REN-M5 | M | En sourdine, le contexte audio reste `running` (6 sources en boucle calculées) ; `pageshow`/`resume` le relancent même en sourdine | `render/audio.ts:157-173` ; `game.ts:575-579` | PROUVÉ |
| REN-M6 = UI-M2 | M | Nouvelle partie ou Charger : les écouteurs s'empilent (Espace ne met plus en pause dès la 1re fois), et le GPU n'est pas libéré (sur 3 parties : framebuffers 4/0, textures 20/0, buffers vivants 202 → 330) | `game.ts:124-127, 403` ; `GameRenderer.dispose()` | PROUVÉ |
| REN-M7 | M | Accessoires enterrés dans les murs : cabane (`buildings.ts:111-112`), tonneaux de la chaumière II (`:118`), forestier (`:179`). Cheminées flottantes : `addChimney` (`:1427`) démarre à y=0,8, donc boulangerie (`:393`), fonderie (`:345`) et chandelier (`:507`) ont une colonne dans la cour | `render/buildings.ts` | PROUVÉ |
| REN-m1 | m | z-fighting des poteaux d'angle | `render/buildings.ts:722, 795` | PROUVÉ |
| REN-m2 | m | Fumée en carrés opaques non éclairés, blancs et lumineux la nuit | `render/effects.ts:191` | PROUVÉ |
| REN-m3 | m | Halos de fenêtre orientés sans tenir compte de la rotation du bâtiment | `render/buildingRenderer.ts:177` | PROUVÉ |
| REN-m4 | m | Buffers du terrain jamais supprimés (18 créés pour 0 supprimé à chaque saison) | `render/terrain.ts:195-197` | PROUVÉ |
| REN-m5 | m | Croissance des arbres non répercutée à l'écran : aucun `nodeChanges` émis | `sim/nature.ts:15-17` | PROUVÉ |
| REN-m6 | m | Bascule de saison par vagues de chunks : 38 images ralenties en moyenne de 5,8 ms, pic à 13,3 ms | `render/renderer.ts:209-232` | PROUVÉ |
| REN-m7 | m | Soleil à pleine intensité sous l'orage (ombres dures sous la pluie) | `render/renderer.ts:301` | PROUVÉ |
| REN-m8 | m | Taille des gouttes de pluie (`gl_PointSize`) ignorant le pixel ratio | `render/effects.ts:48` | PROUVÉ |
| REN-m9 | m | Allocations à chaque image : `spawnTimers` jamais purgé (`effects.ts:188`) ; `Color.set('#…')` par villageois (13,4 ms CPU/s à 410 habitants, `villagerRenderer.ts:105`) ; `Set` alloué dans `sync()` | | PROUVÉ |
| REN-m10 | m | Pins : les 90 premiers de la liste au lieu des plus proches ; délavés la nuit | `render/markers.ts:47` | PROUVÉ |
| REN-m11 | m | Animaux immobiles tous orientés pareil | `render/fauna.ts:48` | PROUVÉ |
| REN-m12 | m | Antialiasing figé à la création : passer de high à low en jeu le laisse coupé | `render/renderer.ts:123` | PROUVÉ |
| REN-m13 | m | Caméra : inertie dépendante de la fréquence des `pointermove` ; zoom pincé centré sur la cible et non entre les doigts ; pitch qui dérive pendant le pincement ; `getBoundingClientRect` à chaque mouvement | `render/camera.ts:156, 245-285` | PROUVÉ |
| REN-m14 | m | Audio : cloche au chargement d'une sauvegarde (`audio.ts:372`) ; `bird()`/`thunder()` contournent `MAX_VOICES` ; 4 `setTargetAtTime` par image (suspecté) | `render/audio.ts` | PROUVÉ |
| REN-m15 | m | Légère acné d'ombre sous les avant-toits | | PROUVÉ |

### 5.5 Interface (détail : `audit/detail/5-interface.md`)

Testée en Chromium 412×915, tactile, DPR 2, puis en 360×780 et en paysage. La console ne montre aucune
erreur JS.

| Id | Grav. | Constat | Où | Statut |
|---|---|---|---|---|
| UI-C1 | C | Les panneaux ouverts sont reconstruits entièrement toutes les 0,5 s (`LIVE_SHEETS`) : le curseur d'impôt ne bouge pas au doigt ; 2 taps sur 8 perdus sur « Affecter » (le nouveau bouton reçoit `pointerup` sans `pointerdown`, `dom.ts:36-61`) ; 10,7 ms par reconstruction de la page Villageois à 410 habitants. Piste : construire une fois, ne mettre à jour que textes et barres, ne rien reconstruire sous le doigt | `ui/shell.ts:28-35, 213-231, 529-546` ; `ui/panels.ts:1596-1603` | PROUVÉ |
| UI-C2 | C | Rien n'apprend à affecter les ouvriers (voir §4.4) | `sim/objectives.ts` ; `ui/panels.ts:1445-1486` | PROUVÉ |
| UI-M1 | M | Les boutons grisés restent actifs au doigt : « Université requise » met l'étude en file sans université | `ui/panels.ts:657-661` ; `sim/research.ts:93-104` (`canQueueResearch`) | PROUVÉ |
| UI-M2 | M | Écouteurs `window` empilés à chaque chargement (voir REN-M6) : après 1 chargement, Espace ne met plus en pause ; après 2, il met en pause au lieu de reprendre | `game.ts:401-404` | PROUVÉ |
| UI-M3 | M | Raccourcis clavier actifs pendant la saisie du nom (« Bourg 2 rives b » devient « Bourg2rivesb », la vitesse passe à 2×, Bâtir s'ouvre) | `game.ts:126, 130-160` | PROUVÉ au clavier physique, SUSPECTÉ avec Gboard |
| UI-M4 | M | Toucher le sol avec une fiche villageois ouverte affiche « Ce villageois n'est plus parmi nous » | `game.ts:186-190` | PROUVÉ |
| UI-M5 | M | Cibles tactiles trop petites : vitesse 27×27, fermer 32×32, ×10/×40 40×26, onglets et puces 26-28 px, pastilles vitales 22 px de haut (minimum 44-48 px) | `ui/styles.css` | PROUVÉ |
| UI-M6 | M | La barre du haut déborde : l'or est coupé à 412 px et disparaît à 360 px ; ressources tronquées (« Rondi… ») | `ui/shell.ts`, `ui/styles.css` | PROUVÉ |
| UI-M7 | M | « Démolir », « Abandonner » et « Charger » agissent sans confirmation ; « Nouvelle vallée » utilise `window.confirm` natif. Piste : un dialogue DOM dans `dialog.ts` | `ui/panels.ts:504, 2027, 2287, 2295` | PROUVÉ |
| UI-M8 | M | Le dock est caché sous un panneau ouvert : changer d'onglet impose de fermer d'abord ; la poignée du panneau ne réagit pas au glissement | `ui/shell.ts` | PROUVÉ |
| UI-M9 | M | Départ en alerte rouge, ruines non signalées, ordre de Savoir, conseil de recherche sans université (voir §4.4) | | PROUVÉ |
| UI-M10 = TEC-M4 | M | Le bouton Retour d'Android n'est pas géré : il quitte le jeu au lieu de fermer une fiche. Piste : `@capacitor/app` et `App.addListener('backButton')` | — | PROUVÉ (absence du code) |
| UI-M11 | M | En plein écran, la WebView peut renvoyer 0 pour la zone de sécurité : la caméra du S25 tomberait sur les pastilles bonheur et or (le CSS se décale bien quand la valeur est fournie). **À vérifier sur l'appareil** | `MainActivity.java` | SUSPECTÉ |
| UI-M12 | M | Pastilles de couleur quasi identiques : Rondins, Planches et Pain (les 3 épinglées par défaut) ; Planches, Bière et Mobilier ; les biens presque blancs ; Charbon et Charbon de bois. La règle « une ressource = une pastille » ne tient pas. Piste : imposer un écart minimal de couleur (test automatique) | `data/goods.ts` | PROUVÉ |
| UI-m1 | m | Accords faux : « Université terminé », « Scierie terminé » | `behaviour.ts:669` ; `events.ts:125` ; `world.ts:691` | PROUVÉ |
| UI-m2 | m | Icône soleil à 22 h 20, en pleine nuit | horloge | PROUVÉ |
| UI-m3 | m | Âges « 5 ans » pendant l'« an 1 » (unités d'âge et de calendrier incohérentes) | | PROUVÉ |
| UI-m4 | m | Décimales à point (« 3.0 j ») à côté de « 0,75 jour » ; pluriels « (s) » ; unités mélangées (/min à l'hôtel de ville, /jour en page Économie) | | PROUVÉ |
| UI-m5 | m | Ressources et Bâtir ne se rafraîchissent pas tant qu'ils sont ouverts ; Ressources n'est pas en plein écran, contrairement à DESIGN | | PROUVÉ |
| UI-m6 | m | Onglets Villageois coupés (« Mala… ») ; nom affiché deux fois sur la fiche ; icône Renommer en forme de document | | PROUVÉ |
| UI-m7 | m | « Recherche manquante » sans dire laquelle ; puce « Rondins 12 » sans libellé ; texte de rendement affiché à tort sur l'entrepôt et l'hôtel de ville ; « Attendre N pièces » met en fait l'étude en file | | PROUVÉ |
| UI-m8 | m | Prix d'achat visible seulement au survol, donc jamais au doigt ; « Relation » non expliquée | page Commerce | PROUVÉ |
| UI-m9 | m | En paysage, le panneau recouvre l'horloge, la vitesse, le dock et les toasts. Bloquer le portrait ou adapter la mise en page | | PROUVÉ |
| UI-m10 | m | Échap dans un dialogue agit aussi derrière ; la carte peut rester affichée après un chargement ; TalkBack probablement inopérant (les boutons n'écoutent que les pointeurs) | | SUSPECTÉ |

### 5.6 Technique, Android, sauvegarde (détail : `audit/detail/6-technique-android-sauvegarde.md`)

| Id | Grav. | Constat | Où | Statut |
|---|---|---|---|---|
| TEC-C1 | C | Release non signée (voir §4.7) | `android/app/build.gradle:19-24` ; `.github/workflows/android.yml:81-84, 103-108` | PROUVÉ |
| TEC-C2 | C | Clé de debug différente à chaque compilation de CI : impossible de mettre à jour sans désinstaller | `android.yml` (cache `~/.gradle` seulement) | SUSPECTÉ fort |
| TEC-C3 | C | Sauvegarde écrasée en silence, aucune migration (voir §4.5) | `sim/save.ts:134, 315-325` ; `main.ts:43-53` ; `game.ts:452-456, 563-574` ; `ui/panels.ts:2288-2290` | PROUVÉ |
| TEC-M1 | M | Collision d'identifiants (voir SIM-M10) | | PROUVÉ |
| TEC-M2 | M | `targetSdk` 34 et `minSdk` 22 (`android/variables.gradle:2-4`), AGP et Gradle 8.2.1 : refusé par le Play Store. Migrer Capacitor 6 → 7 → 8 ou plus (`npx cap migrate`). Dernières versions : core et android 9.2.0, cli 8.7.1, preferences 9.0.2 | `android/variables.gradle` | PROUVÉ |
| TEC-M3 | M | Pas d'AAB ; `versionCode 1` / `versionName "1.0"` en dur, alors que `package.json` est en 0.1.0 | `android/app/build.gradle:10-11` | PROUVÉ |
| TEC-M4 | M | Bouton retour non géré (voir UI-M10) | | PROUVÉ |
| TEC-M5 | M | Chaque sauvegarde régénère toute la vallée : ~100 ms sur PC, 300-600 ms estimés sur mobile, toutes les 2 min et deux fois au passage en arrière-plan | `sim/save.ts:69` | PROUVÉ (ampleur mobile SUSPECTÉE) |
| TEC-M6 | M | Toute modification de `worldgen.ts` casse les sauvegardes en silence (déjà arrivé en `849872b` et `00a8b13`) ; aucun test d'empreinte | `sim/worldgen.ts` | PROUVÉ |
| TEC-M7 | M | Le manifeste déclare OpenGL ES 2 (`glEsVersion 0x00020000`), alors que three r169 exige WebGL2 (ES 3) ; pas d'écran d'erreur en français si WebGL échoue | `AndroidManifest.xml:45` | PROUVÉ |
| TEC-m1 | m | Commentaire « Bumped to 6 » alors que la version est 8 ; `wetness`, `tickCount` et les compteurs de revenus non sauvegardés ; `layoutVersion` repart à 1 alors que `entranceVersion` est sauvé ; un id de bâtiment démoli peut être réutilisé ; `output` et `entrance` sérialisés pour rien | `sim/save.ts:14` | PROUVÉ |
| TEC-m2 | m | `sim/save.ts` importe `@capacitor/preferences` et `localStorage` (la couche sim touche la plateforme) → créer `src/platform/` ; réglages en `localStorage` mais partie en Preferences ; qualité graphique non persistée | `sim/save.ts:272, 292` | PROUVÉ |
| TEC-m3 | m | Code mort : `clearSave`, `availableResearch` (`research.ts:192`), `inputGoods` (`logistics.ts:14`), `GameApi.hasSave`, événement `'wolves'` jamais implémenté (`types.ts:281`), config `SplashScreen` sans le plugin (`capacitor.config.ts:17-22`), classpath `google-services` et bloc Firebase, `ExampleInstrumentedTest.java:24` qui vérifie le mauvais nom de paquet | | PROUVÉ |
| TEC-m4 | m | `@capacitor/core` et `@capacitor/preferences` en `devDependencies` alors qu'ils sont embarqués ; `npm audit` : 14 vulnérabilités (4 critiques), toutes dans les outils de dev, rien dans l'APK ; versions dépassées (three 0.169 contre 0.187, vite 5 contre 8, vitest 2 contre 5) | `package.json` | PROUVÉ |
| TEC-m5 | m | CI : compile toutes les branches sans lancer les tests ; manque `permissions: contents: write` pour publier une release ; `webContentsDebuggingEnabled` faux même en debug (empêche `chrome://inspect`) ; `FLAG_KEEP_SCREEN_ON` actif même en pause ; `windowTranslucent*` déprécié | `android.yml` ; `MainActivity.java` ; `capacitor.config.ts` | PROUVÉ |
| TEC-m6 | m | Les scripts `scripts/*.mjs` figent un chemin Chromium (`chromium-1194`) : ils échouent hors de l'ancien environnement sans `CHROME_PATH` | `scripts/*.mjs` | PROUVÉ |
| TEC-m7 | m | `chunkSizeWarningLimit: 2000` masque l'avertissement de taille ; `noUncheckedIndexedAccess` absent du `tsconfig` | `vite.config.ts` ; `tsconfig.json` | PROUVÉ |
| TEC-m8 | m | Fichiers géants : `ui/panels.ts` (2 307 lignes, `renderBuilding` ~420 lignes) → `ui/sheets/*.ts` ; `render/buildings.ts` (1 892) → cache, archétypes, détails, ruines, niveaux, props ; `sim/world.ts` (1 184) → extraire placement, ruines, stockage | | PROUVÉ |
| TEC-m9 | m | Couverture : `render` 7 % ; `ui`, `game.ts` et `main.ts` 0 % ; `research` 62 % ; `nature` 66 % (forestier non couvert) ; `logistics` 70 % ; `save.ts` 73 % (adaptateur de stockage jamais testé). Scénarios absents : rechargement dans un contexte neuf, sauvegarde corrompue, migration, stabilité de la génération, partie longue | | PROUVÉ |

### Ce qui manque pour publier sur le Play Store

`store/` ne contient que `icon-512.png`. Il manque :

- [ ] un AAB signé, avec Play App Signing activé ;
- [ ] un `versionCode` qui augmente à chaque version (dérivé du tag ou du numéro d'exécution CI) ;
- [ ] une cible SDK 35 ou 36 (vérifier l'exigence en vigueur dans la Play Console) ;
- [ ] le graphique de présentation 1024×500 ;
- [ ] au moins 2 captures d'écran (téléphone) ;
- [ ] une description courte (80 caractères max) et une description complète, en français ;
- [ ] l'URL d'une politique de confidentialité et le formulaire Data safety. Le jeu est hors ligne : retirer
  la permission `INTERNET` si elle ne sert pas ;
- [ ] la classification IARC, la catégorie et le public cible ;
- [ ] pour un compte développeur personnel récent : un test fermé avec 12 testeurs pendant 14 jours avant la
  production.

---

## 6. Documentation désynchronisée du code

À corriger dans le lot 9. **Avant de toucher l'équilibrage, il faut décider quelle source fait foi** :
DESIGN.md (l'intention) ou le code (l'état réel). Pour le rythme, le code a visiblement été réglé après
coup. Mettre DESIGN.md à jour, sauf décision contraire.

| Sujet | DESIGN / README / ROADMAP | Code |
|---|---|---|
| Durée d'un jour | 120 s (DESIGN §6) | `DAY_SECONDS = 720` (`clock.ts:12`) |
| Saison / année | 6 jours / 24 jours | `DAYS_PER_SEASON = 3`, soit une année de 12 jours (2 h 24 de jeu) |
| Affectation des métiers | « attribuée automatiquement selon la priorité » (DESIGN §4, qui se contredit plus loin) | Manuelle |
| Porteurs | 25 % des adultes au maximum (DESIGN §10) | Quota supprimé |
| Bourse de fondation | 150 | 140 (`simulation.ts:234`) |
| Camp de bûcherons | 7 rondins pour 15 unités de travail | 12 pour 26 |
| Natalité | environ 8 jours par enfant | environ 1,6 jour (non remise à l'échelle des 720 s) |
| Marché | « stocke un jour de pain » | environ 0,3 jour |
| Familles d'amélioration | « sept familles » (§3) | 8 dans le tableau, plus d'autres dans le code |
| Combustible | la mine fournit le combustible plus tard (§3) | Les recettes n'acceptent que le charbon de bois |
| Recherche (README) | « les points tombent tout seuls… Maison des érudits » | Aucune recherche sans université dotée d'érudits ; le bâtiment s'appelle « Université » |
| Suivre un villageois (README) | « Toucher un villageois : le suivre » | Pas de suivi caméra, seulement un marqueur et un recentrage ponctuel |
| Release (README) | « un tag publie une release avec l'APK » | APK debug + APK non signé |
| Perfs (README) | 1,1 ms par tick | Les commits annoncent 0,73 puis 0,41 ms ; mesure réelle 0,9-1,6 ms avec ouvriers affectés |
| Objectifs (ROADMAP) | 17 | 18 |
| Tableau des événements (DESIGN §7) | Un paragraphe inséré au milieu casse l'affichage Markdown | — |
| CLAUDE.md, scripts | « `node scripts/screenshot.mjs …` » | Échoue sans `CHROME_PATH` (TEC-m6) |

---

## 7. Plan de reprise, lot par lot

**Principes**

- Un lot = un ensemble cohérent, testable seul.
- Chaque correction de bug **commence par transformer le script de repro en test** dans `tests/`. Le test
  doit échouer avant la correction et passer après.
- Ne pas monter `SAVE_VERSION` sans migration une fois le lot 1 fait.
- Relancer `npm run typecheck && npm test` après chaque lot, et `scripts/stress.mjs` après les lots qui
  touchent la simulation.
- Committer localement à chaque lot. Pousser sur GitHub seulement quand c'est utile (sauvegarde, CI pour la
  release), plus à chaque modification.

### Lot 0 — Mise en place locale

Voir la section 8. Résultat attendu :

- `npm test` vert sur le PC ;
- un APK debug compilé en local et installé sur le S25 ;
- `chrome://inspect` qui voit la WebView.

### Lot 1 — Les sauvegardes ne se perdent plus

*Pourquoi en premier :* chaque lot suivant risque de changer le format. Sans migration, chaque essai sur le
téléphone effacerait la partie de test.

1. **TEC-C3.**
   - `SAVE_VERSION` et une table de migrations `vN → vN+1`.
   - Copie de secours (`therise.save.backup`) avant chaque écriture.
   - Si la lecture échoue : dialogue DOM (« Sauvegarde illisible : la garder de côté / recommencer ») et
     **pas d'autosave** tant que le joueur n'a pas choisi.
   - Nettoyer les clés `therise.save.v3` à `v7`.
2. **SIM-M10 / TEC-M1.**
   - `nextNaturalId`, `nextContractId`, `nextJobId` et `nextEventId` deviennent des champs de `World`,
     sauvegardés dans `nextIds`.
   - Ne jamais réutiliser l'id d'un bâtiment démoli.
3. **TEC-M5.** Mémoriser l'état d'origine des nœuds au démarrage, au lieu de `new Simulation(gen)` à chaque
   sauvegarde. Une seule sauvegarde au passage en arrière-plan.
4. **TEC-M6.** Test d'empreinte de la génération (hash du terrain et des nœuds) pour 3 graines.
5. **JEU-m2.** Sauvegarder l'état du RNG ; `deserialize` ne doit pas exécuter de tick.
6. **TEC-m2.** Déplacer l'adaptateur de stockage dans `src/platform/storage.ts`.
7. **UI-M7 (partiel).** Confirmation avant « Charger ».

**Tests à ajouter**

- Rechargement dans un module neuf (`vi.resetModules()`) suivi d'un jour de jeu : aucune collision d'id.
- Sauvegarde corrompue : aucun écrasement.
- Fixture `tests/fixtures/save-v8.json` rechargée par la version courante.

**Repro :** `sim/p17a_save.ts` puis `sim/p17b_load.ts` ; `play/saveA.ts` puis `play/loadB.ts`.

### Lot 2 — Le village ne meurt plus et le joueur sait quoi faire

1. **SIM-C1.** Sortir de la boucle manger / flâner.
   - Si aucune source de nourriture : délai de 10-20 s, pendant lequel `pickTask` reprend la main.
   - Permettre de manger sur place dans un bâtiment qui contient de la nourriture (hutte de cueillette,
     atelier).
2. **JEU-M7.** Ne pas recalculer la destination à chaque tick en famine.
3. **JEU-C3.** Un plancher de population.
   - Au choix : immigration sans condition de vivres sous ~6 habitants, aide en vivres (« un convoi de
     l'abbaye »), exode plus lent.
   - Autoriser des événements sous 6 habitants s'ils aident.
   - Respecter DESIGN §1 : aucun échec définitif.
4. **JEU-M2.** Les buissons de baies à 0 repoussent après un délai, au lieu de mourir.
5. **JEU-M3.**
   - Départ en bois : le camp de bûcherons ne doit pas s'épuiser au jour 0,5, ou il faut pouvoir en reposer
     un.
   - La scierie garde une réserve de rondins (seuil).
   - Fermer l'exploit « poser puis annuler » : n'abattre les arbres qu'au démarrage effectif du chantier, ou
     ne pas rendre leur bois à l'annulation.
6. **UI-C2 + UI-M9.**
   - Objectifs « Affectez deux bûcherons » et « Relevez deux cabanes ».
   - Ouvrir la fiche à la fin d'un chantier.
   - Corriger les textes de la page Village.
   - Alerte forte sous un jour de vivres.
   - Épingle sur les ruines.
   - « Registre et dîme » en tête de Savoir.
   - Pas de conseil de recherche sans université.
   - **Décision de design à prendre avec l'utilisateur :** affectation automatique par défaut ?
7. **SIM-M6.** Après un incendie éteint, réaffecter automatiquement l'équipe, ou au minimum afficher une
   épingle « sans ouvriers ».
8. **SIM-m4.** `availableWorkers` filtre `canWork`.

**Tests à ajouter**

- « Dépôts vides, tous affamés ⇒ rétablissement ».
- Bot sur 3 ans pour 2 graines ⇒ population > 0 et rang ≥ 3. Le bot `docs/audit/repro/play/bot.ts` peut
  servir de base pour un test lent, à marquer comme tel.

**Repro :** `sim/p14_famine.ts`, `play/famine.ts`, `sim/p4_fire.ts`, `sim/p13_elder.ts`.

### Lot 3 — Pathfinding et coût du tick

1. **JEU-C1.**
   - Poste de pêche précalculé par banc, accessible depuis la terre ; ignorer les bancs qui n'en ont pas.
   - `findHarvestNode` vérifie l'accessibilité.
   - Mémoire du dernier nœud raté par ouvrier.
2. **JEU-C2.** `plantSapling` :
   - au moins 2 cases libres autour des bâtiments et de leurs entrées ;
   - plafond de densité locale ;
   - jamais sur une route ou un chemin d'usure fréquenté ;
   - ne pas couper la connexité.
3. **JEU-M8.**
   - Composantes connexes (étiquetage mis à jour sur changement d'occupation) : refuser tout A* vers une
     autre composante.
   - Cache des cibles impossibles.
   - Budget par tick compté en nœuds explorés.
4. **JEU-M9.** `hasAccess` vérifie que l'entrée est dans la composante de l'hôtel de ville.
5. **SIM-M9.** Compteurs de bâtisseurs et de porteurs calculés une fois par reconstruction du tableau.
6. **SIM-m3.** Réindexer les animaux dans `nodeGrid` à chaque changement de cellule ; `killNode` les retire.
7. **JEU-m3.** `updateNature` étalé dans le temps.
8. **SIM-m13.** Vérifier le tas de l'A*.
9. **`scripts/stress.mjs`.** Affecter les ouvriers, inclure forestiers et pêcheurs, compter la passe d'ombre
   (REN-M2).

**Objectif chiffré :** moins de 2 ms par tick en moyenne et moins de 8 ms au pire, pour 400 habitants
affectés, avec forestiers et pêcheurs.

**Repro :** `play/shoals.ts`, `play/repro2.ts`, `play/repro.ts`, `play/pathdbg.ts`, `play/bigcity.ts`,
`sim/p8_perf.ts`, `sim/p5_animals.ts`.

### Lot 4 — La logistique ne détruit plus rien

1. **SIM-M4.** Une seule fonction `cancelTask(world, v)` qui :
   - rend la charge au dépôt le plus proche qui l'accepte, ou la pose au sol en tas ramassable ;
   - libère le nœud et la tâche du tableau ;
   - remet la tâche à zéro.

   L'appeler partout où une tâche est interrompue : faim, (dés)affectation, `removeBuilding`,
   `startDemolish`, `finishUpgrade`, `dispatchFirefighters` (`events.ts:171`).
2. **SIM-M1.** Ne jamais ignorer le retour d'`addToStock`. Si aucun dépôt n'a de place, garder la charge et
   afficher « Dépôts pleins » sur l'atelier (épingle).
3. **SIM-M2.** Démolition d'un entrepôt : retirer le bâtiment des listes **avant** de rembourser, et
   transférer son inventaire (ou le poser en tas).
4. **SIM-M3.** Clés du tableau construites après résolution des extrémités, ou décompte par source de la
   quantité déjà réservée.
5. **SIM-M5.** Une réservation n'est valable que si le villageois effectue encore cette livraison.
6. **SIM-M8 / DAT-M2.** Taverne : une règle de livraison de bière (consommation de service, comme le
   marché).
7. **SIM-m7.** `orderSell` et `startUpgrade` lisent le stock réel et vérifient le retour de `takeFromStock`.
8. **SIM-m1.** Corriger les parenthèses de `behaviour.ts:737`.
9. **SIM-m10.** Garder les fractions de biens au lieu de les tronquer avec `floor`.
10. **JEU-M6.** Permettre de refuser un bien par entrepôt (le tri existe déjà), et signaler les biens sans
    débouché.

**Test à ajouter :** un test d'invariant de conservation. Sur N ticks, Σ(inventaires + livrés + portés) ne
varie que de la production et de la consommation enregistrées. `docs/audit/repro/sim/common.ts`
(`totalGood`) peut servir de base.

**Repro :** `sim/p7_void.ts`, `sim/p11_demolish.ts`, `sim/p3_dupjobs.ts`, `sim/p1_hunger_drop.ts`,
`sim/p2_assign.ts`, `sim/p10_stale.ts`, `sim/p20_tavern.ts`, `sim/p16_sell.ts`, `sim/p6_food.ts`.

### Lot 5 — La progression va jusqu'au bout

1. **DAT-C2.** Retirer le tissu du marché et du moulin, et les outils de l'exploitation forestière
   (remplacer par planches ou pierre).
2. **DAT-C3.** Retirer les outils de la mine de fer (et vérifier les autres coûts en outils).
3. **DAT-C1 / SIM-M7.** Une amélioration ne débite l'or qu'au lancement : `place()` gagne un mode
   « remplacement sans paiement ». En cas d'échec, tout est remboursé et le joueur est prévenu.
4. **DAT-M1.** Une étude d'ère 5 donne le palier commercial 4.
5. **DAT-M3.** « Assolement triennal » agit sur les champs (recettes).
6. **DAT-M4 / SIM-M12.** Recettes alternatives au charbon de mine, comme DESIGN §3 le prévoit.
7. **DAT-M5.** Les chandelles se consomment (université, chapelle).
8. **DAT-M6.** Scierie et mines : niveaux sur place même quand la famille supérieure n'est pas posable à cet
   endroit.
9. **DAT-M7.** Accumuler la fraction de production par bâtiment au lieu d'arrondir chaque lot.
10. **SIM-M11.** Le surpeuplement d'une demeure se calcule sur la capacité au niveau courant.
11. **DAT-M8 + DAT-m5/m6/m9.** Aligner tous les textes sur les données : outils, bottes, scierie
    hydraulique, mine profonde, objectifs, pastilles vides.
12. **DAT-M9.** Revoir la courbe de coût des ères 4 et 5 par rapport aux revenus réels. Utiliser les séries
    de `play/run.ts` pour calibrer.
13. **Mineurs :**
    - DAT-m3 : âges de la famille arrivante ;
    - DAT-m4 : ruines de chaumières ;
    - DAT-m8 : récolte exceptionnelle sans champ ;
    - DAT-m10 : couleur du blé ;
    - SIM-m5 : sommeil et énergie ;
    - SIM-m6 : bonheur au foyer ;
    - SIM-m8 : mort par fièvre ;
    - SIM-m9 : natalité à l'échelle des 720 s.

**Tests à ajouter.** Le contrôle statique de `docs/audit/repro/data/audit.repro.ts` devient un vrai test :

- références valides ;
- tout bâtiment débloqué à l'ère N est constructible à l'ère N avec ce que produisent les ères ≤ N
  (point fixe, coûts compris) ;
- chaque palier commercial est atteignable ;
- chaque niveau II et III produit strictement plus que le précédent.

**Repro :** `data/audit.repro.ts`, `data/upgrade.repro.ts`, `data/sawmill.repro.ts`, `sim/p9_upgrade.ts`,
`sim/p15_candles.ts`, `sim/p18_manor.ts`.

### Lot 6 — Interface confortable au doigt

1. **UI-C1.** Les panneaux vivants (`LIVE_SHEETS`) sont construits une fois, puis seuls les textes et les
   barres sont mis à jour. Rien n'est reconstruit pendant qu'un doigt est posé ou qu'un champ a le focus.
   Ignorer un `pointerup` sans `pointerdown` correspondant (`dom.ts:36-61`).
2. **UI-M1.** `onTap` ignore les boutons `disabled` ; `canQueueResearch` vérifie l'université.
3. **UI-M2 / REN-M6.** Écouteurs `window` câblés une seule fois (hors de `wireInput`).
4. **UI-M3.** Raccourcis ignorés si un champ ou un dialogue est actif.
5. **UI-M4.** Toucher le sol ferme aussi la fiche villageois.
6. **UI-M5.** Cibles tactiles d'au moins 44-48 px.
7. **UI-M6.** HUD : nombres compacts (1,2 k), libellés courts, test à 360 px.
8. **UI-M7.** Dialogue de confirmation DOM pour Démolir, Abandonner, Charger et Nouvelle vallée (plus de
   `window.confirm`).
9. **UI-M8.** Dock toujours visible, ou poignée glissable pour fermer.
10. **UI-M10 / TEC-M4.** Bouton retour via `@capacitor/app`. Il ferme dans l'ordre : dialogue, fiche,
    carte, mode pose ; sinon il demande « Quitter ? ».
11. **UI-M11.** Vérifier `env(safe-area-inset-*)` sur le S25. Si 0, transmettre les marges depuis
    `MainActivity` (WindowInsets).
12. **UI-M12.** Palette des ressources revue, avec un test d'écart de couleur minimal (ΔE).
13. **UI-m1 à m10.** Accords, icône jour/nuit, unités d'âge, format des nombres (virgule), libellés,
    paysage (bloquer le portrait dans le manifeste est le plus simple), accessibilité.

**Vérification :** sur le S25, avec `chrome://inspect`, plus les scripts `docs/audit/repro/ui/t*.js`.

### Lot 7 — Rendu juste et léger sur le S25

1. **REN-M1.** Retirer les 116 `convertSRGBToLinear`. **Puis** réajuster exposition, lumières et
   brouillard.
2. **REN-C1.** Shader de l'eau avec les chunks `fog`, `tonemapping_fragment` et `colorspace_fragment`,
   couleur modulée par la lumière, écume non rectiligne.
3. **REN-M6.** `GameRenderer.dispose()` libère tout : shadow map, `InstancedMesh`, cache de silhouettes. Ou
   garder un seul renderer d'une partie à l'autre.
4. **REN-M5.** `ctx.suspend()` quand le son est coupé, sans reprise automatique en sourdine.
5. **REN-M7 + REN-m1.** Accessoires sortis des murs (`yardDepth` / `yardZ`), cheminées ancrées sur le toit,
   poteaux d'angle décalés (z-fighting). Vérifier avec `scripts/ranks.mjs`.
6. **REN-M4.** Plafond à 60 fps, ombres en PCF 1024-1536 mises à jour à 10-15 Hz, qualité « auto » selon le
   temps de frame mesuré.
7. **REN-M2.** Instancing par clé de cache de silhouette ; `frustumCulled` actif pour villageois et faune.
8. **REN-M3.** Props instanciés par variante d'arbre, mises à jour en place, budget en ms par image.
9. **REN-m2 à m15.** Fumée éclairée, halos orientés, buffers du terrain libérés, `nodeChanges` à la
   croissance des arbres, saison en fondu, soleil atténué sous l'orage, taille de pluie × DPR, allocations
   par image, pins les plus proches, orientation des animaux, antialiasing modifiable, caméra (zoom vers
   le point de pincement, inertie en temps réel), audio.
10. **TEC-M7.** `glEsVersion 0x00030000` et un écran d'erreur en français si WebGL2 manque.

**Mesures cibles sur le S25 :**

- 60 fps stables dans une cité de 400 habitants ;
- moins de 300 appels de dessin, passe d'ombre comprise ;
- pas d'échauffement notable au bout de 15 minutes.

### Lot 8 — Android publiable

1. **TEC-M2.** Capacitor 6 → 7 → 8 ou plus (`npx cap migrate`, une étape à la fois), `targetSdk` 35 ou 36,
   AGP et Gradle à jour, JDK 21 si la version de Capacitor l'exige.
2. **TEC-C1 / C2 / M3.**
   - Keystore de release créé une fois, **sauvegardé hors du dépôt**, et fourni à la CI via des secrets
     GitHub.
   - `signingConfigs.release` ; `bundleRelease` (AAB) et `assembleRelease`.
   - `versionCode` dérivé du numéro d'exécution ou du tag ; `versionName` = tag.
   - Une clé de debug stable pour les APK de test.
3. **CI (TEC-m5).**
   - `npm test` avant la compilation Gradle.
   - Ne compiler que `main` et les tags (économise les minutes Actions).
   - `permissions: contents: write` pour la release.
4. **Manifeste et activité.**
   - Retirer `INTERNET` si inutile.
   - `webContentsDebuggingEnabled` en debug.
   - `FLAG_KEEP_SCREEN_ON` seulement hors pause.
   - Retirer `windowTranslucent*`.
   - Bloquer le portrait si c'est le choix retenu.
5. **TEC-m4.** Capacitor en `dependencies` ; mettre à jour three, vite et vitest avec prudence (three
   0.169 → 0.18x peut changer le rendu : à faire après le lot 7, en vérifiant les captures).
6. **Fiche Play Store.** Checklist de la section 5.6.

### Lot 9 — Dette, docs et outillage

1. **Section 6.** Remettre DESIGN.md, README.md et ROADMAP.md d'accord avec le code (ou l'inverse, selon la
   décision prise).
2. **DAT-m2.** Déplacer les chiffres d'équilibrage restés dans `src/sim/` vers `src/data/` (règle 2).
3. **TEC-m8.** Découper `ui/panels.ts`, `render/buildings.ts` et `sim/world.ts`.
4. **TEC-m3.** Supprimer le code mort.
5. **TEC-m6.** Scripts Playwright sans chemin figé : `require('playwright')` simple, ou `CHROME_PATH`
   facultatif.
6. **TEC-m7.** Activer `noUncheckedIndexedAccess` (beaucoup de petites corrections), et rétablir
   l'avertissement de taille.
7. **TEC-m9.** Combler les trous de couverture listés.
8. **CLAUDE.md.** Retirer la mention de l'environnement distant si le développement se fait désormais en
   local ; ajouter les commandes adb et Gradle locales.

---

## 8. Mise en place sur le PC Windows et le S25 Ultra

### Emplacement conseillé

`C:\Dev\TheRise`

- **Pas** dans `Documents`, `Bureau` ou `OneDrive` : la synchronisation se bat avec `node_modules` et les
  dossiers Gradle.
- Un chemin court, sans espace ni accent : Gradle et certains outils Android y sont sensibles.

### Outils à installer

- **Git** pour Windows.
- **Node.js 22 LTS** (le projet tourne sous Node 22).
- **Android Studio** (récent), qui fournit le SDK Android, `adb` (platform-tools) et un JDK embarqué.
  - Capacitor 6 / AGP 8.2 demandent un **JDK 17**. Capacitor 7 ou plus demande un JDK 21.
  - Définir `JAVA_HOME` sur le JDK d'Android Studio (`C:\Program Files\Android\Android Studio\jbr`) et
    `ANDROID_HOME` sur le SDK (`%LOCALAPPDATA%\Android\Sdk`).
- **Sur le S25 Ultra :**
  - activer les options pour développeurs (Paramètres → À propos du téléphone → Informations sur le
    logiciel → toucher 7 fois « Numéro de version ») ;
  - activer le **débogage USB** ;
  - accepter l'empreinte du PC au branchement.

### Récupérer le projet

```bash
git clone https://github.com/ismacous/TheRise.git C:/Dev/TheRise
```

```bash
cd C:/Dev/TheRise
```

Le rapport d'audit est sur la branche `claude/funny-cannon-ndreuq` : la fusionner dans `main`, ou partir de
cette branche.

```bash
git checkout claude/funny-cannon-ndreuq
```

```bash
npm ci
```

```bash
npm run typecheck && npm test
```

### Compiler et installer sur le téléphone

```bash
adb devices
```

Le S25 doit apparaître comme `device`, pas `unauthorized`.

```bash
npm run cap:sync
```

```bash
cd android
```

```bash
.\gradlew.bat assembleDebug
```

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

(Le paquet s'appelle `com.ismacous.therise`.)

Une clé de debug locale stable permet de réinstaller par-dessus sans perdre la partie (`-r`). Si un APK
issu de la CI est déjà installé, il faudra le désinstaller une fois : les signatures diffèrent.

### Itérer vite

- **Dans le navigateur du PC :** `npm run dev` (http://localhost:5173). Suffit pour la simulation et la
  plupart de l'interface.
- **Sur le téléphone avec rechargement à chaud.** Par le câble USB, sans Wi-Fi, grâce à `adb reverse`.
  Lancer d'abord `npm run dev` dans un autre terminal, puis :

  ```bash
  npx cap run android -l --host localhost --port 5173 --forwardPorts 5173:5173
  ```

  Options vérifiées sur Capacitor 6 avec `npx cap run --help`.
- **Déboguer la WebView :** `chrome://inspect` dans Chrome sur le PC. Il faut d'abord passer
  `webContentsDebuggingEnabled` à vrai en debug (TEC-m5) : c'est la première chose à faire.
- **Mesurer les perfs sur l'appareil :**
  - onglet Performance de `chrome://inspect` ;
  - `adb shell dumpsys gfxinfo com.ismacous.therise` ;
  - la température avec `adb shell dumpsys thermalservice`.

### Scripts de vérification visuelle (PC)

```bash
npx playwright install chromium
```

Puis corriger les scripts `scripts/*.mjs` (chemin Chromium figé, TEC-m6) et lancer les commandes de
`CLAUDE.md`.

### GitHub

GitHub n'est plus nécessaire pour produire l'APK : la compilation se fait en local. Le garder pour :

- l'historique et la sauvegarde du code (pousser de temps en temps, pas à chaque modification) ;
- la release signée par la CI, une fois le lot 8 fait.

Pour économiser les minutes Actions, limiter le workflow à `main` et aux tags (lot 8).

---

## 9. Index des rapports détaillés et des scripts de preuve

### Rapports détaillés (`docs/audit/detail/`)

| Fichier | Contenu |
|---|---|
| `1-simulation.md` | 1 C, 12 M, 13 m ; extraits de code ; ce qui a été vérifié et tient |
| `2-donnees-equilibrage.md` | 3 C, 9 M, 14 m ; tableau de la chaîne de production (ère de déblocage contre ère constructible) ; arbre de recherche ; rendement par niveau ; chiffres DESIGN contre code ; objectifs |
| `3-parties-jouees.md` | 3 C, 9 M ; méthode du bot ; séries temporelles par graine ; attribution du coût du tick |
| `4-rendu-audio-perf.md` | 1 C, 7 M, ~15 m ; mesures WebGL, mémoire et audio ; captures (à régénérer) |
| `5-interface.md` | 2 C, 12 M, 20 m ; parcours du nouveau joueur ; mesures des cibles tactiles |
| `6-technique-android-sauvegarde.md` | 3 C, 7 M, ~15 m ; historique Git ; checklist Play Store ; écarts docs/code |

Les chemins `audit-out/...` cités dans ces rapports désignent des sorties non versionnées : relancer le
script correspondant pour les régénérer.

### Scripts de preuve (`docs/audit/repro/`)

| Dossier | Type | Lancement (depuis la racine du dépôt) |
|---|---|---|
| `sim/` | 25 sondes headless de la simulation (`p0` à `p21`, plus `p1b`, `p8b`, `p17a`/`p17b` ; aide commune `common.ts`) | `node docs/audit/repro/run.mjs sim/p14_famine.ts` |
| `play/` | Bot joueur et parties longues (`bot.ts`, `run.ts <graine> <jours> <sortie.json> [saveEveryN]`), repros ciblées | `node docs/audit/repro/run.mjs play/run.ts vallee-1 36 audit-out/play/v1.json` |
| `data/` | Contrôles statiques et dynamiques des données (vitest) | `npx vitest run --config docs/audit/repro/data/vitest.config.mjs` |
| `ui/` | Parcours Playwright en téléphone portrait (`t1.js` à `t18.js` ; `lib.js`, `common.js`). Attendent `vite preview` sur le port **4175** | `npm run build:fast`, puis `npx vite preview --port 4175 --host 127.0.0.1`, puis `node docs/audit/repro/ui/t1.js` |
| `render/` | Instrumentation WebGL et audio, fuites, couleurs, cheminées (Playwright). Attendent `vite preview` sur le port **4176** | Comme `ui/`, port 4176 : `node docs/audit/repro/render/leaks.cjs` |

**Notes**

- Ces scripts sont des sondes d'audit, pas des tests. Ils sont hors du `include` de `tsconfig.json` et hors
  de `npm test`.
- Ils peuvent nécessiter de petits ajustements après correction, car certains appellent des fonctions
  internes qui changeront.
- Les sorties vont dans `audit-out/`, ignoré par git.
- Les sondes `sim/` et `data/` ont été relancées depuis leur emplacement versionné, et elles fonctionnent.
- Les scripts `ui/` et `render/` ont été copiés tels quels, avec seulement les chemins corrigés.
- Une fois le bug d'un script corrigé et couvert par un vrai test dans `tests/`, le script peut être
  supprimé.
