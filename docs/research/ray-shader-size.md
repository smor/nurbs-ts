# Pourquoi les programmes de la vue par rayons sont si lents à compiler (#717)

Étude critique, faite le 2026-12-25 sur `claude/650-shelf-bar` (f5fc58f9). Aucun code n'a été modifié : ce fichier
contient les mesures, les erreurs trouvées et les options classées.

## En bref

1. **La taille du texte n'est pas la bonne mesure.** Deux programmes de 158 k caractères chacun se compilent en
   4,6 s ou en 1,0 s selon le nombre de **copies du lancer de rayon** qu'ils contiennent. Le compilateur recopie
   (inline) la fonction `rayTrace` à chaque appel, et le `main` de l'image l'appelle **5 fois** (le rayon central et
   les 4 rayons de bord). Une fois tout recopié, 86 % du code vient de ces 5 copies, et seulement 4 % de l'éclairage
   physique de three.js.
2. **Chaque programme à éclairage est compilé deux fois.** three.js fabrique une variante pour le canvas (avec tone
   mapping et sortie sRGB) et une autre pour une cible de rendu (sans les deux). La vue dessine sur les deux : la
   cible d'un pixel du préchauffage et du pick, les images de données, et l'image hors écran que l'essai d'Auto
   chronomètre. Les 158 k et 154 k du journal du téléphone sont **le même programme générique sous ses deux
   variantes**.
3. **Le travail ne se fait pas « en arrière-plan ».** Sur un portable (ANGLE sur Metal), le statut
   `COMPLETION_STATUS_KHR` passe à vrai après 0,3 s, et la vraie compilation se fait au **premier dessin** : 4,3 s
   pendant lesquelles le thread du worker est bloqué. Pendant ce temps, **le contexte WebGL de la page reste bloqué
   lui aussi** (mesuré : 4,48 s de blocage pour un premier dessin de 4,49 s dans un worker). Le second worker ne
   protège donc pas l'écran : tous les contextes passent par le même processus GPU.
4. **Les trois changements à faire d'abord** sont listés à la fin. Ensemble, ils devraient ramener les ~60 s de gel
   à l'ouverture sur le téléphone à **environ 10 s**, puis supprimer les gels de 20 s et plus qui suivent.

## Méthode (reproductible)

- **Textes réels.** La page de test `packages/draw-three/test/rays.ts` est ouverte dans Chrome sans interface, sur le
  vrai GPU d'un portable. Un script injecté avant le chargement enregistre chaque `shaderSource` et chaque
  `linkProgram`. La page dessine le cratère `EIA2_krater` (son premier programme et son programme rapide), puis crée
  la vue générique (`makeGeneric`). Les tailles relevées sont **exactement celles du journal du téléphone** :
  98 579, 98 564 et 64 251 (l'environnement), 158 054 (image générique), 36 130 (volume générique), 154 486 (image
  générique, variante pour une cible de rendu).
- **Avant et après le préprocesseur.** Le texte du fragment shader est découpé en parties, puis passé dans un
  préprocesseur GLSL (`@shaderfrog/glsl-parser`), commentaires retirés. Une taille « tout recopié » est aussi
  calculée : la taille d'une fonction, plus la taille recopiée de chaque fonction qu'elle appelle, autant de fois
  qu'elle l'appelle. C'est ce que voit un compilateur qui recopie tout, avant tout déroulage de boucle.
