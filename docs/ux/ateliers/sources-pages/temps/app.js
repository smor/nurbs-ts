const C30 = Math.cos(Math.PI / 6);
const FAM = { taille: '#ffc43d', plus: '#1fb5a8', moins: '#ff6b5b', doux: '#9b7bff', asm: '#3a7bff', tour: '#ff9a3d', poser: '#cfc8ff' };
const IC = {
  etirer: '<rect x="3" y="8" width="10" height="8" rx="1.5"/><path d="M13 12h8M18 9l3 3-3 3"/>',
  agrandir: '<rect x="4" y="10" width="8" height="8" rx="1.5"/><path d="M10 6h8v8M14 10l4-4"/>',
  reduire: '<rect x="4" y="4" width="14" height="14" rx="2" stroke-dasharray="2 3"/><rect x="4" y="11" width="7" height="7" rx="1.5"/>',
  cloner: '<rect x="3" y="7" width="9" height="9" rx="1.5"/><rect x="12" y="7" width="9" height="9" rx="1.5" stroke-dasharray="2 2.5"/>',
  scier: '<path d="M4 20L18 6"/><path d="M8 20l2-2 1 2 2-2 1 2 2-2"/><rect x="15" y="3" width="6" height="5" rx="1.5" transform="rotate(45 18 5.5)"/>',
  pousser: '<path d="M3 18h18"/><rect x="8" y="10" width="8" height="8"/><path d="M12 9V3M9 6l3-3 3 3"/>',
  arrondir: '<path d="M4 20V12a8 8 0 0 1 8-8h8"/><path d="M8 20v-6"/>',
  chanfrein: '<path d="M4 20V10l6-6h10"/><path d="M4 10h6V4" stroke-dasharray="2 2"/>',
  percer: '<path d="M12 3v10"/><path d="M9 3h6"/><path d="M10 13l2 4 2-4"/><ellipse cx="12" cy="20" rx="6" ry="2"/>',
  assembler: '<rect x="3" y="15" width="18" height="5" rx="1"/><rect x="9" y="4" width="6" height="9" rx="1"/><path d="M12 13v2"/>',
  tour: '<path d="M12 2v20" stroke-dasharray="2 2.5"/><path d="M12 20h5c-1-4 3-6 2-10-1-3-3-4-2-7h-5"/><path d="M5 9a7 3 0 0 0 4 3"/>',
  symetrie: '<path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M10 6H4l2 12h4z"/><path d="M14 6h6l-2 12h-4z" opacity=".55"/>',
  evider: '<path d="M4 8v11h16V8"/><path d="M7 8v8h10V8"/><path d="M4 8h3M17 8h3"/>'
};
IC.lock = '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>';
IC.plaque = '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>';
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const shade = (h, k) => { const [r, g, b] = hex(h); const f = (c) => Math.max(0, Math.min(255, Math.round(k > 1 ? c + (255 - c) * (k - 1) : c * k))); return `rgb(${f(r)},${f(g)},${f(b)})`; };
const ease = (x) => x < 0 ? 0 : x > 1 ? 1 : x < .5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
const cl = (x) => x < 0 ? 0 : x > 1 ? 1 : x;

