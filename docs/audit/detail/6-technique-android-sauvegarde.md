# The Rise — audit technique et chaîne de livraison

> **Note de reprise.** Rapport produit par un agent d'audit le 14/12/2026 sur le commit `4f97bbb`. Les scripts cités sont versionnés dans `docs/audit/repro/` et se lancent depuis la racine du dépôt avec `node docs/audit/repro/run.mjs <dossier>/<script>.ts` (TypeScript headless). Les captures et sorties JSON citées sous `audit-out/` ne sont pas versionnées : relancez le script correspondant pour les régénérer. Synthèse et plan de reprise : `docs/AUDIT.md`.

Audit fait le 14/12/2026 sur la branche `claude/funny-cannon-ndreuq` (39 commits, arbre propre).
Aucun fichier du dépôt n'a été modifié. Les sondes ont été écrites et exécutées dans le scratchpad
(`audit-out/probe/`), et un outillage de couverture y a été installé à part
(`audit-out/cov/`).

Légende des statuts :
- **PROUVÉ** : reproduit par une sonde ou une mesure, ou établi sans ambiguïté par la lecture du code ou de la configuration.
- **SUSPECTÉ** : déduit du code ou d'un comportement standard de la plateforme, mais pas reproduit ici (pas de SDK Android, pas d'appareil).

---

## 0. Ce qui va bien (vérifié)

