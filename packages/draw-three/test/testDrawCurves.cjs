// gate:fast draws: packages/draw-three/ editor/fit.ts scripts/check-page/png.mjs test/support/chrome.cjs src/model/WireValues.ts
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var chrome = require('../../../test/support/chrome.cjs');
var budget = require('../../../test/support/budget.cjs');
var pages = require('./support/pages.cjs');

// Exact curves at any zoom (#255): a circle of radius 40 mm on a tilted plane, previewed by `createDrawing` as the editor
// previews a curve value, in headless Chrome (WebGL 2, SwiftShader), zoomed 1x, 10x, 100x and 1,000x towards a point of
// the circle. The test reads the picture: each pixel the line covers at least half (alpha 128 or more, the curve's
// colour) is measured against the exact circle, projected in double precision by the same camera (a look-at camera and
// the editor's field of view, three.js's conventions). A covered pixel's centre must lie within half the line's width
// (2 px) plus half a pixel of the exact circle (the issue's 0.5 px, the line's own width aside), and every point of the
// circle on the screen must have a covered pixel within the same distance: no gap. The polyline the editor drew before
// (within 0.1 mm of the circle) is measured the same way and must fail at 1,000x, or the test proves nothing.
var ROOT = path.join(__dirname, '..', '..', '..');
var W = 800, H = 600, LINE_PX = 2, SLACK = LINE_PX / 2 + 0.5;
var R = 40, FOV = 35;
var COS30 = Math.sqrt(3) / 2;
var PLANE = { origin : [0, 0, 0], x : [1, 0, 0], y : [0, COS30, 0.5] };
var ZOOMS = [1, 10, 100, 1000];

var lib, png, dir, browser, page;

