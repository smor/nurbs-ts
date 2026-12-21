// Spike S2 (#684) : quatre pistes de huit pas règlent pied, ventre, col et hauteur d'un vase tourné. La forme glisse d'un pas
// au suivant en rythme ; chaque pas joue un accord dont les notes viennent des valeurs (gamme pentatonique). « Figer » garde
// la forme du moment comme une graine : une vignette et ses réglages, à copier dans un document du tour de potier.
import * as THREE from 'three';

const TRACKS = [
  { k: 'foot', name: 'Pied', lo: 14, hi: 50, colour: '--c0' },
  { k: 'belly', name: 'Ventre', lo: 24, hi: 68, colour: '--c1' },
  { k: 'neck', name: 'Col', lo: 6, hi: 34, colour: '--c2' },
  { k: 'height', name: 'Hauteur', lo: 70, hi: 190, colour: '--c3' },
];
const LEVELS = 5, STEPS = 8;
// Un motif de départ qui danse déjà (valeurs de 0 à 4).
const grid = [[2, 2, 3, 3, 2, 1, 1, 2], [2, 4, 2, 3, 1, 4, 2, 3], [1, 1, 2, 3, 2, 1, 0, 1], [2, 3, 4, 3, 2, 1, 2, 3]];
const value = (t, l) => TRACKS.at(t).lo + (TRACKS.at(t).hi - TRACKS.at(t).lo) * l / (LEVELS - 1);
const shapeAt = pos => { const i = Math.floor(pos) % STEPS, j = (i + 1) % STEPS, f = pos - Math.floor(pos), e = f * f * (3 - 2 * f), v = {};
  TRACKS.forEach((tr, t) => { v[tr.k] = Math.round(value(t, grid.at(t).at(i)) * (1 - e) + value(t, grid.at(t).at(j)) * e); }); v.bellyY = Math.round(v.height * 0.4); return v; };

const bez = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
const profile = v => { const by = v.bellyY, pts = [];
  for (let i = 0; i <= 30; i++) { const t = i / 30; pts.push(new THREE.Vector2(bez(v.foot, v.foot + 8, v.belly, v.belly, t), bez(0, by * 0.4, by * 0.7, by, t))); }
  for (let i = 1; i <= 30; i++) { const t = i / 30; pts.push(new THREE.Vector2(bez(v.belly, v.belly, v.neck, v.neck, t), bez(by, by + (v.height - by) * 0.45, v.height * 0.82, v.height, t))); }
  return pts; };

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new THREE.Scene(); scene.background = new THREE.Color('#fff5e6');
const camera = new THREE.PerspectiveCamera(32, 1, 1, 2000);
scene.add(new THREE.HemisphereLight('#ffffff', '#e8c9a8', 1.8));
const sun = new THREE.DirectionalLight('#ffffff', 2.4); sun.position.set(-200, 300, 250); scene.add(sun);
const disc = new THREE.Mesh(new THREE.CylinderGeometry(110, 110, 10, 64), new THREE.MeshStandardMaterial({ color: '#e7d3bd' })); disc.position.y = -5; scene.add(disc);
const mat = new THREE.MeshStandardMaterial({ color: '#ff5d8f', roughness: 0.35, metalness: 0.05, side: THREE.DoubleSide });
let mesh = null;
const draw = v => { const g = new THREE.LatheGeometry(profile(v), 64); if (mesh) { mesh.geometry.dispose(); mesh.geometry = g; } else { mesh = new THREE.Mesh(g, mat); scene.add(mesh); } };

let yaw = 0, drag = null;
canvas.addEventListener('pointerdown', e => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => { if (drag == null) return; yaw += (e.clientX - drag) * 0.01; drag = e.clientX; });
canvas.addEventListener('pointerup', () => { drag = null; });
const resize = () => { const r = canvas.parentElement.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); };
new ResizeObserver(resize).observe(canvas.parentElement);

