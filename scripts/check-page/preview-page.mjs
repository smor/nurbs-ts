// The GPU preview band of a check page (#497), bundled by build.mjs (`previewBand`) into the page as an inline script.
//
// Two parts, either of which may be absent:
//   * the pictures: for each setting, the preview and the exact part drawn from the same camera by
//     test/testPreviewDraw.cjs (PREVIEW_SPEC_OUT), with the pixels that differ in red on the exact part, and their counts;
//   * the live panel: a document's part drawn by `createRayPreview` (WebGL 2, the editor's ray caster: each operand from
//     its formula, with no mesh) from the plan of its preview tree, with one slider per number input. A change computes
//     the tree and the plan (`Graph.previewTree`, `PreviewPlans.plan` with `trace`: no solid is built and no Boolean is
//     run) and hands the plan to the drawing; nothing else is rebuilt, and the exact part is never built on this page.
//     The panel shows what each change cost and how far apart the frames are.
//
// The band's data holds the document as it is in the repository and no mesh. Every value from the document is set as text.
import { Graph, PreviewPlans } from '../../dist/index.js';
import { createRayPreview } from '../../packages/draw-three/src/RayPreview.ts';
import { inputsOf, withValues } from './configurator-page.mjs';
import { format, snap } from '../../editor/controls/math.ts';

/** The plan's tolerance, in mm, as the pictures' spec makes its plans (the ray caster draws the arcs themselves). */
const TOLERANCE = 0.01;
/** How much of the part's colour the preview keeps (`PreviewOptions.dim`): dimmed, so that it is not taken for the exact part. */
const DIM = 0.6;
/** The camera's vertical field of view, in degrees, as the page's other views. */
const FOV = 35;
/** How many of the latest frame intervals and costs the readout's medians are taken over. */
const KEPT = 30;

const el = (tag, props, ...kids) => { const e = document.createElement(tag); Object.assign(e, props || {}); kids.forEach(k => e.append(k)); return e; };
const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length === 0 ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const ms = x => (x < 10 ? x.toFixed(1) : x.toFixed(0)) + ' ms';

/**
 * The leaves whose box bounds the part, read from the Boolean form: every operand of a union or an intersection (an
 * intersection lies inside each, so their joint box is conservative), and only the body of a difference (the tools
 * reach past the part).
 */
export function bodyLeaves(form) {
	if (typeof form === 'number') return [ form ];
	if (form.op === 'difference') return bodyLeaves(form.of[0]);
	return form.of.flatMap(bodyLeaves);
}

/**
 * The points whose box holds a shape, in its own frame (no mesh: a ray caster's plan has none): a box's corners, a
 * cylinder's ends grown by its radius, a prism's outline at its two heights, and for the shapes made of NURBS curves their
 * control points (a curve with positive weights stays within them), turned or swept as the shape is.
 */
function hullOf(s) {
	const corners = (lo, hi) => { const out = []; for (let c = 0; c < 8; c++) out.push([ c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2] ]); return out; };
	const xy = pieces => pieces.flatMap(q => q.curve.controlPoints.map(h => [ h[0] / h[3], h[1] / h[3] ]));
	switch (s.kind) {
		case 'box': return corners(s.min, s.max);
		case 'cylinder': return corners([ 0, 1, 2 ].map(i => Math.min(s.from[i], s.to[i]) - s.radius), [ 0, 1, 2 ].map(i => Math.max(s.from[i], s.to[i]) + s.radius));
		case 'cone': { const r = Math.max(s.radius, s.top); return corners([ -r, -r, 0 ], [ r, r, s.height ]); }
		case 'prism': return s.outline.flatMap(p => [ [ p[0], p[1], 0 ], [ p[0], p[1], s.height ] ]);
		case 'revolution': { const m = xy(s.pieces), r = Math.max(...m.map(p => Math.abs(p[0]))); return corners([ -r, -r, Math.min(...m.map(p => p[1])) ], [ r, r, Math.max(...m.map(p => p[1])) ]); }
		case 'extrusion': return xy(s.pieces).flatMap(p => [ [ p[0], p[1], s.z0 ], [ p[0], p[1], s.z1 ] ]);
		case 'tube': {
			const pts = s.spine.controlPoints.map(h => [ h[0] / h[3], h[1] / h[3], h[2] / h[3] ]);
			return corners([ 0, 1, 2 ].map(i => Math.min(...pts.map(p => p[i])) - s.radius), [ 0, 1, 2 ].map(i => Math.max(...pts.map(p => p[i])) + s.radius));
		}
		case 'polyhedron': return s.faces.flatMap(f => f.points);
		default: throw new Error('the check page knows no box for a ' + s.kind);
	}
}