const view = { s: 2.15, cx: 150, cy: 118 };
const P = (p) => [view.cx + (p[0] - p[1]) * C30 * view.s, view.cy + (p[0] + p[1]) * .5 * view.s - p[2] * view.s];
const pts = (a) => a.map((p) => P(p).map((v) => v.toFixed(1)).join(',')).join(' ');
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// Une face : liste de points 3D, couleur ; normale calculée, ombrage selon la normale
const face = (p, col, o = {}) => {
  const n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
  const c = p.reduce((s, q) => [s[0] + q[0], s[1] + q[1], s[2] + q[2]], [0, 0, 0]).map((v) => v / p.length);
  return { p, col, n, d: c[0] + c[1] + c[2] * 1.0, ...o };
};
const lit = (f) => {
  const vis = f.n[0] + f.n[1] + f.n[2];
  let k = .72 + .2 * f.n[1] + .08 * f.n[0] + .3 * f.n[2];
  if (vis < 0) k = .45;
  return shade(f.col, k);
};
// Prisme : polygone 2D (sens trigo vu du dessus), entre z0 et z1
const prism = (poly, z0, z1, col, o = {}) => {
  let a = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  const pl = a < 0 ? poly.slice().reverse() : poly;
  const F = [face(pl.map((p) => [p[0], p[1], z1]), col, o)];
  for (let i = 0; i < pl.length; i++) {
    const p = pl[i], q = pl[(i + 1) % pl.length];
    const f = face([[p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1]], col, o);
    if (f.n[0] + f.n[1] + f.n[2] > 0.001) F.push(f);
  }
  return F;
};
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const box = (x0, y0, z0, x1, y1, z1, col, o) => prism(rect(x0, y0, x1, y1), z0, z1, col, o);
const rrect = (x0, y0, x1, y1, r, n = 6, cham = false) => {
  if (r < .01) return rect(x0, y0, x1, y1);
  const c = [[x1 - r, y0 + r, -Math.PI / 2], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, Math.PI / 2], [x0 + r, y0 + r, Math.PI]];
  const out = [];
  for (const [cx, cy, a0] of c) { const m = cham ? 1 : n; for (let i = 0; i <= m; i++) { const a = a0 + (Math.PI / 2) * (i / m); out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } }
  return out;
};
const ell = (cx, cy, z, r, n = 28, a0 = 0, a1 = Math.PI * 2) => { const o = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; o.push([cx + r * Math.cos(a), cy + r * Math.sin(a), z]); } return o; };

// Tapis de découpe sous chaque scène
const mat = () => {
  let s = `<polygon points="${pts([[-25, -22, 0], [85, -22, 0], [85, 55, 0], [-25, 55, 0]])}" fill="#2f6b4f"/>`;
  for (let x = -20; x <= 80; x += 10) s += `<polyline points="${pts([[x, -22, 0], [x, 55, 0]])}" stroke="#bfe3cf" stroke-width="${x % 50 === 0 ? 1.4 : .6}" opacity=".7" fill="none"/>`;
  for (let y = -20; y <= 50; y += 10) s += `<polyline points="${pts([[-25, y, 0], [85, y, 0]])}" stroke="#bfe3cf" stroke-width="${y % 50 === 0 ? 1.4 : .6}" opacity=".7" fill="none"/>`;
  return s;
};
const finger = (p, on) => { const [x, y] = P(p); return `<circle cx="${x}" cy="${y + 2}" r="11" fill="#0003"/><circle cx="${x}" cy="${y}" r="10" fill="#fff" stroke="#24215e" stroke-width="2.5"/>${on ? `<circle cx="${x}" cy="${y}" r="16" fill="none" stroke="#fff" stroke-width="2" opacity=".8"/>` : ''}`; };
const handle = (p, col) => { const [x, y] = P(p); return `<circle cx="${x}" cy="${y}" r="7" fill="${col}" stroke="#fff" stroke-width="2.5"/>`; };
const pill = (x, y, txt, col = '#24215e') => { const w = txt.length * 7.2 + 16; return `<rect x="${x - w / 2}" y="${y - 12}" width="${w}" height="24" rx="12" fill="${col}"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="13" font-weight="800" fill="#fff" font-family="Nunito, sans-serif">${txt}</text>`; };
const ghost = (x0, y0, z0, x1, y1, z1) => {
  const e = [[[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1], [x0, y1, z1]], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], [[x0, y1, z0], [x0, y1, z1]], [[x1, y1, z0], [x1, y1, z1]], [[x1, y0, z0], [x1, y0, z1]]];
  return e.map((l) => `<polyline points="${pts(l)}" fill="none" stroke="#24215e" stroke-width="1.6" stroke-dasharray="4 4" opacity=".55"/>`).join('');
};


