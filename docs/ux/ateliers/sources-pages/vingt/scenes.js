const C30 = Math.cos(Math.PI / 6);
const FAM = { taille: '#ffc43d', plus: '#1fb5a8', moins: '#ff6b5b', doux: '#9b7bff', asm: '#3a7bff', tour: '#ff9a3d', poser: '#cfc8ff' };
/*IC*/
IC.plaque = '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>';
/*ENGINE*/
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => cl((t - a) / (b - a));
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const txt = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-family="Nunito, sans-serif" font-size="${o.fs || 13}" font-weight="${o.fw || 800}" fill="${o.fill || '#1d1b3a'}" text-anchor="${o.a || 'start'}"${o.op != null ? ` opacity="${o.op}"` : ''}>${esc(t)}</text>`;
const icon = (id, x, y, sz, stroke = '#24215e') => `<svg x="${x - sz / 2}" y="${y - sz / 2}" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${IC[id]}</svg>`;
const fxy = (x, y, on) => `<circle cx="${x}" cy="${y + 2}" r="11" fill="#0003"/><circle cx="${x}" cy="${y}" r="10" fill="#fff" stroke="#24215e" stroke-width="2.5"/>${on ? `<circle cx="${x}" cy="${y}" r="16" fill="none" stroke="#24215e" stroke-width="2" opacity=".45"/>` : ''}`;
const matR = (x0, y0, x1, y1, st = 10) => {
  let s = `<polygon points="${pts([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]])}" fill="#2f6b4f"/>`;
  for (let x = Math.ceil(x0 / st) * st; x <= x1; x += st) s += `<polyline points="${pts([[x, y0, 0], [x, y1, 0]])}" stroke="#bfe3cf" stroke-width="${x % 50 === 0 ? 1.3 : .6}" opacity=".7" fill="none"/>`;
  for (let y = Math.ceil(y0 / st) * st; y <= y1; y += st) s += `<polyline points="${pts([[x0, y, 0], [x1, y, 0]])}" stroke="#bfe3cf" stroke-width="${y % 50 === 0 ? 1.3 : .6}" opacity=".7" fill="none"/>`;
  return s;
};
const paint = (F, o = {}) => F.slice().sort((a, b) => a.d - b.d).map((q) => `<polygon points="${pts(q.p)}" fill="${o.fill || lit(q)}" stroke="${o.stroke || (q.st ? lit(q) : '#24215e')}" stroke-width="${o.sw || (q.st ? .6 : 1.2)}" stroke-linejoin="round"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}${o.op != null ? ` fill-opacity="${o.op.toFixed(2)}"` : ''}/>`).join('');
const poly = (P3, fill, o = {}) => `<polygon points="${pts(P3)}" fill="${fill}"${o.st ? ` stroke="${o.st}" stroke-width="${o.sw || 1.2}"` : ''}${o.op != null ? ` opacity="${o.op}"` : ''}${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`;
const line3 = (a, b, col = '#24215e', w = 1.5, dash = '') => `<polyline points="${pts([a, b])}" stroke="${col}" stroke-width="${w}" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const circ2 = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(Math.PI * 2 * i / n), cy + r * Math.sin(Math.PI * 2 * i / n)]);
// Boîte entière (6 faces), puis transformée et triée
const boxAll = (x0, y0, z0, x1, y1, z1, col) => [
  [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]],
  [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]],
  [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]], [[x1, y0, z1], [x0, y0, z1], [x0, y0, z0], [x1, y0, z0]],
].map((p) => ({ p, col }));
const xf = (F, fn) => F.map((f) => face(f.p.map(fn), f.col)).filter((f) => f.n[0] + f.n[1] + f.n[2] > 0.001);
const rotY = (px, pz, a) => ([x, y, z]) => [px + (x - px) * Math.cos(a) + (z - pz) * Math.sin(a), y, pz - (x - px) * Math.sin(a) + (z - pz) * Math.cos(a)];
const rotX = (py, pz, a) => ([x, y, z]) => [x, py + (y - py) * Math.cos(a) + (z - pz) * Math.sin(a), pz - (y - py) * Math.sin(a) + (z - pz) * Math.cos(a)];
const cylZ = (cx, cy, r, z0, z1, col) => prism(circ2(cx, cy, r), z0, z1, col);
const cylY = (cx, cz, r, y0, y1, col, n = 20) => {
  const F = [];
  for (let i = 0; i < n; i++) {
    const a0 = Math.PI * 2 * i / n, a1 = Math.PI * 2 * (i + 1) / n;
    const q = [[cx + r * Math.cos(a0), y0, cz + r * Math.sin(a0)], [cx + r * Math.cos(a1), y0, cz + r * Math.sin(a1)], [cx + r * Math.cos(a1), y1, cz + r * Math.sin(a1)], [cx + r * Math.cos(a0), y1, cz + r * Math.sin(a0)]];
    let f = face(q, col); const am = (a0 + a1) / 2;
    if (f.n[0] * Math.cos(am) + f.n[2] * Math.sin(am) < 0) f = face(q.slice().reverse(), col);
    if (f.n[0] + f.n[1] + f.n[2] > 0) F.push(f);
  }
  let cap = face(Array.from({ length: n }, (_, i) => [cx + r * Math.cos(Math.PI * 2 * i / n), y1, cz + r * Math.sin(Math.PI * 2 * i / n)]), col);
  if (cap.n[1] < 0) cap = face(cap.p.slice().reverse(), col);
  F.push({ ...cap, d: cap.d + 50 });
  return F;
};
// Profil (y,z) extrudé selon x
const prismX = (pr, x0, x1, col) => {
  let a = 0; for (let i = 0; i < pr.length; i++) { const p = pr[i], q = pr[(i + 1) % pr.length]; a += p[0] * q[1] - q[0] * p[1]; }
  const pl = a < 0 ? pr.slice().reverse() : pr;
  const F = [face(pl.map(([y, z]) => [x1, y, z]), col)];
  for (let i = 0; i < pl.length; i++) { const p = pl[i], q = pl[(i + 1) % pl.length]; const f = face([[x0, p[0], p[1]], [x1, p[0], p[1]], [x1, q[0], q[1]], [x0, q[0], q[1]]], col); if (f.n[0] + f.n[1] + f.n[2] > 0.001) F.push(f); }
  return F;
};
// Le porte-clés, facteurs explicites
const COL = '#ffc43d', REL = '#1fb5a8';
const kr = (o = {}) => {
  const L = o.L ?? 60, r = o.r ?? 6, z = o.z ?? 4, hole = o.hole ?? 1, rel = o.rel ?? 1, ch = o.ch ?? 1, rx0 = o.rx0 ?? 18, rx1 = o.rx1 ?? (L - 6);
  if (z <= 0) return '';
  let s = paint(prism(rrect(0, 0, L, 30, r), 0, z, o.col || COL));
  if (hole > 0) s += poly(ell(8, 15, z, 2.5 * hole), '#1d1b3a');
  if (rel > 0) s += paint(prism(rrect(rx0, 8, rx1, 22, 3 * ch, 1, true), z, z + 3 * rel, o.relCol || REL));
  return s;
};
const krP = (p, o = {}) => kr({ ...o, z: 4 * ease(cl(p)), r: 6 * ease(cl(p - 1)), hole: ease(cl(p - 2)), rel: ease(cl(p - 3)), ch: ease(cl(p - 4)) });
const RECIPE = [['plaque', 'poser', 'Plaque'], ['arrondir', 'doux', 'Arrondir'], ['percer', 'moins', 'Percer'], ['pousser', 'plus', 'Relief'], ['chanfrein', 'moins', 'Chanfrein']];
const chip = (x, y, id, fam, on = true, sz = 30) => `<rect x="${x - sz / 2}" y="${y - sz / 2}" width="${sz}" height="${sz}" rx="${sz * .3}" fill="${on ? FAM[fam] : '#d8d4ea'}" stroke="#fff" stroke-width="2"/>${icon(id, x, y, sz * .64, on ? '#24215e' : '#9a96b8')}`;
const okb = (x, y) => `<circle cx="${x}" cy="${y}" r="9" fill="#2bb673" stroke="#fff" stroke-width="2"/><path d="M${x - 4} ${y} l3 3 l5 -6" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
const V = (s, cx, cy) => { view.s = s; view.cx = cx; view.cy = cy; };

const SC = {
  emboitement(t) {
    V(2.5, 150, 92); const bad = t >= .5, u = bad ? (t - .5) * 2 : t * 2;
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 16, '#ffd27a'));
    const rp = bad ? 6.4 : 5.6; s += poly(ell(20, 15, 16, 6), '#1d1b3a');
    const zb = bad ? Math.max(16, 44 - 40 * ease(seg(u, .05, .5))) : 44 - 40 * ease(seg(u, .05, .55));
    const shake = bad && u > .5 && u < .8 ? Math.sin(u * 90) * 1.2 : 0;
    const res = u > .55 && u < .95;
    if (res) s += `<g opacity="${(1 - seg(u, .8, .95)).toFixed(2)}">${poly(ell(20, 15, 16.1, 8.5), 'none', { st: bad ? '#ff3b2f' : '#2bb673', sw: 4 })}</g>`;
    s += paint(cylZ(20 + shake, 15, rp, Math.max(16, zb), Math.max(16, zb) + 26 - Math.max(0, 16 - zb) * 0, FAM.asm));
    if (res) s += pill(236, 24, bad ? 'force : 0,4 mm de trop' : 'jeu 0,4 mm', bad ? '#c0271b' : '#1d7a4b');
    return { s, h: [20, 15, Math.max(16, zb) + 26] };
  },
  coupe(t) {
    V(2.5, 140, 88); const c = lerp(40, 13, ease(seg(t, .12, .5))) + (t > .72 ? (40 - 13) * ease(seg(t, .72, .95)) : 0); const w = 2.5;
    let s = matR(-12, -10, 55, 45) + `<g opacity=".5">${ghost(c, 0, 0, 40, 30, 22)}</g>`;
    s += paint(box(0, 0, 0, c, 30, 22, '#ff8f84'));
    s += poly([[w, w, 22], [Math.min(c, 40 - w), w, 22], [Math.min(c, 40 - w), 30 - w, 22], [w, 30 - w, 22]], '#7a2c24');
    s += poly([[c, 0, 0], [c, 30, 0], [c, 30, 22], [c, 0, 22]], 'url(#hatch)', { st: '#24215e' });
    if (c < 40 - w) s += poly([[c, w, w], [c, 30 - w, w], [c, 30 - w, 22], [c, w, 22]], '#5a1f19');
    s += poly([[c, -8, -2], [c, 38, -2], [c, 38, 30], [c, -8, 30]], FAM.moins, { op: .18, st: FAM.moins, sw: 1.5 });
    if (t > .2 && t < .9) s += pill(236, 24, 'paroi 2,5 mm');
    return { s, h: [c, 38, 30] };
  },
  crash(t) {
    V(2.3, 128, 112); const drop = t < .22 ? 26 * (1 - ease(seg(t, 0, .18))) + (t > .18 ? Math.sin(seg(t, .18, .22) * Math.PI) * 2 : 0) : 0;
    const a = 34 * ease(seg(t, .26, .58)); const V1 = 12 * 20 * 30, V2 = a * 20 * 6; const cx = (6 * V1 + (12 + a / 2) * V2) / (V1 + V2), cz = (15 * V1 + 27 * V2) / (V1 + V2);
    const falls = cx > 12; const ang = falls ? (Math.PI * .42) * ease(seg(t, .62, .8)) : 0; const fade = t > .9 ? 1 - (t - .9) * 10 : 1;
    const R = rotY(12, 0, ang), up = ([x, y, z]) => R([x, y, z + drop]);
    let s = matR(-10, -8, 60, 40);
    s += poly([[0, 0, .05], [12, 0, .05], [12, 20, .05], [0, 20, .05]], falls ? '#ff6b5b' : '#2bb673', { op: .55 });
    s += `<g opacity="${fade.toFixed(2)}">` + paint(xf([...boxAll(0, 0, 0, 12, 20, 30, '#ffd27a'), ...(a > .2 ? boxAll(12, 0, 24, 12 + a, 20, 30, '#ffd27a') : [])], up));
    const cm = up([cx, 10, cz]); const cg = up([cx, 10, 0]);
    s += line3(cm, [cg[0], cg[1], 0], falls ? '#c0271b' : '#1d7a4b', 2, '4 3');
    const [mx, my] = P(cm); s += `<circle cx="${mx}" cy="${my}" r="6" fill="#fff" stroke="#24215e" stroke-width="2.5"/><path d="M${mx - 6} ${my} A6 6 0 0 1 ${mx} ${my - 6} L${mx} ${my}z M${mx + 6} ${my} A6 6 0 0 1 ${mx} ${my + 6} L${mx} ${my}z" fill="#24215e"/></g>`;
    if (t > .3 && t < .9) s += pill(226, 24, falls ? 'il bascule' : 'il tient debout', falls ? '#c0271b' : '#1d7a4b');
    return { s, h: up([12 + a, 10, 30]), fin: t > .26 && t < .58 };
  },
  taille(t) {
    V(2.2, 108, 48); const L = 50 + 34 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
    let s = matR(-8, -6, 96, 40) + kr({ L, rx0: 18, rx1: L - 8 });
    s += pill(232, 196, `${Math.round(L)} mm`, '#24215e');
    RECIPE.forEach(([id, fam], i) => { s += chip(24 + i * 34, 196, id, fam, true, 26); });
    return { s, h: [L, 15, 2] };
  },
  pause(t) {
    V(2.6, 110, 62); const off = t > .25 && t < .7; const k = off ? ease(seg(t, .25, .4)) : t >= .7 ? 1 - ease(seg(t, .7, .85)) : 0;
    let s = matR(-8, -6, 70, 38) + kr({ hole: 1 - k });
    RECIPE.forEach(([id, fam], i) => { const dim = i === 2 && k > .5; s += chip(46 + i * 52, 190, id, fam, !dim, 32); if (dim) s += `<line x1="${46 + i * 52 - 14}" y1="176" x2="${46 + i * 52 + 14}" y2="204" stroke="#c0271b" stroke-width="3"/>`; });
    if (k > .5) s += pill(236, 24, 'Percer en pause');
    return { s, xy: [150, 190], on: (t > .2 && t < .3) || (t > .65 && t < .75) };
  },
  filet(t) {
    V(2.6, 138, 92); let r; if (t < .62) r = 2 + 3.6 * ease(seg(t, .1, .55)); else { const u = seg(t, .62, .8); r = 4.8 + (5.6 - 4.8) * Math.exp(-6 * u) * Math.cos(u * 14); }
    if (t > .86) r = lerp(r, 2, ease(seg(t, .86, 1)));
    const wall = 6 - r; const bad = wall < 1.2;
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 16, bad ? '#ff6b5b' : '#ffd27a'), bad ? { op: .55, stroke: '#a31f12' } : {});
    s += poly(ell(34, 15, 16, r), '#1d1b3a');
    s += pill(232, 24, `paroi ${wall.toFixed(1).replace('.', ',')} mm`, bad ? '#c0271b' : '#24215e');
    return { s, h: [34 + r, 15 + 0, 16], fin: t < .62 };
  },
  notice(t) {
    V(2.6, 150, 112); const st = t < .25 ? 1 : t < .55 ? 2 : 3; const dz = 22 * (1 - ease(seg(t, .27, .5))), dy = 16 * (1 - ease(seg(t, .58, .8)));
    let s = matR(-14, -14, 50, 62) + paint(box(0, 0, 0, 30, 26, 30, '#ffd27a'));
    s += poly(Array.from({ length: 24 }, (_, i) => [15 + 6 * Math.cos(Math.PI * 2 * i / 24), 26, 19 + 6 * Math.sin(Math.PI * 2 * i / 24)]), '#1d1b3a');
    const B = (n, p, col) => { const [x, y] = P(p); return `<circle cx="${x}" cy="${y}" r="12" fill="${col}" stroke="#24215e" stroke-width="2"/>${txt(x, y + 5, n, { a: 'middle', fs: 14, fw: 900 })}`; };
    if (t > .25) { const z0 = 30 + dz, zr = z0 + 9; const R = [face([[-3, 29, z0], [33, 29, z0], [33, 13, zr], [-3, 13, zr]], '#ff8f84'), face([[-3, 13, zr], [33, 13, zr], [33, -3, z0], [-3, -3, z0]], '#ff8f84'), face([[33, -3, z0], [33, 29, z0], [33, 13, zr]], '#ff8f84')].map((f) => f.n[0] + f.n[1] + f.n[2] < 0 ? face(f.p.slice().reverse(), f.col) : f); s += paint(R); if (dz > 1) s += line3([15, 13, 40], [15, 13, 30 + dz + 9], '#24215e', 1.5, '3 4'); }
    if (t > .55) { s += paint(cylY(15, 8, 2.2, 20 + dy, 36 + dy, FAM.asm)); }
    s += B('1', [-8, 30, 10], '#ffd27a'); if (t > .25) s += B('2', [36, 13, 48], '#ff8f84'); if (t > .55) s += B('3', [15, 50, 4], '#9cc0ff');
    s += pill(240, 24, `étape ${st} / 3`);
    return { s };
  },
  loupe(t) {
    V(2.6, 112, 64); let s = matR(-8, -6, 70, 38) + kr();
    const path = [[2.5, 2.5, 4], [8, 15, 4], [36, 15, 7]]; const k = t * 3, i = Math.min(2, Math.floor(k)), f = ease(cl((k - i) * 1.8));
    const a = path[i], b = path[(i + 1) % 3]; const p = i < 2 ? a.map((v, j) => lerp(v, b[j], f)) : a.map((v, j) => lerp(v, path[0][j], f > .6 ? (f - .6) / .4 : 0));
    const [x, y] = P(p); const lab = [['Arrondir', 'étape 2', 'doux', 'arrondir'], ['Percer', 'étape 3', 'moins', 'percer'], ['Relief', 'étape 4', 'plus', 'pousser']][i];
    s += `<circle cx="${x}" cy="${y}" r="22" fill="#ffffff55" stroke="#24215e" stroke-width="3"/><line x1="${x + 16}" y1="${y + 16}" x2="${x + 30}" y2="${y + 30}" stroke="#24215e" stroke-width="6" stroke-linecap="round"/>`;
    if (f > .9 || i === 2 && f < .6) s += `<rect x="${x - 60}" y="${y - 62}" width="120" height="32" rx="10" fill="#fff" stroke="#24215e" stroke-width="1.5"/>${chip(x - 42, y - 46, lab[3], lab[2], true, 22)}${txt(x - 26, y - 49, lab[0], { fs: 12.5 })}${txt(x - 26, y - 36, lab[1], { fs: 11, fw: 700, fill: '#55526e' })}`;
    return { s };
  },
  poids(t) {
    V(2.2, 108, 56); const L = 40 + 40 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
    const vol = (L * 30 * 4 - 4 * (36 - Math.PI * 9) * 4 - Math.PI * 6.25 * 4 + (L - 24) * 14 * 3) / 1000; const g = vol * 1.24;
    let s = matR(-8, -6, 92, 40) + kr({ L, rx0: 18, rx1: L - 6 });
    s += pill(150, 196, `${g.toFixed(1).replace('.', ',')} g de PLA · ${(g * .025).toFixed(2).replace('.', ',')} €`, '#24215e');
    return { s, h: [L, 15, 2] };
  },
  cartes(t) {
    V(1.9, 116, 36); let s = matR(-8, -6, 70, 38) + kr();
    const u = ease(seg(t, .2, .55)); const xs = [40, 95, 150, 205, 260];
    RECIPE.forEach(([id, fam, nm], i) => {
      let x = xs[i], y = 160; if (i === 2) { x = lerp(xs[2], xs[3], u); y -= Math.sin(u * Math.PI) * 26; } if (i === 3) { x = lerp(xs[3], xs[2], u); y += Math.sin(u * Math.PI) * 6; }
      s += `<g><rect x="${x - 24}" y="${y - 32}" width="48" height="64" rx="7" fill="#fff" stroke="#24215e" stroke-width="1.5"/><rect x="${x - 24}" y="${y - 32}" width="48" height="14" rx="7" fill="${FAM[fam]}"/>${icon(id, x, y + 2, 24)}${txt(x, y + 26, nm, { a: 'middle', fs: 9.5 })}</g>`;
    });
    if (t > .6) s += okb(150, 112) + txt(164, 117, 'même pièce', { fs: 13, fill: '#1d7a4b' });
    return { s, xy: [lerp(xs[2], xs[3], u), 160 - Math.sin(u * Math.PI) * 26], on: t > .2 && t < .55, hideF: t < .15 || t > .6 };
  },
  essuie(t) {
    V(2.6, 112, 64); const wx = 40 + 220 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
    const mt = matR(-8, -6, 70, 38);
    let s = mt + `<clipPath id="cl-av"><rect x="0" y="0" width="${wx}" height="210"/></clipPath><clipPath id="cl-ap"><rect x="${wx}" y="0" width="${300 - wx}" height="210"/></clipPath>`;
    s += `<g clip-path="url(#cl-av)">${kr({ r: 0, hole: 0, rel: 0, col: '#e8e2d2' })}</g><g clip-path="url(#cl-ap)">${kr()}</g>`;
    s += `<line x1="${wx}" y1="0" x2="${wx}" y2="210" stroke="#24215e" stroke-width="3"/><circle cx="${wx}" cy="186" r="12" fill="#ffc43d" stroke="#24215e" stroke-width="2"/>`;
    s += txt(14, 24, 'avant', { fs: 14 }) + txt(286, 24, 'après', { fs: 14, a: 'end' });
    return { s, xy: [wx, 186], on: true };
  },
  devine(t) {
    V(1.4, 232, 30); let s = `<rect x="182" y="12" width="108" height="66" rx="10" fill="#fff" stroke="#e6e1d6"/>` + kr({ col: '#d8d4ea', relCol: '#bdb7da' }) + txt(236, 74, 'modèle', { a: 'middle', fs: 11, fill: '#55526e' });
    const p = 5 * ease(seg(t, .1, .75)); V(2.3, 104, 92); s += matR(-8, -6, 70, 38) + krP(p);
    RECIPE.forEach(([id, fam], i) => { const x = 40 + i * 52; s += `<rect x="${x - 17}" y="173" width="34" height="34" rx="10" fill="none" stroke="#9a96b8" stroke-width="2" stroke-dasharray="4 3"/>`; if (p > i + .2) s += chip(x, 190, id, fam, true, 32); });
    if (t > .78) s += okb(150, 30) + txt(164, 35, 'c’est ça !', { fs: 14, fill: '#1d7a4b' });
    return { s, xy: p < 5 ? [40 + Math.min(4, Math.floor(p)) * 52, 190] : null, on: true };
  },
  echelle(t) {
    const k = lerp(1, 2.7, ease(seg(t, .1, .55))) * (t > .85 ? 1 - .63 * ease(seg(t, .85, 1)) : 1); const x0 = 22, y0 = 105 - 15 * k;
    const R = 6 * k; let s = `<rect x="0" y="0" width="300" height="210" fill="#f3efe6"/>`;
    s += `<rect x="${x0}" y="${y0}" width="${60 * k}" height="${30 * k}" rx="${R}" fill="${COL}" stroke="#24215e" stroke-width="2"/><circle cx="${x0 + 8 * k}" cy="${y0 + 15 * k}" r="${2.5 * k}" fill="#1d1b3a"/><rect x="${x0 + 18 * k}" y="${y0 + 8 * k}" width="${36 * k}" height="${14 * k}" rx="${3 * k}" fill="${REL}" stroke="#24215e" stroke-width="1.5"/>`;
    const cx = x0 + 60 * k + 8 + 11.6 * k; s += `<circle cx="${cx}" cy="105" r="${11.6 * k}" fill="#d9b44a" stroke="#8a6d18" stroke-width="2"/>${txt(cx, 105 + 4 * k, '1 €', { a: 'middle', fs: 5 * k, fill: '#5c470d' })}`;
    for (let m = 0; m <= 60; m += 10) s += `<line x1="${x0 + m * k}" y1="${y0 + 30 * k + 8}" x2="${x0 + m * k}" y2="${y0 + 30 * k + (m % 50 ? 14 : 18)}" stroke="#24215e" stroke-width="1.5"/>`;
    s += `<line x1="${x0}" y1="${y0 + 30 * k + 8}" x2="${x0 + 60 * k}" y2="${y0 + 30 * k + 8}" stroke="#24215e" stroke-width="1.5"/>`;
    if (k > 2.6) s += pill(236, 24, 'taille réelle');
    return { s };
  },
  machine(t) {
    V(2.0, 120, 96); const a = (Math.PI / 2) * ease(seg(t, .15, .5)) * (t > .85 ? 1 - ease(seg(t, .85, 1)) : 1); const mv = ease(seg(t, .3, .6)) * (t > .85 ? 1 - ease(seg(t, .85, 1)) : 1);
    const ply = '#e9c38a'; let s = matR(-28, -26, 70, 60);
    s += paint(xf(boxAll(0, 0, 0, 40, 30, 3, ply), (p) => p));
    s += paint(xf(boxAll(0, 0, 3, 40, 3, 25, ply), rotX(0, 3, -a)));
    s += paint(xf(boxAll(0, 3, 3, 3, 27, 25, ply), rotY(0, 3, -a)));
    s += paint(cylZ(20 + 44 * mv, 15 - 14 * mv, 5, 3 - 3 * mv, 15 - 3 * mv, FAM.tour));
    s += paint(xf(boxAll(37, 3, 3, 40, 27, 25, ply), rotY(40, 3, a)));
    s += paint(xf(boxAll(0, 27, 3, 40, 30, 25, ply), rotX(30, 3, a)));
    if (t > .5 && t < .9) s += pill(70, 24, 'laser : 5 plaques', '#8a5a14') + pill(236, 24, 'Prusa XL : 1 pièce', '#b8560f');
    return { s };
  },
  pourquoi(t) {
    V(2.4, 120, 86); const want = 7 * ease(seg(t, .1, .55)); const r = Math.min(want, 3.9); const bad = want > 4;
    const pr = [[0, 0], [30, 0]]; for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (Math.PI / 2) * i / 8; pr.push([30 - r + r * Math.cos(a) + 0, 4 - r + r * Math.sin(a) + r]); } pr.push([0, 4]);
    const prof = r < .05 ? [[0, 0], [30, 0], [30, 4], [0, 4]] : [[0, 0], [30, 0], ...Array.from({ length: 9 }, (_, i) => { const a = (Math.PI / 2) * i / 8; return [30 - r + r * Math.cos(a), 4 - r + r * Math.sin(a)]; }), [0, 4]];
    let s = matR(-8, -8, 60, 40) + paint(prismX(prof, 0, 50, bad ? '#ff8f84' : '#b9a4ff'));
    s += handle([50, 30 - r * .3, 4 - r * .3], FAM.doux);
    if (bad) { s += `<rect x="176" y="96" width="114" height="92" rx="12" fill="#fff" stroke="#c0271b" stroke-width="2"/><rect x="190" y="150" width="86" height="22" fill="#b9a4ff" stroke="#24215e"/><circle cx="242" cy="${150 - 0}" r="${want * 5}" fill="none" stroke="#c0271b" stroke-width="2.5" stroke-dasharray="4 3"/>${txt(233, 184, 'bille trop grosse', { a: 'middle', fs: 11, fill: '#c0271b' })}`; s += pill(226, 24, `rayon ${want.toFixed(0)} > épaisseur 4`, '#c0271b'); }
    else s += pill(236, 24, `rayon ${r.toFixed(1).replace('.', ',')} mm`);
    return { s, h: [50, 30 - r * .3, 4 - r * .3], fin: t > .1 && t < .55 };
  },
  pose(t) {
    let s = matR(0, 0, 0, 0); s = `<rect width="300" height="210" fill="#24215e"/>`;
    for (let i = 0; i < 5; i++) { const ap = seg(t, .08 + i * .13, .2 + i * .13); if (ap <= 0) continue; V(1.45, 46 + i * 44, 46 + i * 16); s += `<g opacity="${(ap * (.35 + .13 * i)).toFixed(2)}">${krP(i + 1)}</g>`; }
    s += txt(16, 196, 'toutes les étapes, une seule image', { fs: 12.5, fill: '#dcd9ff' });
    return { s };
  },
  partition(t) {
    let s = `<rect width="300" height="210" fill="#fbf8f2"/>`; for (let i = 0; i < 5; i++) s += `<line x1="16" y1="${22 + i * 10}" x2="284" y2="${22 + i * 10}" stroke="#bdb7da" stroke-width="1.2"/>`;
    const ph = 30 + 250 * seg(t, .05, .85); const hy = { poser: 62, doux: 42, moins: 32, plus: 52 };
    RECIPE.forEach(([id, fam], i) => { const x = 50 + i * 50; const hit = ph > x ? Math.exp(-(ph - x) / 14) : 0; s += `<circle cx="${x}" cy="${hy[fam] - hit * 8}" r="${8 + hit * 4}" fill="${FAM[fam]}" stroke="#24215e" stroke-width="1.5"/><line x1="${x + 7 + hit * 4}" y1="${hy[fam] - hit * 8}" x2="${x + 7 + hit * 4}" y2="${hy[fam] - 26 - hit * 8}" stroke="#24215e" stroke-width="1.8"/>`; });
    s += `<line x1="${ph}" y1="14" x2="${ph}" y2="70" stroke="#ff9a3d" stroke-width="2.5"/>`;
    V(2.0, 118, 104); s += matR(-8, -6, 70, 38) + krP(cl((ph - 34) / 50 + 0) * 5 > 5 ? 5 : Math.max(0, (ph - 34) / 50));
    return { s };
  },
  crans(t) {
    V(2.6, 140, 92); const raw = 2 + 6 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)); const SN = [[3.2, 'vis M3'], [5.2, 'vis M5'], [6.1, 'aimant 6']];
    let d = raw, lab = `Ø ${raw.toFixed(1).replace('.', ',')}`, snap = false; for (const [v, n] of SN) if (Math.abs(raw - v) < .45) { d = v; lab = `Ø ${String(v).replace('.', ',')} · ${n}`; snap = true; }
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 16, '#ffd27a')) + poly(ell(20, 15, 16, d / 2 * 1.6), '#1d1b3a');
    if (snap) s += poly(ell(20, 15, 16.1, d / 2 * 1.6 + 2.5), 'none', { st: '#ffc43d', sw: 3 });
    s += pill(226, 24, lab, snap ? '#1d7a4b' : '#24215e');
    return { s, h: [20 + d / 2 * 1.6, 15, 16], fin: true };
  },
  cotes(t) {
    V(2.5, 140, 92); let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 20, '#ffd27a'));
    const g1 = t < .5 ? ease(seg(t, .1, .3)) * (1 - ease(seg(t, .4, .5))) : 0, g2 = t >= .5 ? ease(seg(t, .55, .75)) * (1 - ease(seg(t, .88, .98))) : 0;
    const dim = (a, b, k, l) => { if (k <= 0) return ''; const m = a.map((v, i) => (v + b[i]) / 2); const A = a.map((v, i) => lerp(m[i], v, k)), B2 = b.map((v, i) => lerp(m[i], v, k)); const [x, y] = P(m); return line3(A, B2, '#24215e', 2) + `<g opacity="${k.toFixed(2)}">${pill(x, y, l, '#24215e')}</g>`; };
    s += dim([0, 36, 0], [40, 36, 0], g1, '40 mm') + dim([46, 30, 0], [46, 30, 20], g2, '20 mm');
    const f = t < .5 ? [20, 34, 2] : [43, 30, 10];
    return { s, h: f };
  },
  thermo(t) {
    V(2.5, 140, 90); const w = 3 - 2.4 * ease(seg(t, .1, .6)) + (t > .8 ? 2.4 * ease(seg(t, .8, .98)) : 0); const k = cl((w - .6) / 2.4); const bad = w < .8;
    const colr = `rgb(${Math.round(lerp(230, 60, k))},${Math.round(lerp(60, 182, k))},${Math.round(lerp(50, 110, k))})`;
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 22, '#ffd27a'));
    s += poly([[0, 0, 22], [40, 0, 22], [40, 30, 22], [0, 30, 22]], colr) + poly([[w, w, 22], [40 - w, w, 22], [40 - w, 30 - w, 22], [w, 30 - w, 22]], '#6b5320');
    s += poly([[40, 0, 22], [40, 30, 22], [40, 30, 19], [40, 0, 19]], colr, { op: .9 }) + poly([[40, 30, 22], [0, 30, 22], [0, 30, 19], [40, 30, 19]], colr, { op: .9 });
    s += pill(222, 24, `paroi ${w.toFixed(1).replace('.', ',')} mm${bad ? ' : trop fin' : ''}`, bad ? '#c0271b' : '#1d7a4b');
    return { s };
  },
};
