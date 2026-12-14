# Passation : session cloud → session locale (14 décembre 2026)

La session cloud a appliqué les lots 1, 2, 3 et 5 de `docs/AUDIT.md`. Tout est sur la branche
`claude/awesome-euler-aminmm`, qui contient aussi l'audit.

## État vérifié

- `npm run typecheck` : OK.
- `npm test` : 148 tests verts. Le test lent est ignoré par défaut.
- Test lent : `THERISE_SLOW=1 npx vitest run tests/slow` fait jouer 3 ans à un bot, forestiers compris.

| Graine | Pop. max | Pop. au jour 37 | Pop. min | Rang final | Tick moyen | Durée du test |
|---|---|---|---|---|---|---|
| the-rise | 215 | 97 | 10 | 3 | ≈ 0,5 ms | 131 s |
| vallee-1 | 196 | 27 | 10 | 2 | ≈ 0,35 ms | 81 s |

- Avant les corrections, les deux villages mouraient pour de bon, et les ticks montaient à 20-42 ms.
- C'est la première fois que le bot atteint le rang 3.

## Ce qui a été fait

### Lot 1 — Sauvegardes

- `SAVE_VERSION` passe à 9, avec une table `MIGRATIONS` (v8 → v9).
- Une copie de secours (`therise.save.backup`) est faite avant chaque écriture.
- Si la sauvegarde est illisible, un dialogue s'affiche, sans autosave tant que le joueur n'a pas choisi.
- La clé devient `therise.save`. Les clés v3 à v7 sont supprimées.
- Identifiants :
  - les compteurs d'identifiants vivent dans `World` et sont sauvegardés (`nextIds`) ;
  - plus aucune collision d'identifiant après un rechargement ;
  - l'identifiant d'un bâtiment démoli n'est jamais réutilisé.
- `serialize` ne régénère plus la vallée (`NodeBaseline`) : environ 5 ms au lieu d'environ 120 ms.
- L'état du RNG est sauvegardé, et le chargement n'exécute plus de tick (`primeAfterLoad`).
- Le stockage passe dans `src/platform/storage.ts` et `saveSlot.ts`.
- Un dialogue confirme le chargement d'une partie (`askConfirm` / `askChoice` dans `ui/dialog.ts`).
- Nouveaux tests :
  - fixture `tests/fixtures/save-v8.json` (ne jamais la régénérer) ;
  - empreinte de la génération (`tests/worldgen.test.ts`).

### Lot 2 — Famine, plancher, affectation automatique

- **Décision de l'utilisateur :** l'affectation est automatique par défaut, et la priorité peut se
  régler à la main.
  - L'automate (`sim/staffing.ts`) tourne toutes les 3 s et juste après la fin d'un chantier.
  - Chaque bâtiment a une priorité : haute, normale, basse ou aucune. La nourriture passe d'abord.
  - Une affectation à la main est épinglée et n'est jamais défaite. Retirer un ouvrier à la main
    ferme le poste.
  - Réglages dans `data/staffing.ts`. DESIGN.md §4 est mis à jour.
- La faim ne préempte plus un villageois s'il n'y a rien à manger : il reprend la recherche 10 à 20 s
  plus tard. On peut aussi manger sur place, dans une hutte ou un atelier.
- Plancher de population sous 6 habitants (`data/relief.ts`) :
  - aucun exode ;
  - des voyageurs arrivent avec des provisions ;
  - seuls les événements favorables se produisent ;
  - un convoi de l'abbaye arrive sous 0,35 jour de vivres.
- Les buissons de baies épuisés repoussent.
- La scierie et la charbonnière gardent 20 rondins au dépôt.
- L'exploit « poser puis annuler un chantier » ne rapporte plus de bois.
- Un incendie maîtrisé ne licencie plus l'équipe, et les villageois trop vieux ne sont plus affectés.
- Interface :
  - priorité réglable sur la fiche ;
  - alerte rouge sous un jour de vivres ;
  - épingle sur les ruines ;
  - « Registre et dîme » recommandé ;
  - textes de la page Village corrigés ;
  - objectif « Relevez deux cabanes ».

### Lot 3 — Pathfinding et coût du tick

- Composantes connexes (`sim/connectivity.ts`) : un A* vers une autre composante est refusé tout de
  suite.
