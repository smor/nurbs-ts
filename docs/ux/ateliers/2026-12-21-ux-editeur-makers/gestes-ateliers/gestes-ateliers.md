# Gestes et ateliers (2026-12-21)

Suite de l'atelier UX. Canvas des wireframes : https://claude.ai/artifact/Xb9VWeSsfT52UZEoLs8Gxf (sources dans `canvas/`).

**Décision de Stéphane, 2026-12-21 :** l'étage de création s'appelle **Imaginer** (remplace « Jouer »). Le parcours se lit Imaginer → Fabriquer ; « Regarder dedans » (le graphe) reste une loupe disponible partout.

## Imaginer : neuf gestes, une forme de poignée par geste
1. Regarder autour (glisser dans le vide ; n'écrit rien dans la recette)
2. Tirer (rond plein ; cote aimantée, taper un nombre pendant le geste)
3. Arrondir (quart de cercle sur une arête)
4. Poser (une forme du rack se colle à la face visée)
5. Creuser (interrupteur Plein/Creux, forme orange hachurée)
6. Dessiner (le trait se redresse en droites, arcs, Béziers exacts, puis prend de l'épaisseur ; part tel quel en SVG, #329)
7. Tourner au tour (demi-profil contre l'axe, #635)
8. Multiplier (pastille ×2 ; ligne, cercle, grille ; double, triple, moitié, quart sur une cote)
9. Écrire (relief ou gravé, Atkinson Hyperlegible, #686)

Faire comprendre : poignées visibles seulement là où elles servent ; au survol, la poignée rejoue en boucle ce qu'elle fera ; fantôme de l'ancienne forme pendant le geste ; argile puis émail quand l'exact arrive ; chaque geste écrit sa ligne de recette ; trois missions dans la première graine, un coach sur la pièce (jamais en fenêtre) ; antisèche A4 au fablab. Tablette : un doigt regarde, le stylet dessine, appui long = menu en cercle.

## Fabriquer : un atelier par machine
- A1 « Qui fabrique quoi ? » : chaque pièce porte le badge de sa machine ; plaque d'épaisseur constante → laser, le reste → imprimante ; glisser pour changer.
- Laser (Trotec Speedy 400, Ruby) : rack Mettre à plat, Assembler (curseur Assemblée ⟷ À plat, qui donne aussi la notice), Simuler la découpe (trait exagéré ×20, avec et sans compensation #690), Découper ou graver (couleurs Ruby #691), Matériau, Ajustement (#693), plaque de test (#692).
- Impression 3D : rack Poser à plat (trois poses calculées : temps, matière, supports, côté abîmé), Orienter (crans de 90°), Supports (surplombs calculés sur les surfaces exactes), Peindre (cas principal : Prusa XL 2 et 5 têtes du fablab, une couleur par tête, pinceau sur les faces ; plus de couleurs que de têtes : les bandes « Painted band » deviennent des pauses à une hauteur de couche), Séparer par couleur (tenons de centrage proposés), Voir les tranches, Plusieurs sur le plateau.
- Retour à Imaginer : l'atelier garde (machine, matériau, pose, couleurs), refait seul (rangement, encoches, pauses), demande (face peinte disparue, plaque trop grande). Un atelier ne change jamais la forme en silence : encoches et tenons deviennent des étapes de recette.

## Partir de zéro (demande de Stéphane, 2026-12-21 : plateau à la Tinkercad, comme un tapis de découpe)
- Z1 : carte « Partir de zéro » à l'accueil, sans fenêtre ni question ; un tapis de découpe vert 200 × 200 mm, gradué en mm sur deux côtés, grille de 10 mm, aimant à 1 mm, une pièce de 1 € pour l'échelle, coach « Pose une forme sur le tapis ».
- Z2 : la place de la forme surlignée en jaune sur les deux règles ; cotes écrites à plat sur le tapis, cliquables ; distance au bord.
- Z3 : tailles de tapis (100, 200, plateau Prusa XL 360, plaque laser 600 × 400, sur mesure) ; nombres toujours à la même taille à l'écran, lignes du mm au zoom ; petit tapis sur une face (double-clic) ; dans Fabriquer, le tapis devient le vrai plateau.

## Aller chercher des pièces (demande de Stéphane, 2026-12-21 : coffre à jouets, malle au trésor, inventaire de jeu vidéo, vitrine)
Proposition (à valider) : la **vitrine** (étagères par usage, étiquettes de musée : Mes pièces, Pièces du fablab, Objets à côté de la pièce pour mesurer et emboîter, Quincaillerie et mécanismes), le **sac** (8 cases en bas d'Imaginer, touches 1 à 8, « ×4 » pose 4 vis d'un coup, lien vers la vitrine avec nouvelle version proposée), la **malle** (arrivée des trouvailles : mission réussie, kit du fablab ; jamais de hasard ni d'achat). Le coffre à jouets reste un ton pour les enfants. « Mettre en vitrine » : étiquette, poignées ouvertes et limites choisies par l'auteur (#638), pour moi, le fablab ou tout le monde.
- Retour de Stéphane (2026-12-21) : cases et étiquettes de même taille (fait : case 104 × 108, nom et cotes sur une ligne chacun, nom complet au survol). À 200 ou 1000 pièces (planche C5) : familles avec leurs tailles (« Vis M3, 8 tailles » = une case), recherche d'abord au-delà de 200, filtres (tient sur mon tapis, machine, à acheter), rayons courts en haut (récentes, sac, mes pièces), grille qui ne dessine que l'écran, rayon unique préparé pour les ateliers d'enfants.

## Les gestes en mouvement (2026-12-21)

Page animée : https://claude.ai/artifact/CNwqtPNxTRx8E2LUeMafyL (source `gestes-anim.html`).

- 13 gestes en boucle sur le tapis : étirer, agrandir (la base reste sur le tapis), réduire, dupliquer, scier, pousser-tirer, arrondir, chanfreiner, percer, assembler (joints à venir), tourner au tour (le profil tourne et la pièce se forme), plus deux proposés : symétrie et évider.
- Six familles de couleur : taille (jaune), ajouter (vert d'eau), enlever (corail), adoucir (violet), assembler (bleu), tour (orange).
- Mode atelier / mode enfant : mêmes gestes, mêmes poignées, mêmes couleurs ; seul le mot change (9 mots sur 13 identiques). Terme technique en petit sous le mot. En mode enfant : poignées plus grosses, cotes arrondies à 5 mm, 11 gestes au départ, symétrie et évider arrivent par la malle. Pas de mascotte.
- Wireframe isométrique dessiné à la main, pas le noyau.

## Remonter le temps, exploser (2026-12-21)

Page animée : source `remonter-le-temps.html` (lien dans la mémoire du projet et le fil).

- Ruban du temps : chaque puce est un nœud du graphe, dans l'ordre de pose ; la tête de lecture évalue la pièce jusqu'à ce nœud. Lecture seule par défaut, « Faire ma copie » pour essayer.
- Changer le passé : on modifie un nœud (plaque 60 → 42 mm), la suite se rejoue avec une coche par étape, arrêt à la première alerte (le relief dépasse) avec trois choix dont « revenir », puis vérifications de fin (pièce fermée, paroi minimale, tient sur la machine).
- Exploser (idée de 507) : chaque cran défait un booléen ou un groupe, dans l'ordre de l'arbre ; la matière enlevée sort en fantôme rouge ; l'arbre s'ouvre au même rythme. Toucher une pièce éclatée place la tête de lecture sur son étape.
- Points durs : retrouver les faces désignées après un changement (faces nommées du noyau), directions d'éclatement par relations de blocage (Li et al. 2008, docs/research/viewers.md), écart minimal (#622).
