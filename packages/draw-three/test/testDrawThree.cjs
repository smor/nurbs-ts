// gate:fast draws: packages/draw-three/ editor/fit.ts editor/overlay/ scripts/check-page/png.mjs test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var chrome = require('../../../test/support/chrome.cjs');
var budget = require('../../../test/support/budget.cjs');

// The drawing adapter against the frozen copy of main's drawing (#195, D-03, D-31): the same data drawn by legacy/main.ts
// (main's editor view at 5fd6d79, as it was) and by the adapter (createDrawing, framed by editor/fit.ts), in one headless
// Chrome on SwiftShader (WebGL 2), each picture taken from the screen. Each pair must pass the owner's pixel rule (a), and
// its differing count is printed against the target of 0. The faces picked on a grid of pixels must have the same names.
var ROOT = path.join(__dirname, '..', '..', '..');
var pages = require('./support/pages.cjs');
var W = 800, H = 600;
var specOf = pages.specOf;

var png, dir, browser;
var urls = {};

var open = async function (which, spec) {
	var p = await chrome.page(browser, urls[which]);
	await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
	await p.value('window.view.draw(' + JSON.stringify(spec) + ')');
	return p;
};
var shot = async function (p) {
	var r = await p.send('Page.captureScreenshot', { format : 'png', clip : { x : 0, y : 0, width : W, height : H, scale : 1 } });
	return png.decode(Buffer.from(r.data, 'base64'));
};
// the pictures and the rule's counts go to the folder DRAW_SPEC_OUT names, when it is set (the check page reads them)
var rule = function (name, a, b) {
	var r = png.compareRule(a, b);
	if (process.env.DRAW_SPEC_OUT) {
		var slug = name.replace(/[^a-z0-9]+/gi, '-').toLowerCase(), o = process.env.DRAW_SPEC_OUT;
		fs.mkdirSync(o, { recursive : true });
		fs.writeFileSync(path.join(o, slug + '.legacy.png'), png.encode(a));
		fs.writeFileSync(path.join(o, slug + '.adapter.png'), png.encode(b));
		fs.writeFileSync(path.join(o, slug + '.diff.png'), png.encode(r.image));
		fs.writeFileSync(path.join(o, slug + '.json'), JSON.stringify({ name : name, differing : r.differing, over : r.over, offEdge : r.offEdge, wide : r.wide, faint : r.faint, pass : r.pass }));
	}
	console.log('      ' + name + ': ' + r.differing + ' differing pixels (target 0), rule (a) ' + (r.pass ? 'passes' : 'fails: ' + r.failing + ' failing'));
	return r;
};
// a grid of 16 pixels over the view, inset from its edges
var GRID = [];
for (var i = 1; i <= 4; i++) for (var j = 1; j <= 4; j++) GRID.push([ Math.round(W * i / 5), Math.round(H * j / 5) ]);

