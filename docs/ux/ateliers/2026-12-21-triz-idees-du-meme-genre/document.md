# Atelier : d’autres idées du même genre

Dec 21, 2026 · @Stéphane Mor

## Cadrage

Le but est une réserve d’idées d’interaction qui ressemblent aux trois que Stéphane a aimées le 2026-12-21 : chacune doit pouvoir se montrer en une animation.

**Ce qu’on a vu.** Trois idées ont plu : les gestes animés, remonter le temps dans le graphe, et la vue éclatée qui sert d’historique (l’idée de 507). Ce qu’elles ont en commun :

1. Elles rendent visible ce que le modèle sait et que l’écran cache : l’ordre des nœuds, les booléens, la matière enlevée.
2. Elles jouent avec le temps ou l’espace, et on peut toujours revenir en arrière.
3. Le même outil sert un enfant de 11 ans et un maker. Seul le mot change.
4. Elles reposent sur ce que le noyau calcule déjà.

**Ressources mesurées dans le noyau** (main f40bdf1, `ls src/solid src/model`) : un graphe avec noms de faces (`src/model/Graph.ts`, 2 616 lignes), le contrôle Makeable, Clearance (distances et contacts), MassProperties (volume, masse, centre de masse, inertie), Lathe (révolution), Implicit (champs de distance), Growth (feuille qui pousse), et les looks (bandes peintes).

**But.** Environ 60 idées du même genre, notées par un évaluateur frais, puis une vingtaine de pistes à animer comme les deux pages précédentes (décision de Stéphane, 2026-12-21 : budget resserré, environ 20 animations).

**Contraintes.**

- Ici on ne construit rien. On fait des maquettes et des animations hors du dépôt, et des issues.
- La géométrie exacte d’abord : un maillage n’est jamais la vérité du modèle.
- Enfants de 11 à 14 ans et makers dans le même outil, avec les couleurs et les mots des gestes.
- Les machines du fablab : Trotec Speedy 400, Prusa XL 2 têtes et 5 têtes.

**Hors-jeu.** Refaire les gestes de base déjà dessinés. Copier un jeu existant. Une IA qui dessine la pièce à la place de la personne.

**Méthode.** Le sujet est complexe : il n’y a pas de bonne réponse connue. Donc Wicked Questions pour trouver les tensions, puis TRIZ (les 40 principes), avec deux cartes surprises prises ailleurs (jeux, artisanat, biologie).

**Budget : resserré, validé.** Environ 60 idées et un évaluateur frais, sans sondes.

**Critères d’évaluation, ajustés au but** (demande de Stéphane, 2026-12-21). L’évaluateur note chaque idée de 1 à 5 sur :

1. **Révèle** : rend visible ce que le modèle sait et que l’écran cache.
2. **Animable** : se comprend en une boucle de 10 secondes, presque sans texte.
3. **Pour tous** : le même outil parle à un enfant de 11 ans et à un maker.
4. **Appui noyau** : repose sur ce que le noyau calcule déjà, sur la géométrie exacte.
5. **Envie** : donne envie d’essayer, comme les gestes animés et la vue éclatée.

Les cartes surprises sont jugées sur Envie et sur la nouveauté, pas sur l’Appui noyau.

## Paradoxes

Sept tensions, chacune voulue des deux côtés. Elles nourrissent les contradictions de la section suivante.

1. Comment montrer tout ce que le modèle sait, tout en gardant un écran presque vide pour un enfant ?
2. Comment laisser essayer et casser librement, tout en gardant une pièce toujours fabricable ?
3. Comment rendre tangible la géométrie exacte (faces nommées, surfaces), alors que l’enfant ne veut voir qu’un objet ?
4. Comment rendre l’outil ludique pour les 11-14 ans sans en faire un jeu qui agace les makers ?
5. Comment montrer le temps (l’ordre des gestes) et l’espace (la structure) sur le même écran ?
6. Comment apprendre en regardant, alors qu’on apprend surtout en faisant ?
7. Comment sentir l’objet réel (taille, poids, matière, machine) avant de l’avoir fabriqué ?

## Contradictions

Six contradictions tirées des paradoxes. Chaque idée de la section suivante en traite une, avec un des 40 principes de TRIZ.

