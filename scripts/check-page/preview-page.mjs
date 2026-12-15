// The GPU preview band of a check page (#497), bundled by build.mjs (`previewBand`) into the page as an inline script.
//
// Two parts, either of which may be absent:
//   * the pictures: for each setting, the preview and the exact part drawn from the same camera by
//     test/testPreviewDraw.cjs (PREVIEW_SPEC_OUT), with the pixels that differ in red on the exact part, and their counts;
//   * the live panel: a document's part drawn by `createPreview` (WebGL 2) from the plan of its preview tree, with one
//     slider per number input. A change computes the tree and the plan (`Graph.previewTree`, `PreviewPlans.plan`: no
//     solid is built and no Boolean is run) and hands the plan to the drawing; nothing else is rebuilt, and the exact part
//     is never built on this page. The panel shows what each change cost and how far apart the frames are.
//
// The band's data holds the document as it is in the repository and no mesh: the operands' display meshes are made in the
// browser. Every value from the document is set as text.
import { Graph, PreviewPlans } from '../../dist/index.js';
import { createPreview } from '../../packages/draw-three/src/Preview.ts';
import { inputsOf, withValues } from './configurator-page.mjs';
import { format, snap } from '../../editor/controls/math.ts';

/** How far a prism's display mesh may be from its arcs, in mm: the tolerance the pictures' spec draws at. */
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

/** The centre and the radius of the box of a plan's first operand as it is placed (the part's body: the tools reach past the part). */
export function frameOf(plan) {
	const v = PreviewPlans.vertices(plan.leaves[0]), lo = [ Infinity, Infinity, Infinity ], hi = [ -Infinity, -Infinity, -Infinity ];
	for (let i = 0; i < v.length; i++) { lo[i % 3] = Math.min(lo[i % 3], v[i]); hi[i % 3] = Math.max(hi[i % 3], v[i]); }
	return { center: [ 0, 1, 2 ].map(k => (lo[k] + hi[k]) / 2), radius: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 };
}

/** The pictures: one row per setting, the preview beside the exact part with the differing pixels in red. */
function pictures(P, box, lead) {
	const pct = s => (100 * s.differing / s.part).toFixed(3) + ' %';
	lead.textContent = 'At ' + P.settings.length + ' settings, the GPU preview (left, dimmed) and the exact part (right) drawn from the same camera, ' + P.width + ' by ' + P.height
		+ ' pixels. The pixels that differ are red on the exact part: a pixel differs when only one of the two covers it, when the depths are more than ' + P.depth
		+ ' mm apart, or when the normals are more than ' + P.angle + ' degrees apart. The counts are those of ' + P.spec + ', recounted from the pictures when the page was built.';
	for (const s of P.settings) {
		const fig = (src, cap) => el('figure', null, el('img', { src, alt: cap, loading: 'lazy' }), el('figcaption', { textContent: cap }));
		const count = el('p', { className: 'count', textContent: s.differing + ' of the part\'s ' + s.part + ' pixels differ (' + pct(s) + '): ' + s.cover + ' covered by one only, ' + s.deep + ' deeper, ' + s.turned
			+ ' turned; ' + (s.offEdge === 0 ? 'all within 2 px of an edge.' : s.offEdge + ' further than 2 px from an edge.') });
		if (s.offEdge > 0 || s.differing / s.part >= P.limit) count.classList.add('changed');
		box.append(el('div', { className: 'pair pv-pair' }, el('h4', { textContent: s.output }),
			el('div', { className: 'two-up' }, fig(s.preview, 'Preview (GPU, before the part is computed)'), fig(s.diff, 'Exact part, differing pixels in red')), count));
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
	$('pv-live-lead').textContent = 'Drag a slider: the picture below is drawn by your device\'s GPU from the part\'s operands (' + L.name + ', output "' + L.output + '", ' + L.file + ' at ' + L.commit.short
		+ '). Each change computes the operands\' places and sizes and nothing else: no solid is built, no Boolean is run, and the exact part is not built on this page. Drag the picture to turn it.';
	box.prepend(canvas);
	let view;
	try {
		view = createPreview(canvas, { maxPixelRatio: 2, fov: FOV, color: '#8fa7bf', background: '#ffffff', dim: DIM });
	} catch (e) {
		status.textContent = 'This browser gave no WebGL 2 context, so the live preview cannot draw here (' + (e && e.message ? e.message : e) + '). The pictures above still hold.';
		return null;
	}
	const graph = new Graph(), inputs = inputsOf(L.doc), values = {};
	for (const i of inputs) values[i.id] = i.value;
	const cam = { yaw: -2.4, pitch: 0.6, center: [ 0, 0, 0 ], radius: 50 };
	let plan = null, dirty = true, fitted = false, lastFrame = null, dragging = false, changes = 0;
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
		const next = PreviewPlans.plan(tree, { tolerance: TOLERANCE, previous: plan === null ? undefined : plan, maxVectors: view.uniformVectors() - 24 });
		if (next.unsupported != null) { last.error = 'No preview at these values: ' + next.unsupported; return; }
		const t2 = performance.now();
		last.cost = view.update(next);
		plan = next;
		if (!fitted) { const f = frameOf(plan); cam.center = f.center; cam.radius = f.radius; fitted = true; }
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
		row('Operands', String(plan.leaves.length) + ', decided per pixel by formula');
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
			values[i.id] = snap(Number(slider.value), r.step);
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
		state: () => ({ changes, cost: last.cost, error: last.error, ms: last.tree + last.plan + last.draw, intervals: intervals.length, operands: plan === null ? 0 : plan.leaves.length, pending: dirty }),
		/** A data picture of the preview as it stands (`Preview.image`): its size and how many pixels the part covers. */
		covered: () => { const im = view.image('leaf'); let n = 0; for (let k = 3; k < im.data.length; k += 4) if (im.data[k] > 0) n++; return { width: im.width, height: im.height, covered: n }; },
	};
}
