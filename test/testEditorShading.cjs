// gate:fast draws: editor/ packages/draw-three/ src/engine/Quality.ts src/engine/Engine.ts src/engine/KeptScenes.ts scripts/check-page/png.mjs test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var childProcess = require('child_process');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');

// The editor's shading menu (#256): the one solid is shaded from its exact surfaces once its view mesh arrives (the engine
// sends the exact part with it: the quality profile's `meshes.brep`, which the editor's view asks for), and the menu over
// the 3D view switches it between Studio (lit), Zebra (reflection lines) and Curvature (the mean curvature, red where the
// part bulges, blue where it is hollow). The editor is the one `npm run editor` builds, opened in headless Chrome
// (SwiftShader) with no network on the wall bracket; the pictures are the page's own, read with DevTools' screenshot. The
// exactness of the shading itself is packages/draw-three's (testDrawExact.cjs): here, that the editor gets the exact part,
// draws with it, and that the menu changes the picture and only the picture.

var ROOT = path.join(__dirname, '..');
var DOC = 'editor/samples/wall-bracket.graph.json';
/** The page's size in CSS pixels, at a device pixel ratio of 1 (scripts/check-page/screens.mjs WINDOW). */
var WIDTH = 1024, HEIGHT = 768;
/** The fewest pixels the part covers in the view, at the editor's framing of the bracket. */
var MIN_COVERED = 2000;
/**
 * The least spread between a pixel's largest and smallest channel for it to be tinted: the part is lit in the view's blue,
 * while the grid, the background and the zebra's stripes are neutral grey (spread 0, a few levels at their antialiased edges).
 */
var TINT_SPREAD = 6;
/** A stripe's dark pixels have every channel at most this level; its light ones, at least LIGHT. */
var DARK = 60, LIGHT = 190;
/** The least share of the part's pixels in each of the zebra's two kinds of stripe. */
var MIN_STRIPE_SHARE = 0.1;
/** The largest share of the part's pixels still tinted under the zebra (the outline, where the part is drawn antialiased against the view). */
var MAX_TINTED_ZEBRA = 0.05;
/** By how many levels red must pass blue (or blue red) for a curvature pixel to say "bulges" (or "hollow"). */
var HUE_LEVELS = 40;
/**
 * The least share of the part's pixels coloured blue by the curvature: the bracket's two screw holes, hollow (0.46 % at
 * this framing), its other faces being flat; and the largest share coloured red, which none of its faces may be (no face bulges).
 */
var MIN_HOLLOW_SHARE = 0.002, MAX_BULGE_SHARE = 0.001;
/** The largest share of pixels that may differ between two studio pictures of the same part, before and after the other shadings. */
var MAX_STUDIO_CHANGE = 0.002;
/** How often the page is read while waiting for it, in ms. */
var POLL_MS = 100;

// records, before the page's own scripts, each reply of the worker: its kind and seq, and whether its scene carries an exact part;
// and the page's errors (not the browser's notice that a ResizeObserver's notifications waited a frame, which is no fault)
var watcher = '(() => {\n' +
	'try { localStorage.clear(); } catch (e) {}\n' +
	'const s = window.__shading = { replies : [], errors : [] };\n' +
	'window.addEventListener("error", e => { if (!/^ResizeObserver loop/.test(String(e.message))) s.errors.push(String(e.message)); });\n' +
	'const W = window.Worker;\n' +
	'window.Worker = class extends W {\n' +
	'  constructor(...a) { super(...a); this.addEventListener("message", e => { const m = e.data || {}, u = m.scene && m.scene.gltf && m.scene.gltf.extensionsUsed;\n' +
	'    s.replies.push({ kind : m.kind, seq : m.seq, ok : m.ok, refine : m.refine === true, scene : !!m.scene, brep : Array.isArray(u) && u.includes("KHR_brep") }); }); }\n' +
	'};\n' +
	'})();';

var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

