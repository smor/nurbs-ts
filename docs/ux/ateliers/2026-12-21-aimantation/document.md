# Atelier : l’aimantation

Dec 21, 2026 · @Stéphane Mor

## Cadrage

Le but est de faire de l’aimantation un concept à part entière de l’éditeur, compris par un enfant de 11 ans comme par un maker. Il ne doit plus être un réglage caché.

**Ce qu’on a vu.** L’aimantation revient dans presque toutes les maquettes du 2026-12-21, chaque fois inventée sur place :

- le tapis aimanté au millimètre ;
- la cote aimantée pendant un geste ;
- les crans « moitié » et « quart » de Réduire ;
- Assembler qui fait « clic » dans l’encoche ;
- les crans de perçage (vis M3, aimant de 6) ;
- les faces qui se collent à plat (idée 71).

Personne n’a encore dit ce que l’aimantation est, ni ce qu’elle laisse derrière elle.

**Ce que le code sait déjà** (main f40bdf1, `grep -rn snap editor src packages`) :

- `editor/controls/math.ts` aimante une valeur à un pas (`snap( v, step, origin )`).
- Le croquis connaît des contraintes : coïncident, sur, horizontal, vertical, parallèle, perpendiculaire, tangent (`packages/sketch/src/Document.ts`, ligne 96). Le solveur dit ce qui reste libre (`Diagnose`).
- Clearance trouve les faces proches et leurs normales. MassProperties donne les centres.
- La recherche sur les liaisons (#152) prépare des axes et des ports.

**Une règle à tenir.** AGENTS.md interdit de souder ou d’aimanter des sommets pour cacher un trou dans la géométrie. L’aimantation de l’interface doit donc produire une relation exacte (une contrainte, une liaison), jamais une soudure de maillage.

**Contraintes et hors-jeu** : les mêmes que l’atelier précédent. On ne construit rien ici, la géométrie exacte d’abord, enfants et makers dans le même outil. Les gestes déjà dessinés sont hors-jeu, sauf pour leur ajouter l’aimantation.

**Méthode** : Wicked Questions puis TRIZ, avec des cartes surprises prises ailleurs.

**Formule proposée** : la même que l’atelier précédent. Environ 40 idées, notées par un évaluateur frais sur les cinq critères (Révèle, Animable, Pour tous, Appui noyau, Envie), puis les 20 premières animées.

## Paradoxes et contradictions

L’aimantation tire dans six directions à la fois. Chaque contradiction ci-dessous ouvre un groupe d’idées.

**Paradoxes**

1. Comment aider la main à tomber juste, tout en laissant poser exactement où l’on veut ?
2. Comment montrer qu’on est aimanté, sans que tout clignote ?
3. Comment garder la relation après le geste, tout en pouvant la défaire d’un geste ?
4. Comment offrir beaucoup de cibles (grille, faces, axes, centres, vis) sans qu’elles se battent ?
5. Comment rendre l’aimant magique pour un enfant et exact pour un maker ?
6. Comment aimanter à ce qui n’est pas dans le modèle : la machine, la matière, l’objet réel ?

**Contradictions**

| N° | L’aimant doit être… | …et aussi | Séparation |
| --- | --- | --- | --- |
| A1 | fort, pour attraper | faible, pour laisser passer | dans le temps : la vitesse du doigt |
| A2 | visible | discret | dans l’espace : près du doigt seulement |
| A3 | éphémère pendant le geste | durable après, comme une relation | selon la condition : il laisse une trace |
| A4 | partout (beaucoup de cibles) | unique (une seule à la fois) | par priorité et par segmentation |
| A5 | magique | exact et lisible | selon le mode : le mot change, pas l’outil |
| A6 | dans le modèle | tourné vers le réel | par intermédiaire : la vitrine et la machine |

## Idées

Quarante idées, groupées par contradiction, avec leur principe TRIZ entre parenthèses. Six sont des cartes surprises.

### A1. Attraper fort, laisser passer

1. Aimant qui sent la vitesse : un doigt rapide passe, un doigt lent est attrapé. (15)
2. Bulle d’attraction : un halo montre la portée de la cible. (32)
3. Ressort visible : un ressort relie la pièce à sa cible ; on tire pour l’arracher. (24)
4. Deux crans : un « tic » léger à la grille, un « clac » fort aux faces et aux centres. (3)
5. Désaimanter d’un doigt : un second doigt coupe l’aimant. (16)
6. Seuil de départ : une pièce collée demande un petit effort pour partir. (9)

### A2. Se voir sans clignoter

7. Lignes d’alignement éphémères, seulement près du doigt. (27)
8. Pôles des faces : deux faces qui se font face s’attirent. (4, 32)
9. Limaille : des grains dessinent le champ. (17) Carte surprise : physique.
10. Ombre aimantée : l’ombre se cale avant la pièce. (10)
11. Clic et vibration à la prise. (17)

### A3. Éphémère pendant le geste, durable après

12. La trace de l’aimant : chaque prise laisse une pastille qu’on peut lire. (24)
13. Liens qui suivent : la pièce du dessus reste posée et centrée quand on agrandit celle du dessous. (20)
14. Décoller : tirer la pastille supprime le lien, avec un « pop ». (34)
15. Lien orphelin : la pastille grise cherche une nouvelle face et demande. (23)
16. Liens dans le ruban du temps, en puces bleues. (5)
17. Le croquis se fige en aimantant : l’aimant pose les contraintes. (25)

### A4. Beaucoup de cibles, une seule à la fois

18. Une cible à la fois ; un doigt immobile passe à la suivante. (3)
19. Points chauds : centre, milieux, coins, axe d’un trou. (2)
20. Aimant de quincaillerie : un trou attire sa vis, qui s’y visse. (6)
21. Aimant d’axe : un perçage se centre sur une face ronde. (14)
22. Aimant de symétrie : le plan du milieu attire. (4)
23. Aimant de répétition : la 3e copie apparaît au même pas. (19)
24. Écarts ronds entre deux pièces : 5, 10, 20 mm. (35)
25. Plan de travail aimanté à la face où l’on travaille. (15)

### A5. Magique pour un enfant, exact pour un maker

26. Le mot change sur la même pastille : « ça colle » ou « coïncident ».
27. Points d’accroche visibles sur les pièces de la vitrine. (26)
28. Défi tour aimantée : rien ne doit flotter. (23)
29. Ports des avancés : un maker pose des aimants sur sa pièce pour les débutants. (24)
30. Cadenas ouvert : poser au dixième, sans aimant. (16)

### A6. Aimanter au monde réel

31. Aimant machine : la pièce se couche sur sa plus grande face plate. (10)
32. Aimant matière : l’encoche s’aimante au contreplaqué mesuré (#692). (35)
33. Aimant d’objet réel : la cartouche attire sa poche à sa taille. (26)
34. Vrais aimants : un aimant de 6 × 3 mm creuse sa poche au bon jeu. (22)
35. Polarité des paires : s’attireront-elles une fois imprimées ? (13)

### Cartes surprises

36. Boussole vers l’aimant hors de la vue. (24) Navigation.
37. Orbite avant de se poser. (14) Astronomie.
38. Détrompeur : ne s’emboîte que dans le bon sens. (4) Jeux.
39. Velcro : une zone qui accroche partout. (31) Couture.
40. Mélodie d’assemblage. (17) Musique.

## Notes de l’évaluateur

La définition qui ressort : **aimanter, c’est proposer pendant le geste la relation exacte la plus probable, puis la poser au lâcher comme un lien visible, nommé et détachable, qui tient quand le modèle change.** Jamais une position recopiée.

Les idées qui répondent à « ce que l’aimant laisse derrière lui » sortent en tête : le croquis qui se fige (17, 24/25), les liens qui suivent (13), la trace de l’aimant (12) et le lien orphelin (15). La formule est validée par Stéphane le 2026-12-21 : 40 idées, 20 animées.

| N° | Idée | R | A | T | N | E | Total | Objection |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 17 | Le croquis se fige | 5 | 5 | 4 | 5 | 5 | 24 | Des contraintes en trop peuvent se contredire : Diagnose les trouve, il faut le montrer |
| 34 | Vrais aimants qui creusent leur poche | 4 | 5 | 5 | 4 | 5 | 23 | \[D\] les crans « aimant 6 » |
| 8 | Pôles des faces | 5 | 5 | 4 | 4 | 4 | 22 | \[D\] faces à plat ; Clearance trop lourd à chaque image |
| 13 | Liens qui suivent | 5 | 5 | 5 | 2 | 5 | 22 | Aucune relation 3D entre pièces n’existe encore |
| 19 | Points chauds | 4 | 5 | 5 | 4 | 4 | 22 | Solide, peu neuf (accrochage aux objets) |
| 31 | Aimant machine | 4 | 5 | 5 | 4 | 4 | 22 | Choisir l’orientation n’est pas aimanter |
| 7 | Lignes d’alignement | 4 | 5 | 5 | 3 | 4 | 21 | Classique ; la requête est simple à écrire |
| 20 | Vis de quincaillerie | 3 | 5 | 5 | 3 | 5 | 21 | \[D\] crans M3 ; la rotation est décorative |
| 22 | Aimant de symétrie | 4 | 5 | 4 | 4 | 4 | 21 | Le plan médian n’est pas toujours la vraie symétrie |
| 10 | Ombre aimantée | 3 | 5 | 5 | 3 | 4 | 20 | C’est le tapis vu d’en dessous |
| 12 | Trace de l’aimant | 5 | 4 | 4 | 3 | 4 | 20 | Le cœur du sujet, sans relation 3D aujourd’hui |
| 14 | Décoller avec un « pop » | 3 | 5 | 5 | 3 | 4 | 20 | \[D\] le geste inverse de 12 |
| 23 | Aimant de répétition | 3 | 5 | 5 | 3 | 4 | 20 | \[+\] il faut un vrai nœud de répétition |
| 27 | Accroches visibles sur la vitrine | 4 | 5 | 5 | 2 | 4 | 20 | Les ports mécaniques n’existent pas encore |
| 2 | Bulle d’attraction | 3 | 5 | 5 | 3 | 3 | 19 | Dix cibles, dix halos : du bruit |
| 21 | Aimant d’axe | 4 | 4 | 4 | 4 | 3 | 19 | \[D\] un point chaud de 19 |
| 24 | Écarts ronds | 3 | 4 | 4 | 5 | 3 | 19 | \[D\] la cote aimantée |
| 3 | Ressort visible | 3 | 5 | 4 | 2 | 4 | 18 | \[+\] promet une physique absente |
| 15 | Lien orphelin | 5 | 4 | 3 | 3 | 3 | 18 | Bute sur le nommage des faces |
| 26 | Le mot change | 4 | 3 | 5 | 3 | 3 | 18 | \[D\] le mode enfant |
| 28 | Défi tour aimantée | 4 | 4 | 4 | 2 | 4 | 18 | Demande un graphe de liens |
| 4 | Deux crans tic/clac | 3 | 3 | 4 | 4 | 3 | 17 | \[D\] tapis au mm, sonore |
| 18 | Une cible à la fois | 3 | 4 | 4 | 3 | 3 | 17 | Le « doigt immobile » ne se découvre pas |
| 32 | Aimant matière | 4 | 3 | 3 | 3 | 4 | 17 | Un paramètre lié, pas un geste |
| 33 | Objet compagnon | 3 | 4 | 4 | 3 | 3 | 17 | \[D\] 34 |
| 6 | Seuil de départ | 2 | 4 | 4 | 3 | 3 | 16 | \[D\] 3 en moins visible |
| 16 | Liens dans le ruban | 4 | 4 | 3 | 3 | 2 | 16 | \[D\] 12 et le ruban |
| 25 | Plan de travail aimanté | 3 | 4 | 3 | 3 | 3 | 16 | Le plan peut sauter sans qu’on le veuille |
| 30 | Cadenas ouvert | 2 | 3 | 4 | 5 | 2 | 16 | Nécessaire mais ennuyeux |
| 29 | Ports des avancés | 3 | 3 | 3 | 2 | 3 | 14 | \[D\] 27 vu par l’auteur |
| 35 | Polarité des paires | 2 | 4 | 3 | 1 | 4 | 14 | \[X\] aucune notion de dipôle |
| 1 | Aimant sensible à la vitesse | 1 | 3 | 3 | 3 | 3 | 13 | Règle invisible et imprévisible |
| 11 | Clic et vibration | 1 | 2 | 5 | 2 | 3 | 13 | \[D\] le clic d’Assembler |
| 5 | Second doigt | 1 | 3 | 2 | 3 | 2 | 11 | \[D\] 30, conflit avec le pincement |

**Cartes surprises** (sur 15) : 38 Détrompeur 12, 39 Velcro 12 (la contrainte `on` étendue aux surfaces), 37 Orbite 12 \[X\], 9 Limaille 11 \[X\], 36 Boussole 9, 40 Mélodie 8 \[X\].

**Faits vérifiés** (main f40bdf1, revérifiés) :

- `snap( v, step, origin )` (`editor/controls/math.ts`, ligne 66) n’a qu’un appel, dans `stepped()`. Il n’existe qu’un aimant de valeur, pas d’aimant dans l’espace.
- Le croquis a 12 contraintes : coïncident, sur, horizontal, vertical, parallèle, perpendiculaire, tangent, égal, symétrique, milieu, concentrique, fixe (`packages/sketch/src/Document.ts`, ligne 96). Diagnose donne les libertés restantes et les conflits.
- Les liaisons de #152 : « Nothing here is implemented » (`docs/research/joints-proposal.md`, ligne 3). Aucune relation durable entre pièces 3D aujourd’hui.

**Les trois objections** : le lien durable n’a pas encore de support en 3D ; beaucoup d’idées habillent l’aimant (son, ressort, décor) au lieu de dire ce qu’il pose ; plusieurs « aimants » sont d’autres outils sous ce nom (orientation, paramètre, répétition, jeu).

## Pistes

Page animée : [L’aimantation en vingt animations](https://claude.ai/artifact/Xoywezpoqd7W1eZr7FABf3)

### Grammaire de l’aimant

Un aimant, c’est une **forme** et une **force**.

- **Point** : on y tombe (centre, coin, axe d’un trou).
- **Courbe** : on glisse le long (arête, cercle, profil).
- **Surface** : on glisse partout dessus (face plane ou courbe, le « Velcro »).
- **Force** : la portée (taille du halo) et la tenue (l’effort pour décoller). Plusieurs aimants à portée : le plus fort, pondéré par la distance, gagne, un seul à la fois.

Côté noyau : point = coïncident ou concentrique ; courbe = « on » ; surface = « on » étendu aux surfaces, à créer en 3D.

### Briques communes

1. **Le lien 3D durable** entre pièces (posé sur, centré sur) : il n’existe pas encore, la proposition des joints dit « Nothing here is implemented » (#152). Presque toutes les pistes 3D en dépendent.
2. **En croquis**, l’aimant pose les contraintes que le solveur connaît déjà (coïncident, horizontal, tangent, symétrique…) et Diagnose dit ce qui reste libre. Faisable aujourd’hui.
3. **Une cible à la fois**, avec portée et tenue réglées par aimant.
4. **La grille fine** actuelle (snap avec Alt) reste dessous.

### Les 20 pistes et leur premier pas testable

1. Le croquis se fige : un rectangle à main levée pose 4 contraintes ; Diagnose ne signale plus de liberté hors cotes.
2. Liens qui suivent : agrandir la boîte de 20 mm, le couvercle reste centré à 1e-9 près (brique 1).
3. La trace de l’aimant : poser puis tirer la pastille rend le modèle identique.
4. Points chauds : sur une boîte, 21 cibles exactes (centre, 12 milieux, 8 coins).
5. Aimant machine : la face posée sur le plateau est celle d’aire maximale.
6. Lignes d’alignement : jamais plus de 2 à l’écran.
7. Symétrie : la pièce lâchée a son centre à 0 du plan.
8. Lien orphelin : supprimer la face ne casse rien, la pastille demande.
9. Accroches de la vitrine : chaque pièce déclare au moins une accroche.
10. Ombre aimantée : l’ombre est déjà à la position finale.
11. Répétition : le pas de la 3e copie est identique.
12. Bulle d’attraction : prise si et seulement si le doigt est dans le halo.
13. Velcro (carte surprise) : la pièce reste à distance 0 de la face en glissant.
14. Détrompeur (carte surprise) : le mauvais sens n’est jamais proposé.
15. Défi tour : une pièce à 0,5 mm de tout appui clignote.
16. Ressort visible : ça s’arrache au-delà du seuil, jamais avant.
17. Aimant matière : encoche = épaisseur mesurée + jeu (#692).
18. Une cible à la fois : une seule cible allumée à tout instant.
19. Plan de travail aimanté : la grille prend le plan de la face visée.
20. Cadenas ouvert : aucune pastille, cotes au dixième.

**Filtre de sortie** : ces pistes retirent plus qu’elles n’ajoutent : plus de contraintes à poser à la main en croquis (1), plus de recalage après chaque modification (2, 8), la grille devient une option.

### Spikes fun

- **S1. Velcro, 10 minutes** (carte surprise, couture) : glisser une pastille sur une surface courbe et la poser sur la bosse la plus haute sans qu’elle décolle.
- **S2. Mélodie d’assemblage** (carte surprise, musique) : chaque prise joue une note selon sa forme (point grave, courbe médium, surface aiguë) ; monter la tour en jouant une gamme.
