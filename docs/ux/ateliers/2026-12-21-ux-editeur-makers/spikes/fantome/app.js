// Spike S1 (#684, #636) : le joueur règle un vase jusqu'à ce qu'il recouvre le fantôme. La ressemblance est
// 1 - V(différence symétrique) / V(fantôme), calculée exactement pour deux solides de révolution de même axe :
// V(A Δ B) = ∫ π |rA(z)² - rB(z)²| dz. On gagne à 98 %. Les cibles sont fixes, pour que les deux joueurs aient les mêmes.
import * as THREE from 'three';

const PARAMS = [
  { k: 'height', name: 'Hauteur', min: 60, max: 200, step: 1, unit: 'mm' },
  { k: 'belly', name: 'Ventre', min: 20, max: 70, step: 1, unit: 'mm' },
  { k: 'neck', name: 'Col', min: 6, max: 40, step: 1, unit: 'mm' },
  { k: 'foot', name: 'Pied', min: 10, max: 60, step: 1, unit: 'mm' },
  { k: 'bellyY', name: 'Hauteur du ventre', min: 15, max: 150, step: 1, unit: 'mm' },
];
const START = { height: 120, belly: 40, neck: 14, foot: 28, bellyY: 50 };
const LEVELS = [
  { open: ['height'], target: { height: 168 }, hint: 'Le fantôme a une autre hauteur. Retrouve-la.' },
  { open: ['height', 'belly'], target: { height: 92, belly: 58 }, hint: 'Hauteur et ventre ont changé.' },
  { open: ['height', 'belly', 'neck', 'foot'], target: { height: 150, belly: 33, neck: 26, foot: 44 }, hint: 'Quatre réglages cachés. Commence par le plus gros.' },
  { open: ['height', 'belly', 'neck', 'foot', 'bellyY'], target: { height: 180, belly: 52, neck: 9, foot: 20, bellyY: 120 }, hint: 'Tous les réglages. Le ventre a monté.' },
];

// Le profil : deux Bézier cubiques, du pied au ventre puis du ventre au col (comme le prototype de l'atelier).
const bez = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
const profile = v => { const by = Math.min(v.bellyY, v.height - 10), pts = [];
  for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push([bez(v.foot, v.foot + 8, v.belly, v.belly, t), bez(0, by * 0.4, by * 0.7, by, t)]); }
  for (let i = 1; i <= 40; i++) { const t = i / 40; pts.push([bez(v.belly, v.belly, v.neck, v.neck, t), bez(by, by + (v.height - by) * 0.45, v.height * 0.82, v.height, t)]); }
  return pts; };
// Rayon à la hauteur z, par interpolation le long du profil (z croît le long des deux arcs) ; 0 au-dessus du col.
const radiusAt = (pts, z) => { if (z < 0 || z > pts.at(-1)[1]) return 0; for (let i = 1; i < pts.length; i++) { const a = pts.at(i - 1), b = pts.at(i);
  if (z <= b[1]) return b[1] === a[1] ? b[0] : a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]); } return 0; };
const likeness = (a, b) => { const pa = profile(a), pb = profile(b), top = Math.max(a.height, b.height), n = 600, dz = top / n; let diff = 0, vol = 0;
  for (let i = 0; i < n; i++) { const z = (i + 0.5) * dz, ra = radiusAt(pa, z), rb = radiusAt(pb, z); diff += Math.abs(ra * ra - rb * rb); vol += rb * rb; }
  return Math.max(0, 1 - diff / vol); };

// La scène : un tour lent, le fantôme en fil de fer lumineux, le vase du joueur en argile.
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new THREE.Scene(); scene.background = new THREE.Color('#1b1d2b');
const camera = new THREE.PerspectiveCamera(35, 1, 1, 2000);
scene.add(new THREE.HemisphereLight('#fff6e8', '#2a2440', 1.6));
const sun = new THREE.DirectionalLight('#ffffff', 2.2); sun.position.set(200, 300, 250); scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardMaterial({ color: '#2b2e40' })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
const group = new THREE.Group(); scene.add(group);
const clay = new THREE.MeshStandardMaterial({ color: '#d89a6a', roughness: 0.7, side: THREE.DoubleSide });
const ghostMat = new THREE.MeshBasicMaterial({ color: '#9fd8ff', wireframe: true, transparent: true, opacity: 0.45 });
let mine, ghost;
const lathe = (v, mat, seg = 72) => new THREE.Mesh(new THREE.LatheGeometry(profile(v).filter((_, i) => seg > 40 || i % 3 === 0).map(([r, z]) => new THREE.Vector2(r, z)), seg), mat);
const replace = (old, mesh) => { if (old) { group.remove(old); old.geometry.dispose(); } group.add(mesh); return mesh; };