/** The centre and the radius of the box round a preview tree's body operands as they are placed (`bodyLeaves` of its form). */
export function frameOf(tree) {
	const lo = [ Infinity, Infinity, Infinity ], hi = [ -Infinity, -Infinity, -Infinity ];
	for (const j of bodyLeaves(tree.form)) {
		const m = tree.leaves[j].matrix;
		for (const p of hullOf(tree.leaves[j].shape)) for (let i = 0; i < 3; i++) {
			const v = m[i][0] * p[0] + m[i][1] * p[1] + m[i][2] * p[2] + m[i][3];
			lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v);
		}
	}
	return { center: [ 0, 1, 2 ].map(k => (lo[k] + hi[k]) / 2), radius: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 };
}

/** How far round a picture's part its crop reaches, and the radius of the ring drawn round a differing pixel, in the picture's pixels. */
const MARGIN = 12, RING = 7;

/**
 * A picture drawn on a canvas, cropped to `box` (or, when `box` is null, to the box of its pixels that are not the white
 * background, grown by MARGIN, which is then returned for the picture beside it). With `rings`, every pixel that is pure red (a differing
 * pixel, as the drawing spec marks it) gets a red ring of radius RING, so that a single pixel can be seen on a phone;
 * the canvas's `data-marks` is their count. Resolves with the box once drawn.
 */
function cropped(canvas, src, box, rings) {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onerror = () => reject(new Error('a picture could not be read'));
		img.onload = () => {
			const w = img.naturalWidth, h = img.naturalHeight, whole = el('canvas', { width: w, height: h }), g = whole.getContext('2d');
			g.drawImage(img, 0, 0);
			const px = g.getImageData(0, 0, w, h).data, marks = [];
			let x0 = w, y0 = h, x1 = -1, y1 = -1;
			for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
				const i = 4 * (y * w + x), r = px[i], gr = px[i + 1], b = px[i + 2];
				if (r === 255 && gr === 255 && b === 255) continue;
				if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
				if (rings && r === 255 && gr === 0 && b === 0) marks.push([ x, y ]);
			}
			const c = box ?? (x1 < 0 ? { x: 0, y: 0, w, h } : { x: Math.max(0, x0 - MARGIN), y: Math.max(0, y0 - MARGIN), w: Math.min(w, x1 + 1 + MARGIN) - Math.max(0, x0 - MARGIN), h: Math.min(h, y1 + 1 + MARGIN) - Math.max(0, y0 - MARGIN) });
			canvas.width = c.w; canvas.height = c.h;
			const out = canvas.getContext('2d');
			out.drawImage(whole, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
			out.strokeStyle = '#e0101c'; out.lineWidth = 1.5;
			for (const [ x, y ] of marks) { out.beginPath(); out.arc(x - c.x + 0.5, y - c.y + 0.5, RING, 0, 2 * Math.PI); out.stroke(); }
			if (rings) canvas.dataset.marks = String(marks.length);
			resolve(c);
		};
		img.src = src;
	});
}

/** The pictures: one row per setting, the preview beside the exact part with the differing pixels in red, both cropped to the part. */
function pictures(P, box, lead) {
	const pct = s => (100 * s.differing / s.part).toFixed(3) + ' %';
	lead.textContent = 'At ' + P.settings.length + ' settings, the GPU preview (left, dimmed) and the exact part (right) drawn from the same camera, ' + P.width + ' by ' + P.height
		+ ' pixels, shown cropped to the part. The pixels that differ are red on the exact part, each with a red ring round it so that it can be seen: a pixel differs when only one of the two covers it, when the depths are more than ' + P.depth
		+ ' mm apart, or when the normals are more than ' + P.angle + ' degrees apart. The counts are those of ' + P.spec + ', recounted from the pictures when the page was built.';
	for (const s of P.settings) {
		const left = el('canvas', { className: 'pv-pic' }), right = el('canvas', { className: 'pv-pic' });
		left.setAttribute('role', 'img'); right.setAttribute('role', 'img');
		left.setAttribute('aria-label', 'The preview at ' + s.output); right.setAttribute('aria-label', 'The exact part at ' + s.output + ', differing pixels ringed in red');
		const fig = (pic, cap) => el('figure', null, pic, el('figcaption', { textContent: cap }));
		const count = el('p', { className: 'count', textContent: s.differing + ' of the part\'s ' + s.part + ' pixels differ (' + pct(s) + '): ' + s.cover + ' covered by one only, ' + s.deep + ' deeper, ' + s.turned
			+ ' turned; ' + (s.offEdge === 0 ? 'all within 2 px of an edge.' : s.offEdge + ' further than 2 px from an edge.') });
		if (s.offEdge > 0 || s.differing / s.part >= P.limit) count.classList.add('changed');
		box.append(el('div', { className: 'pair pv-pair' }, el('h4', { textContent: s.output }),
			el('div', { className: 'two-up' }, fig(left, 'Preview (GPU, before the part is computed)'), fig(right, 'Exact part, differing pixels ringed in red')), count));
		// the exact part's crop is the preview's too, so the two can be compared by eye
		cropped(right, s.diff, null, true).then(c => cropped(left, s.preview, c, false)).catch(e => { count.textContent += ' (' + e.message + ')'; });
	}
}

