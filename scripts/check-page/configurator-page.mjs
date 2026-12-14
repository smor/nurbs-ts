// The configurator band of a check page (#411), bundled by build.mjs into the page as an inline script. For each document
// given with `--configurator`, one slider per number input, and per build (this one, and the `--before` build when one
// was given) a worker made from that build's bundled library (configurator-worker.mjs, from a Blob URL), a 3D view, a
// readout (verdict, closed, holes, volume) and a "Download STL" button. Each change is sent to every build's worker; a
// change made while one is still building ends that worker and starts a new one, so the latest values always win. The
// readouts of the two builds are compared once both have built the same values, and what differs is highlighted.
//
// The page holds no mesh for this band: every mesh is built in the browser. Every value from the documents is set as text.
import { format, resolve, snap } from '../../editor/controls/math.ts';
import { creased } from './creases.mjs';

/** Two volumes count as the same within this fraction of the larger one (data.mjs VOLUME_RTOL, the round-off of the sum). */
const VOLUME_RTOL = 1e-9;

/**
 * The number inputs of a document: its `number` nodes whose value is a number written as such (a node whose value is a
 * formula is computed, not set). Each gets its label, its unit and its range: the document's own (`view.params[id]`, as
 * the editor keeps it) when it gives one, else a guess around the value, as the editor makes it (editor/controls/math.ts
 * `resolve`).
 */
export function inputsOf(doc) {
	const params = (doc.view && doc.view.params) || {};
	return Object.entries(doc.nodes || {}).filter(([ , n ]) => n.type === 'number' && n.in && typeof n.in.value === 'number' && isFinite(n.in.value)).map(([ id, n ]) => {
		const p = params[id] || {}, given = {};
		for (const k of [ 'min', 'max', 'step' ]) if (typeof p[k] === 'number' && isFinite(p[k])) given[k] = p[k];
		return { id, label: typeof n.label === 'string' && n.label ? n.label : id, unit: typeof p.unit === 'string' ? p.unit : '', value: n.in.value, range: resolve(n.in.value, given, false, false), own: Object.keys(given).length > 0 };
	});
}

/** The document with the inputs set to the values (a copy; the original is never changed). */
export function withValues(doc, values) {
	const d = JSON.parse(JSON.stringify(doc));
	for (const [ id, v ] of Object.entries(values)) d.nodes[id].in.value = v;
	return d;
}

/** The fields of two readouts that differ: `verdict`, `closed`, `genus` exactly, `volume` beyond VOLUME_RTOL, `error`. */
export function differences(a, b) {
	const out = [];
	if (a.ok !== b.ok || (!a.ok && a.error !== b.error)) out.push('error');
	if (!a.ok || !b.ok) return out;
	for (const k of [ 'verdict', 'closed' ]) if (a[k] !== b[k]) out.push(k);
	if (!(a.genus === b.genus || (Number.isNaN(a.genus) && Number.isNaN(b.genus)))) out.push('genus');
	if (a.volume === null || b.volume === null ? a.volume !== b.volume : Math.abs(a.volume - b.volume) > VOLUME_RTOL * Math.max(Math.abs(a.volume), Math.abs(b.volume))) out.push('volume');
	return out;
}

const el = (tag, props, ...kids) => { const e = document.createElement(tag); Object.assign(e, props || {}); kids.forEach(k => e.append(k)); return e; };
const kb = n => (n / 1024).toLocaleString('en-GB', { maximumFractionDigits: 0 }) + ' KB';
const vol = v => v === null ? '—' : v.toLocaleString('en-GB', { maximumFractionDigits: 3 }) + ' mm³';
const keyOf = values => JSON.stringify(values);

/** A build's worker, which can be ended and started again: `send` posts a message, `reset` ends a running evaluation. */
function workerOf(source, onMessage, onError) {
	const url = URL.createObjectURL(new Blob([ source ], { type: 'text/javascript' }));
	let w = null;
	const start = () => {
		w = new Worker(url);
		w.onmessage = e => onMessage(e.data);
		w.onerror = e => { e.preventDefault(); onError(e.message || 'the worker failed'); };
	};
	start();
	return { send: (m, transfer) => w.postMessage(m, transfer || []), reset: () => { w.terminate(); start(); } };
}

