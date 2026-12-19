// gate:fast draws: editor/ packages/draw-three/ src/model/Canonical.ts src/model/PreviewPlans.ts src/model/Model.ts scripts/check-page/png.mjs test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var childProcess = require('child_process');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');

// The editor's GPU preview (#497, editor/gpuPreview.ts), as the exact view spike (#614) draws it: the 3D view is always the
// part as the GPU resolves it from its operands' exact formulas, settled or not, and never a mesh, in full colour (the spike
// sets editor/gpuPreview.ts PREVIEW_DIM to 1). While a slider is dragged the preview follows it, the readout is busy and the
// STL waits; on release the exact build runs, the readout rests when it is done, and no view mesh is asked for. The exact result is the same as the one an editor
// opened on the released values builds. The editor is the one `npm run editor` builds, opened in headless Chrome
// (SwiftShader) with no network; the pictures are the page's own, read with DevTools' screenshot.

var ROOT = path.join(__dirname, '..');
var DOC = 'test/fixtures/check-pages/411/batten-bracket.graph.json';
/** The slider dragged: the bracket's length L, in mm. */
var NODE = 'L';
/** The values the drag passes through, from the document's 80 mm. */
var DRAG = [ 82, 84, 86, 88, 90 ];
/** The page's size in CSS pixels, at a device pixel ratio of 1 (the pictures' size, scripts/check-page/screens.mjs WINDOW). */
var WIDTH = 1024, HEIGHT = 768;
/** How far a pixel's channel may be from the view's background and still be background, in levels of 255. */
var BACKGROUND_LEVELS = 8;
/** The fewest pixels the part covers in the view, at the editor's framing of the bracket. */
var MIN_COVERED = 2000;
/**
 * The largest share of one picture's part pixels that may fall off another's, both at the same values and camera (a
 * preview drawn after a drag against one drawn by a fresh editor): the pixels of the outline, where a ray grazes an edge.
 */
var MAX_OFF_PART = 0.02;
/**
 * The least spread between a pixel's largest and smallest channel for it to be the part's: the part is drawn tinted
 * (blue), while the background is neutral grey (spread 0).
 */
var PART_SPREAD = 6;
/** The most the volume the rays measure through the drawn part may be off the exact part's, in percent (the readout's "rays … % off"). */
var MAX_RAYS_OFF = 1;

/** The fewest neutral grey pixels off the background round the part: the view's ground grid, seen through the preview where no ray meets the part. */
var MIN_GRID = 2000;
/** How much redder than blue, at least, a red plate's part pixels are, on average, in levels of 255 (the part's own colour is blue-grey). */
var MIN_RED = 60;
/** How often the page is read while waiting for it, in ms. */
var POLL_MS = 100;

// records, before the page's own scripts, each evaluation posted to the worker (its seq and the dragged node's value) and
// each reply's digest: the scene's fingerprint (a digest of its bytes, src/engine/Engine.ts), the volume, the faces, the verdict,
// the build's time, and whether the GPU preview stood over the view when the reply arrived (before the page reads it)
var watcher = function (node) {
	return '(() => {\n' +
		'try { localStorage.clear(); } catch (e) {}\n' +
		'const s = window.__gpu = { posted : [], replies : [], errors : [] };\n' +
		'window.addEventListener("error", e => s.errors.push(String(e.message)));\n' +
		'const W = window.Worker;\n' +
		'window.Worker = class extends W {\n' +
		'  constructor(...a) { super(...a); this.addEventListener("message", e => { const m = e.data || {};\n' +
		'    s.replies.push({ kind : m.kind, seq : m.seq, ok : m.ok, refine : m.refine === true, fingerprint : m.fingerprint === undefined ? null : m.fingerprint,\n' +
		'      volume : m.volume === undefined ? null : m.volume, faces : m.faces === undefined ? null : m.faces, verdict : m.verdict ? m.verdict.kind : null, error : m.error || null,\n' +
		'      ms : typeof m.ms === "number" ? m.ms : null, preview : (() => { const c = document.querySelector(".view3d canvas.gpu-preview"); return c ? getComputedStyle(c).display : null; })() }); }); }\n' +
		'  postMessage(m, t) { if (m && m.kind === "evaluate") { let v = null; try { v = m.doc.nodes[' + JSON.stringify(node) + '].in.value; } catch (e) {}\n' +
		'    s.posted.push({ seq : m.seq, value : v }); } return super.postMessage(m, t); }\n' +
		'};\n' +
		'})();';
};

