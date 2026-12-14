# The Rise — Audit interface et expérience joueur

> **Note de reprise.** Rapport produit par un agent d'audit le 14/12/2026 sur le commit `4f97bbb`. Les scripts cités sont versionnés dans `docs/audit/repro/` et se lancent depuis la racine du dépôt avec `node docs/audit/repro/run.mjs <dossier>/<script>.ts` (TypeScript headless). Les captures et sorties JSON citées sous `audit-out/` ne sont pas versionnées : relancez le script correspondant pour les régénérer. Synthèse et plan de reprise : `docs/AUDIT.md`.

Date : 2026-12-14. Périmètre : `src/ui/*`, `src/game.ts`, `src/main.ts`, `index.html` (+ manifeste Android pour le comportement système).
Méthode : lecture du code, puis vraies parties dans `dist/` via `vite preview` (port 4175) et Playwright 1.63 / Chromium 158 headless,
viewport 412×915 (et 360×780, 915×412), `isMobile`, `hasTouch`, DPR 2, graine figée (`vallee-1700000000000`, village « Roquebrune »).
Toutes les captures sont dans `audit-out/ui/`. Les scripts de test sont dans `docs/audit/repro/ui/`.
Aucun fichier du dépôt n'a été modifié (`git status` vide). Console : aucune erreur JS ; seuls des avertissements GL SwiftShader (« GPU stall due to ReadPixels »), propres au headless.

Légende : **PROUVÉ** = vu ou reproduit ; **SUSPECTÉ** = déduit du code ou de la plateforme, non reproductible ici.

---

## CRITIQUE

### C1. Les panneaux « live » sont détruits et reconstruits toutes les 0,5 s : curseur d'impôt inutilisable, taps perdus — PROUVÉ
- `src/ui/shell.ts:28-35` (`LIVE_SHEETS` : research, trade, building, village, people, villager), `shell.ts:213-231`, `shell.ts:529-546` (`clear(sheetBody)` puis `renderSheet` complet).
- **Curseur d'impôt** (`panels.ts:1596-1603`, hôtel de ville = feuille `building`, donc live) : un glissé tactile de 50 % vers 90 % sur 1,5 s laisse le taux à **50 %** ; sur 0,3 s, **50 %** aussi. Le même geste sur le curseur de volume (feuille Options, non live) donne 95 %. Le `<input type=range>` est remplacé sous le doigt (script `t7b.js`). Le réglage central de l'économie est donc quasi impossible au doigt.
- **Taps perdus** : `onTap` (`dom.ts:36-61`) mémorise `sx/sy` au `pointerdown` de l'ancien nœud ; le nouveau nœud reçoit le `pointerup` avec `sx=sy=0`, et le moindre `pointermove` (tremblement du doigt) le classe en glissé. Mesuré sur « Affecter » avec un appui de 230 à 1070 ms + 2 px de tremblement : **2 taps sur 8 ignorés** (`t4.js`). Concerne tous les boutons des feuilles live : Affecter, Étudier, ×10/×40, Voir, Améliorer…
- Effet de bord observé pendant les tests : un élément localisé est souvent détaché avant qu'on ait pu le toucher (il a fallu ajouter des tentatives dans tous les scripts).
- Coût (cité de 410 habitants, 240 bâtiments, `t12.js`, rendu + layout forcé, CPU de bureau) : Villageois **10,7 ms** par reconstruction (1 065 nœuds), Village 3 à 5,6 ms, Hôtel de ville 3,8 à 5 ms, **deux fois par seconde**. Sur téléphone, il faut compter 2 à 4 fois plus, soit un à-coup de 20 à 40 ms toutes les 500 ms. Bâtir coûte 13,7 ms (1 493 nœuds), mais seulement à l'ouverture.
- Piste : construire le panneau une fois, puis mettre à jour les nœuds ciblés (textes, largeurs de barres) à chaque tick, comme le font déjà `updateVitals`/`updateResources`. Au minimum : ne pas reconstruire pendant qu'un pointeur est enfoncé dans la feuille ou qu'un `input` a le focus, et mémoriser une clé de contenu (`dataset.v`) pour sauter les passes sans changement. Dans `onTap`, ignorer un `pointerup` qui n'a pas reçu son `pointerdown`.

