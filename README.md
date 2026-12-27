# Mindmark

Visualise (v1) puis édite (v2) des fichiers markdown en vue mindmap.
Utilisable via une extension VSCode ou en ligne de commande.

Extension VSCode : « Mindmark (zRenard) » sur le
[Marketplace](https://marketplace.visualstudio.com/items?itemName=zrenard.zrenard-mindmark)
(`code --install-extension zrenard.zrenard-mindmark`).

## Prérequis

- Node.js >= 20 (npm >= 7 pour les workspaces, inclus)

## Installation

```bash
npm install
npm run build
npm test        # build + tests de rendu headless (jsdom)
```

## CLI

```bash
# Génère un HTML autonome
node packages/cli/dist/index.js render examples/demo.md -o carte.html

# Serveur local avec rechargement à chaque sauvegarde
node packages/cli/dist/index.js serve examples/demo.md
# puis ouvrir http://localhost:8137

# Métriques de la carte (tableaux markdown, ou --json)
node packages/cli/dist/index.js stats examples/demo.md
```

Pour disposer de la commande `mindmark` globalement pendant le dev :

```bash
cd packages/cli && npm link
mindmark render ../../examples/demo.md
```

## Extension VSCode (mode développement)

1. Ouvrir la racine du repo dans VSCode (`File > Open Folder`)
2. `F5` (« Lancer l'extension ») : le projet se compile puis une fenêtre
   *Extension Development Host* s'ouvre, directement sur le dossier `examples/`
3. Y ouvrir un fichier `.md` (par ex. `demo.md`)
4. Cliquer sur l'icône mindmap dans la barre de titre de l'éditeur,
   ou `Ctrl+K M` — l'aperçu s'ouvre à côté et se met à jour pendant la frappe

Navigation et édition entre l'éditeur et la vue :

- `Ctrl+clic` (`Cmd+clic` sur Mac) sur un nœud → le curseur saute sur le titre
  correspondant dans le fichier
- `Ctrl+clic` (`Cmd+clic` sur Mac) sur le bouton `+` ou `−` d'un nœud → toute
  sa branche est dépliée, sous-nœuds compris (`tree`, `map`, `radial`)
- déplacer le curseur dans le fichier → le nœud correspondant est surligné en
  orange dans la vue (le titre de la section courante, ou le plus proche au-dessus)
- **double-clic sur un nœud → renommage** : un champ s'ouvre sur place,
  `Entrée` valide (le titre est réécrit dans le markdown), `Échap` annule
- **clic droit sur un nœud → menu d'actions** : renommer (même champ que le
  double-clic), ajouter un nœud enfant,
  ajouter un nœud frère, supprimer la branche (titre, corps et sous-sections).
  La racine est protégée : on ne peut ni la supprimer ni lui donner un frère.
  Après un ajout dans VSCode, le texte du nouveau nœud est sélectionné dans
  l'éditeur, prêt à être tapé.
- **glisser-déposer un nœud sur un autre → déplacement de la branche** (titre,
  corps et sous-sections ; les niveaux `#` sont réajustés). L'endroit du dépôt
  sur la boîte cible décide de la position, indiquée par l'étiquette qui suit
  la souris :
  - au centre → dernier enfant de la cible
  - premier quart → frère placé avant la cible
  - dernier quart → frère placé après la cible

  Les quarts se lisent dans le sens où les frères sont alignés : de haut en
  bas, sauf en `tree` avec `direction: up | down` (de gauche à droite).
  `Échap` annule. La racine ne se déplace pas, et une branche ne peut pas
  être déposée dans ses propres descendants.
- **`Alt`+glisser → copie de la branche** (`Option` sur Mac), au même endroit
  qu'un déplacement ; l'original ne bouge pas. `Alt+Maj` relie en plus la copie
  à l'original par une [relation](#relations). C'est l'état des touches au
  dépôt qui compte, l'étiquette l'indique. La copie garde progression, coût,
  échéance et étiquettes ; les relations internes à la branche sont refaites
  entre les copies.

Toutes ces interactions fonctionnent dans les quatre dispositions.

### Clavier et recherche

Un clic sélectionne un nœud (contour bleu) ; le clavier prend le relais
(bouton **⌨** ou touche `?` pour afficher l'aide) :

| Touche | Action |
| --- | --- |
| `←` `↑` `→` `↓` | nœud voisin dans cette direction, à l'écran (toutes dispositions) |
| `Début` | racine |
| `Espace` | plier / déplier la branche |
| `1` `2` `3` | déplier jusqu'au niveau 1, 2 ou 3 (le reste est replié) et recentrer la carte ; aussi boutons **N1** **N2** **N3** |
| `Tab` | ajouter un nœud enfant, puis le renommer |
| `Entrée` | ajouter un nœud frère (enfant pour la racine), puis le renommer |
| `F2` | renommer |
| `Suppr` | supprimer la branche (la sélection passe au parent) |
| `Ctrl+F` ou `/` | rechercher |
| `M` | métriques de la carte ou du nœud sélectionné ; aussi bouton **📊** |
| `Échap` | fermer le menu, l'aide, les métriques ou la recherche ; sinon désélectionner |

Les touches d'édition (`Tab`, `Entrée`, `F2`, `Suppr`) n'agissent que dans
l'extension et `serve` ; une page générée par `render` reste en lecture
seule. Un nœud ajouté depuis le menu contextuel ouvre lui aussi son
renommage.

### Progression des tâches

Les éléments de liste `- [ ]` et `- [x]` affichent leur progression. Un
clic droit sur une tâche terminale permet de choisir 0, 10, 25, 35, 50, 65,
75, 90 ou 100 %. Les valeurs intermédiaires sont enregistrées dans le
commentaire JSON du nœud, par exemple :

```markdown
- [ ] Préparer <!-- {"progress": 35} -->
```

À 0 % la case est vide ; à 100 % elle est cochée. La progression d'un
parent est calculée automatiquement comme la moyenne des progressions de
ses enfants directs qui contiennent des tâches : chaque branche compte une
fois, quelle que soit sa profondeur. Les valeurs sont arrondies uniquement
à l'affichage. Une tâche qui contient d'autres tâches est elle aussi calculée.
Les tâches masquées ou repliées restent prises en compte.

Un clic droit sur un parent permet d'appliquer 0 % ou 100 % à toutes les
tâches de sa branche, après confirmation. Annuler ne modifie rien. Le calcul
du parent est affiché sans réécrire automatiquement sa case Markdown ; le
filtre de cases utilise son état calculé. Dans le HTML autonome, la
progression est affichée mais reste en lecture seule.

### Coût et priorité

Sur un titre ou un élément de liste, le clic droit permet de définir une
priorité indépendante de 1 à 5 et un coût numérique positif ou nul, sans
devise imposée. Les valeurs sont affichées dans la carte et conservées dans
le commentaire JSON du nœud.

Les icônes ◔, ⚑ et ¤ accompagnent respectivement la progression, la priorité
et le coût dans un panneau plus clair sous le titre ; la progression affiche
aussi son pourcentage exact. La priorité apparaît à gauche dans un badge dont
la couleur dépend du niveau. Par exemple :

```markdown
## Projet <!-- {"priority": 1} -->
### Conception <!-- {"cost": 12.5} -->
### Réalisation <!-- {"cost": 20} -->
```

Par défaut, **Cumul des enfants** additionne les coûts définis des enfants
directs, même masqués ou repliés ; un enfant cumulatif contribue son total.
Sans enfant ayant un coût défini, le total reste non défini. Le coût manuel
défini sur un nœud prend la place du cumul. Activer le cumul conserve le coût
manuel précédent, qui réapparaît lorsqu'on le désactive. Désactiver le cumul
sans saisir de coût rend le coût non défini.
L'édition est disponible dans l'extension et `serve` ; le HTML autonome est
en lecture seule.

La **recherche** (`Ctrl+F`, `/` ou bouton **🔍**) porte sur les titres et
les notes, sans tenir compte de la casse ni des accents. Les branches
repliées qui contiennent un résultat sont dépliées, les autres nœuds
estompés ; `Entrée` / `Maj+Entrée` (ou `↓` / `↑`) passent d'un résultat à
l'autre en centrant la vue. Les résultats suivent les modifications du
fichier. Dans VSCode, `Ctrl+F` est relayé à la carte par la commande
« Mindmap : rechercher dans la carte » quand elle a le focus.

### Échéances

Clic droit → **Échéance** enregistre une date dans le commentaire du nœud :

```markdown
- [ ] Livrer la maquette <!-- {"due": "2027-01-15"} -->
```

Le badge est rouge si la date est passée, orange si elle tombe dans les
7 jours, gris sinon. Une tâche cochée ou un parent à 100 % n'est jamais en
retard. Le panneau **Vues** filtre les nœuds en retard, à échéance dans les
7 jours, ou qui ont une échéance.

### Étiquettes

Une étiquette s'écrit dans le titre : `#sujet` ou `@personne`.

```markdown
## Corriger la connexion #bug @marie
```

- En fin de titre, elle est affichée en badge ; au milieu d'une phrase, elle
  reste dans le texte. Dans les deux cas elle sert au filtre.
- Elle commence par une lettre et suit un espace : `#12`, `C#`, `a@b.fr` ou
  `@types/node` n'en sont pas. Le code et les liens sont ignorés.
- Clic droit → **Étiquettes** modifie celles de fin de titre.
- Le panneau **Vues** liste celles du document. Cocher plusieurs sujets garde
  les nœuds qui en ont au moins un, de même pour les personnes ; un sujet et
  une personne cochés ensemble doivent être tous les deux sur le nœud.

### Relations

Clic droit → **Relier à un autre nœud…**, puis clic sur la cible (`Échap`
annule) : une flèche relie les deux nœuds, dans toutes les dispositions.

```markdown
## Connexion v2 <!-- {"links": ["connexion"]} -->
## Connexion <!-- {"id": "connexion"} -->
```

L'identifiant est créé depuis le titre de la cible et ne change plus : la
relation résiste aux renommages et aux déplacements. Si une extrémité est dans
une branche repliée, la flèche, plus claire, part de l'ancêtre visible. Une
cible supprimée ou filtrée n'affiche rien ; si deux nœuds ont le même
identifiant, le premier est la cible. Clic droit → **Retirer la relation**, sur
la source ou la cible.

### Focus, vues et filtres

Le bouton **Vues** ouvre un panneau organisé par sections. Fermez-le avec
**×**, `Échap` ou en cliquant à nouveau sur **Vues**. Il propose :

- Sélectionner un nœud puis **Centrer sur le nœud sélectionné** limite la
  carte à ses ancêtres et descendants. **Retirer le focus** revient à la carte.
- Les filtres combinent un texte libre (titres et notes, sans distinction
  de casse ni d'accents) et l'état des cases Markdown : toutes, cochées
  ou non cochées. Ils gardent les correspondances, leurs ancêtres et leurs
  descendants ; le pliage reste actif. Avec un filtre de case actif, un
  nœud sans case n'est conservé que comme contexte ou descendant.
- Sélectionner une ou plusieurs priorités met leurs nœuds en évidence et
  estompe les autres, sans les masquer ni modifier le pliage. Sans sélection,
  tous les nœuds retrouvent leur apparence normale. Ce filtre se combine aux
  filtres texte et cases ; **Effacer les filtres** les réinitialise tous.
- Une vue nommée mémorise disposition, direction de l'arbre, pliage,
  focus et filtres. Choisir une vue puis **Appliquer** la restaure ;
  **Enregistrer / remplacer** utilise le nom saisi et **Supprimer** retire
  la vue sélectionnée. La recherche reste indépendante.

Dans VSCode, les vues sont enregistrées localement pour chaque fichier et
espace de travail, sans modifier le Markdown. Elles ne sont pas partagées
avec le fichier et ne sont pas disponibles dans `serve` ou le HTML autonome.
Un nom déjà utilisé remplace la vue correspondante.

Les anciennes vues `mindmarkViews` du frontmatter restent disponibles tant
qu'aucune vue locale n'a été enregistrée ou supprimée pour ce fichier.
La première modification crée une copie locale de la liste complète ;
ensuite, seule cette copie est utilisée dans VSCode. Le frontmatter existant
n'est jamais supprimé automatiquement et reste utilisable par la CLI.
Les nœuds sont identifiés par leurs titres et leur position parmi
les frères homonymes : un renommage, un déplacement ou l'ajout d'un frère
homonyme peut rendre un focus ou un pliage enregistré introuvable.

La recherche et les métriques portent sur la carte filtrée ; les exports
reflètent les nœuds affichés, sans l'estompage des priorités. Comme ailleurs,
`fishbone` ne gère pas le pliage et n'affiche que trois niveaux sous la racine.

### Métriques

Le bouton **📊** (ou la touche `M`) ouvre un panneau de métriques : sur la
carte entière, ou sur le sous-arbre du nœud sélectionné (il suit la
sélection et les modifications du fichier tant qu'il est ouvert).

- **Structure** : nœuds, feuilles, nœuds internes, branches de 1er niveau,
  profondeur max, profondeur moyenne des feuilles, nombre moyen d'enfants
  par nœud interne, nœud qui a le plus d'enfants
- **Texte** : mots des libellés (total, par nœud, par feuille), libellé le
  plus long ; notes et mots des notes, comptés à part
- **Contenu** : liens, images, blocs de code, nœuds colorés, nœuds repliés
  à l'ouverture
- **Répartition** : nœuds par niveau (histogramme), et par branche de 1er
  niveau (nœuds, feuilles, profondeur, mots)

La racine est au niveau 0 (la racine vide qui regroupe plusieurs titres
`#` n'est pas comptée). Un mot contient au moins une lettre ou un chiffre
(un emoji seul ne compte pas) ; le texte des blocs de code n'est pas
compté. Les nœuds cités (le plus long, le plus d'enfants, les branches)
sont cliquables. **Copier** met les métriques en markdown dans le
presse-papiers ; la commande CLI `stats` produit le même texte.

### Export PNG / SVG

Le bouton **⤓ Exporter** en haut à droite de la vue exporte la carte entière,
quel que soit le zoom courant, en SVG (vectoriel, fond transparent) ou en PNG
(fond blanc, résolution ×2). L'export reflète l'état affiché : les branches
repliées le restent.

- dans le navigateur (`serve` ou HTML de `render`) : téléchargement direct
- dans VSCode : une boîte « Enregistrer sous » propose un emplacement, par
  défaut à côté du fichier markdown

L'édition fonctionne aussi dans le navigateur en mode `serve` (le fichier est
réécrit) ; seul le HTML statique de `render` n'est pas éditable.
`serve` n'écoute que sur la machine locale (127.0.0.1).

### Paquet `.vsix` et publication

```bash
npm run package -w zrenard-mindmark   # -> packages/vscode-extension/zrenard-mindmark-<version>.vsix
code --install-extension packages/vscode-extension/zrenard-mindmark-0.1.0.vsix   # essai local
```

Le paquet contient le bundle minifié (`vscode:prepublish`), l'icône, le
README et le CHANGELOG propres à l'extension
([packages/vscode-extension/](packages/vscode-extension/)). Publication sur
le Marketplace (éditeur `zrenard`) par GitHub Actions, sans jeton stocké
(Trusted Publishing OIDC, workflow
[.github/workflows/publish.yml](.github/workflows/publish.yml)) : monter la
version dans `packages/vscode-extension/package.json` et le CHANGELOG, puis
pousser le tag correspondant :

```bash
git tag v0.1.0 && git push origin v0.1.0
```

Le workflow vérifie que le tag égale la version, construit, teste, puis
publie (`vsce publish --oidc`). Il peut aussi être lancé à la main depuis
l'onglet Actions.

## Métadonnées de design (frontmatter)

```yaml
---
mindmap:
  layout: tree           # disposition : tree | map | radial | fishbone
  direction: right       # tree seulement : right | left | up | down
  palette: ["#4c6ef5", "#37b24d", "#f59f00"]  # couleurs des branches
  expandLevel: 2         # profondeur dépliée à l'ouverture
---
```

### Dispositions

Les quatre dispositions partagent le même style de nœud : boîtes arrondies
colorées par branche (couleur héritée depuis le niveau 1), texte contrasté
automatiquement (clair sur fond foncé, foncé sur fond clair), racine dans une
couleur neutre dédiée.

- **tree** (défaut) : arbre à sens unique — clic sur un nœud pour replier/déplier sa branche
  (racine exclue), bouton +/− au bord de la boîte. `direction` choisit le sens de
  croissance :
  - `right` (défaut) : racine à gauche, branches vers la droite
  - `left` : racine à droite, branches vers la gauche (miroir de `right`)
  - `down` : racine en haut, branches vers le bas
  - `up` : racine en bas, branches vers le haut
- **map** : carte mentale classique — racine au centre, branches réparties des deux côtés
- **radial** : arbre en étoile autour du sujet central — les boîtes restent verticales
  (non tournées) à tous les angles pour rester lisibles ; seule leur position suit le rayon
- **fishbone** : diagramme d'Ishikawa (causes-effet) — se lit sur 3 niveaux
  (`##` = grandes arêtes, `###` = causes, `####` = sous-détails ; au-delà non affiché).
  Racine, catégories, causes et sous-détails ont chacun leur boîte colorée

`direction` n'a d'effet qu'en `layout: tree` ; ignoré silencieusement ailleurs.

### Liens

Un lien markdown dans un titre (`# 🦊 [Mindmark](link.md)`) affiche une
icône 🔗 cliquable sur le nœud, qui ouvre l'URL dans un nouvel onglet. Cliquer
sur l'icône n'affecte pas le pliage du nœud. Fonctionne avec des liens relatifs
(vers un autre fichier) ou absolus (`https://...`).

Le double-clic sur un tel nœud ne propose que le texte du lien à l'édition
(pas le texte autour, comme l'emoji `🦊`) : renommer préserve toujours l'URL
et tout ce qui entoure le lien dans le titre.

Dans VSCode, l'icône ouvre : les URL absolues (`https://...`) dans le
navigateur par défaut, et les chemins relatifs (`link.md`, `../notes/x.md`)
comme fichier dans VSCode s'il existe (sinon avec l'application par défaut
du système). En mode `serve`/HTML statique, l'icône ouvre l'URL dans un
nouvel onglet du navigateur.

### Styles par nœud

Un commentaire JSON en fin de titre (ou d'item de liste) personnalise le nœud :

```markdown
## Urgent <!-- {"color": "#f03e3e"} -->
## Archives <!-- {"fold": true} -->
```

- `color` : couleur de la boîte, héritée par toute la branche (un descendant
  peut la redéfinir). Formats acceptés : `#rgb`, `#rrggbb`, nom CSS (`teal`),
  `rgb(...)` / `hsl(...)`
- `fold: true` : branche repliée à l'ouverture (`tree`, `map`, `radial`). Elle
  reste dépliable au clic ; l'attribut ne s'applique qu'une fois par nœud.

Le commentaire n'apparaît pas dans la vue. Depuis la vue, le **clic droit**
propose des pastilles de couleur (et `×` pour revenir à la couleur par défaut)
et « Replier à l'ouverture » : le commentaire est écrit dans le markdown. Le
renommage le préserve. Un attribut inconnu ou une valeur invalide est ignoré.

### Nœuds et notes

Deviennent des nœuds : les titres (`#`…), les items de liste (imbriqués
compris, contenu = premier paragraphe de l'item ; cases `[ ]`/`[x]` gardées
en texte) et les blocs de code.

Le reste du texte sous un titre (paragraphes, tableaux, citations, images)
ne crée pas de nœud : c'est la **note** du nœud, signalée par une icône 📝.

- survol de 📝 : aperçu réduit (texte compact, images en vignettes, tronqué
  si la note est longue)
- clic sur 📝 : fenêtre avec la note complète, mise en forme (gras, listes,
  liens, images en grand). `Échap`, `×` ou un clic à côté la ferme

Les images s'écrivent en markdown, directes (`![](images/x.png)`) ou par
référence (`![][2]` avec `[2]: images/x.png` n'importe où dans le fichier).
Les chemins relatifs partent du dossier du fichier markdown (VSCode, `serve`
et `render`). Le HTML brut d'une note est affiché comme du texte, jamais
exécuté.

Avec un seul titre `#`, il est la racine de la carte ; avec plusieurs, une
racine vide les regroupe.

### Profondeur illimitée

Markdown standard s'arrête à `######` (niveau 6). Au-delà, continuez simplement
avec plus de dièses (`####### Période`, `######## Détail`, ...) : c'est
non standard mais géré — ces lignes deviennent des nœuds à part entière, et
toutes les interactions (renommer, ajouter, supprimer, naviguer) fonctionnent.

Changer `layout:` ou `direction:` dans le frontmatter met la vue à jour en direct
(serve et VSCode). Dans `tree`, `map` et `radial`, l'état de pliage est conservé
pendant l'édition live. `palette` s'applique à tous les modes, `expandLevel` aux
modes `tree`, `map` et `radial`. Zoom et déplacement à la souris dans tous les modes.

Les quatre dispositions sont rendues par du D3 maison. d3 est embarqué dans la
page générée (copié au build depuis `node_modules`, licence ISC incluse) : aucun
CDN, la vue fonctionne hors ligne, y compris le HTML autonome de `render`.
`colorFreezeLevel`, `maxWidth` et `duration`, hérités d'une ancienne version qui
délégait `tree` à la librairie markmap, sont désormais sans effet ; ils restent
acceptés dans le frontmatter sans erreur, pour ne pas casser d'anciens fichiers
qui les définissent.

## Structure

- `packages/core` : parsing markdown + frontmatter → données, rendu HTML. Zéro dépendance VSCode.
- `packages/cli` : commandes `render`, `serve` et `stats`.
- `packages/vscode-extension` : aperçu live dans une webview.

## Feuille de route

- **v1** ✓ : visualisation — CLI + aperçu VSCode live
- **v2** ✓ : édition bidirectionnelle depuis la vue — renommage au
  double-clic, ajout/suppression de nœuds au clic droit, déplacement par
  glisser-déposer, export PNG/SVG, attributs de style par nœud, notes avec
  images
- **v3 (en cours)** : raccourcis clavier ✓, recherche ✓, métriques ✓,
  échéances ✓, étiquettes ✓, relations ✓
- **Publication** ✓ : extension 0.1.0 sur le
  [Marketplace](https://marketplace.visualstudio.com/items?itemName=zrenard.zrenard-mindmark)

## Licence

[MIT](LICENSE)
