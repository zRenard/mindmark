# Changelog

## 0.5.0

- `Alt`+glisser copie une branche au lieu de la déplacer ; `Alt+Maj` relie en
  plus la copie à l'original
- Échéances : date réglable par clic droit, badge rouge en retard et orange
  dans les 7 jours, filtre dans le panneau Vues
- Étiquettes `#sujet` et `@personne` dans les titres : badges en fin de titre,
  modification par clic droit, filtre dans le panneau Vues
- Relations : flèches entre nœuds de branches différentes, créées par clic
  droit et conservées après renommage ou déplacement
- `Ctrl+clic` (`Cmd+clic` sur Mac) sur le bouton `+` ou `−` d'un nœud :
  déplie toute sa branche, sous-nœuds compris

## 0.4.0

- Focus sur une branche, filtres hiérarchiques par texte et cases à cocher
- Vues nommées enregistrées localement dans VS Code : disposition, direction,
  pliage, focus et filtres
- Panneau Vues réorganisé et adapté au thème de VS Code
- Les anciennes vues du frontmatter restent lisibles et ne sont pas supprimées
- Progression des tâches par paliers, calcul automatique par branches directes
  et application aux descendants après confirmation
- Coût manuel ou cumulé et priorité par nœud, réglables par clic droit
- Cumul automatique des coûts par défaut, sans annotation dans le Markdown
- Icônes de progression, priorité et coût sur les nœuds
- Métadonnées regroupées sous le titre dans un panneau plus clair
- Priorité mise en évidence à gauche avec une couleur par niveau
- Filtre de priorités multiples : nœuds correspondants mis en évidence sans masquer les autres
- Le menu de progression reste ouvert lors du choix d'une valeur

## 0.3.0

- Métriques de la carte (bouton 📊 ou touche `M`) : nœuds, feuilles,
  profondeur max et moyenne, enfants par nœud, mots par nœud et par
  feuille, notes, liens, images, blocs de code, répartition par niveau et
  par branche ; sur la carte entière ou le sous-arbre sélectionné, mises à
  jour en direct, copiables en markdown

## 0.2.0

- Raccourcis clavier : sélection au clic, flèches pour passer d'un nœud à
  l'autre, `Tab` / `Entrée` pour ajouter un enfant / un frère (renommage
  ouvert aussitôt), `F2` pour renommer, `Suppr` pour supprimer, `Espace`
  pour plier, `?` pour l'aide
- Recherche dans la carte (`Ctrl+F` ou `/`) : titres et notes, sans
  accents ; ouvre les branches repliées qui contiennent un résultat
- Boutons N1 / N2 / N3 (touches `1`, `2`, `3`) : déplient la carte jusqu'au
  niveau choisi, replient le reste et la recentrent
- Un nœud ajouté depuis le menu contextuel ouvre directement son renommage

## 0.1.0

Première version publiée.

- Aperçu mindmap en direct d'un fichier markdown, mis à jour pendant la frappe
- Quatre dispositions : `tree` (quatre directions), `map`, `radial`, `fishbone`
- Édition depuis la carte : renommage (double-clic), ajout et suppression
  (clic droit), déplacement de branches (glisser-déposer)
- Styles par nœud (`<!-- {"color": ..., "fold": true} -->`), réglables au clic droit
- Navigation : `Ctrl+clic` vers le titre, surlignage du nœud sous le curseur
- Notes (texte libre, images comprises) : aperçu au survol, fenêtre mise en forme au clic
- Liens cliquables, profondeur illimitée
- Export de la carte en SVG et PNG
- Fonctionne hors ligne
