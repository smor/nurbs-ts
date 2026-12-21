// gate:fast draws: editor/ packages/draw-three/ src/model/Canonical.ts src/model/PreviewPlans.ts src/model/Model.ts scripts/check-page/png.mjs test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var childProcess = require('child_process');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');

// The editor's GPU preview (#497, editor/gpuPreview.ts): the batten bracket rebuilds in seconds, so its sliders rebuild on
// release. While a slider is dragged, the 3D view shows the part as the GPU resolves it from its operands, dimmed, with the
// word "Preview" on the view and the readouts waiting, and no evaluation is sent; on release the exact build runs and
// takes the preview off when its result arrives. The exact result is the same as the one an editor opened on the released
// values builds, which never drew a preview. The editor is the one `npm run editor` builds, opened in headless Chrome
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
 * The largest share of the preview's pixels that may fall off the exact part's, both at the same values and camera: the
 * pixels of the outline, where the exact part is drawn antialiased and the preview is not (docs/scene.md, "No antialiasing").
 */
var MAX_OFF_PART = 0.02;
/**
 * The least spread between a pixel's largest and smallest channel for it to be the part's: the part is drawn tinted
 * (blue, and grey-blue when dimmed as a preview), while the ground grid and the background are neutral grey (spread 0).
 * The grid shows under the exact part but not under the preview, which covers the view, so the camera match reads the
 * part's tinted pixels only.
 */
var PART_SPREAD = 6;
/** How often the page is read while waiting for it, in ms. */
var POLL_MS = 100;

// records, before the page's own scripts, each evaluation posted to the build engine and each preview tree asked of the
// preview engine (the seq and the dragged node's value of each), and each reply's digest: the scene's fingerprint (a digest of its bytes, src/engine/Engine.ts), the volume, the faces and the verdict
var watcher = function (node) {
	return '(() => {\n' +
		'try { localStorage.clear(); } catch (e) {}\n' +
		'const s = window.__gpu = { posted : [], trees : [], replies : [], errors : [] };\n' +
		'window.addEventListener("error", e => s.errors.push(String(e.message)));\n' +
		'const W = window.Worker;\n' +
		'window.Worker = class extends W {\n' +
		'  constructor(...a) { super(...a); this.addEventListener("message", e => { const m = e.data || {};\n' +
		'    s.replies.push({ kind : m.kind, seq : m.seq, ok : m.ok, refine : m.refine === true, fingerprint : m.fingerprint === undefined ? null : m.fingerprint,\n' +
		'      volume : m.volume === undefined ? null : m.volume, faces : m.faces === undefined ? null : m.faces, verdict : m.verdict ? m.verdict.kind : null, error : m.error || null }); }); }\n' +
		'  postMessage(m, t) { if (m && (m.kind === "evaluate" || m.kind === "preview")) { let v = null; try { v = m.doc.nodes[' + JSON.stringify(node) + '].in.value; } catch (e) {}\n' +
		'    (m.kind === "preview" ? s.trees : s.posted).push({ seq : m.seq, value : v }); } return super.postMessage(m, t); }\n' +
		'};\n' +
		'})();';
};

var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