/**
 * How long a wait on the page may last, in ms. A waiver of the exact view spike (#614), the owner's choice of 2026-12-19:
 * the part is drawn by rays, and headless Chrome draws them by software, about a minute a picture on the page's thread,
 * longer under the gate's load (48 slow spec files at once); the page answers nothing meanwhile. Alone, this spec passed
 * within the 240 s it had. The harvest replaces this with a fallback to the mesh on a software GPU.
 */
var SOFTWARE_RAYS_WAIT = 900000;
/** The longest a test of this spec may take, in ms (SOFTWARE_RAYS_WAIT, several times). */
var SOFTWARE_RAYS_TEST = 1800000;
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

describe('the editor shows the GPU preview while a slow slider is dragged (#497)', function () {
	this.timeout(budget(SOFTWARE_RAYS_TEST));
	var dir, page, browser, png, encode, key;

	before(async function () {
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/png.mjs')).href);
		var screens = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/screens.mjs')).href);
		var e = await screens.linkEncoder(ROOT);
		encode = e.encode; key = e.key;
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-gpu-editor-'));
		page = path.join(dir, 'index.html');
		childProcess.execFileSync(process.execPath, [ path.join(ROOT, 'editor', 'build.mjs') ], { env : Object.assign({}, process.env, { EDITOR_OUT : page }), stdio : 'pipe' });
		browser = await chrome.chrome();
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	// the editor opened on a document, with the watcher; resolves once its first exact result of `value` has arrived and the
	// page is at rest (the readout no longer busy)
	var open = async function (doc, value) {
		var p = await chrome.page(browser, 'about:blank');
		await p.send('Emulation.setDeviceMetricsOverride', { width : WIDTH, height : HEIGHT, deviceScaleFactor : 1, mobile : false });
		await p.send('Emulation.setEmulatedMedia', { features : [ { name : 'prefers-color-scheme', value : 'light' } ] });
		await p.send('Page.addScriptToEvaluateOnNewDocument', { source : watcher(NODE) });
		await p.send('Page.navigate', { url : url.pathToFileURL(page).href + '#' + key + '=' + await encode(doc) });
		p.state = function () { return p.value('JSON.parse(JSON.stringify(window.__gpu || null))'); };
		p.exact = async function (v, after) { return waitFor(p, function (s) { return exactOf(s, v, after); }, 'the exact result at ' + NODE + ' = ' + v); };
		p.rest = async function () {
			var until = Date.now() + budget(SOFTWARE_RAYS_WAIT);
			// at rest once the readout is not busy and the preview's shader, compiled in the background, has drawn
			for (var l = await looks(p); l.busy !== 'false' || l.canvas !== 'block'; l = await looks(p)) {
				if (Date.now() > until) throw new Error('timed out waiting for the page to rest: ' + JSON.stringify(l) + ' ' + await p.value('document.querySelector(".readout").innerText'));
				await sleep(POLL_MS);
			}
			// (the preview's full-colour picture is drawn in the frames after)
			await p.value('new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))');
		};
		await p.exact(value, 0);
		await p.rest();
		return p;
	};
	// the result of the newest evaluation, once it is of `value` and sent after seq `after`
	var exactOf = function (s, value, after) {
		if (s === null || s.posted.length === 0) return null;
		var last = s.posted[s.posted.length - 1];
		if (last.value !== value || last.seq <= after) return null;
		var result = s.replies.filter(function (r) { return r.kind === 'result' && r.seq === last.seq; })[0];
		if (result === undefined) return null;
		return { seq : last.seq, ok : result.ok, error : result.error, fingerprint : result.fingerprint, volume : result.volume, faces : result.faces, verdict : result.verdict, ms : result.ms };
	};
	// the view meshes asked for and received: none, the view is drawn by rays
	var refines = function (s) { return s.replies.filter(function (r) { return r.kind === 'refine'; }).length; };
	var waitFor = async function (p, test, what) {
		var until = Date.now() + budget(SOFTWARE_RAYS_WAIT);
		for (;;) {
			var s = await p.state();
			if (s !== null && s.errors.length > 0) throw new Error('the editor reported ' + s.errors.join('; '));
			var r = test(s);
			if (r) return r;
			if (Date.now() > until) throw new Error('timed out waiting for ' + what);
			await sleep(POLL_MS);
		}
	};
	// the 3D view's picture, from the page's own pixels: how many differ from its background (the most common colour)
	var covered = async function (p) {
		var r = await p.value('(() => { const b = document.querySelector(".view3d .viewport").getBoundingClientRect(); return { x : b.left, y : b.top, width : b.width, height : b.height }; })()');
		var shot = await p.send('Page.captureScreenshot', { format : 'png', clip : Object.assign({ scale : 1 }, r) });
		var im = png.decode(Buffer.from(shot.data, 'base64')), counts = new Map(), best = 0, bg = 0;
		for (var i = 0; i < im.rgba.length; i += 4) {
			var c = (im.rgba[i] << 16) | (im.rgba[i + 1] << 8) | im.rgba[i + 2], n = (counts.get(c) || 0) + 1;
			counts.set(c, n);
			if (n > best) { best = n; bg = c; }
		}
		var drawn = 0, mask = new Uint8Array(im.width * im.height), part = new Uint8Array(im.width * im.height);
		for (var j = 0; j < im.rgba.length; j += 4) {
			var hi = Math.max(im.rgba[j], im.rgba[j + 1], im.rgba[j + 2]), lo = Math.min(im.rgba[j], im.rgba[j + 1], im.rgba[j + 2]);
			if (hi - lo > PART_SPREAD) part[j / 4] = 1;
			if (Math.abs(im.rgba[j] - (bg >> 16)) > BACKGROUND_LEVELS || Math.abs(im.rgba[j + 1] - ((bg >> 8) & 255)) > BACKGROUND_LEVELS || Math.abs(im.rgba[j + 2] - (bg & 255)) > BACKGROUND_LEVELS) { drawn++; mask[j / 4] = 1; }
		}
		return { drawn : drawn, mask : mask, part : part, rgba : im.rgba, width : im.width, height : im.height };
	};
	// what the page shows round the view: a word on it, the preview's canvas, the readout and the STL button
	var looks = function (p) {
		return p.value('(() => { const badge = document.querySelector(".view3d .gpu-badge"), c = document.querySelector(".view3d canvas.gpu-preview"), ro = document.querySelector(".readout");\n' +
			'const rays = /rays (-?[0-9.]+) % off the exact volume/.exec(ro.innerText);\n' +
			'return { badge : badge ? badge.textContent : null, canvas : c ? getComputedStyle(c).display : null, busy : ro.getAttribute("aria-busy"),\n' +
			'  verdict : !!document.querySelector(".readout .verdict-line"), rays : rays ? Number(rays[1]) : null,\n' +
			'  stl : [...document.querySelectorAll(".toolbar button")].find(b => b.textContent === "STL").disabled }; })()');
	};
	// the slider of the dragged node in the Customize panel, driven as a pointer drives it: down, values, up; a value set
	// reads back from the field beside the slider, which shows the value the gesture is at
	var slider = 'document.getElementById("p-' + NODE + '-value-panel").closest(".nf.full").querySelector("input[type=range]")';
	var set = function (p, v) {
		return p.value('(() => { const r = ' + slider + '; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, ' + JSON.stringify(String(v)) + ');\n' +
			'r.dispatchEvent(new Event("input", { bubbles : true })); return new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(document.getElementById("p-' + NODE + '-value-panel").value)))); })()');
	};

	// a picture's part pixels against another's, both ways: on both, on the first only, on the second only; `share` is the
	// pixels on one only over the union of the two
	var match = function (a, b) {
		var on = 0, off = 0, missed = 0;
		for (var k = 0; k < a.part.length; k++) {
			if (a.part[k]) { if (b.part[k]) on++; else off++; }
			else if (b.part[k]) missed++;
		}
		return { on : on, off : off, missed : missed, share : (off + missed) / (on + off + missed), says : off + ' pixels on the first only and ' + missed + ' on the second only, of ' + (on + off + missed) };
	};
	var down = function (p) { return p.value('(' + slider + ').dispatchEvent(new PointerEvent("pointerdown", { bubbles : true, pointerId : 1, isPrimary : true }))'); };
	var up = function (p) { return p.value('(' + slider + ').dispatchEvent(new PointerEvent("pointerup", { bubbles : true, pointerId : 1, isPrimary : true }))'); };

	it('always draws the part by rays, busy while the slider moves and its build runs, and once built its exact result the same as one built with no drag @slow', async function () {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, DOC), 'utf8')), from = doc.nodes[NODE].in.value, to = DRAG[DRAG.length - 1];
		var p = await open(doc, from);
		var before = await p.state(), first = before.posted[before.posted.length - 1].seq;
		// at rest: the preview is the view, in full colour, with no word on it, and its rays measure the exact volume
		var still = await looks(p);
		should(still.badge).equal(null, 'no word on the view');
		should(still.canvas).equal('block', 'the preview is the view at rest too');
		still.busy.should.equal('false');
		still.stl.should.be.false();
		still.verdict.should.be.true();
		should.exist(still.rays, 'the readout compares the rays\' volume with the exact one');
		Math.abs(still.rays).should.be.below(MAX_RAYS_OFF);
		var settled = await covered(p);
		settled.drawn.should.be.above(MIN_COVERED);
		// the ground grid shows round the part: the preview is clear where no ray meets it
		var grid = 0;
		for (var g = 0; g < settled.mask.length; g++) if (settled.mask[g] && !settled.part[g]) grid++;
		grid.should.be.above(MIN_GRID, 'the ground grid is seen round the part');

		var range = await p.value('(() => { const r = ' + slider + '; return { min : +r.min, max : +r.max }; })()');
		DRAG.forEach(function (v) { v.should.be.within(range.min, range.max); });
		await down(p);
		// at the value the part was built at, nothing waits for a build: the preview is the settled one
		(await set(p, from)).should.equal(String(from));
		var same = await covered(p), at = match(same, settled);
		at.share.should.be.below(MAX_OFF_PART, at.says);
		var seen = [];
		for (var i = 0; i < DRAG.length; i++) {
			(await set(p, DRAG[i])).should.equal(String(DRAG[i]));
			seen.push({ looks : await looks(p), drawn : (await covered(p)).drawn });
		}
		var during = await p.state();
		during.posted.length.should.equal(before.posted.length, 'no evaluation was sent while the slider moved');
		seen.forEach(function (s, k) {
			var at = NODE + ' = ' + DRAG[k];
			should(s.looks.badge).equal(null, at + ': no word on the view');
			should(s.looks.canvas).equal('block', at + ': the preview is drawn');
			s.looks.busy.should.equal('true', at + ': the readout is busy');
			s.looks.stl.should.be.true(at + ': no STL of a part not built');
			s.drawn.should.be.above(MIN_COVERED, at + ': the part covers pixels of the view');
		});
		// the preview follows the slider: its part at 90 mm is plainly off the part at 80 mm
		var last = await covered(p), moved = match(last, settled);
		moved.share.should.be.above(MAX_OFF_PART, 'the preview at ' + to + ' mm against the part at ' + from + ' mm: ' + moved.says);

		// the release: the exact build of the last value runs; once done, the readout rests and the preview is in full colour
		await up(p);
		var exact = await p.exact(to, first);
		exact.ok.should.be.true(String(exact.error));
		await p.rest();
		var after = await looks(p);
		should(after.badge).equal(null);
		should(after.canvas).equal('block', 'the preview stays the view');
		after.verdict.should.be.true();
		after.stl.should.be.false();
		should.exist(after.rays);
		Math.abs(after.rays).should.be.below(MAX_RAYS_OFF, 'the rays measure the exact part built at ' + to + ' mm');
		var shown = await covered(p);
		match(shown, last).share.should.be.below(MAX_OFF_PART, 'the part built is the part the preview drew while dragged');
		refines(await p.state()).should.equal(0, 'no view mesh asked for');
		await p.close();

		// the same values opened by an editor that never saw the drag: the same exact result (not the same picture: a document
		// opened is framed to its part, while a drag keeps the camera where it was)
		var released = JSON.parse(JSON.stringify(doc));
		released.nodes[NODE].in.value = to;
		var q = await open(released, to);
		var plain = exactOf(await q.state(), to, 0);
		refines(await q.state()).should.equal(0);
		await q.close();
		// (no scene's fingerprint: the fingerprint names a scene's mesh, which the spike's builds no longer send)
		should(exact.fingerprint).equal(null);
		should.exist(exact.volume);
		({ volume : exact.volume, faces : exact.faces, verdict : exact.verdict }).should.eql({ volume : plain.volume, faces : plain.faces, verdict : plain.verdict });
	});

	it('draws the preview on a part that rebuilds quickly too, in its material\'s colour, and asks for no view mesh on release @slow', async function () {
		// a plate whose length is L, in red PLA: it rebuilds in far under the 120 ms that once made a drag rebuild live
		var doc = { version : 2, meta : { name : 'plate' }, nodes : { L : { type : 'number', in : { value : 40 }, label : 'Length' },
			plate : { type : 'freeform/prism', in : { height : 5, outline : '0, 0; L, 0; L, 20; 0, 20' } },
			red : { type : 'look/material', in : { of : '@plate', color : '#c0392b', roughness : 0.45, metalness : 0, clearcoat : 0, grain : 0 } } },
			outputs : { plate : '@red' }, view : { show : 'red' } };
		var p = await open(doc, 40);
		var before = await p.state(), first = before.posted[before.posted.length - 1].seq;
		exactOf(before, 40, 0).ms.should.be.below(120, 'the plate rebuilds quickly');
		var settled = await covered(p), red = 0, n = 0;
		for (var k = 0; k < settled.part.length; k++) if (settled.part[k]) { red += settled.rgba[4 * k] - settled.rgba[4 * k + 2]; n++; }
		n.should.be.above(MIN_COVERED / 4);
		(red / n).should.be.above(MIN_RED, 'the plate is drawn in its material\'s red');
		await down(p);
		(await set(p, 44)).should.equal('44');
		(await set(p, 48)).should.equal('48');
		var l = await looks(p);
		should(l.badge).equal(null);
		should(l.canvas).equal('block', 'the preview is drawn while the quick slider moves');
		l.busy.should.equal('true');
		var moved = await covered(p);
		match(moved, settled).share.should.be.above(MAX_OFF_PART, 'the plate grew');
		await up(p);
		var exact = await p.exact(48, first);
		exact.ok.should.be.true(String(exact.error));
		await p.rest();
		var after = await looks(p);
		should(after.canvas).equal('block');
		Math.abs(after.rays).should.be.below(MAX_RAYS_OFF, 'the rays measure the exact plate');
		(await covered(p)).drawn.should.be.above(MIN_COVERED / 4, 'the plate is drawn');
		refines(await p.state()).should.equal(0, 'no view mesh asked for');
		await p.close();
	});
});
