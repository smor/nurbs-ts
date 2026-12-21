const revolve = (pr, cx, cy, th, col, N = 36) => { const F = []; const n = Math.max(1, Math.ceil(N * th / (Math.PI * 2))); const at = (r, z, a) => [cx + r * Math.cos(a + Math.PI * .25), cy + r * Math.sin(a + Math.PI * .25), z];
  for (let j = 0; j < n; j++) { const a0 = th * j / n, a1 = th * (j + 1) / n; for (let i = 0; i < pr.length - 1; i++) { const [r0, z0] = pr[i], [r1, z1] = pr[i + 1]; if (r0 === 0 && r1 === 0) continue; F.push(face([at(r0, z0, a0), at(r0, z0, a1), at(r1, z1, a1), at(r1, z1, a0)], col, { st: 1 })); } } return F; };
const VASE = [[0, 0], [15, 0], [17, 5], [13, 15], [9, 23], [11, 31], [0, 31]];
const rAt = (z) => { for (let i = 0; i < VASE.length - 2; i++) { const [r0, z0] = VASE[i], [r1, z1] = VASE[i + 1]; if (z >= z0 && z <= z1 && z1 > z0) return r0 + (r1 - r0) * (z - z0) / (z1 - z0); } return 11; };
const SC = {
  croquis(t) {
    const k = 1 - seg(t, .15, .75); const n = (i, a) => Math.sin(t * 40 + i * 2.1 + a) * 7 * k;
    const base = [[70, 60], [230, 60], [230, 150], [70, 150]]; const pp = base.map(([x, y], i) => [x + n(i, 0), y + n(i, 1.3)]);
    const done = t > .75; let s = `<rect width="300" height="210" fill="#f3efe6"/>`;
    s += `<polygon points="${pp.map((p) => p.join(',')).join(' ')}" fill="${done ? '#1fb5a8' : '#ffffff'}" fill-opacity="${done ? .35 : .6}" stroke="#24215e" stroke-width="2.5"/>`;
    pp.forEach(([x, y]) => { s += `<circle cx="${x}" cy="${y}" r="6" fill="${done ? '#1fb5a8' : '#ff9a3d'}" stroke="#24215e" stroke-width="2"/>`; });
    const C = [['horizontal', .3], ['160 mm', .45], ['90 mm', .6], ['angle droit', .72]]; C.forEach(([l, a], i) => { if (t > a) s += pill(60 + i * 62, 186, l, '#24215e'); });
    s += pill(240, 24, done ? 'tout est fixé' : `${Math.max(0, 4 - C.filter(([, a]) => t > a).length)} libertés`, done ? '#1d7a4b' : '#b8560f');
    return { s };
  },
  encoche(t) {
    const want = 3.25, slot = t < .35 ? 3.0 : lerp(3.0, want, ease(seg(t, .35, .5))); const ok = slot >= want - .01; const k = 26;
    const cx = 150; const yb = 140; let s = `<rect width="300" height="210" fill="#f3efe6"/>`;
    s += `<rect x="40" y="${yb}" width="${cx - slot * k / 2 - 40}" height="40" fill="#e9c38a" stroke="#24215e" stroke-width="2"/><rect x="${cx + slot * k / 2}" y="${yb}" width="${260 - cx - slot * k / 2}" height="40" fill="#e9c38a" stroke="#24215e" stroke-width="2"/>`;
    const down = ok ? 40 * ease(seg(t, .55, .8)) : 6 * ease(seg(t, .1, .25)) - (t > .25 ? 6 * ease(seg(t, .25, .35)) : 0);
    s += `<rect x="${cx - want * k / 2}" y="${yb - 110 + down}" width="${want * k}" height="110" fill="#f3d4a0" stroke="#24215e" stroke-width="2"/>`;
    if (!ok && t > .2) s += `<circle cx="${cx}" cy="${yb}" r="14" fill="none" stroke="#c0271b" stroke-width="3"/>`;
    s += pill(80, 24, 'contreplaqué : 3,25 mm', '#8a5a14') + pill(232, 60, `encoche ${slot.toFixed(2).replace('.', ',')}`, ok ? '#1d7a4b' : '#c0271b');
    return { s };
  },
  couvercle(t) {
    V(2.5, 140, 104); const stop = Math.asin(4 / 30); const open = 1.6 * (1 - ease(seg(t, .1, .55))); const ang = Math.max(stop, open) * (t > .85 ? 1 + 6 * ease(seg(t, .85, 1)) : 1); const hit = open <= stop && t < .85;
    let s = matR(-12, -12, 55, 45) + paint(box(0, 0, 0, 40, 30, 16, '#ffd27a')) + paint(box(16, 26, 16, 24, 30, 20, FAM.asm));
    s += paint(xf(boxAll(0, 0, 16, 40, 30, 18, '#ff8f84'), rotX(0, 16, -Math.min(ang, 1.6))));
    if (hit) { const [x, y] = P([20, 27, 20]); s += `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="#c0271b" stroke-width="3"/>` + pill(226, 24, `bute à ${Math.round(stop * 180 / Math.PI)}°`, '#c0271b'); }
    return { s };
  },
  peau(t) {
    V(2.5, 140, 100); const w = 6 * ease(seg(t, .15, .7)) * (t > .88 ? 1 - ease(seg(t, .88, 1)) : 1);
    let s = matR(-14, -14, 55, 45) + paint(prism(rrect(4, 4, 36, 26, 8), 0, 20, '#9b7bff'));
    for (const f of [.33, .66, 1]) { const d = w * f; if (d < .3) continue; s += paint(prism(rrect(4 - d, 4 - d, 36 + d, 26 + d, 8 + d), 0, 20 + d, '#c9b8ff'), { op: .18, stroke: '#6b4fd1', sw: 1 }); }
    if (w > .5) s += pill(236, 24, `+ ${w.toFixed(1).replace('.', ',')} mm`);
    return { s };
  },
  moule(t) {
    V(1.9, 130, 92); const o = ease(seg(t, .25, .55)) * (t > .85 ? 1 - ease(seg(t, .85, 1)) : 1);
    let s = matR(-12, -12, 76, 46) + paint(box(-6, -6, 0, 66, 36, 4, '#cfd6e6'));
    s += poly(rrect(0, 0, 60, 30, 6).map(([x, y]) => [x, y, 4]), '#7d8aa8');
    if (o > 0) s += `<g transform="translate(0 ${-30 * o})">${kr({ z: 4 })}</g>`;
    s += paint(xf(boxAll(-6, -6, 4, 66, 36, 12, '#e3e8f2'), (p) => { const q = rotX(-6, 12, -1.2 * o)(p); return [q[0], q[1], q[2] + 0]; }), { op: .9 });
    if (o > .5) s += pill(236, 24, 'moule en deux');
    return { s };
  },
  plateau(t) {
    V(.42, 150, 40); let s = matR(0, 0, 360, 360, 30); const n = Math.floor(lerp(0, 12, seg(t, .05, .8)));
    for (let i = 0; i < n + 1 && i < 12; i++) { const c = i % 3, r = Math.floor(i / 3); const x = 30 + c * 105, y = 30 + r * 80; const drop = i === n ? 60 * (1 - ease((lerp(0, 12, seg(t, .05, .8)) - n))) : 0; s += paint(prism(rrect(x, y, x + 60, y + 30, 6), drop, drop + 4 * 3, '#ffc43d'), { sw: .8 }); }
    s += pill(220, 24, `${Math.min(12, n)} porte-clés`, '#24215e') + pill(232, 190, 'Prusa XL 360 mm', '#24215e');
    return { s };
  },
  surplomb(t) {
    V(2.4, 140, 92); const a = Math.PI * ease(seg(t, .45, .7)) * (t > .9 ? 1 - ease(seg(t, .9, 1)) : 1); const R = rotX(15, 13, a); const flip = a > Math.PI * .99;
    let s = matR(-12, -12, 55, 45); const lift = Math.sin(a) * 10; const up = (p) => { const q = R(p); return [q[0], q[1], q[2] + lift]; };
    if (a < .05) for (let x = 3; x <= 37; x += 5) for (const y of [3, 27]) s += `<g>${line3([x, y, 0], [x, y, 20], '#ff9a3d', 2.5)}</g>`;
    s += paint(xf([...boxAll(12, 8, 0, 28, 22, 20, '#ffd27a'), ...boxAll(0, 0, 20, 40, 30, 26, a < .05 ? '#ff9a3d' : '#ffd27a')], up));
    s += pill(226, 24, a < .05 ? 'supports : 14' : flip ? 'sans supports' : '…', a < .05 ? '#b8560f' : '#1d7a4b');
    return { s };
  },
  ombre(t) {
    V(2.4, 140, 104); const x = 30 * Math.sin(t * Math.PI * 2) + 6, z = 18 * (1 - ease(seg(t, .55, .8))) * (t > .9 ? 1 : 1) + (t > .9 ? 18 * ease(seg(t, .9, 1)) : 0) + 4;
    let s = matR(-14, -14, 60, 45) + paint(box(26, 6, 0, 42, 22, 4, '#1fb5a8'));
    const xx = t > .55 ? lerp(x, 26, ease(seg(t, .5, .6))) : x;
    s += poly([[xx, 6, z > 4.05 ? 4.05 : 4.05], [xx + 16, 6, 4.05], [xx + 16, 22, 4.05], [xx, 22, 4.05]], '#000', { op: .3 });
    s += line3([xx + 8, 14, 4], [xx + 8, 14, z], '#24215e', 1.5, '3 3') + paint(box(xx, 6, z, xx + 16, 22, z + 16, '#ffc43d'));
    s += pill(226, 24, z > 4.2 ? `${Math.round(z - 4)} mm au-dessus` : 'posé dessus', z > 4.2 ? '#24215e' : '#1d7a4b');
    return { s, h: [xx + 16, 22, z + 16], fin: true };
  },
  remplir(t) {
    V(2.5, 140, 92); const w = 2.5, lv = 2.5 + 18 * ease(seg(t, .15, .75)) * (t > .9 ? 1 - ease(seg(t, .9, 1)) : 1);
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 22, '#ffb46b'));
    const op = [[w, w, 22], [40 - w, w, 22], [40 - w, 30 - w, 22], [w, 30 - w, 22]];
    s += `<clipPath id="clr"><polygon points="${pts(op)}"/></clipPath><g clip-path="url(#clr)">${poly(op, '#5c3a14')}${poly([[w, w, 2.5], [w, 30 - w, 2.5], [w, 30 - w, 22], [w, w, 22]], '#7a4e1e')}${poly([[w, w, 2.5], [w, w, 22], [40 - w, w, 22], [40 - w, w, 2.5]], '#6b4419')}${poly([[w, w, lv], [40 - w, w, lv], [40 - w, 30 - w, lv], [w, 30 - w, lv]], '#3aa0ff', { op: .85 })}</g>`;
    const ml = (35 * 25 * (lv - 2.5)) / 1000; s += pill(236, 24, `${ml.toFixed(1).replace('.', ',')} ml`, '#1f6fd1');
    return { s };
  },
  ficelle(t) {
    V(3.0, 150, 104); const z = 2 + 27 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)); const r = rAt(z);
    let s = matR(-6, -12, 40, 42) + paint(revolve(VASE, 15, 15, Math.PI * 2, '#ffb46b'));
    s += poly(ell(15, 15, z, r + .4, 40), 'none', { st: '#c0271b', sw: 3 });
    s += pill(236, 24, `tour : ${Math.round(2 * Math.PI * r)} mm`, '#c0271b');
    return { s };
  },
  aimant(t) {
    V(2.4, 140, 100); const gap = 22 * (1 - ease(seg(t, .1, .55))); const near = gap < 3 && t < .9;
    let s = matR(-12, -12, 70, 40) + paint(box(0, 4, 0, 20, 24, 20, '#ffd27a'));
    if (near) s += poly([[20.05, 4, 0], [20.05, 24, 0], [20.05, 24, 20], [20.05, 4, 20]], '#ffe14d', { op: .9 });
    s += paint(box(20 + gap, 4, 0, 40 + gap, 24, 20, '#9cc0ff'));
    s += pill(220, 24, gap < .05 ? 'collées à plat' : `écart ${gap.toFixed(1).replace('.', ',')} mm`, near ? '#1d7a4b' : '#24215e');
    return { s, h: [40 + gap, 24, 10], fin: t < .55 };
  },
  compagnon(t) {
    V(3.2, 150, 96); const zc = 3 + 26 * (1 - ease(seg(t, .15, .55))); const ok = t > .55 && t < .92;
    let s = matR(-8, -8, 44, 30) + paint(box(-4, -2, 0, 38, 26, 3, '#e9c38a')) + poly([[1, 2, 3.01], [32.4, 2, 3.01], [32.4, 23.4, 3.01], [1, 23.4, 3.01]], '#5c3a14');
    s += paint(box(1.2, 2.2, Math.max(0, zc - 3) + 0, 32.2, 23.2, zc, '#3a7bff'), { op: .55, stroke: '#1d3f8a' });
    if (ok) s += poly([[0, 1, 3.05], [33.4, 1, 3.05], [33.4, 24.4, 3.05], [0, 24.4, 3.05]], 'none', { st: '#2bb673', sw: 3 });
    s += pill(80, 24, 'cartouche 31 × 21 × 3', '#1d3f8a'); if (ok) s += pill(236, 190, 'jeu 0,2 mm', '#1d7a4b');
    return { s };
  },
  surface(t) {
    V(2.4, 150, 120); const H = (x, y) => 18 * Math.exp(-((x - 20) ** 2 + (y - 15) ** 2) / 260);
    let s = matR(-10, -10, 50, 40); const nu = Math.floor(lerp(0, 9, seg(t, .05, .45))), nv = Math.floor(lerp(0, 9, seg(t, .45, .85)));
    for (let i = 0; i <= 8; i++) { const y = i * 30 / 8; if (i > nu) break; const L = []; for (let j = 0; j <= 20; j++) { const x = j * 2; L.push([x, y, H(x, y)]); } s += `<polyline points="${pts(L)}" fill="none" stroke="#ff9a3d" stroke-width="2"/>`; }
    for (let i = 0; i <= 8; i++) { const x = i * 40 / 8; if (i > nv) break; const L = []; for (let j = 0; j <= 15; j++) { const y = j * 2; L.push([x, y, H(x, y)]); } s += `<polyline points="${pts(L)}" fill="none" stroke="#9b7bff" stroke-width="2"/>`; }
    s += pill(226, 24, nv > 0 ? 'u et v : le tissu' : 'les fils u', '#24215e');
    return { s };
  },
  zebre(t) {
    V(2.4, 140, 92); let s = `<defs><pattern id="zb" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(30) translate(${(t * 40).toFixed(1)} 0)"><rect width="10" height="10" fill="#fff"/><rect width="5" height="10" fill="#24215e"/></pattern></defs>` + matR(-12, -10, 55, 45);
    s += paint(prism(rrect(0, 0, 40, 30, 9), 0, 18, '#fff'), { fill: 'url(#zb)', stroke: '#24215e' });
    s += pill(226, 24, 'reflets continus', '#1d7a4b');
    return { s };
  },
  disparait(t) {
    V(2.4, 140, 100); const gone = t > .6; const pulse = .35 + .25 * Math.sin(t * 30);
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 16, '#ffd27a'));
    if (gone) s += poly(ell(20, 15, 16, 7), '#1d1b3a');
    else s += paint(cylZ(20, 15, 7, -4 + 0, 26, '#ff6b5b'), { op: pulse, stroke: '#a31f12', dash: '3 2' });
    s += pill(226, 24, gone ? 'trou fait' : 'ce qui va partir', gone ? '#1d7a4b' : '#c0271b');
    return { s, xy: gone ? null : [150, 186], on: t > .5 && t < .6 };
  },
  pausefil(t) {
    V(2.5, 140, 100); const zt = 22 * seg(t, .05, .9); const B = [[0, 8, '#ffc43d'], [8, 15, '#1fb5a8'], [15, 22, '#ff6b5b']];
    let s = matR(-12, -10, 55, 45);
    for (const [a, b, c] of B) if (zt > a) s += paint(prism(rrect(4, 4, 36, 26, 6), a, Math.min(b, zt), c));
    const ps = B.find(([a]) => Math.abs(zt - a) < .9 && a > 0); if (ps) s += pill(206, 24, `pause à ${ps[0]} mm : change de fil`, '#24215e');
    return { s };
  },
  autour(t) {
    V(2.4, 150, 100); const n = 1 + Math.floor(7 * seg(t, .15, .7) + .001); const sp = ease(seg(t, .15, .7));
    let s = matR(-22, -22, 42, 42) + paint(cylZ(10, 10, 4, 0, 6, '#ffc43d'));
    const F = []; for (let i = 0; i < 8; i++) { if (i >= n) break; const a = (Math.PI * 2 * i / 8) * (i === n - 1 ? 1 : 1); const pet = rrect(6, -3, 24, 3, 3).map(([x, y]) => [10 + x * Math.cos(a) - y * Math.sin(a), 10 + x * Math.sin(a) + y * Math.cos(a)]); F.push(...prism(pet, 0, 3, '#ff8f84')); }
    s += paint(F) + pill(236, 24, `× ${n} autour`);
    return { s };
  },
  crochet(t) {
    const w = ease(seg(t, .4, .6)) * (t > .9 ? 1 - ease(seg(t, .9, 1)) : 1); const mL = 60 * 30 * 4, mW = 1800 * w;
    const vx = (22 * mL + 42 * mW) / (mL + mW), vy = (0 * mL + 13 * mW) / (mL + mW);
    const sw = t > .4 && t < .9 ? 10 * Math.exp(-6 * seg(t, .55, .9)) * Math.sin(t * 60) * seg(t, .5, .55) : 0;
    const deg = 90 - Math.atan2(vy, vx) * 180 / Math.PI + sw; const k = 2.3, px = 150, py = 46;
    let s = `<rect width="300" height="210" fill="#f3efe6"/><line x1="${px - 50}" y1="${py - 22}" x2="${px + 50}" y2="${py - 22}" stroke="#24215e" stroke-width="4"/><line x1="${px}" y1="${py - 22}" x2="${px}" y2="${py}" stroke="#24215e" stroke-width="3"/>`;
    s += `<g transform="rotate(${deg.toFixed(1)} ${px} ${py})"><rect x="${px - 8 * k}" y="${py - 15 * k}" width="${60 * k}" height="${30 * k}" rx="${6 * k}" fill="#ffc43d" stroke="#24215e" stroke-width="2"/><rect x="${px + 10 * k}" y="${py - 7 * k}" width="${36 * k}" height="${14 * k}" rx="${3 * k}" fill="#1fb5a8" stroke="#24215e" stroke-width="1.5"/>${w > .02 ? `<circle cx="${px + 42 * k}" cy="${py + 13 * k}" r="${(3 + 6 * w) * k * .6}" fill="#3a7bff" stroke="#24215e" stroke-width="2"/>` : ''}<circle cx="${px + vx * k}" cy="${py + vy * k}" r="5" fill="#fff" stroke="#24215e" stroke-width="2.5"/></g>`;
    s += `<line x1="${px}" y1="${py}" x2="${px}" y2="205" stroke="#24215e" stroke-width="1.5" stroke-dasharray="4 4"/><circle cx="${px}" cy="${py}" r="${2.5 * k}" fill="#1d1b3a"/>`;
    const tilt = Math.round(Math.atan2(vy, vx) * 180 / Math.PI);
    s += pill(232, 24, w > .05 ? `penche de ${tilt}°` : 'pend droit', w > .05 ? '#b8560f' : '#1d7a4b');
    return { s };
  },
  tranches(t) {
    V(3.0, 150, 112); const n = Math.floor(lerp(0, 11, seg(t, .05, .85))); let s = matR(-6, -12, 40, 42); const F = [];
    for (let i = 0; i < n; i++) { const z0 = i * 2.8, r = rAt(z0 + 1.4); s += paint(cylZ(15, 15, r, z0, z0 + 2.6, i % 2 ? '#e9c38a' : '#ddb47a'), { sw: .7 }); }
    s += pill(226, 24, `${n} plaques de 3 mm`, '#8a5a14');
    return { s };
  },
  ecart(t) {
    V(2.2, 108, 56); const d = 14 * ease(seg(t, .15, .6)) * (t > .88 ? 1 - ease(seg(t, .88, 1)) : 1);
    let s = matR(-8, -6, 92, 40) + `<g opacity=".5">${ghost(0, 0, 0, 60, 30, 4)}</g>` + kr({ L: 60 + d, rx0: 18, rx1: 54 + d });
    if (d > .5) { s += poly([[60, 0, 4.05], [60 + d, 0, 4.05], [60 + d, 30, 4.05], [60, 30, 4.05]], '#9b7bff', { op: .55 }); s += pill(232, 196, `+ ${d.toFixed(0)} mm ici seulement`, '#6b4fd1'); }
    return { s };
  },
};
