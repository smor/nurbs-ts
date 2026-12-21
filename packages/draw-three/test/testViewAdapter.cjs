// gate:fast draws: packages/draw-three/ editor/fit.ts editor/overlay/ test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path');
var chrome = require('../../../test/support/chrome.cjs');
var budget = require('../../../test/support/budget.cjs');
var pages = require('./support/pages.cjs');

// The view adapters and the overlay layer (#650, slice 1; XV-01, XV-03): the overlay's labels and hover
// (editor/overlay/) driven through `ViewAdapter` alone, once by a stub adapter written in the page with plain numbers,
// and once by main's mesh view as an adapter (`meshAdapter` of `createDrawing`), in headless Chrome on SwiftShader. The
// labels' places are read from the page's own boxes, and held to a projection this spec computes itself from the camera's
// numbers, not to the adapter's.
var W = 800, H = 600;
/** How far a label's anchor may lie from its point's projection, in CSS pixels (the requirement's half pixel). */
var HALF_PIXEL = 0.5;
/** The editor's vertical field of view, in degrees (editor/fit.ts FOV), which the page's drawing is made with. */
var FOV_DEGREES = 35;

var dir, browser, url;

// The projection of `p` by a camera at `eye` looking at `target` with z up, a vertical field of view of `fov` degrees,
// onto a view of `w` by `h` CSS pixels (a pinhole: the camera's frame by cross products, then the perspective divide),
// in CSS pixels from the top left, with the distance in front of the eye
var projectBy = function (cam, p, w, h, fov) {
	var sub = function (a, b) { return [ a[0] - b[0], a[1] - b[1], a[2] - b[2] ]; };
	var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
	var cross = function (a, b) { return [ a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0] ]; };
	var unit = function (a) { var l = Math.sqrt(dot(a, a)); return [ a[0] / l, a[1] / l, a[2] / l ]; };
	var f = unit(sub(cam.target, cam.position)), r = unit(cross(f, [ 0, 0, 1 ])), u = cross(r, f);
	var d = sub(p, cam.position), x = dot(d, r), y = dot(d, u), z = dot(d, f);
	var t = Math.tan(fov * Math.PI / 360);
	return { x : (x / (z * t * (w / h)) + 1) / 2 * w, y : (1 - y / (z * t)) / 2 * h, ahead : z };
};

