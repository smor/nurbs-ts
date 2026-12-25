// gate:fast draws: packages/draw-three/ editor/fit.ts editor/auto.ts src/model/Canonical.ts src/model/RayPlans.ts src/model/PreviewPlans.ts src/model/Model.ts scripts/check-page/png.mjs test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');

// The Rays adapter (#650, slice 2; XV-08, XV-09): main's mesh drawing with the Rays adapter laid over it, as the editor
// makes them, in headless Chrome on SwiftShader. Told it draws on a GPU, it draws the rays there (slowly, but the gate can
// read them); told the renderer is SwiftShader, it makes no canvas and says why. What is read is the page: the rays'
// canvas, the adapter's words, the page's own screenshots and both picks at the same pixels.

var ROOT = path.join(__dirname, '..');
var W = 640, H = 480;
var BRACKET = 'test/fixtures/samples/wall-bracket.graph.json';
// a part with an operand the rays do not cover: a plate extruded from a sketch
var SKETCHED = 'test/fixtures/samples/sketched-plate.graph.json';
/** The longest the first program may take to reach the canvas on SwiftShader, in ms (2.7 s measured, #650). */
var COMPILE_MS = 60000;
/**
 * The longest a change of roles between the two ray workers may take on SwiftShader, in ms (#650 slice 7c): it waits for
 * the programs compiled before it, one after another in the browser's one shader compiler (the first worker's generic
 * program, then the part's own programs and the volume's in the back worker). The first one at rest, measured 2026-12-25:
 * 34 s on a quiet machine, 48 to 52 s with two other specs running, past COMPILE_MS in the gate's parallel slow run.
 */
var PAIR_FLIP_MS = 3 * COMPILE_MS;
/** The grid of pixels both picks are read at: 32 columns by 24 rows over the view. */
var COLUMNS = 32, ROWS = 24;
/** How far round a pixel the mesh's pick is read for an outline (an edge of the part, or between two of its faces), in pixels. */
var OUTLINE = 2;
/** A screenshot's pixel is the same as another's when no channel differs by more than this. */
var LEVELS = 8;

var docOf = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var arr = function (a) { return Array.from(a); };
var rawOf = function (plan) { return plan.unsupported != null ? { unsupported : plan.unsupported + (plan.feature != null ? ' (' + plan.feature + ')' : '') } : { key : plan.key, glsl : plan.glsl, rows : arr(plan.rows), values : arr(plan.values), faces : plan.faces }; };
var planOf = function (file, maxVectors) { return rawOf(lib.RayPlans.plan(new lib.Graph().previewTree(docOf(file), {}), { maxVectors : maxVectors })); };
// a plan whose shader no browser has compiled before: a comment of this run in its GLSL, so that the browser's and the
// driver's shader caches miss and the compile takes its real time
var fresh = function (raw) { return Object.assign({}, raw, { glsl : '// run ' + process.pid + ' ' + Date.now() + '\n' + raw.glsl }); };
// the wall bracket with every edge rounded: a part with a feature the rays do not draw
var roundedBracket = function () {
	var doc = docOf(BRACKET);
	doc.nodes.rounded = { type : 'finish/round', in : { of : '@bracket', edges : '*', radius : 1, shape : 'circular' } };
	doc.outputs = { rounded : '@rounded' };
	return doc;
};

