# Cadrage : l'aimantation (2026-12-21)

Projet : éditeur 3D NURBS-TS (noyau de géométrie exacte, éditeur à nœuds) pour un fablab. Public : enfants de 11 à 14 ans et makers dans le même outil (le mode enfant ne change que les mots).

Ce qu'on a vu : l'aimantation revient dans presque toutes les maquettes (tapis aimanté au mm, cote aimantée pendant un geste, crans moitié/quart de Réduire, Assembler qui fait clic, crans de perçage vis M3/aimant 6, faces qui se collent à plat), inventée chaque fois sur place. Personne n'a dit ce qu'elle est ni ce qu'elle laisse derrière elle.

Ce que le code sait (main f40bdf1) :
- editor/controls/math.ts : snap(v, step, origin), une valeur aimantée à un pas.
- packages/sketch/src/Document.ts:96 : contraintes de croquis coincident, on, horizontal, vertical, parallel, perpendicular, tangent… ; packages/constraints Diagnose dit ce qui reste libre.
- src/solid/Clearance.ts : faces proches, points témoins, normales. src/solid/MassProperties.ts : centres.
- #152 : recherche sur les liaisons (axes, ports).
Règle : AGENTS.md interdit de souder/aimanter des sommets pour cacher un trou ; l'aimantation de l'interface doit produire une relation exacte (contrainte, liaison), jamais une soudure de maillage.

Contraintes : on ne construit rien ici ; géométrie exacte d'abord ; enfants et makers ; machines du fablab (laser Trotec Speedy 400, Prusa XL 2 et 5 têtes).
Hors-jeu : les gestes déjà dessinés, sauf pour leur ajouter l'aimantation ; copier un jeu ou un jouet existant.

Critères (1 à 5) : Révèle (rend visible ce que le modèle sait), Animable (boucle de 10 s presque sans texte), Pour tous (enfant de 11 ans et maker), Appui noyau (repose sur ce que le noyau ou l'éditeur fait déjà, exact), Envie. Cartes surprises : Envie + Nouveau + Animable sur 15.
