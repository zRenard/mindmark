---
title: Mindmark — démo
mindmap:
  layout: map # tree | map | radial | fishbone
  direction: right # right | left | up | down (layout: tree seulement)
  palette: ["#4c6ef5", "#37b24d", "#f59f00", "#f03e3e", "#7048e8", "#0ca678"]
  expandLevel: 3
---
# 🧠 [Mindmark](link.md)

Carte de démonstration : chaque branche illustre une fonctionnalité.

## Dispositions

Changez `layout:` dans le frontmatter, la vue se met à jour en direct.

### tree
### map
### radial
### fishbone

## Liens

### [Documentation markdown](https://commonmark.org)
### [Autre fichier](link.md)

## Notes

### Nœud avec une note

Le texte libre sous un titre n'est pas un nœud :
il s'affiche en infobulle derrière l'icône 📝.

### Nœud sans note

## Listes

### Courses
- Fruits
  - Pommes
  - Poires
- Légumes

## Profondeur

### Niveau 3
#### Niveau 4
##### Niveau 5
###### Niveau 6
####### Niveau 7 (non standard)
######## Niveau 8

## Édition

### Double-clic pour renommer
### Clic droit pour ajouter ou supprimer
### Ctrl+clic pour aller au titre

## Styles

Attributs par nœud en fin de titre : `<!-- {"color": "#e64980", "fold": true} -->`.
Modifiables aussi depuis le clic droit (pastilles, repli).

### Couleur propre <!-- {"color": "#e64980"} -->
#### Héritée par la branche
### Repliée à l'ouverture <!-- {"fold": true} -->
#### Cachée au départ
