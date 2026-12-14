# Audit rendu 3D, audio et performances client — The Rise

> **Note de reprise.** Rapport produit par un agent d'audit le 14/12/2026 sur le commit `4f97bbb`. Les scripts cités sont versionnés dans `docs/audit/repro/` et se lancent depuis la racine du dépôt avec `node docs/audit/repro/run.mjs <dossier>/<script>.ts` (TypeScript headless). Les captures et sorties JSON citées sous `audit-out/` ne sont pas versionnées : relancez le script correspondant pour les régénérer. Synthèse et plan de reprise : `docs/AUDIT.md`.

Périmètre : `src/render/*` (+ `src/game.ts` pour le cycle de vie, qui pilote le rendu et l'audio).
Aucun fichier du dépôt n'a été modifié (`git status` propre). `dist/` existant servi par
`npx vite preview --port 4176` (arrêté en fin d'audit).

Légende : **PROUVÉ** = reproduit par mesure, capture ou calcul exact ; **SUSPECTÉ** = déduit du code,
non reproduit (souvent parce que l'environnement headless ne le permet pas).

## 1. Méthode et mesures

- Chromium headless Playwright (global, `chromium.launch()` sans options) → WebGL via **ANGLE/SwiftShader**
  (rendu logiciel) : les temps GPU/frames sont pessimistes ; les temps **JS** sont, eux, représentatifs
  d'un CPU desktop (un S25 Ultra est typiquement 1,5–3× plus lent en JS mono-thread).
- Viewport 412×915, DSF 1 (DSF 2 pour les gros plans). Profil « S25 Ultra » simulé : DSF 3,5,
  `deviceMemory=8`, `hardwareConcurrency=8`.
- Instrumentation injectée avant chargement : compteurs `createBuffer/deleteBuffer`, `createTexture/…`,
  `createProgram/…`, `createFramebuffer/…`, tous les `draw*` WebGL (y compris passe d'ombre), nœuds Web
  Audio, écouteurs `window`/`document`/`canvas`. Mémoire JS via CDP (`HeapProfiler.collectGarbage` puis
  `Performance.getMetrics`).
- Ville de stress identique à `scripts/stress.mjs` : 240 bâtiments posés (253 au total), 410 habitants.
- Scripts : `docs/audit/repro/render/*.cjs` ; résultats bruts JSON dans
  `audit-out/render/*.json` ; captures PNG dans le même dossier.

### Chiffres clés

| Mesure | Valeur |
|---|---|
| Vallée neuve : draw calls (info) / triangles / géométries / textures / programmes | 30 / 54 164 / 49 / 1 / 14 |
| Ville 410 hab., distance 20 : appels GL réels avec ombres / sans ombres | **367 / 80** |
| distance 40 | **426 / 136** |
| distance 70 | **544 / 242** |
| distance 105 (zoom max) | **625 / 307** ; 333 726 triangles passe principale |
| `renderer.info.render.calls` | n'inclut **pas** la passe d'ombre (stress.mjs sous-estime d'≈ 2×) |
| Meshes dans la scène / projetant une ombre | 412 / 336 |
| Géométrie de props (arbres, rochers…) | 973 398 vertices non indexés = 324 466 triangles |
| Mémoire vertex retenue côté CPU (ArrayBuffers, hors tas JS) | **42,3 Mo** dont props 31,7 Mo, terrain 8,9 Mo (même volume côté GPU) |
| Reconstruction d'un chunk de props dense (43 008 vertices) | **5,15 ms** (budget 2 chunks/frame → ~10 ms) |
| `renderer.update()` moyen en ville active (×4) | 6,33 ms dont **props.flush 4,14 ms**, villagers 0,71, buildings.sync 0,45, pins 0,18 |
| `render()` (soumission JS, SwiftShader) | 4,85 ms ; `sim.update` 31 ms/frame à ×4 (hors périmètre) |
| Changement de saison (tous chunks sales) | 38 frames impactées, moyenne 5,8 ms, pic **13,3 ms** de JS en plus |
| Repeinture terrain (saison) | 18 buffers GL créés, **0 supprimé** |
| Coût `Color.set('#…')` villageois (410 × 3 × 60 fps) | 13,4 ms CPU par seconde |
| Tas JS : vallée neuve → ville → +60 s à ×4 | 6,8 → 9,8 → 11,7 Mo (en pause : 8,98 → 9,17 Mo en 15 s) — pas de fuite JS notable |
| Profil S25 Ultra simulé | qualité `high`, pixelRatio **2** (DPR 3,5 plafonné), canvas 824×1782 = 1,47 Mpx, antialias **off**, ombres 2048 PCFSoft |
| Pinch (CDP touch) | écartement 34 → 12,75, pincement → 34 ; micro-pincement < 10 px : 0 tap parasite |
| Perte de contexte WebGL (WEBGL_lose_context) | `preventDefault` posé par three, restauration OK, rendu repris (capture 60) |
| Audio : visibilitychange hidden → visible | `suspended` → `running` (OK) |
| Audio en sourdine | contexte **toujours `running`**, gain maître 0 |
| 3 × « Nouvelle partie » | `keydown` 3 → 9, `resize` 1 → 4, `orientationchange` 1 → 4 ; FBO créés 4 / supprimés 0 ; textures 20 / 0 ; programmes 56 / 24 ; buffers vivants 202 → 330 |

## 2. Constats

### CRITIQUE

**C1 — L'eau est noire en plein jour (et ignore jour/nuit, brouillard et exposition).** PROUVÉ
- `src/render/water.ts:57` écrit `gl_FragColor = vec4(col, uOpacity)` brut : un `ShaderMaterial` sans
  `#include <tonemapping_fragment>` / `<colorspace_fragment>` / chunks de fog ne reçoit ni conversion
  linéaire→sRGB, ni tone mapping, ni exposition, ni brouillard. Les uniformes viennent de la palette, déjà
  doublement linéarisée (voir M1) → triple assombrissement.
- Mesure : eau de jour (1, 11, 22) et de nuit (1, 9, 21) quasi identiques, au lieu de #2d6480 (45,100,128)
  / #5aa0b4 attendus. Captures `54-water-day.png`, `02-city-zoomout.png` (lac = trou noir à 15 h 20),
  `30-storm-day.png` / `56-water-night-far.png` (le paysage se voile, le lac reste un aplat sombre).
- En plus : `water.ts:54` produit des lignes d'« écume » parfaitement rectilignes qui traversent tout le lac
  (lecture « scanlines »), et la « lueur » `uSun * crest` fait une tache brunâtre sur noir.
- Piste : ajouter `fog: true` + `uniforms: UniformsUtils.merge([UniformsLib.fog, …])` et les includes
  `fog_pars_*`, `fog_fragment`, `tonemapping_fragment`, `colorspace_fragment` ; moduler la couleur par une
  lumière ambiante/solaire passée en uniforme ; ne pas re-linéariser les couleurs (M1). Alternative simple :
  `MeshLambertMaterial` transparent + `onBeforeCompile` pour la houle.

### MAJEUR

**M1 — Toutes les couleurs sont linéarisées deux fois.** PROUVÉ
- `src/render/palette.ts:24` `new Color(hex).convertSRGBToLinear()` ; même motif 116 fois dans
  `buildings.ts`, `props.ts`, `markers.ts`, `villagerRenderer.ts:105-109`, `fauna.ts`, `renderer.ts`
  (ciel, lune, nuit), `buildingRenderer.ts` (halos). Avec three r169, `ColorManagement.enabled === true` :
  `new Color('#6d9e48')` stocke déjà (0,153 ; 0,342 ; 0,065) ; le second `convertSRGBToLinear()` donne
  (0,020 ; 0,096 ; 0,005), soit l'équivalent sRGB **#275711** (vérifié en Node sur le three du dépôt).
- Effet mesuré : herbe rendue (32,104,5) au lieu d'un vert mousse (109,158,72) ; murs à l'ombre quasi noirs
  (captures 20, 30, 31). Les commentaires de `renderer.ts` sur la nuit (« a saturated blue light multiplies
  every albedo … down to nothing », exposition 2,05) compensent en réalité ce bug.
- Mélange incohérent : les constructeurs de lumières (`new HemisphereLight(0xbcd8f0…)`) ne sont convertis
  qu'une fois, les halos (`glowColor.copy(light.color).convertSRGBToLinear()`) deux fois.
- Piste : supprimer tous les `convertSRGBToLinear()` (ou passer `ColorManagement.enabled = false` en tête de
  `main.ts`, plus rapide mais à assumer), puis **retoucher l'éclairage** (exposition, `NIGHT_EXPOSURE`,
  intensités) avec `scripts/ranks.mjs` et `screenshot.mjs` : la direction artistique a été réglée sur
  le bug.

**M2 — Un draw call par bâtiment, doublé par la passe d'ombre.** PROUVÉ
- `buildingRenderer.ts:103-121` : un `Group` + `Mesh` (+ rotor) par bâtiment, `castShadow = true`
  (`:108`). La géométrie est partagée par le cache, mais pas l'appel de dessin. Villageois, faune, pins,
  particules sont en `frustumCulled = false` (`villagerRenderer.ts:57`, `fauna.ts`, `markers.ts`) et
  dessinés aussi dans la passe d'ombre.
- Mesures (410 hab.) : 426 appels GL à distance 40 (136 principaux + 290 ombre), **625 au zoom max**.
  `renderer.info.render.calls` ne compte que la passe principale : le chiffre de `stress.mjs` est trompeur.
- Piste : un `InstancedMesh` (ou `BatchedMesh`, dispo en r169) par clé de cache `(type,état,niveau,stade)` ;
  `shadowMap.autoUpdate = false` + `needsUpdate` quand le soleil a bougé de >0,5° ou qu'un bâtiment change ;
  bornes englobantes calculées pour les InstancedMesh au lieu de `frustumCulled = false` ; ajouter le
  comptage de la passe d'ombre dans `stress.mjs` (`info.autoReset = false` + reset manuel).

**M3 — Les props sont reconstruits en continu et pèsent lourd en mémoire.** PROUVÉ
- `props.ts:69-117` reconstruit tout un chunk 26×26 (MeshBuilder en `number[]`, puis `Float32Array`,
  `computeVertexNormals`, nouveaux buffers GPU) à chaque abattage / plantation (`world.ts:781/795`).
  Un chunk dense coûte **5,15 ms** ; budget 2/frame → ~10 ms. En ville active, `props.flush` = **4,1 ms/frame
  en moyenne** (65 % de `renderer.update`). Changement de saison : 64 chunks terrain + 64 props → 38 frames
  à 5,8 ms en moyenne, pic 13,3 ms (desktop) — saccade visible sur téléphone.
- 973 k vertices non indexés pour les props = 31,7 Mo gardés en RAM JS (attributs jamais libérés) + autant
  en VRAM ; 42 Mo au total pour la scène.
- Piste : arbres/rochers en `InstancedMesh` par variante (quelques milliers d'instances, un `setMatrixAt` par
  changement au lieu d'un chunk entier) ; à défaut, budget en **millisecondes** et non en chunks, mise à jour
  en place des attributs, `attr.onUpload(() => attr.array = null)` pour libérer la copie CPU des chunks
  statiques ; indexer les géométries (≈ ÷3 vertices).

**M4 — Coût des ombres et absence de plafond de FPS pour un mobile.** PROUVÉ (configuration) / SUSPECTÉ
(impact thermique réel, non mesurable ici)
- `renderer.ts:40` preset `high` = ombres 2048 en `PCFSoftShadowMap` (`:133`), recalculées à chaque frame,
  sur un cadre qui suit la cible (pas d'alignement au texel → scintillement des bords d'ombre en panoramique,
  SUSPECTÉ). Le S25 Ultra simulé tombe en `high` (`game.ts:29-35`).
- `game.ts:416-426` : boucle `requestAnimationFrame` sans limitation : sur un écran 120 Hz, le jeu de
  gestion rend 120 images/s (GPU + batterie + chauffe).
- Le pixel ratio, lui, **est** plafonné (2 en high, 1,47 Mpx) : pas de bug DPR 3,5.
- Piste : `PCFShadowMap` + 1024/1536 sur mobile ; mise à jour d'ombre au plus à 10–15 Hz ; plafond 60 fps
  (sauter une frame rAF sur deux si `dt < 12 ms`) ; résolution dynamique si `frameMs` dépasse un seuil.

**M5 — En sourdine, l'audio continue de tourner.** PROUVÉ
- `audio.ts:157-161` + `:169-173` : `setMuted(true)` ne fait que `gain → 0`. Mesuré : `ctx.state === 'running'`,
  6 `AudioBufferSourceNode` en boucle + 5 filtres continuent d'être calculés par le thread audio (réveil CPU,
  batterie). Par ailleurs `pageshow`/`resume` (`game.ts:575-579`) relancent le contexte même en sourdine.
- Piste : `ctx.suspend()` quand muet (et ne pas `resume()` si `muted`) ; `ctx.resume()` au démuting.

**M6 — « Nouvelle partie » / « Charger » empile les écouteurs et ne libère pas le GPU.** PROUVÉ
- `game.ts:403` rappelle `wireInput()` qui rajoute `resize`, `orientationchange`, `keydown` sur `window` et
  `pointerup` sur le canvas (`game.ts:124-127`) sans jamais les retirer. Après 3 parties : `keydown` ×4
  côté jeu (`window:keydown` 3 → 9 avec l'UI) ; **la barre d'espace ne met plus en pause** (4 bascules = 0 ;
  mesuré `speed 1 → 1`). Avec une seule nouvelle partie, 2 bascules : même bug.
- `GameRenderer.dispose()` (`renderer.ts:345-359`) ne libère ni la shadow map (`sun.shadow.dispose()`), ni
  les `InstancedMesh` (`mesh.dispose()` jamais appelé pour villageois, faune, particules, halos → les buffers
  `instanceMatrix/instanceColor` restent), ni les géométries du cache de silhouettes (`buildings.ts:30`,
  `disposeEntry` vide `buildingRenderer.ts:224`), alors que le **même** contexte WebGL est réutilisé par le
  nouveau `WebGLRenderer`. Mesuré sur 3 parties : framebuffers 4 créés / 0 supprimés, textures 20 / 0,
  programmes 56 / 24, buffers vivants 202 → 330. Ces objets ne partent qu'au GC (non déterministe) ; la shadow
  map 2048² seule pèse ~16 Mo de VRAM par génération. Côté DOM, nœuds 236 → 287 et écouteurs JS 100 → 136
  (UI, hors périmètre).
- Piste : séparer `wireInput()` (une fois, au constructeur) de la reconnexion au renderer ; ou garder les
  `removeEventListener` dans une liste ; dans `dispose()` : `sun.shadow.dispose()`, `mesh.dispose()` pour
  chaque `InstancedMesh`, et soit conserver le renderer entre deux parties (recommandé : même canvas, même
  contexte), soit vider le cache de silhouettes.

**M7 — Accessoires enterrés dans les murs et cheminées flottantes (règle yardDepth/yardZ).** PROUVÉ
(géométrie + captures)
- Huttes 2×2 (`buildHut`, murs jusqu'à ±0,825) : `buildings.ts:111-112` (cabane : tas de bûches à z≈0,5,
  seau à z≈0,6, hauteur 0,22) ; `:118` (chaumière niv. II : 3 tonneaux en (−0,5…−0,1 ; 0,1…0,5), hauteur 0,4 <
  mur 0,92) ; `:179` (forestier : tonneau en (0,55 ; 0,55)). Tous entièrement **à l'intérieur** de la boîte
  des murs, donc invisibles : la chaumière II n'a aucun tonneau visible (`71-front-cottage.png`).
- Ateliers (`buildWorkshop`, façade à z = `workshopFront`) : `addChimney` (`:1427`) commence à **y = 0,8**,
  et boulangerie `:393`, fonderie `:345`, chandelier `:507` le placent à `D/2 − 0,4/0,6`, c'est-à-dire
  **dans la cour**, devant la façade (boulangerie 2×2 : façade z = 0,25, avant-toit 0,43, cheminée 0,46–0,74).
  Résultat : une colonne de briques suspendue à 0,8 m au-dessus de la cour, qui crève l'avant-toit
  (`70-side-bakery.png`, `71-front-bakery.png`) ; la fumée en sort.
- Piste : poser ces accessoires avec `yardZ(D)` / hors de l'emprise des murs ; placer les cheminées
  d'atelier à `z = zc − d/4` (sur le toit) ou les faire partir de `y = 0` ; ajouter un test qui vérifie
  qu'aucun accessoire n'est inclus dans la boîte des murs.

### MINEUR

| # | Fichier:ligne | Constat | Statut | Piste |
|---|---|---|---|---|
| m1 | `buildings.ts:722`, `:795` | Poteaux d'angle dont la face extérieure est coplanaire au mur (`w/2 − 0,06 ± 0,06`) → z-fighting en pointillés, poteaux invisibles | PROUVÉ (`51-crop-zfight.png`, `70-side-bakery.png`) | décaler de +0,01 vers l'extérieur ou réduire le mur |
| m2 | `effects.ts:191`, `:186-200` | Fumée = quads carrés opaques (pas d'alpha radial), `MeshBasicMaterial` non éclairé et tone-mappé → carrés blancs lumineux la nuit (expo 2,05) | PROUVÉ (`20-night-village`, `52-…`) | sprite rond (alpha procédural en `onBeforeCompile` ou `ShaderMaterial`), teinte × lumière ambiante, `toneMapped:false` |
| m3 | `buildingRenderer.ts:177` | Halo de fenêtre orienté `(-π/3,0,0)` en monde, sans la rotation du bâtiment : pour `rotation = 2`, produit scalaire normale/caméra −0,10 à pitch 0,42 (face arrière, éliminé) et 0,12 à 0,64 (quasi de profil) | PROUVÉ (calcul) | billboard (quaternion caméra comme `markers.ts`) ou `rotation.y = yaw` |
| m4 | `terrain.ts:195-197` | Reconstruction d'un chunk : `setAttribute(new BufferAttribute)` sur la géométrie existante, l'ancien buffer GL n'est jamais supprimé (18 créés / 0 supprimés pour une saison) | PROUVÉ | le nombre de vertices est constant : `attr.array.set(…)` + `needsUpdate` |
| m5 | `sim/nature.ts:15-17` (+ `props.ts`) | La croissance des jeunes arbres, la repousse des baies et l'usure des rochers ne poussent pas de `nodeChanges` → un sapling reste minuscule tant qu'aucun autre nœud du chunk ne change | PROUVÉ (code) | pousser un changement quand `growth` franchit un palier (0,25/0,5/0,75/1) |
| m6 | `renderer.ts:209-224`, `:231-232` | Le mélange de palette en fin de saison n'affecte que ciel/lumières ; sol et arbres basculent d'un coup, 2 chunks par frame → « vague » de chunks visible (≈ 32 frames) | PROUVÉ (code + mesure 38 frames) | appliquer le mélange via uniform/teinte matériau plutôt qu'en vertex colors |
| m7 | `renderer.ts:301` | Le soleil garde 100 % d'intensité sous l'orage (seuls hémi/ambiante sont atténués) → ombres dures et murs noirs sous la pluie | PROUVÉ (`30-storm-day.png`) | multiplier par `rainDim`, adoucir/désactiver les ombres en orage |
| m8 | `effects.ts:48` | `gl_PointSize` en pixels physiques sans facteur `pixelRatio` → gouttes 2× plus petites en `high` qu'en `low` ; flocons énormes près de la caméra (pas de clamp) | PROUVÉ (code) / capture `31-snow-day` | uniform `uPixelRatio`, `min(…, 48.0)` |
| m9 | `effects.ts:188`, `:220` | `spawnTimers` jamais purgé (entrées des bâtiments détruits) ; clé string `buildingVisual()` recalculée par bâtiment et par frame | PROUVÉ (73 entrées pour 251 bâtiments) | purger dans `sync`, mettre `smoke` dans l'entrée du renderer |
| m10 | `villagerRenderer.ts:105-109` | `Color.set('#…')` (parse CSS) ×3–4 par villageois et par frame + ré-upload complet de `instanceColor` à chaque frame : 13,4 ms/s CPU à 410 hab. | PROUVÉ (mesure) | précalculer les couleurs linéaires (table), n'écrire `instanceColor` que si l'ordre/métier change |
| m11 | `buildingRenderer.ts:73-99` | `sync()` alloue un `Set` et recalcule `fieldStage` pour tous les bâtiments chaque frame (0,45 ms) | PROUVÉ (mesure) | ne synchroniser que sur événement ou à 10 Hz |
| m12 | `markers.ts:47-48`, `:150` | « the nearest ones win » non implémenté : les 90 premiers de la liste gagnent ; pins `toneMapped` → délavés la nuit | PROUVÉ (code) | trier par distance caméra ; `toneMapped:false` |
| m13 | `fauna.ts:48` | Animal immobile : `atan2(0,0)` → tous orientés pareil, rotation qui saute à l'arrêt | PROUVÉ (code) | garder le dernier cap |
| m14 | `renderer.ts:123` | `antialias` figé à la création : passer de `high` à `low` en jeu laisse l'AA coupé à pixelRatio 1 | PROUVÉ (code) | recréer le renderer ou FXAA/SMAA léger |
| m15 | `camera.ts:156` | Inertie = déplacement par événement × 6, indépendant du temps → flick plus ou moins long selon la fréquence des `pointermove` (60/120 Hz) | PROUVÉ (code) | vitesse = Δ / Δt lissée |
| m16 | `camera.ts:245-285` | Zoom pincé centré sur la cible, pas sur le point entre les doigts ; une dérive verticale du point milieu pendant un pinch change le pitch involontairement ; `getBoundingClientRect()` à chaque `pointermove` (`:144`) | PROUVÉ (code) ; ergonomie SUSPECTÉ | zoom vers le point pincé, seuil d'intention (pinch vs tilt), cacher le rect sur `resize` |
| m17 | `audio.ts:339-345` | 4 `setTargetAtTime` par frame (≈42/s en headless, ~480/s à 120 fps) : la timeline d'automatisation peut s'allonger selon l'implémentation | SUSPECTÉ | n'appeler qu'à 4–10 Hz, ou `cancelScheduledValues` avant |
| m18 | `audio.ts:372`, `:574-640` | Cloche jouée au premier `update` après chargement d'une sauvegarde (`lastDay` part de 0) ; `bird()`/`thunder()` contournent `MAX_VOICES` ; écouteurs `unlock` (`game.ts:89-92`) jamais retirés | PROUVÉ (code) | initialiser `lastDay` au jour courant, passer par `play()` |
| m19 | `buildings.ts:794-823` | Bandes d'acné d'ombre légères sous les avant-toits (bias/normalBias pour un frustum jusqu'à ±110) | PROUVÉ (`51-crop-acne.png`, faible) | bias proportionnel à `shadowSpan` |
| m20 | `effects.ts:358-368` | Cercle de rayon/sélection plat à `y + 0,05` : enterré dans les pentes | SUSPECTÉ | projeter sur le terrain ou `depthTest:false` |

### Points vérifiés et sains

- **Perte de contexte WebGL** : three pose `preventDefault()` et restaure ; rendu repris après
  `restoreContext()` (`60-after-context-restore.png`). Aucun handler applicatif (pas d'indicateur, pas de
  pause de la simulation pendant la perte) : à documenter, ne pas régresser (ne pas retirer le canvas).
- **Cycle de vie audio** : `visibilitychange`/`pagehide`/`freeze` suspendent, `visible` reprend (mesuré).
- **Pixel ratio** : `min(devicePixelRatio, preset)` → 2 au maximum (pas de rendu en DPR 3,5).
- **Tactile** : `touch-action: none` sur le canvas (`styles.css:59`), pinch fonctionnel, pas de tap
  parasite après un micro-pincement, `pointercancel` géré, écouteurs caméra correctement retirés.
- **Mémoire JS** : pas de fuite notable en pause (≈ +0,2 Mo / 15 s) ; nœuds Web Audio one-shot libérés par
  le GC (4 créés en 20 s, voix revenues à 0).

## 3. Captures (toutes dans `audit-out/render/`)

- `01-fresh-day.png`, `10-day-village.png` : jour, couleurs saturées/sombres (M1), fumée carrée (m2).
- `02-city-zoomout.png`, `03-city-40.png` : ville de 410 hab. ; lac noir de jour (C1), tapis de pins (m12).
- `20-night-village.png`, `21/22-night-close-*.png`, `52/53-night-rot2-*.png` : nuit, fumée blanche (m2).
- `30-storm-day.png`, `31-snow-day.png` : orage (ombres dures m7, lac non voilé C1), neige (m8).
- `50-cottage-corner-*.png`, `51-carpenter-front.png`, `51-crop-zfight.png`, `51-crop-acne.png` : m1, m19.
- `54-water-day.png`, `55-water-night.png`, `56-water-night-far.png` : C1.
- `60-after-context-restore.png` : restauration du contexte.
- `70-side-*.png`, `71-front-*.png` : cheminée flottante, tonneaux absents (M7).
- `40-color-*.png` : comparaison tone mapping/ombres pour M1.

## 4. Priorités suggérées

1. C1 + M1 ensemble (même chantier colorimétrique, puis réglage de l'éclairage avec `ranks.mjs`).
2. M6 (bug fonctionnel barre d'espace + fuite à chaque partie) — correctif court.
3. M5 (sourdine = `suspend`) — correctif court.
4. M7 + m1 (géométrie) — correctifs courts dans `buildings.ts`.
5. M2/M3/M4 (perf : instancing bâtiments et props, ombres à fréquence réduite, plafond 60 fps), à
   valider avec un `stress.mjs` qui compte aussi la passe d'ombre.
