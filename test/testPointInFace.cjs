var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var verb = lib.default, Eval = verb.eval.Eval, Make = verb.eval.Make;
var BrepSolid = lib.BrepSolid, BrepBoolean = lib.BrepBoolean, ShellBuilder = lib.ShellBuilder, Extrusion = lib.Extrusion;
var Primitives = lib.Primitives, Sweep = lib.Sweep, Graph = lib.Graph, PointInFace = lib.PointInFace;

// The exact point-in-face test (#253): monotone pieces of the trim loops in v- and u-intervals (Schollmeyer and
// Fröhlich, ACM TOG 28(3), 2009) behind a uniform grid (Zhu et al., CAGD 119, 2025), checked on every face of a set of
// fixture shells against a reference written here, apart from the new code: the winding number of the loops, from a
// dense polyline of the exact p-curves (sampled adaptively until a chord's middle strays less than REF_SAG from the
// curve).
//
// Two kinds of point per face:
// * RANDOM points in the face's box (the domain and the loops' box, a little larger): the answer must equal the
//   reference's for every point farther than AWAY from the loops (the reference's polyline is within its sag of the
//   loops, far below AWAY); a differing answer nearer than that is counted, with its distance;
// * NEAR points, within NEAR_DIST of a loop, on either side (a p-curve's point moved along its normal): the truth is
//   the reference's answer at the point moved PUSH along the same normal, on the same side (where nothing else is that
//   near); the answer may differ only where the point is within the query's tolerance of the loop.
//
// The spec prints a table, one row per face, and writes it as JSON to the file that POINT_IN_FACE_TABLE names when it
// is set (the check page shows it).

var RANDOM = 10000;          // random points per face
var NEAR = 1000;             // points within NEAR_DIST of the loops per face
var QUERY_TOL = 1e-10;       // the query's tolerance, times the face's box size
var NEAR_DIST = 1e-9;        // how near the near points are, at most, times the box size
var REF_SAG = 1e-8;          // the reference polyline's sag, at most, times the box size
var AWAY = 1e-6;             // beyond this distance from the loops (times the box size) no answer may differ
var PUSH = 1e-5;             // where a near point's truth is read, times the box size
var STRIPS = 512;            // the reference's horizontal strips, to find its segments quickly