// the circle's point at angle a (radians), exact
var circle = function (a) { var c = Math.cos(a), s = Math.sin(a); return [0, 1, 2].map(function (k) { return PLANE.origin[k] + R * (c * PLANE.x[k] + s * PLANE.y[k]); }); };
var sub = function (a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; };
var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
var cross = function (a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };
var unit = function (a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

// a camera that sees the whole circle from a fixed direction at 1x, moved towards the circle's point at 30 degrees `zoom` times closer
var cameraAt = function (zoom) {
	var target = zoom == 1 ? [0, 0, 0] : circle(Math.PI / 6);
	var d = unit([-0.45, -0.7, 0.55]), dist = 3.6 * R / zoom;
	return { position : [0, 1, 2].map(function (k) { return target[k] + dist * d[k]; }), target : target, near : dist / 100, far : dist * 3 + 4 * R };
};
// the camera's projection in double precision: model point -> device pixel (x right, y down), null behind the eye
var projector = function (cam) {
	var f = unit(sub(cam.target, cam.position)), r = unit(cross(f, [0, 0, 1])), u = cross(r, f), k = (H / 2) / Math.tan(FOV / 2 * Math.PI / 180);
	return function (p) {
		var q = sub(p, cam.position), z = dot(q, f);
		if (z <= cam.near) return null;
		return [W / 2 + k * dot(q, r) / z, H / 2 - k * dot(q, u) / z];
	};
};
// the circle on the screen: points of it no more than 0.05 px apart, wherever it crosses the view (and 20 px round it)
var exactOnScreen = function (cam) {
	var P = projector(cam), out = [], M = 20;
	var near = function (a, b) {
		if (a == null || b == null) return a != null || b != null;
		return !(Math.max(a[0], b[0]) < -M || Math.min(a[0], b[0]) > W + M || Math.max(a[1], b[1]) < -M || Math.min(a[1], b[1]) > H + M);
	};
	var walk = function (a0, a1, p0, p1, depth) {
		if (!near(p0, p1)) return;
		if (p0 != null && p1 != null && Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 0.05) { out.push(p0); return; }
		if (depth > 60) return;
		var am = (a0 + a1) / 2, pm = P(circle(am));
		walk(a0, am, p0, pm, depth + 1); walk(am, a1, pm, p1, depth + 1);
	};
	var N = 4096;
	for (var i = 0; i < N; i++) { var a0 = 2 * Math.PI * i / N, a1 = 2 * Math.PI * (i + 1) / N; walk(a0, a1, P(circle(a0)), P(circle(a1)), 0); }
	return out;
};

// the covered pixels of a picture: alpha at least half, and the curve's green (#0a9275: green well over red)
var covered = function (img) {
	var out = [];
	for (var y = 0; y < img.height; y++) for (var x = 0; x < img.width; x++) {
		var o = 4 * (y * img.width + x), d = img.data;
		if (d[o + 3] >= 128 && d[o + 1] > d[o] + 60) out.push([x + 0.5, y + 0.5]);
	}
	return out;
};
// a grid of points by pixel cell, for the nearest-point searches
var bucket = function (pts) {
	var g = new Map();
	pts.forEach(function (p) { var k = Math.floor(p[0]) + ',' + Math.floor(p[1]); if (!g.has(k)) g.set(k, []); g.get(k).push(p); });
	return function (p, reach) {
		var best = Infinity, cx = Math.floor(p[0]), cy = Math.floor(p[1]), n = Math.ceil(reach);
		for (var i = -n; i <= n; i++) for (var j = -n; j <= n; j++) (g.get((cx + i) + ',' + (cy + j)) || []).forEach(function (q) { best = Math.min(best, Math.hypot(q[0] - p[0], q[1] - p[1])); });
		return best;
	};
};
// the measures of one picture against the exact circle: the farthest covered pixel, and the longest stretch of circle with no covered pixel near
// (the start dot, 6 px wide at the circle's point at angle 0, is not the line: pixels within 4 px of it are left out)
var measure = function (img, exact, dot) {
	var px = covered(img).filter(function (p) { return dot == null || Math.hypot(p[0] - dot[0], p[1] - dot[1]) > 4; }), toExact = bucket(exact), toLine = bucket(px);
	var far = 0;
	px.forEach(function (p) { far = Math.max(far, toExact(p, 4)); });
	// only the circle's points inside the view, 3 px from its sides, are asked for a pixel
	var gaps = 0, inside = 0;
	exact.forEach(function (q) {
		if (q[0] < 3 || q[1] < 3 || q[0] > img.width - 3 || q[1] > img.height - 3) return;
		if (dot != null && Math.hypot(q[0] - dot[0], q[1] - dot[1]) <= 4 + SLACK) return;
		inside++;
		if (toLine(q, 3) > SLACK) gaps++;
	});
	return { covered : px.length, far : far, inside : inside, gaps : gaps };
};

describe('exact curves at any zoom (#255)', function () {
	this.timeout(budget(300000));

	var value, polyline;
	before(async function () {
		lib = require(path.join(ROOT, 'dist', 'index.js'));
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'png.mjs')).href);
		var curve = { kind : 'circle', plane : PLANE, radius : R, from : 0, to : 360 };
		value = lib.WireValues.exact(curve, {});
		polyline = Array.from(lib.WireValues.polyline(curve, {}, 0.1).points);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-curves-'));
		var address = pages.bundle('curves.ts', dir, 'curves', { width : W, height : H, background : '#fff' });
		browser = await chrome.chrome();
		page = await chrome.page(browser, address);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	var shot = async function (zoom, exact) {
		var spec = { polyline : polyline, camera : cameraAt(zoom) };
		if (exact) spec.value = value;
		var r = await page.value('window.curves.draw(' + JSON.stringify(spec) + ')');
		var img = { width : r.width, height : r.height, data : new Uint8Array(Buffer.from(r.data, 'base64')) };
		if (process.env.DRAW_SPEC_OUT) {
			fs.mkdirSync(process.env.DRAW_SPEC_OUT, { recursive : true });
			fs.writeFileSync(path.join(process.env.DRAW_SPEC_OUT, 'circle-' + zoom + 'x-' + (exact ? 'exact' : 'polyline') + '.png'), png.encode({ width : img.width, height : img.height, rgba : img.data }));
		}
		return img;
	};

	it('picks the exact curve at 1,000x, where the polyline drawn before lies off the screen', async function () {
		var img = await shot(1000, true), px = covered(img);
		px.length.should.be.above(100);
		// the covered pixel nearest the view's centre is picked; a pixel 30 px from every covered pixel is not
		var mid = px.reduce(function (a, b) { return Math.hypot(a[0] - W / 2, a[1] - H / 2) <= Math.hypot(b[0] - W / 2, b[1] - H / 2) ? a : b; });
		should(await page.value('window.curves.pick(' + mid[0] + ',' + mid[1] + ')')).equal('curve');
		var toLine = bucket(px), far = null;
		for (var y = 20; y < H - 20 && far == null; y += 10) for (var x = 20; x < W - 20 && far == null; x += 10) if (toLine([x, y], 40) > 30) far = [x, y];
		should.exist(far);
		should(await page.value('window.curves.pick(' + far[0] + ',' + far[1] + ')')).equal(null);
	});

	it('keeps the whole circle when the view zooms from 1x to 1,000x on the same previews, as the wheel does', async function () {
		await shot(1, true);
		for (var k = 1; k < ZOOMS.length; k++) {
			var zoom = ZOOMS[k], cam = cameraAt(zoom);
			var r = await page.value('window.curves.look(' + JSON.stringify(cam) + ')');
			var img = { width : r.width, height : r.height, data : new Uint8Array(Buffer.from(r.data, 'base64')) };
			var m = measure(img, exactOnScreen(cam), projector(cam)(circle(0)));
			console.log('      zoomed to ' + zoom + 'x: farthest ' + m.far.toFixed(3) + ' px, ' + m.gaps + ' of ' + m.inside + ' circle points without a pixel');
			m.inside.should.be.above(100);
			m.far.should.be.belowOrEqual(SLACK);
			m.gaps.should.equal(0, 'at ' + zoom + 'x');
		}
	});

	ZOOMS.forEach(function (zoom) {
		it('draws the circle at ' + zoom + 'x within ' + SLACK + ' px of the exact circle, with no gap', async function () {
			var exact = exactOnScreen(cameraAt(zoom)), dot = projector(cameraAt(zoom))(circle(0));
			var img = await shot(zoom, true);
			img.width.should.equal(W); img.height.should.equal(H);
			var m = measure(img, exact, dot);
			var old = measure(await shot(zoom, false), exact, dot);
			console.log('      ' + zoom + 'x: exact line ' + m.covered + ' px, farthest ' + m.far.toFixed(3) + ' px, ' + m.gaps + ' of ' + m.inside + ' circle points without a pixel;' +
				' polyline before: farthest ' + old.far.toFixed(3) + ' px, ' + old.gaps + ' without');
			if (process.env.DRAW_SPEC_OUT) fs.writeFileSync(path.join(process.env.DRAW_SPEC_OUT, 'circle-' + zoom + 'x.json'), JSON.stringify({ zoom : zoom, exact : m, polyline : old, slack : SLACK }));
			m.inside.should.be.above(100);
			m.covered.should.be.above(100);
			m.far.should.be.belowOrEqual(SLACK);
			m.gaps.should.equal(0);
			if (zoom == 1000) (old.far > SLACK || old.gaps > 0).should.be.true('the polyline drawn before #255 passes too: the test does not tell them apart');
		});
	});
});