/**
 * Starts the band. `P` is the page data's `preview`: `pictures` (or null) and `live` (or null): `{ file, name, output,
 * doc, commit }`. Returns the live panel's handle (for the page's test), or null when there is none or it cannot draw.
 */
export function start(P) {
	const $ = id => document.getElementById(id);
	if (P.pictures) pictures(P.pictures, $('pv-pictures'), $('pv-pictures-lead')); else $('pv-pictures-block').hidden = true;
	const L = P.live;
	if (!L) { $('pv-live-block').hidden = true; return null; }
	const status = $('pv-status'), read = $('pv-read'), panel = $('pv-inputs'), box = $('pv-view'), canvas = el('canvas');
	$('pv-live-lead').textContent = 'Drag a slider: the picture below is drawn by your device\'s GPU from the part\'s operands, one ray per pixel against their exact formulas (' + L.name + ', output "' + L.output + '", ' + L.file + ' at ' + L.commit.short
		+ '). Each change computes the operands\' places and sizes and nothing else: no solid is built, no Boolean is run, and the exact part is not built on this page. Drag the picture to turn it.';
	box.prepend(canvas);
	const graph = new Graph(), inputs = inputsOf(L.doc), values = {};
	for (const i of inputs) values[i.id] = i.value;
	let view;
	try {
		view = createRayPreview(canvas, { maxPixelRatio: 2, fov: FOV, color: '#8fa7bf', background: '#ffffff', dim: DIM });
	} catch (e) {
		// the sliders are still shown, greyed, so that the reader sees what the panel would do, and why it cannot here
		status.textContent = 'This browser gave no WebGL 2 context, so the live preview cannot draw here (' + (e && e.message ? e.message : e) + '). Open this page in a browser that has WebGL 2 (Chrome, Safari or Firefox opened directly, outside an app). The pictures above still hold.';
		status.classList.add('bad');
		for (const i of inputs) {
			const r = i.range;
			panel.append(el('div', { className: 'cfg-row pv-row' }, el('label', { textContent: i.label }), el('input', { type: 'range', min: String(r.min), max: String(r.max), step: String(r.step), value: String(i.value), disabled: true })));
		}
		return null;
	}
	const cam = { yaw: -2.4, pitch: 0.6, center: [ 0, 0, 0 ], radius: 50 };
	let plan = null, operands = 0, dirty = true, fitted = false, lastFrame = null, dragging = false, changes = 0;
	const last = { cost: null, tree: 0, plan: 0, draw: 0, error: null };
	const intervals = [], totals = [];

	const place = () => {
		const d = 3.2 * cam.radius, c = cam.center;
		view.camera({ position: [ c[0] + d * Math.cos(cam.pitch) * Math.cos(cam.yaw), c[1] + d * Math.cos(cam.pitch) * Math.sin(cam.yaw), c[2] + d * Math.sin(cam.pitch) ], target: c,
			near: Math.max(d - 2.5 * cam.radius, cam.radius / 100), far: d + 2.5 * cam.radius });
	};
	const size = () => { const w = box.clientWidth, h = box.clientHeight; if (w > 0 && h > 0) { view.size(w, h); dirty = true; } };
	// one change: the tree, the plan, the drawing's update; what it cost is kept for the readout
	const compute = () => {
		const t0 = performance.now();
		let tree;
		try {
			tree = graph.previewTree(withValues(L.doc, values), { output: L.output });
		} catch (e) {
			last.error = 'No preview at these values, as the exact part would be refused: ' + (e && e.message ? e.message : e);
			return;
		}
		const t1 = performance.now();
		const next = PreviewPlans.plan(tree, { tolerance: TOLERANCE, previous: plan === null ? undefined : plan, maxVectors: view.uniformVectors() - 24, trace: true });
		if (next.unsupported != null) { last.error = 'No preview at these values: ' + next.unsupported; return; }
		const t2 = performance.now();
		last.cost = view.update(next);
		plan = next;
		operands = tree.leaves.length;
		if (!fitted) { const f = frameOf(tree); cam.center = f.center; cam.radius = f.radius; fitted = true; }
		place();
		view.render();
		const t3 = performance.now();
		last.error = null; last.tree = t1 - t0; last.plan = t2 - t1; last.draw = t3 - t2;
		totals.push(t3 - t0); if (totals.length > KEPT) totals.shift();
		changes++;
	};
	const report = () => {
		status.textContent = last.error ?? '';
		status.classList.toggle('bad', last.error !== null);
		if (last.cost === null) return;
		const what = { uniforms: 'numbers alone (uniforms)', meshes: 'numbers and an outline\'s display mesh', program: 'the shader built (the first picture, or another tree)' }[last.cost];
		read.textContent = '';
		const row = (k, v) => read.append(el('dt', { textContent: k }), el('dd', { textContent: v }));
		row('The last change sent', what);
		row('It took', ms(last.tree + last.plan + last.draw) + ' on this device: ' + ms(last.tree) + ' for the operands, ' + ms(last.plan) + ' for the plan, ' + ms(last.draw) + ' to hand it to the GPU');
		row('Median of the last ' + totals.length + ' changes', ms(median(totals)));
		row('Frames while dragging', intervals.length < 2 ? 'drag a slider to measure' : ms(median(intervals)) + ' apart (median of ' + intervals.length + '; ' + (1000 / median(intervals)).toFixed(0) + ' frames a second)');
		row('Operands', String(operands) + ', each ray crossed with their formulas');
	};
	const frame = now => {
		if (dirty) {
			dirty = false;
			// the time between two frames that each drew a change: what the finger sees while it drags
			if (dragging && lastFrame !== null) { intervals.push(now - lastFrame); if (intervals.length > KEPT) intervals.shift(); }
			lastFrame = now;
			compute();
			report();
		} else lastFrame = null;
		requestAnimationFrame(frame);
	};

	for (const i of inputs) {
		const r = i.range, id = 'pv-in-' + i.id;
		const slider = el('input', { type: 'range', id, min: String(r.min), max: String(r.max), step: String(r.step), value: String(i.value) });
		const out = el('output', { textContent: format(i.value, r.step) + (i.unit ? ' ' + i.unit : '') });
		slider.addEventListener('input', () => {
			values[i.id] = snap(Number(slider.value), r.step, r.min);
			out.textContent = format(values[i.id], r.step) + (i.unit ? ' ' + i.unit : '');
			dragging = true; dirty = true;
		});
		slider.addEventListener('change', () => { dragging = false; });
		panel.append(el('div', { className: 'cfg-row pv-row' }, el('label', { htmlFor: id, textContent: i.label + (i.own ? '' : ' (range guessed)') }), slider, out));
	}
	// turning the picture: the camera alone moves, the plan stays
	let grab = null;
	canvas.addEventListener('pointerdown', e => { grab = { x: e.clientX, y: e.clientY, yaw: cam.yaw, pitch: cam.pitch }; canvas.setPointerCapture(e.pointerId); });
	canvas.addEventListener('pointermove', e => {
		if (grab === null) return;
		cam.yaw = grab.yaw - (e.clientX - grab.x) * 0.01;
		cam.pitch = Math.max(-1.5, Math.min(1.5, grab.pitch + (e.clientY - grab.y) * 0.01));
		if (plan !== null) { place(); view.render(); }
	});
	const drop = () => { grab = null; };
	canvas.addEventListener('pointerup', drop);
	canvas.addEventListener('pointercancel', drop);
	$('pv-fit').addEventListener('click', () => { fitted = false; dirty = true; });
	new ResizeObserver(size).observe(box);
	size();
	requestAnimationFrame(frame);

	return {
		/** The inputs, as the sliders have them. */
		inputs: () => inputs.map(i => ({ id: i.id, value: values[i.id], min: i.range.min, max: i.range.max, step: i.range.step })),
		/** How many changes were drawn, what the last one cost, its error if it had one, and the frame intervals measured. */
		state: () => ({ changes, cost: last.cost, error: last.error, ms: last.tree + last.plan + last.draw, intervals: intervals.length, operands, pending: dirty }),
		/** A data picture of the preview as it stands (`Preview.image`): its size and how many pixels the part covers. */
		covered: () => { const im = view.image('leaf'); let n = 0; for (let k = 3; k < im.data.length; k += 4) if (im.data[k] > 0) n++; return { width: im.width, height: im.height, covered: n }; },
	};
}