- Une cible ratée est mise en cache 2 s, et le budget par tick se compte en nœuds explorés.
- Le tas de l'A* est corrigé.
- Pêcheurs : un poste de pêche à terre par banc, et les bancs sans poste sont ignorés.
- Forestiers :
  - plus de plantation à 2 cases ou moins des bâtiments ;
  - ni sur les routes ou les passages ;
  - ni là où elle couperait la connexité ;
  - densité plafonnée.
- Construction refusée hors de la composante de l'hôtel de ville.
- Les chantiers ne coûtent plus chantiers × villageois. Animaux réindexés dans `nodeGrid`.
  `updateNature` est étalé dans le temps.
- `scripts/stress.mjs` affecte les ouvriers, inclut pêcheurs et forestiers, et n'a plus de chemin
  Chromium figé.

### Lot 5 — Progression

- Marché, moulin, exploitation forestière et mine de fer se paient en planches et en pierre : plus de
  tissu ni d'outils trop tôt.
- Une amélioration ne débite l'or qu'une fois. En cas d'échec ou d'annulation, tout est remboursé.
- Nouvelle étude d'ère 5, « Routes lointaines », qui ouvre le palier commercial 4.
- L'assolement agit sur les champs. Le charbon de mine sert de combustible.
- Les chandelles se consomment à l'université et à la chapelle (champ de données `burns`).
- Niveaux sur place quand la famille supérieure n'est pas posable. La fraction de production est
  reportée d'un lot à l'autre.
- Le surpeuplement se calcule sur la capacité réelle de la demeure.
- Textes alignés sur les données. `describeEffect` est déplacé dans `ui/describe.ts`.
- Tests : `tests/data.test.ts` (point fixe ère par ère, coûts compris) et `tests/upgrades.test.ts`.

## À faire ensuite

1. **Lot 0, sur le PC :**
   - `npm ci`, puis `npm run typecheck && npm test` ;
   - APK debug compilé en local et installé sur le S25 ;
   - `webContentsDebuggingEnabled` en debug, puis `chrome://inspect` ;
   - jouer une vraie partie sur le téléphone : c'est la première fois depuis les corrections.
2. **Déclin démographique en fin de partie.** C'est le prochain problème de gameplay.
   - Sur les deux graines, la population retombe après le jour 21 : the-rise passe de 215 à 97,
     vallee-1 de 196 à 27.
   - Les morts sont surtout dues à la vieillesse.
   - Piste : SIM-m9. La natalité n'a pas été remise à l'échelle des journées de 720 s, et la fenêtre
     de fécondité chevauche la vieillesse.
   - À confirmer avec le test lent, puis avec `docs/audit/repro/play/run.ts` pour les séries
     temporelles.
3. **Lot 4, logistique :** `cancelTask` unique, rien ne doit détruire un bien, réservations éternelles,
   taverne sans bière (DAT-M2).
4. **Lot 6, interface au doigt :**
   - UI-C1 : les panneaux ne doivent plus être reconstruits toutes les 0,5 s ;
   - bouton retour Android ;
   - cibles tactiles ;
   - confirmations de « Démolir », « Abandonner » et « Nouvelle vallée » : il suffit d'appeler
     `askConfirm`.
5. **Lot 7, rendu :** double linéarisation des couleurs, eau noire. À valider sur le S25.
6. **Lot 8, Android publiable :** signature, SDK 35 ou 36, AAB, `versionCode`.
7. **Lot 9, dette et docs.**

## Décisions d'équilibrage prises par défaut, à confirmer

- Le charbon de mine vaut le charbon de bois, à 1 pour 1.
- Chandelles :
  - consommation : 12 par érudit et par jour à l'université (seulement pendant une étude), 16 par jour
    à la chapelle (bonus ×1,3) ;
  - elles brûlent toute la journée.
- Une scierie de berge attend « Force hydraulique » pour monter de niveau.
- DAT-M9 n'est pas appliqué. Proposition : coût des études ×0,52 en ère 4 et ×0,42 en ère 5, soit une
  ère 4 à environ 12 000 pièces au lieu de 23 000. À calibrer avec le bot.

## Limites connues

- Environ 40 % des bancs de poissons n'ont pas de poste de pêche : ils restent inexploitables.
- Les forestiers plafonnent à environ 40 % de densité locale.
- Un villageois déjà enfermé dans une poche n'en sort pas. Il ne coûte simplement plus rien au tick.
- Les minuteries internes de `Simulation` ne sont pas sauvegardées, ni `World.reliefCooldown`.