describe('the editor shows the GPU preview while a slow slider is dragged (#497)', function () {
	this.timeout(budget(600000));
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

	// the editor opened on a document, with the watcher; resolves once its first exact result of `value` has arrived
	var open = async function (doc, value) {
		var p = await chrome.page(browser, 'about:blank');
		await p.send('Emulation.setDeviceMetricsOverride', { width : WIDTH, height : HEIGHT, deviceScaleFactor : 1, mobile : false });
		await p.send('Emulation.setEmulatedMedia', { features : [ { name : 'prefers-color-scheme', value : 'light' } ] });
		await p.send('Page.addScriptToEvaluateOnNewDocument', { source : watcher(NODE) });
		await p.send('Page.navigate', { url : url.pathToFileURL(page).href + '#' + key + '=' + await encode(doc) });
		p.state = function () { return p.value('JSON.parse(JSON.stringify(window.__gpu || null))'); };
		p.exact = async function (v, after) { return waitFor(p, function (s) { return exactOf(s, v, after); }, 'the exact result at ' + NODE + ' = ' + v); };
		await p.exact(value, 0);
		return p;
	};
	// the last result of an evaluation of `value` sent after seq `after`, once it is the newest request's and its view mesh arrived
	var exactOf = function (s, value, after) {
		if (s === null || s.posted.length === 0) return null;
		var last = s.posted[s.posted.length - 1];
		if (last.value !== value || last.seq <= after) return null;
		var result = s.replies.filter(function (r) { return r.kind === 'result' && r.seq === last.seq; })[0];
		var refine = s.replies.filter(function (r) { return r.kind === 'refine' && r.seq === last.seq; })[0];
		if (result === undefined || (result.ok && refine === undefined)) return null;
		return { seq : last.seq, ok : result.ok, error : result.error, fingerprint : result.fingerprint, volume : result.volume, faces : result.faces, verdict : result.verdict,
			view : refine === undefined ? null : refine.fingerprint };
	};
	var waitFor = async function (p, test, what) {
		var until = Date.now() + budget(240000);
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
	// what the page shows round the view: the word on it, the readouts, the hint and the preview's canvas
	var looks = function (p) {
		return p.value('(() => { const badge = document.querySelector(".view3d .gpu-badge"), c = document.querySelector(".view3d canvas.gpu-preview"), ro = document.querySelector(".readout");\n' +
			'return { badge : badge ? badge.textContent : null, canvas : c ? getComputedStyle(c).display : null, waiting : ro.classList.contains("waiting"), busy : ro.getAttribute("aria-busy"),\n' +
			'  wait : (document.querySelector(".gpu-wait") || {}).textContent || null, hint : (document.querySelector(".hold-hint") || {}).textContent || null,\n' +
			'  verdict : !!document.querySelector(".readout .verdict-line"), opacity : document.querySelector(".readout .verdict-line") ? getComputedStyle(document.querySelector(".readout .verdict-line")).opacity : null,\n' +
			'  stl : [...document.querySelectorAll(".toolbar button")].find(b => b.textContent === "STL").disabled }; })()');
	};
	// the slider of the dragged node in the Customize panel, driven as a pointer drives it: down, values, up; a value set
	// reads back from the field beside the slider, which shows the value the gesture is at
	var slider = 'document.getElementById("p-' + NODE + '-value-panel").closest(".nf.full").querySelector("input[type=range]")';
	var set = function (p, v) {
		return p.value('(() => { const r = ' + slider + '; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, ' + JSON.stringify(String(v)) + ');\n' +
			'r.dispatchEvent(new Event("input", { bubbles : true })); return new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(document.getElementById("p-' + NODE + '-value-panel").value)))); })()');
	};

	// resolves once the preview of value `v` is drawn: its tree is made in a worker (#650, slice 4), so the picture comes
	// after the slider's own frames. The newest tree asked is that value's and was answered, and the frame after the answer
	// draws it. `first`: the drag's first preview, whose word may take longer (the first drawing makes the canvas and compiles
	// its shaders); at a later value the word is not waited for, so that the caller's check of it fails if it went off
	var previewed = async function (p, v, first) {
		await waitFor(p, function (s) {
			var last = s.trees[s.trees.length - 1];
			return last !== undefined && last.value === v && s.replies.some(function (r) { return r.kind === 'preview' && r.seq === last.seq && r.ok; });
		}, 'the preview tree at ' + NODE + ' = ' + v);
		await p.value('new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))');
		var until = Date.now() + budget(20000);
		while (first && (await looks(p)).badge === null) {
			if (Date.now() > until) throw new Error('no "Preview" on the view at ' + NODE + ' = ' + v + ', its tree answered');
			await sleep(POLL_MS);
		}
	};

	it('draws the preview dimmed with "Preview" and waiting readouts while the slider moves, sends no evaluation, and the exact result replaces it on release, the same as one built with no preview @slow', async function () {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, DOC), 'utf8'));
		var p = await open(doc, doc.nodes[NODE].in.value);
		var before = await p.state(), first = before.posted[before.posted.length - 1].seq;
		var still = await looks(p);
		should(still.badge).equal(null, 'no "Preview" before the drag');
		still.waiting.should.be.false();
		var exactPicture = await covered(p);

		// the drag: rebuilds wait for the release (the bracket's first build took far over the 250 ms of live rebuilds)
		var range = await p.value('(() => { const r = ' + slider + '; return { min : +r.min, max : +r.max }; })()');
		DRAG.forEach(function (v) { v.should.be.within(range.min, range.max); });
		await p.value('(' + slider + ').dispatchEvent(new PointerEvent("pointerdown", { bubbles : true, pointerId : 1, isPrimary : true }))');
		// at the value the exact part was built at, the preview lands on the part's own pixels: the camera is the view's
		// (the part's tinted pixels, PART_SPREAD: the grid shows round the exact part, not round the preview)
		(await set(p, doc.nodes[NODE].in.value)).should.equal(String(doc.nodes[NODE].in.value));
		await previewed(p, doc.nodes[NODE].in.value, true);
		var same = await covered(p);
		// (the word "Preview" lies over the view: its box is left out)
		var word = await p.value('(() => { const v = document.querySelector(".view3d .viewport").getBoundingClientRect(), b = document.querySelector(".view3d .gpu-badge").getBoundingClientRect();\n' +
			'return { x0 : Math.floor(b.left - v.left), y0 : Math.floor(b.top - v.top), x1 : Math.ceil(b.right - v.left), y1 : Math.ceil(b.bottom - v.top) }; })()');
		// a preview's part pixels against an exact picture's, both ways: on both, on the preview only, on the exact part only;
		// `share` is the preview's off and missed pixels over the union of the two
		var match = function (preview, exactOne) {
			var on = 0, off = 0, missed = 0;
			for (var k = 0; k < preview.part.length; k++) {
				var x = k % preview.width, y = Math.floor(k / preview.width);
				if (x >= word.x0 && x < word.x1 && y >= word.y0 && y < word.y1) continue;
				if (preview.part[k]) { if (exactOne.part[k]) on++; else off++; }
				else if (exactOne.part[k]) missed++;
			}
			return { on : on, off : off, missed : missed, share : (off + missed) / (on + off + missed), says : off + ' preview pixels off the exact part and ' + missed + ' exact-part pixels not covered, of ' + (on + off + missed) };
		};
		var at80 = match(same, exactPicture);
		(at80.on + at80.off).should.be.above(MIN_COVERED);
		at80.share.should.be.below(MAX_OFF_PART, at80.says);
		var seen = [];
		for (var i = 0; i < DRAG.length; i++) {
			(await set(p, DRAG[i])).should.equal(String(DRAG[i]));
			await previewed(p, DRAG[i], false);
			var l = await looks(p), pic = await covered(p);
			seen.push({ looks : l, drawn : pic.drawn });
		}
		var during = await p.state();
		during.posted.length.should.equal(before.posted.length, 'no evaluation was sent while the slider moved');
		seen.forEach(function (s, k) {
			var at = NODE + ' = ' + DRAG[k];
			should(s.looks.hint).match(/^Release to rebuild/, at + ': rebuilds wait for the release');
			should(s.looks.badge).equal('Preview', at + ': the word on the view');
			should(s.looks.canvas).equal('block', at + ': the preview is drawn over the view');
			s.looks.waiting.should.be.true(at + ': the readouts wait');
			s.looks.busy.should.equal('true');
			Number(s.looks.opacity).should.be.below(0.5, at + ': the last exact part\'s verdict and volume are dimmed');
			should(s.looks.wait).match(/wait for the exact part/);
			s.looks.stl.should.be.true(at + ': no STL of a preview');
			s.drawn.should.be.above(MIN_COVERED, at + ': the part covers pixels of the view');
		});
		// the preview follows the slider: the picture at 90 mm is not the exact part's picture at 80 mm
		var last = await covered(p), differ = 0;
		for (var j = 0; j < last.rgba.length; j += 4) if (last.rgba[j] !== exactPicture.rgba[j] || last.rgba[j + 1] !== exactPicture.rgba[j + 1] || last.rgba[j + 2] !== exactPicture.rgba[j + 2]) differ++;
		differ.should.be.above(MIN_COVERED, 'the preview at ' + DRAG[DRAG.length - 1] + ' mm differs from the exact part at ' + doc.nodes[NODE].in.value + ' mm');

		// the release: the exact build of the last value runs, and its result takes the preview off
		await p.value('(' + slider + ').dispatchEvent(new PointerEvent("pointerup", { bubbles : true, pointerId : 1, isPrimary : true }))');
		var exact = await p.exact(DRAG[DRAG.length - 1], first);
		exact.ok.should.be.true(String(exact.error));
		// (React draws the result's state in the frames after the reply)
		await p.value('new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))');
		var after = await looks(p);
		should(after.badge).equal(null, '"Preview" is gone');
		should(after.canvas).equal('none', 'the preview is off the view');
		after.waiting.should.be.false('the readouts are back');
		should(after.wait).equal(null);
		after.verdict.should.be.true();
		Number(after.opacity).should.equal(1);
		after.stl.should.be.false();
		should(after.hint).equal(null);
		var shown = await covered(p);
		shown.drawn.should.be.above(MIN_COVERED, 'the exact part is drawn');
		// the preview drew the dragged dimension: at the last value it lies on the exact part built at that value, both
		// ways, and plainly off the exact part at the value the drag began from (the shapes, not the dimming, differ)
		var at90 = match(last, shown), from80 = match(last, exactPicture);
		at90.share.should.be.below(MAX_OFF_PART, 'the preview at ' + DRAG[DRAG.length - 1] + ' mm against the exact part at that value: ' + at90.says);
		from80.share.should.be.above(MAX_OFF_PART, 'the preview at ' + DRAG[DRAG.length - 1] + ' mm against the exact part at ' + doc.nodes[NODE].in.value + ' mm: ' + from80.says);
		await p.close();

		// the same values built by an editor that never drew a preview
		var released = JSON.parse(JSON.stringify(doc));
		released.nodes[NODE].in.value = DRAG[DRAG.length - 1];
		var q = await open(released, DRAG[DRAG.length - 1]);
		var plain = exactOf(await q.state(), DRAG[DRAG.length - 1], 0);
		await q.close();
		should.exist(exact.fingerprint);
		should.exist(exact.view);
		({ fingerprint : exact.fingerprint, view : exact.view, volume : exact.volume, faces : exact.faces, verdict : exact.verdict })
			.should.eql({ fingerprint : plain.fingerprint, view : plain.view, volume : plain.volume, faces : plain.faces, verdict : plain.verdict });
	});

	// XV-15 (#650, slice 4): the page's thread solves no sketch while a slider is dragged; the preview engine, a worker, does.
	// Counted with DevTools' precise coverage (call counts) of the function that holds @nurbs-ts/sketch's own words "the
	// params given" (solveSketch's reading of its parameters: the bundles are minified, so the function is found by those
	// words, and the test fails if they are not in a script, so it cannot pass at 0 by finding nothing), on the page and on
	// every worker, from the moment the gesture begins to its release. The TV support (its sketches, 6 s builds: a drag
	// whose rebuild waits for the release).
	it('solves no sketch on the page\'s thread while a slider is dragged, and solves them in the preview engine, the thumb following the drag (XV-15) @slow', async function () {
		// (CODE_SPAN: the longest function, in characters, that can be the solve's own; the solve's reading of its
		// params is under 20 000 characters minified, the worker's source string near a million)
		var TV = 'editor/samples/support-tv-vivatech.graph.json', KNOB = 'largeur_facade', MARK = 'the params given', CODE_SPAN = 200000;
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, TV), 'utf8'));
		var p = await chrome.page(browser, 'about:blank');
		var cdp = browser.cdp, workers = [];
		// every worker the page makes is attached, paused until its coverage is on
		var stop = cdp.on(function (m) {
			if (m.method !== 'Target.attachedToTarget' || m.params.targetInfo.type !== 'worker') return;
			var sid = m.params.sessionId;
			workers.push(sid);
			var w = function (method, params) { return cdp.send(method, params || {}, sid); };
			w('Profiler.enable').then(function () { return w('Profiler.startPreciseCoverage', { callCount : true, detailed : false }); })
				.then(function () { return w('Debugger.enable'); }).then(function () { return w('Runtime.runIfWaitingForDebugger'); }).catch(function () {});
		});
		await p.send('Target.setAutoAttach', { autoAttach : true, waitForDebuggerOnStart : true, flatten : true });
		await p.send('Emulation.setDeviceMetricsOverride', { width : WIDTH, height : HEIGHT, deviceScaleFactor : 1, mobile : false });
		await p.send('Profiler.enable');
		await p.send('Debugger.enable');
		await p.send('Profiler.startPreciseCoverage', { callCount : true, detailed : false });
		await p.send('Page.addScriptToEvaluateOnNewDocument', { source : watcher(KNOB) });
		await p.send('Page.navigate', { url : url.pathToFileURL(page).href + '#' + key + '=' + await encode(doc) });
		p.state = function () { return p.value('JSON.parse(JSON.stringify(window.__gpu || null))'); };
		// the first exact result, then the drag
		await waitFor(p, function (s) { return s !== null && s.replies.some(function (r) { return r.kind === 'refine'; }); }, 'the TV support built');
		// the calls of the marked function in one target since its last reading (precise coverage resets its counts when read);
		// null when no script of it holds the words
		var solves = async function (send) {
			var cov = (await send('Profiler.takePreciseCoverage')).result, n = null;
			for (var sc of cov) {
				var src = (await send('Debugger.getScriptSource', { scriptId : sc.scriptId }).catch(function () { return { scriptSource : '' }; })).scriptSource;
				// each place the words stand, and the innermost function round it. The page's script also carries the
				// worker's source as one string (WORKER_SOURCE): the function round the words there is the one that holds
				// that whole string, longer than any function of the solve, and is left out (CODE_SPAN). A function V8
				// does not report was never compiled, so never called: 0
				for (var at = src.indexOf(MARK); at >= 0; at = src.indexOf(MARK, at + 1)) {
					var best = null;
					sc.functions.forEach(function (f) {
						var r = f.ranges[0];
						if (r.startOffset <= at && at < r.endOffset && (best === null || r.endOffset - r.startOffset < best.endOffset - best.startOffset)) best = r;
					});
					if (best !== null && best.endOffset - best.startOffset > CODE_SPAN) continue;
					n = (n || 0) + (best === null ? 0 : best.count);
				}
			}
			return n;
		};
		var inWorkers = async function () { var t = 0, seen = false; for (var sid of workers) { var c = await solves(function (m, q) { return cdp.send(m, q || {}, sid); }); if (c !== null) { seen = true; t += c; } } return seen ? t : null; };
		await solves(p.send); await inWorkers();
		var knob = 'document.getElementById("p-' + KNOB + '-value-panel").closest(".nf.full").querySelector("input[type=range]")';
		await p.value('(' + knob + ').dispatchEvent(new PointerEvent("pointerdown", { bubbles : true, pointerId : 1, isPrimary : true }))');
		var thumbs = [];
		for (var v of [ 113, 114, 115, 116 ]) {
			await p.value('(() => { const r = ' + knob + '; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(r, "' + v + '"); r.dispatchEvent(new Event("input", { bubbles : true })); })()');
			await waitFor(p, function (s) { return s !== null && s.replies.filter(function (r) { return r.kind === 'preview'; }).length > 0; }, 'a preview tree');
			await sleep(400);
			// the slider's thumb holds the gesture's value, though no build ran to draw the editor again (#650, criterion 1:
			// it stayed at the old value until the release's build before)
			thumbs.push(await p.value('(() => { const r = ' + knob + '; return { thumb : +r.value, field : +document.getElementById("p-' + KNOB + '-value-panel").value }; })()'));
		}
		thumbs.should.eql([ 113, 114, 115, 116 ].map(function (v) { return { thumb : v, field : v }; }), 'the thumb and the field follow the drag');
		var hint = await p.value('(document.querySelector(".hold-hint") || {}).textContent || null');
		should(hint).match(/^Release to rebuild/, 'a drag whose rebuild waits for the release');
		var page_ = await solves(p.send), worker_ = await inWorkers();
		await p.value('(' + knob + ').dispatchEvent(new PointerEvent("pointerup", { bubbles : true, pointerId : 1, isPrimary : true }))');
		stop();
		await p.close();
		should(page_).not.equal(null, 'the page\'s scripts hold the sketch solve\'s words (the count reads a real function)');
		should(worker_).not.equal(null, 'the workers\' scripts hold them too');
		console.log('      sketch solves during the drag: ' + page_ + ' on the page\'s thread, ' + worker_ + ' in the workers');
		page_.should.equal(0, 'no sketch solved on the page\'s thread during the drag');
		worker_.should.be.above(0, 'the preview engine solved the sketches of each value');
	});
});