| N° | Contradiction | Type | Séparation possible |
| --- | --- | --- | --- |
| C1 | Plus on montre ce que le modèle sait, plus l’écran se charge | technique | dans l’espace : là où le doigt se pose |
| C2 | La pièce doit être libre à modifier et toujours fabricable | physique | dans le temps : essai, puis validation |
| C3 | Le passé doit être figé pour apprendre et vivant pour modifier | physique | selon la condition : lecture ou copie |
| C4 | La structure doit être une seule pièce et des morceaux séparés | physique | entre le tout et les parties : l’éclaté |
| C5 | L’objet doit être virtuel (gratuit à changer) et réel (taille, poids, machine) | physique | selon la condition : un aperçu fidèle à la demande |
| C6 | Plus c’est ludique pour un enfant, moins c’est sérieux pour un maker | technique | selon la condition : le mode, pas l’outil |

## Idées

Soixante idées, groupées par contradiction, avec leur principe TRIZ entre parenthèses. Dix sont des cartes surprises prises ailleurs.

### C1. Montrer ce que le modèle sait sans charger l’écran

1. Rayons X : un doigt maintenu montre en transparence la matière enlevée et les collages. (2, 32)
2. Loupe à recette : la loupe sur une zone affiche le nœud qui l’a faite. (3)
3. Cotes qui poussent : elles sortent là où le doigt s’approche, puis se couchent. (15)
4. Faces qui ont un nom : taper une face affiche son nom (dessus, fond du trou). (24)
5. Arbre-mobile : le graphe pend sous la pièce ; toucher une branche fait vibrer sa partie. (17)
6. Strates du gâteau : trois doigts vers le bas font descendre la pièce étape par étape. (1)
7. Plan d’atelier : retourner la tablette déplie un dessin coté. (17)
8. Empreintes de gestes : une trace de couleur reste là où un geste a agi. (27, 32)
9. Pose longue : toutes les étapes superposées dans une image. (5) Carte surprise : photographie.

### C2. Libre à modifier, toujours fabricable