### C2. L'affectation manuelle n'est jamais enseignée : un joueur qui suit les objectifs voit son village mourir de faim — PROUVÉ
- Les objectifs (`sim/objectives.ts`) se valident dès que le bâtiment est **actif**, sans ouvrier. Capture `07-after-built-toast.png` : « Objectif atteint : Ouvrir un camp de bûcherons (+50 pièces) », camp 0/2, aucun message du type « affectez des ouvriers ». Aucun objectif, toast ou bulle n'explique le bouton « Affecter ». Seul un pictogramme orange (une personne) flotte au-dessus des bâtiments, sans légende.
- Simulation d'un joueur naïf qui pose camp + cueilleur + scierie et n'affecte personne (`t18.js`, moteur du jeu) : j3 vivres 1,4 j, j4 vivres 0, bonheur 17 %, puis **0 habitant au jour 6** (capture `55-joueur-naif.png` : « Colin Sansterre est mort·e de faim » ×4, HUD 0/9). Aucun écran ni message n'explique quoi faire, ce qui contredit DESIGN §1 (« aucun échec définitif »).
- Le panneau Village aggrave la confusion (`panels.ts:1479-1486`) : « Hôtel de ville sans ouvrier — **Aucun villageois disponible** » alors que 10 sont libres (`17-village-scrolled.png`). `panels.ts:1445-1451` : « 10 villageois sans emploi — **Construisez des ateliers** », alors que la bonne action est d'affecter.
- Piste : un objectif « Affecter deux bûcherons » juste après le camp, ou une validation qui exige au moins un ouvrier. Ouvrir automatiquement le panneau à la fin du chantier, avec « Affecter » mis en évidence. Corriger le texte : « N villageois libres : touchez le bâtiment puis Affecter ». Prévoir aussi une alerte bloquante (bannière) quand les vivres passent sous 1 jour.

---

## MAJEUR

### M1. Les boutons `disabled` restent actifs au doigt — PROUVÉ
- Chromium récent (WebView Android comprise) envoie les événements pointer aux contrôles désactivés, et `onTap` écoute `pointerup`. Toucher « Université requise » (grisé, `panels.ts:657-661`) **met l'étude en file sans université** : file `['r_paths']` (`t15.js`). `startResearch` (`sim/research.ts:93-104`) ne vérifie pas la présence d'une université et met en file en silence. Un joueur qui tâte plusieurs cartes « pour voir » se retrouve avec une file qui videra le trésor à la première université.
- Les autres actions désactivées sont protégées côté simulation (`startUpgrade`, `startRepair`, `orderBuy`), sans retour pour la plupart.
- Piste : dans `onTap`, `if ((node as HTMLButtonElement).disabled) return;`. Ajouter `hasUniversity` dans `canQueueResearch`.

### M2. Écouteurs dupliqués à chaque chargement ou nouvelle vallée — PROUVÉ
- `game.ts:401-404` : `replaceSimulation()` rappelle `wireInput()` (`game.ts:119-128`), qui ajoute à nouveau `resize`, `orientationchange`, `keydown` sur `window` et `pointerup` sur le canvas.
- Mesure (`t9.js`) : avant chargement, Espace met en pause ; après **1** chargement, Espace bascule deux fois (vitesse inchangée = 1) ; après **2** chargements, trois fois (mise en pause). Chaque `resize` relance aussi N `renderer.resize()`.
- Piste : séparer le câblage des écouteurs `window` (une seule fois, au constructeur) de celui des contrôles du renderer.

### M3. Raccourcis clavier globaux actifs pendant la saisie d'un nom — PROUVÉ (clavier physique) / SUSPECTÉ (Gboard)
- `game.ts:126,130-160` : `handleKey` sur `window` sans filtre de cible. En tapant « Bourg 2 rives b » dans « Fondez votre village » (`t2.js`) : le champ contient **« Bourg2rivesb »** (les espaces sont mangés par `preventDefault`), la vitesse passe à **2×** et la feuille **Bâtir** s'ouvre derrière le dialogue (`02-typing-in-dialog.png`, `03-first-screen.png`).
- Sur Android, les claviers à composition envoient souvent `key="Unidentified"` pour les lettres, mais les chiffres et l'espace passent parfois.
- Piste : `if (e.target instanceof HTMLInputElement || document.querySelector('.dialog-overlay')) return;`.

### M4. Toucher le sol avec une fiche villageois ouverte affiche « Ce villageois n'est plus parmi nous. » — PROUVÉ
- `game.ts:186-190` : `selectVillager(null)` mais seule la feuille `building` est fermée ; `panels.ts:2091-2093` affiche alors le message de décès. Capture `15-villager-after-ground-tap.png`.
- Piste : fermer aussi la feuille `villager` (ou toute feuille de sélection) dans cette branche.

