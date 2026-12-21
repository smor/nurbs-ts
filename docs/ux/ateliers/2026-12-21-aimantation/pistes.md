# Pistes : l'aimantation (2026-12-21)

Définition : aimanter, c'est proposer pendant le geste la relation exacte la plus probable, puis la poser au lâcher comme un lien visible, nommé et détachable. Rien n'est soudé : le lien est une relation, jamais un sommet déplacé (AGENTS.md interdit de souder pour cacher un trou).

## Grammaire de l'aimant (demande de Stéphane)
Un aimant = une **forme** × une **force**.
- Forme : **point** (on y tombe : centre, coin, axe), **courbe** (on glisse le long : arête, cercle, profil), **surface** (on glisse partout dessus : face plane ou courbe, « Velcro »).
- Force : la **portée** (rayon du halo) et la **tenue** (effort pour décoller). Faible, moyen, fort ; s'il y a plusieurs aimants à portée, le plus fort pondéré par la distance gagne, un seul à la fois.
- Côté noyau : point = coincident/concentric, courbe = on (curve), surface = on étendu aux surfaces (à créer en 3D).

## Briques communes
- B1. Le lien 3D durable entre pièces (posé sur, centré sur, aligné) : n'existe pas, `docs/research/joints-proposal.md` dit « Nothing here is implemented » (#152). Presque toutes les pistes 3D en dépendent.
- B2. En croquis, l'aimant pose les contraintes déjà connues du solveur (`packages/sketch/src/Document.ts:96`), et Diagnose dit ce qui reste libre. Disponible aujourd'hui.
- B3. Une règle « une cible à la fois », avec sa portée et sa tenue par aimant.
- B4. Le `snap(v, step, origin)` de `editor/controls/math.ts:66` reste la grille fine (Alt), sous les aimants.

## Les 20 pistes (ordre de l'évaluateur) et leur premier pas testable
1. Le croquis se fige (17) : tracer un rectangle à main levée près des axes pose 4 contraintes ; test : Diagnose ne signale plus aucun degré de liberté hors cotes.
2. Liens qui suivent (13) : agrandir la boîte du dessous de 20 mm ; test : le couvercle reste centré, écart 0 à 1e-9 (dépend de B1).
3. La trace de l'aimant (12, 14) : chaque prise laisse une pastille nommée ; test : poser puis tirer la pastille rend le modèle identique à l'avant.
4. Points chauds (19) : centre, milieux, coins, axe en survol ; test : sur une boîte, 1 + 12 + 8 cibles exactes, coordonnées vérifiées.
5. Aimant machine (31) : coucher sur la plus grande face plane ; test : sur le porte-clés, la face en bas est celle d'aire maximale (MassProperties).
6. Lignes d'alignement (7) : pointillés seulement près du doigt ; test : jamais plus de 2 lignes à l'écran.
7. Symétrie (22) : le plan médian attire ; test : la pièce lâchée a son centre à 0 du plan.
8. Lien orphelin (15) : la face disparaît, la pastille grise demande ; test : supprimer la face ne casse pas le modèle, il garde la dernière position.
9. Accroches de la vitrine (27) : points d'emboîtement visibles ; test : chaque pièce de la vitrine déclare au moins une accroche.
10. Ombre aimantée (10) : l'ombre se cale avant la pièce ; test : position de l'ombre = position finale au lâcher.
11. Répétition (23) : la 3e copie en fantôme au même pas ; test : pas identique à 1e-9.
12. Bulle d'attraction (2) : le halo montre la portée ; test : prise si et seulement si le doigt est dans le halo.
13. Velcro (39), carte surprise : une surface qui accroche partout ; test : la pièce reste sur la face (distance 0, Clearance) en glissant.
14. Détrompeur (38), carte surprise : ne s'emboîte que dans le bon sens ; test : l'autre sens n'est jamais proposé.
15. Défi tour (28) : une pièce non accrochée clignote ; test : une pièce à 0,5 mm de tout appui est signalée.
16. Ressort visible (3) : on tire pour arracher ; test : la tenue s'arrache au-delà du seuil réglé, jamais avant.
17. Aimant matière (32) : encoche = épaisseur mesurée (#692) ; test : largeur = épaisseur + jeu, au centième.
18. Une cible à la fois (18) : un doigt immobile passe à la suivante ; test : une seule cible allumée à tout instant.
19. Plan de travail aimanté (25) : la grille se pose sur la face visée ; test : la grille est dans le plan de la face, normale identique.
20. Cadenas ouvert (30) : poser au dixième sans aimant ; test : aucune pastille créée, cotes au 0,1 mm.

## Filtre de sortie
Retenues parce qu'elles retirent : la grille seule devient une option (Alt, cadenas), les contraintes à poser à la main disparaissent du croquis (1), et le recalage à la main après chaque modification disparaît (2, 8).

## Spikes fun
- S1. « Velcro, 10 minutes » (carte surprise, couture) : une page où l'on glisse une pastille sur une surface courbe ; défi : la poser sur la bosse la plus haute sans qu'elle ne décolle.
- S2. « Mélodie d'assemblage » (carte surprise, musique) : chaque prise joue une note selon la forme (point grave, courbe médium, surface aiguë) ; défi : monter la tour en jouant une gamme.