const W = (a, k) => document.body.dataset.mode === 'enfant' ? k : a;
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (T, a, b) => cl((T - a) / (b - a));
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const txt = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-family="Nunito, sans-serif" font-size="${o.fs || 14}" font-weight="${o.fw || 700}" fill="${o.fill || '#1d1b3a'}" text-anchor="${o.a || 'start'}"${o.op != null ? ` opacity="${o.op}"` : ''}>${esc(t)}</text>`;
const icon = (id, x, y, sz, stroke = '#24215e') => `<svg x="${x - sz / 2}" y="${y - sz / 2}" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${IC[id]}</svg>`;
const fingerXY = (x, y, on) => `<circle cx="${x}" cy="${y + 2}" r="11" fill="#0003"/><circle cx="${x}" cy="${y}" r="10" fill="#fff" stroke="#24215e" stroke-width="2.5"/>${on ? `<circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#24215e" stroke-width="2" opacity=".5"/>` : ''}`;
const btn = (x, y, w, label, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="34" rx="17" fill="${o.fill || '#24215e'}" stroke="${o.stroke || 'none'}" stroke-width="2"/>${txt(x + w / 2, y + 22, label, { a: 'middle', fs: 14, fw: 800, fill: o.ink || '#fff' })}`;

// Tapis gradué
const matR = (x0, y0, x1, y1, st = 10) => {
  let s = `<polygon points="${pts([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]])}" fill="#2f6b4f"/>`;
  for (let x = Math.ceil(x0 / st) * st; x <= x1; x += st) s += `<polyline points="${pts([[x, y0, 0], [x, y1, 0]])}" stroke="#bfe3cf" stroke-width="${x % 50 === 0 ? 1.4 : .6}" opacity=".7" fill="none"/>`;
  for (let y = Math.ceil(y0 / st) * st; y <= y1; y += st) s += `<polyline points="${pts([[x0, y, 0], [x1, y, 0]])}" stroke="#bfe3cf" stroke-width="${y % 50 === 0 ? 1.4 : .6}" opacity=".7" fill="none"/>`;
  return s;
};
// Un objet = des faces triées entre elles ; les objets sont peints dans l'ordre donné
const paint = (F, o = {}) => F.slice().sort((a, b) => a.d - b.d).map((q) => `<polygon points="${pts(q.p)}" fill="${lit(q)}" stroke="${o.stroke || (q.st ? lit(q) : '#24215e')}" stroke-width="${o.sw || (q.st ? .6 : 1.2)}" stroke-linejoin="round"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}${(o.op ?? q.op) != null ? ` fill-opacity="${(o.op ?? q.op).toFixed(2)}"` : ''}/>`).join('');
// Cylindre couché selon y (perchoir, mèche)
const cylY = (cx, cz, r, y0, y1, col, n = 20) => {
  const F = [];
  for (let i = 0; i < n; i++) {
    const a0 = Math.PI * 2 * i / n, a1 = Math.PI * 2 * (i + 1) / n;
    const q = [[cx + r * Math.cos(a0), y0, cz + r * Math.sin(a0)], [cx + r * Math.cos(a1), y0, cz + r * Math.sin(a1)], [cx + r * Math.cos(a1), y1, cz + r * Math.sin(a1)], [cx + r * Math.cos(a0), y1, cz + r * Math.sin(a0)]];
    let f = face(q, col); const am = (a0 + a1) / 2; const out = [Math.cos(am), 0, Math.sin(am)];
    if (f.n[0] * out[0] + f.n[2] * out[2] < 0) f = face(q.slice().reverse(), col);
    if (f.n[0] + f.n[1] + f.n[2] > 0) F.push(f);
  }
  let cap = face(Array.from({ length: n }, (_, i) => [cx + r * Math.cos(Math.PI * 2 * i / n), y1, cz + r * Math.sin(Math.PI * 2 * i / n)]), col);
  if (cap.n[1] < 0) cap = face(cap.p.slice().reverse(), col);
  F.push({ ...cap, d: cap.d + 50 });
  return F;
};

