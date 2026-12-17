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

## Tâches

La progression des parents est la moyenne des branches directes. Faites un
clic droit sur une tâche pour changer son avancement, ou sur un parent pour
appliquer 0 % ou 100 % à sa branche après confirmation.

- [ ] À faire
- [ ] Terminée
- [ ] Préparer la livraison
  - [ ] Relire le contenu <!-- {"progress": 65} -->
- [ ] Préparer la livraison
  - [ ] Relire le contenu
  - [ ] Finaliser la documentation <!-- {"color": "#f59f00", "progress": 35, "priority": 1, "cost": 12.5} -->
  - [x] Publier

## Budget <!-- {"costCumulative": true, "priority": 1} -->

Le budget cumule les coûts des enfants directs. Un clic droit permet de
modifier le coût ou la priorité de chaque nœud.

### Conception <!-- {"cost": 12.5, "priority": 2} -->
### Réalisation <!-- {"costCumulative": true} -->
- Documentation <!-- {"cost": 4} -->
- Tests <!-- {"cost": 8, "priority": 3} -->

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
