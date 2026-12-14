var should = require('should');
var SegmentIndex = require('../dist/core/SegmentIndex.js').SegmentIndex;
var jitter = require('../dist/core/Jitter.js').jitter;

// The segment index is a search aid for BrepBoolean's shared stretches (#66): asked which chords of a polyline may come
// within r of a point, it must name every chord that does (none missed, at the boundary included), in increasing order,
// so that the nearest chord found among its answers is the one a loop over every chord finds.

function dist(p, a, b) {
	var ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
	var t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2)) : 0;
	var q = [a[0] + t * ab[0] - p[0], a[1] + t * ab[1] - p[1], a[2] + t * ab[2] - p[2]];
	return Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]);
}

// a helix with a repeated point (a zero-length chord) and a closing chord: what ring() gives sharedStretches
function helix(n) {
	var pts = [];
	for (var i = 0; i < n; i++) {
		var s = 6 * Math.PI * i / n;
		pts.push([3 * Math.cos(s), 3 * Math.sin(s), 0.4 * s]);
		if (i == 7) pts.push(pts[pts.length - 1].slice());
	}
	pts.push(pts[0].slice());
	return pts;
}

describe("SegmentIndex", function() {

	it("names every chord within r of a point, in increasing order, as a loop over all chords does", function() {
		var pts = helix(300), index = new SegmentIndex(pts);
		index.size.should.equal(pts.length - 1);
		var checked = 0, within = 0;
		for (var k = 0; k < 2000; k++) {
			var r = 0.02 + 0.5 * jitter(k, 1);
			var p = [-4 + 8 * jitter(k, 2), -4 + 8 * jitter(k, 3), -1 + 9 * jitter(k, 4)];
			var got = index.near(p, r).map(function(c) { return c.index; });
			for (var j = 1; j < got.length; j++) got[j].should.be.above(got[j - 1]);
			for (var i = 0; i + 1 < pts.length; i++) if (dist(p, pts[i], pts[i + 1]) <= r) {
				got.should.containEql(i);
				within++;
			}
			checked++;
		}
		checked.should.equal(2000);
		within.should.be.above(100);
	});

	it("names a chord at exactly r, with its two ends: the boundary counts", function() {
		var pts = [[0, 0, 0], [1, 0, 0], [2, 0, 0]], index = new SegmentIndex(pts);
		var at = function(p) { return index.near(p, 0.25).map(function(c) { return c.index; }); };
		at([0.5, 0.25, 0]).should.eql([0]);
		at([1, 0.25, 0]).should.eql([0, 1]);
		at([2.25, 0, 0]).should.eql([1]);
		at([2.25 + 1e-9, 0, 0]).should.eql([]);
		index.near([1, 0.25, 0], 0.25).forEach(function(c) { c.a.should.equal(pts[c.index]); c.b.should.equal(pts[c.index + 1]); });
	});

	it("gives the same nearest chord (the first of equals) as a loop over all chords", function() {
		var pts = helix(500), index = new SegmentIndex(pts);
		for (var k = 0; k < 1000; k++) {
			// a point near the curve: a chord's point moved off it by less than r
			var i0 = Math.floor(jitter(k, 5) * (pts.length - 1)), t = jitter(k, 6), r = 0.05;
			var a = pts[i0], b = pts[i0 + 1];
			var p = [a[0] + t * (b[0] - a[0]) + 0.6 * r * (jitter(k, 7) - 0.5), a[1] + t * (b[1] - a[1]) + 0.6 * r * (jitter(k, 8) - 0.5), a[2] + t * (b[2] - a[2])];
			var all = -1, bestAll = Infinity;
			for (var i = 0; i + 1 < pts.length; i++) { var d = dist(p, pts[i], pts[i + 1]); if (d < bestAll) { bestAll = d; all = i; } }
			var near = -1, bestNear = Infinity;
			index.near(p, r).forEach(function(c) { var d = dist(p, c.a, c.b); if (d < bestNear) { bestNear = d; near = c.index; } });
			near.should.equal(all);
			bestNear.should.equal(bestAll);
		}
	});

	it("answers nothing for a polyline of fewer than two points", function() {
		new SegmentIndex([]).near([0, 0, 0], 1).should.eql([]);
		new SegmentIndex([[0, 0, 0]]).near([0, 0, 0], 1).should.eql([]);
	});
});