/** The 3D view of one side: three.js when the page loaded it, the part drawn with its open edges in red. */
function viewOf(box, shared) {
	const T3 = window.THREE, hint = el('span', { className: 'hint' });
	box.append(hint);
	if (!T3) { hint.textContent = 'The 3D view could not load; the readout below still holds.'; return { show() {}, draw() {} }; }
	const cv = el('canvas');
	box.prepend(cv);
	let renderer;
	try { renderer = new T3.WebGLRenderer({ canvas: cv, antialias: true }); } catch { hint.textContent = 'This browser has no WebGL; the readout below still holds.'; return { show() {}, draw() {} }; }
	renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
	renderer.localClippingEnabled = true;
	const scene = new T3.Scene(), cam = new T3.PerspectiveCamera(35, 0, 0.1, 10000);
	scene.add(new T3.HemisphereLight(0xffffff, 0x444455, 0.75));
	const sun = new T3.DirectionalLight(0xffffff, 0.7); sun.position.set(1, 2, 1.5); scene.add(sun);
	const turn = new T3.Group(); turn.rotation.x = -Math.PI / 2; scene.add(turn);
	const plane = new T3.Plane(new T3.Vector3(-1, 0, 0), 0);
	let part = null, lines = null;
	const bg = () => { const s = getComputedStyle(box).backgroundColor; renderer.setClearColor(new T3.Color(s.startsWith('rgb') ? s : '#f4f6f9')); };
	const draw = () => {
		// the bounding sphere fitted in the narrower of the two fields of view, once per document
		if (shared.dist === null && cam.aspect > 0) { const v = cam.fov * Math.PI / 360, h = Math.atan(Math.tan(v) * cam.aspect); shared.dist = shared.rad / Math.sin(Math.min(v, h)) * 1.1; }
		const { yaw, pitch } = shared, dist = shared.dist ?? 100;
		cam.position.set(dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), dist * Math.cos(pitch) * Math.cos(yaw));
		cam.lookAt(0, 0, 0);
		cam.near = shared.rad / 50; cam.far = shared.rad * 50; cam.updateProjectionMatrix();
		if (part) part.material.clippingPlanes = shared.cut ? [ plane ] : [];
		renderer.render(scene, cam);
	};
	const size = () => { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; bg(); draw(); };
	new ResizeObserver(size).observe(box);
	new MutationObserver(() => { bg(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: [ 'data-theme' ] });
	window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { bg(); draw(); });
	const show = r => {
		for (const o of [ part, lines ]) if (o) { turn.remove(o); o.geometry.dispose(); o.material.dispose(); }
		part = lines = null;
		hint.textContent = '';
		if (r && r.ok && r.positions) {
			// sharp edges between faces, smooth inside a curved face (#427, creases.mjs)
			const g = new T3.BufferGeometry(), c = creased(r.positions, r.index);
			g.setAttribute('position', new T3.BufferAttribute(c.positions, 3));
			g.setAttribute('normal', new T3.BufferAttribute(c.normals, 3));
			g.translate(-shared.center[0], -shared.center[1], -shared.center[2]);
			part = new T3.Mesh(g, new T3.MeshStandardMaterial({ color: 0x8fa9c4, roughness: 0.55, metalness: 0.05, side: T3.DoubleSide }));
			turn.add(part);
			if (r.open.length) {
				const lg = new T3.BufferGeometry();
				lg.setAttribute('position', new T3.BufferAttribute(r.open, 3));
				lg.translate(-shared.center[0], -shared.center[1], -shared.center[2]);
				lines = new T3.LineSegments(lg, new T3.LineBasicMaterial({ color: 0xe0101c, depthTest: false }));
				lines.renderOrder = 1;
				turn.add(lines);
			}
		}
		size();
	};
	return { show, draw, size };
}