let yaw = 0.6, dragging = null;
canvas.addEventListener('pointerdown', e => { dragging = e.clientX; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => { if (dragging == null) return; yaw += (e.clientX - dragging) * 0.01; dragging = e.clientX; });
canvas.addEventListener('pointerup', () => { dragging = null; });
const resize = () => { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
const frame = () => { if (dragging == null) yaw += 0.003; group.rotation.y = yaw; const d = 440;
  camera.position.set(Math.sin(0.2) * d * 0.3, 190, d); camera.lookAt(innerWidth > 700 ? 70 : 0, 95, 0); renderer.render(scene, camera); requestAnimationFrame(frame); };

// L'état du jeu : un niveau par joueur, un chrono de 10 minutes chacun, le temps de chaque niveau gagné.
const players = [0, 1].map(() => ({ level: 0, left: 600, times: [], v: { ...START } }));
let who = 0, won = false, last = performance.now();
const P = () => players.at(who);
const rows = document.getElementById('rows');
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const build = () => { const p = P(), L = LEVELS.at(p.level); won = false;
  document.getElementById('lvl').textContent = `Niveau ${p.level + 1} sur ${LEVELS.length}`; document.getElementById('hint').textContent = L.hint;
  ghost = replace(ghost, lathe({ ...START, ...L.target }, ghostMat, 32));
  rows.innerHTML = PARAMS.map(q => `<div class="row${L.open.includes(q.k) ? '' : ' locked'}"><label for="r-${q.k}"><span>${q.name}</span><span id="v-${q.k}"></span></label><input id="r-${q.k}" type="range" min="${q.min}" max="${q.max}" step="${q.step}" value="${p.v[q.k]}" ${L.open.includes(q.k) ? '' : 'disabled'}></div>`).join('');
  PARAMS.forEach(q => document.getElementById('r-' + q.k).addEventListener('input', e => { p.v[q.k] = +e.target.value; update(); }));
  update(); };
const update = () => { const p = P(), L = LEVELS.at(p.level); PARAMS.forEach(q => document.getElementById('v-' + q.k).textContent = p.v[q.k] + ' ' + q.unit);
  mine = replace(mine, lathe(p.v, clay)); const s = likeness(p.v, { ...START, ...L.target });
  document.getElementById('bar').style.width = (s * 100).toFixed(1) + '%'; document.getElementById('pct').textContent = (s * 100).toFixed(1).replace('.', ',') + ' %';
  clay.color.set(s >= 0.98 ? '#5fd39a' : '#d89a6a');
  if (s >= 0.98 && !won) win(); };
const win = () => { won = true; const p = P(); p.times.push(600 - p.left - p.times.reduce((a, b) => a + b, 0));
  const last = p.level === LEVELS.length - 1;
  document.getElementById('winT').textContent = last ? 'Tous les fantômes !' : 'Trouvé !';
  document.getElementById('winP').textContent = `Niveau ${p.level + 1} en ${fmt(p.times.at(-1))}.` + (last ? ` Temps total ${fmt(600 - p.left)}.` : '');
  document.getElementById('next').textContent = last ? 'Au tour de l\'autre joueur' : 'Niveau suivant';
  document.getElementById('win').classList.add('on'); board(); };
document.getElementById('next').addEventListener('click', () => { document.getElementById('win').classList.remove('on'); const p = P();
  if (p.level < LEVELS.length - 1) { p.level++; p.v = { ...START }; build(); } else switchTo(1 - who); });
const switchTo = i => { who = i; document.querySelectorAll('#who button').forEach(b => b.classList.toggle('on', +b.dataset.p === who)); build(); board(); };
document.querySelectorAll('#who button').forEach(b => b.addEventListener('click', () => switchTo(+b.dataset.p)));
const board = () => { document.getElementById('scores').innerHTML = players.map((p, i) => `<div>Joueur ${i + 1} : ${p.times.length} fantôme${p.times.length > 1 ? 's' : ''}${p.times.length ? ' en ' + fmt(p.times.reduce((a, b) => a + b, 0)) : ''}</div>`).join(''); };
setInterval(() => { const now = performance.now(), p = P(); if (!won && p.left > 0) p.left = Math.max(0, p.left - (now - last) / 1000); last = now;
  document.getElementById('clock').textContent = fmt(p.left); if (p.left === 0 && !won) { won = true; document.getElementById('winT').textContent = 'Temps écoulé';
    document.getElementById('winP').textContent = `${p.times.length} fantôme${p.times.length > 1 ? 's' : ''} trouvé${p.times.length > 1 ? 's' : ''}.`; document.getElementById('next').textContent = 'Au tour de l\'autre joueur'; p.level = LEVELS.length - 1; document.getElementById('win').classList.add('on'); } }, 250);
build(); board(); frame();