describe('the drawing adapter draws as main drew (#195)', function () {
	this.timeout(budget(600000));

	before(async function () {
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'png.mjs')).href);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-draw-'));
		urls.legacy = pages.bundle('legacy/main.ts', dir, 'legacy', { width : W, height : H, background : '#fff' });
		urls.adapter = pages.bundle('adapter.ts', dir, 'adapter', { width : W, height : H, background : '#fff' });
		browser = await chrome.chrome();
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	var pair = async function (spec, hover) {
		var a = await open('legacy', spec), b = await open('adapter', spec);
		try {
			var names = null;
			if (hover) names = [ await a.value('window.view.pick(' + hover[0] + ',' + hover[1] + ')'), await b.value('window.view.pick(' + hover[0] + ',' + hover[1] + ')') ];
			return { legacy : await shot(a), adapter : await shot(b), names : names, a : a, b : b };
		} catch (e) { await a.close(); await b.close(); throw e; }
	};

	it('draws the wall bracket within rule (a) of main\'s drawing, picks the same face at every pixel of a grid, and gives toImage the picture on the screen @slow', async function () {
		var spec = await specOf('test/fixtures/samples/wall-bracket.graph.json');
		var p = await pair(spec);
		try {
			var r = rule('wall bracket', p.legacy, p.adapter);
			r.pass.should.be.true();
			var names = [];
			for (var k = 0; k < GRID.length; k++) {
				var g = GRID[k];
				var x = await p.a.value('window.view.pick(' + g[0] + ',' + g[1] + ')'), y = await p.b.value('window.view.pick(' + g[0] + ',' + g[1] + ')');
				should(y).equal(x, 'the pixel ' + g.join(', ') + ': ' + x + ' vs ' + y);
				if (x != null) names.push(x);
			}
			names.length.should.be.above(3, 'the grid finds faces');
			// the face under the last grid pixel is lit in both: the pictures with it lit pass the rule too
			var lit = rule('wall bracket, a face lit', await shot(p.a), await shot(p.b));
			lit.pass.should.be.true();
			// toImage reads the drawing's own pixels (RGBA, rows from the top, colours premultiplied by their alpha, as WebGL
			// keeps them): laid over the page's white, they are the picture on the screen
			var img = await p.b.value('window.view.image()'), screen = await shot(p.b);
			img.width.should.equal(W); img.height.should.equal(H);
			var bytes = Buffer.from(img.data, 'base64'), over = new Uint8Array(bytes.length);
			for (var q = 0; q < bytes.length; q += 4) {
				for (var c = 0; c < 3; c++) over[q + c] = bytes[q + c] + 255 - bytes[q + 3];
				over[q + 3] = 255;
			}
			bytes.some(function (v, q) { return q % 4 == 3 && v < 255; }).should.be.true('the drawing has a see-through background');
			png.compareRule(screen, { width : W, height : H, rgba : over }).differing.should.equal(0);
		} finally { await p.a.close(); await p.b.close(); }
	});

	it('draws a solid in its looks within rule (a) of main\'s drawing @slow', async function () {
		// a vessel of the pottery sample: a material and the bands painted over it
		var spec = await specOf('test/fixtures/samples/ceramics/italy-by-period.graph.json', false, 'RBA_footed_cup');
		var kinds = spec.looks.map(function (l) { return l.kind; });
		kinds.should.containEql('material'); kinds.should.containEql('band');
		var p = await pair(spec);
		try { rule('footed cup in its looks', p.legacy, p.adapter).pass.should.be.true(); } finally { await p.a.close(); await p.b.close(); }
	});

	it('draws the previews of every kind of value within rule (a) of main\'s drawing, and picks the same ones @slow', async function () {
		var spec = await specOf('test/fixtures/wires/geometry.graph.json', true);
		spec.values.filter(function (v) { return v.preview != null || v.type == 'point' || v.type == 'plane'; }).length.should.be.above(5, 'values to preview');
		// Since #255 the adapter draws a curve that has an exact form (degree, knots, points, weights) from that form, on the
		// GPU, and no longer from its polyline: the curves change on purpose (testDrawCurves.cjs measures them against the
		// exact curve). Here the curves' values lose their exact form, so the adapter draws their polylines as main did, and
		// everything else is compared as before.
		var curves = spec.values.filter(function (v) { return v.type == 'curve' && v.value != null && Array.isArray(v.value.knots); });
		curves.length.should.be.above(3, 'curves with an exact form');
		curves.forEach(function (v) { v.value = { exactFormLeftOut : true }; });
		var p = await pair(spec);
		try {
			rule('previews', p.legacy, p.adapter).pass.should.be.true();
			for (var k = 0; k < GRID.length; k++) {
				var g = GRID[k];
				should(await p.b.value('window.view.pick(' + g[0] + ',' + g[1] + ')')).equal(await p.a.value('window.view.pick(' + g[0] + ',' + g[1] + ')'), 'the pixel ' + g.join(', '));
			}
		} finally { await p.a.close(); await p.b.close(); }
	});

	it('draws the same previews again without compiling a program: the ones they replace are freed after the new ones are drawn (#650) @slow', async function () {
		var spec = await specOf('test/fixtures/wires/geometry.graph.json', true);
		var p = await chrome.page(browser, urls.adapter);
		try {
			await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
			await p.value('window.view.draw(' + JSON.stringify(spec) + ')');
			var first = await shot(p);
			// three.js frees a program when its last material is freed: freed before the new previews were drawn, each set of
			// previews compiled its lines', points' and planes' programs anew (30 to 100 ms a build while a value is dragged)
			var linked = await p.value('window.view.redrawPreviews(3)');
			linked.should.equal(0, 'programs linked while the same previews were drawn three times again');
			// and the picture is the same
			png.compareRule(await shot(p), first).differing.should.equal(0);
		} finally { await p.close(); }
	});

	it('draws a shelf of pieces with its row and column labels within rule (a) of main\'s drawing, and picks the same pieces @slow', async function () {
		var spec = await pages.shelfOf([ { name : 'bracket', file : 'test/fixtures/samples/wall-bracket.graph.json' }, { name : 'plate', file : 'test/fixtures/samples/sketched-plate.graph.json' },
			{ name : 'cup', file : 'test/fixtures/samples/ceramics/italy-by-period.graph.json', output : 'RBA_footed_cup' } ],
			{ rows : [ { key : 'r1', label : 'Workshop', note : 'steel' }, { key : 'r2', label : 'Kiln' } ], columns : [ { key : 'c1', label : 'Brackets' }, { key : 'c2', label : 'Plates' } ],
				place : { bracket : [ 'r1', 'c1' ], plate : [ 'r1', 'c2' ], cup : [ 'r2', 'c1' ] } });
		spec.layout.rows.filter(function (r) { return r.label; }).length.should.equal(2);
		var a = await chrome.page(browser, urls.legacy), b = await chrome.page(browser, urls.adapter);
		try {
			for (var p of [ a, b ]) {
				await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
				await p.value('window.view.shelf(' + JSON.stringify(spec) + ')');
			}
			// the labels are in the picture: the same text, where main put it. Since #650 the adapter's page draws them through the
			// overlay layer (editor/overlay/labels.ts), placed from the mesh adapter's projection, where main's CSS2DRenderer
			// placed them: the same boxes to the subpixel, the same transform, origin, stacking and display, string for string
			var labels = function (p) { return p.value('JSON.stringify([...document.querySelectorAll(".shelf-label")].map(function (e) { var r = e.getBoundingClientRect(); return [ e.className, e.textContent, r.x, r.y, r.width, r.height,\n' +
				'e.style.transform, e.style.transformOrigin, e.style.zIndex, e.style.display, e.style.position, e.parentElement.className ]; }))'); };
			var la = JSON.parse(await labels(a));
			la.length.should.equal(4);
			la.forEach(function (l) { l[6].should.match(/^translate\(-(50|100)%, -50%\) translate\(-?[\d.]+px, -?[\d.]+px\) rotate\(0rad\)$/); });
			JSON.parse(await labels(b)).should.eql(la);
			rule('shelf', await shot(a), await shot(b)).pass.should.be.true();
			// a finer grid than the solid's (80 pixels, 8 by 10), as the pieces are small in the shelf's frame
			var seen = new Set(), fine = [];
			for (var gi = 1; gi <= 10; gi++) for (var gj = 1; gj <= 8; gj++) fine.push([ Math.round(W * gi / 11), Math.round(H * gj / 9) ]);
			for (var k = 0; k < fine.length; k++) {
				var g = fine[k];
				var x = await a.value('window.view.pick(' + g[0] + ',' + g[1] + ')'), y = await b.value('window.view.pick(' + g[0] + ',' + g[1] + ')');
				should(y).equal(x, 'the pixel ' + g.join(', ') + ': ' + x + ' vs ' + y);
				if (x != null) seen.add(x);
			}
			seen.size.should.be.above(1, 'the grid finds pieces: ' + [...seen].join(', '));
		} finally { await a.close(); await b.close(); }
	});

	it('shades a curved solid with the normals it is given, not one normal per triangle @slow', async function () {
		// The vase's view mesh (smooth exact normals at its corners) drawn as given, then with every normal turned a quarter
		// turn about z. A lit material that honours the normal attribute changes nearly every pixel of the solid; one
		// compiled with flat shading (#468: the program three.js made for a first geometry with no normal attribute) uses
		// the triangles' own normals and draws the same picture twice.
		var spec = await specOf('test/fixtures/samples/art-nouveau-vase.graph.json');
		var turned = JSON.parse(JSON.stringify(spec)), n = turned.part.normal;
		for (var v = 0; v < n.length; v += 3) { var x = n[v]; n[v] = -n[v + 1]; n[v + 1] = x; }
		var a = await open('adapter', spec), b = await open('adapter', turned);
		try {
			var pa = await shot(a), pb = await shot(b);
			// the solid's pixels: a grid of 40 by 30 picked in the first page (the same camera in both: it frames the positions)
			var on = 0, changed = 0;
			for (var gi = 0; gi < 40; gi++) for (var gj = 0; gj < 30; gj++) {
				var px = Math.round((gi + 0.5) * W / 40), py = Math.round((gj + 0.5) * H / 30);
				if (await a.value('window.view.pick(' + px + ',' + py + ')') == null) continue;
				on++;
				var o = 4 * (py * W + px), d = 0;
				for (var c = 0; c < 3; c++) d = Math.max(d, Math.abs(pa.rgba[o + c] - pb.rgba[o + c]));
				if (d > 2) changed++;
			}
			console.log('      vase: ' + changed + ' of ' + on + ' solid pixels change with the normals');
			on.should.be.above(100, 'the grid finds the solid');
			(changed / on).should.be.above(0.9, changed + ' of ' + on + ' solid pixels change when the normals turn');
		} finally { await a.close(); await b.close(); }
	});

	it('draws the same picture twice @slow', async function () {
		var spec = await specOf('test/fixtures/samples/wall-bracket.graph.json');
		var a = await open(process.env.TWICE || 'adapter', spec), b = await open(process.env.TWICE || 'adapter', spec);
		try { png.compareRule(await shot(a), await shot(b)).differing.should.equal(0); } finally { await a.close(); await b.close(); }
	});
});
