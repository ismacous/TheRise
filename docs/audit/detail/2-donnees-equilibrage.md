# Audit « The Rise » — données d'équilibrage et progression

> **Note de reprise.** Rapport produit par un agent d'audit le 14/12/2026 sur le commit `4f97bbb`. Les scripts cités sont versionnés dans `docs/audit/repro/` et se lancent depuis la racine du dépôt avec `node docs/audit/repro/run.mjs <dossier>/<script>.ts` (TypeScript headless). Les captures et sorties JSON citées sous `audit-out/` ne sont pas versionnées : relancez le script correspondant pour les régénérer. Synthèse et plan de reprise : `docs/AUDIT.md`.

Périmètre : `src/data/` (buildings, goods, research, trade, professions), `src/sim/research.ts`,
`objectives.ts`, `levels.ts`, `events.ts`, `economy.ts`, et leur usage dans la simulation.
Référence d'intention : `docs/DESIGN.md`. Aucun fichier du dépôt n'a été modifié.

Outillage (hors dépôt) : `docs/audit/repro/data/`
- `audit.repro.ts` — intégrité des références, graphe production/consommation, point fixe
  « ère de déblocage → ère réellement constructible / opérationnelle » (avec et sans commerce),
  arbre de recherche, bornes de prix du commerce, rendement des niveaux, chiffres DESIGN,
  vérifications dynamiques en simulation headless (taverne, chandelles, ruines, mine profonde).
- `upgrade.repro.ts` — coût réel d'une montée de famille, cas trésor insuffisant, objectifs affichés en ère 2.
- `sawmill.repro.ts` — faisabilité scierie → scierie hydraulique.
- Sorties : `audit-output.md`, `upgrade-output.md` (annexées en fin de rapport).
- Lancement : `cd la racine du dépôt && npx vitest run --root audit-out/data`

Légende statut : **PROUVÉ** = démontré par le script (statique ou simulation) ou par une lecture de code
sans ambiguïté ; **SUSPECTÉ** = déduit de calculs d'ordre de grandeur ou dépendant du jeu réel.

Résultats négatifs (vérifiés, rien à signaler) : aucune référence vers un id inexistant
(68 bâtiments, 34 biens, 51 études) ; `requires` ↔ `unlocks` cohérents dans les deux sens ;
chaque bien a au moins un producteur et un consommateur ; aucun bien n'est à la fois vendu et
acheté par le réseau ; pas de boucle d'argent par démolition (remboursement 50 % matériaux,
40 % or), annulation d'étude (80 % du reste) ou revente de surplus de caravane (50 %) ;
les recettes respectent `storage.accepts` ; couleurs de biens toutes distinctes.

---

## Synthèse par gravité