- `npm run typecheck` et `npm test` passent (76/76). Les tests prennent 52 s en temps réel et 138 s cumulés.
- `tsconfig.json` est en `strict`, avec `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch` et `noImplicitOverride`.
- **Aucun `Math.random` dans `src/sim`, `src/data` ni `src/core`** (PROUVÉ, grep). Le seul `Date.now` sert à `savedAt`.
  Le `Math.random` de `game.ts:371` (graine d'une nouvelle vallée) est hors de la simulation, c'est acceptable.
- **Aucune dépendance interdite** : rien dans `src/sim`, `src/data` ou `src/core` n'importe `three`, `src/render`, `src/ui` ou `src/game` (PROUVÉ, grep).
- **Pas de `TODO`, `FIXME` ni `HACK`** dans `src`, `tests`, `scripts` ou `docs`.
- La sauvegarde est compacte : environ 22 Ko pour une partie de 5 minutes, sans risque de quota.
- Les versions Capacitor sont cohérentes entre elles : core, cli et android en 6.2.2, preferences en 6.0.4, tout en majeure 6.
- Le HUD tient en paysage : capture 915×412 faite en headless, sans débordement ni erreur JS. Les feuilles plein écran n'ont pas été vérifiées en paysage.
- `allowBackup="true"` permet à l'Auto Backup Android de sauvegarder les SharedPreferences de Capacitor Preferences, donc la partie. C'est un bon point.

---

## 1. Constats par gravité

### CRITIQUE

#### C1. L'APK publié sur un tag n'est pas installable : le build release n'est pas signé
- **Où** : `android/app/build.gradle:19-24` (le `buildTypes.release` n'a pas de `signingConfig`), `.github/workflows/android.yml:81-84` et `:103-108`.
- **Constat** : `assembleRelease` sans configuration de signature produit `app-release-unsigned.apk`. Sur un tag `v*`, l'étape « Locate APKs » copie *tous* les APK : le `app-debug.apk` (l'étape debug tourne aussi, car `inputs.build_type` est vide sur un push) et le `app-release-unsigned.apk`. Les deux sont attachés à la release GitHub. Le second ne s'installe sur aucun appareil. Aucun tag n'a jamais été créé (`git tag` est vide), donc le chemin de publication n'a jamais servi.
- **Statut** : PROUVÉ (configuration).
- **Piste** : créer un keystore d'upload et le passer en secrets GitHub (base64, mot de passe, alias), ajouter `signingConfigs.release` lu depuis l'environnement, publier un APK signé et un **AAB** (`bundleRelease`) pour le Play Store, et ne joindre que les artefacts signés.

#### C2. Chaque APK de CI est signé avec une clé debug différente : une mise à jour impose de désinstaller, ce qui efface la partie
- **Où** : `android.yml`. Aucun keystore n'est versionné ni mis en cache : le cache ne couvre que `~/.gradle`, pas `~/.android/debug.keystore`.
- **Constat** : l'AGP génère un `debug.keystore` neuf sur chaque runner. Deux APK issus de deux exécutions ont donc des signatures différentes. Android refuse alors la mise à jour (« conflit de signature ») et le testeur doit désinstaller, ce qui supprime les SharedPreferences et donc le village. L'Auto Backup ne restaure qu'à une réinstallation, et pas de façon fiable pour un APK installé à la main.
- **Statut** : SUSPECTÉ fort. L'absence de keystore stable est PROUVÉE ; la génération à la volée est le comportement standard de l'AGP.
- **Piste** : signer même la variante de test avec une clé stable stockée en secret (ou un `debug.keystore` dédié et chiffré), et l'utiliser pour toutes les exécutions.

#### C3. Une sauvegarde illisible ou d'une autre version fait démarrer une partie neuve sans prévenir, qui l'écrase deux minutes plus tard
- **Où** : `src/sim/save.ts:134` (refus strict si `version !== SAVE_VERSION`), `save.ts:315-325` (`readSave` renvoie `null` si le JSON est cassé ou d'une autre version), `src/main.ts:43-53` (toute exception de `deserialize` ne produit qu'un `console.warn`, puis `createNewGame`), `src/game.ts:452-456` et `:563-574` (sauvegarde automatique sur la **même clé** après 120 s, ou dès que l'application passe en arrière-plan).
- **Constat** :
  - Aucune migration n'existe. Chaque montée de `SAVE_VERSION` revient à effacer la partie du joueur, et la version est passée de 3 à 8 en deux jours (commits `41a157e`, `c7b58de`, `94d7525`, `56eb339`, `ec8f711`). La clé change aussi (`therise.save.vN`), si bien que les anciennes sauvegardes restent orphelines dans le stockage pour toujours.
  - Une sauvegarde de la version courante mais corrompue, ou un bug de `deserialize` (un identifiant de bâtiment ou de recherche retiré du catalogue, par exemple — aucune validation), produit une **partie neuve sans aucun message**. Elle est écrasée par la première sauvegarde automatique, ou dès que l'utilisateur quitte l'application.
  - Une sauvegarde d'une version future, en cas de retour arrière, est ignorée sans message.
  - Le bouton « Charger » (`ui/panels.ts:2288-2290`) remplace la partie en cours sans demander confirmation.
- **Statut** : PROUVÉ (lecture et historique git).
- **Piste** : une chaîne `migrations[v] (data) => data` ; un emplacement de secours (`.bak`) conservé avant toute écriture ; à l'échec du chargement, un dialogue qui propose de réessayer, de garder la sauvegarde de côté ou de recommencer ; suspendre la sauvegarde automatique tant qu'une sauvegarde illisible n'a pas été traitée ; un export ou import du fichier (prévu dans `ROADMAP.md`) ; un test « une sauvegarde v8 de référence se charge toujours » sur un fichier figé dans `tests/fixtures`.

### MAJEUR

#### M1. Collision d'identifiants de nœuds après un redémarrage de l'application : arbres et bêtes fantômes
- **Où** : `src/sim/nature.ts:6` (`let nextNaturalId = 1_000_000` au niveau du module), `:57` et `:107`. `save.ts` ne sauve ni ne restaure ce compteur. `world.addNode` (`world.ts:793`) fait un `nodes.set` qui écrase sans vérifier.
- **Constat** : après rechargement de la page ou de l'application, le compteur repart de 1 000 000 alors que la sauvegarde contient déjà des pousses et des bêtes d'identifiants 1 000 000 et plus. Le nœud suivant écrase dans `world.nodes` un nœud chargé. L'ancien objet reste dans `nodeGrid`, et pour un arbre il reste aussi dans `map.blocker`, d'où une case bloquée par un arbre invisible. Il reste aussi dans `world.animals`, et `killNode(id)` touche ensuite l'autre nœud. L'ancien nœud disparaît pour de bon à la sauvegarde suivante. Ce sont exactement les « recherches qui tombent sur des arbres abattus » que `CLAUDE.md` met en garde de ne pas réintroduire.
- **Preuve** : la sonde `probe/t/reload.repro.ts` (`vi.resetModules()` pour simuler un redémarrage) donne : avant la sauvegarde, ids naturels `[1000000, 1000001, 1000002]` ; après rechargement, **l'id 1000000 est écrasé au bout de 59 ticks**. Avec un forestier (une pousse toutes les 4 s par ouvrier), chaque pousse plantée après un rechargement entre en collision jusqu'à ce que le compteur dépasse le plus grand id sauvé.
- **Statut** : PROUVÉ.
- **Piste** : ranger le compteur dans `World` (comme `nextBuildingId`), le sauver dans `nextIds` et le restaurer au chargement à `max(id) + 1`. Même traitement pour `nextContractId` (`economy.ts:13`), `nextJobId` et `nextEventId` (`world.ts:212-213`), aujourd'hui sans effet visible car ces ids ne servent pas de clé. Ajouter un test de rechargement avec `vi.resetModules()`.

#### M2. Le Play Store refusera l'application : SDK cible 34 et chaîne Capacitor 6
- **Où** : `android/variables.gradle:2-4` (`minSdk 22`, `compile` et `target 34`), `android/build.gradle:10` (AGP 8.2.1), `gradle-wrapper.properties` (Gradle 8.2.1).
- **Constat** : Google exige `targetSdk ≥ 35` pour toute nouvelle application ou mise à jour depuis le 31/08/2025. Selon son calendrier habituel, il exige très probablement 36 depuis août 2026 (à vérifier dans la console). Capacitor 6 plafonne à 34. `npm outdated` donne : `@capacitor/core` et `android` en 6.2.2 contre 9.2.0 en dernière version, `cli` en 6.2.2 contre 8.7.1, `preferences` en 6.0.4 contre 9.0.2.
- **Statut** : PROUVÉ pour la configuration ; le seuil exact de 2026 est à confirmer.
- **Piste** : `npx cap migrate` vers Capacitor 7, puis 8 ou plus (AGP 8.7 ou plus, Gradle 8.11 ou plus, `minSdk` 23 puis 24, Java 21 selon la version). Le passage à la cible 35 impose l'edge-to-edge, déjà géré par `MainActivity`.

#### M3. Aucun artefact publiable : pas d'AAB, version figée, fiche Play vide
- **Où** : `android/app/build.gradle:10-11` (`versionCode 1` et `versionName "1.0"` en dur, alors que `package.json` est en `0.1.0`), `store/` (ne contient que `icon-512.png`).
- **Constat** : le Play Store n'accepte que l'AAB et refuse deux envois du même `versionCode`. Rien ne relie la version au tag git.
- **Statut** : PROUVÉ.
- **Piste** : calculer `versionCode` et `versionName` depuis le tag ou `github.run_number` (en propriétés Gradle `-P`), et ajouter `bundleRelease`. Le contenu de la fiche manquante est détaillé en §3.

#### M4. Le bouton retour Android n'est pas géré
- **Où** : aucun `backButton` ni `@capacitor/app` dans le projet (grep), `MainActivity.java` ne surcharge rien, et Capacitor 6 ne gère pas le retour sans le plugin App.
- **Constat** : « Retour » ne ferme ni une fiche, ni un dialogue, ni le mode pose. Il quitte l'activité, ou la passe en arrière-plan sur Android 12 et plus. Un joueur qui veut fermer un panneau quitte le jeu.
- **Statut** : PROUVÉ pour l'absence ; le comportement visible est le comportement standard d'Android.
- **Piste** : ajouter `@capacitor/app` et `App.addListener('backButton', …)` pour fermer dans l'ordre dialogue, puis fiche, puis pose, puis demander « Quitter ? ».

#### M5. Chaque sauvegarde régénère toute la vallée, d'où un à-coup sur le fil principal
- **Où** : `save.ts:69` (`new Simulation(gen)` à chaque `serialize`, pour calculer le diff des nœuds), appelé toutes les 120 s et à chaque passage en arrière-plan (`game.ts:455`, `:566`, `:573`). Au passage en arrière-plan, `visibilitychange` **et** `pagehide` déclenchent deux sérialisations.
- **Mesure** (Node, CPU de bureau) : `serialize` 89 à 106 ms, dont `generateWorld` seul 84 à 100 ms ; `deserialize` 90 à 108 ms ; `JSON.stringify` 0,1 ms. Sur un téléphone moyen, il faut s'attendre à 3 à 6 fois plus, soit environ 300 à 600 ms de gel toutes les deux minutes (SUSPECTÉ). Ce coût contraste avec l'effort de `CLAUDE.md` pour tenir le tick à 1 ms.
- **Statut** : PROUVÉ pour la mesure ; l'ordre de grandeur sur mobile est SUSPECTÉ.
- **Piste** : mémoriser, une fois par partie et au démarrage, l'état d'origine des nœuds (`id → amount, growth`) dans un tableau typé, ou tenir un ensemble de nœuds modifiés. La sauvegarde coûtera alors quelques millisecondes. Ne sauvegarder qu'une fois au passage en arrière-plan.

#### M6. La sauvegarde dépend d'une génération de vallée identique d'une version à l'autre, et rien ne le vérifie
- **Où** : le diff des nœuds dans `save.ts:65-83`, et `deserialize`, qui reconstruit la carte depuis la graine.
- **Constat** : modifier `worldgen.ts`, `rng.ts` ou `DEFAULT_WORLDGEN` sans monter `SAVE_VERSION` applique silencieusement les ids `removed` et `changed` à d'autres nœuds, et pose les bâtiments sur un autre relief. C'est **déjà arrivé deux fois** : `849872b` et `00a8b13` ont changé la génération sans toucher `save.ts`. Les montées de version qui ont suivi ont masqué le problème.
- **Statut** : PROUVÉ (historique git).
- **Piste** : un test « empreinte de vallée » (hash de `elevation`, `terrain` et des nœuds pour deux ou trois graines) qui échoue et rappelle de monter la version ou d'écrire une migration ; ou sauver `generatorVersion` dans la sauvegarde.

#### M7. Robustesse WebGL sur Android
- **Où** : `AndroidManifest.xml:45` (`glEsVersion 0x00020000`), alors que three r169 lève `WebGL 1 is not supported since r163` (`node_modules/three/src/renderers/WebGLRenderer.js:85`). Aucun gestionnaire `webglcontextlost` ni `webglcontextrestored` (grep vide), `render/renderer.ts:121`.
- **Constat** : (a) le manifeste annonce OpenGL ES 2, mais le jeu exige ES 3, donc WebGL2. Un appareil ES 2 seulement peut l'installer et plante au démarrage avec un message technique en anglais. Ces appareils sont rares en 2026 et l'impact est faible. (b) Une perte de contexte, fréquente sur mobile sous pression mémoire ou après une longue mise en arrière-plan, laisserait un écran noir définitif.
- **Statut** : (a) PROUVÉ ; (b) SUSPECTÉ (non reproduit).
- **Piste** : `glEsVersion 0x00030000` ; un écran d'erreur en français si `getContext('webgl2')` échoue ; écouter `webglcontextlost` (`preventDefault`) puis reconstruire ou recharger la page à la restauration du contexte.

### MINEUR

| # | Où | Constat | Statut | Piste |
|---|---|---|---|---|
| m1 | `save.ts:14-19` | Le commentaire dit « Bumped to 6 », la version vaut 8 | PROUVÉ | Tenir un journal des versions en tête de fichier |
| m2 | `core/rng.ts:66-74`, `world.ts:70` | `Rng.serialize` et `Rng.deserialize` ne servent nulle part : l'état du RNG n'est pas sauvé. Après chaque chargement, la suite aléatoire (météo, événements, pousses) repart du même point | PROUVÉ (mécanisme) | Sauver `rng.serialize()` et restaurer l'état |
| m3 | `world.ts:105, 142-143, 161, 174` | `wetness`, `tradeIncomeWindow`, `taxIncomeWindow`, `tickCount` ne sont pas sauvés (effets visuels et HUD brefs). `layoutVersion` repart à 1, alors que les bâtiments gardent un `entranceVersion` sauvé : une entrée en cache périmée peut redevenir « valide » quand le compteur retombe sur la même valeur | PROUVÉ / effet SUSPECTÉ faible | Retirer `entrance` et `entranceVersion` de la sérialisation, ou les remettre à zéro au chargement |
| m4 | `save.ts:110, 125-128` | `serialize` copie `output`, `entrance` et `entranceVersion` (inutile). `nextIds` est calculé comme `max(id) + 1` : l'id d'un bâtiment démoli peut être réutilisé | PROUVÉ / impact faible | Sauver les compteurs eux-mêmes |
| m5 | `save.ts:272, 292-301` | La couche `sim` importe `@capacitor/preferences` et `window.localStorage` : du code plateforme dans la simulation (contraire à l'esprit de la règle 1) | PROUVÉ | Déplacer l'adaptateur dans `src/platform/storage.ts` |
| m6 | `render/audio.ts:678-705`, `ui/stock.ts:28-44`, `game.ts:75, 408` | Les réglages sont en `localStorage` et la partie en Preferences. La qualité graphique n'est pas persistée : elle est redétectée à chaque lancement | PROUVÉ | Un seul module de préférences ; persister la qualité |
| m7 | `ui/panels.ts:2295` | `confirm()` natif pour « Nouvelle vallée », alors que `DESIGN.md` explique pourquoi on évite les fenêtres système dans la WebView, et que `ui/dialog.ts` existe | PROUVÉ | Passer par un dialogue DOM |
| m8 | Code mort | `clearSave` (`save.ts:327`), `availableResearch` (`sim/research.ts:192`), `inputGoods` (`sim/logistics.ts:14`), `Rng.serialize` et `deserialize`, `GameApi.hasSave` (jamais appelé par l'UI), le type d'événement `'wolves'` (`types.ts:281`, jamais implémenté, et contraire à « pas d'ennemis ») | PROUVÉ (grep) | Supprimer, ou utiliser `clearSave` pour purger les anciennes clés `therise.save.v3` à `v7` |
| m9 | `capacitor.config.ts:17-22` | Configuration `SplashScreen` alors que `@capacitor/splash-screen` n'est pas installé : elle est ignorée | PROUVÉ | Supprimer, ou installer le plugin |
| m10 | `android/build.gradle:11`, `app/build.gradle:47-54` | Classpath `google-services` et bloc Firebase inutiles | PROUVÉ | Supprimer |
| m11 | `android/app/src/androidTest/.../ExampleInstrumentedTest.java:24` | Vérifie le paquet `com.getcapacitor.app` au lieu de `com.ismacous.therise` : échouerait s'il était lancé | PROUVÉ | Corriger ou supprimer les deux tests d'exemple |
| m12 | `package.json` | `@capacitor/core` et `@capacitor/preferences` sont en `devDependencies` alors qu'ils sont embarqués dans le bundle (`dist/assets/web-*.js`) | PROUVÉ | Les passer en `dependencies` |
| m13 | `npm audit` | 14 vulnérabilités (4 critiques, 4 hautes, 6 modérées), **toutes dans des outils de dev** : vitest et tinypool, `@capacitor/cli` (via tar, glob, rimraf), cross-spawn, vite, esbuild, playwright 1.49. Rien n'est livré dans l'APK (`three` est sain) | PROUVÉ | Mises à jour majeures groupées avec la migration Capacitor : vite 5 → 6 ou plus, vitest 2 → 3 ou plus, playwright 1.66 |
| m14 | `npm outdated` | three 0.169 contre 0.187 ; vite 5.4 contre 8.4 ; vitest 2.1 contre 5.1 ; typescript 5.9 contre 7.0 | PROUVÉ | Pas urgent, sauf pour les CVE de dev |
| m15 | `android.yml:5, 103` | L'APK est compilé sur chaque push de chaque branche, sans attendre `ci.yml` (tests). Aucun bloc `permissions: contents: write` pour `action-gh-release` : la publication échoue si le jeton par défaut est en lecture seule. Artefacts gardés 30 jours | PROUVÉ / échec de publication SUSPECTÉ | `needs` sur les tests, ou `workflow_run` ; déclarer `permissions` |
| m16 | `capacitor.config.ts:13` | `webContentsDebuggingEnabled: false` même pour les builds de test : impossible d'inspecter la WebView d'un testeur | PROUVÉ | Le laisser vrai pour la variante debug |
| m17 | `MainActivity.java:26` | `FLAG_KEEP_SCREEN_ON` reste actif même jeu en pause | PROUVÉ | Le lever en pause ou après N minutes d'inactivité |
| m18 | `values/styles.xml:16-17` | `windowTranslucentStatus` et `windowTranslucentNavigation` sont dépréciés | PROUVÉ | À nettoyer lors de la migration vers la cible 35 et plus |
| m19 | `scripts/{screenshot,stress,ranks,playthrough}.mjs:11-16` | Chemin Chromium figé sur `/opt/pw-browsers/chromium-1194/…`, absent de l'environnement actuel (seul `chromium-1243` est présent) : les commandes de `CLAUDE.md` échouent sans `CHROME_PATH` | PROUVÉ | Laisser Playwright résoudre le binaire, ou chercher `chromium-*` |
| m20 | `vite.config.ts:9` | `chunkSizeWarningLimit: 2000` masque l'avertissement de taille | PROUVÉ | Le ramener vers 600 ; le chunk three est déjà isolé |
| m21 | `tsconfig.json` | Strict, mais sans `noUncheckedIndexedAccess`, très utile avec les nombreux `Record<GoodId, …>` partiels | PROUVÉ | À activer progressivement |
| m22 | Fichiers géants | `ui/panels.ts` (2 307 lignes, 10 sections), `render/buildings.ts` (1 892), `data/buildings.ts` (1 496, données : acceptable), `sim/world.ts` (1 184) | PROUVÉ | Voir §2 |

---

## 2. Qualité du code

### Découpage proposé des gros fichiers

- **`src/ui/panels.ts`** est déjà découpé en sections (`// ── Build`, `Research`, `Trade`, `People`, `Resources`, `Economy`, `Village overview`, `Selected building`, `Selected villager`, `Settings`). On peut le scinder en `ui/sheets/{build,research,trade,people,stock,economy,village,building,villager,settings}.ts`, plus un `ui/sheets/common.ts` (`statChip`, `miniBar`, `goodChip`, `glyphFor`, `colorFor`). `renderBuilding` fait à lui seul environ 420 lignes (1623-2047) : le découper en sous-blocs équipe, stock, recette, amélioration et démolition.
- **`src/render/buildings.ts`** contient 76 fonctions et 5 sections : `Archetypes` (701-1379), `Small details` (1379-1509), `Construction and ruins` (1509-1558), `Rank marks` (1558-1610), `Character props` (1610 et suivantes). Le scinder en `render/buildings/{cache,archetypes,details,ruins,ranks,props}.ts`.
- **`src/sim/world.ts`** contient ids, notifications, placement (294-549), ruines et démolition (549-735), affectation (735-804), stockage (804-989) et utilitaires. Placement, ruines et stockage pourraient devenir des modules de fonctions `(world, …)`, comme `build.ts` ou `logistics.ts` le font déjà.

### Couverture de tests (mesurée avec `@vitest/coverage-v8` 2.1.9, installé hors du dépôt)

- `src/data` : 100 %. `src/sim` : 86 % des lignes en moyenne.
- Points faibles dans `sim` : `research.ts` 62 %, `nature.ts` 66 % (forestier et plantation de pousses non couverts), `logistics.ts` 70 %, `save.ts` 73 % (**adaptateur de stockage, lignes 268-330, non testé du tout**), `events.ts` 78 %, `spatial.ts` 77 %.
- `src/render` : 7 % (seuls `buildings.ts` via un test de cache, `meshBuilder` et `palette` sont touchés). `src/ui`, `src/game.ts` et `src/main.ts` : **0 %**, aucun test.
- Scénarios absents : rechargement dans un contexte de modules neuf (aurait trouvé M1), sauvegarde corrompue ou d'une autre version via `readSave` et `main.ts`, migration, sauvegarde pendant un incendie, une épidémie, un chantier d'amélioration ou de démolition, ou avec un tri d'entrepôt, et stabilité de `worldgen` (M6).
- Les tests UI et rendu reposent uniquement sur les scripts Playwright manuels (`scripts/*.mjs`), qui ne sont pas lancés en CI.

---

## 3. Fiche Play Store : ce qui manque pour publier

`store/` ne contient que `icon-512.png` (généré par `scripts/make-icons.mjs`). Il manque :

1. **Un AAB signé** avec une clé d'upload, l'inscription à Play App Signing, et un `versionCode` incrémental (M3, C1).
2. **`targetSdk` 35 ou 36** (M2).
3. **Le graphique de présentation** 1024×500 (obligatoire).
4. **Des captures d'écran** : au moins 2 pour téléphone, et 7 pouces / 10 pouces conseillées pour une application jouable en paysage. `scripts/screenshot.mjs` peut les produire.
5. **Une description courte** (80 caractères maximum) et une **description complète** (4 000 maximum), en français, puis éventuellement en anglais.
6. **Une politique de confidentialité** (URL publique) et le **formulaire Data safety** (ici : aucune donnée collectée, aucun réseau ; la permission `INTERNET` est pourtant déclarée, il faudra le justifier ou la retirer si le jeu est vraiment hors ligne).
7. **Le questionnaire de classification du contenu** (IARC), la catégorie (Jeux, Simulation), les coordonnées du développeur et le public cible (pas destiné aux enfants, sinon la politique Familles s'applique).
8. **Pour un compte développeur personnel récent** : un test fermé avec 12 testeurs pendant 14 jours avant la production.
9. Recommandé : des notes de version par version, un `whatsnew` dans `store/`, et Fastlane `supply` ou `r0adkll/upload-google-play` pour automatiser l'envoi.

---

## 4. Historique (39 commits, 18 et 19/09/2026, puis plus rien pendant environ 3 mois)

Deux auteurs : Claude (24 commits) et le propriétaire du dépôt (15). Aucun tag, deux branches `claude/*`.

**Jour 1 (18/09)** : le socle de simulation complet, testé en headless (10 400 lignes d'un coup) ; le rendu low poly procédural ; l'UI mobile, la sauvegarde, le packaging Capacitor et la CI ; les objectifs guidés ; la correction du workflow APK (paquet SDK « tools ») ; la couleur d'icône dupliquée ; la mini-carte et l'aide à la pose ; **la simulation 7 fois plus rapide** (14,6 → 1,1 ms) et les incendies qui s'éteignent ; `CLAUDE.md` et un hook ; le nettoyage du code mort ; **le bug d'écrasement des coordonnées par `Object.assign`** (et la sauvegarde v4) ; une équipe par filon ; les journées de 12 minutes ; l'affectation manuelle et l'amélioration sur place ; le placement avec validation.

**Jour 2 (19/09)** : l'arbre de recherche en 5 ères payé par l'impôt ; la page Économie (et 4 causes d'exode corrigées) ; les silhouettes par niveau ; l'UI sans emoji ; le son synthétisé, les chemins d'usure et les ornements ; la dénomination ; le forestier dans le camp et le moulin dans le champ ; les tournées des entrepôts ; le commerce sans boucle d'arbitrage ; la pluie ; les ruines et la démolition ; la cadence mesurée ; les épingles d'état ; la courbe de recherche ; le ravitaillement par métier ; le tri d'entrepôt ; la carte plein écran ; le report des événements néfastes ; la documentation.

**Ce qui semble inachevé ou fragile** :
- la chaîne de **publication** n'a jamais servi (aucun tag, release non signée, pas d'AAB, fiche vide) ;
- la **sauvegarde** évolue par ruptures (v3 → v8 en deux jours, sans migration) ;
- la **migration Capacitor et SDK** n'a pas été faite, alors que la cible 34 est périmée pour le Play Store ;
- le bouton retour Android ne fonctionne pas ;
- les docs (`README`, `DESIGN`, `ROADMAP`) ont pris du retard sur le code (voir ci-dessous) ;
- tous les éléments « Ensuite » de `ROADMAP.md` sont absents (vérifié par grep : ni chevaux, ni verger ou rucher, ni pont ou gué, ni gel ou crues, ni fêtes, ni classes sociales, ni files de construction, ni sauvegardes multiples) — c'est cohérent avec le statut de feuille de route.

---

## 5. Prévu ou annoncé dans `DESIGN.md` / `README.md`, mais absent ou différent dans le code

| Document | Annonce | Réalité dans le code | Statut |
|---|---|---|---|
| README « Contrôles » | « Toucher un villageois : le suivre » | Aucun suivi de caméra : un marqueur de sélection (`game.ts:478-484`) et un recentrage ponctuel depuis la liste (`panels.ts:967`) | PROUVÉ (aucun code de suivi image par image) |
| README « Boucle de jeu » §4 | « Les points de recherche tombent tout seuls, lentement. La Maison des érudits accélère tout » | Aucune progression sans université dotée d'érudits (`sim/research.ts:31-44`). Le bâtiment s'appelle « Université » ; la « Maison des érudits » n'existe pas | PROUVÉ |
| README « Fabriquer l'APK » | « Un tag `v*` publie une release avec l'APK » | La release reçoit un APK debug et un APK release **non signé** ; aucun tag n'a jamais été créé | PROUVÉ |
| README « Performances » | 1,1 ms par tick pour 410 habitants | Les commits ultérieurs annoncent 0,73 puis 0,41 ms ; le tableau n'a pas été mis à jour | PROUVÉ (doc périmée) |
| DESIGN §4 | « un métier attribué automatiquement selon la priorité des bâtiments » | Affectation **manuelle** (commit `c7b58de`). Le même §4 le dit plus bas : la doc se contredit | PROUVÉ |
| DESIGN §10 | « Porteurs : 25 % des adultes au maximum » | Quota supprimé (le §4 le dit aussi) | PROUVÉ |
| DESIGN §6 | « un jour = 120 s, une saison = 6 jours, une année = 24 jours » | `DAY_SECONDS = 720`, `DAYS_PER_SEASON = 3`, soit une année de 12 jours (le §10 dit bien 720 s) | PROUVÉ |
| DESIGN §3 | « Sept familles montent en gamme » | Le tableau en liste 8. Le code a en plus chasse → pavillon de chasse, et mines de charbon, de fer et d'or → mine profonde | PROUVÉ |
| DESIGN §7 | Tableau des événements | Un paragraphe sur la fièvre est inséré au milieu du tableau Markdown, qui s'affiche cassé. Le type `'wolves'` existe sans implémentation | PROUVÉ |
| ROADMAP | « 17 objectifs guidés » | `OBJECTIVES.length === 18` | PROUVÉ |
| ROADMAP « déjà dans le jeu » | « Sauvegarde automatique » | Présente, mais sans résilience (C3) ni migration ; un seul emplacement | PROUVÉ |
| CLAUDE.md | Commandes `scripts/*.mjs` | Chemin Chromium figé, absent de l'environnement actuel (m19) | PROUVÉ |

Ce qui a été vérifié et est **conforme** : 68 bâtiments, 34 ressources, 51 recherches, 35 métiers, 10 partenaires ; 5 ères (8, 9, 8, 13 et 13 études, dans la fourchette « 7 à 13 ») ; 0,6 par érudit et ×1,35 avec chandelles ; garde-manger de départ de 165 (120 baies et 45 pains) ; soupape d'auto-portage (40 % d'espace libre) ; logement près du travail ; pluie qui fait baisser le moral (−4, −9 en tempête) ; seuils de vivres dans `villagers.ts` ; coupure du son dans les options ; renommage du village et des villageois ; 3 niveaux de qualité.

---

## 6. Sondes utilisées (dans le scratchpad, hors dépôt)

- `probe/t/reload.repro.ts` : prouve la collision d'identifiants après rechargement (M1).
- `probe/t/timing.repro.ts` : mesure `serialize`, `deserialize` et `generateWorld` (M5).
- `probe/counts.ts`, `probe/eras.ts` : comptage des catalogues et des ères (`npx vite-node`).
- `probe/land.mjs` : captures portrait et paysage (`portrait.png`, `paysage.png`).
- `cov/` : vitest 2.1.9 et `@vitest/coverage-v8`, lancés sur `tests`.
