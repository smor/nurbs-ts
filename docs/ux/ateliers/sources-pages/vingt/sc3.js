const past = (x, y, lab, col = '#3a7bff', r = 9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="#fff" stroke-width="2.5"/>${txt(x, y + 4, lab, { a: 'middle', fs: 11, fw: 900, fill: '#fff' })}`;
const past3 = (p, lab, col) => { const [x, y] = P(p); return past(x, y, lab, col); };
const BLK = '#ffd27a', CUB = '#9cc0ff';
const SC = {
  fige(t) {
    const k = 1 - seg(t, .2, .8); const n = (i, a) => Math.sin(t * 40 + i * 2.1 + a) * 7 * k;
    const s1 = ease(seg(t, .15, .35)), s2 = ease(seg(t, .45, .6));
    const A = [70 + n(0, 0), 60 + n(0, 1)], Bp = [230 + n(1, 0), lerp(72, 60, s2) + n(1, 1) * (1 - s2)], C = [230 + n(2, 0), 150 + n(2, 1)], D = [lerp(110, 70, s1), lerp(120, 150, s1)];
    const D2 = [70 + n(3, 0) * (1 - s1), 150 + n(3, 1) * (1 - s1)];
    const pp = [A, Bp, C, s1 < 1 ? D : D2]; const done = t > .8;
    let s = `<rect width="300" height="210" fill="#f3efe6"/><polygon points="${pp.map((p) => p.join(',')).join(' ')}" fill="${done ? '#1fb5a8' : '#fff'}" fill-opacity="${done ? .35 : .6}" stroke="#24215e" stroke-width="2.5"/>`;
    if (s1 < 1) s += `<circle cx="70" cy="150" r="6" fill="none" stroke="#3a7bff" stroke-width="2" stroke-dasharray="3 2"/>`;
    pp.forEach(([x, y]) => { s += `<circle cx="${x}" cy="${y}" r="6" fill="${done ? '#1fb5a8' : '#ff9a3d'}" stroke="#24215e" stroke-width="2"/>`; });
    if (s1 >= 1) s += past(70, 168, '●') ; if (s2 >= 1) s += past(150, 44, '—');
    s += pill(232, 24, done ? 'tout est fixé' : s2 >= 1 ? '2 libertés' : s1 >= 1 ? '3 libertés' : '4 libertés', done ? '#1d7a4b' : '#b8560f');
    return { s, xy: s1 < 1 ? D : s2 < 1 ? Bp : null, on: true };
  },
  suivent(t) {
    V(2.3, 128, 100); const L = 40 + 30 * ease(seg(t, .2, .6)) * (t > .88 ? 1 - ease(seg(t, .88, 1)) : 1); const cx = L / 2;
    let s = matR(-10, -10, 80, 40) + paint(box(0, 0, 0, L, 30, 6, BLK));
    s += `<g opacity=".7">${ghost(12, 7, 6, 28, 23, 20)}</g>`;
    s += paint(box(cx - 8, 7, 6, cx + 8, 23, 20, CUB)) + past3([cx, 15, 20], '⊕');
    if (L > 45) s += pill(70, 24, 'sans lien : resté là', '#9a96b8') + pill(232, 190, 'lié : centré', '#3a7bff');
    return { s, h: [L, 15, 3], fin: t > .2 && t < .6 };
  },
  trace(t) {
    V(2.4, 140, 100); const dz = 26 * (1 - ease(seg(t, .05, .3))); const pop = t > .65; const lift = pop ? 14 * ease(seg(t, .68, .85)) : 0;
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 10, BLK)) + paint(box(12, 7, 10 + dz + lift, 28, 23, 24 + dz + lift, CUB));
    if (t > .3 && !pop) { s += past3([28, 23, 10], '⊥'); if (t > .4) { const [x, y] = P([28, 23, 10]); s += `<rect x="${x + 12}" y="${y - 12}" width="96" height="24" rx="8" fill="#fff" stroke="#3a7bff"/>${txt(x + 60, y + 4, 'posé sur : dessus', { a: 'middle', fs: 11, fill: '#1d3f8a' })}`; } }
    if (pop && t < .8) { const [x, y] = P([28, 23, 10]); const k = seg(t, .65, .8); s += `<circle cx="${x + 40 * k}" cy="${y + 10 * k}" r="${9 + 14 * k}" fill="none" stroke="#3a7bff" stroke-width="2" opacity="${1 - k}"/>`; }
    const [px, py] = P([28, 23, 10]);
    return { s, xy: t < .3 ? P([28, 23, 24 + dz]) : t < .65 ? [px, py] : [px + 40 * seg(t, .62, .7), py + 10 * seg(t, .62, .7)], on: t > .55 };
  },
  chauds(t) {
    V(2.4, 140, 96); let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 16, BLK)) + poly(ell(30, 15, 16, 4), '#1d1b3a');
    const H = [[20, 15, 16, 'centre'], [20, 0, 16, 'milieu'], [40, 15, 16, 'milieu'], [40, 30, 16, 'coin'], [30, 15, 16, 'axe']];
    const fp = [lerp(8, 38, (0.5 - 0.5 * Math.cos(t * Math.PI * 2))), lerp(26, 10, (0.5 - 0.5 * Math.cos(t * Math.PI * 2))), 16];
    let best = 0, bd = 1e9; H.forEach((h, i) => { const d = Math.hypot(h[0] - fp[0], h[1] - fp[1]); if (d < bd) { bd = d; best = i; } });
    H.forEach((h, i) => { const [x, y] = P(h); const on = i === best && bd < 7; s += `<circle cx="${x}" cy="${y}" r="${on ? 7 : 4}" fill="${on ? '#3a7bff' : '#fff'}" stroke="#24215e" stroke-width="2"/>`; });
    if (bd < 7) s += pill(236, 24, H[best][3]);
    return { s, h: bd < 7 ? H[best].slice(0, 3) : fp, fin: true };
  },
  machine(t) {
    V(2.2, 130, 100); const a = (Math.PI / 2) * (1 - ease(seg(t, .2, .55))) * (t > .88 ? ease(seg(t, .88, 1)) : 1);
    let s = matR(-8, -8, 70, 44) + poly([[0, 0, .05], [60, 0, .05], [60, 30, .05], [0, 30, .05]], '#ffffff', { op: .25 });
    s += paint(xf(boxAll(0, 0, 0, 60, 30, 4, '#ffc43d'), rotX(30, 0, a)));
    if (a < .05) s += pill(206, 24, 'couché sur sa grande face', '#1d7a4b'); else s += pill(226, 24, 'debout : instable', '#b8560f');
    return { s };
  },
  aligne(t) {
    V(2.2, 128, 100); const y = lerp(40, 0, ease(seg(t, .1, .7))) ; const near = Math.abs(y - 0) < 2.5 || Math.abs(y - 20) < 2.5; const ys = Math.abs(y) < 2.5 ? 0 : Math.abs(y - 20) < 2.5 ? 20 : y;
    let s = matR(-10, -10, 70, 50) + paint(box(0, 0, 0, 14, 14, 12, BLK)) + paint(box(40, ys, 0, 54, ys + 14, 18, CUB));
    if (near) { s += line3([0, ys, 12], [40, ys, 12], '#3a7bff', 2, '5 4') + line3([14, ys, 0], [40, ys, 0], '#3a7bff', 2, '5 4'); s += pill(236, 24, 'aligné', '#3a7bff'); }
    return { s, h: [54, ys + 14, 18], fin: true };
  },
  symetrie(t) {
    V(2.3, 130, 96); const x = 8 + 40 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)); const near = Math.abs(x - 30) < 4; const xs = near ? 30 : x;
    let s = matR(-10, -10, 70, 45) + paint(box(0, 0, 0, 60, 30, 6, BLK));
    if (near) s += poly([[30, -6, 0], [30, 36, 0], [30, 36, 18], [30, -6, 18]], '#3a7bff', { op: .2, st: '#3a7bff' });
    s += poly(ell(xs, 15, 6, 3.5), '#1d1b3a'); if (near) s += pill(236, 24, 'au milieu', '#3a7bff');
    return { s, h: [xs, 15, 6], fin: true };
  },
  orphelin(t) {
    V(2.3, 128, 100); const gone = t > .3; const fall = gone ? 6 * ease(seg(t, .3, .45)) : 0; const fixed = t > .75;
    let s = matR(-10, -10, 70, 40) + paint(box(0, 0, 0, 60, 30, 4, BLK));
    if (!gone) s += paint(box(10, 6, 4, 50, 24, 10, REL));
    s += paint(box(22, 8, 10 - fall, 38, 22, 22 - fall, CUB));
    if (!gone) s += past3([38, 22, 10], '⊥');
    else if (!fixed) { s += past3([38, 22, 10 - fall], '?', '#9a96b8'); s += pill(210, 24, 'la face visée a disparu', '#9a96b8'); if (t > .5) s += poly([[2, 2, 4.05], [58, 2, 4.05], [58, 28, 4.05], [2, 28, 4.05]], 'none', { st: '#3a7bff', sw: 2, dash: '5 4' }); }
    else { s += past3([38, 22, 4], '⊥'); s += pill(226, 24, 'posé sur la plaque', '#3a7bff'); }
    return { s, xy: t > .6 && t < .75 ? P([30, 15, 4]) : null, on: true };
  },
  accroches(t) {
    V(2.4, 130, 100); const u = ease(seg(t, .1, .6)); const wy = lerp(52, 30, u); const pt = [10, 30, 6], pt2 = [34, 30, 6];
    let s = matR(-10, -10, 60, 60) + paint(box(0, 0, 3, 44, 30, 12, '#ff8f84'));
    const glow = u > .6; [pt, pt2].forEach((p, i) => { const [x, y] = P(p); s += `<circle cx="${x}" cy="${y}" r="${glow && i === 0 ? 7 : 5}" fill="${glow && i === 0 ? '#3a7bff' : '#fff'}" stroke="#3a7bff" stroke-width="2.5"/>`; });
    s += paint(cylY(10, 6, 6, wy, wy + 4, '#24215e')); const [hx, hy] = P([10, wy + 4, 6]); s += `<circle cx="${hx}" cy="${hy}" r="4" fill="#3a7bff" stroke="#fff" stroke-width="2"/>`;
    if (u >= 1) s += pill(232, 24, 'roue accrochée', '#3a7bff');
    return { s, h: [10, wy + 4, 12], fin: t > .1 && t < .6 };
  },
  ombre(t) {
    V(2.4, 140, 104); const x = 2 + 30 * ease(seg(t, .05, .6)); const xs = Math.round(x / 10) * 10; const z = 22 * (1 - ease(seg(t, .65, .85))) + (t > .9 ? 22 * ease(seg(t, .9, 1)) : 0);
    const xx = t > .6 ? xs : x;
    let s = matR(-10, -10, 60, 45) + poly([[xs, 6, .05], [xs + 14, 6, .05], [xs + 14, 20, .05], [xs, 20, .05]], '#000', { op: .3, st: '#3a7bff', sw: 1.5 });
    s += line3([xx + 7, 13, 0], [xx + 7, 13, z], '#24215e', 1.2, '3 3') + paint(box(xx, 6, z, xx + 14, 20, z + 14, CUB));
    s += pill(236, 24, `ombre à ${xs} mm`, '#3a7bff');
    return { s, h: [xx + 14, 20, z + 14], fin: t < .6 };
  },
  repete(t) {
    V(2.0, 110, 100); const g2 = ease(seg(t, .05, .3)); const gh = t > .35 && t < .6; const real = t >= .6;
    let s = matR(-10, -10, 90, 40) + paint(box(0, 8, 0, 10, 22, 12, '#ff8f84')) + paint(box(18 * g2 + 0, 8, 0, 18 * g2 + 10, 22, 12, '#ff8f84'));
    for (let i = 2; i < 5; i++) { if (gh) s += `<g opacity=".55">${ghost(i * 18, 8, 0, i * 18 + 10, 22, 12)}</g>`; if (real) s += paint(box(i * 18, 8, 0, i * 18 + 10, 22, 12, '#ff8f84')); }
    if (t > .3) s += pill(232, 24, 'tous les 18 mm', '#3a7bff');
    return { s, xy: gh ? P([46, 15, 12]) : null, h: t < .3 ? [18 * g2 + 10, 22, 12] : null, fin: t < .3, on: t > .5 };
  },
  bulle(t) {
    V(2.4, 140, 100); const fx = lerp(48, 6, ease(seg(t, .05, .8))); const T = [[34, 15], [20, 15], [6, 15]];
    let s = matR(-10, -10, 60, 40) + paint(box(0, 0, 0, 40, 30, 8, BLK));
    let best = 0, bd = 1e9; T.forEach(([x], i) => { const d = Math.abs(x - fx); if (d < bd) { bd = d; best = i; } });
    T.forEach(([x, y], i) => { s += poly(ell(x, y, 8, 3), '#1d1b3a'); if (i === best) { const r = 3 + Math.max(0, 12 - bd); s += poly(ell(x, y, 8.05, r), '#3a7bff', { op: .25, st: '#3a7bff' }); } });
    s += pill(226, 24, 'une seule bulle à la fois', '#3a7bff');
    return { s, h: [fx, 15, 8], fin: true };
  },
  velcro(t) {
    V(2.4, 140, 100); const ang = t * Math.PI * 2; const cx = 20 + 11 * Math.cos(ang), cy = 15 + 6 * Math.sin(ang);
    let s = matR(-10, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 8, BLK)) + poly([[6, 6, 8.05], [34, 6, 8.05], [34, 24, 8.05], [6, 24, 8.05]], 'url(#vel)', { st: '#3a7bff', sw: 2 });
    s += paint(cylZ(cx, cy, 4, 8, 20, CUB));
    s += pill(226, 24, 'accroché à la zone', '#3a7bff');
    return { s, h: [cx + 4, cy, 20], fin: true };
  },
  detrompeur(t) {
    V(2.4, 140, 96); const wrong = t < .45; const a = wrong ? 0 : Math.PI * ease(seg(t, .45, .6)); const dz = wrong ? 18 - 4 * ease(seg(t, .1, .3)) + 4 * ease(seg(t, .32, .42)) : 18 * (1 - ease(seg(t, .62, .85)));
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 10, BLK)) + poly([[10, 8, 10.05], [30, 8, 10.05], [30, 22, 10.05], [16, 22, 10.05], [10, 16, 10.05]], '#1d1b3a');
    const key = [[10, 8], [30, 8], [30, 22], [16, 22], [10, 16]].map(([x, y]) => { const ux = x - 20, uy = y - 15; return [20 + ux * Math.cos(a) - uy * Math.sin(a), 15 + ux * Math.sin(a) + uy * Math.cos(a)]; });
    const kp = wrong ? key.map(([x, y]) => [40 - x, y]) : key;
    s += paint(prism(kp, 10 + dz, 22 + dz, '#9cc0ff'));
    if (wrong && t > .25) s += pill(232, 24, 'pas dans ce sens', '#c0271b'); if (t > .85) s += pill(232, 24, 'clic', '#1d7a4b');
    return { s };
  },
  tour(t) {
    V(2.3, 140, 118); const gap = 6 * (1 - ease(seg(t, .45, .65))) * (t > .9 ? 0 : 1) + (t > .9 ? 6 : 0) * 0; const linked = t > .65;
    let s = matR(-12, -10, 50, 40) + paint(box(0, 0, 0, 30, 24, 10, BLK)) + past3([30, 24, 10], '⊥');
    s += paint(box(4, 4, 10, 26, 20, 18, CUB)); s += past3([26, 20, 18], '⊥');
    const blink = !linked && Math.sin(t * 40) > 0;
    s += paint(box(8, 6, 18 + gap, 22, 18, 30 + gap, blink ? '#ff6b5b' : '#ff8f84'));
    if (linked) s += past3([22, 18, 18], '⊥');
    s += pill(232, 24, linked ? 'rien ne flotte' : 'une pièce flotte', linked ? '#1d7a4b' : '#c0271b');
    return { s, h: [22, 18, 30 + gap], fin: t > .45 && t < .65 };
  },
  ressort(t) {
    V(2.4, 140, 100); const u = seg(t, .05, .55); const px = lerp(56, 32, ease(u)); const snap = t > .55; const xx = snap ? 22 : px;
    let s = matR(-10, -10, 75, 45) + paint(box(0, 0, 0, 22, 30, 16, BLK));
    if (!snap) { const a = P([22, 15, 8]), b = P([xx, 15, 8]); const n = 10; let d = `M${a[0]} ${a[1]}`; for (let i = 1; i < n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n + (i % 2 ? -6 : 6); d += ` L${x} ${y}`; } d += ` L${b[0]} ${b[1]}`; s += `<path d="${d}" fill="none" stroke="#3a7bff" stroke-width="2.5"/>`; }
    s += paint(box(xx, 4, 0, xx + 16, 26, 16, CUB)); if (snap) s += pill(236, 24, 'clac', '#3a7bff');
    return { s, h: snap ? null : [xx + 16, 26, 8], fin: true };
  },
  matiere(t) {
    const th = 3 + 3 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2)); const k = 7; let s = `<rect width="300" height="210" fill="#f3efe6"/><rect x="30" y="70" width="240" height="90" rx="6" fill="#e9c38a" stroke="#24215e" stroke-width="2"/>`;
    for (const x of [80, 150, 220]) s += `<rect x="${x - th * k / 2}" y="70" width="${th * k}" height="40" fill="#f3efe6" stroke="#24215e" stroke-width="2"/>`;
    s += `<rect x="96" y="20" width="108" height="30" rx="10" fill="#fff" stroke="#3a7bff" stroke-width="2"/>${txt(150, 40, `épaisseur ${th.toFixed(1).replace('.', ',')}`, { a: 'middle', fs: 12.5, fill: '#1d3f8a' })}`;
    for (const x of [80, 150, 220]) s += `<path d="M150 50 C150 60 ${x} 56 ${x} 70" fill="none" stroke="#3a7bff" stroke-width="1.5" stroke-dasharray="3 3"/>`;
    s += pill(150, 186, 'les 3 encoches suivent', '#3a7bff');
    return { s };
  },
  cible(t) {
    V(2.4, 140, 96); const step = Math.floor(t * 3) % 3; const T = [[10, 15], [22, 15], [34, 15]];
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 44, 30, 10, BLK)) + paint(box(14, 8, 24, 30, 22, 34, CUB));
    T.forEach(([x, y], i) => { s += poly(ell(x, y, 10, 3), '#1d1b3a'); if (i === step) s += poly(ell(x, y, 10.05, 6), 'none', { st: '#3a7bff', sw: 3 }); });
    s += line3([22, 15, 24], [T[step][0], T[step][1], 10], '#3a7bff', 1.5, '3 3');
    s += pill(232, 24, `cible ${step + 1} / 3`, '#3a7bff');
    return { s, h: [30, 22, 34], fin: true };
  },
  plan(t) {
    V(2.4, 120, 96); const on = t > .35 && t < .9;
    let s = matR(-12, -10, 55, 45) + paint(box(0, 0, 0, 40, 30, 20, BLK));
    if (on) { for (let y = 0; y <= 30; y += 5) s += line3([40.05, y, 0], [40.05, y, 20], '#3a7bff', .8); for (let z = 0; z <= 20; z += 5) s += line3([40.05, 0, z], [40.05, 30, z], '#3a7bff', .8); s += pill(226, 24, 'je dessine sur ce flanc', '#3a7bff'); }
    return { s, h: [40, 15, 10], fin: t > .25 && t < .4 };
  },
  cadenas(t) {
    const free = t > .5; const raw = 10 + 6 * seg(t % .5, .05, .45); const v = free ? raw : Math.round(raw);
    let s = `<rect width="300" height="210" fill="#f3efe6"/><line x1="40" y1="110" x2="260" y2="110" stroke="#24215e" stroke-width="3"/>`;
    for (let m = 10; m <= 16; m += free ? .5 : 1) { const x = 40 + (m - 10) / 6 * 220; s += `<line x1="${x}" y1="${110 - (m % 1 ? 5 : 9)}" x2="${x}" y2="110" stroke="#24215e" stroke-width="2"/>`; }
    const x = 40 + (v - 10) / 6 * 220; s += `<circle cx="${x}" cy="110" r="10" fill="#ffc43d" stroke="#24215e" stroke-width="2.5"/>`;
    s += pill(150, 60, `${free ? v.toFixed(1).replace('.', ',') : v} mm`, free ? '#24215e' : '#3a7bff');
    s += `<g transform="translate(140 150)">${icon(free ? 'lock' : 'lock', 10, 10, 26)}</g>` + txt(150, 194, free ? 'sans aimant : au dixième' : 'aimanté au millimètre', { a: 'middle', fs: 12.5 });
    if (free) s += `<line x1="137" y1="148" x2="163" y2="174" stroke="#c0271b" stroke-width="3"/>`;
    return { s, xy: [x, 110], on: true };
  },
};
