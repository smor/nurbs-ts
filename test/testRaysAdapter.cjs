// gate:fast draws: packages/draw-three/ editor/fit.ts src/model/Canonical.ts src/model/RayPlans.ts src/model/PreviewPlans.ts src/model/Model.ts scripts/check-page/png.mjs test/support/chrome.cjs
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

describe('the Rays adapter draws a part by rays over the mesh, and the mesh stands in where it cannot (#650)', function () {
	this.timeout(budget(600000));
	var dir, page, browser, png, spec;

	before(async function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-rays-adapter-'));
		page = pages.bundle('raysAdapter.ts', dir, 'rays-adapter', { width : W, height : H, background : '#ffffff' });
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/png.mjs')).href);
		spec = await pages.specOf(BRACKET);
		browser = await chrome.chrome();
	});
	after(async function () { if (browser) await chrome.close(browser); if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

	var open = async function (software) {
		var p = await chrome.page(browser, page);
		await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
		var max = await p.value('window.ra.make(' + JSON.stringify(software) + ')');
		await p.value('window.ra.solid(' + JSON.stringify(spec) + ')');
		await p.value('window.ra.turn()');
		return { p : p, max : max };
	};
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

	it('for a part with an operand the rays do not cover (an extruded sketch, a round), keeps the mesh and names the operand @slow', async function () {
		var o = await open(null);
		var raw = planOf(SKETCHED, o.max);
		should.exist(raw.unsupported, 'the sketched plate has no ray plan');
		var s = await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		s.drawing.should.be.false();
		s.fallback.should.equal('a extrude has no formula for a preview yet (plate): the mesh is drawn');
		[ null, 'none' ].should.containEql(s.canvas, 'the rays\' canvas, if made, is hidden');
		// a rounded box: the round has no formula either
		var rounded = rawOf(lib.RayPlans.plan(new lib.Model().previewTree({ version : 1, output : 'r', features : { b : { type : 'box', min : [0, 0, 0], max : [10, 10, 10] },
			r : { type : 'round', of : 'b', rules : [ { edges : '*', radius : 1 } ] } } }), { maxVectors : o.max }));
		s = await o.p.value('window.ra.show(' + JSON.stringify(rounded) + ')');
		s.drawing.should.be.false();
		s.fallback.should.equal('a round is not drawn by a preview: it waits for the exact part (r): the mesh is drawn');
	});

	it('keeps the mesh on screen while the shader compiles, then shows the rays, which name the face the mesh names off the outline @slow', async function () {
		var o = await open(null);
		o.max.should.be.above(24, 'a plan may take uniforms here');
		var mesh = await shot(o.p);
		var raw = planOf(BRACKET, o.max);
		var before = await o.p.value('window.ra.show(' + JSON.stringify(raw) + ')');
		var during = await shot(o.p);
		var still = await o.p.value('window.ra.state()');
		before.drawing.should.be.false('a new program is not on screen at once');
		before.canvas.should.equal('none', 'the rays\' canvas is hidden while its program compiles');
		before.fallback.should.equal('the mesh is drawn while the rays\' shader is built');
		var d0 = differ(mesh, during);
		console.log('      while compiling: ' + (100 * d0).toFixed(3) + ' % of the screenshot differs from the mesh alone (rays on screen at the shot: ' + still.drawing + ')');
		if (!still.drawing) d0.should.be.below(0.001, 'the screenshot while the shader compiles is the mesh\'s');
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
});