- **Temps de compilation à froid.** Une page WebGL 2 nue compile chaque variante dans un contexte neuf, avec
  `--disable-gpu-shader-disk-cache` et un uniform au nom unique pour éviter tous les caches. Elle mesure le passage de
  `COMPLETION_STATUS_KHR` à vrai, puis le premier dessin (4×4 pixels, lus par `readPixels`). On prend la médiane de
  3 essais. Chaque échantillonneur reçoit sa propre unité de texture (sans cela, le dessin échoue en silence et
  semble ne rien coûter : un premier essai s'y était trompé).
- **Blocage croisé.** Un worker fait un premier dessin à froid sur un `OffscreenCanvas`. Pendant ce temps, la page
  fait toutes les 10 ms un petit dessin suivi de `readPixels` sur son propre contexte.
- **Pas obtenus :** les compilateurs hors ligne des fabricants (Arm, Qualcomm) et glslang/spirv-opt. Aucun logiciel n'a été installé sur la machine. Les
  temps mobiles ci-dessous sont donc **extrapolés** du portable, avec le rapport mesuré sur le journal du téléphone
  (environ ×6, voir la question 2).

## 1. Ce que contient chaque programme

### Les programmes d'un worker à l'ouverture

| Taille (sommet + fragment) | Ce que c'est | D'où il vient |
|---:|---|---|
| 98 579 et 98 564 | `MeshStandardMaterial` de la pièce de `RoomEnvironment` | `environmentOf()`, `RayView.ts:826` : PMREM refait dans chaque contexte |
| 64 251 | `MeshLambertMaterial` (les lampes de la pièce) | idem |
| 10 662, 11 544, 8 134 | flou et intégration du PMREM | idem |
| **158 054** | image générique, variante **canvas** (tone mapping ACES, sortie sRGB) | `warm()`, `compileAsync( both )`, `RayView.ts:1173` |
| **36 130** | volume générique (`RAY_VOLUME`, un seul appel de `rayLength`) | idem |
| **154 486** | image générique, variante **cible de rendu** (sans tone mapping) | `renderer.setRenderTarget( pickTarget ); render(...)`, `RayView.ts:1178`, compilée **de façon synchrone** au premier dessin |

Les deux variantes de l'image ne diffèrent que par `#define TONE_MAPPING`, les fonctions de tone mapping et la
conversion d'espace de couleur, soit 3 568 caractères. Ce choix vient de three.js 0.187 (`WebGLPrograms.js`, lignes
120 à 217 et 375) : le tone mapping et l'espace de sortie dépendent de la cible de rendu courante. Le cratère suit le
même schéma : 138 637 et 135 069 pour son premier programme, puis 151 663 et 148 095 pour le rapide. Cela fait
**quatre programmes à éclairage pour une seule pièce**.

### Le fragment de l'image générique (158 k), partie par partie

| Partie | Avant préprocesseur | Après |
|---|---:|---:|
| En-tête three.js (préfixe, defines, chunks avant `main`) | 65 892 | 20 022 |
| GLSL du plan (`RayPlans.GENERIC` : toutes les formes, lecture de la texture, trace par îlots) | 34 489 | 29 997 |
| GLSL des looks (motifs, SVG, grain : toutes les options) | 6 222 | 4 773 |
| Déclarations de la vue (`rayAt`, `viewTrace`, `rayHit`, `rayLook`, `rayAnalysis`) | 7 305 | 2 788 |
| Éclairage physique de three (son `main` devenu `rayLit`) | 16 672 | 3 982 |
| `main` des rayons (rayons de bord, grille, sorties) | 7 657 | 4 356 |
| **Total** | **138 237** | **66 027** |

Avant le préprocesseur, three.js pèse la moitié du texte (82 k sur 138 k). Après, il en reste 24 k, et la plupart des
fonctions de l'en-tête ne sont jamais appelées : le compilateur les supprime tôt.

**Ce qui compte vraiment, c'est le code une fois tout recopié** :

| Fragment | Texte après préprocesseur | `main` tout recopié | Appels de `viewTrace` dans `main` | `rayTrace` recopié une fois | `rayLit` recopié |
|---|---:|---:|---:|---:|---:|
| image générique | 66 027 | **497 790** | 5 | 85 269 | 18 523 |
| image du cratère (premier programme) | 47 006 | 141 036 | 5 | 22 813 | 7 409 |
| image du cratère (programme rapide) | 59 654 | 187 294 | 5 | 30 934 | 7 409 |
| volume générique | 31 479 | 66 545 | 0 (1 appel de `rayLength`) | — | — |

Dans l'image générique, les 5 copies de la trace font 427 k sur 498 k (86 %). L'éclairage physique en fait 18,5 k
(4 %). Sous Curvature, les sondes ajoutent une sixième copie : une boucle de 4 tours avec un seul appel,
`RayView.ts:510`.

