# Ateliers UX de l'éditeur (makers et enfants de 11 à 14 ans)

Les travaux de conception du 2026-12-21. Ce sont des maquettes, des animations, des idées et des pistes : rien ici ne fait
partie de l'éditeur, et rien n'est construit à partir de ce dossier sans une issue `ready-for-agent`. Chaque page HTML
s'ouvre seule dans un navigateur, sans serveur ni noyau (sauf les deux spikes, voir plus bas).

Ce dossier sert de point de départ aux spikes : on copie une page ou ses sources dans `play/`, et on la branche sur le
vrai noyau au lieu de tout redessiner.

## 1. Atelier UX : repenser l'éditeur pour les makers

Dossier [2026-12-21-ux-editeur-makers/](2026-12-21-ux-editeur-makers/) ; récap #684, pistes #685, #686, #687, #689.

- `document.md` : le document de l'atelier, exporté (les images sont dans `captures/`, `wireframes/` et `prototype/`).
- `cadrage.md`, `personas.md`, `guide-entretien.md`, `benchmark.md`, `idees.md` (105 idées), `notes.md`, `pistes.md`.
- `captures/` : l'éditeur tel qu'il était sur main 5feed14 ; `timing.txt` et les sondes `*.cjs` : les mesures de l'état
  des lieux.
- `wireframes/` : les 6 wireframes des étages Imaginer, Fabriquer, Programmer.
- `prototype/index.html` : le prototype cliquable des écrans E1 et E2.
- `gestes-ateliers/` : les 9 gestes et 6 ateliers (`canvas/`, une page par écran), `gestes-anim.html` (13 gestes
  animés, mode atelier et mode enfant), `remonter-le-temps.html` (historique navigable et vue éclatée).
- `spikes/fantome/` et `spikes/danse/` : les deux spikes en three.js. Leur dossier `vendor/` n'est pas versionné (4 Mo) :
  pour les ouvrir, copier `node_modules/three/build/three.module.js` et `three.core.js` (three 0.187, la version du
  dépôt) dans `spikes/<nom>/vendor/`.

## 2. Atelier « d'autres idées du même genre »

Dossier [2026-12-21-triz-idees-du-meme-genre/](2026-12-21-triz-idees-du-meme-genre/) ; récap #700.

- `vingt-idees.html` : les 20 premières idées animées ; `vingt-autres.html` : les 20 suivantes (61-80).
- `document.md`, `cadrage.md`, `idees.md` (80 idées), `notes.md` (critères et notes de l'évaluateur), `pistes.md`.

## 3. Atelier « l'aimantation »

Dossier [2026-12-21-aimantation/](2026-12-21-aimantation/) ; récap #701.

- `aimant.html` : la grammaire de l'aimant (point, courbe, surface, et sa force), puis 20 idées animées.
- `document.md`, `cadrage.md`, `idees.md` (40 idées), `notes.md`, `pistes.md`.

## Sources des pages animées

[sources-pages/](sources-pages/) : les morceaux à partir desquels les pages sont assemblées, à réutiliser pour un
spike.

- `vingt/base.js` : le moteur isométrique en SVG (projection, prismes, révolutions, tapis de découpe gradué, doigt,
  pastilles, icônes) ; `scenes.js`, `sc2.js`, `sc3.js` : les scènes ; `cards*.js` : les cartes ; `index.html`,
  `autres.html`, `aimant.html` : les trois pages.
- `temps/` : le moteur et l'application de « remonter le temps ».
- `gestes-anim/index.html` : la page des gestes animés.

Chaque page expose `window.__ids` et `window.__at(id, t)` pour dessiner une carte à un instant donné (captures, tests).

## Les mêmes pages sur claude.ai

| Page | Lien |
|---|---|
| Document de l'atelier UX | https://claude.ai/artifact/CPw8vgDu4CjFKQrwjtbxNB |
| Prototype E1 et E2 | https://claude.ai/artifact/KcUadWd3kfrd16bi7rStYn |
| Spike fantôme | https://claude.ai/artifact/VFHfj6RbAc5M1hYNqBDcNX |
| Spike forme qui danse | https://claude.ai/artifact/Ct6ZYj36Po6p5FWHQXq5Nz |
| Gestes et ateliers (canvas) | https://claude.ai/artifact/Xb9VWeSsfT52UZEoLs8Gxf |
| Gestes animés | https://claude.ai/artifact/CNwqtPNxTRx8E2LUeMafyL |
| Remonter le temps, exploser | https://claude.ai/artifact/8z1srYGu9HSAntSSE35MiN |
| Document « idées du même genre » | https://claude.ai/artifact/3QVRZ99WKd5axe8zeKHf5q |
| Vingt idées animées | https://claude.ai/artifact/GVHC9UAkWfuW22hMbMVM2P |
| Vingt autres idées animées | https://claude.ai/artifact/Xpe7YbswQnR7BF2B4Fx1Gx |
| Document « l'aimantation » | https://claude.ai/artifact/EL3UL2ufag325hiMYXNc8J |
| L'aimantation en vingt animations | https://claude.ai/artifact/Xoywezpoqd7W1eZr7FABf3 |

Ces liens ne s'ouvrent que pour le propriétaire du dépôt ; les fichiers de ce dossier font foi.
