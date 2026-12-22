# Atelier UX : repenser l’éditeur NURBS-TS pour les makers

Dec 21, 2026 · @Stéphane Mor

## Où on en est

L’atelier suit un double diamant UX : découvrir les besoins, les définir, développer des idées et des maquettes, puis les livrer en tests au fablab. Il ne construit rien : il produit des personas, un guide d’entretien, des idées notées, des wireframes et des pistes.

Deux arrêts pour toi : **décision 1**, valider le cadrage ci-dessous ; **décision 2**, choisir les pistes qui deviennent des issues. Tu peux commenter n’importe quel paragraphe, je réponds dans le fil du commentaire.

Dossier de travail : `ateliers/2026-12-21-ux-editeur-makers/` dans les fichiers du projet.

## Cadrage (décision 1)

**Le but en une phrase :** un débutant ouvre l’éditeur et, en moins de 10 minutes, sans aide, fait un objet à lui qu’il a envie d’imprimer, et repart avec un fichier imprimable ; un avancé retrouve tout le graphe et la précision du noyau sans changer d’outil.

**Pour qui :** enfants (10-14 ans, ateliers jeunes), étudiants non techniciens, usagers du fablab, et les makers avancés comme toi. Les personas plus bas sont des hypothèses à vérifier en entretien, pas des faits.

**Contraintes non négociables**

