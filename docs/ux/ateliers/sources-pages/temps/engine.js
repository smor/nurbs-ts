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

