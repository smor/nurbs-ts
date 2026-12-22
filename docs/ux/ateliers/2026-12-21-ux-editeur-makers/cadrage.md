# Cadrage : repenser l'UI/UX de l'éditeur NURBS-TS pour les makers (atelier du 2026-12-21)

Budget : complet (~100 idées, évaluateur frais, sondes). Méthode : double diamant UX (Découvrir, Définir, Développer, Livrer),
avec Wicked Questions puis TRIZ dans la phase Développer. Propriétaire du problème : Stéphane.

## Problème (vu le 2026-12-21, main 5feed14, sonde `sonde-etat-des-lieux.cjs`, Chromium 1440×900)
- L'éditeur est un graphe nodal à la Grasshopper, en trois colonnes : palette, graphe, vue 3D + verdict + réglages.
- Palette : 126 nœuds en 15 catégories, en anglais, avec du vocabulaire d'ingénieur (Domain, Plane, TruncatedCuboctahedron, Sweep profile on two rails).
- À l'ouverture (exemple « Art nouveau vase ») : 183 boutons, 38 champs, 14 nœuds, des expressions comme `belly * sin(pi * …)` dans les nœuds.
- Premier verdict après 10,3 s ; verdict affiché « UNPROVEN … evaluate with certify to prove them ».
- Barre d'outils : 11 commandes (Undo, Redo, Open a sample, Open, Save, Share link, STL, Shelf, Large view, Port types, Make component).
- 17 exemples, dont des noms internes (« 507: six windows »).
- Téléphone (390 px) : palette, graphe et 3D empilés ; la forme est sous le pli.
- La forme ne se manipule pas dans la vue 3D : on règle des curseurs ou des nœuds.

## But
Un débutant (enfant de 10 ans, étudiant non technicien, usager du fablab) ouvre l'éditeur et, en moins de 10 minutes, sans aide,
fait un objet à lui qu'il a envie d'imprimer, et repart avec un fichier imprimable. Un avancé retrouve tout le graphe et la
précision du noyau sans changer d'outil.

## Ressources déjà là
- Noyau exact (NURBS, Booléens exacts), verdict par objet et presets machines (FDM, résine, SLS, CNC, céramique) : `Makeable`.
- Noms persistants : 81 faces sur 81 nomment leur nœud (#548) ; le lien forme ↔ nœud existe dans les données.
- Panneau « Customize » : les paramètres d'un document en curseurs.
- Esquisses contraintes, ~70 primitives, matériaux (#196), étagère de pièces (Shelf), 17 exemples.
- Idées du propriétaire déjà notées : compagnon du modèle (#548), éditeur en calque (#553), tirer la pièce pour régler (#552),
  jeu du fantôme (#636), tour de potier (#635), évolution à la main (#634), domaines de valeurs valides (#638).

## Contraintes non négociables
- Le document graphe reste la vérité ; le canevas reste remplaçable.
- Géométrie exacte d'abord : jamais un maillage comme vérité, jamais un aperçu présenté comme exact.
- Navigateur, sans installation. Aucun ralentissement accepté (#371).
- Rien n'est caché aux avancés : tout ce que fait l'interface simple se retrouve dans le graphe.

## Hors-jeu
- Construire l'interface (un atelier produit des pistes, des maquettes et des issues).
- Le noyau, le moteur de rendu (WebGPU), le modèle économique.

## Hypothèses de besoins à vérifier au fablab (proto-personas, pas des faits)
Voir `personas.md`.
