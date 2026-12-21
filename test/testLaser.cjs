var should = require('should');
var lib = require('../dist/index.js');
var Laser = lib.Laser, KerfError = lib.KerfError, Extrusion = lib.Extrusion;

// Laser cutting (#380), kerf compensation (#690): the cut path is the profile's region grown by half the kerf. The tests
// read the cut path that Laser.kerf returns: its lines' distances from the drawn sides, its arcs' centres and radii.

var TOL = 1e-4;

// a square of side s centred at the origin, counter-clockwise, as a path of four lines
function square(s, name) {
	var h = s / 2;
	var p = { kind : 'path', start : [-h, -h], segments : [{ type : 'line', to : [h, -h] }, { type : 'line', to : [h, h] }, { type : 'line', to : [-h, h] }, { type : 'line', to : [-h, -h] }] };
	if (name != null) p.name = name;
	return p;
}
// a rectangle [x0, x1] x [y0, y1], counter-clockwise
function rect(x0, y0, x1, y1, name) {
	var p = { kind : 'path', start : [x0, y0], segments : [{ type : 'line', to : [x1, y0] }, { type : 'line', to : [x1, y1] }, { type : 'line', to : [x0, y1] }, { type : 'line', to : [x0, y0] }] };
	if (name != null) p.name = name;
	return p;
}
// the segments of a path as { kind, a, b, via } with each segment's start point
function segments(path) {
	var at = path.start;
	return path.segments.map(function (s, k) {
		var to = k == path.segments.length - 1 ? path.start : s.to;
		var out = { kind : s.type, a : at, b : to, via : s.via };
		at = to;
		return out;
	});
}
// the circle through three points: its centre and radius
function circumcircle(p, q, r) {
	var ax = p[0], ay = p[1], bx = q[0], by = q[1], cx = r[0], cy = r[1];
	var d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
	var ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
	var uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
	return { c : [ux, uy], r : Math.hypot(ax - ux, ay - uy) };
}
// the distance from the origin to the line through a line segment
function lineDistance(s) {
	var dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
	return Math.abs(s.a[0] * dy - s.a[1] * dx) / Math.hypot(dx, dy);
}
// the extent of a path's points (ends and vias) along x and y
function extent(path) {
	var xs = [], ys = [];
	segments(path).forEach(function (s) { [s.a, s.b, s.via].forEach(function (p) { if (p) { xs.push(p[0]); ys.push(p[1]); } }); });
	return [Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys)];
}