// Le séquenceur.
const seq = document.getElementById('seq');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const render = () => { seq.innerHTML = TRACKS.map((tr, t) => `<span class="name">${tr.name}</span>` + grid.at(t).map((l, s) =>
  `<button class="cell" data-t="${t}" data-s="${s}" aria-label="${tr.name}, pas ${s + 1}, niveau ${l + 1}"><i style="height:${20 + l * 20}%;background:var(${tr.colour})"></i></button>`).join('')).join('');
  seq.querySelectorAll('.cell').forEach(c => c.addEventListener('click', () => { const t = +c.dataset.t, s = +c.dataset.s; grid.at(t)[s] = (grid.at(t).at(s) + 1) % LEVELS; render(); if (!playing) draw(shapeAt(s)); })); };
render();

// Le son : un accord court par pas, une note par piste, sur une gamme pentatonique ; seulement après un clic.
let audio = null; const PENTA = [0, 2, 4, 7, 9];
const note = (t, l, at) => { const o = audio.createOscillator(), g = audio.createGain(), base = [110, 220, 330, 440].at(t), semi = PENTA.at(l) + 12 * (t === 3 ? 1 : 0);
  o.type = t === 0 ? 'triangle' : 'sine'; o.frequency.value = base * 2 ** (semi / 12); g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(t === 0 ? 0.25 : 0.12, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.28); o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.3); };
let playing = false, pos = 0, lastT = performance.now(), lastStep = -1, bpm = 96;
document.getElementById('tempo').addEventListener('input', e => { bpm = +e.target.value; document.getElementById('bpm').textContent = bpm; });
document.getElementById('play').addEventListener('click', e => { playing = !playing; e.target.textContent = playing ? '❚❚ Pause' : '▶ Jouer';
  if (playing && !audio) { try { audio = new AudioContext(); } catch { audio = null; } } if (audio && audio.state === 'suspended') audio.resume(); lastT = performance.now(); });

// Figer : une vignette du rendu et les réglages.
const seeds = []; const seedsEl = document.getElementById('seeds'), jsonEl = document.getElementById('json'), copyEl = document.getElementById('copy');
document.getElementById('freeze').addEventListener('click', () => { const v = shapeAt(pos); renderer.render(scene, camera);
  seeds.push({ v, img: canvas.toDataURL('image/jpeg', 0.7) }); show(seeds.length - 1); });
const show = i => { seedsEl.innerHTML = seeds.map((s, j) => `<button class="seed${j === i ? ' on' : ''}" data-i="${j}" aria-label="graine ${j + 1}"><img alt="" src="${s.img}"></button>`).join('');
  seedsEl.querySelectorAll('.seed').forEach(b => b.addEventListener('click', () => show(+b.dataset.i)));
  const s = seeds.at(i); jsonEl.hidden = false; copyEl.hidden = false; jsonEl.textContent = JSON.stringify({ graine: i + 1, ...s.v, unite: 'mm' }, null, 1); };
copyEl.addEventListener('click', () => navigator.clipboard.writeText(jsonEl.textContent).then(() => copyEl.textContent = 'Copié', () => copyEl.textContent = 'Copie refusée'));

const frame = now => { const dt = (now - lastT) / 1000; lastT = now;
  if (playing) { pos = (pos + dt * bpm / 60 * 2) % STEPS; const step = Math.floor(pos);
    if (step !== lastStep) { lastStep = step; seq.querySelectorAll('.cell').forEach(c => c.classList.toggle('now', +c.dataset.s === step));
      if (audio) TRACKS.forEach((_, t) => note(t, grid.at(t).at(step), audio.currentTime + 0.01)); } }
  draw(shapeAt(pos)); if (drag == null) yaw += dt * (playing ? 0.8 : 0.25); mesh.rotation.y = yaw; const sc = playing ? 1 + 0.03 * Math.sin(pos * Math.PI) : 1; mesh.scale.set(1, sc, 1);
  camera.position.set(0, 170, 560); camera.lookAt(0, 90, 0); renderer.render(scene, camera); requestAnimationFrame(frame); };
resize(); draw(shapeAt(0)); requestAnimationFrame(frame);