La mesure du brief (« le GLSL propre aux rayons est petit, environ 8 k ») est juste pour `TRACE_GLSL` seul (8 308
caractères). Elle oublie trois choses : le programme générique contient le code de **toutes** les formes (34,5 k) ;
la trace appelle `rayHit` pour chaque feuille, et `rayHit` contient toutes les formes ; et cet ensemble est recopié
5 fois.

## 2. Ce qui fait le coût de compilation

Temps à froid sur un portable : médiane de 3 essais, en ms. « Prêt » est le passage de `COMPLETION_STATUS_KHR` à
vrai. « 1er dessin » est la compilation que le pilote fait au premier dessin. « MSL » est la taille du texte traduit
par ANGLE.

| Variante | Texte | MSL | Prêt | 1er dessin | **Total** |
|---|---:|---:|---:|---:|---:|
| image générique, livrée (canvas) | 158 054 | 268 006 | 266 | 4 287 | **4 553** |
| image générique, variante cible de rendu | 154 486 | 265 428 | 262 | 4 301 | **4 563** |
| image générique **sans les 4 rayons de bord** (1 trace) | 157 582 | 265 826 | 265 | 698 | **963** |
| image générique sans éclairage physique (5 traces) | 158 067 | 215 959 | 189 | 4 217 | 4 406 |
| image générique, 1 trace, sans éclairage physique | 157 595 | 213 779 | 177 | 627 | 804 |
| éclairage physique et `main` seuls (trace remplacée par une constante) | 158 096 | 92 523 | 160 | 87 | **247** |
| G-buffer générique seul (1 trace, shader minimal) | 35 112 | 183 456 | 167 | 620 | 787 |
| volume générique, livré | 36 130 | 174 132 | 153 | 512 | 665 |
| cratère, premier programme livré | 138 637 | 137 094 | 191 | 1 919 | 2 110 |
| cratère, programme rapide livré | 151 663 | 186 195 | 215 | 3 386 | 3 601 |
| cratère sans les rayons de bord | 138 165 | 135 018 | 183 | 392 | 575 |
| cratère, G-buffer seul | 21 962 | 82 940 | 83 | 287 | 370 |
| environnement : `MeshStandardMaterial` | 98 579 | 22 206 | 69 | 18 | 87 |
| environnement : `MeshLambertMaterial` | 64 251 | 10 047 | 35 | 14 | 49 |

Ce que ces chiffres montrent :

- **Le nombre de copies de la trace fait le coût, pas la taille du texte.** Retirer 4 appels (475 caractères de
  texte) divise le temps par 4,7 (4 553 → 963 ms). Retirer l'éclairage physique ne fait gagner que 3 %
  (4 553 → 4 406). Le programme le plus long en texte, l'éclairage seul (158 096 caractères), se compile en 247 ms.
- **Le texte traduit (MSL) ne prédit pas mieux le coût.** Avec ou sans les rayons de bord, il fait 266 k, car le
  traducteur d'ANGLE ne recopie pas les fonctions : c'est le compilateur du pilote qui le fait, au premier dessin.
- **Boucles et indexation dynamique.** Le programme générique lit ses bornes dans la texture (`RAY_HITS`,
  `RAY_WINDOWS`). Ses boucles ne peuvent donc pas être déroulées. Les programmes propres à une pièce écrivent ces
  bornes en constantes (`const int RAY_HITS = 32`, `RAY_WINDOWS = 32` pour le cratère). Ils ont des boucles de tri
  imbriquées de 32 × 32 sur des tableaux locaux indexés dynamiquement (`hT`, `hJ`, `hF`). Un compilateur mobile qui
  déroule ces boucles verrait ces tableaux devenir des registres et la pression sur les registres exploser ; s'il ne
  les déroule pas, les tableaux partent en pile, ce qu'Arm décrit comme très coûteux sur ses GPU (Arm GPU Best
  Practices, chapitre sur les shaders ; les compilateurs hors ligne des fabricants (Arm, Qualcomm) donne les registres et les débordements par shader).
  **Pas mesuré sur mobile** : c'est le premier chiffre à obtenir avec les compilateurs hors ligne des fabricants (Arm, Qualcomm).
- **Les variantes de `#define`** comptent dès qu'elles changent le code atteint. Les looks, Curvature et les deux
  variantes de tone mapping font chacun un programme complet de plus.
