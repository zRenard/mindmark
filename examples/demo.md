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

`Ctrl+clic` sur le bouton `+` de « Niveau 4 » déplie toute la branche d'un coup.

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
### Ctrl+clic sur + pour déplier toute la branche
### Glisser pour déplacer une branche
### Alt+glisser pour la copier <!-- {"id": "alt-glisser-pour-la-copier"} -->
### Alt+Maj+glisser pour la copier et la relier à l'original

## Styles

Attributs par nœud en fin de titre : `<!-- {"color": "#e64980", "fold": true} -->`.
Modifiables aussi depuis le clic droit (pastilles, repli).

### Couleur propre <!-- {"color": "#e64980"} -->
#### Héritée par la branche
### Repliée à l'ouverture <!-- {"fold": true} -->
#### Cachée au départ

## Échéances

Clic droit → **Échéance**. Rouge : en retard ; orange : dans les 7 jours ;
gris : plus tard, ou terminé. Le panneau **Vues** filtre par échéance.

- [ ] En retard <!-- {"due": "2026-12-01"} -->
- [x] Terminé, donc jamais en retard <!-- {"due": "2026-12-01"} -->
- [ ] Plus tard <!-- {"due": "2030-06-30"} -->

## Étiquettes

`#sujet` ou `@personne` dans le titre. Clic droit → **Étiquettes** pour les
modifier, panneau **Vues** pour filtrer.

### En fin de titre : des badges #bug @marie
### Au milieu, #bug reste dans le texte
### Ni le ticket #12 ni C# ne sont des étiquettes <!-- {"id": "ni-le-ticket-12-ni-c-ne-sont-des-etiquet"} -->




## Relations

Clic droit → **Relier à un autre nœud…**, puis clic sur la cible. Repliez une
branche : la flèche part alors de l'ancêtre visible.

### Dépend de la cible <!-- {"links": ["cible"]} -->
### Cible <!-- {"id": "cible"} -->

## Scrumboard

Le tout réuni : une branche par étape, une User Story par nœud. Glissez une
User Story d'une étape à l'autre ; `Alt+Maj`+glisser pour la reprendre dans le
sprint suivant en gardant le lien avec l'ancienne.

### Backlog
#### Paiement en ligne #feature <!-- {"priority": 2, "cost": 8} -->
### Sprint 2
#### Connexion (reprise) #bug @marie <!-- {"priority": 1, "due": "2027-01-15", "links": ["connexion"]} -->
- [ ] Reprendre les tests refusés <!-- {"cost": 2} -->
### Sprint 1
#### Connexion @paul <!-- {"id": "connexion"} -->
- [x] Premier essai <!-- {"cost": 5} -->
- [ ] Tests <!-- {"progress": 50, "cost": 3} -->
