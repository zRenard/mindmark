# Mindmark

Vos fichiers markdown en carte mentale, à côté de l'éditeur, mise à jour
pendant la frappe. Et la carte s'édite : chaque action réécrit le markdown.

![Mindmark : une carte mentale générée depuis un fichier markdown](https://raw.githubusercontent.com/zRenard/mindmark/main/packages/vscode-extension/images/screenshot.png)

## Démarrer

Ouvrez un fichier `.md`, puis cliquez sur l'icône Mindmark dans la barre de
titre de l'éditeur, ou `Ctrl+K M` (`Cmd+K M` sur Mac).

Chaque titre (`#`, `##`, `###`…) devient un nœud ; les listes sous un titre
aussi. Le texte libre sous un titre (images comprises) devient la note du
nœud, signalée par 📝 : aperçu au survol, note complète mise en forme au clic.

## Éditer depuis la carte

| Geste | Effet dans le markdown |
| --- | --- |
| Double-clic sur un nœud | Renomme le titre |
| Clic droit | Renommer, ajouter, supprimer, relier, régler couleur, repli, progression, coût, priorité, échéance ou étiquettes |
| Glisser-déposer un nœud | Déplace la branche entière (niveaux `#` réajustés) |
| `Alt`+glisser un nœud | Copie la branche ; `Alt+Maj` relie en plus la copie à l'original |
| `Ctrl+clic` sur un nœud | Place le curseur sur le titre correspondant |
| `Tab` / `Entrée` (nœud sélectionné) | Ajoute un enfant / un frère, prêt à être renommé |
| `F2` / `Suppr` | Renomme / supprime la branche |

Déposé au centre d'un nœud, le nœud glissé en devient le dernier enfant ;
au bord, il devient son frère, avant ou après.

Dans l'autre sens, le nœud de la section où se trouve le curseur est
surligné dans la carte.

## Progression des tâches

Les cases `- [ ]` et `- [x]` affichent leur progression. Par clic droit sur
une tâche terminale, choisissez 0, 10, 25, 35, 50, 65, 75, 90 ou 100 %.
Les valeurs intermédiaires sont conservées dans un commentaire Markdown :

```markdown
- [ ] Préparer <!-- {"progress": 35} -->
```

La progression d'un parent est la moyenne de ses branches directes contenant
des tâches, y compris celles qui sont masquées ou repliées. Les valeurs
sont arrondies uniquement à l'affichage. Sur un parent, le
clic droit propose d'appliquer 0 % ou 100 % à toutes les tâches de la
branche, après confirmation. Le résultat calculé ne réécrit pas
automatiquement la case Markdown du parent.

## Coût et priorité

Par clic droit sur un titre ou un élément de liste, définissez une priorité
de 1 à 5 et un coût positif ou nul, sans devise imposée. Ils apparaissent
sur le nœud et sont enregistrés dans son commentaire Markdown.

Les icônes ◔, ⚑ et ¤ indiquent respectivement la progression, la priorité et
le coût, avec leur valeur dans un panneau plus clair sous le titre. La priorité
apparaît à gauche dans un badge coloré selon son niveau. Par exemple :

```markdown
## Projet <!-- {"priority": 1} -->
### Conception <!-- {"cost": 12.5} -->
### Réalisation <!-- {"cost": 20} -->
```

Par défaut, **Cumul des enfants** additionne les coûts définis des enfants directs,
y compris masqués ou repliés. Sans coût défini parmi eux, le total est
non défini. Un coût manuel prend la place du cumul ; il est conservé si le
cumul est activé, puis retrouvé en le désactivant. Désactiver le cumul sans
saisir de coût laisse le coût non défini.
La priorité est indépendante des autres nœuds.

## Échéances, étiquettes et relations

- **Échéance** (clic droit) : badge rouge en retard, orange dans les 7 jours ;
  `{"due": "2027-01-15"}` dans le commentaire du nœud
- **Étiquettes** : `#sujet` et `@personne` écrits à la fin du titre deviennent
  des badges, modifiables par clic droit
- **Relations** : clic droit → « Relier à un autre nœud… », puis clic sur la
  cible ; la flèche résiste aux renommages et aux déplacements

Le panneau **Vues** filtre par échéance et par étiquette.

## Clavier et recherche

Un clic sélectionne un nœud ; les flèches passent au nœud voisin dans la
direction choisie, `Espace` plie ou déplie, `Début` revient à la racine. Les boutons **N1**,
**N2**, **N3** (ou les touches `1`, `2`, `3`) déplient la carte jusqu'au
niveau choisi, replient le reste et la recentrent.
`Ctrl+clic` (`Cmd+clic` sur Mac) sur le bouton `+` ou `−` d'un nœud déplie
toute sa branche, sous-nœuds compris.
`?` (ou le bouton ⌨) affiche tous les raccourcis.

`Ctrl+F` (ou `/`, ou le bouton 🔍) recherche dans les titres et les notes,
sans tenir compte des accents : les branches repliées qui contiennent un
résultat s'ouvrent, `Entrée` passe au suivant.

## Focus, vues et filtres

Le bouton **Vues** ouvre le panneau ; fermez-le avec **×**, `Échap` ou le
même bouton. Il permet de concentrer la carte sur le nœud sélectionné,
ses ancêtres et ses descendants, puis de revenir à la carte complète. Il
permet aussi de filtrer par texte dans les titres et notes, et par cases
cochées ou non cochées. Les correspondances, leurs ancêtres et leurs
descendants restent visibles, sous réserve du pliage.

Sélectionnez une ou plusieurs priorités pour mettre leurs nœuds en évidence :
les autres sont estompés, sans être masqués. Sans sélection, tous retrouvent
leur apparence normale. Le pliage reste inchangé et **Effacer les filtres**
réinitialise aussi cette sélection.

Enregistrez une vue sous un nom pour retrouver sa disposition, la direction
de l'arbre, son pliage, son focus et ses filtres. Sélectionnez-la puis
cliquez sur **Appliquer** ; un nom existant est remplacé à l'enregistrement.
Les vues sont stockées localement dans VS Code, par fichier et espace de
travail, sans modifier le Markdown : elles ne sont pas partagées avec le
fichier. Les anciennes vues `mindmarkViews` restent disponibles jusqu'à la
première sauvegarde ou suppression d'une vue ; la liste est alors copiée
localement et le frontmatter existant n'est pas effacé. Un renommage ou déplacement de
nœud, ou l'ajout d'un frère homonyme, peut invalider un focus ou un pliage
enregistré. La recherche reste indépendante et porte sur la carte filtrée.

## Métriques

Le bouton 📊 (ou la touche `M`) affiche les métriques de la carte, ou du
sous-arbre du nœud sélectionné : nœuds, feuilles, profondeur max et
moyenne, nombre moyen d'enfants, mots par nœud et par feuille, notes,
liens, images, blocs de code, répartition par niveau et par branche. Le
panneau se met à jour pendant la frappe ; **Copier** les place en markdown
dans le presse-papiers.

## Dispositions et apparence

Dans le frontmatter du fichier :

```yaml
---
mindmap:
  layout: map          # tree | map | radial | fishbone
  direction: right     # tree seulement : right | left | up | down
  palette: ["#4c6ef5", "#37b24d", "#f59f00"]
  expandLevel: 2       # profondeur dépliée à l'ouverture
---
```

Par nœud, un commentaire en fin de titre :

```markdown
## Urgent <!-- {"color": "#f03e3e"} -->
## Archives <!-- {"fold": true} -->
```

`color` colore le nœud et sa branche ; `fold` replie la branche à
l'ouverture. Les deux se règlent aussi au clic droit.

## Exporter

Le bouton **⤓ Exporter** en haut à droite de la carte enregistre la carte
affichée en SVG ou en PNG, sans l'estompage du filtre de priorités.

## Bon à savoir

- Fonctionne hors ligne : aucune ressource externe n'est chargée.
- Au-delà de `######`, continuez avec `#######`, `########`… : ces niveaux
  non standard sont gérés comme des nœuds.
- Les lignes `#` à l'intérieur d'un bloc de code ne sont jamais traitées
  comme des titres.

Mindmark existe aussi en ligne de commande (rendu HTML autonome, serveur
local avec édition) : voir le [dépôt GitHub](https://github.com/zRenard/mindmark).

## Licence

[MIT](https://github.com/zRenard/mindmark/blob/main/LICENSE)