| # | Gravité | Constat | Où | Statut |
|---|---|---|---|---|
| C1 | Critique | Une montée de famille (cabane→chaumière, entrepôt→grand entrepôt, mine→mine profonde…) débite l'or **deux fois** ; si le trésor ne couvre pas le second débit à la fin du chantier, l'amélioration est perdue (or + matériaux) | `world.ts:667`, `world.ts:709` → `world.ts:438-439` | PROUVÉ (simulation) |
| C2 | Critique | Marché (ère 1) et moulin à vent (ère 2) coûtent du **tissu**, produit au plus tôt en ère 3 : la chaîne du pain et le marché sont « débloqués à moitié » pendant 1 à 2 ères ; en ère 2 les trois objectifs affichés sont impossibles | `buildings.ts:955`, `buildings.ts:1160`, `research.ts:212,238`, `objectives.ts:95-132` | PROUVÉ |
| C3 | Critique | Cycle fer ↔ outils : la mine de fer coûte 3 outils, les outils viennent de la forge, qui veut des lingots, qui veulent du minerai… de la mine de fer. Sans commerce de palier 2 (ère 4, « Routes marchandes ») : ni fer, ni outils, ni joaillerie ; 11 bâtiments jamais constructibles. Exploitation forestière (ère 2) constructible au plus tôt en ère 4 | `buildings.ts:386,631,650,669,807,518,537,576,901,1409` | PROUVÉ |
| M1 | Majeur | Les partenaires de palier 4 (Kharel, Thulmark) sont inatteignables : aucune étude ne donne `trade_tier` 4. Conséquence : lingots de fer et cuir n'ont **aucun** acheteur atteignable, plumes jamais importables | `research.ts:390,539,702`, `trade.ts:229-271`, `economy.ts:33` | PROUVÉ |
| M2 | Majeur | La taverne n'est jamais approvisionnée en bière : aucune règle logistique ne lui livre d'`ale`, elle reste « Plus de bière » ; ni bonheur par la bière, ni revenu « taverne » | `population.ts:103-115`, `recipes.ts:40-52`, `logistics.ts:115-195` | PROUVÉ (simulation) |
| M3 | Majeur | « Assolement triennal » (4 620 pièces) n'a aucun effet : `gather_yield` n'est appliqué qu'aux bâtiments de cueillette ; les champs sont des recettes | `research.ts:726`, `behaviour.ts:512`, `villagers.ts:284` | PROUVÉ |
| M4 | Majeur | Le charbon de mine ne remplace jamais le charbon de bois : boulangerie, fonderie, four à briques, fumoir, cirerie exigent `charcoal` ; le charbon minier ne sert qu'à la forge et à l'orfèvre — contraire à DESIGN §3 « la mine plus tard et en quantité » | `buildings.ts:850,868-871,944,980,1147`, `goods.ts:104`, `buildings.ts:624` | PROUVÉ |
| M5 | Majeur | Chandelles jamais consommées : une livraison suffit pour un ×1,35 permanent sur l'université ; à la chapelle elles n'ont aucun effet malgré la description | `research.ts:40`, `logistics.ts:191-195`, `buildings.ts:1225`, `world.ts:1125` | PROUVÉ (simulation) |
| M6 | Majeur | Familles bloquées au niveau I selon l'emplacement : un bâtiment qui a `upgradesTo` ne prend jamais de niveau sur place ; or scierie→hydraulique exige la berge (0/48 scieries de l'intérieur améliorables) et mine de fer/or→mine profonde exige un filon de **charbon** sous l'emprise | `levels.ts:227`, `world.ts:638-645`, `buildings.ts:674,812` | PROUVÉ (simulation) |
| M7 | Majeur | Arrondi par lot : le niveau II n'augmente pas la sortie de la fonderie, de l'orfèvre, de la menuiserie (1→1) ; le niveau III n'apporte rien de plus que le II pour 8 ateliers à sortie 2 (2→3→3) | `behaviour.ts:512-514`, `villagers.ts:284-302`, `levels.ts:215` | PROUVÉ |
| M8 | Majeur | Textes qui promettent des effets inexistants ou faux : outils « accélèrent tous les récolteurs » (aucun effet), bottes « plus rapides » (confort seul), scierie hydraulique « deux fois plus de planches par rondin » (×1,33), mine profonde « deux fois plus vite » (charbon : 0,30 vs 0,31/travail), conservation (aucune péremption) | `goods.ts:134,180,218,234`, `buildings.ts:359,685,818,894,1078`, `research.ts:643`, `objectives.ts:162` | PROUVÉ |
| M9 | Majeur | Courbe économique : l'impôt est négligeable face au commerce de transformation (×30 à ×40 dès l'ère 3) alors que le code dit que l'arbre est calibré sur l'impôt ; ères 4+5 = 89 460 pièces ≈ 50 h d'impôt à 120 habitants ; saut ×4,5 entre ère 3 et 4 | `economy.ts:226-229`, `research.ts` (coûts), `trade.ts` | SUSPECTÉ |
| m1 | Mineur | DESIGN périmé : jour 120 s / saison 6 j / an 24 j (code 720 s / 3 j / 12 j) ; bûcherons 7/15 (12/26) ; pain « ~1,7 jour » (0,35) ; « porteurs 25 % » (quota supprimé) ; bourse 150 (140) ; « un enfant tous les huit jours » (≈1,6-2 j) ; « sept familles » (8 lignes, chasse absente) | `clock.ts:12-13`, `simulation.ts:234`, `world.ts:120`, `population.ts:217-219` | PROUVÉ |
| m2 | Mineur | Chiffres d'équilibrage codés en dur dans `src/sim/` (règle 2 de CLAUDE.md, et DESIGN §10 affirme le contraire) | voir détail | PROUVÉ |
| m3 | Mineur | « Famille sur les routes » : adultes de 22 à 38 jours (75 % déjà au-delà d'`OLD_AGE`=26), « enfants » de 1 à 12 jours (73 % déjà adultes) | `events.ts:281,284` | PROUVÉ |
| m4 | Mineur | Les ruines ne sont jamais des chaumières (`canPlace` refuse sans `r_cottages`) : 97/97 cabanes sur 15 parties | `simulation.ts:324-325` | PROUVÉ (simulation) |
| m5 | Mineur | Types d'effet `craft_yield` et `research_rate` jamais utilisés ; `describeEffect` ne gère pas `taxation` ni `building_level` → pastilles vides sur 3 études | `research.ts:9,16`, `panels.ts:628,666-700` | PROUVÉ |
| m6 | Mineur | Textes d'objectifs : « pop60 » annonce 50 % de bonheur et deux services non vérifiés ; « jewel » dit « Vendre » mais compte le stock ; « iron » propose un chemin impossible (C3) | `objectives.ts:146-172` | PROUVÉ |
| m7 | Mineur | Stocks qui acceptent des biens sans usage (taverne pain/viande, herboriste baies/tissu, `coal` dans 5 ateliers au charbon de bois, `charcoal` à la forge, `gold_ore` chez l'orfèvre) | `buildings.ts:851,873,891,909,945,981,1148,1240,1308` | PROUVÉ |
| m8 | Mineur | « Récolte exceptionnelle » tirée sans aucun champ (ère 1, et en repli quand le village n'est pas installé) ; elle s'applique aussi aux pâturages | `events.ts:212,216,257-259` | PROUVÉ |
| m9 | Mineur | Cinq études ne débloquent rien de visible (taxation, routes marchandes, grands travaux, charte, assolement) — DESIGN §1 « chaque recherche débloque un métier visible » ; « Maîtres bâtisseurs » promet le niveau II « de tous les bâtiments » (familles exclues) | `research.ts:188,538,588,701,725,329` | PROUVÉ |
| m10 | Mineur | Littéral de couleur invalide `'#d8b martian'` rattrapé à l'exécution | `goods.ts:114,244` | PROUVÉ |
| m11 | Mineur | Chaîne du pain moins efficace par unité de travail que baies ou viande, malgré « la chaîne la plus rentable du jeu » | `goods.ts:208`, `research.ts:240`, `buildings.ts:984` | SUSPECTÉ |
| m12 | Mineur | La relation commerciale monte de +2,5 par contrat quelle que soit sa taille : des contrats d'une unité la poussent à 100 pour quelques pièces | `economy.ts:208` | SUSPECTÉ |
| m13 | Mineur | Route pavée : `takeFromStock('stone', 1)` sans vérifier le stock dans `place()` | `world.ts:446` | SUSPECTÉ (l'UI vérifie peut-être en amont) |
| m14 | Mineur | Monter de niveau un service sans ajouter d'employé baisse son effet (la force dépend de employés/postes) | `world.ts:1102-1104`, `levels.ts:234` | SUSPECTÉ |

---

## Tableau récapitulatif — chaîne de production

Ère = ère de l'étude qui débloque le bâtiment (0 = dès le départ). « Réelle » = première ère où le
bâtiment est constructible **et** alimentable, calculée par point fixe (`audit.repro.ts`, §3 de l'annexe),
avec le commerce pris en compte (comptoir + palier débloqué).

| Bien produit | Atelier (ère / réelle) | Intrants | Consommé par | Vendu à (palier) |
|---|---|---|---|---|
| Rondins | Camp de bûcherons (0/0), Exploitation (2/**4**) | arbres | constructions, scierie, charbonnière | — |
| Pierre | Carrière (1/1), Grande carrière (5/5, via commerce) | roche | constructions, route pavée | — |
| Argile | Fosse d'argile (4/4) | gisement | four à briques | — |
| Charbon | Mine de charbon (3/3), Mine profonde (5) | filon | **forge, orfèvre uniquement** | — |
| Minerai de fer | Mine de fer (4/**4 via commerce seulement**) | filon + **3 outils à la construction** | fonderie | — |
| Minerai d'or | Mine d'or (5/5 via commerce) | filon | fonderie | — |
| Blé | Champ de blé (2/2) | — | poulailler, bergerie, bovins, moulin, brasserie | — |
| Lin | Champ de lin (5/5) | — | tissage | — |
| Baies | Hutte du cueilleur (0/0) | buissons | repas | — |
| Gibier | Camp de chasse (1/1), Pavillon (4/4), bergerie, bovins | animaux (+2 flèches au pavillon) | boucherie | — |
| Poisson | Cabane→Ponton→Appontement→Port (1/3/5/5) | bancs | repas, fumoir | — |
| Laine | Bergerie (3/3) | 2 blé | tissage | — |
| Peau | Boucherie (1), Pavillon (4), Bovins (4) | — | tannerie | — |
| Œufs, Plumes | Poulailler (2/2) | 1 blé | repas ; couture, fléchier | — |
| Planches | Scierie (0/0), Scierie hydraulique (5/5 via commerce) | 2 rondins (3 à l'hydraulique) | ~40 constructions, forge, fléchier, menuiserie | Aubépine (1), Port-Argenté (3) |
| Charbon de bois | Charbonnière (2/2) | 3 rondins | four, fonderie, fumoir, boulangerie, cirerie | Valmoreau (1) |
| Briques | Four à briques (4/4) | 3 argile + 1 charbon de bois | maison, demeure, orfèvre | Marchefort (2) |
| Lingot de fer | Fonderie (4/**jamais sans commerce**) | 2 minerai + 1 charbon de bois | 8 constructions, forge | **Thulmark (4, inatteignable)** |
| Lingot d'or | Fonderie (5/5) | 2 minerai d'or + 1 charbon de bois | orfèvre | Cité-Haute (3) |
| Farine | Moulin (2/**3**, coût tissu) | 3 blé | boulangerie | — |
| Pain | Boulangerie (2/**3**) | 2 farine + 1 charbon de bois | repas | 5 partenaires |
| Outils | Forge (4/**jamais sans commerce**) | 1 lingot + 1 planche + 1 charbon | 5 constructions (aucun effet de jeu) | Aubépine, Chaume (1), Port-Argenté (3) |
| Mobilier | Menuiserie (2/2) | 3 planches | demeure, confort | Pont-de-Saule (2), Cité-Haute (3) |
| Tissu | Tissage (3/3) | 2 laine ou 3 lin | **marché (ère 1), moulin (ère 2)**, couture, cirerie, 5 constructions | Chaume (1) |
| Cuir | Tannerie (3/3) | 2 peaux | cordonnerie, pavillon | **Kharel (4, inatteignable)** |
| Flèches | Fléchier (4/4) | 1 planche + 2 plumes | pavillon de chasse | Pont-de-Saule (2) |
| Joaillerie | Orfèvre (5/5 via commerce) | 1 lingot d'or + 1 charbon | confort | Cité-Haute (3) |
| Viande | Boucherie (1/1) | 1 gibier | repas | Marchefort (2) |
| Poisson fumé | Fumoir (2/2) | 2 poissons + 1 charbon de bois | repas | Pont-de-Saule, Hauteroche (2) |
| Bière | Brasserie (4/4) | 3 blé | marché (confort), **taverne jamais livrée** | 4 partenaires |
| Vêtements | Couture (3/3) | 2 tissu + 1 plume | confort | Hauteroche (2), Cité-Haute (3) |
| Bottes | Cordonnerie (3/3) | 2 cuir | confort | Valmoreau (1), Port-Argenté (3) |
| Chandelles | Cirerie (5/5) | 1 tissu + 1 charbon de bois | marché, université (jamais consommées), chapelle (sans effet) | Marchefort (2) |

## Tableau récapitulatif — arbre de recherche

| Ère | Études | Coût total | Coût moyen | Durée totale | Ratio coût total vs ère précédente |
|---|---|---|---|---|---|
| 1 Les premiers feux | 8 | 605 | 76 | 660 s | — |
| 2 Le pain quotidien | 9 | 2 335 | 259 | 1 415 s | ×3,9 |
| 3 Métiers et échanges | 8 | 5 130 | 641 | 1 885 s | ×2,2 |
| 4 L'âge du fer | 13 | 23 020 | 1 771 | 4 445 s | **×4,5** |
| 5 La cité | 13 | 66 440 | 5 111 | 6 490 s | ×2,9 |

| Étude | Ère | Coût | Débloque | Constructible réellement | Remarque |
|---|---|---|---|---|---|
| r_forestry | 1 | 65 | forester_hut | 1 | |
| r_hunting | 1 | 85 | hunter_camp, butcher | 1 | |
| r_fishing | 1 | 55 | fisher_hut | 1 | |
| r_quarrying | 1 | 100 | quarry | 1 | |
| r_paths | 1 | 50 | dirt_path | 1 | |
| r_taxation | 1 | 50 | — (impôt) | — | pastille d'effet vide (m5) |
| r_cottages | 1 | 110 | cottage | 1 | |
| r_marketplace | 1 | 90 | market | **3** | coût 4 tissu (C2) |
| r_agriculture | 2 | 225 | wheat_field | 2 | |
| r_milling | 2 | 305 | windmill, bakery | **3** | moulin coûte 4 tissu (C2) |
| r_charcoal | 2 | 190 | charcoal_burner | 2 | |
| r_food_preservation | 2 | 255 | granary, smokehouse | 2 | pas de péremption (M8) |
| r_carpentry | 2 | 240 | carpenter | 2 | |
| r_husbandry_fowl | 2 | 270 | chicken_coop | 2 | |
| r_lumber_camp | 2 | 320 | lumber_camp | **4** (commerce) | coût 2 outils (C3) |
| r_village_adornment | 2 | 225 | flower_bed, bench, village_green | 2 | |
| r_master_builders | 2 | 305 | builders_yard (+niveau II) | 2 | pastille vide (m5) |
| r_weaving … r_cobbled_roads | 3 | 505-810 | tissage, couture, tannerie, cordonnerie, bergerie, mine de charbon, comptoir, ponton, chapelle, route pavée | 3 | |
| r_iron_working | 4 | 1 800 | iron_mine, smelter | 4 **seulement via commerce** | cycle outils (C3) |
| r_blacksmithing | 4 | 1 900 | blacksmith | 4 via commerce | |
| r_clay_working, r_masonry_homes, r_fletching, r_brewing, r_husbandry_cattle, r_logistics, r_firewatch, r_herbalism, r_civic_pride | 4 | 1 520-2 000 | … | 4 (lampadaire : via commerce) | taverne inerte (M2) |
| r_trade_routes | 4 | 2 200 | — (palier 2) | — | **seule porte d'entrée du fer** |
| r_grand_works | 4 | 1 800 | — (niveau III) | — | pastille vide |
| r_gold_prospecting … r_flax | 5 | 3 520-7 480 | or, orfèvre, mine profonde, hydraulique, halles, demeures, appontement, port, cirerie, grande carrière, lin | 5 | 8 bâtiments sur 11 exigent fer/outils |
| r_guild_charter | 5 | 7 480 | — (palier 3) | — | aucune étude pour le palier 4 (M1) |
| r_crop_rotation | 5 | 4 620 | — | — | **effet nul** (M3) |

Le tableau complet (51 études, coûts, durées, effets) est dans l'annexe §4.

---

## Détail des constats

### C1 — Les montées de famille débitent l'or deux fois (et peuvent tout perdre) — PROUVÉ

`startUpgrade` (`world.ts:662-672`) débite `target.goldCost` (= `goldCost` du bâtiment cible). À la fin,
`finishUpgrade` retire le bâtiment et appelle `this.place(toDef, …, true)` (`world.ts:709`) ; or
`place()` refait `if (this.treasury < def.goldCost) return null; this.spend(def.goldCost, 'build')`
(`world.ts:438-439`), sans exception pour `instant`.

Mesuré (`upgrade.repro.ts`) :
- cabane → chaumière (20) : 20 au lancement + 20 à la fin = **40** ;
- entrepôt → grand entrepôt (60) : 60 + 60 = **120** ;
- même montée avec 60 pièces en caisse : le lancement est accepté, à la fin `place('warehouse')`
  échoue faute d'or, l'entrepôt d'origine est reposé (sans ses porteurs) — **60 pièces, 32 planches
  et 20 pierres perdues**, sans message.

Concerne toutes les familles : 4 paliers d'habitation, pêche (jusqu'à 320 ×2 pour le port), mines
(260 ×2), scierie hydraulique (120 ×2), grand marché (160 ×2), exploitation, pavillon, grande carrière.
Si l'or manque aussi pour reposer l'ancien bâtiment (mine de fer 70, marché 40…), le bâtiment disparaît.

Piste : passer un drapeau à `place()` (ou une variante interne) qui saute le contrôle et le débit d'or
pour les remplacements ; dans la branche d'échec, rembourser coût et matériaux et réaffecter les ouvriers.
Ajouter un test : `treasury` avant/après une montée de famille = `goldCost` cible.

### C2 — Marché et moulin coûtent du tissu deux ères trop tôt — PROUVÉ

- `market.cost = { planks: 16, cloth: 4 }` (`buildings.ts:1160`), débloqué par `r_marketplace` ère 1 (`research.ts:204-215`).
- `windmill.cost = { planks: 22, stone: 14, cloth: 4 }` (`buildings.ts:955`), débloqué par `r_milling` ère 2.
- Le tissu ne vient que du tissage (`r_weaving`, ère 3) ; il n'est ni dans le stock de départ
  (`simulation.ts:265-271`) ni vendu par un partenaire (et le comptoir est lui-même ère 3).

Conséquences : la chaîne « Moulin et four » (« elle arrive complète », `research.ts:240`) ne tourne
qu'en ère 3 ; la boulangerie est constructible mais sans farine. Le marché — qui porte la
consommation de confort (`population.ts:86-100`) et le « bonheur des loisirs » — n'existe qu'en ère 3.
Les objectifs `market` (200) et `bread` (380), 8ᵉ et 11ᵉ de la liste, restent affichés sans pouvoir
aboutir ; mesuré : une fois les objectifs atteignables d'ère 1-2 terminés, les trois objectifs
actifs sont `market, bread, trade` — **tous impossibles en ère 2**.
Contredit DESIGN §2 (« Ère 1 … marché », « Ère 2 … moulin et four », « une chaîne n'est jamais
débloquée à moitié »). Le test `tests/simulation.repro.ts:67-109` ne contrôle que les intrants de
recette, pas les coûts de construction.

Piste : remplacer le tissu par des planches/pierre dans le coût du marché et du moulin (ou avancer le
tissu) ; étendre le test d'ère aux coûts de construction (le point fixe d'`audit.repro.ts` est
réutilisable tel quel).

### C3 — Cycle fer ↔ outils — PROUVÉ

`iron_mine.cost` contient `tools: 3` (`buildings.ts:631`). Outils = forge (`buildings.ts:890`, lingot
+ planche + charbon) ; lingot = fonderie (minerai de fer) ; minerai de fer = mine de fer… ou mine
profonde, qui coûte elle-même lingots + outils. Aucun partenaire ne vend d'outils ni de lingots ;
seuls Marchefort et Hauteroche (palier 2) vendent du minerai de fer.

Le point fixe le confirme : **sans commerce**, minerai de fer, lingots, outils, lingots d'or et
joaillerie ne sont *jamais* produits, et `lumber_camp, iron_mine, gold_mine, deep_mine, water_sawmill,
fishing_dock, fishing_harbour, great_quarry, goldsmith, lamp_post` ne sont *jamais* constructibles
(fonderie et forge constructibles mais jamais alimentées). **Avec** commerce, il faut avoir terminé
`r_trade_post` (ère 3) **et** `r_trade_routes` (ère 4, 2 200 pièces), bâtir un comptoir, acheter le
minerai par caravane. L'exploitation forestière, débloquée en ère 2, attend l'ère 4.
L'objectif `iron` (« Mine de fer et fonderie », `objectives.ts:146`) décrit un chemin impossible.
DESIGN §2 (« Ère 4 : fer, forge… ») ne mentionne pas cette dépendance au commerce.

Piste : retirer les outils du coût de la mine de fer (planches + pierre), et de l'exploitation
forestière (ère 2) ; ou faire vendre des outils/lingots par un hameau de palier 1.

### M1 — Palier commercial 4 inatteignable — PROUVÉ

`trade_tier` : 1 (`r_trade_post`), 2 (`r_trade_routes`), 3 (`r_guild_charter`) — rien pour 4.
`availablePartners` filtre `p.tier <= modifiers.tradeTier` (`economy.ts:33`) ; l'UI affiche
Kharel et Thulmark en « palier 4 » cadenassé pour toujours (`panels.ts:842-855`). Les tests
contournent en forçant `w.modifiers.tradeTier = 4` (`tests/trade.repro.ts:18,100`).
Effets de bord : `iron_ingot` (seul acheteur Thulmark) et `leather` (seul acheteur Kharel)
ne sont jamais vendables ; `feathers` jamais importables. DESIGN §8 promet quatre paliers.

Piste : donner `trade_tier: 4` à une étude d'ère 5 (ou faire passer `r_guild_charter` à 4 et
déplacer le 3), et un test « chaque palier de partenaire est atteignable par une étude ».

### M2 — Taverne jamais approvisionnée — PROUVÉ (simulation)

La taverne n'a ni recette ni `gather` → `currentInputs` est vide (`recipes.ts:40-52`) : ses employés
ne vont rien chercher. La logistique ne livre que les marchés (`logistics.ts:115-140`) et les
chandelles (université/chapelle). Mesuré : taverne avec 2 aubergistes, 60 bières en dépôt, 300 s
→ `inv.ale` reste 0, `stall = 'Plus de bière'`. Le bloc taverne de `population.ts:103-115`
(bonheur ×1,8 et 2,2 pièces par bière) ne s'exécute jamais. Elle garde son aura de service, mais
la source d'or « taverne » de DESIGN §2 et la chaîne « bière → taverne → bonheur » (§3) sont mortes.
Piste : ajouter un cas logistique « garnir la taverne en bière » (comme les chandelles), ou donner
à la taverne une recette `{ ale: 1 } → {}` pour que ses employés aillent chercher la bière.

### M3 — « Assolement triennal » sans effet — PROUVÉ

`{ kind: 'gather_yield', profession: 'farmer', mul: 1.45 }` (`research.ts:726`). `gatherYieldFor`
n'est appelé que dans `yieldFromNode` (`villagers.ts:284`), pour les bâtiments à `gather`. Les champs
sont des recettes ; leur production passe par `craftYield * outputMultiplier` (`behaviour.ts:512`).
Aucun fermier n'est jamais concerné. Piste : appliquer `gatherYieldFor(profession)` aux recettes de la
catégorie `farming`, ou créer un effet `farm_yield`.

### M4 — Le charbon minier ne sert pas de combustible — PROUVÉ

Les cinq ateliers « au charbon » exigent `charcoal` (`buildings.ts:850, 868-871, 944, 980, 1147`) ;
seuls la forge et l'orfèvre exigent `coal`. Leurs stocks acceptent pourtant `coal`, et DESIGN §3
annonce « La charbonnière (bois) le fournit tôt, la mine plus tard et en quantité » ; la mine se
décrit « Le charbon alimente fours et forges » (`buildings.ts:624`), le bien « Indispensable aux forges
et aux fours » (`goods.ts:104`). En pratique la mine de charbon (ère 3) ne soulage jamais la charbonnière.
Piste : recettes alternatives (`recipes`) avec `coal` pour ces ateliers, ou un mécanisme de
substitution de combustible.

### M5 — Chandelles — PROUVÉ (simulation)

`researchSpeed` teste `(b.inv.candles ?? 0) > 0` sans jamais décrémenter (`research.ts:40`). Mesuré :
40 chandelles à l'université, inchangées après 300 s. La logistique en livre tant que le stock local
est < 10 (`logistics.ts:192`). La chapelle accepte et reçoit des chandelles mais `rebuildServiceFields`
ne les regarde pas (`world.ts:1124-1126`) — « Les chandelles allumées renforcent son effet »
(`buildings.ts:1225`) est faux. Piste : consommer un débit par érudit et par seconde (nuit seulement,
comme le dit la description), et donner un bonus `faith` quand la chapelle en a.

### M6 — Familles bloquées au niveau I — PROUVÉ (simulation)

`maxLevelOf` renvoie 1 pour tout bâtiment qui a `upgradesTo` (`levels.ts:227`) : sa seule progression est
le changement de définition, qui repasse par `canPlace` (`world.ts:638-645`).
- Scierie → scierie hydraulique : `placement: 'shore'` (`buildings.ts:812`). 48 scieries posées autour du
  départ sur 6 graines : **0 améliorable** (42 « doit toucher l'eau », 6 relief).
- Mine de fer / d'or → mine profonde : `placement: { deposit: 'coal_vein' }` (`buildings.ts:674`) alors
  que la mine profonde « exploite n'importe quel filon ». 25 mines testées : 7 refus « doit couvrir un
  gisement », 4 refus relief.
Une scierie de l'intérieur — le cas normal — ne peut **jamais** progresser, ni par niveau ni par famille.
Piste : autoriser les niveaux sur place quand la montée de famille est impossible, ou rendre la
mine profonde `deposit` sur n'importe quel filon (règle « any of »).

### M7 — Arrondi des niveaux — PROUVÉ

Sortie par lot = `max(1, round(n × (1 + 0,35 × (niveau-1))))` (`behaviour.ts:512-514`, `villagers.ts:284-302`).
- n = 1 → I : 1, II : **1**, III : 2 (fonderie, orfèvre, menuiserie, peau de la boucherie et du pavillon, gibier de la bergerie).
- n = 2 → I : 2, II : 3, III : **3** (charbonnière, forge, fumoir, moulin, tissage, couture, tannerie, cordonnerie).
Le niveau II de la fonderie coûte 0,7× la construction + or et n'apporte qu'un poste ; le III de
huit ateliers coûte 1,2× la construction pour un poste. Piste : cumuler la fraction par bâtiment
(`b.outputRemainder`) au lieu d'arrondir chaque lot, ou réduire `recipe.work` au lieu de multiplier la sortie.
(Note : le multiplicateur s'applique aux sorties sans toucher aux intrants — boulangerie III : 2 farine → 9 pains.)

### M8 — Textes contre données — PROUVÉ

| Texte | Où | Réalité |
|---|---|---|
| Outils « Accélèrent tous les métiers de récolte » / « accélèrent tous vos récolteurs. Ils se remboursent en quelques jours » | `goods.ts:180`, `buildings.ts:894`, `objectives.ts:162` | aucun code ne lit le stock d'outils ; seul `r_blacksmithing` donne +10 % |
| Bottes « déplacements plus rapides » | `goods.ts:234`, `buildings.ts:1078` | confort 1,2 seulement ; `speedOf` ne les lit pas (`villagers.ts:85-93`) |
| Scierie hydraulique / Force hydraulique « deux fois plus de planches par rondin » | `buildings.ts:818`, `research.ts:643` | 6/3 = 2 contre 3/2 = 1,5 → ×1,33 |
| Mine profonde « deux fois plus vite » | `buildings.ts:685` | 3 unités/10 travail : charbon 0,30 vs 0,31 (mine de charbon), fer ×1,5, or ×3 |
| Poisson « se conserve mal », poisson fumé « tout l'hiver », grenier « conserve au frais », conservation « vous fera passer l'hiver » | `goods.ts:134,218`, `buildings.ts:359`, `research.ts:264` | aucune péremption dans la simulation |
| Vêtements / couture « surtout en hiver » | `goods.ts:229`, `buildings.ts:1042` | aucun effet saisonnier |
| Chapelle « chandelles renforcent son effet » | `buildings.ts:1225` | voir M5 |
| Taverne « Consomme de la bière… rapporte un peu d'or » | `buildings.ts:1243` | voir M2 |

### M9 — Économie : l'impôt ne finance rien — SUSPECTÉ

Impôt (`economy.ts:242-247`) : adultes × 2,2 × 2 × taux × moral × prestige par jour de 720 s.
À 60 habitants (~48 adultes, bonheur 55, rang 3) : ≈ 150 pièces/jour ≈ 12,5/min. À 120 habitants
(rang 4) : ≈ 28/min. Les ères 4 + 5 coûtent 89 460 pièces → ≈ 50 h de jeu à vitesse 1 sur l'impôt seul.
Commerce dès l'ère 4 (palier 2) : acheter 20 gibiers à Aubépine (~170 pièces) → 60 viandes vendues à
Marchefort (~13-23 pièces) toutes les 90 s ≈ 450 pièces/min nettes avec une seule boucherie —
×30 à ×40 l'impôt. Le commentaire « This is what pays for research, so the whole tree is balanced
against it » (`economy.ts:228-229`) ne tient plus ; la progression réelle dépend du commerce et des
clics de caravane, ce qui contredit « la partie tourne toute seule » (DESIGN §1). Le saut de l'ère 3
(5 130) à l'ère 4 (23 020, ×4,5) est le mur le plus raide de la courbe. À valider en partie réelle
(débit réel des caravanes et des porteurs).
Piste : plafonner la demande des partenaires sur les biens à forte marge, ou relever l'impôt / baisser
l'ère 4 ; un test de rythme « revenu commerce max / revenu impôt » borné.

### m1 — DESIGN.md périmé — PROUVÉ

- §6 : « un jour = 120 s, une saison = 6 jours, une année = 24 jours » ; code : `DAY_SECONDS = 720`,
  `DAYS_PER_SEASON = 3` (`clock.ts:12-13`) → année de 12 jours (§10 dit bien 720 s : le document se contredit).
- §10 : « Camp de bûcherons 7 rondins / ~15 unités » → `{ logs: 12 }` / 26 (`buildings.ts:374`).
- §10 : « Pain 3 nutrition (soit ~1,7 jour) » → 3 / 8,51 = **0,35 jour**.
- §10 : « Porteurs 25 % des adultes au maximum » → quota supprimé (§4 le dit, aucun code ne l'applique).
- §2 : « la bourse de fondation (150) » → `createNewGame` met 140 (`simulation.ts:234`) et écrase le 150
  de `world.ts:120` (valeur morte).
- §4 / `population.ts:217-219` : « environ un enfant tous les huit jours » → p = 0,0016 × bonheur/100 par s :
  attente moyenne ≈ 780 s à 80 de bonheur + 0,7 jour de grossesse ≈ **1,8 jour**.
- §3 « Sept familles » : le tableau en liste huit, et la famille chasse (camp → pavillon) manque ; la
  ligne « Mine → Mine profonde » ignore M6.
- §7 : un paragraphe coupe le tableau des événements (rendu Markdown cassé).
- §10 : « Ces valeurs sont toutes regroupées dans `src/data/` et `src/sim/villagers.ts` » → faux (m2).

### m2 — Chiffres d'équilibrage dans la logique (règle 2 de CLAUDE.md) — PROUVÉ

- `levels.ts:213-217, 270, 276, 310, 320` : postes/sortie/rayon par niveau, stockage +50 %, logement +40 %, barème de coût des niveaux.
- `research.ts:9, 37, 40, 166` : remboursement 80 %, 0,6 par érudit, ×1,35 chandelles, taux 50 % à l'ouverture de l'impôt.
- `economy.ts:9-11, 48-55, 64-65, 82, 99-101, 216, 223, 244, 268-272` : impôt, saisonnalité, marges caravanier, relation, prestige, seuils de rang.
- `events.ts:14-39, 85, 206, 220-222, 226, 299, 321` : météo, incendie, maladie, colporteur, saison difficile.
- `population.ts:94, 111-115, 118, 219, 289` : conversion confort, taverne, natalité, immigration.
- `world.ts:1061-1069, 1120-1150` : croissance saisonnière, plafonds de bonheur par service.
- `tilemap.ts:82-90` : vitesses de route ; `simulation.ts:234-274` : bourse, stock et colons de départ ;
  récompenses des objectifs dans `sim/objectives.ts`.
Piste : un `src/data/balance.ts` regroupant ces constantes.

### m3 à m14

Voir le tableau de synthèse ; preuves :
- m3 : `createVillager(…, rng.range(22, 38), …)` et `rng.range(1, 12)` (`events.ts:281, 284`) vs
  `OLD_AGE = 26`, `ADULT_AGE = 4` (`villagers.ts:14-15`) ; l'immigration, elle, tire 5-18 (`population.ts:298`).
- m4 : `scatterRuins` tire `cottage` à 40 % puis `canPlace` répond « Recherche manquante » ;
  15 parties : 97 ruines, toutes des cabanes.
- m5 : aucune étude n'a `craft_yield` ni `research_rate` ; `modifiers.craftYield` vaut toujours 1.
- m6 : `pop60` → `[population, 60]` seulement ; `jewel` → stock ≥ 3 (vendre fait *reculer* l'objectif).
- m8 : `startBumperCrop` filtre `category === 'farming'` (pâturages compris) et notifie même sans champ.
- m11 (ordre de grandeur, sans marche ni saison) : baies 5 nutrition / 8 travail = 0,63 ; viande
  (camp + boucherie) ≈ 10,2 / 16 = 0,64 ; pain ≈ 15 nutrition / ~37 travail (champ, moulin, four,
  charbonnière, rondins) = 0,41 — moins bon par travail, meilleur par stock et variété.
- m12 : `rt.relation + 2.5` par contrat, indépendamment de `amount`.
- m14 : `strength × (0,35 + 0,65 × employés/postes)` et `workerSlots` +1 par niveau : une chapelle II
  avec un seul prêtre passe de 1,0 à 0,675 de force.

---

## Annexes

Les sorties brutes du script suivent (graphe complet producteurs/consommateurs, ère réelle de
chaque bâtiment et bien, arbre complet, bornes de prix, table des niveaux, chiffres DESIGN,
vérifications dynamiques, liste auto des problèmes).

### Annexe A — `audit-output.md`

## 1. Intégrité des références
Bâtiments: 68, biens: 34, études: 51

## 2. Graphe production / consommation
| Bien | Producteurs | Consommateurs |
|---|---|---|
| logs | woodcutter_camp, lumber_camp, achat:aubepine(palier 1) | shack(construction), storehouse(construction), woodcutter_camp(construction), forester_hut(construction), gatherer_hut(construction), hunter_camp(construction), fisher_hut(construction), quarry(construction), clay_pit(construction), coal_mine(construction), wheat_field(construction), flax_field(construction), chicken_coop(construction), sheep_pasture(construction), sawmill(recette), sawmill(construction), water_sawmill(recette), charcoal_burner(recette), charcoal_burner(construction), butcher(construction), smokehouse(construction), weaver(construction), carpenter(construction), builders_yard(construction), fletcher(construction) |
| stone | quarry, great_quarry, achat:valmoreau(palier 1), achat:hauteroche(palier 2) | cottage(construction), house(construction), manor(construction), warehouse(construction), granary(construction), fishing_harbour(construction), cattle_pasture(construction), water_sawmill(construction), charcoal_burner(construction), brick_kiln(construction), smelter(construction), blacksmith(construction), smokehouse(construction), windmill(construction), bakery(construction), brewery(construction), tannery(construction), chandlery(construction), grand_market(construction), trade_post(construction), chapel(construction), tavern(construction), university(construction), well(construction), firewatch(construction), cobbled_road(construction), village_green(construction), fountain(construction), statue(construction) |
| clay | clay_pit, achat:valmoreau(palier 1), achat:cite_haute(palier 3) | brick_kiln(recette) |
| coal | coal_mine, deep_mine, achat:pont_de_saule(palier 2), achat:hauteroche(palier 2) | blacksmith(recette), goldsmith(recette) |
| iron_ore | iron_mine, deep_mine, achat:marchefort(palier 2), achat:hauteroche(palier 2) | smelter(recette) |
| gold_ore | gold_mine, deep_mine, achat:cite_haute(palier 3), achat:khared_oasis(palier 4) | smelter(recette) |
| wheat | wheat_field, achat:chaume_les_pres(palier 1) | chicken_coop(recette), sheep_pasture(recette), cattle_pasture(recette), windmill(recette), brewery(recette) |
| flax | flax_field, achat:marchefort(palier 2), achat:port_argente(palier 3) | weaver(recette) |
| berries | gatherer_hut, achat:aubepine(palier 1) | repas |
| game | hunter_camp, hunting_lodge, sheep_pasture, cattle_pasture, achat:aubepine(palier 1) | butcher(recette) |
| fish | fisher_hut, fishing_pier, fishing_dock, fishing_harbour, achat:port_argente(palier 3), achat:thulmark(palier 4) | smokehouse(recette), repas |
| wool | sheep_pasture, achat:chaume_les_pres(palier 1), achat:khared_oasis(palier 4) | weaver(recette) |
| hide | hunting_lodge, cattle_pasture, butcher, achat:pont_de_saule(palier 2), achat:thulmark(palier 4) | tannery(recette) |
| eggs | chicken_coop, achat:chaume_les_pres(palier 1) | repas |
| feathers | chicken_coop, achat:thulmark(palier 4) | tailor(recette), fletcher(recette) |
| planks | sawmill, water_sawmill | cottage(construction), house(construction), manor(construction), warehouse(construction), granary(construction), lumber_camp(construction), forester_hut(construction), hunter_camp(construction), hunting_lodge(construction), fishing_pier(construction), fishing_dock(construction), fishing_harbour(construction), great_quarry(construction), coal_mine(construction), iron_mine(construction), gold_mine(construction), deep_mine(construction), chicken_coop(construction), sheep_pasture(construction), cattle_pasture(construction), water_sawmill(construction), brick_kiln(construction), smelter(construction), blacksmith(recette), blacksmith(construction), goldsmith(construction), butcher(construction), windmill(construction), bakery(construction), brewery(construction), weaver(construction), tailor(construction), tannery(construction), cobbler(construction), carpenter(recette), carpenter(construction), builders_yard(construction), fletcher(recette), fletcher(construction), chandlery(construction), market(construction), grand_market(construction), trade_post(construction), chapel(construction), tavern(construction), university(construction), firewatch(construction), healer_hut(construction), bench(construction), village_green(construction), lamp_post(construction), fountain(construction), theatre(construction), vente:aubepine(palier 1), vente:port_argente(palier 3) |
| bricks | brick_kiln | house(construction), manor(construction), goldsmith(construction), vente:marchefort(palier 2) |
| charcoal | charcoal_burner | brick_kiln(recette), smelter(recette), smokehouse(recette), bakery(recette), chandlery(recette), vente:valmoreau(palier 1) |
| iron_ingot | smelter | fishing_dock(construction), fishing_harbour(construction), gold_mine(construction), deep_mine(construction), water_sawmill(construction), blacksmith(recette), goldsmith(construction), lamp_post(construction), vente:thulmark(palier 4) |
| gold_ingot | smelter | goldsmith(recette), vente:cite_haute(palier 3) |
| flour | windmill | bakery(recette) |
| tools | blacksmith | lumber_camp(construction), great_quarry(construction), iron_mine(construction), gold_mine(construction), deep_mine(construction), vente:aubepine(palier 1), vente:chaume_les_pres(palier 1), vente:port_argente(palier 3), vente:thulmark(palier 4) |
| furniture | carpenter | manor(construction), marché(confort), vente:pont_de_saule(palier 2), vente:cite_haute(palier 3), vente:khared_oasis(palier 4) |
| cloth | weaver | fishing_dock(construction), fishing_harbour(construction), windmill(construction), tailor(recette), tailor(construction), chandlery(recette), market(construction), grand_market(construction), healer_hut(construction), theatre(construction), vente:chaume_les_pres(palier 1) |
| leather | tannery | hunting_lodge(construction), cobbler(recette), cobbler(construction), vente:khared_oasis(palier 4) |
| arrows | fletcher | hunting_lodge(consomme), vente:pont_de_saule(palier 2) |
| jewellery | goldsmith | marché(confort), vente:cite_haute(palier 3) |
| bread | bakery | repas, vente:aubepine(palier 1), vente:valmoreau(palier 1), vente:marchefort(palier 2), vente:hauteroche(palier 2), vente:thulmark(palier 4) |
| meat | butcher | repas, vente:marchefort(palier 2) |
| smoked_fish | smokehouse | repas, vente:pont_de_saule(palier 2), vente:hauteroche(palier 2), vente:khared_oasis(palier 4) |
| ale | brewery | repas, marché(confort), vente:chaume_les_pres(palier 1), vente:pont_de_saule(palier 2), vente:hauteroche(palier 2), vente:port_argente(palier 3) |
| clothes | tailor | marché(confort), vente:hauteroche(palier 2), vente:cite_haute(palier 3), vente:thulmark(palier 4) |
| boots | cobbler | marché(confort), vente:valmoreau(palier 1), vente:port_argente(palier 3) |
| candles | chandlery | marché(confort), vente:marchefort(palier 2), vente:khared_oasis(palier 4) |

## 3. Ère de disponibilité réelle (point fixe)
Palier commercial 1: ère 3
Palier commercial 2: ère 4
Palier commercial 3: ère 5
Palier commercial 4: ère Infinity

### Bâtiments : ère de déblocage vs ère où il devient constructible / opérationnel
(0 = disponible dès le départ ; « stock » = coût couvert seulement par le stock de départ)
| Bâtiment | Étude | Ère déblocage | Constructible (sans commerce) | Opérationnel (sans commerce) | Constructible (avec commerce) | Opérationnel (avec commerce) |
|---|---|---|---|---|---|---|
| town_hall | — | 0 | 0 | 0 | 0 | 0 |
| shack | — | 0 | 0 | 0 | 0 | 0 |
| cottage | r_cottages | 1 | 1 | 1 | 1 | 1 |
| house | r_masonry_homes | 4 | 4 | 4 | 4 | 4 |
| manor | r_burgher_manors | 5 | 5 | 5 | 5 | 5 |
| storehouse | — | 0 | 0 | 0 | 0 | 0 |
| warehouse | r_logistics | 4 | 4 | 4 | 4 | 4 |
| granary | r_food_preservation | 2 | 2 | 2 | 2 | 2 |
| woodcutter_camp | — | 0 | 0 | 0 | 0 | 0 |
| lumber_camp | r_lumber_camp | 2 | **jamais** | **jamais** | 4 | 4 |
| forester_hut | r_forestry | 1 | 1 | 1 | 1 | 1 |
| gatherer_hut | — | 0 | 0 | 0 | 0 | 0 |
| hunter_camp | r_hunting | 1 | 1 | 1 | 1 | 1 |
| hunting_lodge | r_fletching | 4 | 4 | 4 | 4 | 4 |
| fisher_hut | r_fishing | 1 | 1 | 1 | 1 | 1 |
| fishing_pier | r_nets | 3 | 3 | 3 | 3 | 3 |
| fishing_dock | r_fishing_boats | 5 | **jamais** | **jamais** | 5 | 5 |
| fishing_harbour | r_harbour | 5 | **jamais** | **jamais** | 5 | 5 |
| quarry | r_quarrying | 1 | 1 | 1 | 1 | 1 |
| great_quarry | r_heavy_quarrying | 5 | **jamais** | **jamais** | 5 | 5 |
| clay_pit | r_clay_working | 4 | 4 | 4 | 4 | 4 |
| coal_mine | r_mining | 3 | 3 | 3 | 3 | 3 |
| iron_mine | r_iron_working | 4 | **jamais** | **jamais** | 4 | 4 |
| gold_mine | r_gold_prospecting | 5 | **jamais** | **jamais** | 5 | 5 |
| deep_mine | r_deep_mining | 5 | **jamais** | **jamais** | 5 | 5 |
| wheat_field | r_agriculture | 2 | 2 | 2 | 2 | 2 |
| flax_field | r_flax | 5 | 5 | 5 | 5 | 5 |
| chicken_coop | r_husbandry_fowl | 2 | 2 | 2 | 2 | 2 |
| sheep_pasture | r_husbandry_sheep | 3 | 3 | 3 | 3 | 3 |
| cattle_pasture | r_husbandry_cattle | 4 | 4 | 4 | 4 | 4 |
| sawmill | — | 0 | 0 | 0 | 0 | 0 |
| water_sawmill | r_water_power | 5 | **jamais** | **jamais** | 5 | 5 |
| charcoal_burner | r_charcoal | 2 | 2 | 2 | 2 | 2 |
| brick_kiln | r_clay_working | 4 | 4 | 4 | 4 | 4 |
| smelter | r_iron_working | 4 | 4 | **jamais** | 4 | 4 |
| blacksmith | r_blacksmithing | 4 | 4 | **jamais** | 4 | 4 |
| goldsmith | r_goldsmithing | 5 | **jamais** | **jamais** | 5 | 5 |
| butcher | r_hunting | 1 | 1 | 1 | 1 | 1 |
| smokehouse | r_food_preservation | 2 | 2 | 2 | 2 | 2 |
| windmill | r_milling | 2 | 3 | 3 | 3 | 3 |
| bakery | r_milling | 2 | 2 | 3 | 2 | 3 |
| brewery | r_brewing | 4 | 4 | 4 | 4 | 4 |
| weaver | r_weaving | 3 | 3 | 3 | 3 | 3 |
| tailor | r_weaving | 3 | 3 | 3 | 3 | 3 |
| tannery | r_tanning | 3 | 3 | 3 | 3 | 3 |
| cobbler | r_tanning | 3 | 3 | 3 | 3 | 3 |
| carpenter | r_carpentry | 2 | 2 | 2 | 2 | 2 |
| builders_yard | r_master_builders | 2 | 2 | 2 | 2 | 2 |
| fletcher | r_fletching | 4 | 4 | 4 | 4 | 4 |
| chandlery | r_chandlery | 5 | 5 | 5 | 5 | 5 |
| market | r_marketplace | 1 | 3 | 3 | 3 | 3 |
| grand_market | r_grand_market | 5 | 5 | 5 | 5 | 5 |
| trade_post | r_trade_post | 3 | 3 | 3 | 3 | 3 |
| chapel | r_faith | 3 | 3 | 3 | 3 | 3 |
| tavern | r_brewing | 4 | 4 | 4 | 4 | 4 |
| university | — | 0 | 0 | 0 | 0 | 0 |
| well | — | 0 | 0 | 0 | 0 | 0 |
| firewatch | r_firewatch | 4 | 4 | 4 | 4 | 4 |
| healer_hut | r_herbalism | 4 | 4 | 4 | 4 | 4 |
| dirt_path | r_paths | 1 | 1 | 1 | 1 | 1 |
| cobbled_road | r_cobbled_roads | 3 | 3 | 3 | 3 | 3 |
| flower_bed | r_village_adornment | 2 | 2 | 2 | 2 | 2 |
| bench | r_village_adornment | 2 | 2 | 2 | 2 | 2 |
| village_green | r_village_adornment | 2 | 2 | 2 | 2 | 2 |
| lamp_post | r_civic_pride | 4 | **jamais** | **jamais** | 4 | 4 |
| fountain | r_civic_pride | 4 | 4 | 4 | 4 | 4 |
| statue | r_civic_pride | 4 | 4 | 4 | 4 | 4 |
| theatre | r_civic_pride | 4 | 4 | 4 | 4 | 4 |

### Biens : première ère de production
| Bien | Sans commerce | Avec commerce | Dans le stock de départ |
|---|---|---|---|
| logs | 0 | 0 | oui |
| stone | 1 | 1 | oui |
| clay | 4 | 3 |  |
| coal | 3 | 3 |  |
| iron_ore | **jamais** | 4 |  |
| gold_ore | **jamais** | 5 |  |
| wheat | 2 | 2 |  |
| flax | 5 | 4 |  |
| berries | 0 | 0 | oui |
| game | 1 | 1 |  |
| fish | 1 | 1 |  |
| wool | 3 | 3 |  |
| hide | 1 | 1 |  |
| eggs | 2 | 2 |  |
| feathers | 2 | 2 |  |
| planks | 0 | 0 | oui |
| bricks | 4 | 4 |  |
| charcoal | 2 | 2 |  |
| iron_ingot | **jamais** | 4 |  |
| gold_ingot | **jamais** | 5 |  |
| flour | 3 | 3 |  |
| tools | **jamais** | 4 |  |
| furniture | 2 | 2 |  |
| cloth | 3 | 3 |  |
| leather | 3 | 3 |  |
| arrows | 4 | 4 |  |
| jewellery | **jamais** | 5 |  |
| bread | 3 | 3 | oui |
| meat | 1 | 1 |  |
| smoked_fish | 2 | 2 |  |
| ale | 4 | 4 |  |
| clothes | 3 | 3 |  |
| boots | 3 | 3 |  |
| candles | 5 | 5 |  |

## 4. Arbre de recherche
| Ère | Études | Coût total | Coût moyen | Durée totale (s) |
|---|---|---|---|---|
| 1 | 8 | 605 | 76 | 660 |
| 2 | 9 | 2335 | 259 | 1415 |
| 3 | 8 | 5130 | 641 | 1885 |
| 4 | 13 | 23020 | 1771 | 4445 |
| 5 | 13 | 66440 | 5111 | 6490 |

| Étude | Ère | Coût | Durée | Débloque | Effets |
|---|---|---|---|---|---|
| r_forestry | 1 | 65 | 75 | forester_hut | — |
| r_hunting | 1 | 85 | 95 | hunter_camp, butcher | — |
| r_fishing | 1 | 55 | 70 | fisher_hut | — |
| r_quarrying | 1 | 100 | 100 | quarry | — |
| r_paths | 1 | 50 | 55 | dirt_path | — |
| r_taxation | 1 | 50 | 65 | — | {"kind":"taxation"} |
| r_cottages | 1 | 110 | 110 | cottage | {"kind":"happiness","add":2} |
| r_marketplace | 1 | 90 | 90 | market | — |
| r_agriculture | 2 | 225 | 140 | wheat_field | — |
| r_milling | 2 | 305 | 175 | windmill, bakery | {"kind":"happiness","add":2} |
| r_charcoal | 2 | 190 | 125 | charcoal_burner | — |
| r_food_preservation | 2 | 255 | 160 | granary, smokehouse | {"kind":"food_upkeep","mul":0.9} |
| r_carpentry | 2 | 240 | 150 | carpenter | — |
| r_husbandry_fowl | 2 | 270 | 160 | chicken_coop | — |
| r_lumber_camp | 2 | 320 | 190 | lumber_camp | {"kind":"work_speed","profession":"woodcutter","mul":1.25} {"kind":"gather_yield","profession":"woodcutter","mul":1.15} |
| r_village_adornment | 2 | 225 | 140 | flower_bed, bench, village_green | {"kind":"happiness","add":1} |
| r_master_builders | 2 | 305 | 175 | builders_yard | {"kind":"building_level","value":2} |
| r_weaving | 3 | 610 | 225 | weaver, tailor | {"kind":"happiness","add":2} |
| r_tanning | 3 | 650 | 240 | tannery, cobbler | {"kind":"move_speed","mul":1.12} |
| r_husbandry_sheep | 3 | 685 | 250 | sheep_pasture | — |
| r_mining | 3 | 755 | 260 | coal_mine | — |
| r_trade_post | 3 | 810 | 275 | trade_post | {"kind":"trade_tier","value":1} |
| r_nets | 3 | 540 | 210 | fishing_pier | — |
| r_faith | 3 | 575 | 225 | chapel | — |
| r_cobbled_roads | 3 | 505 | 200 | cobbled_road | — |
| r_iron_working | 4 | 1800 | 350 | iron_mine, smelter | — |
| r_blacksmithing | 4 | 1900 | 360 | blacksmith | {"kind":"work_speed","mul":1.1} |
| r_clay_working | 4 | 1600 | 325 | clay_pit, brick_kiln | — |
| r_masonry_homes | 4 | 2000 | 375 | house | {"kind":"fire_risk","mul":0.85} |
| r_fletching | 4 | 1700 | 340 | fletcher, hunting_lodge | — |
| r_brewing | 4 | 1760 | 345 | brewery, tavern | — |
| r_husbandry_cattle | 4 | 1900 | 360 | cattle_pasture | — |
| r_logistics | 4 | 1640 | 325 | warehouse | {"kind":"carry_capacity","mul":1.4} {"kind":"storage","mul":1.25} |
| r_trade_routes | 4 | 2200 | 390 | — | {"kind":"trade_tier","value":2} |
| r_firewatch | 4 | 1560 | 310 | firewatch | {"kind":"fire_risk","mul":0.75} |
| r_herbalism | 4 | 1520 | 305 | healer_hut | {"kind":"disease_resist","mul":0.6} |
| r_civic_pride | 4 | 1640 | 310 | lamp_post, fountain, statue, theatre | {"kind":"happiness","add":2} |
| r_grand_works | 4 | 1800 | 350 | — | {"kind":"building_level","value":3} {"kind":"build_speed","mul":1.15} |
| r_gold_prospecting | 5 | 4400 | 475 | gold_mine | — |
| r_goldsmithing | 5 | 5720 | 525 | goldsmith | {"kind":"happiness","add":2} |
| r_deep_mining | 5 | 5280 | 500 | deep_mine | {"kind":"deposit_richness","mul":2.2} |
| r_water_power | 5 | 4840 | 490 | water_sawmill | — |
| r_grand_market | 5 | 5060 | 495 | grand_market | {"kind":"happiness","add":3} |
| r_burgher_manors | 5 | 6600 | 560 | manor | {"kind":"happiness","add":4} |
| r_fishing_boats | 5 | 4180 | 460 | fishing_dock | — |
| r_harbour | 5 | 7040 | 590 | fishing_harbour | {"kind":"food_upkeep","mul":0.95} |
| r_guild_charter | 5 | 7480 | 600 | — | {"kind":"trade_tier","value":3} |
| r_chandlery | 5 | 3740 | 440 | chandlery | — |
| r_crop_rotation | 5 | 4620 | 480 | — | {"kind":"gather_yield","profession":"farmer","mul":1.45} |
| r_heavy_quarrying | 5 | 3960 | 450 | great_quarry | {"kind":"gather_yield","profession":"quarrier","mul":1.2} |
| r_flax | 5 | 3520 | 425 | flax_field | — |

## 5. Commerce
| Conversion (1 lot) | Atelier | Coût achat min | Revente max | Revente min | Marge min | Travail |
|---|---|---|---|---|---|---|
| 2 logs → 3 planks | sawmill | 3.8 | 38.8 | 19.0 | 15.2 | 8 |
| 3 logs → 6 planks | water_sawmill | 5.8 | 77.6 | 38.1 | 32.3 | 7 |
| 3 logs → 2 charcoal | charcoal_burner | 5.8 | 21.9 | 13.8 | 8.0 | 12 |
| 1 game → 3 meat + 1 hide | butcher | 7.4 | 101.2 | 32.8 | 25.4 | 9 |
| 3 wheat → 3 ale | brewery | 7.7 | 120.3 | 28.5 | 20.8 | 14 |
| 2 wool → 2 cloth | weaver | 8.6 | 46.0 | 22.5 | 13.9 | 12 |
| 3 flax → 2 cloth | weaver | 10.9 | 46.0 | 22.5 | 11.6 | 13 |
| 2 hide → 2 leather | tannery | 10.3 | 70.5 | 40.7 | 30.3 | 13 |

## 6. Rendement des niveaux I/II/III (sortie par lot, arrondie comme en jeu)
| Bâtiment | Sortie I | Sortie II | Sortie III | Ouvriers I/II/III |
|---|---|---|---|---|
| lumber_camp | 17 logs | 23 logs | 29 logs | 4/5/6 |
| gatherer_hut | 5 berries | 7 berries | 9 berries | 2/3/4 |
| hunting_lodge | 3 game, 1 hide | 4 game, 1 hide | 5 game, 2 hide | 4/5/6 |
| fishing_harbour | 12 fish | 16 fish | 20 fish | 8/9/10 |
| great_quarry | 7 stone | 9 stone | 12 stone | 6/7/8 |
| clay_pit | 5 clay | 7 clay | 9 clay | 2/3/4 |
| deep_mine | 3 (filon) | 4 (filon) | 5 (filon) | 7/8/9 |
| wheat_field | 10 wheat | 14 wheat | 17 wheat | 3/4/5 |
| flax_field | 8 flax | 11 flax | 14 flax | 3/4/5 |
| chicken_coop | 4 eggs, 2 feathers | 5 eggs, 3 feathers | 7 eggs, 3 feathers | 2/3/4 |
| sheep_pasture | 4 wool, 1 game | 5 wool, 1 game | 7 wool, 2 game | 3/4/5 |
| cattle_pasture | 3 game, 2 hide | 4 game, 3 hide | 5 game, 3 hide | 4/5/6 |
| water_sawmill | 6 planks | 8 planks | 10 planks | 4/5/6 |
| charcoal_burner | 2 charcoal | 3 charcoal | 3 charcoal | 2/3/4 |
| brick_kiln | 4 bricks | 5 bricks | 7 bricks | 3/4/5 |
| smelter | 1 iron_ingot | 1 iron_ingot | 2 iron_ingot | 3/4/5 |
| blacksmith | 2 tools | 3 tools | 3 tools | 2/3/4 |
| goldsmith | 1 jewellery | 1 jewellery | 2 jewellery | 2/3/4 |
| butcher | 3 meat, 1 hide | 4 meat, 1 hide | 5 meat, 2 hide | 2/3/4 |
| smokehouse | 2 smoked_fish | 3 smoked_fish | 3 smoked_fish | 2/3/4 |
| windmill | 2 flour | 3 flour | 3 flour | 2/3/4 |
| bakery | 5 bread | 7 bread | 9 bread | 2/3/4 |
| brewery | 3 ale | 4 ale | 5 ale | 2/3/4 |
| weaver | 2 cloth | 3 cloth | 3 cloth | 2/3/4 |
| tailor | 2 clothes | 3 clothes | 3 clothes | 2/3/4 |
| tannery | 2 leather | 3 leather | 3 leather | 2/3/4 |
| cobbler | 2 boots | 3 boots | 3 boots | 2/3/4 |
| carpenter | 1 furniture | 1 furniture | 2 furniture | 2/3/4 |
| fletcher | 6 arrows | 8 arrows | 10 arrows | 2/3/4 |
| chandlery | 4 candles | 5 candles | 7 candles | 2/3/4 |

## 7. Chiffres de DESIGN.md vs code
DAY_SECONDS=720 (DESIGN §6: 120 s ; §10: 720 s)
DAYS_PER_SEASON=3 (DESIGN §6: 6 jours, année 24)
NUTRITION_PER_DAY=8.51 (DESIGN: ≈8,5)
Pain: 3 nutrition = 0.35 jour (DESIGN: ~1,7 jour)
Trésor de départ createNewGame=140 ; World.treasury par défaut=150 (DESIGN: 150)
Larder: 165 unités, 255 nutrition = 3.00 jours pour 10
Bûcherons: {"logs":12} / 26 travail (DESIGN: 7 rondins / ~15)
BASE_SPEED=2.6, ADULT_AGE=4, OLD_AGE=26
Storehouse 300/22, granary 600, warehouse 900/40

## 8. Objectifs
| # | id | Récompense |
|---|---|---|
| 1 | wood | 50 |
| 2 | sawmill | 80 |
| 3 | food | 60 |
| 4 | houses | 110 |
| 5 | university | 60 |
| 6 | research | 40 |
| 7 | forester | 120 |
| 8 | market | 200 |
| 9 | pop20 | 260 |
| 10 | stone | 180 |
| 11 | bread | 380 |
| 12 | trade | 310 |
| 13 | clothes | 450 |
| 14 | iron | 570 |
| 15 | pop60 | 800 |
| 16 | tools | 650 |
| 17 | jewel | 1300 |
| 18 | city | 2300 |
Total récompenses: 7920

## 9. Vérifications dynamiques (simulation headless)
Ruines sur 15 parties: {"shack":97}
Taverne (2 aubergistes, 60 bières en dépôt, 300 s): ale max en taverne = 0, stall = Plus de bière, ouvriers = 2
Université: chandelles max 40, avant/après 300 s supplémentaires: 40 → 40
Mines de fer/or posées: 25, résultat canUpgrade → mine profonde: {"ok":14,"Pas assez de place (doit couvrir un gisement)":7,"Pas assez de place (terrain occupé ou trop pentu)":4}

## 10. Problèmes détectés automatiquement
- [CRIT] partenaire khared_oasis (palier 4) inatteignable : aucune étude ne donne trade_tier 4
- [CRIT] partenaire thulmark (palier 4) inatteignable : aucune étude ne donne trade_tier 4
- [MAJ] lumber_camp: débloqué ère 2 mais constructible au plus tôt ère 4 (même avec commerce) ; sans commerce jamais
- [MIN] fishing_dock: débloqué ère 5, constructible ère 5 uniquement via commerce (sans commerce: jamais)
- [MIN] fishing_harbour: débloqué ère 5, constructible ère 5 uniquement via commerce (sans commerce: jamais)
- [MIN] great_quarry: débloqué ère 5, constructible ère 5 uniquement via commerce (sans commerce: jamais)
- [MIN] iron_mine: débloqué ère 4, constructible ère 4 uniquement via commerce (sans commerce: jamais)
- [MIN] gold_mine: débloqué ère 5, constructible ère 5 uniquement via commerce (sans commerce: jamais)
- [MIN] deep_mine: débloqué ère 5, constructible ère 5 uniquement via commerce (sans commerce: jamais)
- [MIN] water_sawmill: débloqué ère 5, constructible ère 5 uniquement via commerce (sans commerce: jamais)
- [MIN] goldsmith: débloqué ère 5, constructible ère 5 uniquement via commerce (sans commerce: jamais)
- [MAJ] windmill: débloqué ère 2 mais constructible au plus tôt ère 3 (même avec commerce) ; sans commerce 3
- [MAJ] bakery: constructible ère 2 mais opérationnel ère 3
- [MAJ] market: débloqué ère 1 mais constructible au plus tôt ère 3 (même avec commerce) ; sans commerce 3
- [MIN] lamp_post: débloqué ère 4, constructible ère 4 uniquement via commerce (sans commerce: jamais)
- [CRIT] r_crop_rotation: gather_yield sur 'farmer' mais aucun bâtiment de cueillette n'emploie ce métier (les champs sont des recettes) → effet nul
- [MIN] type d'effet 'craft_yield' déclaré mais jamais utilisé par une étude
- [MIN] type d'effet 'research_rate' déclaré mais jamais utilisé par une étude
- [MIN] hunting_lodge: niveau II ne change pas la sortie de hide (1 → 1 par lot, arrondi)
- [MIN] sheep_pasture: niveau II ne change pas la sortie de game (1 → 1 par lot, arrondi)
- [MIN] smelter: niveau II ne change pas la sortie de iron_ingot (1 → 1 par lot, arrondi)
- [MIN] goldsmith: niveau II ne change pas la sortie de jewellery (1 → 1 par lot, arrondi)
- [MIN] butcher: niveau II ne change pas la sortie de hide (1 → 1 par lot, arrondi)
- [MIN] carpenter: niveau II ne change pas la sortie de furniture (1 → 1 par lot, arrondi)
- [CRIT] Taverne: aucune bière livrée en 300 s malgré 60 en stock (aucun mécanisme ne l'approvisionne)
- [MAJ] Université: les chandelles ne sont jamais consommées (bonus ×1,35 permanent)
### Annexe B — `upgrade-output.md`

## Montée de famille : or débité
shack → cottage (goldCost 20) : startUpgrade=true, débité au lancement 20, débité à la fin 20, total 40, bâtiment créé=true
storehouse → warehouse (goldCost 60) : startUpgrade=true, débité au lancement 60, débité à la fin 60, total 120, bâtiment créé=true
Entrepôt → Grand entrepôt avec 60 pièces : startUpgrade=true, trésor final 0, grand entrepôt=false, entrepôt restauré=true (ouvriers 0 → 0)

## Objectifs affichés quand le village a fini les objectifs 1-7 et 9-10
Actifs : market, bread, trade

## Scierie → scierie hydraulique (48 scieries posées)
{"Pas assez de place (doit toucher l'eau)":42,"Pas assez de place (terrain occupé ou trop pentu)":6}
