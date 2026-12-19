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

describe('the editor shades the shown part from its exact surfaces, with a Studio / Zebra / Curvature menu (#256)', function () {
	this.timeout(budget(SOFTWARE_RAYS_TEST));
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
		var until = Date.now() + budget(SOFTWARE_RAYS_WAIT);
		for (;;) {
			var s = await state();
			if (s !== null && s.errors.length > 0) throw new Error('the editor reported ' + s.errors.join('; '));
			var r = test(s);
			if (r) return r;
			if (Date.now() > until) throw new Error('timed out waiting for ' + what);
			await sleep(POLL_MS);
		}
	};
	// the 3D view's picture, from the page's own pixels
	var picture = async function () {
		var r = await p.value('(() => { const b = document.querySelector(".view3d .viewport").getBoundingClientRect(); return { x : b.left, y : b.top, width : b.width, height : b.height }; })()');
		var shot = await p.send('Page.captureScreenshot', { format : 'png', clip : Object.assign({ scale : 1 }, r) });
		return png.decode(Buffer.from(shot.data, 'base64'));
	};
	var spread = function (im, k) { var a = im.rgba[4 * k], b = im.rgba[4 * k + 1], c = im.rgba[4 * k + 2]; return Math.max(a, b, c) - Math.min(a, b, c); };

	// The exact view spike (#614) draws the editor's solid by rays from its operands' exact formulas and asks for no view
	// mesh: main's shading from the view mesh (#256) has nothing to shade there, so its menu is hidden while the rays draw.
	// What must hold on the spike: the engine sends no view mesh, the rays draw the part, and no menu offers what they do
	// not do. (Zebra and curvature drawn by rays are work for the spike's harvest.)
	it('on the exact view spike: no view mesh, the part drawn by rays, and no shading menu over it (#614) @slow', async function () {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, DOC), 'utf8'));
		p = await chrome.page(browser, 'about:blank');
		await p.send('Emulation.setDeviceMetricsOverride', { width : WIDTH, height : HEIGHT, deviceScaleFactor : 1, mobile : false });
		await p.send('Emulation.setEmulatedMedia', { features : [ { name : 'prefers-color-scheme', value : 'light' } ] });
		await p.send('Page.addScriptToEvaluateOnNewDocument', { source : watcher });
		await p.send('Page.navigate', { url : url.pathToFileURL(page).href + '#' + key + '=' + await encode(doc) });
		var first = await waitFor(function (s) { return s && s.replies.filter(function (r) { return r.kind === 'result' && r.ok; })[0]; }, 'the exact result');
		first.brep.should.be.false('the analysis mesh\'s scene carries no exact part');
		// the rays' canvas drawn, once its shader is compiled in the background
		var until = Date.now() + budget(SOFTWARE_RAYS_WAIT), shown = null;
		while ((shown = await p.value('(() => { const c = document.querySelector(".view3d canvas.gpu-preview"); return c ? getComputedStyle(c).display : null; })()')) !== 'block') {
			if (Date.now() > until) throw new Error('timed out waiting for the rays to draw: ' + shown);
			await sleep(POLL_MS);
		}
		await sleep(1000);
		var s = await state();
		s.replies.filter(function (r) { return r.kind === 'refine'; }).length.should.equal(0, 'no view mesh asked for or sent');
		var studio = await picture(), part = 0;
		for (var k = 0; k < studio.width * studio.height; k++) if (spread(studio, k) > TINT_SPREAD) part++;
		part.should.be.above(MIN_COVERED, 'the rays draw the part');
		(await p.value('!!document.querySelector(".view3d select.shading")')).should.equal(false, 'no shading menu over the rays');
	});
});