describe('the Rays adapter draws a part by rays over the mesh, and the mesh stands in where it cannot (#650)', function () {
	this.timeout(budget(600000));
	var dir, page, browser, png, spec, editorRays;

	before(async function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-rays-adapter-'));
		page = pages.bundle('raysAdapter.ts', dir, 'rays-adapter', { width : W, height : H, background : '#ffffff' }, { RAY_WORKER_SOURCE : 'rayWorker.ts' });
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/png.mjs')).href);
		spec = await pages.specOf(BRACKET);
		// the editor's own planner and words (editor/rays.ts), bundled for Node
		var esbuild = require('esbuild');
		var out = esbuild.buildSync({ entryPoints : [ path.join(ROOT, 'editor', 'rays.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		editorRays = m.exports;
		browser = await chrome.chrome();
	});
	after(async function () { if (browser) await chrome.close(browser); if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

	// (`where`: the page draws the rays itself, the default; in a worker, as the editor does since #650 slice 7b; or asks a
	// worker that makes no view, or asks one where the browser cannot hand it a canvas)
	var open = async function (software, where) {
		var p = await chrome.page(browser, page);
		await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
		var max = await p.value('window.ra.made(' + JSON.stringify(software) + ',' + JSON.stringify(where || 'page') + ')');
		await p.value('window.ra.solid(' + JSON.stringify(spec) + ')');
		await p.value('window.ra.turn()');
		return { p : p, max : max };
	};
	// the least share of pixels a shading must change (the bracket covers about a fifth of the view)
	var SHADING_CHANGE = 0.05;
	var shot = async function (p) {
		var r = await p.send('Page.captureScreenshot', { format : 'png', clip : { x : 0, y : 0, width : W, height : H, scale : 1 } });
		return png.decode(Buffer.from(r.data, 'base64')).rgba;
	};
	// the share of pixels where two screenshots differ
	var differ = function (a, b) {
		var n = 0;
		for (var i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > LEVELS || Math.abs(a[i + 1] - b[i + 1]) > LEVELS || Math.abs(a[i + 2] - b[i + 2]) > LEVELS) n++;
		return n / (a.length / 4);
	};

	it('on a software GPU, makes no canvas for the rays, takes no plan and names the renderer and why the mesh is drawn @slow', async function () {
		var o = await open('SwiftShader');
		should(o.max).equal(null, 'no plan is asked for where the rays are never drawn');
		var s = await o.p.value('window.ra.show(' + JSON.stringify(planOf(BRACKET, 200)) + ')');
		s.drawing.should.be.false();
		should(s.canvas).equal(null, 'no canvas is made for the rays');
		s.fallback.should.equal('the GPU is emulated in software here (SwiftShader): a picture by rays would hold the page up for seconds, so the mesh is drawn');
	});

	it('for a part with an operand the rays do not cover (a twisted extrusion, a rounded bracket), keeps the mesh and names the operand in the editor\'s words @slow', async function () {
		var o = await open(null);
		// the planner takes the preview engine's answer (Graph.previewTree, in a worker in the editor), and the document
		var part = function (doc) {
			var answer;
			try { answer = { tree : new lib.Graph().previewTree(doc) }; } catch (e) { answer = { error : e.message }; }
			return editorRays.raysPart(answer, doc, o.max);
		};
		// the editor's planner (editor/rays.ts) on the document, as the editor gives the adapter its result's part
		// the sketched plate, twisted: a straight extrusion is drawn by rays (slice 3), a twisted one is not yet
		var twisted = docOf(SKETCHED);
		twisted.nodes.plate.in.twist = 30;
		var raw = part(twisted);
		should.exist(raw.unsupported, 'the twisted plate has no ray plan');
		var s = await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		s.drawing.should.be.false();
		s.fallback.should.equal('the extrusion "plate" is not drawn by rays yet: the mesh is drawn');
		[ null, 'none' ].should.containEql(s.canvas, 'the rays\' canvas, if made, is hidden');
		s = await o.p.value('window.ra.show(' + JSON.stringify(part(roundedBracket())) + ')');
		s.drawing.should.be.false();
		s.fallback.should.equal('the rounding "rounded" is not drawn by rays yet: the mesh is drawn');
		// more operands than a preview tree takes (Model.PREVIEW_LEAVES): the count, in the rays' words
		var many = { version : 2, nodes : { b0 : { type : 'primitive/box', in : { width : 1, depth : 1, height : 1 } } }, outputs : {} }, last = '@b0';
		for (var k = 1; k <= lib.Model.PREVIEW_LEAVES; k++) {
			many.nodes['b' + k] = { type : 'primitive/box', in : { width : 1, depth : 1, height : 1 } };
			many.nodes['u' + k] = { type : 'boolean/union', in : { a : last, b : '@b' + k } };
			last = '@u' + k;
		}
		many.outputs.part = last;
		part(many).unsupported.should.equal('the part has more than ' + lib.Model.PREVIEW_LEAVES + ' operands, too many for the rays');
	});

	it('when the shader of a plan does not compile, keeps the mesh and says so @slow', async function () {
		var o = await open(null);
		var raw = fresh(planOf(BRACKET, o.max));
		raw.key = 'broken ' + Date.now();
		raw.glsl = raw.glsl.replace('void rayTrace( vec3 o, vec3 d ) {', 'void rayTrace( vec3 o, vec3 d ) { this is not GLSL;');
		await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')');
		var s = await o.p.value('window.ra.state()');
		console.log('      a broken shader: on screen ' + done.drawing + ' after ' + Math.round(done.ms) + ' ms; the note: "' + s.fallback + '"');
		s.drawing.should.be.false('the rays are not drawn');
		s.canvas.should.equal('none');
		should(s.fallback).match(/^the rays' shader for this part did not compile \(.+\): the mesh is drawn$/);
	});

	it('takes the colours of a new theme: the background and the part are drawn again in them @slow', async function () {
		var o = await open(null);
		await o.p.value('window.ra.show(' + JSON.stringify(planOf(BRACKET, o.max)) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		var pixel = function (im, x, y) { var k = 4 * (y * W + x); return [ im[k], im[k + 1], im[k + 2] ]; };
		// a pixel of the part (the view's centre, where both picks name a face) and one of the background (a corner, off the grid)
		var names = await o.p.value('window.ra.picks([[' + (W / 2) + ',' + (H / 2) + ']])');
		should.exist(names[0][0], 'the view\'s centre is on the part');
		await o.p.value('window.ra.unlight()');
		await o.p.value('window.ra.colors("#c03020", "#101418")');
		var im = await shot(o.p), part = pixel(im, W / 2, H / 2), back = pixel(im, 2, 2);
		console.log('      after the theme changed: the part ' + part.join(',') + ', the background ' + back.join(','));
		back.should.eql([ 16, 20, 24 ], 'the background is the new one');
		(part[0] > 2 * part[2] && part[0] > 2 * part[1]).should.be.true('the part is drawn in the new red: ' + part);
	});

	it('offers studio, zebra and curvature, and each choice reaches the ray picture; zebra compiles nothing, curvature its own variant (XV-19) @slow', async function () {
		var o = await open(null);
		(await o.p.value('window.ra.capabilities()')).shadings.should.eql([ 'studio', 'zebra', 'curvature' ]);
		await o.p.value('window.ra.show(' + JSON.stringify(planOf(BRACKET, o.max)) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		await o.p.value('window.ra.unlight()');
		var before = (await o.p.value('window.ra.shading("studio")')).linked, studio = await shot(o.p);
		var zebraLinked = (await o.p.value('window.ra.shading("zebra")')).linked;
		var zebra = await shot(o.p);
		await o.p.value('window.ra.shading("curvature")');
		(await o.p.value('window.ra.settled()')).should.be.true('the curvature variant is drawn');
		var curvature = await shot(o.p);
		await o.p.value('window.ra.shading("studio")');
		(await o.p.value('window.ra.settled()')).should.be.true('studio\'s program is drawn again');
		var again = await shot(o.p);
		console.log('      zebra differs from studio on ' + (100 * differ(studio, zebra)).toFixed(1) + ' % of the pixels, curvature on ' + (100 * differ(studio, curvature)).toFixed(1) + ' %, studio again on ' + (100 * differ(studio, again)).toFixed(2) + ' %; programs linked for zebra: ' + (zebraLinked - before));
		differ(studio, zebra).should.be.above(SHADING_CHANGE, 'zebra changes the ray picture');
		differ(studio, curvature).should.be.above(SHADING_CHANGE, 'curvature changes the ray picture');
		differ(zebra, curvature).should.be.above(SHADING_CHANGE, 'zebra and curvature differ');
		differ(studio, again).should.equal(0, 'studio again is the picture before');
		(zebraLinked - before).should.equal(0, 'zebra is a uniform: no program is linked');
	});

	it('when the context is lost while the first picture is being finished, keeps the mesh, never shows the rays until it is back, then draws them @slow', async function () {
		var o = await open(null);
		var mesh = await shot(o.p);
		// the wait on the first picture's fence fails, as on a context the GPU dropped (and the context is lost)
		await o.p.value('window.ra.fence("fail")');
		await o.p.value('window.ra.show(' + JSON.stringify(fresh(planOf(BRACKET, o.max))) + ')');
		(await o.p.value('window.ra.untilLost(' + COMPILE_MS + ')')).should.be.true('the context is lost at the first picture\'s fence');
		var s = await o.p.value('window.ra.state()');
		console.log('      lost at the fence: rays on screen ' + s.drawing + ', ever while lost ' + s.shownLost + '; the note: "' + s.fallback + '"');
		s.shownLost.should.be.false('the rays\' canvas is never shown while its context is lost');
		s.drawing.should.be.false();
		s.canvas.should.equal('none');
		s.fallback.should.equal('the GPU dropped the rays\' drawing context: the mesh is drawn until it is back');
		should(s.maxVectors).equal(null, 'no uniform limit is given while the context is lost (no plan is refused for it)');
		differ(mesh, await shot(o.p)).should.be.below(0.001, 'the screenshot is the mesh\'s');
		await o.p.value('window.ra.restore()');
		var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')');
		done.drawing.should.be.true('the rays are drawn again once the context is back');
		differ(mesh, await shot(o.p)).should.be.above(0.001, 'the rays\' picture is on screen');
		(await o.p.value('window.ra.state()')).maxVectors.should.equal(o.max, 'the uniform limit is given again');
	});

	it('when the context is lost with the rays drawn, shows the mesh, and once it is back shows the rays only with the part drawn @slow', async function () {
		var o = await open(null);
		await o.p.value('window.ra.show(' + JSON.stringify(planOf(BRACKET, o.max)) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		var drawn = await shot(o.p);
		await o.p.value('window.ra.lose()');
		var s1 = await o.p.value('window.ra.state()');
		s1.drawing.should.be.false();
		s1.canvas.should.equal('none');
		s1.fallback.should.equal('the GPU dropped the rays\' drawing context: the mesh is drawn until it is back');
		// back: the canvas is shown only once the restored context has drawn the part
		await o.p.value('window.ra.restore()');
		var s2 = await o.p.value('window.ra.state()'), at = s2.drawing ? await shot(o.p) : null;
		var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')');
		var back = await shot(o.p);
		console.log('      restored: rays on screen at once ' + s2.drawing + (at != null ? ' (' + (100 * differ(drawn, at)).toFixed(2) + ' % differs from the rays before the loss)' : '') +
			'; once drawn, ' + (100 * differ(drawn, back)).toFixed(3) + ' % differs');
		if (at != null) differ(drawn, at).should.be.below(0.001, 'shown at once after the restore, the canvas holds the part');
		done.drawing.should.be.true('the rays are drawn again');
		differ(drawn, back).should.be.below(0.001, 'the rays\' picture after the restore is the one before the loss');
	});

	it('when the context is lost while a shader compiles (the canvas hidden), tells the editor the new reason, and draws the part once it is back @slow', async function () {
		var o = await open(null);
		await o.p.value('window.ra.show(' + JSON.stringify(planOf(BRACKET, o.max)) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		var drawn = await shot(o.p);
		// another program for the same part, held before its picture is finished: the canvas is hidden, the mesh shows
		await o.p.value('window.ra.fence("hold")');
		var s0 = await o.p.value('window.ra.show(' + JSON.stringify(Object.assign(fresh(planOf(BRACKET, o.max)), { key : 'another ' + Date.now() })) + ')');
		s0.canvas.should.equal('none');
		(await o.p.value('window.ra.untilHeld(' + COMPILE_MS + ')')).held.should.be.true();
		s0 = await o.p.value('window.ra.state()');
		s0.fallback.should.equal('the mesh is drawn while the rays\' shader is built');
		await o.p.value('window.ra.lose()');
		var s1 = await o.p.value('window.ra.state()');
		console.log('      lost while compiling: changes told ' + s0.changes + ' -> ' + s1.changes + '; the note: "' + s1.fallback + '"');
		s1.changes.should.be.above(s0.changes, 'the editor is told, so that its note changes');
		s1.fallback.should.equal('the GPU dropped the rays\' drawing context: the mesh is drawn until it is back');
		await o.p.value('window.ra.fence("real")');
		await o.p.value('window.ra.restore()');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true('the rays are drawn again');
		differ(drawn, await shot(o.p)).should.be.below(0.001, 'the same part, drawn again');
	});

	// Auto (#650 slice 7, editor/auto.ts): the part's frames, measured on this device by the adapter, judged by the chooser
	it('times the part as a drag draws it and gives Auto real frames: on SwiftShader the bracket exceeds the 35 ms bar and keeps the mesh, with a bar above its frames it is drawn by rays; none while the context is lost @slow', async function () {
		var o = await open(null);
		await o.p.value('window.ra.show(' + JSON.stringify(planOf(BRACKET, o.max)) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		var a = await o.p.value('window.ra.auto(35)');
		console.log('      the bracket\'s frames here, as a drag draws them: ' + a.frames.map(function (x) { return typeof x == 'number' ? x.toFixed(1) : x; }).join(', ') + ' ms; Auto at 35 ms: ' + JSON.stringify(a.verdict));
		a.frames.every(function (x) { return typeof x == 'number' && x > 0; }).should.be.true();
		a.verdict.kind.should.equal('mesh');
		a.verdict.reason.should.match(/past the 35 ms bar/);
		var top = Math.ceil(Math.max.apply(null, a.frames) * 4);
		var b = await o.p.value('window.ra.auto(' + top + ')');
		b.verdict.kind.should.equal('rays', 'under a bar of ' + top + ' ms, frames ' + b.frames.join(', '));
		await o.p.value('window.ra.lose()');
		var l = await o.p.value('window.ra.frameTimes(1)');
		l.frames[0].should.equal('lost', 'no frame while the context is lost');
		l.losses.should.equal(1);
	});

	it('keeps the mesh on screen while the shader compiles, then shows the rays, which name the face the mesh names off the outline @slow', async function () {
		var o = await open(null);
		o.max.should.be.above(24, 'a plan may take uniforms here');
		var mesh = await shot(o.p);
		var raw = fresh(planOf(BRACKET, o.max));
		// the program's first picture is held as not yet finished by the GPU, so that the screenshot is taken while the
		// rays are not ready, whatever the compile takes
		await o.p.value('window.ra.fence("hold")');
		var before = await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		before.drawing.should.be.false('a new program is not on screen at once');
		before.canvas.should.equal('none', 'the rays\' canvas is hidden while its program compiles');
		before.fallback.should.equal('the mesh is drawn while the rays\' shader is built');
		// past the compile: the program is drawn, its picture held as unfinished
		var held = await o.p.value('window.ra.untilHeld(' + COMPILE_MS + ')');
		held.held.should.be.true('the program compiled and its first picture waits on the GPU within ' + COMPILE_MS + ' ms');
		var during = await shot(o.p);
		var still = await o.p.value('window.ra.state()');
		var d0 = differ(mesh, during);
		console.log('      while the rays are not ready: ' + (100 * d0).toFixed(3) + ' % of the screenshot differs from the mesh alone');
		still.drawing.should.be.false('the rays are not on screen before their picture is finished');
		still.canvas.should.equal('none');
		d0.should.be.below(0.001, 'the screenshot while the rays are not ready is the mesh\'s');
		await o.p.value('window.ra.fence("real")');
		var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')');
		done.drawing.should.be.true('the rays reach the screen within ' + COMPILE_MS + ' ms');
		var after = await o.p.value('window.ra.state()');
		after.canvas.should.equal('block');
		should(after.fallback).be.null();
		var rays = await shot(o.p);
		var d1 = differ(mesh, rays);
		console.log('      the rays reached the screen in ' + Math.round(done.ms) + ' ms; then ' + (100 * d1).toFixed(2) + ' % of the screenshot differs from the mesh\'s');
		d1.should.be.above(0.001, 'the screenshot is the rays\' picture now, not the mesh\'s');
		// both picks on a grid: the same face name, except at pixels on the outline (within OUTLINE px of a change of the mesh's pick)
		var grid = [];
		for (var i = 0; i < COLUMNS; i++) for (var j = 0; j < ROWS; j++) grid.push([ Math.round((i + 0.5) * W / COLUMNS), Math.round((j + 0.5) * H / ROWS) ]);
		var named = await o.p.value('window.ra.picks(' + JSON.stringify(grid) + ')');
		var same = 0, outline = 0, wrong = [], faces = new Set();
		for (var k = 0; k < grid.length; k++) {
			if (named[k][0] === named[k][1]) { same++; if (named[k][1] != null) faces.add(named[k][1]); continue; }
			var ring = [];
			for (var dx = -OUTLINE; dx <= OUTLINE; dx++) for (var dy = -OUTLINE; dy <= OUTLINE; dy++) if (dx != 0 || dy != 0) ring.push([ grid[k][0] + dx, grid[k][1] + dy ]);
			var around = await o.p.value('window.ra.meshPicks(' + JSON.stringify(ring) + ')');
			if (around.some(function (n) { return n !== named[k][1]; })) outline++;
			else wrong.push({ at : grid[k], rays : named[k][0], mesh : named[k][1] });
		}
		console.log('      ' + grid.length + ' pixels: ' + same + ' named the same (' + faces.size + ' faces), ' + outline + ' differ on the outline, ' + wrong.length + ' elsewhere');
		wrong.should.eql([], 'off the outline, the rays\' pick names the mesh\'s face');
		faces.size.should.be.aboveOrEqual(5, 'the grid crosses several faces of the bracket');
		// the pointer leaves: nothing is lit
		await o.p.value('window.ra.unlight()');
	});

	// On a real GPU, the pottery shelf's first picture drawn at the hidden canvas's default size, then its
	// first at the full size right after the resize, lost the GPU process (#650, slice 6): a new view draws its first
	// picture at the drawing's size.
	it('draws a new view\'s first picture at the drawing\'s size, never at the canvas\'s default 300 x 150 @slow', async function () {
		var o = await open(null);
		var raw = fresh(planOf(BRACKET, o.max));
		await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')');
		done.drawing.should.be.true('the rays reach the screen within ' + COMPILE_MS + ' ms');
		var d = await o.p.value('window.ra.screenDraws()');
		console.log('      the pictures drawn on the rays\' canvas: ' + d.draws.join(', ') + '; its buffer ' + d.buffer);
		d.draws.length.should.be.above(0);
		d.buffer.should.equal(W + ' x ' + H);
		d.draws.forEach(function (s) { s.should.equal(W + ' x ' + H, 'every picture at the drawing\'s size'); });
	});

	// A shelf's program (islands, its numbers in a data texture) after a lost and restored context (#650, slice 6): the
	// shelf is drawn by rays again, not left on the mesh. Two brackets, the second far out of the frame, as two pieces.
	it('when the context is lost with a shelf drawn, shows the mesh, and once it is back draws the shelf by rays again @slow', async function () {
		var o = await open(null);
		var tree = new lib.Graph().previewTree(docOf(BRACKET), {});
		var s = lib.RayPlans.shelf([ { name : 'near', tree : tree, move : [0, 0, 0] }, { name : 'far', tree : tree, move : [5000, 0, 0] } ]);
		var plan = lib.RayPlans.plan(s.tree, { maxVectors : 32, islands : true, dataTexture : true });
		should(plan.unsupported).equal(undefined);
		plan.texture.should.be.true('the shelf\'s numbers are read from a texture');
		plan.islands.length.should.equal(2);
		var raw = Object.assign(rawOf(plan), { texture : true, dataWidth : plan.dataWidth, pieces : s.piece.map(function (k) { return ['near', 'far'][k]; }) });
		await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true('the shelf is drawn by rays');
		var drawn = await shot(o.p);
		await o.p.value('window.ra.lose()');
		var s1 = await o.p.value('window.ra.state()');
		s1.drawing.should.be.false();
		s1.fallback.should.equal('the GPU dropped the rays\' drawing context: the mesh is drawn until it is back');
		await o.p.value('window.ra.restore()');
		var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')');
		var back = await shot(o.p), after = await o.p.value('window.ra.state()');
		console.log('      the shelf by rays back ' + Math.round(done.ms) + ' ms after the restore; ' + (100 * differ(drawn, back)).toFixed(3) + ' % of the screenshot differs from before the loss');
		done.drawing.should.be.true('the shelf is drawn by rays again');
		after.canvas.should.equal('block');
		should(after.fallback).equal(null);
		differ(drawn, back).should.be.below(0.001, 'the shelf\'s picture after the restore is the one before the loss');
		var named = await o.p.value('window.ra.picks([[' + (W / 2) + ',' + (H / 2) + ']])');
		named[0][0].should.equal('piece:near', 'the pick names the piece again');
	});

	it('on the shelf, the rays\' pick names the piece a leaf is of where the mesh names a face (#650, slice 6) @slow', async function () {
		var o = await open(null);
		var raw = fresh(planOf(BRACKET, o.max));
		raw.pieces = raw.faces.map(function () { return 'the bracket'; });
		await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		var named = await o.p.value('window.ra.picks([[' + (W / 2) + ',' + (H / 2) + '], [2, 2]])');
		named[0][0].should.equal('piece:the bracket', 'the leaf under the centre is of the piece');
		should(named[1][0]).equal(null, 'the background names nothing');
	});

	// The rays drawn in a worker (#650 slice 7b, D-09, the owner's decision of 2026-12-22): the compile at a program's first
	// draw then holds the worker, not the page. SwiftShader gives WebGL 2 in a worker, so the gate reads this path too.
	it('drawn in a worker, the rays show the page path\'s picture, pick the faces it picks, and the context comes back after a loss @slow', async function () {
		var a = await open(null, 'page'), b = await open(null, 'worker');
		var raw = fresh(planOf(BRACKET, a.max));
		b.max.should.equal(a.max, 'the worker\'s view takes as many uniform vectors as the page\'s');
		await a.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		await b.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		(await a.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		var done = await b.p.value('window.ra.drawn(' + COMPILE_MS + ')');
		done.drawing.should.be.true('the worker\'s rays reach the screen');
		var st = await b.p.value('window.ra.state()');
		st.inWorker.should.be.true('the rays\' canvas was handed to the worker');
		should(st.fallback).equal(null);
		var onPage = await shot(a.p), inWorker = await shot(b.p);
		var d = differ(onPage, inWorker);
		console.log('      in the worker: on screen in ' + Math.round(done.ms) + ' ms; ' + (100 * d).toFixed(3) + ' % of the screenshot differs from the page path\'s');
		d.should.be.below(0.001, 'the worker draws the page path\'s picture');
		// the picks of both paths on a grid: the same names
		var grid = [];
		for (var i = 0; i < COLUMNS; i += 2) for (var j = 0; j < ROWS; j += 2) grid.push([ Math.round((i + 0.5) * W / COLUMNS), Math.round((j + 0.5) * H / ROWS) ]);
		var pa = await a.p.value('window.ra.picks(' + JSON.stringify(grid) + ')'), pb = await b.p.value('window.ra.picks(' + JSON.stringify(grid) + ')');
		var differs = grid.filter(function (_, k) { return pa[k][0] !== pb[k][0]; });
		var faces = new Set(pb.map(function (n) { return n[0]; }).filter(function (n) { return n != null; }));
		console.log('      ' + grid.length + ' picks: ' + differs.length + ' differ from the page path\'s, ' + faces.size + ' faces named');
		differs.should.eql([], 'the worker\'s picks are the page path\'s');
		faces.size.should.be.aboveOrEqual(5);
		// the context lost in the worker: the mesh, with the reason; back, the same picture
		await b.p.value('window.ra.lose()');
		var lost = await b.p.value('window.ra.state()');
		lost.drawing.should.be.false();
		lost.canvas.should.equal('none');
		lost.fallback.should.equal('the GPU dropped the rays\' drawing context: the mesh is drawn until it is back');
		await b.p.value('window.ra.restore()');
		(await b.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true('drawn again once the worker\'s context is back');
		var back = await shot(b.p);
		console.log('      after the loss: ' + (100 * differ(inWorker, back)).toFixed(3) + ' % differs from before');
		differ(inWorker, back).should.be.below(0.001, 'the picture after the restore is the one before the loss');
		await a.p.close(); await b.p.close();
	});

	// Two workers (#650 slice 7c, D-05, the owner's decision of 2026-12-22): the part's first picture by the generic program
	// in the front worker, with no compile there; the part's own program compiled and first drawn in the back worker alone
	// (its compile held a while: the front draws every value meanwhile); then the page shows the back worker's canvas, with
	// the same bytes, and the next values are drawn there. The generic program here is of the bracket's kinds only (boxes
	// and cylinders, `RayPlans.genericOf`), which SwiftShader compiles in seconds; testRayDraw holds the whole one to each
	// part's own program, byte for byte
	it('in two workers, the front draws the generic program\'s first picture and every value while the back compiles the part\'s own program, then the back\'s canvas takes over with the same bytes and the next values @slow', async function () {
		var generic = { glsl : lib.RayPlans.genericOf(['box', 'cylinder']), width : lib.RayPlans.GENERIC_WIDTH };
		var p = await chrome.page(browser, page);
		await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
		var max = await p.value('window.ra.made(null, "worker", ' + JSON.stringify(generic) + ')');
		await p.value('window.ra.solid(' + JSON.stringify(spec) + ')');
		await p.value('window.ra.turn()');
		var plan = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : max });
		var mark = '// own ' + process.pid + ' ' + Date.now();
		var raw = Object.assign(rawOf(plan), { glsl : mark + '\n' + plan.glsl, code : Array.from(plan.code) }, plan.fast != null ? { fast : mark + '\n' + plan.fast } : {});
		var markers = [ mark, 'rayGeneric' ];
		var start = await p.value('window.ra.pair(' + JSON.stringify(markers) + ')');
		start.canvases.should.equal(2, 'two canvases for the rays');
		start.front.should.equal(0);
		// the back's compiles held: its own program waits; the front draws the first picture and each value
		// (held for longer than every wait below: let go only by the explicit release)
		await p.value('window.ra.hold(1, ' + (4 * COMPILE_MS) + ')');
		await p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		var done = await p.value('window.ra.drawn(' + COMPILE_MS + ')');
		done.drawing.should.be.true('the first picture is on screen');
		var first = await p.value('window.ra.pair(' + JSON.stringify(markers) + ')');
		first.front.should.equal(0, 'drawn by the front worker');
		first.workers[0].marked[0].should.equal(0, 'the front worker compiled no program of the part\'s own');
		first.workers[0].marked[1].should.be.above(0, 'it drew the generic program');
		var drawsBefore = first.workers[0].pictures, values = 5;
		for (var k = 0; k < values; k++) await p.value('window.ra.orbitDrawn(0.01)');
		var during = await p.value('window.ra.pair(' + JSON.stringify(markers) + ')');
		during.front.should.equal(0, 'still the front worker while the back one compiles');
		(during.workers[0].pictures - drawsBefore).should.be.aboveOrEqual(values, 'the front drew every value');
		// the hold let go: the back worker compiles the part's own program, draws it once, and takes over (the screen read
		// before, the generic program's picture)
		var shot0 = await shot(p);
		await p.value('window.ra.hold(1, 0)');
		var t0 = Date.now(), now = during;
		while (now.front != 1 && Date.now() - t0 < COMPILE_MS) { await new Promise(function (r) { setTimeout(r, 200); }); now = await p.value('window.ra.pair(' + JSON.stringify(markers) + ')'); }
		console.log('      two workers: the back took over ' + (Date.now() - t0) + ' ms after its compile was let go; ' + JSON.stringify(now));
		now.front.should.equal(1, 'the back worker\'s canvas is on screen');
		now.shown.should.equal('block');
		now.workers[1].marked[0].should.be.above(0, 'the back worker compiled the part\'s own program');
		now.workers[0].marked[0].should.equal(0, 'and the front none of it');
		var shot1 = await shot(p), same = 0;
		for (var i = 0; i < shot0.length; i += 4) if (shot0[i] == shot1[i] && shot0[i + 1] == shot1[i + 1] && shot0[i + 2] == shot1[i + 2]) same++;
		console.log('      the screen before and after: ' + (shot0.length / 4 - same) + ' pixels differ');
		same.should.equal(shot0.length / 4, 'the change of workers shows nothing');
		(await p.value('window.ra.state()')).canvases.should.equal(1, 'one canvas on screen for the rays');
		// the next values: drawn by the new front, none by the old
		var after0 = now.workers[0].pictures, after1 = now.workers[1].pictures;
		for (k = 0; k < values; k++) await p.value('window.ra.orbitDrawn(0.01)');
		var next = await p.value('window.ra.pair(' + JSON.stringify(markers) + ')');
		(next.workers[1].pictures - after1).should.be.aboveOrEqual(values, 'the new front drew every value');
		(next.workers[0].pictures - after0).should.equal(0, 'the old front drew none');
		// a lost context in the back worker alone (its canvas hidden) leaves the front drawing the rays, value after value; in
		// the front worker too, it shows the mesh, and once both are back the rays are drawn again
		await p.value('window.ra.workerOne(0, "lose")');
		var backLost = await p.value('window.ra.state()');
		backLost.drawing.should.be.true('the rays still drawn while the back worker\'s context is lost');
		should(backLost.fallback).be.null();
		var lostAt = (await p.value('window.ra.pair(' + JSON.stringify(markers) + ')')).workers[1].pictures;
		for (k = 0; k < values; k++) await p.value('window.ra.orbitDrawn(0.01)');
		((await p.value('window.ra.pair(' + JSON.stringify(markers) + ')')).workers[1].pictures - lostAt).should.be.aboveOrEqual(values, 'the front drew every value');
		await p.value('window.ra.workerOne(1, "lose")');
		// (the loss told once the worker has seen it: waited for as long as a compile may hold the GPU's process)
		var lost = await p.value('window.ra.state()'), tl = Date.now();
		while (lost.drawing && Date.now() - tl < COMPILE_MS) { await new Promise(function (r) { setTimeout(r, 200); }); lost = await p.value('window.ra.state()'); }
		lost.drawing.should.be.false('the mesh while the front worker\'s context is lost too');
		lost.fallback.should.equal('the GPU dropped the rays\' drawing context: the mesh is drawn until it is back');
		await p.value('window.ra.workerOne(0, "restore")');
		(await p.value('window.ra.state()')).drawing.should.be.false('the mesh until both are back');
		await p.value('window.ra.workerOne(1, "restore")');
		(await p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true('drawn again once both contexts are back');
		(await p.value('window.ra.state()')).canvases.should.equal(1);
		await p.close();
	});

	// A drag across two trees in two workers (#650 slice 7c): the new tree is drawn at once by the generic program, its
	// first program is compiled by the back worker during the drag (not its faster one: that waits for the rest), and its
	// canvas takes over; back to the first tree, the worker that kept its program aside takes over again with no compile.
	it('in two workers, a drag to a new tree has its first program compiled in the back at once, and a drag back to the tree before is drawn by its program kept aside, with no compile @slow', async function () {
		var generic = { glsl : lib.RayPlans.genericOf(['box', 'cylinder']), width : lib.RayPlans.GENERIC_WIDTH };
		var p = await chrome.page(browser, page);
		await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
		var max = await p.value('window.ra.made(null, "worker", ' + JSON.stringify(generic) + ')');
		await p.value('window.ra.solid(' + JSON.stringify(spec) + ')');
		await p.value('window.ra.turn()');
		var plan = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : max });
		plan.fast.should.be.a.String();
		var tag = process.pid + ' ' + Date.now();
		var rawOfTree = function (n) {
			return Object.assign(rawOf(plan), { key : plan.key + ' tree ' + n + ' ' + tag, glsl : '// first ' + n + ' ' + tag + '\n' + plan.glsl, fast : '// faster ' + n + ' ' + tag + '\n' + plan.fast, code : Array.from(plan.code), bounds : plan.bounds });
		};
		var one = rawOfTree(1), two = rawOfTree(2);
		var markers = [ '// first 1 ' + tag, '// faster 1 ' + tag, '// first 2 ' + tag, '// faster 2 ' + tag, '#define RAY_VOLUME' ];
		var until = async function (test, ms) {
			var t0 = Date.now(), now = await p.value('window.ra.pair(' + JSON.stringify(markers) + ')');
			while (!test(now) && Date.now() - t0 < ms) { await new Promise(function (r) { setTimeout(r, 100); }); now = await p.value('window.ra.pair(' + JSON.stringify(markers) + ')'); }
			return now;
		};
		// the first tree, at rest: its faster program compiled in the back worker, whose canvas takes over
		var shownAt = Date.now();
		await p.value('window.ra.show(' + JSON.stringify(one) + ')');
		var first = await until(function (s) { return s.front == 1; }, PAIR_FLIP_MS);
		console.log('      the first tree at rest: ' + (Date.now() - shownAt) + ' ms to the change of roles, ' + JSON.stringify(first));
		first.front.should.equal(1, 'the first tree\'s own program on screen, by the second worker');
		first.workers[1].marked[1].should.be.above(0, 'its faster program');
		first.workers[1].marked[4].should.be.above(0, 'and its volume program, at rest, before its canvas took over');
		// a drag reaches the second tree: drawn at once by the generic program; its first program compiled in the other
		// worker during the drag, whose canvas takes over
		await p.value('window.ra.moving(true)');
		await p.value('window.ra.show(' + JSON.stringify(two) + ')');
		var during = await until(function (s) { return s.front == 0; }, PAIR_FLIP_MS);
		console.log('      a drag to a new tree: ' + JSON.stringify(during));
		during.front.should.equal(0, 'the new tree\'s first program on screen, by the first worker, during the drag');
		during.workers[0].marked[2].should.be.above(0, 'its first program compiled');
		during.workers[0].marked[3].should.equal(0, 'not its faster one, during the drag');
		during.workers[1].marked[2].should.equal(0, 'nothing of it compiled in the worker on screen');
		// (its first draw on the back's hidden canvas is one pixel, the pipeline built: during a drag the back's pictures
		// share the GPU with the front's; the whole picture is drawn as its canvas comes on screen)
		during.workers[0].dots.should.be.above(first.workers[0].dots, 'the back\'s first draw of the new tree is one pixel');
		// (its volume program waits for the volume to be asked: a program's first draw holds the GPU process's main thread,
		// which the front's values wait for too)
		during.workers[0].marked[4].should.equal(first.workers[0].marked[4], 'no volume program compiled in the back during the drag');
		// the volume asked during the drag (the editor asks it when the drag slows): measured by the generic program's volume
		// program, already compiled, which gives the part's own program's number to the last bit (testRayDraw), not by a
		// volume program of the part's own compiled then
		var dragged = await p.value('window.ra.volume(64)');
		dragged.should.be.a.Number().and.above(0);
		var asked = await until(function () { return true; }, 0);
		asked.workers[0].marked[4].should.equal(first.workers[0].marked[4], 'no volume program compiled for a volume asked during the drag');
		// back to the first tree, still dragging: the second worker draws its program kept aside, with no compile
		var compiled = during.workers.map(function (w) { return w.marked[0] + w.marked[1]; });
		await p.value('window.ra.show(' + JSON.stringify(one) + ')');
		var back = await until(function (s) { return s.front == 1; }, PAIR_FLIP_MS);
		console.log('      back to the first tree: ' + JSON.stringify(back));
		back.front.should.equal(1, 'the worker that kept the first tree\'s program takes over');
		back.workers.map(function (w) { return w.marked[0] + w.marked[1]; }).should.eql(compiled, 'no program of the first tree compiled again');
		(await p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true();
		await p.value('window.ra.moving(false)');
		// at rest, the second tree again: its volume asked is measured by its own volume program, compiled now, with the same
		// number as the generic program's during the drag
		await p.value('window.ra.show(' + JSON.stringify(two) + ')');
		await until(function (s) { return s.front == 0; }, PAIR_FLIP_MS);
		await new Promise(function (r) { setTimeout(r, 2000); });
		var rested = await p.value('window.ra.volume(64)');
		var after = await until(function () { return true; }, 0);
		after.workers[0].marked[4].should.be.above(asked.workers[0].marked[4], 'its own volume program compiled at rest');
		rested.should.equal(dragged, 'the same volume, to the last bit');
		await p.close();
	});

	// A worker that breaks after it has drawn (a call throws there, #650 slice 7b): every answer it owes is given, and the
	// rays go on on the page, never left frozen on its last picture.
	it('when a call throws in the worker after it has drawn, the rays go on on the page and nothing waits for the worker @slow', async function () {
		var o = await open(null, 'breaking');
		var raw = fresh(planOf(BRACKET, o.max));
		await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		(await o.p.value('window.ra.drawn(' + COMPILE_MS + ')')).drawing.should.be.true('the worker\'s rays reach the screen');
		(await o.p.value('window.ra.state()')).inWorker.should.be.true();
		// (Auto's measure asked of the worker as it breaks, before the page knows: answered, not left waiting. Asked once the
		// page has gone on without the worker, it would be the page's view's frame, which waits for that view's program:
		// with two workers, #650 slice 7c, the page may know before the frame is asked)
		var timed = await o.p.value('(async () => { window.ra.breakWorker(); const t = window.ra.frameTimes(1).then(r => r.frames); await window.ra.orbit(0.02); return Promise.race([t, new Promise(r => setTimeout(() => r("waited"), 5000))]); })()');
		var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')'), st = await o.p.value('window.ra.state()');
		console.log('      broken: a frame asked answered ' + JSON.stringify(timed) + '; drawn ' + done.drawing + ' in ' + Math.round(done.ms) + ' ms, in a worker ' + st.inWorker + ', ' + st.canvases + ' rays canvas');
		timed.should.not.equal('waited', 'a frame asked of the broken worker is answered');
		done.drawing.should.be.true('the rays are drawn again, on the page');
		st.inWorker.should.be.false('on the page');
		st.canvases.should.equal(1, 'the broken worker\'s canvas is gone');
		should(st.fallback).equal(null);
		await o.p.close();
	});

	// Disposed while its worker starts (#650 slice 7b): the worker, its context and its canvas are let go.
	it('disposed while its worker is still starting, leaves no canvas and terminates the worker @slow', async function () {
		var p = await chrome.page(browser, page);
		await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
		await p.value('window.ra.make(null, "worker")');
		var left = await p.value('window.ra.dispose(3000)');
		console.log('      disposed at once: ' + left.canvases + ' rays canvas left, worker terminated ' + left.terminated);
		left.canvases.should.equal(0, 'no canvas left');
		left.terminated.should.be.true('the worker is terminated');
		await p.close();
	});

	it('where a worker cannot draw (it makes no view, the browser cannot hand it a canvas, its script throws, or it cannot be made), the rays draw on the page as before @slow', async function () {
		for (var where of ['failing', 'no-offscreen', 'throwing', 'unmakeable']) {
			var o = await open(null, where);
			await o.p.value('window.ra.show(' + JSON.stringify(fresh(planOf(BRACKET, o.max))) + ')');
			var done = await o.p.value('window.ra.drawn(' + COMPILE_MS + ')'), st = await o.p.value('window.ra.state()');
			console.log('      ' + where + ': drawn ' + done.drawing + ' in ' + Math.round(done.ms) + ' ms, ' + st.canvases + ' rays canvas, in a worker ' + st.inWorker);
			done.drawing.should.be.true(where + ': the rays are drawn');
			st.inWorker.should.be.false(where + ': on the page');
			st.canvases.should.equal(1, where + ': one canvas for the rays (the one handed to the worker is gone)');
			should(st.fallback).equal(null);
			o.max.should.be.above(24, where + ': a plan may take uniforms');
			await o.p.close();
		}
	});
});