10. Filet de sécurité : la pièce rougit quand un geste la casse et rebondit au lâcher. (11, 9)
11. Deux tapis : brouillon libre, tapis machine réservé aux pièces vérifiées. (2)
12. Crash-test : la pièce tombe sur le tapis ; elle tient debout ou bascule. (23)
13. Thermomètre d’épaisseur : un dégradé montre les zones trop fines. (32)
14. Pourquoi ça ne marche pas : une mini-animation montre la cause d’un échec. (22)
15. Crans aimantés : vis M3, aimant de 6, contreplaqué de 3 accrochent le doigt. (35)
16. Contrat de pièce : « porte-clés, PLA, 3 mm », et les poignées se limitent (#638). (10)
17. Essuie-glace avant/après : un balayage compare deux versions. (15)
18. Test d’emboîtement : le jeu entre deux pièces en vert ou en rouge. (23, 32)

### C3. Le passé figé pour apprendre, vivant pour modifier

19. Devine la recette : retrouver les étapes d’une pièce finie. (13)
20. Recette en cartes : des cartes imprimables qu’on réordonne. (1)
21. Manivelle : rembobiner en tournant un cadran de boîte à musique. (15)
22. Marque-pages : un drapeau sur une étape pour y revenir. (10)
23. Rejouer à une autre taille : la recette devient un patron. (6)
24. Remixer avec crédit : le nom de l’ami reste sur ses étapes. (26)
25. Fantôme du futur : la pièce finale en pointillés quand on recule. (24)
26. Replay de l’animateur : les gestes d’un élève au ralenti. (20)
27. Conseil épinglé : un avancé épingle une bulle sur l’étape d’un débutant. (24)
28. Étape en pause : une pichenette masque une étape. (16)
29. Fouille : gratter un bloc couche par couche pour découvrir la pièce. (13) Carte surprise : archéologie.
30. Partition : chaque étape est une note, la pièce joue sa mélodie. (17) Carte surprise : musique.

### C4. Une seule pièce et des morceaux séparés

31. Exploser par machine : laser d’un côté, imprimante de l’autre. (1)
32. Notice de montage : l’éclaté joué à l’envers, numéroté. (13)
33. Exploser par couleur : pour la XL 5 têtes. (1, 32)
34. Briques d’arbre : retirer la brique « trou » rebouche le trou. (28)
35. Emprunter une étape : l’arrondi d’une pièce glissé sur une autre. (26)
36. Patron à plat : une pièce laser dépliée, les encoches comme repères. (17) Carte surprise : couture.
37. Le truc du magicien : une pièce compliquée révélée en trois gestes. (13) Carte surprise : magie.
38. Coupe glissante : une scie fantôme montre l’intérieur. (2)
39. Strates de roche : couper une pièce peinte montre ses bandes. (32) Carte surprise : géologie.

### C5. Virtuel et réel à la fois

40. Échelle 1 : la pièce à taille réelle sur l’écran, une pièce de 1 € à côté. (35)
41. Imprimante fantôme : une buse dessine les couches en accéléré. (21, 26)
42. Poids et prix : grammes et coût de la matière. (23)
43. Lumière rasante : une lampe qu’on déplace révèle reliefs et défauts. (17)
44. Toupie d’essai : la pièce tourne rond ou vacille. (18)
45. Laser qui brunit : bords brunis et temps machine. (26)
46. Sens du fil : bois et fil à l’épaisseur mesurée (#692). (35)
47. Charnière vivante : une planche à motif de flexion se plie. (14, 15)
48. Croissance : la pièce pousse depuis une graine. (20) Carte surprise : biologie.

### C6. Ludique pour un enfant, sérieux pour un maker

49. Missions mesurées : « moins de 5 g », vérifié par le noyau. (23)
50. Médaille imprimée : un badge en PLA pour une mission réussie. (22)
51. Sons d’outils : scie, perceuse, papier de verre. (17)
52. La pièce respire : valide, elle palpite ; cassée, elle se fige. (19)
53. Duo : deux élèves, deux couleurs sur le ruban. (5)
54. Concours d’économie : le moins de matière gagne. (35)
55. Défi miroir : compléter une moitié avec la symétrie. (4)
56. Fiche cuisine : ingrédients et ustensiles en tête de recette. (24) Carte surprise : cuisine.
57. Tour qui pince : pincer le profil pendant qu’il tourne. (15) Carte surprise : poterie.
58. Ralenti du geste : trajectoire du doigt et valeur à chaque instant. (21) Carte surprise : sport.
59. Mode visite : une vitrine-musée où la pièce se construit devant soi. (24)
60. Défi à l’aveugle : refaire une pièce d’après ses trois ombres. (17)

### Seconde salve : 20 idées de plus, animées

Demandées par Stéphane le 2026-12-21. Elles creusent les axes que l’évaluateur a trouvés les plus neufs, et des parties du noyau encore inutilisées. Elles ne sont pas notées. Page : [Vingt autres idées animées](https://claude.ai/artifact/Xpe7YbswQnR7BF2B4Fx1Gx).

61. Croquis qui gigote : les points libres tremblent, chaque contrainte les calme (solveur, Diagnose).
62. Encoche à la bonne épaisseur : l’encoche s’ajuste au contreplaqué mesuré (ProfileOffset, #692).
63. Couvercle qui bute : il s’arrête sur le loquet, avec le point et l’angle de contact (ClosestApproach).
64. Peau qui gonfle : des couches décalées autour de la pièce (Implicit).
65. Moule en deux : un bloc moins la pièce, ouvert comme un livre.
66. Plateau rempli : combien de pièces tiennent sur le plateau de 360 mm.
67. Surplombs à retourner : supports en orange ; retournée, la pièce n’en demande plus.
68. Ombre au sol : l’ombre guide la profondeur.
69. Le pot se remplit : le volume du creux (MassProperties).
70. La ficelle : le tour à chaque hauteur.
71. Faces qui s’aimantent : les faces proches s’allument et se collent à plat (#622).
72. Objets compagnons : l’objet réel de la vitrine teste sa place (#689).
73. Le tissu de la surface : les courbes iso des surfaces.
74. Reflets zébrés : la continuité des bords.
75. Ce qui va partir : la matière d’un booléen palpite avant validation.
76. Pause pour changer de fil : une pause à chaque bande peinte.
77. Répéter autour : un réseau circulaire.
78. Pendu au crochet : le centre de masse passe sous l’anneau.
79. Tranches empilées : un volume en plaques laser de 3 mm (#329).
80. Ce qui a bougé : seule la partie modifiée s’allume.

## Notes de l’évaluateur

Quatre axes vraiment neufs et bien appuyés sur le noyau sortent en tête : le jeu entre deux pièces (18), la coupe exacte (38), l’équilibre (12 et 44) et la recette comme patron (23, 28). Environ 15 idées reprennent le ruban ou la vue éclatée, et une dizaine ajoutent des règles ou des écrans.

L’évaluateur est un sous-agent qui n’a écrit aucune idée. R = Révèle, A = Animable, T = Pour tous, N = Appui noyau, E = Envie. \[D\] doublon, \[X\] détourne un outil, \[+\] ajoute plus qu’il ne retire.

| N° | Idée | R | A | T | N | E | Total | Objection |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 18 | Test d’emboîtement | 5 | 5 | 4 | 5 | 5 | 24 | Une carte de couleurs complète demande beaucoup de requêtes |
| 38 | Coupe glissante | 5 | 5 | 5 | 4 | 5 | 24 | Pas de coupe dans l’éditeur ; un booléen avec un demi-espace suffit |
| 12 | Crash-test | 4 | 5 | 5 | 4 | 5 | 23 | Centre de masse exact ; le polygone d’appui reste à calculer |
| 23 | Rejouer à une autre taille | 5 | 5 | 4 | 5 | 4 | 23 | La recette doit être paramétrée |
| 28 | Étape en pause | 4 | 5 | 5 | 5 | 4 | 23 | Une pause peut casser les références de faces en aval |
| 10 | Filet de sécurité | 5 | 5 | 5 | 3 | 4 | 22 | Makeable travaille sur un maillage : vitesse en direct non prouvée |
| 32 | Notice de montage | 4 | 5 | 5 | 4 | 4 | 22 | \[D\] l’éclaté à l’envers, mais il produit un objet utile |
| 34 | Briques d’arbre | 4 | 4 | 5 | 5 | 4 | 22 | \[D\] recouvre 28 et l’éclaté |
| 44 | Toupie d’essai | 4 | 5 | 4 | 5 | 4 | 22 | \[D\] même source que 12, à fusionner |
| 2 | Loupe à recette | 5 | 4 | 4 | 4 | 4 | 21 | Il manque le lien vers l’étape du ruban |
| 17 | Essuie-glace | 3 | 5 | 5 | 4 | 4 | 21 | \[D\] partiel : deux puces du ruban comparées |
| 20 | Recette en cartes | 4 | 4 | 5 | 4 | 4 | 21 | Un réordonnancement peut casser ; le rejeu vérifié rattrape |
| 42 | Poids et prix | 4 | 4 | 5 | 4 | 4 | 21 | Materials n’a pas de densité |
| 25 | Fantôme du futur | 3 | 5 | 5 | 4 | 3 | 20 | \[D\] un détail du ruban |
| 1 | Rayons X | 4 | 4 | 4 | 4 | 3 | 19 | \[D\] les fantômes de l’éclaté |
| 5 | Arbre-mobile | 4 | 4 | 3 | 4 | 4 | 19 | Illisible au-delà de dix nœuds |
| 19 | Devine la recette | 4 | 3 | 4 | 3 | 5 | 19 | \[+\] une règle de jeu ; comparer deux solides |
| 31 | Exploser par machine | 4 | 4 | 4 | 3 | 4 | 19 | \[D\] variante de l’éclaté |
| 33 | Exploser par couleur | 4 | 4 | 4 | 3 | 4 | 19 | \[X\] les looks sont de la peinture, pas des corps |
| 40 | Échelle 1 | 3 | 5 | 5 | 2 | 4 | 19 | Ne demande que la densité de pixels de l’écran |
| 49 | Missions mesurées | 3 | 3 | 4 | 5 | 4 | 19 | \[+\] des règles ; recouvre 42 |
| 54 | Concours d’économie | 3 | 3 | 4 | 5 | 4 | 19 | \[D\] recouvre 49 |
| 59 | Mode visite | 3 | 4 | 4 | 4 | 4 | 19 | \[D\] le ruban dans un décor |
| 3 | Cotes qui poussent | 3 | 4 | 4 | 4 | 3 | 18 | Proche d’un survol classique |
| 6 | Strates du gâteau | 3 | 4 | 4 | 4 | 3 | 18 | \[D\] le ruban en couches |
| 14 | Pourquoi ça ne marche pas | 5 | 4 | 4 | 2 | 3 | 18 | Le congé renvoie null sans cause |
| 15 | Crans aimantés | 2 | 4 | 5 | 3 | 4 | 18 | De l’interface, rien de révélé |
| 21 | Manivelle | 2 | 5 | 4 | 4 | 3 | 18 | \[D\] le ruban, autre commande |
| 35 | Emprunter une étape | 3 | 4 | 4 | 3 | 4 | 18 | Les faces visées n’existent pas forcément sur la cible |
| 41 | Imprimante fantôme | 3 | 5 | 4 | 1 | 5 | 18 | \[X\] pas de trancheur dans le noyau |
| 4 | Faces qui ont un nom | 4 | 3 | 4 | 3 | 3 | 17 | \[X\] partiel : noms techniques (« base.+z ») |
| 13 | Thermomètre d’épaisseur | 4 | 4 | 3 | 3 | 3 | 17 | Points minces sur maillage, pas un champ continu |
| 24 | Remixer avec crédit | 3 | 3 | 4 | 3 | 4 | 17 | \[+\] comptes et partage |
| 47 | Charnière vivante | 3 | 5 | 3 | 1 | 5 | 17 | \[X\] pas de simulation de flexion |
| 60 | Défi à l’aveugle | 3 | 4 | 3 | 3 | 4 | 17 | \[+\] difficile à 11 ans |
| 8 | Empreintes de gestes | 2 | 4 | 4 | 3 | 3 | 16 | \[D\] les gestes animés |
| 52 | La pièce respire | 2 | 4 | 4 | 3 | 3 | 16 | \[D\] la 10 en moins clair |
| 53 | Duo | 3 | 3 | 4 | 2 | 4 | 16 | \[+\] multi-utilisateur |
| 55 | Défi miroir | 2 | 4 | 4 | 3 | 3 | 16 | \[+\] un jeu ; pas de nœud miroir |
| 43 | Lumière rasante | 2 | 4 | 4 | 2 | 3 | 15 | Du rendu, rien du modèle |
| 45 | Laser qui brunit | 2 | 4 | 4 | 1 | 4 | 15 | \[X\] pas de trajet laser |
| 11 | Deux tapis | 3 | 3 | 3 | 3 | 2 | 14 | \[+\] un écran et une règle |
| 16 | Contrat de pièce | 3 | 2 | 3 | 3 | 3 | 14 | \[+\] une étape au départ |
| 22 | Marque-pages | 1 | 3 | 4 | 4 | 2 | 14 | Mineur |
| 26 | Replay de l’animateur | 2 | 4 | 3 | 2 | 3 | 14 | \[X\] il faut enregistrer le doigt |
| 46 | Sens du fil | 3 | 3 | 3 | 2 | 3 | 14 | Pas de matériau bois avec fil |
| 51 | Sons d’outils | 1 | 2 | 5 | 2 | 4 | 14 | Décor, pas animable en muet |
| 7 | Plan d’atelier | 3 | 3 | 2 | 2 | 3 | 13 | \[X\] pas de mise en plan |
| 27 | Conseil épinglé | 2 | 2 | 4 | 3 | 2 | 13 | \[+\] une couche sociale |
| 50 | Médaille imprimée | 1 | 3 | 3 | 2 | 4 | 13 | \[+\] une récompense ajoutée |

**Cartes surprises** (Envie + Nouveau + Animable, sur 15) : 9 Pose longue 13, 30 Partition 12, 57 Tour qui pince 12 \[D\], 29 Fouille 11 \[D\], 37 Truc du magicien 11 \[D\], 48 Croissance 11 \[D\], 36 Patron à plat 10 \[X\], 39 Strates de roche 10 \[X\], 58 Ralenti du geste 9 \[D\], 56 Fiche cuisine 7.

**Faits vérifiés dans le code** (main f40bdf1, revérifiés) :

- MassProperties donne volume, masse, centre de masse et inertie, intégrés sur les faces NURBS « with no mesh » (`src/solid/MassProperties.ts`, ligne 29).
- Clearance donne la distance entre deux solides et les points les plus proches, avec le nom de leur face.
- Les faces ont des noms (`faceNames`, `src/model/Graph.ts`, ligne 170), mais techniques, comme « base.+z ».
- Makeable vérifie sur un maillage (`check( mesh : TriMesh, …)`, ligne 77), et ses machines (FDM 220 × 220 × 250…) ne sont pas celles du fablab.
- Le congé renvoie null sans dire pourquoi (`src/solid/Fillet.ts`, ligne 78). Materials n’a aucune densité.

**Les trois objections de l’évaluateur** : le noyau n’appuie pas tout ce qu’on lui prête ; le garde-fou de fabrication repose sur un maillage ; la réserve est moins variée que ses 60 idées.

## Pistes

Les 20 premières du classement sont animées sur la page [Vingt idées animées](https://claude.ai/artifact/GVHC9UAkWfuW22hMbMVM2P). Cinq briques du noyau en portent la plupart : on les construit une fois, et plusieurs pistes suivent.

### Les briques communes

1. **Réévaluer le graphe sans un nœud, ou à un instant** : sert 4, 5, 10, 11, 12 et le ruban du temps.
2. **Masse et centre de masse avec une densité par matière** : sert 3, 9, et les missions.
3. **Distance entre deux pièces** (Clearance existe) : sert 1.
4. **Coupe exacte par un demi-espace** : sert 2, et montre l’évidement et les parois.
5. **Une cause renvoyée quand une opération échoue** : sert 6 et 15.

### Les 20 pistes et leur premier pas

| N° | Piste (idée) | Premier pas testable |
| --- | --- | --- |
| 1 | Test d’emboîtement (18) | Un pion de 11,2 mm dans un trou de 12 mm : Clearance rend un jeu de 0,4 mm à 1e-6 près |
| 2 | Coupe glissante (38) | Couper une boîte évidée à mi-longueur : la coupe est fermée (Makeable) et la paroi mesure 2,5 mm |
| 3 | Crash-test (12, 44) | Un L dont le bras passe de 0 à 34 mm : il bascule à 26,8 mm, quand le centre de masse sort de l’appui |
| 4 | Rejouer à une autre taille (23) | Le porte-clés rejoué à 100 mm garde le trou à 8 mm du bord et des congés de 6 mm |
| 5 | Étape en pause (28) | Le perçage en pause : le volume revient à celui sans trou, les étapes suivantes restent valides |
| 6 | Filet de sécurité (10) | Mesurer le temps de Makeable sur le porte-clés pendant un glissé : sous 16 ms ou non |
| 7 | Notice de montage (32) | L’ordre de la notice du nichoir suit l’arbre : corps, toit, perchoir |
| 8 | Loupe à recette (2) | Chaque face du porte-clés mène à un seul nœud par son nom |
| 9 | Poids et prix (42) | Avec le PLA à 1,24 g/cm³, le porte-clés de 60 mm pèse la masse de MassProperties à 0,1 g près |
| 10 | Recette en cartes (20) | Échanger Percer et Relief donne le même volume et la même forme |
| 11 | Essuie-glace (17) | Deux évaluations à deux puces du ruban, montrées côte à côte dans une maquette |
| 12 | Devine la recette (19) | Deux pièces jugées pareilles quand leur volume diffère de moins de 1 % et leur distance de moins de 0,1 mm |
| 13 | Échelle 1 (40) | Sur une tablette du fablab, 60 mm à l’écran mesurent 60 mm à la règle |
| 14 | Exploser par machine (31) | Une boîte à 5 plaques et une pièce ronde : chaque corps porte sa machine |
| 15 | Pourquoi ça ne marche pas (14) | Un congé de 12 mm sur une plaque de 8 mm renvoie une cause nommée, pas null |
| 16 | Pose longue (9, surprise) | Une image des 5 étapes du porte-clés, une affiche par graine |
| 17 | Partition (30, surprise) | Le spike ci-dessous |
| 18 | Crans aimantés (15) | Le diamètre de perçage s’accroche à 3,2, 5,2 et 6,1 mm |
| 19 | Cotes qui poussent (3) | Une maquette : la cote n’apparaît qu’à moins de 10 mm du doigt |
| 20 | Thermomètre d’épaisseur (13) | Une paroi de 0,6 mm est signalée pour une buse de 0,4 mm (minimum 0,8) |

Le filtre de sortie retire 11 idées qui ajoutaient des règles, des écrans ou du social (11, 16, 24, 27, 49, 50, 53, 54, 55, 60, 22), et 10 doublons du ruban ou de la vue éclatée.

### Deux spikes fun

1. **Le funambule** (10 minutes) : construire la pièce qui tient debout avec le plus long porte-à-faux. Une page hors dépôt calcule le centre de masse à chaque geste et la fait basculer quand il sort de l’appui. Ce qu’il laisse : un sample « funambule » pour les ateliers d’enfants.
2. **La recette qui chante** (carte surprise, musique) : chaque famille de gestes a sa note, et la page joue la recette d’une pièce. Défi : en 10 minutes, faire une pièce dont la mélodie monte. Ce qu’il laisse : une façon de reconnaître deux recettes à l’oreille.