// a seeded generator (mulberry32), so every run tests the same points
function rng(seed) {
	var a = seed >>> 0;
	return function(){
		a = (a + 0x6D2B79F5) >>> 0;
		var t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function domainOf(s) { return [s.knotsU[0], s.knotsU[s.knotsU.length - 1], s.knotsV[0], s.knotsV[s.knotsV.length - 1]]; }

// The face's loops as lists of oriented p-curves: { pc, a, b } walked from parameter a to b. A face with no loops is
// its domain rectangle.
function loopsOf(shell, fi) {
	var F = shell.faces[fi];
	if (F.loops.length == 0) {
		var d = domainOf(F.surface), c = [[d[0], d[2]], [d[1], d[2]], [d[1], d[3]], [d[0], d[3]]];
		return [c.map(function(p, k){ var q = c[(k + 1) % 4]; return { pc : Make.rationalBezierCurve([p, q]), a : 0, b : 1 }; })];
	}
	return F.loops.map(function(l){
		return l.edges.map(function(x){
			var pc = shell.edges[x[0]].pcurves[x[1] ? 0 : 1], a = pc.knots[0], b = pc.knots[pc.knots.length - 1];
			return x[1] ? { pc : pc, a : a, b : b } : { pc : pc, a : b, b : a };
		});
	});
}

function pt(pc, t) { var p = Eval.rationalCurvePoint(pc, t); return [p[0], p[1]]; }
function distToSegment(p, a, b) {
	var dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
	var t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
	return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// The reference: each loop a closed polyline through dense samples of its p-curves, in order (a gap between two
// p-curves, as at a pole, is a chord), and the winding number of a point by signed crossings of a +u ray (Sunday,
// "Fast polygon area and Newell normal computation" / the winding-number test, 2001), with the segments bucketed in
// horizontal strips.
function reference(loops, size) {
	var sag = REF_SAG * size, polys = [], finite = true;
	loops.forEach(function(loop){
		var P = [];
		loop.forEach(function(e){
			var knots = Array.from(new Set(e.pc.knots)).sort(function(x, y){ return x - y; });
			if (e.a > e.b) knots.reverse();
			var push = function(p){ if (!isFinite(p[0]) || !isFinite(p[1])) finite = false; var q = P[P.length - 1]; if (!q || q[0] != p[0] || q[1] != p[1]) P.push(p); };
			var rec = function(t0, p0, t1, p1, depth){
				var tm = 0.5 * (t0 + t1), pm = pt(e.pc, tm);
				var q1 = pt(e.pc, 0.25 * (3 * t0 + t1)), q3 = pt(e.pc, 0.25 * (t0 + 3 * t1));
				var off = Math.max(distToSegment(pm, p0, p1), distToSegment(q1, p0, p1), distToSegment(q3, p0, p1));
				if (depth < 24 && (depth < 3 || off > sag)) { rec(t0, p0, tm, pm, depth + 1); rec(tm, pm, t1, p1, depth + 1); }
				else push(p1);
			};
			push(pt(e.pc, e.a));
			for (var k = 0; k + 1 < knots.length; k++) rec(knots[k], pt(e.pc, knots[k]), knots[k + 1], pt(e.pc, knots[k + 1]), 0);
		});
		polys.push(P);
	});
	var segs = [];
	polys.forEach(function(P){ P.forEach(function(a, k){ segs.push([a, P[(k + 1) % P.length]]); }); });
	var v0 = Infinity, v1 = -Infinity;
	segs.forEach(function(s){ v0 = Math.min(v0, s[0][1], s[1][1]); v1 = Math.max(v1, s[0][1], s[1][1]); });
	var h = (v1 - v0) / STRIPS || 1, strips = [];
	for (var i = 0; i < STRIPS; i++) strips.push([]);
	var stripOf = function(v){ return Math.max(0, Math.min(STRIPS - 1, Math.floor((v - v0) / h))); };
	segs.forEach(function(s){
		var lo = stripOf(Math.min(s[0][1], s[1][1])), hi = stripOf(Math.max(s[0][1], s[1][1]));
		for (var i = lo; i <= hi; i++) strips[i].push(s);
	});
	return {
		finite : finite, polys : polys, segs : segs,
		winding : function(p){
			if (p[1] < v0 || p[1] > v1) return 0;
			var w = 0;
			strips[stripOf(p[1])].forEach(function(s){
				var a = s[0], b = s[1], left = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
				if (a[1] <= p[1]) { if (b[1] > p[1] && left > 0) w++; }
				else if (b[1] <= p[1] && left < 0) w--;
			});
			return w;
		},
		// the distance to the polyline, or `within` when it is farther than that (only the strips within reach are read)
		distance : function(p, within){
			var r = within == null ? Infinity : within, d = r;
			var lo = isFinite(r) ? stripOf(p[1] - r) : 0, hi = isFinite(r) ? stripOf(p[1] + r) : STRIPS - 1;
			if (p[1] + r < v0 || p[1] - r > v1) return d;
			for (var i = lo; i <= hi; i++) strips[i].forEach(function(s){ d = Math.min(d, distToSegment(p, s[0], s[1])); });
			return d;
		},
	};
}

// What kind of face it is, for the table: holes, a seam, a pole (a gap between p-curves closed along the pole's line),
// a loop through a corner of the domain.
function kinds(shell, fi, loops, ref) {
	var F = shell.faces[fi], d = domainOf(F.surface), k = [];
	if (loops.length > 1) k.push('holes');
	if (F.closed[0] || F.closed[1]) k.push('seam');
	if (F.loops.length == 0) k.push('no loops');
	var gap = loops.some(function(loop){
		return loop.some(function(e, i){
			var n = loop[(i + 1) % loop.length], p = pt(e.pc, e.b), q = pt(n.pc, n.a);
			return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9;
		});
	});
	if (gap) k.push('pole');
	var corner = [[d[0], d[2]], [d[1], d[2]], [d[0], d[3]], [d[1], d[3]]].some(function(c){
		return ref.polys.some(function(P){ return P.some(function(p){ return Math.hypot(p[0] - c[0], p[1] - c[1]) < 1e-9; }); });
	});
	if (corner) k.push('corner');
	return k;
}

// Checks one face and returns its row.
function checkFace(fixture, shell, fi, seed) {
	var F = shell.faces[fi], loops = loopsOf(shell, fi);
	var b = [Infinity, -Infinity, Infinity, -Infinity];
	var probe = reference(loops, 1);
	probe.polys.forEach(function(P){ P.forEach(function(p){ if (isFinite(p[0]) && isFinite(p[1])) { b[0] = Math.min(b[0], p[0]); b[1] = Math.max(b[1], p[0]); b[2] = Math.min(b[2], p[1]); b[3] = Math.max(b[3], p[1]); } }); });
	var size = Math.max(b[1] - b[0], b[3] - b[2]), tol = QUERY_TOL * size;
	var row = { fixture : fixture, face : fi, name : F.name, loops : loops.length };
	var I = PointInFace.build(shell, fi, tol);
	if (I == null) {
		// refused: only where a p-curve is not finite
		probe.finite.should.be.false();
		row.skipped = 'a p-curve is not finite';
		return row;
	}
	var ref = reference(loops, size);
	ref.finite.should.be.true();
	row.kinds = kinds(shell, fi, loops, ref);
	row.pieces = I.pieceDegree.length;
	var rand = rng(seed), pad = 0.02 * size;

	// every piece is monotone in u and in v (read from the stored arrays)
	for (var k = 0; k < I.pieceDegree.length; k++) {
		var n = I.pieceDegree[k], o = 3 * I.pieceStart[k], cp = [];
		for (var j = 0; j <= n; j++) cp.push([I.points[o + 3 * j], I.points[o + 3 * j + 1], I.points[o + 3 * j + 2]]);
		var bez = Make.rationalBezierCurve(cp.map(function(q){ return [q[0] / q[2], q[1] / q[2]]; }), cp.map(function(q){ return q[2]; }));
		var prev = null, su = 0, sv = 0;
		for (var j = 0; j <= 32; j++) {
			var q = pt(bez, j / 32);
			if (prev) {
				var du = q[0] - prev[0], dv = q[1] - prev[1], slack = 1e-12 * size;
				if (Math.abs(du) > slack) { if (su == 0) su = Math.sign(du); else (Math.sign(du) == su).should.be.true(); }
				if (Math.abs(dv) > slack) { if (sv == 0) sv = Math.sign(dv); else (Math.sign(dv) == sv).should.be.true(); }
			}
			prev = q;
		}
	}

	// random points
	var stats = PointInFace.stats(), away = 0, nearDiff = 0, maxDiff = 0;
	for (var i = 0; i < RANDOM; i++) {
		var p = [b[0] - pad + (b[1] - b[0] + 2 * pad) * rand(), b[2] - pad + (b[3] - b[2] + 2 * pad) * rand()];
		var got = PointInFace.inside(I, p[0], p[1], tol, stats), want = ref.winding(p) != 0;
		if (got != want) {
			var dist = ref.distance(p);
			maxDiff = Math.max(maxDiff, dist);
			if (dist > AWAY * size) away++; else nearDiff++;
		}
	}
	row.random = RANDOM;
	row.awayDisagreements = away;
	row.randomNearDisagreements = nearDiff;
	row.gridShare = stats.byGrid / stats.queries;
	row.candidates = stats.candidates;
	row.evaluationsPerCandidate = stats.candidates > 0 ? stats.evaluations / stats.candidates : 0;

	// near points
	var edges = [];
	loops.forEach(function(loop){ loop.forEach(function(e){ edges.push(e); }); });
	var near = 0, nearWrong = 0, nearMax = 0, nearStats = PointInFace.stats(), tries = 0;
	while (near < NEAR && tries < 20 * NEAR) {
		tries++;
		var e = edges[Math.floor(rand() * edges.length)], t = e.a + (e.b - e.a) * rand();
		var D = Eval.rationalCurveDerivatives(e.pc, t, 1), c = D[0], tx = D[1][0] * (e.b - e.a), ty = D[1][1] * (e.b - e.a), l = Math.hypot(tx, ty);
		if (!(l > 0)) continue;
		var nx = -ty / l, ny = tx / l, side = rand() < 0.5 ? -1 : 1, dd = NEAR_DIST * size * Math.max(rand(), 1e-3);
		var q = [c[0] + side * dd * nx, c[1] + side * dd * ny];
		var far = [c[0] + side * PUSH * size * nx, c[1] + side * PUSH * size * ny], mid = [c[0] + side * 0.5 * PUSH * size * nx, c[1] + side * 0.5 * PUSH * size * ny];
		// (only where nothing else comes near: not beside a corner of the loop, or another loop)
		if (ref.distance(far, PUSH * size) < 0.9 * PUSH * size || ref.distance(mid, PUSH * size) < 0.45 * PUSH * size) continue;
		near++;
		var truth = ref.winding(far) != 0;
		if (PointInFace.inside(I, q[0], q[1], tol, nearStats) != truth) { nearWrong++; nearMax = Math.max(nearMax, dd); }
	}
	row.near = near;
	row.nearDisagreements = nearWrong;
	row.nearMaxDistance = nearMax;
	row.nearEvaluationsPerCandidate = nearStats.candidates > 0 ? nearStats.evaluations / nearStats.candidates : 0;
	row.points = RANDOM + near;
	row.maxDifferingDistance = Math.max(maxDiff, nearMax);
	row.tolerance = tol;

	// the properties
	away.should.equal(0);
	nearMax.should.not.be.above(tol);
	near.should.be.above(NEAR / 2);

	// the grid: every cell marked inside or outside has the reference's answer at its centre and round it
	var g = I.grid[0], wu = (I.box[1] - I.box[0]) / g, wv = (I.box[3] - I.box[2]) / I.grid[1];
	for (var j = 0; j < I.grid[1]; j++) for (var i = 0; i < g; i++) {
		var cs = PointInFace.cell(I, i, j);
		if (cs == lib.CELL_MIXED) continue;
		[[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]].forEach(function(f){
			var p = [I.box[0] + (i + f[0]) * wu, I.box[2] + (j + f[1]) * wv];
			if (ref.distance(p, 2 * AWAY * size) > AWAY * size) (ref.winding(p) != 0).should.equal(cs == lib.CELL_INSIDE);
		});
	}
	return row;
}

var rows = [];
function checkShell(fixture, shell) {
	shell.faces.forEach(function(F, fi){ rows.push(checkFace(fixture, shell, fi, 1000 * rows.length + 253)); });
}

function line(a, b) { return Make.rationalBezierCurve([a, b]); }
function solo(s) { return ShellBuilder.fromResult(BrepBoolean.evaluate([s], function(f){ return f[0]; })); }
function graphShell(doc, output) { return ShellBuilder.fromResult(new Graph().evaluate(doc, output ? { output : output } : {}).result); }

function print() {
	var f = function(x, n){ return typeof x == 'number' ? (Number.isInteger(x) ? String(x) : x.toExponential(n || 1)) : String(x); };
	var head = ['fixture', 'face', 'name', 'kinds', 'loops', 'pieces', 'points', 'away dis.', 'near dis.', 'max dist of a differing answer', 'tol', 'grid share', 'evals/cand.'];
	var lines = rows.map(function(r){
		if (r.skipped) return [r.fixture, r.face, r.name, 'skipped: ' + r.skipped, r.loops, '', '', '', '', '', '', '', ''];
		return [r.fixture, r.face, r.name, r.kinds.join(' '), r.loops, r.pieces, r.points, r.awayDisagreements,
			r.randomNearDisagreements + r.nearDisagreements, f(r.maxDifferingDistance), f(r.tolerance), (100 * r.gridShare).toFixed(1) + '%', r.evaluationsPerCandidate.toFixed(2)];
	});
	var w = head.map(function(h, k){ return Math.max(h.length, Math.max.apply(null, lines.map(function(l){ return String(l[k]).length; }))); });
	var fmt = function(l){ return l.map(function(x, k){ return String(x).padEnd(w[k]); }).join('  '); };
	console.log('\n    ' + fmt(head));
	lines.forEach(function(l){ console.log('    ' + fmt(l)); });
	var summary = summarise(rows);
	console.log('    ' + JSON.stringify(summary) + '\n');
	if (process.env.POINT_IN_FACE_TABLE) {
		var file = process.env.POINT_IN_FACE_TABLE, old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
		// (the two tests write one table: this test's rows replace its own from an earlier run)
		var all = (old && old.rows ? old.rows.filter(function(r){ return !rows.some(function(q){ return q.fixture == r.fixture; }); }) : []).concat(rows);
		fs.writeFileSync(file, JSON.stringify({ issue : 253, query : { tolerance : QUERY_TOL, near : NEAR_DIST, away : AWAY, unit : 'times the box of the face\'s loops' },
			summary : summarise(all), rows : all }, null, 1));
	}
}

function summarise(list) {
	var done = list.filter(function(r){ return !r.skipped; });
	var sum = function(key){ return done.reduce(function(a, r){ return a + r[key]; }, 0); };
	var cand = sum('candidates'), evals = done.reduce(function(a, r){ return a + r.evaluationsPerCandidate * r.candidates; }, 0);
	return { faces : list.length, skipped : list.length - done.length, points : sum('points'), awayDisagreements : sum('awayDisagreements'),
		nearDisagreements : sum('nearDisagreements') + sum('randomNearDisagreements'),
		maxDifferingDistance : Math.max.apply(null, done.map(function(r){ return r.maxDifferingDistance; })),
		gridShare : done.reduce(function(a, r){ return a + r.gridShare * r.random; }, 0) / sum('random'),
		evaluationsPerCandidate : cand > 0 ? evals / cand : 0 };
}

describe("verb.solid.PointInFace (#253)", function(){
	this.timeout(budget(120000));
	afterEach(function(){ print(); rows = []; });

	it('agrees with the winding number of the exact loops on primitives\' faces: holes, seams, poles, loops through the domain\'s corners, a face with no loops', function(){
		// an extrusion of lines, an arc and a circular hole: caps with a hole, sides whose loop is their domain's boundary
		var P = function(x, y){ return [x, y]; };
		var profile = { outer : { kind : 'path', start : P(0, 0), segments : [{ type : 'line', to : P(30, 0) }, { type : 'arc', via : P(38, 10), to : P(30, 20) }, { type : 'line', to : P(0, 20) }, { type : 'line', to : P(0, 0) }] },
			holes : [{ kind : 'circle', center : P(12, 10), r : 4 }] };
		checkShell('extrusion with a hole', Extrusion.shell(profile, 6, 2).shell);
		// a capped cylinder: its side cut at the seam, its caps polar (a pole at the centre)
		checkShell('cylinder', solo(BrepSolid.cappedTube(Sweep.pipe(line([0, 0, 0], [0, 0, 6]), 3.125).surface, [24, 96])));
		// a sphere (one face, no loops) and a torus (two faces closed in u)
		checkShell('sphere', solo(Primitives.sphere(5)));
		checkShell('torus', solo(Primitives.torus(10, 3)));
	});

	it('agrees with the winding number of the exact loops on every face of the trimmed shells of 507\'s fixture Booleans @slow', function(){
		// (fixture A has four faces whose p-curves are not finite, a defect of ShellBuilder's p-curves at the poles of its
		// discs, #435: they are refused and listed as skipped, and only they may be)
		var dir = path.join(__dirname, 'fixtures', '507');
		fs.readdirSync(dir).sort().forEach(function(f){
			checkShell(f.split('.')[0], graphShell(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
		});
		// a box less a cylinder through it: planar faces with a round hole, the bore's face cut at its seam
		var doc = { version : 2, meta : { name : 'bored block' }, nodes : {
			b : { type : 'primitive/box', in : { width : 20, depth : 20, height : 10 } },
			c : { type : 'primitive/cylinder', in : { radius : 4, height : 30 } },
			m : { type : 'transform/move', in : { of : '@c', x : 3, y : -2, z : -10 } },
			d : { type : 'boolean/difference', in : { from : '@b', minus : '@m' } } }, outputs : { s : '@d' } };
		checkShell('bored block', graphShell(doc, 's'));
		// exactly the four faces of #435 are skipped: a new refusal fails here (two start caps and two end caps; the
		// end caps were faces 39 and 40 until #531 found once the branches found twice, and the shell has 80 faces, not 94)
		rows.filter(function(r){ return r.skipped; }).map(function(r){ return r.fixture + ' ' + r.face; })
			.should.eql([ 'A-pin-overhanging-window 11', 'A-pin-overhanging-window 12', 'A-pin-overhanging-window 32', 'A-pin-overhanging-window 33' ]);
	});

	it('splits a rational piece constant in u (or v) nowhere: the quintic side of a square stays one piece', function(){
		// a quintic of constant u with weights far from 1: its derivative's numerator cancels to round-off, which must not
		// be taken for extrema (each spurious root would add a piece, and grow the candidates and the GPU buffer)
		var rand = rng(435);
		for (var trial = 0; trial < 50; trial++) {
			var c = 0.1 + 0.7 * rand(), pts = [], ws = [];
			for (var i = 0; i <= 5; i++) { pts.push([c, i / 5]); ws.push(0.2 + 3 * rand()); }
			var vert = Make.rationalBezierCurve(pts, ws);
			// the square's right side is the quintic; the other sides are lines
			var sq = [ Make.rationalBezierCurve([[0, 0], [c, 0]]), vert, Make.rationalBezierCurve([[c, 1], [0, 1]]), Make.rationalBezierCurve([[0, 1], [0, 0]]) ];
			// (the quintic's end, a quotient by its weight, may miss the next side's start by a unit in the last place: a
			// closing piece of degree 1 is added there, so only the quintic's own pieces are counted)
			var quintics = function(I){ return Array.prototype.filter.call(I.pieceDegree, function(d){ return d == 5; }).length; };
			quintics(PointInFace.fromLoops([sq], 1e-12)).should.equal(1);
			// the same in v: a quintic of constant v as the top side
			var pts2 = pts.map(function(p){ return [1 - p[1], c]; });
			var sq2 = [ Make.rationalBezierCurve([[0, 0], [1, 0]]), Make.rationalBezierCurve([[1, 0], [1, c]]), Make.rationalBezierCurve(pts2, ws), Make.rationalBezierCurve([[0, c], [0, 0]]) ];
			quintics(PointInFace.fromLoops([sq2], 1e-12)).should.equal(1);
		}
	});

	it('answers a rectangle wholly inside, wholly outside or mixed as the points inside it do', function(){
		// a disc of radius 0.3 at (0.5, 0.5), four rational quadratic arcs; a rectangle is inside when its four corners and
		// its centre are within the disc by more than the rectangle's half-diagonal of slack, outside when beyond it
		var r = 0.3, s = Math.SQRT1_2, arcs = [];
		for (var q = 0; q < 4; q++) {
			var a0 = q * Math.PI / 2, a1 = a0 + Math.PI / 2, am = a0 + Math.PI / 4;
			arcs.push(Make.rationalBezierCurve([[0.5 + r * Math.cos(a0), 0.5 + r * Math.sin(a0)], [0.5 + r * Math.SQRT2 * Math.cos(am), 0.5 + r * Math.SQRT2 * Math.sin(am)], [0.5 + r * Math.cos(a1), 0.5 + r * Math.sin(a1)]], [1, s, 1]));
		}
		var I = PointInFace.fromLoops([arcs], 1e-12), rand = rng(253), wrong = 0, decided = 0;
		for (var k = 0; k < 2000; k++) {
			var u0 = rand(), v0 = rand(), w = 0.002 + 0.1 * rand(), h = 0.002 + 0.1 * rand();
			var st = PointInFace.region(I, u0, u0 + w, v0, v0 + h);
			// the rectangle's nearest and farthest distance from the centre
			var nu = Math.max(u0 - 0.5, 0, 0.5 - u0 - w), nv = Math.max(v0 - 0.5, 0, 0.5 - v0 - h);
			var fu = Math.max(Math.abs(u0 - 0.5), Math.abs(u0 + w - 0.5)), fv = Math.max(Math.abs(v0 - 0.5), Math.abs(v0 + h - 0.5));
			var near = Math.hypot(nu, nv), far = Math.hypot(fu, fv);
			if (st == 1) { decided++; if (!(far < r)) wrong++; }
			else if (st == 0) { decided++; if (!(near > r)) wrong++; }
		}
		wrong.should.equal(0);
		decided.should.be.above(500);
	});
});