- **Le rapport entre le téléphone et le portable** se lit dans le journal. Le premier ensemble d'un worker (image
  canvas, volume, image cible) a tenu le processus GPU environ 60 s. Le même ensemble coûte 4,55 + 0,67 + 4,56 ≈ 9,8 s
  à froid sur le portable, soit **environ ×6**. Toutes les estimations « téléphone » ci-dessous utilisent ce facteur.

**Sources.** La spécification de `KHR_parallel_shader_compile` autorise une compilation sur d'autres threads, mais
ne change rien à la règle qu'un dessin attend la fin du programme ([extension, dépôt ANGLE](https://chromium.googlesource.com/angle/angle/+/refs/heads/chromium/3622/extensions/KHR_parallel_shader_compile.txt)).
Les ingénieurs de Chromium ont confirmé dans la liste WebGL que les dessins et les `get*` attendent toujours
([public_webgl, mai 2019](https://www.khronos.org/webgl/public-mailing-list/public_webgl/1905/msg00026.php)). WebKit
a un rapport ouvert sur le même blocage malgré l'extension ([bug 251514](https://www2.webkit.org/show_bug.cgi?id=251514)).
Arm explique le coût des débordements en pile et l'usage de son compilateur hors ligne dans son
[guide des bonnes pratiques](https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/new-developer-guide-arm-mali-application-developer-best-practices).

## 3. Deux workers, et les programmes compilés à l'ouverture

- **Le second worker compile le même ensemble.** Le code le fait exprès : `RayViewPair.ts:245-249` (« the first
  worker's generic program, then the second's (the browser's shader cache then warm) »). Sur le portable, le même
  source dans un **nouveau** contexte coûte 25 ms au lieu de 5,4 s : le cache de programmes du processus GPU est
  partagé entre contextes. Le doublon coûte donc peu **quand le cache garde l'entrée**. Le journal du téléphone va dans
  ce sens : les liens de 73,9 à 74,0 s passent en moins d'une seconde. Le vrai coût du second worker n'est pas sa
  compilation : c'est qu'il n'isole rien (point 3 du bref).
- **Les deux workers ne cachent pas le gel.** Mesuré : pendant les 4,49 s du premier dessin dans un worker, le
  contexte de la page a été bloqué 4,48 s. Le code le sait déjà (`RayView.ts:1480-1483`, et la limite écrite dans
  `docs/architecture.md`) : un premier dessin passe sur le seul thread principal du processus GPU. Les deux workers
  protègent le thread JavaScript (les événements d'un glissé), pas l'image affichée.
- **Le générique et le programme propre à la pièce sont compilés tous les deux**, parce que le premier dessine tout de
  suite et que le second est censé dessiner plus vite. Le générique coûte environ 1,2 fois le temps GPU du programme
  de référence (`docs/architecture.md`, slice 7c). Mais le programme propre coûte à froid 2,1 s (premier) puis 3,6 s
  (rapide), **deux fois chacun** (canvas et cible), et chaque compilation gèle tous les contextes. Sur le téléphone,
  cela fait environ 25 à 45 s de gel pour gagner peut-être 17 % par image. Le gel de 23 s à 103 s du journal en est
  un. Les 159 k et 156 k vus à 74 s sont probablement cette paire (canvas et cible). Ce n'est pas confirmé, comme
  l'origine du programme de 108 k de la page à 73 s.
- **Auto déclenche lui aussi la variante cible.** Son essai chronomètre une image dessinée hors écran, dans une cible
  de rendu (`RayView.frameTime`). `editor/auto.ts:92-99` (`AUTO_WARM_TRIES`) contourne les 5,9 s de cette compilation
  au lieu de la supprimer.

## 4. L'architecture convient-elle aux GPU modestes ? (partie critique)

La conception actuelle se trompe sur trois points :

- elle prend la taille du texte et l'éclairage de three pour la cause du problème, alors que c'est le nombre de
  copies de la trace ;
- elle croit `compileAsync` et `KHR_parallel_shader_compile` capables de cacher le coût ;
- elle croit qu'un second worker isole une compilation, alors que tout passe par un seul processus GPU.

Options classées par ce qu'elles retirent du gel à l'ouverture sur le téléphone (environ 60 s par worker). Les
estimations sont celles du portable multipliées par 6.

| Rang | Option | Ce qu'elle retire (portable → téléphone) | Risques |
|---:|---|---|---|
| 1 | **Une seule variante par programme** : `renderer.toneMapping = NoToneMapping` et `outputColorSpace = LinearSRGB` dans les workers, puis ACES, exposition et sRGB écrits à la main dans la branche « shaded » de `RAY_MAIN`. Le canvas, le pick, les données et l'essai d'Auto utilisent alors le même programme. | −4,6 s → **environ −27 s** à l'ouverture, et la moitié de chaque compilation par pièce ensuite | Même formule ACES que three : image identique à vérifier octet par octet (testRayLooks). Les images de données ne passent pas par le tone mapping (elles sortent avant `rayLit`) : inchangées. |
| 2 | **Une seule copie de la trace dans l'image** : les 4 rayons de bord tracés par le même appel. Soit une passe de bord séparée (même programme, 4 dessins décalés d'un sous-pixel, qui ne gardent que les pixels marqués « bord » par la passe centrale), soit une boucle (déjà essayée : miscompilation et 3 à 5 ms de plus sur Metal, #614). | −3,6 s par image → **environ −21 s** à l'ouverture ; le premier programme du cratère passe de 2,1 à 0,6 s (de 13 à 3,5 s sur le téléphone) | Une passe de bord ajoute des dessins par image, à mesurer contre #371. Un anticrénelage sur l'image (de type FXAA) supprimerait ces rayons mais changerait l'image : c'est au propriétaire de décider. |
| 3 | **Éclairage différé** : les rayons écrivent un G-buffer (profondeur, normale, feuille et face), puis une petite passe fait l'éclairage, compilé une fois pour toutes les pièces | Générique : 0,79 + 0,25 s au lieu de 4,55 s. Une fois 1 et 2 faits, il ne reste qu'environ 0,2 s à gagner | Plus gros chantier, demande une cible flottante (`EXT_color_buffer_float`, déjà utilisé par le volume), plus de bande passante par image. Beaucoup moins rentable que 1 et 2. |
| 4 | **Ne pas compiler de programme propre à la pièce sur un GPU lent** (tant que le générique suffit à la barre d'Auto), ou seulement à la demande | Chaque gel de 25 à 45 s qui suit l'ouverture (après 1 et 2 : environ 4 à 7 s chacun) | Le générique coûte 1,2 fois le temps GPU : contraire à #371 sur le temps d'image, voir les contraintes. |
| 5 | **Environnement calculé une seule fois** : le PMREM calculé sur la page et transmis aux workers (pixels transférés), ou fourni comme donnée | 3 contextes × environ 0,2 s → environ −3,5 s sur le téléphone | Faible. |
| 6 | **Shader spécialisé par pièce plutôt que générique** | Négatif : le générique a été ajouté pour qu'aucune pièce n'attende une compilation. Une fois 1 et 2 faits, c'est la bonne base sur un GPU modeste (bornes dynamiques, pas de déroulage). | — |
| 7 | **Shader écrit à la main sans le système de matériaux de three** | Le coût de three est faible une fois le texte préprocessé (247 ms pour l'éclairage seul). Le seul vrai coût lié à three est la double variante, que l'option 1 supprime. | Réécriture pour un gain marginal. |
| 8 | **Mieux interroger `KHR_parallel_shader_compile`** | Rien sur le portable : three l'interroge correctement (`WebGLProgram.isReady`), mais le pilote compile au premier dessin, après que le statut est passé à vrai. | — |
| 9 | **WebGPU plus tard** (`createRenderPipelineAsync`) | C'est la seule API conçue pour construire un pipeline sans bloquer. Elle ne raccourcit pas la compilation, et sa disponibilité sur les téléphones visés n'a pas été vérifiée. | Gros chantier (déjà prévu au jalon 5, `docs/architecture.md`). |

## 5. Ce qui est faux dans `docs/architecture.md` et dans le raisonnement d'Auto

1. « a new tree's program compiled in the background (three's `compileAsync`, KHR_parallel_shader_compile where the
   browser has it) » : sur le portable, seulement environ 6 % du coût se fait en arrière-plan (0,27 s sur 4,55 s). Le
   reste bloque au premier dessin.
2. « [the generic program is] compiled with every look feature, once, when the view is made » : il est compilé
   **deux fois** par vue (variantes canvas et cible), et dans chacun des deux workers.
3. « A single part whose program compiles is drawn meanwhile from the analysis mesh … (its program compiled in under
   a second on a recent laptop GPU) », repris dans `editor/auto.ts:57` (`AUTO_COMPILE_WAIT_MS`) : à froid, le premier
   programme du cratère prend 2,1 s et son programme rapide 3,6 s sur le portable. « Moins d'une seconde » n'est vrai
   qu'avec le cache du pilote rempli.
4. « The first draw that holds a thread holds the back worker's, whose canvas no one sees » : il bloque aussi le
   contexte de la page (mesuré : 4,48 s sur 4,49 s). Le même document le reconnaît plus loin ; la phrase est
   trompeuse.
5. « with an empty shader cache, the first program's two first draws held it 3.5 s each, which no change of ours can
   shorten » : **faux**. Ce sont les variantes canvas et cible du même programme : l'une peut disparaître (option 1),
   et l'autre passe de 4,3 à 0,7 s avec une seule copie de la trace (option 2).
6. « so that three's lighting is copied once into the compiled shader » : vrai, mais cela ne compte presque pas (4 %).
   C'est la trace qui est recopiée 5 fois (86 %), et le document ne le dit pas.
7. Raisonnement d'Auto : « A page never quiet within 8 s keeps the part on rays, not judged ». Sur un GPU qui gèle la
   page 60 s, Auto garde donc les rayons sans les juger. C'est exactement le « not timed yet, the page stayed busy »
   du journal. Le coût de compilation n'entre jamais dans le verdict d'Auto, et le programme générique est compilé
   avant qu'Auto sache s'il servira.

## Les contraintes du propriétaire

- **Géométrie exacte d'abord, aucun maillage pour cacher un gel du GPU** : aucune des options 1, 2, 3 et 5 ne touche
  à ces règles. L'option 4 garde les rayons (le générique est exact). Elle ne fait que renoncer à un programme plus
  rapide.
- **L'éclairage physique reste un mode de rendu** : les options 1 et 2 le gardent dans le programme. L'option 3 le met
  dans sa propre passe, ce que la décision permet.
- **Aucun ralentissement accepté (#371)** : je la conteste ici, explicitement et preuves à l'appui, pour l'option 4.
  Sur un téléphone, la « mise à niveau » vers le programme propre à la pièce coûte un gel de toute la page de 25 à 45 s
  pour peut-être 17 % de temps d'image en moins. Mesurée comme une modification, elle est elle-même un énorme
  ralentissement. Je propose que la règle compte aussi le temps de gel des compilations, et que ce soit le
  propriétaire qui tranche. Les options 1 et 2 doivent prouver qu'elles ne ralentissent aucune image, en particulier
  la passe de bord de l'option 2.

## Les trois changements à faire d'abord

1. **Une seule variante par programme** (tone mapping et sRGB écrits dans `RAY_MAIN`, le moteur de rendu des workers
   en linéaire sans tone mapping). Gain : environ **27 s** sur les 60 s de l'ouverture du téléphone, puis la moitié de
   chaque compilation par pièce, ainsi que les compilations hors écran de l'essai d'Auto.
2. **Une seule copie de la trace dans le programme d'image** (une passe de bord qui réutilise le même programme).
   Gain : environ **21 s** de plus à l'ouverture. Le premier dessin d'un programme choisi à la main passe d'environ
   23 s à environ 4 à 6 s.
3. **Pas de programme propre à la pièce sur un GPU dont le générique a mis plus de quelques secondes à compiler**
   (décision du propriétaire, à cause de #371), et un environnement PMREM calculé une seule fois. Gain : chaque gel de
   20 à 45 s qui suit l'ouverture, et environ 3 s à l'ouverture.

Avec 1 et 2, l'ensemble d'un worker à l'ouverture passe d'environ 9,8 s à environ 1,9 s sur le portable, soit
**d'environ 60 s à environ 11 s sur le téléphone**. C'est une extrapolation à vérifier : il faudra rejouer le journal
sur le téléphone après le changement 1.
