var should = require('should');
var lib = require('../dist/index.js');
var verb = lib.default, Make = verb.eval.Make, Eval = verb.eval.Eval;
var Svg = lib.Svg;

// The paths of an SVG file: id -> list of commands { c, n : [numbers], words : [the numbers as written] }.
function paths(svg) {
	var out = {};
	var re = /<path id="([^"]+)" d="([^"]+)"\/>/g, m;
	while ((m = re.exec(svg)) != null) out[m[1]] = commands(m[2]);
	return out;
}
function commands(d) {
	var out = [], cur = null;
	d.split(' ').forEach(function(w){
		if (/^[A-Za-z]$/.test(w)) { cur = { c : w, n : [], words : [] }; out.push(cur); }
		else { cur.n.push(Number(w)); cur.words.push(w); }
	});
	return out;
}
// the model's points (y up) of a list of numbers written as (x, -y) pairs
function pts(n) { var o = []; for (var i = 0; i < n.length; i += 2) o.push([n[i], -n[i + 1]]); return o; }

// An SVG arc from p to the command's end point, as its centre and angles in the model's plane (y up): the conversion
// of the SVG 1.1 specification, appendix F.6.5, done in written coordinates and turned back.
function arcOf(p, a) {
	var rx = a.n[0], ry = a.n[1], phi = a.n[2] * Math.PI / 180, fa = a.n[3], fs = a.n[4];
	var x1 = p[0], y1 = -p[1], x2 = a.n[5], y2 = a.n[6];
	var c = Math.cos(phi), s = Math.sin(phi);
	var dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
	var xp = c * dx + s * dy, yp = -s * dx + c * dy;
	var lam = xp * xp / (rx * rx) + yp * yp / (ry * ry);
	if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
	var num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
	var k = Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp))) * (fa == fs ? -1 : 1);
	var cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
	var cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
	var ang = function(ux, uy, vx, vy){ return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); };
	var t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
	var dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
	if (fs == 0 && dt > 0) dt -= 2 * Math.PI;
	if (fs == 1 && dt < 0) dt += 2 * Math.PI;
	// the point at a fraction f of the arc, in the model's plane
	var at = function(f){
		var t = t1 + f * dt;
		var x = cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, y = cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c;
		return [x, -y];
	};
	return { center : [cx, -cy], rx : rx, ry : ry, sweep : dt, at : at };
}
// the point of a Bézier (Q or C) at t, from its start p
function bez(p, q, t) {
	var P = [p].concat(pts(q.n)), s = 1 - t;
	var w = P.length == 3 ? [s * s, 2 * s * t, t * t] : [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
	return [0, 1].map(function(i){ return P.reduce(function(acc, x, j){ return acc + w[j] * x[i]; }, 0); });
}
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
// every point the commands go through, densely, in the model's plane
function trace(cmds) {
	var out = [], p = null;
	cmds.forEach(function(q){
		var k;
		if (q.c == 'M') { p = pts(q.n)[0]; out.push(p); return; }
		if (q.c == 'Z') return;
		if (q.c == 'L') { var e = pts(q.n)[0]; for (k = 1; k <= 50; k++) out.push([p[0] + (e[0] - p[0]) * k / 50, p[1] + (e[1] - p[1]) * k / 50]); p = e; return; }
		if (q.c == 'A') { var A = arcOf(p, q); for (k = 1; k <= 400; k++) out.push(A.at(k / 400)); p = [q.n[5], -q.n[6]]; return; }
		for (k = 1; k <= 400; k++) out.push(bez(p, q, k / 400));
		p = pts(q.n).slice(-1)[0];
	});
	return out;
}

describe("SVG export of exact profiles (#329)", function(){

	// a profile of every kind of segment: lines, a short and a long arc, a cubic, a spline; a circle hole, a path
	// hole with a long arc, and a hole whose arc runs clockwise
	var profile = {
		outer : { kind : 'path', start : [0, 0], segments : [
			{ type : 'line', to : [60.1, 0] },
			{ type : 'arc', via : [70.3, 10.7], to : [60.1, 20.2] },
			{ type : 'cubic', c1 : [50.25, 30.125], c2 : [30.0625, 35.3], to : [20.2, 25.9] },
			{ type : 'spline', through : [[15.3, 30.7], [10.1, 27.3]], to : [5.5, 30.1] },
			{ type : 'arc', via : [-4.2, 15.05], to : [0, 0] } ] },
		holes : [
			{ kind : 'circle', center : [40.3, 10.1], r : 3.7 },
			{ kind : 'path', name : 'slot', start : [10, 5], segments : [
				{ type : 'line', to : [20, 5] },
				{ type : 'arc', via : [24, 7.5], to : [20, 10] },
				{ type : 'line', to : [10, 10] },
				{ type : 'line', to : [10, 5] } ] },
			{ kind : 'path', name : 'notch', start : [30, 8], segments : [
				{ type : 'line', to : [36, 8] },
				{ type : 'arc', via : [33, 5], to : [30, 8] } ] } ]
	};

	it("writes each segment as its own command, and reads back the same floats", function(){
		var doc = Svg.profiles(profile, 1e-6);
		doc.error.should.equal(0);
		var P = paths(doc.svg);
		Object.keys(P).should.eql(['outer', 'hole0', 'slot', 'notch']);
		var o = P.outer;
		o.map(function(q){ return q.c; }).join('').should.match(/^MLACC+AZ$/);
		// every number reads back as the float it was written from, and is written again the same way
		o.forEach(function(q){ q.words.forEach(function(w, i){ Svg.number(Number(w)).should.equal(w); should(/e/i.test(w)).be.false(); }); });
		// the spec's floats, y negated
		o[0].n.should.eql([0, 0]);
		o[1].n.should.eql([60.1, -0]);
		o[2].n.slice(5).should.eql([60.1, -20.2]);
		o[3].n.should.eql([50.25, -30.125, 30.0625, -35.3, 20.2, -25.9]);
		var lastSpline = o[o.length - 3];
		lastSpline.n.slice(-2).should.eql([5.5, -30.1]);
		o[o.length - 2].n.slice(5).should.eql([0, -0]);
	});

	it("writes arcs that pass through their via point, the right way round", function(){
		var o = paths(Svg.profiles(profile, 1e-6).svg).outer;
		var notch = paths(Svg.profiles(profile, 1e-6).svg).notch;
		var checks = [[[60.1, 0], o[2], [70.3, 10.7]], [[5.5, 30.1], o[o.length - 2], [-4.2, 15.05]], [[36, 8], notch[2], [33, 5]]];
		// the first two run counter-clockwise in the model, the notch's clockwise: SVG's sweep flags 0, 0 and 1
		checks.map(function(k){ return k[1].n[4]; }).should.eql([0, 0, 1]);
		checks.forEach(function(k){
			var A = arcOf(k[0], k[1]);
			A.rx.should.equal(A.ry);
			// the via point on the circle, to 1e-12 relative
			Math.abs(dist(A.center, k[2]) - A.rx).should.be.below(1e-12 * A.rx);
			// and on the arc as SVG draws it: its angle from the start, in the arc's direction, inside the sweep
			var a0 = Math.atan2(k[0][1] - A.center[1], k[0][0] - A.center[0]), av = Math.atan2(k[2][1] - A.center[1], k[2][0] - A.center[0]);
			// (the model's angles run the other way from the written ones: the sweep's sign flips)
			var turn = -Math.sign(A.sweep) * (av - a0);
			while (turn < 0) turn += 2 * Math.PI;
			turn.should.be.below(Math.abs(A.sweep));
		});
		// the slot's end arc goes the long way round (more than half a circle)
		var s = paths(Svg.profiles(profile, 1e-6).svg).slot;
		var A = arcOf([20, 5], s[2]);
		Math.abs(A.sweep).should.be.above(Math.PI);
		Math.abs(dist(A.center, [24, 7.5]) - A.rx).should.be.below(1e-12 * A.rx);
	});

	it("writes a circle as two half circles of its radius, and a spline through its points", function(){
		var P = paths(Svg.profiles(profile, 1e-6).svg);
		var c = P.hole0;
		c.map(function(q){ return q.c; }).join('').should.equal('MAAZ');
		trace(c).forEach(function(p){ Math.abs(dist(p, [40.3, 10.1]) - 3.7).should.be.below(1e-12); });
		// the spline's Béziers pass through its points
		var t = trace(P.outer);
		[[15.3, 30.7], [10.1, 27.3]].forEach(function(q){
			var best = Infinity; t.forEach(function(p){ best = Math.min(best, dist(p, q)); });
			best.should.be.below(0.01);
		});
		// and exactly so where the decomposition puts a joint: the spline's curve, evaluated, at its sites
		var curve = lib.Extrusion.pieces(profile.outer, 'outer')[3].curve;
		var written = P.outer.filter(function(q){ return q.c == 'C'; }).slice(1);
		var ends = written.map(function(q){ return pts(q.n).slice(-1)[0]; });
		ends.slice(0, -1).forEach(function(e){
			var best = Infinity;
			for (var i = 0; i <= 2000; i++) { var p = Eval.rationalCurvePoint(curve, i / 2000); best = Math.min(best, dist(p, e)); }
			best.should.be.below(1e-3);
		});
	});

	it("lays the drawing out in mm, the right way up, with a margin", function(){
		var square = { outer : { kind : 'path', start : [0, 0], segments : [
			{ type : 'line', to : [20, 0] }, { type : 'line', to : [20, 30] }, { type : 'line', to : [0, 30] }, { type : 'line', to : [0, 0] } ] } };
		var svg = Svg.profiles(square, 1e-6, { margin : 1 }).svg;
		svg.should.containEql('width="22mm" height="32mm" viewBox="-1 -31 22 32"');
		// the top left corner of the drawing is the model's (0, 30)
		paths(svg).outer[3].n.should.eql([0, -30]);
		// an arc bulging past its ends widens the box to the circle's extreme
		var dome = { outer : { kind : 'path', start : [0, 0], segments : [
			{ type : 'line', to : [10, 0] }, { type : 'arc', via : [5, 5], to : [0, 0] } ] } };
		Svg.profiles(dome, 1e-6).svg.should.containEql('viewBox="0 -5 10 5"');
	});

	it("names the paths of several profiles, and refuses two paths with one id", function(){
		var a = { outer : { kind : 'circle', center : [0, 0], r : 1 } }, b = { outer : { kind : 'circle', center : [5, 0], r : 1 } };
		Object.keys(paths(Svg.profiles([a, b], 1e-6).svg)).should.eql(['profile0.outer', 'profile1.outer']);
		Object.keys(paths(Svg.profiles([a, b], 1e-6, { names : ['lid', 'base'] }).svg)).should.eql(['lid.outer', 'base.outer']);
		(function(){ Svg.profiles([a, b], 1e-6, { names : ['x', 'x'] }); }).should.throw(/two paths have the id "x.outer"/);
		(function(){ Svg.profiles(a, 0); }).should.throw(/tolerance/);
	});

	it("writes numbers as the shortest decimal that reads back the same, with no exponent", function(){
		[0.1 + 0.2, 1e-7, -1.2345678901234567e-300, 1e21, 123456.789, Math.PI].forEach(function(x){
			var w = Svg.number(x);
			Number(w).should.equal(x);
			should(/e/i.test(w)).be.false();
		});
		Svg.number(0.1 + 0.2).should.equal('0.30000000000000004');
		Svg.number(-0).should.equal('0');
	});

	it("writes an ellipse arc as A commands on the exact ellipse", function(){
		// an ellipse with semi-axes 30 and 12, turned by 25 degrees, over 300 degrees
		var t = 25 * Math.PI / 180, X = [30 * Math.cos(t), 30 * Math.sin(t), 0];
		// counter-clockwise, then mirrored (clockwise): SVG's sweep flags 0 and 1
		[1, -1].forEach(function(way){
		var Y = [-12 * way * Math.sin(t), 12 * way * Math.cos(t), 0];
		// (the unit circle's exact arc under the affine map p -> (3, -2) + X p.x + Y p.y, applied to its control points,
		// which keeps a rational curve exact; Make.ellipseArc's middle points miss the ellipse, #695)
		var circle = Make.arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 1, 0, 300 * Math.PI / 180);
		var curve = new verb.core.NurbsCurveData(circle.degree, circle.knots, circle.controlPoints.map(function(h){
			return [3 * h[3] + X[0] * h[0] + Y[0] * h[1], -2 * h[3] + X[1] * h[0] + Y[1] * h[1], 0, h[3]];
		}));
		var d = Svg.curve(curve, 1e-6);
		d.error.should.equal(0);
		var cmds = commands(d.d);
		cmds.slice(1).forEach(function(q){ q.c.should.equal('A'); });
		// every point drawn is on the ellipse: (u/30)² + (v/12)² = 1 in its own axes, to 1e-9
		trace(cmds).forEach(function(p){
			var dx = p[0] - 3, dy = p[1] + 2;
			var u = dx * Math.cos(t) + dy * Math.sin(t), v = -dx * Math.sin(t) + dy * Math.cos(t);
			Math.abs(u * u / 900 + v * v / 144 - 1).should.be.below(1e-9);
		});
		// and it ends where the curve ends
		dist(pts(cmds[cmds.length - 1].n.slice(5))[0], Eval.rationalCurvePoint(curve, curve.knots[curve.knots.length - 1])).should.be.below(1e-12);
		cmds.slice(1).forEach(function(q){ q.n[4].should.equal(way > 0 ? 0 : 1); });
		});
	});

	it("approximates a hyperbola and a quintic within the tolerance, and reports the error", function(){
		var hyperbola = Make.rationalBezierCurve([[0, 0, 0], [10, 10, 0], [20, 0, 0]], [1, 3, 1]);
		var quintic = Make.rationalBezierCurve([[0, 0, 0], [5, 10, 0], [10, -10, 0], [15, 10, 0], [20, -10, 0], [25, 0, 0]]);
		[hyperbola, quintic].forEach(function(curve){
			var tol = 1e-4, d = Svg.curve(curve, tol);
			d.error.should.be.above(0);
			d.error.should.not.be.above(tol);
			var cmds = commands(d.d);
			cmds.slice(1).forEach(function(q){ q.c.should.equal('C'); });
			// every point drawn is within the tolerance of the exact curve (sampled finely; the bound holds at equal
			// parameters, so at the nearest point too)
			var N = 1000, exact = [];
			for (var i = 0; i <= N; i++) exact.push(Eval.rationalCurvePoint(curve, i / N));
			trace(cmds).filter(function(_, j){ return j % 7 == 0; }).forEach(function(p){
				var bi = 0; exact.forEach(function(q, j){ if (dist(p, q) < dist(p, exact[bi])) bi = j; });
				// refined by golden sections over the neighbouring samples
				var a = Math.max(0, bi - 1) / N, b = Math.min(N, bi + 1) / N, g = (Math.sqrt(5) - 1) / 2;
				var f = function(u){ return dist(p, Eval.rationalCurvePoint(curve, u)); };
				for (var it = 0; it < 60; it++) { var c1 = b - g * (b - a), c2 = a + g * (b - a); if (f(c1) < f(c2)) b = c2; else a = c1; }
				f(0.5 * (a + b)).should.be.below(tol * 1.000001);
			});
		});
		// a parabola (a rational quadratic with normalised middle weight 1) is a Q, exactly
		var parabola = Make.rationalBezierCurve([[0, 0, 0], [10, 10, 0], [20, 0, 0]], [1, 2, 4]);
		var q = commands(Svg.curve(parabola, 1e-6).d);
		q.map(function(x){ return x.c; }).join('').should.equal('MQ');
		// a weight that rounds just short of a parabola's is no ellipse of radius 1e12: cubics within the tolerance
		var near = Make.rationalBezierCurve([[0, 0, 0], [10, 10, 0], [20, 0, 0]], [1, 2 * (1 - 1e-12), 4]);
		var dn = Svg.curve(near, 1e-6), cn = commands(dn.d);
		cn.slice(1).forEach(function(x){ x.c.should.equal('C'); });
		dn.error.should.not.be.above(1e-6);
		trace(cn).forEach(function(p){
			// the parabola y = x (20 - x) / 20, which the curve is within 1e-9 of
			Math.abs(p[1] - p[0] * (20 - p[0]) / 20).should.be.below(1e-5);
		});
	});

	it("writes a straight quadratic as L only when it stays on the segment", function(){
		var straight = Make.rationalBezierCurve([[0, 0, 0], [12, 0, 0], [20, 0, 0]], [1, 1.5, 1]);
		commands(Svg.curve(straight, 1e-6).d).map(function(x){ return x.c; }).join('').should.equal('ML');
		// its middle point past an end: the curve runs beyond x = 20 and back, which no L holds
		var back = Make.rationalBezierCurve([[0, 0, 0], [30, 1e-9, 0], [20, 0, 0]], [1, 1.5, 1]);
		var d = Svg.curve(back, 1e-6), cmds = commands(d.d);
		cmds[1].c.should.not.equal('L');
		Math.max.apply(null, trace(cmds).map(function(p){ return p[0]; })).should.be.above(23.7);
		d.error.should.not.be.above(1e-6);
	});

	it("stops splitting at a tolerance below what rounding allows, and says how far it got", function(){
		var hyperbola = Make.rationalBezierCurve([[0, 0, 0], [1000, 1000, 0], [2000, 0, 0]], [1, 3, 1]);
		var t0 = Date.now(), d = Svg.curve(hyperbola, 1e-13);
		(Date.now() - t0).should.be.below(2500);
		d.error.should.be.above(1e-13);
		d.error.should.be.below(1e-6);
		commands(d.d).length.should.not.be.above(4097);
	});
});
