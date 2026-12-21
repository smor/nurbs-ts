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

