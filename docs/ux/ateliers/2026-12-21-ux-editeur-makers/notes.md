# Notes de l'évaluateur frais (atelier UX du 2026-12-21)

Évaluateur : un agent qui n'a généré aucune idée. Rôle : noter et critiquer, pas approuver.
Sources lues : `cadrage.md`, `personas.md`, `timing.txt`, `idees.md` ; dépôt `/home/claude/nurbs-ts` à `5feed14`.

Barème de 1 à 5. **N** nouveau (pour un éditeur 3D de ce type), **U** utile (pour le but du cadrage : un débutant fait un
objet à lui, imprimable, en moins de 10 minutes, sans perdre l'avancé), **F** faisable (avec ce que le dépôt a déjà).
Pour les cartes surprises (CS), la colonne U est remplacée par **Fun** (noté `f`).
Marques : **détourne** = demande à un outil autre chose que ce qu'il donne ; **viole** = enfreint une contrainte non
négociable du cadrage ; **déjà** = existe déjà dans le dépôt (nouveauté nulle pour ce projet).

## 1. Les 105 idées notées

| n° | N | U | F | Tot | Marque | Objection ou fait (< 20 mots) |
|---|---|---|---|---|---|---|
| 1 | 2 | 5 | 3 | 10 | | Modèle Tinkercad/Codeblocks connu ; trois interfaces à maintenir. Customize joue déjà le niveau « Jouer ». |
| 2 | 3 | 4 | 4 | 11 | | La carte de survol nomme déjà la face et son nœud (main.tsx:744) ; reste le bouton. |
| 3 | 2 | 4 | 3 | 9 | | Filtrer par type de fil est possible (15 types) ; mais aucune sélection sur la pièce n'existe. |
| 4 | 2 | 2 | 3 | 7 | viole | Débloquer des outils cache des outils aux avancés ; ludification qui infantilise Karim et Martine. |
| 5 | 3 | 3 | 3 | 9 | | #553 ouverte ; 14 nœuds superposés à la pièce, c'est du bruit pour un enfant. |
| 6 | 2 | 4 | 3 | 9 | | Recherche par synonymes faisable sans IA ; suppose d'abord des noms français (aucune i18n). |
| 7 | 3 | 4 | 4 | 11 | | Les composants existent (Make component, Edit, Unpack) : c'est du contenu à écrire, pas du code. |
| 8 | 3 | 2 | 3 | 8 | | Doublon de 2, 5 et 84 ; le survol n'existe pas sur tablette. |
| 9 | 3 | 4 | 3 | 10 | | Un graphe est un flux de données sans ordre unique ; la recette impose un ordre arbitraire. |
| 10 | 4 | 3 | 2 | 9 | détourne | Scratch est impératif et séquentiel ; le graphe est déclaratif. Trois vues à garder synchrones. |
| 11 | 3 | 3 | 4 | 10 | | Habillage du panneau Customize, qui liste déjà les paramètres par groupe. |
| 12 | 3 | 3 | 3 | 9 | | Les fils affichent déjà leurs conversions en pastille (#175) ; même mécanisme pour un calcul. |
| 13 | 1 | 3 | 5 | 9 | | On s'étiquette mal soi-même ; un enfant ne veut pas cocher « enfant ». |
| 14 | 2 | 2 | 5 | 9 | | Pas de clavier sur tablette (Léa) ; réservé aux avancés, qui ont déjà le graphe. |
| 15 | 3 | 4 | 4 | 11 | | Sert Sam directement ; réversible par l'animateur, donc ne cache rien durablement. |
| 16 | 2 | 5 | 5 | 12 | déjà (en partie) | Aperçu GPU livré (#497, editor/gpuPreview.ts), seulement pendant le glisser. Reste #561 (argile/émail). |
| 17 | 3 | 3 | 3 | 9 | détourne | Un minuteur suppose une durée estimée que le moteur ne donne pas. L'attente reste de 13 s. |
| 18 | 2 | 3 | 2 | 7 | viole (risque) | 7 à 13 s par valeur : impossible de précalculer assez de voisins ; charge CPU contraire à #371. |
| 19 | 2 | 5 | 5 | 12 | | timing.txt : trois exemples sous 0,35 s et « buildable ». Aucun code : un ordre de galerie. |
| 20 | 2 | 4 | 3 | 9 | | #544 ouverte ; la première visite d'un débutant reste froide, or c'est elle qui compte. |
| 21 | 1 | 2 | 5 | 8 | | Pansement : ne retire pas une seconde d'attente. |
| 22 | 3 | 3 | 1 | 7 | | Hors-jeu (noyau) ; un Booléen exact se calcule sur tout l'objet. |
| 23 | 2 | 4 | 4 | 10 | | Le verdict a déjà trois valeurs (Model.ts:212) ; doublon de 69 et 72. |
| 24 | 2 | 3 | 4 | 9 | | L'aperçu GPU est opaque par choix (gpuPreview.ts:8) ; à rediscuter, pas acquis. |
| 25 | 1 | 2 | 5 | 8 | | Douze enfants dans un fablab bruyant : cacophonie ou inaudible. |
| 26 | 2 | 3 | 2 | 7 | viole | Calcul hors navigateur, serveur à installer et maintenir au fablab. |
| 27 | 3 | 3 | 3 | 9 | | Neuf variantes × 13 s = 2 min de calcul ; acceptable en fond, mais la grille ajoute un écran. |
| 28 | 4 | 2 | 2 | 8 | | Demande plusieurs évaluations par curseur ; utile aux avancés seulement. |
| 29 | 2 | 2 | 3 | 7 | | Cosmétique sur l'étagère ; le débutant fait une pièce, pas trois. |
| 30 | 1 | 2 | 4 | 7 | | Problème non mesuré : rien ne montre que tourner la vue est lent. |
| 31 | 2 | 5 | 5 | 12 | | L'éditeur s'ouvre déjà sur un exemple, mais le vase : 7 à 10 s et « unproven ». |
| 32 | 3 | 5 | 4 | 12 | | Contenu : 16 exemples, dont trois « 507: » et des titres techniques à réécrire. |
| 33 | 2 | 4 | 5 | 11 | | Ouvrir un exemple le copie déjà (samples.ts:20) ; manque le mot et le crédit de l'auteur. |
| 34 | 3 | 3 | 4 | 10 | | Tirer dans les plages de `view.params` ; risque de tomber sur un tirage lent ou invalide. |
| 35 | 4 | 4 | 2 | 10 | | Aucune vectorisation d'image dans le dépôt ; contours bruités, profils difficiles à rendre exacts. |
| 36 | 3 | 4 | 3 | 10 | | Sert Martine, mais exige un gabarit paramétrique par type de pièce ; doublon partiel de 55. |
| 37 | 4 | 3 | 3 | 10 | | Fun, mais le but est un objet à soi, pas deviner celui d'un autre. |
| 38 | 4 | 4 | 3 | 11 | | Révolution et esquisses existent ; le geste du potier sur le profil est à construire. |
| 39 | 3 | 4 | 2 | 9 | | Tracé libre vers courbe lissée non trouvé dans editor/ ; doublon de 93. |
| 40 | 4 | 3 | 4 | 11 | | Composants à entrées libres : faisable ; c'est un format pédagogique, à tester. |
| 41 | 4 | 3 | 3 | 10 | | Spike gelé (#611 « une industrialisation à la fois ») ; population × 13 s = lent. |
| 42 | 1 | 3 | 5 | 9 | | Du contenu, pas de l'interface. |
| 43 | 3 | 4 | 5 | 12 | | Le lien de partage `#g=` existe (main.tsx:1178) ; la carte retire des étapes à l'écran. |
| 44 | 3 | 3 | 2 | 8 | détourne | Un modèle de langage donne un texte plausible, pas un graphe valide ; coût et données d'enfants. |
| 45 | 1 | 3 | 5 | 9 | | Doublon de 32. |
| 46 | 3 | 5 | 3 | 11 | | Pick de face et noms existent ; inverser une expression jusqu'à la valeur ne l'est pas. |
| 47 | 2 | 4 | 3 | 9 | | Standard Fusion/SketchUp ; dépend de 46 ; pas de clavier sur tablette. |
| 48 | 4 | 4 | 4 | 12 | | `step` et `presets` existent ; le catalogue d'objets réels (M3, crayon) est à écrire. |
| 49 | 3 | 4 | 4 | 11 | | Une pièce de 1 € est un cylindre ; elle ne doit jamais partir dans l'export. |
| 50 | 3 | 5 | 3 | 11 | | Plages présentes mais « souples » et sans raison ; le domaine valide n'est pas calculé (#638). |
| 51 | 1 | 2 | 5 | 8 | déjà | Fait : Maj × 10, Alt ÷ 10 (controls/NumberField.tsx:99). |
| 52 | 2 | 4 | 3 | 9 | | Mesure prévue dans #179 ; aujourd'hui les rayons mesurent le volume, pas une distance. |
| 53 | 4 | 3 | 5 | 12 | | `unit` existe ; à vérifier d'abord : Léa sait-elle ce qu'est un millimètre ? |
| 54 | 2 | 3 | 3 | 8 | | history.ts garde des instantanés ; une vignette par pas = un rendu de plus. |
| 55 | 4 | 4 | 3 | 11 | | Sert Martine ; demande une section plane exacte exportée en SVG/PDF à l'échelle 1. |
| 56 | 3 | 3 | 3 | 9 | | Rendu des contraintes d'esquisse existantes ; utile seulement en mode esquisse. |
| 57 | 2 | 4 | 2 | 8 | | Doublon de 46 ; dans un graphe, tirer une face doit écrire un nœud, sinon la vérité dérive. |
| 58 | 1 | 3 | 5 | 9 | déjà (en partie) | `presets` et `kind: "choice"` existent (controls/ParamMenu.tsx:11). |
| 59 | 2 | 4 | 3 | 9 | | labels.ts pose du HTML à des points du modèle ; doublon partiel de 46. |
| 60 | 2 | 2 | 3 | 7 | | Une révolution est déjà symétrique ; « par défaut » ne dit pas où ni comment. |
| 61 | 3 | 3 | 4 | 10 | | Une mascotte peut infantiliser Karim et Martine ; le texte reste à écrire. |
| 62 | 3 | 5 | 3 | 11 | viole (risque) | Makeable rend déjà les points minces (`thinSpots`) ; « répare pour moi » ne doit rien changer hors graphe. |
| 63 | 1 | 4 | 5 | 10 | | Trivial ; ne jamais dire « prêt » pour une pièce « unproven ». |
| 64 | 2 | 4 | 4 | 10 | | `doc.machine` et les volumes machines existent ; aucun sélecteur dans l'éditeur. |
| 65 | 1 | 2 | 5 | 8 | | Doublon de 63 et 75. |
| 66 | 2 | 2 | 3 | 7 | détourne | C'est le travail du trancheur, qui le fait mieux et que le fablab a déjà. |
| 67 | 2 | 4 | 3 | 9 | détourne | Temps = trancheur ; densités absentes (#599). Viole si l'estimation n'est pas dite approximative. |
| 68 | 2 | 3 | 4 | 9 | | `Makeable.orient` dit déjà « Needs supports X % » ; reste à le montrer sur la pièce. |
| 69 | 1 | 5 | 5 | 11 | | Remplacer un mot ; « vérifié » doit rester réservé à « buildable ». |
| 70 | 3 | 4 | 2 | 9 | | Lier une paroi au `minWall` machine suppose que l'auteur relie son paramètre ; sinon contrôle après coup. |
| 71 | 2 | 4 | 2 | 8 | | Serveur, comptes, file : infrastructure du fablab, pas de l'éditeur. |
| 72 | 3 | 4 | 4 | 11 | | Doublon de 16 et 23 (#561). |
| 73 | 3 | 3 | 2 | 8 | | WebXR inégal (iPad Safari) ; gadget sans effet sur l'objet imprimé. |
| 74 | 2 | 3 | 4 | 9 | | Sert Sam ; une page imprimable du verdict et du fichier. |
| 75 | 1 | 3 | 5 | 9 | | Agréable, sans effet sur la réussite. |
| 76 | 1 | 5 | 3 | 9 | | Aucune i18n : chaînes en dur dans main.tsx et les titres de Graph.ts. Chantier mécanique mais large. |
| 77 | 3 | 4 | 3 | 10 | | Pont débutant → avancé ; dépend de 76. |
| 78 | 2 | 3 | 2 | 7 | | 126 animations à produire et à tenir à jour. |
| 79 | 2 | 2 | 3 | 7 | | Gagner un mot en badge : peu d'enfants y verront une récompense. |
| 80 | 3 | 4 | 2 | 9 | | Paraphraser `h * 0.82` marche pour les cas simples ; `belly * sin(pi * …)` résiste. |
| 81 | 2 | 3 | 3 | 8 | | Les auteurs nomment déjà dans leur langue (`marge_impression`) ; manque une clé de traduction. |
| 82 | 1 | 2 | 5 | 8 | déjà | Fait : cinq familles de couleurs de fils (#175, docs/visual-programming.md:211). |
| 83 | 2 | 3 | 4 | 9 | | Doublon de 77. |
| 84 | 3 | 4 | 4 | 11 | | #551 ouverte ; noms persistants le rendent faisable ; sert surtout l'avancé. |
| 85 | 1 | 3 | 5 | 9 | | Trois titres « 507: » (editor/samples.ts:42-44). |
| 86 | 1 | 5 | 4 | 10 | | Standard (Shapr3D, Womp) ; recoupe #553. |
| 87 | 1 | 4 | 4 | 9 | déjà (en partie) | OrbitControls gère déjà un doigt, pincer et deux doigts (packages/draw-three/src/View.ts:104). |
| 88 | 2 | 2 | 3 | 7 | | Gestes cachés : on ne découvre pas un menu circulaire. |
| 89 | 4 | 2 | 3 | 9 | | Web MIDI : Chromium seulement ; fun pour l'animateur, pas pour le débutant seul. |
| 90 | 3 | 2 | 2 | 7 | | Appairage, WebRTC ou serveur ; deux appareils par élève. |
| 91 | 2 | 4 | 4 | 10 | | Aujourd'hui palette 160 px puis graphe 56 vh au téléphone (index.html:183). |
| 92 | 3 | 3 | 3 | 9 | | Doublon de 9. |
| 93 | 1 | 2 | 4 | 7 | | Doublon de 39. |
| 94 | 3 | 3 | 1 | 7 | | Collaboration temps réel : serveur et fusion de documents ; hors de portée. |
| 95 | 2 | 3 | 4 | 9 | | Sert Sam ; un mode d'affichage de plus. |
| 96 (CS) | 5 | 4f | 2 | 11 | détourne | Chaque image exacte coûte 7 à 13 s ; animer l'aperçu GPU comme la forme serait une violation. |
| 97 (CS) | 4 | 4f | 3 | 11 | | Rejouer la recette (9) étape par étape ; même brique, même ordre arbitraire. |
| 98 (CS) | 4 | 4f | 3 | 11 | | Doublon de 3 et 11 ; une « main » de cartes est lisible pour un enfant. |
| 99 (CS) | 2 | 3f | 3 | 8 | | Doublon de 9. |
| 100 (CS) | 3 | 4f | 3 | 10 | | Recoupe 76 et 78 : des icônes d'outils réels au lieu de mots. |
| 101 (CS) | 3 | 5f | 4 | 12 | | Jeu du fantôme (37) chronométré ; contenu plus qu'interface. |
| 102 | 3 | 5 | 3 | 11 | | Liens `#g=` sans serveur : une galerie statique suffit ; photos à collecter. |
| 103 | 2 | 5 | 2 | 9 | | Aucun nœud texte ni police dans src/ ou editor/ ; une police exige une dépendance justifiée. |
| 104 | 4 | 3 | 2 | 9 | détourne | Un QR gravé (modules ~1 mm) dépasse ce qu'une FDM 0,4 mm rend lisible. |
| 105 | 2 | 5 | 4 | 11 | | Customize, composants et lien existent ; #218 ouverte (booléens, choix). Le plus fort retrait d'écran. |

## 2. Marques

- **Détourne** : 10 (Scratch pour un graphe déclaratif), 17 (minuteur sans estimation), 44 (LLM pour un graphe valide),
  66 et 67 (travail du trancheur), 96 (animation sur un noyau à 13 s), 104 (QR fin en FDM).
- **Viole** : 4 (cache des outils aux avancés), 26 (calcul hors navigateur, serveur à installer) ; **viole si mal fait** :
  18 (charge CPU, #371), 62 (« répare pour moi » qui changerait la pièce hors graphe), 67 (estimation présentée comme sûre),
  96 (aperçu animé présenté comme la forme).
- **Déjà là** (nouveauté nulle) : 16 en partie (aperçu GPU), 51, 58 en partie, 82, 87 en partie ; 7, 11, 33 sont des
  habillages de ce qui existe.
- **Dépend d'un serveur** (à trancher avec la contrainte « navigateur, sans installation ») : 71, 90, 94, et 102 si la
  galerie n'est pas statique.

## 3. Doublons et briques communes

Doublons (garder le premier) : 16 = 72 = 23 ; 32 = 45 ; 9 = 92 = 99 = 97 ; 2 = 8 = 14 (et 5 en plus lourd) ;
46 = 57 (et 47, 59 en dépendent) ; 3 = 98 (11 proche) ; 63 = 65 = 75 ; 77 = 83 (79 proche) ; 39 = 93 ; 37 = 101 ;
36 ≈ 55 ; 50 ≈ 70 ; 76 ≈ 85 ≈ 81.

Briques communes (une brique sert plusieurs idées) :
- **A. Lien face ↔ nœud** (#548, carte de survol déjà là) : 2, 5, 8, 46, 57, 59, 62, 84.
- **B. Métadonnées de paramètre** (`view.params` : min, max, step, unit, presets, group) : 11, 15, 34, 48, 50, 53, 58, 81, 105.
- **C. Lien de partage `#g=`** : 33, 43, 102, 104, 105.
- **D. Vocabulaire du verdict** (`buildable / unproven / visual`) : 16, 23, 61, 63, 69, 72.
- **E. Machine du document** (`doc.machine`, `Makeable.MACHINES`) : 62, 64, 67, 68, 70.
- **F. Ordre de recette** (tri topologique et une phrase par nœud) : 9, 10, 92, 96, 97, 99.
- **G. Table de traduction** : 6, 76, 77, 79, 81, 83, 85, 100.
- **H. Ordre et tri des exemples** (contenu, pas code) : 19, 31, 32, 42, 45.

## 4. Classement des 15 meilleures (total, puis utile, puis faisable)

Les cartes surprises ne sont pas classées avec les autres (Fun ≠ Utile) ; la meilleure est 101 (12).

| Rang | n° | N/U/F | Tot | Premier pas testable (propriété mesurable) |
|---|---|---|---|---|
| 1 | 16 | 2/5/5 | 12 | Test : pendant un glisser, la pièce a la matière « argile » ; aucune image où l'argile coexiste avec un export STL actif. Essai : 8 testeurs sur 10 disent si la forme est finale. |
| 2 | 19 | 2/5/5 | 12 | Test (timing.cjs) : les trois premiers exemples de la galerie s'ouvrent à froid en moins de 500 ms avec verdict `buildable`. |
| 3 | 31 | 2/5/5 | 12 | Essai sur le PC du fablab : de l'URL à une pièce manipulable en moins de 2 s (aujourd'hui 7 à 10 s). |
| 4 | 32 | 3/5/4 | 12 | Tri de cartes avec 10 usagers : 7 sur 10 trouvent « un cadeau à offrir » en moins de 20 s. |
| 5 | 48 | 4/4/4 | 12 | Test : un diamètre glissé à moins d'un cran de 8 mm se pose à 8,000 (à 1e-9) ; essai : Martine emboîte une vis M3 du premier coup. |
| 6 | 43 | 3/4/5 | 12 | Essai : carte QR → pièce à l'écran en moins de 15 s sur tablette, 5 enfants sur 5 sans aide. |
| 7 | 53 | 4/3/5 | 12 | Entretien d'abord : 10 enfants estiment une longueur de 50 mm, avec et sans « ≈ 3 doigts » ; écart médian comparé. |
| 8 | 46 | 3/5/3 | 11 | Test : tirer une poignée de Δ déplace la face de Δ à 1e-6, et le diff du document est un seul nombre. |
| 9 | 50 | 3/5/3 | 11 | Test : pour chaque paramètre exposé des exemples, les deux butées donnent `buildable` ou une raison écrite ; 0 échec atteignable au curseur. |
| 10 | 62 | 3/5/3 | 11 | Test : sur une pièce à paroi fine, chaque marque est à moins de 0,5 mm d'un `thinSpot` de Makeable ; essai : la zone trouvée en moins de 30 s. |
| 11 | 69 | 1/5/5 | 11 | Test : aucun texte visible ne contient « unproven » ni « certify » ; essai : 9 profanes sur 10 disent correctement s'il faut imprimer. |
| 12 | 102 | 3/5/3 | 11 | Essai : 20 objets imprimés photographiés ; part des visiteurs qui remixent au moins un objet en une séance. |
| 13 | 105 | 2/5/4 | 11 | Test : un lien de configurateur ouvre une page sans aucun nœud dans le DOM et au plus 10 commandes ; essai : débutant à STL en moins de 10 min. |
| 14 | 33 | 2/4/5 | 11 | Test : remixer crée une copie qui garde l'auteur dans `meta` ; l'original reste identique (hash). |
| 15 | 7 | 3/4/4 | 11 | Test : le vase en briques montre au plus 6 nœuds au lieu de 14, avec le même nombre de faces et le même volume (à 1e-6). |

Ex æquo écartés à 11 : 2, 15, 38, 40, 49, 55, 72, 84 (72 est un doublon de 16).

## 5. Faits vérifiés dans le dépôt (pour les 10 premières)

| Fait | Preuve | Conséquence |
|---|---|---|
| Un aperçu GPU existe, mais seulement pendant le glisser d'un curseur ; badge « Preview », pièce assombrie, pas de verdict ni d'export | `editor/gpuPreview.ts:1-12`, `editor/main.tsx:1343,1349` ; `test/testEditorGpuPreview.cjs:62` | 16 est à moitié fait. Il ne couvre ni l'ouverture ni le relâcher (7 à 13 s restent). |
| L'aperçu ne sait lire que des opérandes canoniques (boîte, cylindre, cône, prisme ; le noyau a aussi révolution, tube, polyèdre) | `docs/scene.md:354-380`, `src/model/Canonical.ts:35-42` | Le vase (lofts, balayages) n'est pas couvert de façon prouvée : à tester avant de promettre 16. |
| Temps exacts : 3 exemples sur 10 sous 0,35 s, et ce sont les 3 seuls `buildable` ; 7 sont `unproven` | `timing.txt` | 19 et 31 sont réalisables sans code, mais les seuls objets rapides sont des plaques techniques : il manque les contenus. |
| Ouverture sur un exemple : oui (le vase) ; menu = « start » + 16 exemples | `editor/main.tsx:1302-1304`, `editor/samples.ts:42-44` | Le « 17 exemples » du cadrage compte l'entrée « start ». |
| Plages de paramètres : `min`, `max`, `step`, `unit`, `presets`, `kind`, `group` ; « Ranges are soft and fixed for the session » | `docs/visual-programming.md:85-89`, `editor/controls/math.ts:5,41` | 48, 50, 53 ont leur support ; mais une plage n'est pas un domaine valide (#638 ouverte). |
| Pas fin/grossier déjà là | `editor/controls/NumberField.tsx:99` | 51 est déjà fait. |
| Aucune poignée sur la pièce ; seulement une carte de survol qui nomme la face | `editor/main.tsx:740-744,902` ; #552 ouverte (`gh api repos/smor/nurbs-ts/issues/552`) | 46 part de zéro côté geste ; le lien face ↔ nœud existe. |
| Makeable connaît le volume machine, la paroi minimale, les points minces et les supports | `src/solid/Makeable.ts:70-74,105-118` | 62, 64, 68 ont leurs données. |
| Aucun choix de machine dans l'éditeur | `grep -n machine editor/main.tsx` (seul un commentaire, l. 1015) ; `src/model/Graph.ts:141` (champ du document) | 64 demande une commande nouvelle. |
| Le texte « unproven … evaluate with certify » vient du noyau | `src/model/Model.ts:1760`, pastille `editor/main.tsx:1357` | 69 est un changement de libellé côté éditeur, sans toucher au noyau. |
| Aucune traduction | `grep -rniE "i18n|locale|translat" editor` : rien d'utile ; titres anglais dans `src/model/Graph.ts` | 76, 77, 6 attendent un chantier préalable. |
| Aucun texte en 3D (police vers courbes) | `grep -rniE "font|glyph|opentype" src editor` : rien | 103 (porte-clés au prénom) est bloqué, alors que c'est l'objet type de Léa. |
| Lien de partage dans l'URL, sans serveur | `editor/main.tsx:1178,1212` | 43, 102, 105 n'ont pas besoin de serveur. |
| Composants : Make component, Edit, Unpack, entrées dans Customize | `docs/visual-programming.md:147-161`, `editor/main.tsx:1316` | 7 et 105 sont du contenu et du réglage d'affichage. |
| Gestes tactiles standards | `packages/draw-three/src/View.ts:104` (OrbitControls) | 87 est déjà là ; le problème au téléphone est la mise en page (`editor/index.html:182-184`). |
| Couleurs de fils en cinq familles | `docs/visual-programming.md:211` | 82 est déjà fait. |

Faits du cadrage que je trouve faux ou incomplets :
- **Incomplet** : « Ressources déjà là » omet l'aperçu GPU livré (#497), les plages et presets de paramètres, le pas
  fin/grossier, les couleurs de fils, la carte de survol et OrbitControls. D'où cinq idées qui réinventent l'existant
  (16, 51, 58, 82, 87).
- **Incohérent** : « premier verdict après 10,3 s » (sonde avec chargement de page) contre 7,1 s à froid pour le même vase
  dans `timing.txt`. Les deux mesures ne disent pas la même chose ; il faut nommer ce que mesure chacune.
- **Manque un fait décisif** : 7 exemples sur 10 sont `unproven`. Le but « repart avec un fichier imprimable » bute sur le
  verdict, pas sur l'interface.
- **Non vérifié** ici : « 126 nœuds en 15 catégories » et « 81 faces sur 81 » (le registre se construit en partie depuis
  le catalogue ; je n'ai pas lancé la sonde).

## 6. Filtre de sortie : retire au moins autant qu'il ajoute

| n° | Passe ? | Ce qu'elle retire / ajoute |
|---|---|---|
| 16 | oui, sous condition | Retire le badge « Preview » et le texte d'attente si la matière les remplace ; échoue si elle s'y ajoute. |
| 19 | oui | N'ajoute rien ; retire l'attente des premières minutes. |
| 31 | oui | Change l'exemple d'ouverture ; retire 7 à 10 s. |
| 32 | oui, sous condition | Remplace le menu de 16 titres techniques ; échoue si la galerie s'ajoute au menu. |
| 48 | non | Ajoute un catalogue et un comportement d'aimant ; ne retire ni écran ni commande. |
| 43 | oui | Retire des étapes à l'écran (ouvrir, chercher) ; ajoute un objet papier hors écran. |
| 53 | non | Ajoute des mots à côté de chaque cote. |
| 46 | oui, sous condition | Passe seulement si les poignées remplacent les curseurs au niveau débutant. |
| 50 | oui | Ajoute une phrase, retire les essais ratés et les verdicts d'échec. |
| 62 | oui pour les marques, non pour « répare pour moi » | Les marques remplacent les raisons écrites ; le bouton ajoute une commande. |
| 69 | oui | Remplace du jargon par un mot. |
| 102 | non, sauf fusion avec 32 | Seule, c'est un écran de plus. |
| 105 | oui (le plus fort) | Retire le graphe et la palette du débutant : 126 nœuds et l'essentiel des 183 boutons. |
| 33 | oui | Renomme « Open a sample » en « Remixer » ; rien de plus. |
| 7 | oui | Remplace 3 à 10 nœuds par une brique. |

Passent : 19, 31, 43, 50, 69, 105, 33, 7 ; sous condition : 16, 32, 46, 62 (marques seules). Ne passent pas : 48, 53, 102
(seule).

## 7. Trois objections à l'ensemble

1. **Le temps et la preuve ne sont pas un problème d'interface.** 7 exemples sur 10 prennent 1 à 14 s et sont
   `unproven`. Quatre idées (17, 21, 25, 29) mettent l'attente en scène sans la réduire. Le seul levier UX honnête est
   19 + 31 : ne montrer au débutant que des modèles rapides et prouvés. Or il n'en existe que trois, et ce sont des
   plaques techniques. Le premier livrable est donc du contenu (cinq objets désirables, sous 0,5 s, `buildable`).
2. **L'idéation réinvente l'existant et sous-estime deux prérequis.** Cinq idées sont déjà faites, parce que le cadrage
   omet ces ressources. À l'inverse, la traduction (76) et le texte en 3D (103) n'existent pas du tout, alors que ce
   sont les deux manques les plus décisifs pour Léa (le porte-clés à son prénom) et Martine (aucun anglais).
3. **Les personas ne sont pas vérifiés, et la moitié des idées parie sur eux.** Une trentaine d'idées visent l'enfant
   sur tablette (gestes, AR, son, badges, mascotte), alors que le fablab travaille peut-être surtout sur ses PC. La
   ludification (4, 61, 65, 79) risque d'infantiliser Karim et Martine. Avant toute maquette : 5 entretiens et un test
   « 10 minutes » sur l'éditeur actuel, avec un configurateur (105) sur un objet rapide comme point de comparaison.
   Enfin, l'ensemble ajoute bien plus qu'il ne retire : 8 pistes sur 15 passent le filtre sans condition.