### M5. Cibles tactiles sous 44 px — PROUVÉ (`t16.js`, `t2.js`)
| Élément | Taille (CSS px) | Où |
|---|---|---|
| Boutons de vitesse ⏸ 1× 2× 4× | **27×27** | HUD, en permanence |
| Pastilles vitales (or, bonheur : touchables) | ~55×22 | HUD |
| Puces de ressources / jauge | 89×27, 78×27 | HUD |
| Fermer une feuille (`.sheet-close`) | 32×32 | toutes les feuilles |
| Achat/vente ×10 ×40 (`.mini-btn`) | **40×26** | Commerce |
| Puces de filtre, onglets | 58×26, 55×28 | Bâtir, Villageois, Options |
| Puces de tri d'entrepôt | 190×**26** | Entrepôt, hôtel de ville |
| « Retirer » (file d'étude) | 56×28 | Savoir |
| Boutons standard `.btn` | ×40 | partout |
- Piste : `min-height: 44px` (48 dp idéalement) sur tous les boutons ; agrandir la zone de toucher par `padding` ou `::before` sans changer le visuel des petites puces.

### M6. La barre vitale déborde : l'or disparaît — PROUVÉ
- `.vitals` : `scrollWidth 269` pour `clientWidth 251` à 412 px avec 408/1268 hab. et 494 k pièces → « 494 » coupé (`46-hud-grands-nombres-412.png`, `45-grande-cite.png`). À 360 px de large, l'or **n'est plus visible du tout** et les ressources sont tronquées « Rondi… », « Planch… », « P… » (`46-hud-grands-nombres-360.png`). Le S25 Ultra en zoom d'affichage élevé ou en mode multi-fenêtre tombe dans ce cas.
- Piste : réduire le format (408/1,3k), autoriser un retour à la ligne de la barre, ou placer l'or dans le bloc horloge.

### M7. Actions destructrices sans confirmation, et une confirmation native — PROUVÉ
- « Démolir » (`panels.ts:2027-2042`), plein écran sous le pouce, part au premier toucher : un chantier non commencé est supprimé immédiatement. Même chose pour « Abandonner (80 % remboursés) » (`panels.ts:504-508`) et « Charger » (`panels.ts:2287-2290`), qui écrase la partie en cours par la dernière sauvegarde, jusqu'à 2 minutes plus ancienne.
- « Nouvelle vallée » (`panels.ts:2295`) utilise `window.confirm` : boîte système vue dans le test (`[native-dialog confirm] Abandonner ce village…`), exactement ce que `dialog.ts` et DESIGN interdisent pour `prompt`.
- Piste : un `askConfirm()` en DOM dans `dialog.ts`, ou un appui long / un second toucher « Confirmer ? » pour Démolir.

### M8. Le dock est inaccessible quand une feuille est ouverte — PROUVÉ
- Avec Commerce ouvert, toucher l'emplacement de « Villageois » touche la feuille : le panneau reste sur `trade` (`t5.js`, `12-commerce-locked.png`). Changer d'onglet demande toujours Fermer puis un nouveau toucher. Le « grip » de la feuille est décoratif : pas de glisser pour fermer (`shell.ts:154`, aucun gestionnaire).
- Piste : réduire `max-height` de la feuille pour laisser le dock visible (comme une barre d'onglets), ou gérer le glisser vers le bas.

### M9. Démarrage anxiogène et pistes non signalées — PROUVÉ
- À la fondation, deux alarmes rouges s'affichent tout de suite : **10/9 lits** et **3,0 j** de vivres (`03-first-screen.png`). Le bonheur passe de 55 % à 45 % en deux heures de jeu (`09-camp-panel-staffed.png`).
- Huit cabanes en ruine, réparables pour 7 rondins (`26-ruine.png`), sont la solution évidente aux lits manquants. Rien ne les signale : l'objectif « Loger tout le monde » n'arrive qu'en 4ᵉ position.
- Savoir trie par coût : la première carte est « Sentiers battus », pas « Registre et dîme », alors que DESIGN fait du registre la seule entrée d'argent. Le test a pris Sentiers, il restait 30 pièces (`33-savoir-active.png`). L'objectif « Financer votre première étude » ne désigne pas le registre.
- La page Économie conseille « lancez une recherche » sans université (`20-economie.png`). « Régler l'impôt » mène à un hôtel de ville sans curseur tant que l'impôt n'est pas étudié.
- Piste : premier objectif « Relevez deux cabanes » ; mettre en avant « Registre et dîme » (étiquette « Recommandé » ou objectif dédié) ; adapter `deficitHint` à l'absence d'université.

### M10. Bouton Retour Android non géré — SUSPECTÉ
- Aucun `@capacitor/app` ni `backButton` dans le projet. Le comportement par défaut de `BridgeActivity` est de reculer dans l'historique de la WebView, sinon de quitter l'activité. Un Retour avec une feuille ouverte risque donc de **fermer le jeu**.
- Piste : `App.addListener('backButton')` qui ferme le dialogue, puis la carte, puis la feuille, puis annule la pose, et ne propose de quitter qu'en dernier.

### M11. Encoche (punch-hole) et `env(safe-area-inset-*)` en mode immersif — SUSPECTÉ
- `MainActivity.java` cache les barres système et dessine dans l'encoche (`shortEdges`). Le CSS respecte bien `--safe-*` : simulation avec 40/24 px dans `49-safe-area-simulee.png`, tout se décale correctement.
- En revanche, plusieurs versions de la WebView Android renvoient 0 pour `env(safe-area-inset-top)`. La caméra du S25 Ultra (centre haut) tomberait alors sur les pastilles bonheur et or (x ≈ 206 px).
- Piste : vérifier sur appareil ; sinon injecter les insets depuis Java (`WindowInsetsCompat.getDisplayCutout`) dans des variables CSS.

### M12. Pastilles de ressources quasi identiques — PROUVÉ (données)
- La règle CLAUDE.md « une ressource s'identifie par sa pastille de couleur » ne tient pas. Les trois ressources épinglées par défaut, Rondins `#8a5a34`, Planches `#c08a4f` et Pain `#c98b46`, sont trois points bruns (`03-first-screen.png`).
- Groupes indiscernables : Planches / Pain / Bière `#c08830` / Mobilier `#b07b46` ; Gibier `#6b4f3a` / Bottes `#6b4a2f` / Cuir `#7c5230` ; Laine / Œufs / Plumes / Farine / Chandelles (tous presque blancs) ; Charbon `#3c3f45` / Charbon de bois `#4b4642` ; Pierre / Lingot de fer / Outils (gris).
- Le test actuel vérifie seulement que deux couleurs ne sont pas *égales*.
- Piste : imposer un écart minimal (ΔE ≥ 15 à 20), ou ajouter un second canal (forme ou contour) à la pastille.

---

## MINEUR

| # | Constat | Réf. | Statut |
|---|---|---|---|
| m1 | Pastille vide (pilule grise sans texte) sur « Registre et dîme » : `describeEffect` renvoie `''` pour un effet inconnu (taxation) | `panels.ts:626-629, 699-700` ; `10-savoir-no-university.png`, `34-savoir-queue.png` | PROUVÉ |
| m2 | Accord : « Université terminé », « Scierie terminé », « … relevé de ses ruines », « … détruit », « … amélioré » pour des noms féminins | `sim/behaviour.ts:669`, `events.ts:125`, `world.ts:691` ; `31-univ-panel.png` | PROUVÉ |
| m3 | Icône météo « soleil » en pleine nuit (22:20) | `shell.ts:16-22, 272` ; `38-nuit.png` | PROUVÉ |
| m4 | Âges incohérents : « Baudouin, 5 ans » pendant l'« an 1 » (1 an de vie = 1 jour, 1 an de calendrier = 24 jours) | `panels.ts:144, 960` ; `13-villageois.png` | PROUVÉ |
| m5 | Décimales à point (« 3.0 j », « 2.2 pièces/u », « ×1.20 ») à côté de « 0,75 jour » ; pluriels « (s) » ; « 1 villageois disponibles » | `shell.ts:243`, `panels.ts:477, 787, 1267, 1297, 1771, 1808` | PROUVÉ |
| m6 | Unités mélangées : « +1.9/min » (hôtel de ville, Village) contre « par jour » (Économie) | `panels.ts:1296, 1591` contre `1088` | PROUVÉ |
| m7 | Ressources et Bâtir ne se rafraîchissent pas (stocks et accessibilité figés tant que la feuille est ouverte) ; DESIGN §8 bis annonce Ressources en plein écran, mais `FULL_SHEETS` ne contient que research et economy ; commentaire orphelin `shell.ts:24` | `shell.ts:24-35` | PROUVÉ (code) |
| m8 | Onglets Villageois coupés (« Mala… ») et défilement horizontal, alors que Bâtir les fait passer à la ligne | `13-villageois.png` | PROUVÉ |
| m9 | Fiche villageois : nom affiché deux fois (en-tête et carte) ; bouton Renommer avec le glyphe `scroll` (document) au lieu de `pencil` ; « Attaches » affiche un « — » comme icône | `panels.ts:2097-2113, 2182` ; `14-villager-sheet.png` | PROUVÉ |
| m10 | « Recherche manquante » sous un coût d'amélioration (Outils ×2 !) sans dire quelle étude | `08-camp-panel-unstaffed.png`, `25-entrepot-tri.png` | PROUVÉ |
| m11 | Puce « Rondins 12 » sans libellé dans le camp (rendement par cycle ?) ; « Rendement 0 % / Stock 0/40 / Mesure en cours… » affichés pendant le chantier | `panels.ts:1843-1849` ; `06-after-confirm.png` | PROUVÉ |
| m12 | « Le rendement suit le nombre d'ouvriers » affiché sur l'entrepôt et l'hôtel de ville ; rôle des 3 postes de l'hôtel de ville jamais expliqué | `panels.ts:1766-1774` ; `23-hotel-de-ville.png` | PROUVÉ |
| m13 | « Attendre N pièces » met en réalité l'étude en file (`startResearch` → `queue.push`) ; la file n'indique pas qu'elle attend de l'or | `panels.ts:654` ; `research.ts:101-103` | PROUVÉ (code) |
| m14 | Commerce : prix d'un lot uniquement dans `title` (invisible au doigt) ; « Relation 10 » jamais expliquée ; « Trajet… » et « Arrivée dans… » en gros corps blanc (`.qty` hérite d'une grande taille) | `panels.ts:790-797` ; `40-commerce.png`, `43-commerce-vente.png` | PROUVÉ |
| m15 | Paysage autorisé (`screenOrientation="fullUser"`) : la feuille latérale recouvre l'horloge, la vitesse, le dock (« Villa… ») et les toasts | `AndroidManifest.xml` ; `52-paysage-batir.png` | PROUVÉ |
| m16 | Toucher la pastille Vivres ou Population ne fait rien (Or et Bonheur ouvrent Économie) | `shell.ts:106-109` | PROUVÉ |
| m17 | Escape dans un dialogue ferme aussi la feuille ou annule la pose derrière (pas de `stopPropagation`) | `dialog.ts:327-336`, `game.ts:148` | SUSPECTÉ (code) |
| m18 | Après un chargement, l'ancienne carte (overlay) éventuellement ouverte reste dans `body` (nouveau `Minimap`, ancien overlay jamais retiré) | `game.ts:401`, `minimap.ts:121-135` | SUSPECTÉ (code) |
| m19 | `onTap` ne réagit qu'aux pointeurs : clavier / TalkBack (double-tap → `click`) possiblement inopérants | `dom.ts:36-61` | SUSPECTÉ |
| m20 | Documentation : trésor de départ 140 dans le code (`sim/simulation.ts:234`) contre 150 dans DESIGN §2 (« bourse de fondation (150) ») et `world.ts:120` | — | PROUVÉ (code) |

---

## Points positifs constatés
- Aucun emoji ni framework : glyphes SVG partout, DOM simple (`el()`), conforme à CLAUDE.md.
- Textes intégralement en français, ton cohérent et souvent explicatif (panneau Savoir, entrepôt sans porteur, ruines).
- Bannière de pose claire : validité, ressources à portée (« 7 arbres à portée »), coûts manquants en rouge, bouton désactivé si invalide (`05-placement-aimed.png`).
- Commerce : retour immédiat par toast et suivi des caravanes avec barre et ETA (`43-commerce-vente.png`).
- Carte en surimpression lisible, avec légende et cadre de caméra (`22-carte.png`) ; nuit lisible (`38-nuit.png`).
- Sauvegarde et chargement fonctionnent, avec toasts (« Partie sauvegardée », « Aucune sauvegarde trouvée », « Partie chargée »).
- Feuilles respectent `--safe-*` ; pages plein écran Savoir et Économie bien lisibles.

## Index des captures
`00-boot`, `01-founding-dialog`, `02-typing-in-dialog`, `03-first-screen`, `04-placement-banner`, `05-placement-aimed`, `06-after-confirm`, `07-after-built-toast`, `08-camp-panel-unstaffed`, `09-camp-panel-staffed`, `10/11-savoir-*`, `12-commerce-locked`, `13-villageois`, `14-villager-sheet`, `15-villager-after-ground-tap`, `16/17/18-village*`, `19-options`, `20/20b-economie*`, `21-ressources`, `22-carte`, `23-hotel-de-ville`, `24/25-entrepot*`, `26-ruine`, `27-cabane`, `28-hdv-impots`, `29-34 université et Savoir`, `35-37 sauvegarde / chargement / nouvelle vallée`, `38-nuit`, `39-nuit-panneau`, `40-43 commerce`, `44/45-grande-cite`, `46/47/48-*-412|360`, `49/50-safe-area-*`, `51/52-paysage*`, `53/54 chantier / à surveiller`, `55-joueur-naif` (tous en `.png` dans `audit-out/ui/`).