/**
 * Starts the band. `C` is the page data's `configurator`, `libs` the two builds' bundled library texts by side, `labels`
 * the texts' labels (a document's, by its file, names its button).
 */
export function start(C, libs, labels = {}) {
	const $ = id => document.getElementById(id);
	const sides = C.builds.map(b => b.side);
	const total = C.sizes.page, parts = C.sizes;
	$('cfg-size').textContent = 'This page is ' + kb(total) + ': ' + C.builds.map(b => 'the ' + (b.side === 'after' ? 'library of this build (' + b.commit.short + ')' : 'library of the build before (' + b.commit.short + ')') + ' ' + kb(parts.bundles[b.side])).join(', ') +
		', the ' + (C.items.length === 1 ? 'document' : C.items.length + ' documents') + ' ' + kb(parts.docs) + ', the configurator ' + kb(parts.ui) + ' and the rest of the page ' + kb(total - parts.docs - parts.ui - sides.reduce((s, k) => s + parts.bundles[k], 0)) + '. It holds no mesh for this band: every part below is built in your browser.';
	$('cfg-lead').textContent = 'Move a slider, or type an exact value, and each build rebuilds the part in your browser' + (sides.length === 2 ? ': the build before on the left, this build on the right. What differs between them is highlighted.' : '.') + ' An open part shows its open edges in red. "Download STL" saves the print mesh of the values shown.';
	const pick = $('cfg-pick'), panel = $('cfg-inputs'), cols = $('cfg-sides'), cut = $('cfg-cut');
	const shared = { yaw: 0.6, pitch: 0.45, dist: 100, rad: 30, center: [ 0, 0, 0 ], cut: false, fitted: null };
	const state = {}, views = {};
	let item = 0, values = {}, seq = 0;
	const downloads = window.claude && typeof window.claude.use === 'function' ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);

	// one column per build
	for (const side of sides) {
		const b = C.builds.find(x => x.side === side);
		const status = el('p', { className: 'cfg-status' }), view = el('div', { className: 'view cfg-view' }), dl = el('dl', { className: 'cfg-read' });
		const button = el('button', { type: 'button', className: 'copy', textContent: 'Download STL' }), note = el('p', { className: 'meta' });
		const col = el('div', { className: 'cfg-side' }, el('h3', { textContent: (side === 'after' ? 'This build, ' : 'Before, ') + b.commit.short }), status, view, dl, button, note);
		col.dataset.side = side;
		cols.append(col);
		const s = state[side] = { col, status, dl, button, note, busy: false, sent: null, result: null, key: null, stlWanted: null };
		views[side] = viewOf(view, shared);
		s.worker = workerOf(libs[side], m => receive(side, m), why => { s.busy = false; s.result = { ok: false, error: 'the worker failed: ' + why }; s.key = s.sent; paint(); });
		button.addEventListener('click', () => download(side));
	}

	// the 3D views turn together, so the two builds are seen from the same side
	const drawAll = () => sides.forEach(k => views[k].draw());
	const pts = new Map(); let pinch = 0;
	cols.addEventListener('pointerdown', e => { if (e.target.tagName !== 'CANVAS') return; e.target.setPointerCapture(e.pointerId); pts.set(e.pointerId, [ e.clientX, e.clientY ]); });
	cols.addEventListener('pointermove', e => {
		if (!pts.has(e.pointerId)) return;
		const [ x0, y0 ] = pts.get(e.pointerId); pts.set(e.pointerId, [ e.clientX, e.clientY ]);
		if (pts.size === 1) { shared.yaw -= (e.clientX - x0) * 0.008; shared.pitch = Math.max(-1.5, Math.min(1.5, shared.pitch + (e.clientY - y0) * 0.008)); drawAll(); }
		else if (pts.size === 2) { const [ a, b ] = [ ...pts.values() ]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { shared.dist *= pinch / d; drawAll(); } pinch = d; }
	});
	const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
	cols.addEventListener('pointerup', up); cols.addEventListener('pointercancel', up);
	cols.addEventListener('wheel', e => { if (e.target.tagName !== 'CANVAS') return; e.preventDefault(); shared.dist *= Math.exp(e.deltaY * 0.001); drawAll(); }, { passive: false });
	// the cut keeps the half x < 0, and the camera turns to face the cut, from +x
	cut.addEventListener('click', () => { shared.cut = !shared.cut; if (shared.cut) { shared.yaw = 1.35; shared.pitch = 0.3; } cut.setAttribute('aria-pressed', String(shared.cut)); drawAll(); });

	// the camera is fitted to the first part built after a document is picked, and kept while its values change
	const fit = r => {
		if (shared.fitted === item || !r.ok || !r.positions || r.positions.length === 0) return;
		const p = r.positions, lo = [ Infinity, Infinity, Infinity ], hi = [ -Infinity, -Infinity, -Infinity ];
		for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
		shared.center = lo.map((v, i) => (v + hi[i]) / 2);
		shared.rad = Math.max(1e-3, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
		shared.dist = null;
		shared.fitted = item;
	};

	function send(side) {
		const s = state[side], it = C.items[item];
		// a change while the build is still running, or still writing an STL, ends that work: the worker is started again
		if (s.busy || s.stlName) s.worker.reset();
		s.stlName = null; s.note.textContent = '';
		s.busy = true; s.sent = keyOf(values); s.seq = ++seq; s.t0 = performance.now();
		s.worker.send({ kind: 'eval', seq: s.seq, doc: withValues(it.doc, values), output: it.output });
		paint();
	}
	function receive(side, m) {
		const s = state[side];
		if (m.seq !== s.seq) return;
		if (m.kind === 'stl') { const name = s.stlName; s.stlName = null; paint(); saved(side, m, name); return; }
		s.busy = false; s.result = m; s.key = s.sent; s.wall = performance.now() - s.t0;
		s.col.dataset.at = String(performance.now());
		fit(m);
		views[side].show(m);
		paint();
	}

	function paint() {
		const done = sides.filter(k => !state[k].busy && state[k].result && state[k].key === keyOf(values));
		const diff = done.length === 2 ? differences(state[sides[0]].result, state[sides[1]].result) : [];
		for (const side of sides) {
			const s = state[side], r = s.result, fresh = !s.busy && r && s.key === keyOf(values);
			s.col.dataset.state = s.busy ? 'building' : !r ? 'idle' : r.ok ? 'ready' : 'error';
			s.col.dataset.key = s.key || '';
			s.status.textContent = s.busy ? (r ? 'Building… (the last values are shown, dimmed)' : 'Building…') : !r ? '' : (r.ok ? 'Built in ' : 'Refused after ') + (s.wall / 1000).toFixed(1) + ' s';
			s.button.disabled = !fresh || !r.ok || !!s.stlName;
			s.dl.replaceChildren();
			if (!r) continue;
			const row = (k, label, text, cls, raw) => {
				const dd = el('dd', { className: (cls || '') + (fresh && diff.includes(k) ? ' chg' : '') }, text);
				dd.dataset.k = k;
				dd.dataset.v = raw;
				s.dl.append(el('dt', { textContent: label }), dd);
			};
			if (!r.ok) { row('error', 'Refused', r.error, 'no', JSON.stringify(r.error)); continue; }
			row('verdict', 'Verdict', r.verdict || '—', '', JSON.stringify(r.verdict));
			row('closed', 'Closed', r.closed === null ? '—' : r.closed ? 'closed' : 'open, ' + r.edges + ' open edges', r.closed ? 'yes' : 'no', JSON.stringify(r.closed));
			row('genus', 'Holes', r.genus === null || Number.isNaN(r.genus) ? '—' : String(r.genus), '', r.genus === null || Number.isNaN(r.genus) ? 'null' : String(r.genus));
			row('volume', 'Volume', vol(r.volume), '', r.volume === null ? 'null' : String(r.volume));
		}
	}

	// the STL of the values shown, from the build's worker; saved through the page's `downloads` capability where the page
	// runs in claude.ai, through a link to the file elsewhere
	const fileName = side => {
		const it = C.items[item], base = it.file.split('/').pop().replace(/\.graph\.json$|\.json$/, '');
		const changed = inputsOf(it.doc).filter(p => values[p.id] !== p.value).map(p => p.id + format(values[p.id], p.range.step));
		return [ base, side, ...changed ].join('-').replace(/[^A-Za-z0-9._-]+/g, '_') + '.stl';
	};
	function download(side) {
		const s = state[side];
		// one STL at a time: a second press while one is written does nothing
		if (s.stlName) return;
		// the file is named for the values it is written for, when it is asked for
		s.stlName = fileName(side);
		s.note.textContent = 'Writing the print mesh…';
		paint();
		s.worker.send({ kind: 'stl', seq: s.seq, name: s.stlName });
	}
	async function saved(side, m, name) {
		const s = state[side];
		if (m.error) { s.note.textContent = 'No STL: ' + m.error; return; }
		const blob = new Blob([ m.data ], { type: 'model/stl' });
		s.note.textContent = name + ', ' + m.triangles.toLocaleString('en-GB') + ' triangles, ' + kb(m.data.byteLength);
		const d = await downloads;
		if (d) {
			try { await d.save({ filename: name, data: blob }); } catch (e) { s.note.textContent = 'Not saved: ' + (e && e.code === 'declined' ? 'declined' : (e && (e.message || e.code)) || 'the viewer could not save it'); }
			return;
		}
		const a = el('a', { href: URL.createObjectURL(blob), download: name });
		document.body.append(a); a.click(); a.remove();
	}

	// the sliders of the document picked
	let timer = 0;
	const changed = () => { cancelAnimationFrame(timer); timer = requestAnimationFrame(() => sides.forEach(send)); };
	function open(i) {
		item = i;
		const it = C.items[i], inputs = inputsOf(it.doc);
		values = Object.fromEntries(inputs.map(p => [ p.id, p.value ]));
		pick.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.i === i)));
		$('cfg-doc').textContent = it.name + ' (' + it.file + (it.output ? ', output ' + it.output : '') + ')';
		panel.replaceChildren(...inputs.map(p => {
			const r = p.range, slider = el('input', { type: 'range', min: String(r.min), max: String(r.max), step: String(r.step), value: String(p.value) });
			const field = el('input', { type: 'text', inputMode: 'decimal', value: format(p.value, r.step) });
			slider.dataset.id = field.dataset.id = p.id;
			slider.setAttribute('aria-label', p.label);
			field.setAttribute('aria-label', p.label + ', exact value');
			slider.addEventListener('input', () => { values[p.id] = snap(Number(slider.value), r.step, r.min); field.value = format(values[p.id], r.step); changed(); });
			field.addEventListener('change', () => {
				const v = Number(field.value.replace(',', '.'));
				if (!isFinite(v) || field.value.trim() === '') { field.value = format(values[p.id], r.step); return; }
				values[p.id] = v; slider.value = String(v); changed();
			});
			return el('div', { className: 'cfg-row' }, el('label', { textContent: p.label + (p.unit ? ' (' + p.unit + ')' : '') }), slider, field,
				el('span', { className: 'meta', textContent: format(r.min, r.step) + ' to ' + format(r.max, r.step) + (p.own ? '' : ', guessed') }));
		}));
		if (inputs.length === 0) panel.append(el('p', { textContent: 'This document has no number input to set.' }));
		sides.forEach(k => { state[k].result = null; state[k].note.textContent = ''; views[k].show(null); });
		sides.forEach(send);
	}
	// a document's label from the page's texts (`labels`, by file), else its name; two of one name are told apart by their files
	const named = it => typeof labels[it.file] === 'string' ? labels[it.file] : C.items.filter(x => x.name === it.name).length > 1 ? it.name + ' (' + it.file + ')' : it.name;
	pick.append(...C.items.map((it, i) => { const b = el('button', { type: 'button', textContent: named(it) }); b.dataset.i = i; return b; }));
	pick.hidden = C.items.length < 2;
	pick.addEventListener('click', e => { const b = e.target.closest('button'); if (b) open(+b.dataset.i); });
	open(0);
}