describe("Laser.kerf: the cut path of a profile (#690)", function () {

	it('a 20 mm square part with a 20 mm square hole, kerf 0.2: the part cut 20.2 across its flats, the hole 19.8', function () {
		// (the hole sits inside a 60 mm part, so the part's own square is the 20 mm one of the second profile)
		var part = Laser.kerf({ outer : square(20) }, 0.2, TOL);
		var holed = Laser.kerf({ outer : square(60), holes : [square(20)] }, 0.2, TOL);
		var outer = segments(part.outer), lines = outer.filter(function (s) { return s.kind == 'line'; });
		lines.length.should.equal(4);
		// every flat of the part's cut path 10.1 from the centre: 20.2 across, to 1e-9
		lines.forEach(function (s) { lineDistance(s).should.be.approximately(10.1, 1e-9); });
		extent(part.outer).forEach(function (w) { w.should.be.approximately(20.2, 1e-9); });
		// the hole's cut path: four lines 9.9 from the centre, sharp corners (no arc)
		holed.holes.length.should.equal(1);
		var hole = segments(holed.holes[0]);
		hole.forEach(function (s) { s.kind.should.equal('line'); lineDistance(s).should.be.approximately(9.9, 1e-9); });
		extent(holed.holes[0]).forEach(function (w) { w.should.be.approximately(19.8, 1e-9); });
		segments(holed.outer).filter(function (s) { return s.kind == 'line'; }).forEach(function (s) { lineDistance(s).should.be.approximately(30.1, 1e-9); });
	});

	it('the part\'s convex corners come out as arcs of radius kerf / 2 round the drawn corners', function () {
		var arcs = segments(Laser.kerf({ outer : square(20) }, 0.2, TOL).outer).filter(function (s) { return s.kind == 'arc'; });
		arcs.length.should.equal(4);
		var corners = [[10, 10], [-10, 10], [-10, -10], [10, -10]];
		arcs.forEach(function (s) {
			var c = circumcircle(s.a, s.via, s.b);
			c.r.should.be.approximately(0.1, 1e-9);
			Math.min.apply(null, corners.map(function (k) { return Math.hypot(c.c[0] - k[0], c.c[1] - k[1]); })).should.be.below(1e-9);
		});
	});

	it('a circle stays one exact circle: radius r + 0.1 as the part, r - 0.1 as a hole', function () {
		var disc = Laser.kerf({ outer : { kind : 'circle', center : [1, 2], r : 5 } }, 0.2, TOL);
		disc.outer.kind.should.equal('circle');
		disc.outer.r.should.be.approximately(5.1, 1e-9);
		disc.outer.center.should.eql([1, 2]);
		var ring = Laser.kerf({ outer : square(30), holes : [{ kind : 'circle', center : [1, 2], r : 5 }] }, 0.2, TOL);
		ring.holes[0].kind.should.equal('circle');
		ring.holes[0].r.should.be.approximately(4.9, 1e-9);
		ring.holes[0].center.should.eql([1, 2]);
	});

	it('a 0.15 mm wide slot with a kerf of 0.2 is refused, and the error names the slot and measures it', function () {
		var profile = { outer : square(20), holes : [rect(-5, -0.075, 5, 0.075, 'slot')] };
		var err = null;
		try { Laser.kerf(profile, 0.2, TOL); } catch (e) { err = e; }
		should.exist(err);
		(err instanceof KerfError).should.be.true();
		err.path.should.containEql('slot');
		err.message.should.containEql('"slot"');
		err.width.should.be.approximately(0.15, TOL);
		err.short.should.be.approximately(0.05, TOL);
		err.kerf.should.equal(0.2);
		// the same slot 0.25 wide is cut: its cut path 0.05 wide, 9.8 long
		var cut = Laser.kerf({ outer : square(20), holes : [rect(-5, -0.125, 5, 0.125, 'slot')] }, 0.2, TOL);
		cut.holes[0].name.should.equal('slot');
		var e = extent(cut.holes[0]);
		e[0].should.be.approximately(9.8, 1e-9);
		e[1].should.be.approximately(0.05, 1e-9);
	});

	it('a hole too small is refused, not dropped: a circle of radius 0.08 is 0.16 across', function () {
		var err = null;
		try { Laser.kerf({ outer : square(20), holes : [square(4), { kind : 'circle', center : [5, 5], r : 0.08 }] }, 0.2, TOL); } catch (e) { err = e; }
		(err instanceof KerfError).should.be.true();
		err.path.should.equal('hole 1');
		err.width.should.be.approximately(0.16, 1e-12);
		err.short.should.be.approximately(0.04, 1e-12);
	});

	it('a notch 0.1 wide cut into the outer path is refused, and the error names the outer path', function () {
		// a 20 mm square with a notch 0.1 wide and 5 deep in its top side
		var notched = { kind : 'path', name : 'lid', start : [-10, -10], segments : [
			{ type : 'line', to : [10, -10] }, { type : 'line', to : [10, 10] }, { type : 'line', to : [0.05, 10] }, { type : 'line', to : [0.05, 5] },
			{ type : 'line', to : [-0.05, 5] }, { type : 'line', to : [-0.05, 10] }, { type : 'line', to : [-10, 10] }, { type : 'line', to : [-10, -10] }] };
		var err = null;
		try { Laser.kerf({ outer : notched }, 0.2, TOL); } catch (e) { err = e; }
		(err instanceof KerfError).should.be.true();
		err.path.should.containEql('"lid"');
		err.path.should.containEql('the outer path');
		err.width.should.be.approximately(0.1, TOL);
		// with a kerf of 0.08 the notch is cut: its cut path stays inside the drawn notch, 0.04 from each wall
		var cut = Laser.kerf({ outer : notched }, 0.08, TOL);
		cut.outer.name.should.equal('lid');
		var walls = segments(cut.outer).filter(function (s) { return s.kind == 'line' && Math.abs(s.a[0] - s.b[0]) < 1e-12 && Math.abs(s.a[0]) < 1; });
		walls.length.should.equal(2);
		walls.map(function (s) { return Math.abs(s.a[0]); }).forEach(function (x) { x.should.be.approximately(0.01, 1e-9); });
	});

	it('the cut path is a profile that extrudes into a closed solid, and a kerf of 0 returns the drawn profile', function () {
		var drawn = { outer : square(20, 'plate'), holes : [{ kind : 'circle', center : [0, 0], r : 3, name : 'bore' }] };
		var cut = Laser.kerf(drawn, 0.2, TOL);
		cut.outer.name.should.equal('plate');
		cut.holes[0].name.should.equal('bore');
		// a plate with one bore: a closed 2-manifold of genus 1
		var m = Extrusion.shell(cut, 3).mesh.checkClosedManifold();
		m.closedManifold.should.be.true();
		m.genus.should.equal(1);
		Laser.kerf(drawn, 0, TOL).should.equal(drawn);
	});

	it('a malformed path keeps its own error, not a measured feature; a slot exactly as wide as the kerf is refused', function () {
		var bad = { kind : 'path', start : [0, 0], segments : [{ type : 'line', to : [10, 0] }, { type : 'cubic', c1 : [10, 5], to : [0, 10] }, { type : 'line', to : [0, 0] }] };
		var err = null;
		try { Laser.kerf({ outer : bad }, 0.2, TOL); } catch (e) { err = e; }
		should.exist(err);
		(err instanceof KerfError).should.be.false();
		var slot = null;
		try { Laser.kerf({ outer : square(20), holes : [rect(-5, -0.1, 5, 0.1, 'slot')] }, 0.2, TOL); } catch (e) { slot = e; }
		(slot instanceof KerfError).should.be.true();
		slot.width.should.be.approximately(0.2, TOL);
		slot.message.should.containEql('no wider than the kerf 0.2');
	});

	it('known limit (#699): a 0.05 step in the outer path is refused as a feature, never offset wrongly', function () {
		// the exact cut path exists (the step is absorbed); ProfileOffset uses the step up and refuses, and Laser.kerf says so
		var step = { kind : 'path', name : 'plate', start : [-10, -10], segments : [
			{ type : 'line', to : [10, -10] }, { type : 'line', to : [10, 10] }, { type : 'line', to : [0, 10] }, { type : 'line', to : [0, 9.95] }, { type : 'line', to : [-10, 9.95] }, { type : 'line', to : [-10, -10] }] };
		var err = null;
		try { Laser.kerf({ outer : step }, 0.2, TOL); } catch (e) { err = e; }
		(err instanceof KerfError).should.be.true();
		err.message.should.containEql('step or chamfer');
		// a kerf under twice the step is cut, the step's riser kept at kerf / 2 to the left of the drawn one
		var cut = Laser.kerf({ outer : step }, 0.08, TOL);
		var risers = segments(cut.outer).filter(function (s) { return s.kind == 'line' && Math.abs(s.a[0] - s.b[0]) < 1e-12 && Math.abs(s.a[0]) < 1; });
		risers.length.should.equal(1);
		risers[0].a[0].should.be.approximately(-0.04, 1e-9);
	});

	it('refuses a kerf or a tolerance that is not a length', function () {
		(function () { Laser.kerf({ outer : square(20) }, -0.1, TOL); }).should.throw(/kerf is a length/);
		(function () { Laser.kerf({ outer : square(20) }, NaN, TOL); }).should.throw(/kerf is a length/);
		(function () { Laser.kerf({ outer : square(20) }, 0.2, 0); }).should.throw(/tolerance/);
	});
});
