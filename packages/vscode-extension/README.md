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
| Clic droit | Renommer, ajouter un enfant / un frère, supprimer la branche, couleur, repli à l'ouverture |
| Glisser-déposer un nœud | Déplace la branche entière (niveaux `#` réajustés) |
| `Ctrl+clic` sur un nœud | Place le curseur sur le titre correspondant |
| `Tab` / `Entrée` (nœud sélectionné) | Ajoute un enfant / un frère, prêt à être renommé |
| `F2` / `Suppr` | Renomme / supprime la branche |

Déposé au centre d'un nœud, le nœud glissé en devient le dernier enfant ;
au bord, il devient son frère, avant ou après.

Dans l'autre sens, le nœud de la section où se trouve le curseur est
surligné dans la carte.

## Clavier et recherche

Un clic sélectionne un nœud ; les flèches passent au nœud voisin dans la
direction choisie, `Espace` plie ou déplie, `Début` revient à la racine. Les boutons **N1**,
**N2**, **N3** (ou les touches `1`, `2`, `3`) déplient la carte jusqu'au
niveau choisi, replient le reste et la recentrent.
`?` (ou le bouton ⌨) affiche tous les raccourcis.

`Ctrl+F` (ou `/`, ou le bouton 🔍) recherche dans les titres et les notes,
sans tenir compte des accents : les branches repliées qui contiennent un
résultat s'ouvrent, `Entrée` passe au suivant.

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
entière en SVG ou en PNG.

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