1. Le document graphe reste la vérité ; le canevas nodal reste remplaçable.
2. Géométrie exacte d’abord : jamais un aperçu présenté comme exact.
3. Dans le navigateur, sans installation, et aucun ralentissement accepté (#371).
4. Rien n’est caché aux avancés : ce que fait l’interface simple se retrouve dans le graphe.

**Hors-jeu :** construire l’interface, le noyau, le moteur de rendu, le modèle économique.

**Budget :** complet, environ 100 idées, un évaluateur frais qui n’a rien généré, des sondes.

**Méthode :** le double diamant du Design Council, avec Wicked Questions puis TRIZ pour diverger.

| Phase | Ce qu’on fait dans cet atelier | Ce qui se fera au fablab |
| --- | --- | --- |
| Découvrir | état des lieux mesuré, benchmark, proto-personas | entretiens et observation (guide plus bas) |
| Définir | parcours, besoins « Comment pourrions-nous… » | affiner les personas avec les entretiens |
| Développer | paradoxes, \~100 idées, évaluation, principes, wireframes | tests de concepts sur papier ou tablette |
| Livrer | prototype cliquable, protocole de test | tests chronométrés, questionnaire SUS |

## État des lieux de l’éditeur actuel

L’éditeur d’aujourd’hui est un outil d’ingénieur : 183 boutons à l’ouverture et un premier résultat après 10 secondes. Mesuré le 21 décembre 2026 sur main (5feed14), Chromium 1440×900, exemple « Art nouveau vase », sonde `sonde-etat-des-lieux.cjs`.

| Ce qu’on voit | Mesure |
| --- | --- |
| Mise en page | 3 colonnes : palette, graphe nodal, vue 3D avec verdict et réglages |
| Palette | 126 nœuds en 15 catégories, en anglais (Domain, Plane, TruncatedCuboctahedron…) |
| À l’ouverture | 183 boutons, 38 champs, 14 nœuds |
| Barre d’outils | 11 commandes, de Undo à Make component |
| Premier verdict | 10,3 s, affiché « UNPROVEN… evaluate with certify » |
| Dans les nœuds | des formules comme `belly * sin(pi * …)` |
| Exemples | 17, dont des noms internes (« 507: six windows ») |
| Téléphone, 390 px | palette, graphe et 3D empilés, la forme sous le pli |
| Agir sur la forme | impossible dans la vue 3D : curseurs et nœuds seulement |

**Ce qui est déjà précieux et doit rester :** le panneau de paramètres en curseurs, le verdict « imprimable ou pas » par machine, les noms persistants (chaque face sait quel nœud l’a faite, 81 sur 81 dans #548), les exemples, l’étagère de pièces. Tes idées déjà notées vont toutes dans le sens du jeu et du geste : tirer la pièce pour régler (#552), le tour de potier (#635), l’évolution à la main (#634), le jeu du fantôme (#636), l’éditeur en calque sur le modèle (#553).

L’éditeur aujourd’hui, sur ordinateur (1440×900) puis sur téléphone (390 px) :

&#91;image: L'éditeur actuel sur ordinateur : palette, graphe nodal, vue 3D du vase\]

&#91;image: L'éditeur actuel sur téléphone : la forme est sous le pli\]

## Découvrir : personas et parcours (hypothèses)

Quatre proto-personas et un rôle secondaire, à confirmer ou corriger par les entretiens au fablab. Chaque « à vérifier » devient une question du guide.

| Persona | Veut | Craint | Réussite | À vérifier |
| --- | --- | --- | --- | --- |
| **P1 Léa**, 11 ans, atelier jeunes | repartir avec un objet à son nom à montrer | l’écran vide, se tromper devant les autres, attendre | un objet en moins de 10 min, imprimé avant la fin | tablette ou ordinateur ; sait-elle ce qu’est un millimètre |
| **P2 Karim**, 20 ans, étudiant non technicien | un prototype beau et crédible aux vraies dimensions | la CAO « pro », un objet moche | une image pour sa soutenance et un fichier accepté | part-il d’une image, d’un croquis, d’un objet existant |
| **P3 Martine**, 58 ans, usagère bricoleuse et céramiste | réparer une pièce, faire un vase ou un moule | le jargon anglais, perdre son travail | la pièce s’emboîte du premier coup | part des usagers qui viennent réparer plutôt que créer |
| **P4 Hugo**, maker avancé ou fabmanager | graphe, précision, contraintes, publier un configurateur | un outil jouet qui le bride | ne quitte pas l’outil, ses modèles sont remixés | ce qu’il publie aujourd’hui et où |
| P5 Sam, animateur·rice (secondaire) | 12 enfants en 2 h, défis prêts, impression en lot | un fichier non imprimable à 17 h | tous les objets sortent | combien de postes, quel matériel |

**Le parcours visé du débutant**, en huit moments : découvrir (une forme qui bouge déjà) ; premier geste (moins de 10 s) ; première réussite (moins de 60 s) ; personnaliser (son nom, sa taille) ; vérifier que c’est imprimable ; imprimer ou exporter ; montrer et partager ; revenir et apprendre la suite.

**Les questions « Comment pourrions-nous… » qui en sortent**

1. … donner un premier geste réussi en moins de 10 secondes, sans lire ?
2. … parler la langue du maker (creuser, arrondir, tourner) tout en gardant le graphe exact ?
3. … faire de chaque objet un point de départ remixable plutôt qu’un écran vide ?
4. … rendre le « imprimable ou pas » visible et rassurant, jamais punitif ?
5. … laisser l’avancé descendre dans le graphe sans que le débutant le voie ?
6. … rendre l’attente du calcul exact agréable plutôt que frustrante ?
7. … faire progresser un enfant de l’objet à modifier jusqu’au graphe, par le jeu ?
8. … permettre la mesure réelle (pied à coulisse) sans formulaire ?

## Guide d’entretien et protocole de test au fablab

Deux temps : des entretiens de découverte avant toute maquette, puis des tests de maquettes en trois tours de 5 personnes. Le texte complet, prêt à imprimer, est dans `guide-entretien.md`.

**A. Entretiens de découverte, 30 à 40 minutes, 5 personnes par persona.** Mineurs : autorisation parentale, un adulte présent, pas de visage enregistré.

1. Échauffement : « Qu’est-ce qui t’amène au fablab ? »
2. Le dernier objet (incident critique) : « Raconte-moi le dernier objet que tu as fait, de l’idée à l’objet dans ta main. » D’où venait l’idée, où as-tu bloqué, qui t’a aidé ?
3. Les outils : « Montre-moi comment tu ferais avec ton logiciel habituel. » Observer sans aider.
4. Les mots : 10 mots de l’éditeur (Boolean, Shell, Extrude, Fillet, Sweep…), « que veut dire ce mot pour toi ? »
5. L’envie : « Avec une baguette magique, que fabriquerais-tu demain ? » Aux enfants : « Dessine ton objet de rêve. »
6. Clôture : « Qu’est-ce que j’aurais dû te demander ? »

**B. Tests du prototype, 20 à 30 minutes, pensée à voix haute.** Cinq participants par tour trouvent environ 85 % des problèmes d’un tour (Nielsen et Landauer, 1993).

| Tâche | Pour | Réussie quand |
| --- | --- | --- |
| T1 Fais un porte-clés avec ton prénom | tous | prénom lisible, objet marqué imprimable |
| T2 Change ce vase pour qu’il tienne un crayon debout | P1, P2 | le crayon tient dans l’aperçu |
| T3 Fais une rondelle de 32 mm percée de 8 mm, épaisse de 3 mm | P3 | cotes exactes |
| T4 Rends la hauteur réglable pour quelqu’un d’autre, puis partage | P2, P4 | un lien qui ouvre le réglage |
| T5 Retrouve ce qui fait ce bord arrondi et change son rayon | P4 | le bon nœud trouvé depuis la forme |

Mesures : réussite (seul, avec indice, échec), temps, erreurs, aides demandées, premier clic. Après : le SUS pour les adultes (Brooke, 1996), le Smileyometer et « Again-Again » du Fun Toolkit pour les enfants (Read et MacFarlane, 2006), et pour tous « Tu voudrais le refaire chez toi ? ».

**Seuils proposés pour un tour réussi :** T1 réussi seul par 4 personnes sur 5 en moins de 10 minutes ; SUS médian au-dessus de 68, la moyenne publiée de l’échelle ; au moins 3 enfants sur 5 répondent « encore ».

## Benchmark : ce que font les autres

Aucun outil ne réunit le geste d’un jouet et la vérité d’un noyau exact : Tinkercad et Womp donnent le plancher bas, Grasshopper et Fusion le plafond haut, Scratch la manière de passer de l’un à l’autre. C’est la place libre pour NURBS-TS. Le principe qui guide la lecture est celui de Scratch : **plancher bas, plafond haut, murs larges** (Resnick et Silverman, 2005 ; Resnick et al., 2009), c’est-à-dire facile pour commencer, loin pour les experts, et beaucoup de chemins différents.

| Outil | Paradigme | Ce qu’on prend | Piège à éviter |
| --- | --- | --- | --- |
| **Tinkercad** (Autodesk) | formes à glisser, trou ou solide, regrouper | « trou » comme matériau (la différence booléenne sans le mot), plan de travail aimanté, poignées de taille sur la forme ; il grandit par espaces (Sketch workspace en janvier 2025, intersection en novembre 2025) | pas d’historique ni de paramètres : on ne peut pas régler après coup ; pas de congés |
| **Tinkercad Codeblocks** | blocs à la Scratch qui empilent formes, déplacements, variables et boucles | un même objet vu comme blocs et comme forme ; la boucle qui répète un motif (8 tores en couronne) ; l’export renvoie une « Part » dans Tinkercad | lent à exécuter, monde séparé de l’éditeur principal |
| **Scratch** (MIT) | blocs emboîtables, scène vivante, communauté de remix | blocs dont la forme dit où ils vont (impossible de faire une erreur de syntaxe), tout s’exécute dès qu’on clique, « voir l’intérieur » et remixer le projet d’un autre | un langage d’animation, pas de géométrie ni de mesure |
| **Rhino + Grasshopper** (McNeel) | graphe nodal sur un modèle NURBS exact | la vue 3D et le graphe côte à côte, les curseurs, les couleurs d’état des composants, les clusters ; c’est le modèle de l’éditeur actuel | spaghetti illisible au-delà de 50 nœuds, vocabulaire d’ingénieur, mur d’entrée pour un débutant |
| **Autodesk Fusion** | esquisse contrainte puis fonctions, ligne de temps | la ligne de temps qu’on rejoue et qu’on corrige, les poignées qui tirent une face, la saisie de cote pendant le geste | des centaines de commandes ; la certification Autodesk demande environ 150 heures ([Shapr3D](https://www.shapr3d.com/content-library/easiest-cad-software-to-learn)) |
| **SolidCraft** (open source, Rust) | réécriture libre à la Fusion, ligne de temps, paramètres, MCP | un agent qui construit la pièce pendant qu’on regarde, commandes identiques dans l’interface, la ligne de commande et l’agent ; « early but usable for simple parts » ([billet](https://themenonlab.blog/blog/solidcraft-open-source-fusion-360-rust-mcp-agents)) | même mur d’entrée que Fusion ; déjà analysé dans #582 |
| **Womp** | « goop » : des formes qui fusionnent comme de l’argile, dans le navigateur | le côté doux et sensuel, les rendus beaux d’emblée, l’impression commandée en 17 matériaux ([Womp](https://womp.com/solutions/makers/)) | géométrie implicite approchée, peu de cotes exactes |
| **Shapr3D** | modélisation directe au crayon sur iPad, noyau Parasolid | premier modèle promis en 15 minutes, tutoriel intégré sur une vraie pièce ([Shapr3D](https://www.shapr3d.com/content-library/easiest-cad-software-to-learn)) | payant, l’historique paramétrique reste discret |
| **SketchUp** | pousser-tirer sur les faces | une seule action qui fait la moitié du travail, l’inférence qui aimante aux axes | maillages souvent non fermés, peu imprimables |
| **OpenSCAD Customizer** (Thingiverse) | un script expose des curseurs, les autres réglent sans voir le code | le modèle partagé comme configurateur, les listes de choix (M3, M4, M5) déjà étudiés dans #638 | bornes fixes, rendu lent, interface de formulaire |
| **Minecraft** (modèle mental) | blocs, créatif, multijoueur | ce que les enfants savent déjà faire : poser, casser, explorer à deux | voxels, pas de formes courbes |

Les lignes Grasshopper, Scratch, SketchUp et Minecraft s’appuient sur des usages connus et stables, pas sur des pages lues pendant l’atelier.

Sources : [Tinkercad Sketch workspace, All3DP, 29 janvier 2025](https://all3dp.com/4/tinkercad-broadens-design-capabilities-with-sketch-workspace/) ; [nouveautés Tinkercad, Hackaday, 18 novembre 2025](https://hackaday.com/2025/11/18/a-quick-primer-on-tinkercads-new-features) ; [Codeblocks, UltiMaker](https://ultimaker.com/?p=4563) ; [Scratch: Programming for All, CACM 2009](https://web.media.mit.edu/~mres/papers/Scratch-CACM-final.pdf) ; [SolidCraft, The Menon Lab](https://themenonlab.blog/blog/solidcraft-open-source-fusion-360-rust-mcp-agents) ; [Womp pour les makers](https://womp.com/solutions/makers/) ; [Shapr3D, comparatif CAO](https://www.shapr3d.com/content-library/easiest-cad-software-to-learn).

## Paradoxes et contradictions

Sept tensions structurent le problème ; la plus forte est d’être à la fois un jouet pour un enfant de 11 ans et un outil exact pour un maker avancé.

**Wicked Questions : comment pouvons-nous à la fois…**

1. … être un jouet pour un enfant et un outil exact pour un maker avancé ?
2. … montrer une forme qui réagit tout de suite, alors que le calcul exact prend des secondes ?
3. … offrir toute la puissance (126 nœuds) sans jamais montrer 126 choix ?
4. … laisser créer de zéro tout en évitant l’écran vide ?
5. … être honnête sur l’imprimabilité sans punir ni décourager ?
6. … parler le langage du maker (creuser, arrondir) et garder le graphe exact visible pour les avancés ?
7. … manipuler la forme à la main et la régler au millimètre ?

**Contradictions TRIZ**

| N° | Contradiction | Type | Séparation ou compromis visé |
| --- | --- | --- | --- |
| C1 | L’interface doit être simple et complète | physique | dans le temps (progression) et selon la condition (ce qui est sélectionné) |
| C2 | La réactivité dégrade l’exactitude | technique | aperçu immédiat, exact ensuite, jamais confondus |
| C3 | Le départ doit être vide et plein | physique | dans l’espace : une graine vivante qu’on transforme |
| C4 | Le geste direct dégrade la précision | technique | le geste règle une valeur exacte au bout du fil |
| C5 | Un verdict honnête dégrade le plaisir | technique | le problème montré sur la pièce avec sa réparation |
| C6 | Les mots doivent être familiers et exacts | physique | entre le tout et les parties : le mot maker devant, le terme exact derrière |
| C7 | Un petit écran dégrade la place du graphe, de la 3D et des réglages | technique | dans l’espace : la 3D plein écran, le reste en tiroirs |

**Deux sondes faites pendant l’atelier** (scripts dans le dossier) :

- **Temps d’une retouche exacte** (`timing.cjs`, +5 % sur un paramètre, 10 exemples, conteneur 4 cœurs) : de 0,10 s (plaque esquissée) à 13,2 s (support TV) ; 7 exemples sur 10 dépassent 1 s, et 8 sur 10 restent « unproven ». Une pièce simple à base de profil se règle donc en direct ; les autres demandent l’aperçu.
- **Le porte-clés au prénom**, l’objet n°1 d’un atelier jeunes, est impossible aujourd’hui : aucun fichier de `src/` ni de `packages/` ne lit une police ou un glyphe (`grep -rli "font|glyph"` ne trouve que l’étiquetage de la vue).

## Idées : 105 idées par contradiction

Toutes les idées sont là, numérotées pour que tu puisses répondre par numéros, avec leur principe TRIZ entre parenthèses. « CS » marque une carte surprise, jugée sur nouveau et fun plutôt que sur utile. L’évaluateur frais les note dans la section suivante.

### C1. Simple et complet

- **1** Trois niveaux dans le même outil : Jouer (l’objet et 3 poignées), Fabriquer (outils en mots du maker), Programmer (le graphe) (1 segmentation)
- **2** « Regarder dedans » à la Scratch : un bouton sur l’objet révèle son graphe (7 imbrication)
- **3** Palette contextuelle : seuls les 6 à 8 outils qui s’appliquent à la sélection (3 qualité locale)
- **4** Les outils se débloquent par quêtes et badges (15 dynamisme)
- **5** Le graphe en calque fantôme sur la pièce, montré ou caché (#553) (30 membrane fine)
- **6** Une barre « Je veux… » en langage courant (« arrondir les bords ») qui trouve l’outil (25 self-service)
- **7** Les nœuds regroupés en briques nommées par l’usage : Pied, Poignée, Couvercle (5 fusion)
- **8** Mode loupe : le graphe n’apparaît que pour la partie survolée (16 action partielle)
- **9** Une recette lisible (liste d’étapes) entre l’objet et le graphe (24 intermédiaire)
- **10** Le même document en trois langues : recette, blocs à la Scratch, graphe (6 universalité)
- **11** Les paramètres exposés comme des cartes qu’on garde en main (17 autre dimension)
- **12** Les nœuds de plomberie (nombres, calculs) deviennent des étiquettes sur les fils (2 extraction)
- **13** Au premier lancement, « Tu es plutôt… » (enfant, curieux, maker) règle la densité (35 changement de paramètres)
- **14** Maintenir une touche pour voir le graphe tant qu’on la tient (21 action rapide)
- **15** Mode atelier : l’animateur limite les outils pour un défi (9 contre-action préalable)

### C2. Réactivité contre exactitude

- **16** Aperçu GPU immédiat (#497), exact en arrière-plan, la pièce passe de l’argile à l’émail (#561) (36 changement de phase)
- **17** Le calcul exact mis en scène comme une cuisson au four, avec un minuteur (22 transformer un mal en bien)
- **18** Précalculer les valeurs voisines du curseur pendant que l’utilisateur regarde (10 action préalable)
- **19** Les premières pièces proposées sont celles qui se recalculent en 0,1 s ; les lourdes sont des défis (3 qualité locale)
- **20** Cache persistant pour rouvrir instantanément (#544) (10 action préalable)
- **21** Pendant l’attente, une astuce ou un mini-défi (22 transformer un mal en bien)
- **22** Recalculer d’abord la face touchée, puis le reste (16 action partielle)
- **23** Trois états visibles : dessiné, construit, vérifié (#545) (23 rétroaction)
- **24** Pendant le glisser, le fantôme de l’ancienne forme reste visible (26 copie)
- **25** Un petit son quand l’exact arrive (18 vibration)
- **26** Calcul déporté sur un serveur du fablab pour les gros modèles (24 intermédiaire)
- **27** Une grille de variantes précalculées plutôt qu’un curseur continu pour les pièces lentes (1 segmentation)
- **28** Le curseur montre où la forme change beaucoup (32 changement de couleur)
- **29** L’étagère montre « 3 pièces au four » (20 continuité de l’action utile)
- **30** Maillage d’affichage grossier pendant qu’on tourne la vue (35 changement de paramètres)

### C3. Départ vide et plein

- **31** On ouvre sur un objet vivant qui tourne déjà, à modifier (10 action préalable)
- **32** Une galerie de graines classées par envie (offrir, ranger, réparer, décorer), pas par technique (6 universalité)
- **33** Remixer n’importe quel objet de la galerie (26 copie)
- **34** Un dé « surprends-moi », déterministe (15 dynamisme)
- **35** Partir d’une photo ou d’un dessin : la silhouette devient un profil (28 remplacer le mécanique)
- **36** Assistant réparation : « j’ai une pièce de 32 mm » (24 intermédiaire)
- **37** Défi du jour : le jeu du fantôme (#636) (19 action périodique)
- **38** Le tour de potier comme entrée « vase » (#635) (14 courbure)
- **39** Dessiner une forme au doigt, elle devient un volume (28 remplacer le mécanique)
- **40** Des objets à trous à terminer, comme un texte à compléter (16 action partielle)
- **41** L’évolution à la main pour qui ne sait pas quoi faire (#634) (15 dynamisme)
- **42** Kits du moment au fablab (Noël, fête des mères, robotique) (19 action périodique)
- **43** Des cartes papier au fablab, un QR code ouvre le modèle (17 autre dimension)
- **44** « Décris ton objet » : un agent écrit le graphe, qu’on voit se construire (25 self-service)
- **45** Les objets présentés par usage et par public (6 universalité)

### C4. Geste contre précision

- **46** Poignées sur la pièce qui suivent le fil jusqu’à la valeur (#552) (28 remplacer le mécanique)
- **47** Taper une cote pendant le geste (« 32 » en glissant) (5 fusion)
- **48** Aimanter aux valeurs rondes et aux mesures d’objets réels (crayon 8 mm, vis M3) (23 rétroaction)
- **49** Objets de référence dans la scène (pièce de 1 €, crayon, main) pour l’échelle (26 copie)
- **50** Curseurs qui s’arrêtent aux limites valides et disent pourquoi (#638) (11 précaution préalable)
- **51** Glisser vite = grossier, deux doigts ou Maj = fin (35 changement de paramètres)
- **52** Pied à coulisse virtuel : cliquer deux faces donne la distance (23 rétroaction)
- **53** Unités pour enfants (« 2 doigts », « une pièce de 2 € ») à côté des mm (35 changement de paramètres)
- **54** Historique en vignettes, revenir d’un geste (34 rejet et régénération)
- **55** Imprimer un gabarit papier à l’échelle 1 pour tester l’emboîtement (27 éphémère et bon marché)
- **56** Les contraintes montrées comme des aimants et des ficelles (28 remplacer le mécanique)
- **57** Pousser-tirer une face à la SketchUp, mais exact (5 fusion)
- **58** Curseurs à crans pour les listes (M3, M4, M5) (1 segmentation)
- **59** Les cotes affichées sur la pièce, cliquables (17 autre dimension)
- **60** Symétrie activée par défaut pour les vases et les objets (4 asymétrie, inversée)

### C5. Verdict honnête contre plaisir

- **61** Le verdict dit par un personnage, l’imprimante, qui explique pourquoi (32 changement de couleur)
- **62** Les problèmes montrés sur la pièce (paroi trop fine en rouge) et « répare pour moi » (22 transformer un mal en bien)
- **63** Des mots positifs : « Prêt à imprimer », « Presque : épaissis cette paroi » (13 inversion)
- **64** Choisir l’imprimante du fablab au début ; son volume est dessiné autour de la pièce (10 action préalable)
- **65** Badge « imprimable » comme récompense (22 transformer un mal en bien)
- **66** Vue en tranches comme un trancheur (17 autre dimension)
- **67** Estimation du temps et de la matière (« 45 min, 12 g ») (23 rétroaction)
- **68** Aperçu des supports nécessaires (11 précaution préalable)
- **69** « Unproven » traduit en « vérifié » ou « pas encore vérifié » (2 extraction)
- **70** Des garde-fous qui empêchent l’erreur (paroi minimale liée à la machine) (11 précaution préalable)
- **71** Envoyer à la file d’impression du fablab, validée par l’animateur (24 intermédiaire)
- **72** Mode argile : la pièce non vérifiée a l’air d’argile crue (#561) (32 changement de couleur)
- **73** Réalité augmentée sur tablette : poser l’objet sur la table (17 autre dimension)
- **74** Une fiche imprimable pour l’animateur : objet, machine, temps (24 intermédiaire)
- **75** Une célébration à l’export (animation, son) (22 transformer un mal en bien)

### C6. Mots familiers et exacts

- **76** Tout en français, noms d’usage : Creuser, Arrondir, Tourner, Évider (35 changement de paramètres)
- **77** Infobulle double : le mot maker, et le terme technique en petit (« Arrondir · fillet ») (40 composite)
- **78** Des icônes animées d’une seconde qui montrent l’opération (32 changement de couleur)
- **79** Glossaire progressif : on gagne le vrai mot en badge (15 dynamisme)
- **80** Les formules masquées : « suit la hauteur » au lieu de `h * 0.82` (2 extraction) Stéphane : nœuds “double”, “triple” , “moitié”, “quart”&#32;
- **81** Les paramètres nommés par l’auteur dans sa langue, traduits pour le public (3 qualité locale)
- **82** Fils colorés par familles nommées (forme, nombre, courbe) (32 changement de couleur)
- **83** Mode enseignant qui affiche le vrai vocabulaire pour des étudiants (15 dynamisme)
- **84** Survoler un nœud montre sur la pièce ce qu’il fait (#551) (23 rétroaction)
- **85** Exemples nommés par ce qu’ils sont (« Six fenêtres », pas « 507: six windows ») (3 qualité locale) Stéphane : ces exemples ne sont qu’accidentels et anecdotiques, ils doivent être remplacés&#32;

### C7. Petit écran

- **86** 3D en plein écran, panneaux en tiroirs (1 segmentation)
- **87** Les gestes tactiles standards : un doigt tourne, pincer zoome, deux doigts déplacent (6 universalité) Stéphane : si un doigt tourne, comment faire pour modifier ? On bloque la vue et on édite ?
- **88** Menu circulaire autour du doigt (14 courbure)
- **89** Des molettes physiques (contrôleur MIDI du fablab) pour les paramètres (28 remplacer le mécanique)
- **90** Deux appareils : le téléphone télécommande, l’écran montre (17 autre dimension)
- **91** En portrait : l’objet en haut, une seule carte de réglage en bas (1 segmentation)
- **92** Le graphe en liste verticale indentée sur téléphone (17 autre dimension)
- **93** Le stylet pour dessiner les profils (28 remplacer le mécanique)
- **94** À deux sur le même objet, comme dans Minecraft (5 fusion)
- **95** Mode projection pour l’animateur : grand écran, défis, galerie (37 dilatation)

### Cartes surprises et idées transverses

- **96** (CS, musique) Les paramètres comme pistes d’un séquenceur : la forme « danse » en boucle et on fige l’instant voulu (19 action périodique) Stéphane : comme les points de contrôle d’Adobe Premiere ou les keyframes de Animate ou Flash avant, mais en plus simple&#32;
- **97** (CS, biologie) L’objet pousse depuis une graine : chaque étape de la recette est une étape de croissance qu’on rejoue (15 dynamisme)
- **98** (CS, jeux de cartes) Chaque opération est une carte posée sur l’objet (Arrondir, Creuser, Tourner) ; on combine sa main (1 segmentation)
- **99** (CS, cuisine) L’éditeur comme livre de recettes : ingrédients (formes) et gestes (couper, évider) (24 intermédiaire)
- **100** (CS, artisanat) L’établi : des outils dessinés (lime = arrondir, perceuse = trou, tour = révolution) (28 remplacer le mécanique) 👌
- **101** (CS, jeu vidéo) Défis chronométrés de 10 minutes à deux, façon speedrun (19 action périodique) 👌
- **102** La galerie du fablab : les objets vraiment imprimés, photographiés, remixables (26 copie)
- **103** Un nœud « texte en relief » (police vers courbes) pour le porte-clés au prénom (2 extraction)
- **104** L’export nomme le fichier et grave un QR code vers la source dans l’objet (25 self-service)
- **105** Le configurateur publié par l’avancé, ouvert par le débutant sans le graphe (#218) (2 extraction)  Stéphane : oui c’est absolument l’idée, les avancés aident les débutants&#32;

## Notes de l’évaluateur frais

L’évaluateur, qui n’a généré aucune idée, met en tête l’aperçu immédiat, les pièces rapides d’abord et l’ouverture sur un objet vivant ; sa plus forte objection est que le premier livrable est du contenu, pas de l’interface. Ses notes pour les 105 idées sont dans `notes.md` ; j’ai revérifié dans le code les faits cités ci-dessous.

**Les 15 premières** (nouveau / utile / faisable, sur 5)

| Rang | Idée | N/U/F | Total | Premier pas testable | Filtre de sortie |
| --- | --- | --- | --- | --- | --- |
| 1 | 16 Aperçu GPU, argile puis émail | 2/5/5 | 12 | aucune image ne montre la pièce en argile pendant que l’export est actif | sous condition |
| 2 | 19 Pièces rapides d’abord | 2/5/5 | 12 | les 3 premiers exemples s’ouvrent en moins de 500 ms, verdict buildable | passe |
| 3 | 31 Ouvrir sur un objet vivant | 2/5/5 | 12 | moins de 2 s de l’adresse à une pièce manipulable | passe |
| 4 | 32 Galerie par envie | 3/5/4 | 12 | 7 usagers sur 10 trouvent « un cadeau » en moins de 20 s | sous condition |
| 5 | 48 Aimanter aux mesures réelles | 4/4/4 | 12 | un diamètre glissé près de 8 mm se pose à 8,000 | non |
| 6 | 43 Cartes papier avec QR code | 3/4/5 | 12 | de la carte à la pièce en moins de 15 s, 5 enfants sur 5 sans aide | passe |
| 7 | 53 Unités pour enfants | 4/3/5 | 12 | 10 enfants estiment 50 mm avec et sans « environ 3 doigts » | non |
| 8 | 46 Poignées sur la pièce | 3/5/3 | 11 | tirer de Δ déplace la face de Δ à 1e-6 près, un seul nombre change dans le document | sous condition |
| 9 | 50 Limites valides | 3/5/3 | 11 | aux deux butées de chaque curseur, buildable ou une raison écrite | passe |
| 10 | 62 Problèmes montrés sur la pièce | 3/5/3 | 11 | chaque marque à moins de 0,5 mm d’un point mince trouvé par Makeable | sous condition (les marques, sans « répare pour moi ») |
| 11 | 69 Traduire « unproven » | 1/5/5 | 11 | aucun texte visible ne contient « unproven » ni « certify » | passe |
| 12 | 102 Galerie des objets du fablab | 3/5/3 | 11 | part des visiteurs qui remixent un objet en une séance | non, seule |
| 13 | 105 Configurateur publié | 2/5/4 | 11 | une page sans nœud, au plus 10 commandes, STL en moins de 10 min | passe |
| 14 | 33 Remixer | 2/4/5 | 11 | la copie garde l’auteur, l’original reste identique | passe |
| 15 | 7 Briques nommées | 3/4/4 | 11 | le vase passe de 14 nœuds à 6 au plus, mêmes faces et même volume | passe |

La meilleure carte surprise est la **101**, les défis chronométrés de 10 minutes à deux (12 sur nouveau et fun).

**Faits vérifiés, avec leur preuve**

- L’aperçu GPU existe déjà (#497), mais seulement pendant le glisser d’un curseur et pour des formes canoniques : `editor/gpuPreview.ts`, `docs/scene.md`.
- Les curseurs ont déjà min, max, pas et préréglages, mais ces plages ne sont pas des domaines valides : `docs/visual-programming.md`.
- Aucune poignée sur la pièce, seulement une carte qui nomme la face survolée ; #552 est ouverte.
- `Makeable` connaît déjà le volume de la machine, la paroi minimale, les points minces et les supports ; l’éditeur ne propose aucun choix de machine.
- « unproven… certify » est un texte du noyau (`src/model/Model.ts`, vers la ligne 1760). L’éditeur est en anglais (`<html lang="en">`), sans table de traduction ni texte en 3D.
- Le lien de partage `#g=` marche sans serveur ; les composants existent ; le tactile est géré par la vue.

**Corrections du cadrage :** les 10,3 s mesurées dans le navigateur incluent le chargement de la page, alors que les 7,1 s de `timing.cjs` sont le seul calcul exact ; il y a 16 exemples plus une entrée « Open a sample… » ; les ressources oubliaient l’aperçu GPU, les plages, le pas fin, les couleurs de fils et le tactile, si bien que les idées 16, 51, 58, 82 et 87 reprennent en partie de l’existant.

**Doublons :** 16 = 72 = 23 ; 32 = 45 ; 9 = 92 = 99 = 97 ; 2 = 8 = 14 (et 5) ; 46 = 57 ; 3 = 98 ; 63 = 65 = 75 ; 77 = 83 ; 39 = 93 ; 37 = 101.

**Idées marquées :** détournent un outil, 10, 17, 44, 66, 67, 96 et 104 ; violent une contrainte, 4 (cache des outils aux avancés) et 26 (calcul hors du navigateur) ; risquent de la violer si elles sont mal faites, 18, 62 (« répare pour moi »), 67 et 96.

**Ses trois objections à l’ensemble**

1. Le temps et la preuve ne sont pas un problème d’interface : 7 exemples sur 10 sont lents et unproven. Le premier livrable devrait être cinq objets désirables, recalculés en moins de 0,5 s, buildable.
2. Deux prérequis sont sous-estimés : la traduction (76) et le texte en relief (103), décisifs pour Léa (le porte-clés) et Martine (pas d’anglais).
3. Une trentaine d’idées parient sur des personas non vérifiés, notamment l’enfant sur tablette, et la ludification risque d’infantiliser Karim et Martine. Il faut 5 entretiens et un test de 10 minutes avant toute maquette lourde.

## Principes de design et architecture

L’éditeur devient une scène 3D en plein écran avec trois étages, Jouer, Fabriquer et Programmer, qui lisent et écrivent le même document graphe : on descend d’un étage quand on veut, et un avancé publie un configurateur qui devient l’étage Jouer des autres. Le schéma suit cette section.

*Diagram: Trois étages, une seule pièce, un seul document (architecture · 3 étages sur un document)*

Jouer · la pièce et 3 poignées · Léa, Karim, Martine à la première visite · Graine choisie par envie, poignées sur la pièce, prénom, couleur · Verdict en mots simples, argile puis émail, bouton Imprimer\
Fabriquer · les outils du maker · Karim, Martine, les élèves de la deuxième séance · Outils selon la sélection : Creuser, Arrondir, Tourner, Percer · Recette en étapes, cotes sur la pièce, aimants aux mesures réelles\
Programmer · le graphe complet · Hugo, l'animateur, les curieux · Graphe en calque sur la pièce, nœuds, composants, limites · Publier un configurateur, qui devient l'étage Jouer des autres\
Un seul document graphe : la vérité, que chaque étage lit et écrit\
regarder\
dedans\
publier

On entre par Jouer ; « regarder dedans » descend vers le graphe, « publier » remonte un configurateur vers les autres.

**Neuf principes, chacun tiré des idées les mieux notées**

1. **La pièce d’abord.** La 3D occupe tout l’écran et l’éditeur s’ouvre sur un objet qui tourne déjà (idées 31, 86).
2. **Un geste avant un mot.** On tire la pièce ; le geste règle la valeur exacte au bout du fil, s’aimante aux mesures réelles et accepte une cote tapée (46, 47, 48).
3. **Plancher bas, plafond haut, même document.** Trois étages, « regarder dedans » à tout moment, rien n’est caché aux avancés (1, 2, 5).
4. **Dire vrai, gentiment.** L’aperçu a l’air d’argile, l’exact d’émail ; le verdict parle en mots simples et montre le problème sur la pièce (16, 62, 63, 69).
5. **Jamais d’écran vide.** Des graines choisies par envie, et tout se remixe (31, 32, 33).
6. **La langue du maker devant, le terme exact derrière.** Creuser, Arrondir, Tourner, avec « fillet » en petit pour qui veut l’apprendre (76, 77, 80).
7. **Rapide d’abord.** Les graines proposées se recalculent en moins de 0,5 s et sont buildable ; les pièces lentes viennent plus tard, comme défis (19).
8. **Le fablab dans la boucle.** Ses imprimantes, ses cartes à QR code, sa galerie d’objets imprimés, sa file d’impression (43, 64, 102, 71).
9. **Ludique pour tous, jamais infantile.** Les défis et les badges sont proposés, pas imposés ; un adulte ne voit pas de mascotte s’il ne la demande pas (objection 3 de l’évaluateur).

**Ce que chaque étage montre, au plus**

| Étage | Pour | À l’écran | Commandes visibles |
| --- | --- | --- | --- |
| Jouer | Léa, Karim, Martine à la première visite | la pièce, 3 à 5 poignées, le verdict, Imprimer | 6 |
| Fabriquer | Karim, Martine, les élèves de la 2e séance | en plus : les outils qui s’appliquent à la sélection, la recette, les cotes | 12 environ |
| Programmer | Hugo, l’animateur, les curieux | en plus : le graphe en calque, les composants, Publier | toutes |

Les chiffres de la dernière colonne sont des cibles à tester, pas des mesures.

## Wireframes des écrans clés

Six écrans basse fidélité, en gris avec une seule couleur pour l’action principale, au format tablette paysage et téléphone. Les notes en bleu renvoient aux numéros d’idées. Le fichier source est `wireframes/wireframes.html`, qu’on peut ouvrir et imprimer pour un test papier ; les images suivent ce texte.

1. **E1 Accueil.** « Qu’est-ce que tu veux fabriquer aujourd’hui ? » Des graines classées par envie (Offrir, Ranger, Réparer, Décorer, Jouer), le défi du jour, les objets imprimés au fablab à remixer, une carte papier à scanner, et « Partir de zéro » pour qui veut le graphe.
2. **E2 Jouer.** Le porte-clés en plein écran, trois poignées avec leurs cotes, le prénom, quatre couleurs, « Prêt à imprimer · Prusa du fablab · 25 min », un gros bouton Imprimer. Six commandes visibles, contre 183 aujourd’hui.
3. **E3 Fabriquer.** Une barre d’outils en mots du maker (Forme, Percer, Creuser, Arrondir, Tourner, Texte, Mesurer), la cote qu’on tape pendant le geste, l’aimant « un crayon tient debout », la recette en quatre étapes à droite.
4. **E4 Programmer.** Le graphe flotte en calque sur la pièce ; survoler « Col » éclaire la face qu’il règle ; « Publier un configurateur » choisit les curseurs que verront les autres et leurs garde-fous.
5. **E5 Presque prêt.** La paroi trop fine en rouge sur la pièce, « Ici la paroi fait 0,8 mm, l’imprimante en demande 1,2 mm », et l’explication argile puis émail.
6. **E6 Téléphone.** La pièce en haut, une seule carte de réglage en bas, des puces pour passer d’un réglage à l’autre.

Les chiffres affichés dans les maquettes (25 min, 6 g, 0,8 mm) sont des exemples de mise en page, pas des mesures.

&#91;image: E1 Accueil : qu'est-ce que tu veux fabriquer ?\]

&#91;image: E2 Jouer : le porte-clés et trois poignées\]

&#91;image: E3 Fabriquer : outils du maker, recette, cotes\]

&#91;image: E4 Programmer : le graphe en calque sur la pièce\]

&#91;image: E5 Presque prêt : le problème montré sur la pièce\]

&#91;image: E6 Téléphone : la pièce en haut, une carte de réglage\]

**Prototype cliquable des écrans E1 et E2** : [Prototype : fabriquer un objet](https://claude.ai/artifact/KcUadWd3kfrd16bi7rStYn). On choisit une graine, puis on règle le porte-clés ou le vase en tirant ses poignées, au doigt ou à la souris. Les cotes s’aimantent au millimètre ; le col s’aimante à « un crayon tient debout ». La pièce passe de l’argile à l’émail et le verdict dit « Presque » quand le prénom dépasse ou qu’une paroi fait moins de 1,2 mm. Il n’y a pas de noyau derrière : la géométrie est dessinée en 2D et le calcul exact est simulé par un délai de 0,7 s. Pour les tests, un appui long sur « Atelier 3D » affiche le journal horodaté des gestes et permet de le copier.

## Pistes et spikes (décision 2)

Huit pistes passent le filtre de sortie : chacune retire au moins autant qu’elle ajoute. Les trois premières forment le chemin le plus court vers le but, un porte-clés au prénom imprimé en moins de 10 minutes par un débutant.

| N° | Piste | Idées | Ce qu’elle retire | Premier pas testable |
| --- | --- | --- | --- | --- |
| P1 | **Cinq graines rapides et désirables** : porte-clés, vase au tour, boîte, médaille, pot | 19, 31, 32 | la liste de 16 exemples à l’entrée | `timing.cjs` sur les 5 graines : chacune en moins de 500 ms, verdict buildable |
| P2 | **L’étage Jouer = un configurateur** qui ouvre un document avec ses seuls réglages exposés | 105, 31, 2 | 183 boutons ramenés à 10 au plus | la page compte 0 nœud et au plus 10 commandes ; au fablab, T1 réussi seul par 4 sur 5 en moins de 10 min |
| P3 | **Texte en relief** : un nœud police vers courbes vers volume | 103 | le blocage du porte-clés | « LÉA » en relief de 4 mm donne un solide fermé que `Makeable` accepte |
| P4 | **Français d’abord**, avec le terme exact en petit | 76, 77, 80 | l’anglais et les formules à l’étage Jouer | aucun texte anglais visible à l’étage Jouer, vérifié par un test de page |
| P5 | **Verdict en mots simples, sur la pièce, pour la machine du fablab** | 69, 62 (les marques), 64 | « UNPROVEN… certify » | aucun texte ne contient « unproven » ni « certify » ; chaque marque à moins de 0,5 mm d’un point mince de `Makeable` |
| P6 | **Poignées sur la pièce** avec aimant aux mesures rondes | 46, 48 (#552) | aller-retour entre curseur et vue | tirer de Δ déplace la face de Δ à 1e-6 près, un seul nombre change dans le document |
| P7 | **La recette, vue lisible du graphe** pour l’étage Fabriquer | 9, 7 | le graphe pour qui n’en veut pas | le vase lu en 6 étapes au plus, mêmes faces et même volume |
| P8 | **Entretiens et test de 10 minutes au fablab** avant toute construction lourde | objection 3 | les paris sur des personas non vérifiés | 5 entretiens faits, puis T1 et T2 comparés entre l’éditeur actuel et la maquette |

**Deux spikes fun, hors du chemin du jalon (dossier `play/`)**

- **S1, carte surprise jeu vidéo : le speedrun du fantôme.** À deux, 10 minutes : retrouver les réglages cachés d’une pièce dont la cible flotte en fantôme, gagné quand le volume de la différence symétrique passe sous 2 %. Construit en deux heures sur #636 ; il laisse un défi du jour pour l’accueil.
- **S2, carte surprise musique : la forme qui danse.** Les paramètres d’un vase deviennent les pistes d’un séquenceur en boucle ; on fige l’instant qui plaît et il devient une graine. Il laisse un GIF pour la galerie et une graine de plus.

**Les deux spikes, construits le 21 décembre**

[Le speedrun du fantôme](https://claude.ai/artifact/VFHfj6RbAc5M1hYNqBDcNX) : quatre niveaux, de 1 à 5 réglages ouverts, 10 minutes par joueur, un tableau pour deux. La ressemblance vaut 1 moins le volume de la différence symétrique sur le volume du fantôme, calculée exactement pour deux solides de révolution, et on gagne à 98 %. Au départ du niveau 1, la jauge affiche 73,9 %.

&#91;image: Le speedrun du fantôme : le vase en argile sous le fantôme en fil de fer\]

[La forme qui danse](https://claude.ai/artifact/Ct6ZYj36Po6p5FWHQXq5Nz) : quatre pistes de huit pas (pied, ventre, col, hauteur), une note par piste et par pas, un tempo réglable. « Figer cet instant » garde une vignette et les réglages, à copier. Ta remarque sur l’idée 96, des images clés comme dans Premiere ou Flash mais plus simples, est exactement ce que fait chaque pas.

&#91;image: La forme qui danse : le séquenceur et deux graines figées\]

**Décisions du 21 décembre :** cadrage validé tel quel ; issue récapitulative [#684](https://github.com/smor/nurbs-ts/issues/684) ; issues propres pour P1 [#685](https://github.com/smor/nurbs-ts/issues/685), P3 [#686](https://github.com/smor/nurbs-ts/issues/686) et P8 [#687](https://github.com/smor/nurbs-ts/issues/687) ; les deux spikes.

**Ce que je te propose de décider :** quelles pistes rejoignent l’issue récapitulative (je recommande toutes), lesquelles ont leur propre issue tout de suite (trois au plus, je recommande P1, P3 et P8), et si je construis le prototype cliquable des écrans E1 et E2 pour les tests au fablab. Aucune issue ne reçoit `ready-for-agent` : c’est ton geste.