describe('the editor shades the shown part from its exact surfaces, with a Studio / Zebra / Curvature menu (#256)', function () {
	this.timeout(budget(600000));
	var dir, page, browser, png, encode, key, p;

	before(async function () {
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/png.mjs')).href);
		var screens = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/screens.mjs')).href);
		var e = await screens.linkEncoder(ROOT);
		encode = e.encode; key = e.key;
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-shading-editor-'));
		page = path.join(dir, 'index.html');
		childProcess.execFileSync(process.execPath, [ path.join(ROOT, 'editor', 'build.mjs') ], { env : Object.assign({}, process.env, { EDITOR_OUT : page }), stdio : 'pipe' });
		browser = await chrome.chrome();
	});
	after(async function () {
		if (p) await p.close();
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	var state = function () { return p.value('JSON.parse(JSON.stringify(window.__shading || null))'); };
	var waitFor = async function (test, what) {
		var until = Date.now() + budget(240000);
		for (;;) {
			var s = await state();
			if (s !== null && s.errors.length > 0) throw new Error('the editor reported ' + s.errors.join('; '));
			var r = test(s);
			if (r) return r;
			if (Date.now() > until) throw new Error('timed out waiting for ' + what);
			await sleep(POLL_MS);
		}
	};
	// the 3D view's picture, from the page's own pixels (the menu's box left out)
	var picture = async function () {
		var r = await p.value('(() => { const b = document.querySelector(".view3d .viewport").getBoundingClientRect(); return { x : b.left, y : b.top, width : b.width, height : b.height }; })()');
		var shot = await p.send('Page.captureScreenshot', { format : 'png', clip : Object.assign({ scale : 1 }, r) });
		var im = png.decode(Buffer.from(shot.data, 'base64'));
		var m = await p.value('(() => { const v = document.querySelector(".view3d .viewport").getBoundingClientRect(), b = document.querySelector(".view3d select.shading").getBoundingClientRect();\n' +
			'return { x0 : Math.floor(b.left - v.left), y0 : Math.floor(b.top - v.top), x1 : Math.ceil(b.right - v.left), y1 : Math.ceil(b.bottom - v.top) }; })()');
		im.skip = function (k) { var x = k % im.width, y = Math.floor(k / im.width); return x >= m.x0 && x < m.x1 && y >= m.y0 && y < m.y1; };
		return im;
	};
	// the menu set as a person sets it, then two frames for the view to draw
	var choose = function (value) {
		return p.value('(() => { const s = document.querySelector(".view3d select.shading"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, ' + JSON.stringify(value) + ');\n' +
			's.dispatchEvent(new Event("change", { bubbles : true })); return new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(s.value)))); })()');
	};
	var spread = function (im, k) { var a = im.rgba[4 * k], b = im.rgba[4 * k + 1], c = im.rgba[4 * k + 2]; return Math.max(a, b, c) - Math.min(a, b, c); };

	it('gets the exact part with the view mesh, and the menu shows reflection lines and curvature on the part, then the same lit part again @slow', async function () {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, DOC), 'utf8'));
		p = await chrome.page(browser, 'about:blank');
		await p.send('Emulation.setDeviceMetricsOverride', { width : WIDTH, height : HEIGHT, deviceScaleFactor : 1, mobile : false });
		await p.send('Emulation.setEmulatedMedia', { features : [ { name : 'prefers-color-scheme', value : 'light' } ] });
		await p.send('Page.addScriptToEvaluateOnNewDocument', { source : watcher });
		await p.send('Page.navigate', { url : url.pathToFileURL(page).href + '#' + key + '=' + await encode(doc) });
		var refine = await waitFor(function (s) { return s && s.replies.filter(function (r) { return r.kind === 'refine'; })[0]; }, 'the view mesh');
		refine.scene.should.be.true();
		refine.brep.should.be.true('the view mesh\'s scene carries the exact part');
		var first = (await state()).replies.filter(function (r) { return r.kind === 'result'; })[0];
		first.brep.should.be.false('the analysis mesh\'s scene does not');
		await sleep(300);

		var menu = await p.value('(() => { const s = document.querySelector(".view3d select.shading"); return s ? { value : s.value, label : s.getAttribute("aria-label"), options : [...s.options].map(o => [o.value, o.textContent]) } : null; })()');
		should(menu).not.be.null();
		menu.should.eql({ value : 'studio', label : 'Shading', options : [['studio', 'Studio'], ['zebra', 'Zebra'], ['curvature', 'Curvature']] });

		// studio: the part lit in the view's blue; its tinted pixels are the part's pixels for the other pictures
		var studio = await picture(), part = [];
		for (var k = 0; k < studio.width * studio.height; k++) if (!studio.skip(k) && spread(studio, k) > TINT_SPREAD) part.push(k);
		part.length.should.be.above(MIN_COVERED);

		// zebra: the part's pixels in black and white stripes, no longer tinted
		(await choose('zebra')).should.equal('zebra');
		var zebra = await picture(), dark = 0, light = 0, tinted = 0;
		part.forEach(function (k) {
			var hi = Math.max(zebra.rgba[4 * k], zebra.rgba[4 * k + 1], zebra.rgba[4 * k + 2]), lo = Math.min(zebra.rgba[4 * k], zebra.rgba[4 * k + 1], zebra.rgba[4 * k + 2]);
			if (hi <= DARK) dark++; else if (lo >= LIGHT) light++;
			if (hi - lo > TINT_SPREAD) tinted++;
		});
		var says = dark + ' dark, ' + light + ' light, ' + tinted + ' tinted of ' + part.length + ' part pixels';
		(dark / part.length).should.be.above(MIN_STRIPE_SHARE, says);
		(light / part.length).should.be.above(MIN_STRIPE_SHARE, says);
		(tinted / part.length).should.be.below(MAX_TINTED_ZEBRA, says);

		// curvature: blue where the bracket is hollow (its screw holes), neither red nor blue on its flat faces
		(await choose('curvature')).should.equal('curvature');
		var curv = await picture(), red = 0, blue = 0;
		part.forEach(function (k) {
			var R = curv.rgba[4 * k], B = curv.rgba[4 * k + 2];
			if (R - B > HUE_LEVELS) red++; else if (B - R > HUE_LEVELS) blue++;
		});
		// (the pictures, for a check page, when asked)
		if (process.env.SHADING_OUT) {
			[['studio', studio], ['zebra', zebra], ['curvature', curv]].forEach(function (x) { fs.writeFileSync(path.join(process.env.SHADING_OUT, x[0] + '.png'), png.encode({ width : x[1].width, height : x[1].height, rgba : x[1].rgba })); });
		}
		var said = red + ' red, ' + blue + ' blue of ' + part.length + ' part pixels';
		(blue / part.length).should.be.above(MIN_HOLLOW_SHARE, said);
		(red / part.length).should.be.below(MAX_BULGE_SHARE, said);

		// back to studio: the same picture as before
		(await choose('studio')).should.equal('studio');
		var back = await picture(), changed = 0;
		for (var j = 0; j < back.width * back.height; j++) {
			if (Math.abs(back.rgba[4 * j] - studio.rgba[4 * j]) > 2 || Math.abs(back.rgba[4 * j + 1] - studio.rgba[4 * j + 1]) > 2 || Math.abs(back.rgba[4 * j + 2] - studio.rgba[4 * j + 2]) > 2) changed++;
		}
		(changed / (back.width * back.height)).should.be.below(MAX_STUDIO_CHANGE, changed + ' pixels changed');
	});
});
