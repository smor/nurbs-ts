# Cadrage : d'autres idées du même genre (2026-12-21)

Projet : éditeur 3D NURBS-TS (noyau de géométrie exacte, B-rep, éditeur à nœuds) pour un fablab. Public : enfants de 11 à 14 ans et makers / étudiants, dans le même outil (un mode enfant ne change que les mots).

Ce qu'on a vu : Stéphane (le propriétaire) a aimé trois idées animées :
- les gestes animés (étirer, percer, arrondir, tourner au tour… chacun en boucle sur un tapis de découpe gradué, couleurs par famille) ;
- « remonter le temps » : un ruban où chaque puce est un nœud du graphe, tête de lecture, lecture seule par défaut, modification du passé rejouée et vérifiée ;
- la vue éclatée qui sert d'historique : chaque cran défait un booléen ou un groupe, la matière enlevée sort en fantôme rouge, l'arbre s'ouvre.
Point commun : rendre visible ce que le modèle sait et que l'écran cache ; jouer avec le temps ou l'espace de façon réversible ; même outil pour enfant et maker ; reposer sur ce que le noyau calcule déjà.

Ressources du noyau (main f40bdf1) : graphe avec noms de faces (src/model/Graph.ts), Makeable (pièce fermée, fabricable), Clearance (distances, contacts entre solides), MassProperties (volume, masse, centre de masse, inertie), Lathe (révolution), Implicit (champs de distance), Growth (feuille qui pousse), looks (bandes peintes pour multi-couleurs), Fillet, Shell, Boolean.

Contraintes : on ne construit rien ici (maquettes et animations hors dépôt) ; géométrie exacte d'abord, un maillage n'est jamais la vérité ; machines du fablab : laser Trotec Speedy 400, imprimantes Prusa XL 2 et 5 têtes.
Hors-jeu : refaire les gestes de base déjà dessinés ; copier un jeu existant ; une IA qui dessine à la place de la personne.

But : une réserve d'idées du même genre, puis environ 20 à animer.

Critères (1 à 5 chacun) :
1. Révèle : rend visible ce que le modèle sait et que l'écran cache.
2. Animable : se comprend en une boucle de 10 secondes, presque sans texte.
3. Pour tous : le même outil parle à un enfant de 11 ans et à un maker.
4. Appui noyau : repose sur ce que le noyau calcule déjà, sur la géométrie exacte.
5. Envie : donne envie d'essayer.
Les cartes surprises sont jugées sur Envie et nouveauté, pas sur Appui noyau.