describe('the overlay layer reads the 3D view through a view adapter alone (#650)', function () {
	this.timeout(budget(300000));
	before(async function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-view-adapter-'));
		url = pages.bundle('overlay.ts', dir, 'overlay', { width : W, height : H, background : '#fff' });
		browser = await chrome.chrome();
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});
	var page = async function () {
		var p = await chrome.page(browser, url);
		await p.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
		return p;
	};
	// a label's anchor: the middle of its box, or the middle of its right edge for a label anchored at its end
	var anchor = function (l, end) { return { x : end ? l.right : (l.left + l.right) / 2, y : (l.top + l.bottom) / 2 }; };

	it('places a stub adapter\'s labels on the points it projects, hides one out of depth, follows its frames and stacks the nearest on top @slow', async function () {
		var p = await page();
		try {
			var labels = [ { text : 'centre', className : 'l', at : [ 1, 2, 3 ], anchor : 'center' }, { text : 'end', note : 'its note', className : 'l', at : [ 4, 5, 6 ], anchor : 'end' },
				{ text : 'behind', className : 'l', at : [ 7, 8, 9 ], anchor : 'center' } ];
			var table = { '1,2,3' : { x : 100.25, y : 50.5, depth : 0.2, visible : true }, '4,5,6' : { x : 300, y : 200.75, depth : 0.9, visible : true }, '7,8,9' : { x : 10, y : 10, depth : 1.5, visible : false } };
			// before a frame nothing is placed: the labels wait for the adapter's camera
			var none = await p.value('window.t.stub(' + JSON.stringify(table) + ', ' + JSON.stringify(labels) + ', true, 0)');
			none.labels.length.should.equal(0, 'no label is in the layer before the adapter draws a frame');
			none.calls.should.eql([]);
			var r = await p.value('window.t.stub(' + JSON.stringify(table) + ', ' + JSON.stringify(labels) + ', true, 1)');
			// the layer is the adapter's size
			r.layer.should.eql({ width : '400px', height : '300px' });
			// what the overlay asked: a projection per label, nothing else of the adapter's drawing
			r.calls.should.eql([ 'project', 'project', 'project' ]);
			r.labels.map(function (l) { return l.text; }).should.eql([ 'centre', 'end' ], 'the label out of depth is never placed in the layer');
			var c = anchor(r.labels[0], false), e = anchor(r.labels[1], true);
			Math.abs(c.x - 100.25).should.be.below(HALF_PIXEL); Math.abs(c.y - 50.5).should.be.below(HALF_PIXEL);
			Math.abs(e.x - 300).should.be.below(HALF_PIXEL); Math.abs(e.y - 200.75).should.be.below(HALF_PIXEL);
			// the stub's eye is at (0, -100, 0): (1, 2, 3) is nearer than (4, 5, 6), and is drawn on top
			Number(r.labels[0].zIndex).should.be.above(Number(r.labels[1].zIndex));
			// the camera moves (the stub's table changes) and a frame is drawn: the labels follow
			table['1,2,3'] = { x : 20, y : 280, depth : 0, visible : true };
			table['4,5,6'] = { x : 0, y : 0, depth : -1.5, visible : false };
			var moved = await p.value('window.t.stubTable(' + JSON.stringify(table) + ')');
			var m = anchor(moved[0], false);
			Math.abs(m.x - 20).should.be.below(HALF_PIXEL); Math.abs(m.y - 280).should.be.below(HALF_PIXEL);
			moved[0].display.should.equal('');
			moved[1].display.should.equal('none', 'a label whose point left the depth range is hidden');
			// hidden: no label shows, whatever the adapter projects
			var hidden = await p.value('window.t.stub(' + JSON.stringify(table) + ', ' + JSON.stringify(labels) + ', false, 1)');
			hidden.labels.filter(function (l) { return l.display != 'none'; }).should.eql([]);
		} finally { await p.close(); }
	});

	it('asks the stub adapter what is under the pointer, ignores a move with a button held, and lights nothing when the pointer leaves or the view is blocked @slow', async function () {
		var p = await page();
		try {
			var face = { kind : 'face', name : 'top' };
			var r = await p.value('window.t.hover(' + JSON.stringify(face) + ', false)');
			var x = r.origin[0] + 120, y = r.origin[1] + 80;
			r.calls.should.eql([ 'pick ' + x + ' ' + y, 'unlight' ]);
			r.hovered.should.eql([ { pick : face, x : x, y : y }, { pick : null, x : 0, y : 0 } ]);
			var b = await p.value('window.t.hover(' + JSON.stringify(face) + ', true)');
			b.calls.should.eql([ 'unlight', 'unlight' ], 'nothing is picked while the view is blocked');
			b.hovered.should.eql([ { pick : null, x : 0, y : 0 }, { pick : null, x : 0, y : 0 } ]);
		} finally { await p.close(); }
	});

	it('places the mesh adapter\'s labels on their points\' projection by its camera to half a pixel, and says what it can draw @slow', async function () {
		var p = await page();
		try {
			var cam = { position : [ 140, -210, 95 ], target : [ 5, 10, 12 ], near : 1, far : 2000 };
			var points = [ [ 0, 0, 0 ], [ 30, -12, 40 ], [ -25, 18, 7.5 ], [ 60, 40, -10 ] ];
			var labels = points.map(function (at, i) { return { text : 'p' + i, className : 'shelf-label', at : at, anchor : i % 2 ? 'end' : 'center' }; });
			var r = await p.value('window.t.mesh(' + JSON.stringify(cam) + ', ' + JSON.stringify(labels) + ')');
			r.size.should.eql({ width : W, height : H });
			// the camera the adapter reports is the one put there (the orbit controls round it through spherical coordinates)
			for (var k = 0; k < 3; k++) { r.camera.position[k].should.be.approximately(cam.position[k], 1e-9); r.camera.target[k].should.be.approximately(cam.target[k], 1e-9); }
			r.labels.length.should.equal(points.length);
			var worst = 0;
			points.forEach(function (at, i) {
				var want = projectBy(cam, at, W, H, FOV_DEGREES);
				want.ahead.should.be.above(cam.near);
				var got = anchor(r.labels[i], i % 2 == 1), q = r.projected[i];
				q.visible.should.be.true();
				[ Math.abs(got.x - want.x), Math.abs(got.y - want.y), Math.abs(q.x - want.x), Math.abs(q.y - want.y) ].forEach(function (d) {
					worst = Math.max(worst, d);
					d.should.be.below(HALF_PIXEL, 'p' + i + ' at ' + at.join(', ') + ': label at ' + got.x + ', ' + got.y + ', projected ' + q.x + ', ' + q.y + ', computed ' + want.x + ', ' + want.y);
				});
			});
			console.log('      the labels\' anchors lie within ' + worst.toExponential(2) + ' px of the computed projection (bound ' + HALF_PIXEL + ' px)');
			r.id.should.equal('mesh'); r.label.should.equal('Mesh');
			r.capabilities.should.eql({ shadings : [ 'studio', 'zebra', 'curvature' ], picks : [ 'face', 'preview', 'piece' ], shelf : true, previews : true });
			r.frozen.should.be.true('the capabilities cannot be changed by a reader');
		} finally { await p.close(); }
	});
});