/* ---------- Le porte-clés : une recette de cinq étapes ---------- */
const STEPS = [
  { ic: 'plaque', fam: 'poser', a: 'Plaque', k: 'Plaque', v: '60 × 30 × 4 mm' },
  { ic: 'arrondir', fam: 'doux', a: 'Arrondir', k: 'Adoucir', v: 'rayon 6 mm' },
  { ic: 'percer', fam: 'moins', a: 'Percer', k: 'Faire un trou', v: 'Ø 5 mm' },
  { ic: 'pousser', fam: 'plus', a: 'Relief', k: 'Relief', v: '+ 3 mm' },
  { ic: 'chanfrein', fam: 'moins', a: 'Chanfreiner', k: 'Couper les coins', v: '2 mm' },
];
const COL = '#ffc43d', REL = '#1fb5a8';
// p dans [0,5] : la tête de lecture ; st : les cotes (longueur, relief)
const keyring = (p, st = {}) => {
  const L = st.L ?? 60, rx0 = st.rx0 ?? 18, rx1 = st.rx1 ?? 54;
  const k0 = ease(cl(p)), k1 = ease(cl(p - 1)), k2 = ease(cl(p - 2)), k3 = ease(cl(p - 3)), k4 = ease(cl(p - 4));
  let s = '';
  if (k0 <= 0) return s;
  const z = 4 * k0;
  s += paint(prism(rrect(0, 0, L, 30, 6 * k1), 0, Math.max(z, .05), COL));
  if (k2 > 0) { const r = 2.5 * k2; s += `<polygon points="${pts(ell(8, 15, z, r))}" fill="#1d1b3a"/>`; }
  if (k3 > 0) {
    const bad = rx1 > L; const c = bad ? '#ff6b5b' : (st.relCol || REL);
    s += paint(prism(rrect(rx0, 8, rx1, 22, 3 * k4, 1, true), z, z + 3 * k3, c), bad ? { stroke: '#7a1408', sw: 1.6 } : {});
    if (bad) { const a = P([L, 8, z + 3]), b = P([L, 22, z + 3]); s += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#fff" stroke-width="2.5" stroke-dasharray="4 3"/>`; }
  }
  return s;
};
// Le ruban du temps, en bas de la scène
const ribbon = (p, o = {}) => {
  const X0 = o.x0 ?? 70, gap = o.gap ?? 104, y = o.y ?? 306, badge = o.badge || [];
  let s = `<rect x="${X0 - 46}" y="${y - 30}" width="${gap * 4 + 92}" height="60" rx="30" fill="#24215e"/>`;
  s += `<line x1="${X0}" y1="${y}" x2="${X0 + gap * 4}" y2="${y}" stroke="#ffffff40" stroke-width="3"/>`;
  const ph = X0 + cl((p - .5) / 4) * gap * 4;
  s += `<line x1="${X0}" y1="${y}" x2="${ph}" y2="${y}" stroke="#ffc43d" stroke-width="3"/>`;
  STEPS.forEach((t, i) => {
    const x = X0 + i * gap, on = p > i + .02, cur = p > i && p <= i + 1.001;
    s += `<rect x="${x - 19}" y="${y - 19}" width="38" height="38" rx="11" fill="${on ? FAM[t.fam] : '#3b3878'}" stroke="${cur ? '#fff' : 'none'}" stroke-width="3"/>`;
    s += icon(t.ic, x, y, 24, on ? '#24215e' : '#8d89c7');
    s += txt(x, y + 46, W(t.a, t.k), { a: 'middle', fs: 13, fw: cur ? 900 : 700, fill: 'currentColor', op: on ? 1 : .55 });
    const b = badge[i];
    if (b === 'ok') s += `<circle cx="${x + 17}" cy="${y - 17}" r="9" fill="#2bb673" stroke="#fff" stroke-width="2"/><path d="M${x + 13} ${y - 17} l3 3 l5 -6" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    if (b === 'warn') s += `<circle cx="${x + 17}" cy="${y - 17}" r="9" fill="#ff9a3d" stroke="#fff" stroke-width="2"/>${txt(x + 17, y - 12, '!', { a: 'middle', fs: 14, fw: 900, fill: '#fff' })}`;
  });
  s += `<path d="M${ph - 8} ${y - 40} h16 l-8 10z" fill="#ffc43d"/><line x1="${ph}" y1="${y - 30}" x2="${ph}" y2="${y + 30}" stroke="#ffc43d" stroke-width="2"/>`;
  return { s, ph, y };
};
const stepAt = (p) => Math.min(4, Math.max(0, Math.ceil(p) - 1));

/* Scène 1 : regarder comment c'est fait (lecture seule) */
const scene1 = (T) => {
  view.s = 4.1; view.cx = 250; view.cy = 96;
  let p, fx = null, fy = null, press = false;
  if (T < 6.5) p = 5 * seg(T, .3, 6.2);
  else if (T < 8.3) p = lerp(5, 1.6, ease(seg(T, 6.7, 8.1)));
  else p = 1.6;
  const rb = ribbon(p);
  let s = matR(-12, -10, 82, 44) + keyring(p);
  if (T > 6.5 && T < 8.4) { fx = rb.ph; fy = rb.y - 2; press = true; }
  const k = stepAt(p), t = STEPS[k];
  s += `<rect x="22" y="18" width="156" height="30" rx="15" fill="#ece9ff"/>${icon('lock', 40, 33, 16)}`;
  s += txt(54, 38, W('Lecture seule', 'Je regarde'), { fs: 14, fw: 800, fill: '#24215e' });
  s += `<rect x="404" y="18" width="214" height="62" rx="14" fill="#fff" stroke="#e6e1d6"/>`;
  s += txt(418, 42, `${W('Étape', 'Étape')} ${k + 1} / 5 · ${W(t.a, t.k)}`, { fs: 15, fw: 900 });
  s += txt(418, 64, t.v, { fs: 14, fw: 600, fill: '#55526e' });
  const copyOn = T > 8.6 && T < 10.6;
  s += btn(470, 200, 148, W('Faire ma copie', 'Faire ma copie'), { fill: copyOn ? '#ffc43d' : '#fff', stroke: '#24215e', ink: '#24215e' });
  if (T > 8.4 && T < 10.6) { const k2 = ease(seg(T, 8.4, 8.9)); fx = lerp(rb.ph, 544, k2); fy = lerp(rb.y, 217, k2); press = T > 8.9; }
  if (T > 9 && T < 10.8) s += txt(544, 254, W('une copie modifiable', 'ta version à toi'), { a: 'middle', fs: 13, fw: 700, fill: '#55526e' });
  s += rb.s;
  if (fx != null) s += fingerXY(fx, fy, press);
  return s;
};

/* Scène 2 : modifier une étape du passé, puis rejouer et vérifier */
const scene2 = (T) => {
  view.s = 4.1; view.cx = 250; view.cy = 96;
  let p = 5, L = 60, rx0 = 18, rx1 = 54, badge = [], fx = null, fy = null, press = false, panel = '', ok = false;
  if (T < 2.4) p = lerp(5, .9, ease(seg(T, .8, 2.3)));
  else if (T < 4.6) { p = .9; L = lerp(60, 42, ease(seg(T, 2.7, 4.3))); }
  else { L = 42; }
  if (T >= 4.6) {
    if (T < 5.2) p = .9;
    else if (T < 7.4) p = lerp(.9, 4, ease(seg(T, 5.2, 7.2)));
    else if (T < 9.4) p = 4;
    else p = lerp(4, 5, ease(seg(T, 9.4, 10.2)));
    if (T > 9.0) { const k = ease(seg(T, 9.0, 9.4)); rx0 = lerp(18, 16, k); rx1 = lerp(54, 38, k); }
    badge = [p > 1.4 ? 'ok' : '', p > 2.4 ? 'ok' : '', p > 3.4 ? 'ok' : '', p > 3.9 ? (T > 9.2 ? 'ok' : 'warn') : '', p > 4.9 ? 'ok' : ''];
    badge[0] = 'ok';
  }
  const rb = ribbon(p, { badge });
  let s = matR(-12, -10, 82, 44);
  if (T > 2.6 && T < 7.5) s += ghost(0, 0, 0, 60, 30, 4);
  s += keyring(p, { L, rx0, rx1 });
  // poignée de longueur
  if (T > 2.4 && T < 4.8) { const [hx, hy] = P([L, 15, 2]); s += `<circle cx="${hx}" cy="${hy}" r="7" fill="${FAM.taille}" stroke="#fff" stroke-width="2.5"/>`; fx = hx; fy = hy; press = T > 2.7; s += pill(470, 120, `${Math.round(L)} mm`); }
  if (T > .8 && T < 2.4) { fx = rb.ph; fy = rb.y - 2; press = true; }
  // bouton rejouer
  const rj = T > 4.3 && T < 5.4;
  if (T > 2.4 && T < 5.6) s += btn(470, 200, 148, W('Rejouer la suite', 'Rejouer la suite'), { fill: rj ? '#ffc43d' : '#24215e', ink: rj ? '#24215e' : '#fff' });
  if (T > 4.5 && T < 5.3) { const [hx, hy] = P([42, 15, 2]); const k = ease(seg(T, 4.5, 4.85)); fx = lerp(hx, 544, k); fy = lerp(hy, 217, k); press = T > 4.85; }
  // alerte au relief
  if (T > 7.2 && T < 9.5) {
    const k = ease(seg(T, 7.2, 7.6));
    panel += `<g opacity="${k}"><rect x="392" y="18" width="232" height="168" rx="14" fill="#fff4e6" stroke="#ff9a3d" stroke-width="2"/>`;
    panel += txt(408, 44, W('Le relief dépasse', 'Le relief dépasse'), { fs: 16, fw: 900, fill: '#8a3d00' });
    panel += txt(408, 64, W('du bord de 12 mm', 'du bord de 12 mm'), { fs: 14, fw: 700, fill: '#8a3d00' });
    const sel = T > 8.7;
    panel += btn(408, 78, 200, W('Le réduire', 'Le rétrécir'), { fill: sel ? '#ffc43d' : '#fff', stroke: '#8a3d00', ink: '#24215e' });
    panel += btn(408, 116, 200, W('Le recentrer', 'Le recentrer'), { fill: '#fff', stroke: '#8a3d00', ink: '#24215e' });
    panel += btn(408, 154 - 4, 200, W('Revenir à 60 mm', 'Annuler'), { fill: '#fff', stroke: '#8a3d00', ink: '#24215e' });
    panel += '</g>';
    if (T > 8.1) { const kk = ease(seg(T, 8.1, 8.6)); fx = lerp(470, 508, kk); fy = lerp(240, 95, kk); press = T > 8.6; }
  }
  // vérifications finales
  if (T > 10.2) {
    ok = true; const k = ease(seg(T, 10.2, 10.6));
    panel += `<g opacity="${k}"><rect x="392" y="18" width="232" height="132" rx="14" fill="#eafaf2" stroke="#2bb673" stroke-width="2"/>`;
    panel += txt(408, 44, W('Rejoué, vérifié', 'Tout marche'), { fs: 16, fw: 900, fill: '#0f5a36' });
    [[W('pièce fermée', 'pièce bien fermée')], [W('paroi ≥ 1,2 mm', 'assez épaisse')], [W('tient sur la Prusa XL', 'rentre dans l’imprimante')]].forEach(([l], i) => {
      const y = 72 + i * 26; panel += `<circle cx="418" cy="${y - 5}" r="8" fill="#2bb673"/><path d="M414 ${y - 5} l3 3 l5 -6" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/>` + txt(434, y, l, { fs: 14, fw: 700, fill: '#0f5a36' });
    });
    panel += '</g>';
  }
  s += panel + rb.s;
  if (fx != null) s += fingerXY(fx, fy, press);
  return s;
};

/* Scène 3 : exploser, et la vue éclatée raconte la structure */
const ROOF = '#ff8f84', BODY = '#ffd27a', PERCH = '#3a7bff';
const scene3 = (T) => {
  view.s = 3.6; view.cx = 205; view.cy = 104;
  // niveau d'explosion 0 → 1 → 2, puis on rassemble
  let lv;
  if (T < 1.6) lv = 0; else if (T < 3.6) lv = ease(seg(T, 1.6, 3.4)); else if (T < 4.6) lv = 1; else if (T < 6.6) lv = 1 + ease(seg(T, 4.6, 6.4)); else if (T < 8.2) lv = 2; else lv = 2 * (1 - ease(seg(T, 8.2, 9.6)));
  const a = cl(lv), b = cl(lv - 1);
  const dz = 18 * b, dyP = 16 * b, dyT = 30 * a;
  let s = matR(-14, -14, 50, 62);
  // corps
  s += paint(box(0, 0, 0, 30, 26, 30, BODY));
  // trou sur la face avant
  s += `<polygon points="${pts(ell(15, 0, 0, 6, 24).map((q, i) => [15 + 6 * Math.cos(Math.PI * 2 * i / 24), 26, 19 + 6 * Math.sin(Math.PI * 2 * i / 24)]))}" fill="#1d1b3a"/>`;
  // toit (pente douce, les deux pans visibles)
  const z0 = 30 + dz, zr = z0 + 9;
  const roof = [face([[-3, 29, z0], [33, 29, z0], [33, 13, zr], [-3, 13, zr]], ROOF), face([[-3, 13, zr], [33, 13, zr], [33, -3, z0], [-3, -3, z0]], ROOF), face([[33, -3, z0], [33, 29, z0], [33, 13, zr]], ROOF)];
  roof.forEach((f) => { if (f.n[0] + f.n[1] + f.n[2] < 0) f.p.reverse(); });
  const roofF = roof.map((f) => face(f.p, f.col));
  s += paint(roofF);
  // perchoir
  s += paint(cylY(15, 8, 2.2, 20 + dyP, 36 + dyP, PERCH));
  // la mèche : la matière enlevée, en fantôme
  if (a > 0.01) s += paint(cylY(15, 19, 6, 14 + dyT, 30 + dyT, '#ff6b5b'), { op: .55 * a, stroke: '#a31f12', dash: '3 2', sw: 1 });
  // traînées
  const trail = (p0, p1, k) => { if (k < .02) return ''; const A = P(p0), B2 = P(p1); return `<line x1="${A[0]}" y1="${A[1]}" x2="${B2[0]}" y2="${B2[1]}" stroke="#24215e" stroke-width="1.5" stroke-dasharray="3 4" opacity=".6"/>`; };
  s += trail([15, 26, 19], [15, 14 + dyT, 19], a) + trail([15, 13, 39], [15, 13, zr], b) + trail([15, 36, 8], [15, 36 + dyP, 8], b);
  // arbre de construction
  const N = (x, y, l, on, col, wdt = 96) => `<rect x="${x - wdt / 2}" y="${y - 15}" width="${wdt}" height="30" rx="10" fill="${on ? col : '#ece9f6'}" stroke="${on ? '#24215e' : '#d5d0ea'}" stroke-width="1.5"/>` + txt(x, y + 5, l, { a: 'middle', fs: 13, fw: 800, fill: on ? '#24215e' : '#9a96b8' });
  const E = (x1, y1, x2, y2, on) => `<path d="M${x1} ${y1 + 15} C${x1} ${y1 + 35} ${x2} ${y2 - 35} ${x2} ${y2 - 15}" fill="none" stroke="${on ? '#24215e' : '#d5d0ea'}" stroke-width="2"${on ? '' : ' stroke-dasharray="4 4"'}/>`;
  const o1 = lv > .5, o2 = lv > 1.5;
  let tr = `<rect x="404" y="14" width="222" height="250" rx="16" fill="#fff" stroke="#e6e1d6"/>`;
  tr += txt(515, 38, W('Comment c’est fait', 'Comment c’est fait'), { a: 'middle', fs: 14, fw: 900 });
  tr += E(515, 66, 462, 136, o1) + E(515, 66, 576, 136, o1) + E(462, 136, 426 + 6, 214, o2) + E(462, 136, 500, 214, o2) + E(462, 136, 570, 214, o2);
  tr += N(515, 66, W('Différence', 'Enlever'), true, '#ffd0cb', 110);
  tr += N(462, 136, W('Union', 'Coller'), o1, '#cfe0ff', 90) + N(576, 136, W('Perçage Ø12', 'Le trou'), o1, '#ffb1a8', 92);
  tr += N(432, 214, W('Corps', 'Corps'), o2, BODY, 60) + N(500, 214, W('Toit', 'Toit'), o2, ROOF, 60) + N(570, 214, W('Perchoir', 'Perchoir'), o2, '#9cc0ff', 70);
  tr += txt(515, 252, W('ouvrir = défaire un groupe', 'exploser = défaire les collages'), { a: 'middle', fs: 12.5, fw: 700, fill: '#55526e' });
  // curseur « exploser »
  const sx0 = 70, sx1 = 330, sy = 306; const tx = lerp(sx0, sx1, lv / 2);
  let sl = `<rect x="${sx0 - 46}" y="${sy - 30}" width="${sx1 - sx0 + 92}" height="60" rx="30" fill="#24215e"/>`;
  sl += `<line x1="${sx0}" y1="${sy}" x2="${sx1}" y2="${sy}" stroke="#ffffff40" stroke-width="6" stroke-linecap="round"/><line x1="${sx0}" y1="${sy}" x2="${tx}" y2="${sy}" stroke="#ffc43d" stroke-width="6" stroke-linecap="round"/>`;
  [[sx0, W('Rassemblé', 'Entier')], [(sx0 + sx1) / 2, '1'], [sx1, '2']].forEach(([x, l]) => { sl += `<circle cx="${x}" cy="${sy}" r="5" fill="#fff"/>` + txt(x, sy + 46, l, { a: 'middle', fs: 13, fw: 800, fill: 'currentColor' }); });
  sl += `<circle cx="${tx}" cy="${sy}" r="13" fill="#ffc43d" stroke="#fff" stroke-width="3"/>`;
  sl += txt(sx1 + 70, sy + 5, W('Vue éclatée', 'Exploser'), { a: 'middle', fs: 14, fw: 900, fill: '#fff' });
  s += tr + sl;
  if (T > 1.2 && T < 9.8) s += fingerXY(tx, sy, (T > 1.6 && T < 3.6) || (T > 4.6 && T < 6.6) || T > 8.2);
  return s;
};

const SC = [
  { id: 'sc1', f: scene1, D: 11500 },
  { id: 'sc2', f: scene2, D: 12500 },
  { id: 'sc3', f: scene3, D: 10500 },
].map((c) => ({ ...c, el: document.querySelector(`#${c.id} g.dyn`), on: true }));
const io = new IntersectionObserver((es) => es.forEach((e) => { const c = SC.find((k) => k.id === e.target.id); if (c) c.on = e.isIntersecting; }));
SC.forEach((c) => io.observe(document.getElementById(c.id)));
const mq = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !mq.matches, t0 = performance.now();
const STILL = { sc1: 8.0, sc2: 10.8, sc3: 7.5 };
const still = () => SC.forEach((c) => { c.el.innerHTML = c.f(STILL[c.id]); });
const loop = (now) => { if (playing) SC.forEach((c) => { if (c.on) c.el.innerHTML = c.f(((now - t0) % c.D) / 1000); }); requestAnimationFrame(loop); };
still(); requestAnimationFrame(loop);
const pp = document.getElementById('pp');
const setPlay = (v) => { playing = v; pp.textContent = v ? 'Pause' : 'Lecture'; if (!v) still(); else t0 = performance.now(); };
setPlay(playing);
pp.addEventListener('click', () => setPlay(!playing));
mq.addEventListener('change', () => setPlay(!mq.matches));
const mA = document.getElementById('mA'), mK = document.getElementById('mK');
const setMode = (m) => { document.body.dataset.mode = m; mA.setAttribute('aria-pressed', m === 'atelier'); mK.setAttribute('aria-pressed', m === 'enfant'); try { localStorage.setItem('gestes-mode', m); } catch (e) {} if (!playing) still(); };
mA.addEventListener('click', () => setMode('atelier'));
mK.addEventListener('click', () => setMode('enfant'));
try { const m = localStorage.getItem('gestes-mode'); if (m) setMode(m); } catch (e) {}
// Pour la vérification : figer une scène à un instant
window.__at = (id, T) => { playing = false; const c = SC.find((k) => k.id === id); c.el.innerHTML = c.f(T); };
