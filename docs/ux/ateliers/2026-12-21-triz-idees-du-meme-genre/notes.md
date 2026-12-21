# Notes de l'évaluateur frais (2026-12-21)

Évaluateur : sous-agent qui n'a écrit aucune idée, lancé avec cadrage.md et idees.md seulement.
Critères : R Révèle, A Animable, T Pour tous, N Appui noyau, E Envie (1 à 5). Cartes surprises : E + Nouveau + A sur 15.
Marques : [D] doublon, [X] détourne un outil, [+] ajoute plus qu'il ne retire.

Tête du classement (sur 25) : 18 Test d'emboîtement 24 ; 38 Coupe glissante 24 ; 12 Crash-test 23 ; 23 Rejouer à une autre taille 23 ; 28 Étape en pause 23 ; 10 Filet de sécurité 22 ; 32 Notice de montage 22 ; 34 Briques d'arbre 22 [D] ; 44 Toupie 22 ; 2 Loupe à recette 21 ; 17 Essuie-glace 21 ; 20 Recette en cartes 21 ; 42 Poids et prix 21.
Surprises (sur 15) : 9 Pose longue 13 ; 30 Partition 12 ; 57 Tour qui pince 12 [D] ; 29, 37, 48 : 11 [D].

Faits vérifiés (revérifiés par le facilitateur, main f40bdf1) :
- MassProperties : volume, masse, centre de masse, inertie, intégrés sur les faces NURBS « with no mesh » (src/solid/MassProperties.ts:29). Densité en paramètre.
- Clearance : distance, recouvrement, points témoins avec nom de face (src/solid/Clearance.ts).
- Graph : faceNames (src/model/Graph.ts:170), noms techniques (« base.+z »).
- Makeable.check(mesh : TriMesh, machine, samples = 4000) travaille sur un maillage (src/solid/Makeable.ts:77) ; machines fdm 220×220×250, sla… aucune ne correspond à la Prusa XL ni à la laser.
- Fillet : « Returns null where the ball cannot be placed » (src/solid/Fillet.ts:78) : pas de cause renvoyée.
- Materials : aucune densité (grep -i density src/model/Materials.ts : rien).
- Absents : dépliage, trancheur, trajet laser, mise en plan, vue en coupe dans l'éditeur ; pas de nœud miroir (scale négatif).

Objections fortes :
1. Le noyau n'appuie pas tout ce qu'on lui prête (14 cause d'échec, 4 noms lisibles, 42 densité, 41/36/47/45 trancheur, dépliage, flexion, laser, 39 strates).
2. Le garde-fou de fabrication (10, 13, 16) repose sur Makeable, qui échantillonne un maillage ; vitesse en direct non prouvée ; machines du fablab absentes.
3. Environ 15 idées sont des variantes du ruban ou de l'éclaté ; une dizaine ajoutent règles, écrans ou social. Axes neufs : jeu entre deux pièces, équilibre, coupe exacte, recette paramétrique.

Le tableau complet des 60 notes est dans le document de l'atelier.
