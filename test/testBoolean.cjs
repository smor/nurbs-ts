var should = require('should');
var made = require('./support/made.cjs');

var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var verb = lib.default;
var Sweep = lib.Sweep, Make = verb.eval.Make, Eval = verb.eval.Eval, Vec = verb.core.Vec;
var BrepSolid = lib.BrepSolid, BrepBoolean = lib.BrepBoolean, SurfaceIntersect = lib.SurfaceIntersect;

function line(a, b) { return Make.rationalBezierCurve([a, b]); }

// a cylinder of radius 10 along x and one of radius 6 along y, 1 above it, so they cross without tangency
function crossingRods(around) {
	var a = BrepSolid.cappedTube(Sweep.pipe(line([-30,0,0],[30,0,0]), 10).surface, [24, around]);
	var b = BrepSolid.cappedTube(Sweep.pipe(line([0,-30,1],[0,30,1]), 6).surface, [24, around]);
	return [a, b];
}

// volume common to both rods, by numerical integration: over the disc x^2 + (z-1)^2 < 36, the chord 2 sqrt(100 - z^2)
function exactCommonVolume() {
	var n = 1500, s = 0, h = 12 / n;
	for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
		var x = -6 + (i + 0.5) * h, z = -5 + (j + 0.5) * h;
		if (x * x + (z - 1) * (z - 1) < 36) s += 2 * Math.sqrt(100 - z * z);
	}
	return s * h * h;
}

var wasm;
before(async function(){
	var Module = (await import('manifold-3d')).default;
	wasm = await Module();
	wasm.setup();
});
function manifold(mesh) { return new wasm.Manifold(new wasm.Mesh(mesh.toManifoldMesh())); }

describe("verb.solid.SurfaceIntersect", function(){
	it('finds the two loops where a thin rod crosses a thick one, on both surfaces, across seams', function(){
		var rods = crossingRods(48);
		var fa = rods[0].faces[0], fb = rods[1].faces[0];
		var curves = SurfaceIntersect.surfaces(BrepSolid.domainOf(fa), BrepSolid.domainOf(fb), { divsA : [24, 48], divsB : [24, 48], step : 0.5 });
		curves.length.should.be.equal(2);
		curves.forEach(function(c){
			c.closed.should.be.true();
			c.points.length.should.be.greaterThan(40);
			for (var k = 0; k < c.points.length; k++) {
				Vec.dist(Eval.rationalSurfacePoint(fa.surface, c.uvA[k][0], c.uvA[k][1]), c.points[k]).should.be.lessThan(1e-8);
				Vec.dist(Eval.rationalSurfacePoint(fb.surface, c.uvB[k][0], c.uvB[k][1]), c.points[k]).should.be.lessThan(1e-8);
				// on the thin rod (radius 6, axis along y at z = 1)
				var p = c.points[k];
				Math.sqrt(p[0] * p[0] + (p[2] - 1) * (p[2] - 1)).should.be.approximately(6, 1e-2);
			}
			// each loop goes round the thin rod, so it crosses that rod's seam exactly once
			c.seamB.filter(function(m){ return m != 0; }).length.should.be.equal(1);
		});
	});

	it("ends a branch that runs into a side lying on the other surface where the two are tangent, on both, at any angle (#446)", function(){
		// a saddle z = v (u - 0.3) over the unit square, whose side v = 0 is the x axis, lying in the plane z = 0: it
		// meets the plane along that side and along the line u = 0.3, which reaches the side at (0.3, 0, 0), where the
		// saddle's normal is the plane's. Every point of the side is on the plane: Newton along it has nothing to converge
		// to, and turned (so that its system is singular only to rounding) it "converged" at u = 0.106 at 2.7 rad
		var NSD = verb.core.NurbsSurfaceData;
		var k = Vec.normalized([0.3, -0.5, 0.8]);
		[0, 0.3, 1.1, 2.7].forEach(function (angle) {
			// Rodrigues' rotation about k
			var R = function (p) {
				var c = Math.cos(angle), s = Math.sin(angle), x = Vec.cross(k, p), d = Vec.dot(k, p);
				return [0, 1, 2].map(function (i) { return p[i] * c + x[i] * s + k[i] * d * (1 - c); });
			};
			var net = function (rows) { return rows.map(function (r) { return r.map(function (q) { return R(q).concat([1]); }); }); };
			var saddle = new NSD(1, 1, [0, 0, 1, 1], [0, 0, 1, 1], net([[[0, 0, 0], [0, 1, -0.3]], [[1, 0, 0], [1, 1, 0.7]]]));
			var plane = new NSD(1, 1, [0, 0, 1, 1], [0, 0, 1, 1], net([[[-1, -1, 0], [-1, 2, 0]], [[2, -1, 0], [2, 2, 0]]]));
			// the branch along u = 0.3, traced from v = 0.6 down to v = 0.2, a step of 0.2 short of the side
			var vs = [0.6, 0.4, 0.2];
			var c = { points : vs.map(function (v) { return R([0.3, v, 0]); }), uvA : vs.map(function (v) { return [0.3, v]; }),
				uvB : vs.map(function (v) { return [1.3 / 3, (v + 1) / 3]; }), seamA : [0, 0, 0], seamB : [0, 0, 0], closed : false };
			var out = SurfaceIntersect.extendToEdges({ surface : saddle }, { surface : plane }, c, 0.3, 1e-10);
			var n = out.points.length, end = out.points[n - 1];
			n.should.equal(4);
			Vec.dist(end, R([0.3, 0, 0])).should.be.below(1e-12);
			out.uvA[n - 1][1].should.equal(0);
			Math.abs(out.uvA[n - 1][0] - 0.3).should.be.below(1e-12);
			Vec.dist(Eval.rationalSurfacePoint(plane, out.uvB[n - 1][0], out.uvB[n - 1][1]), end).should.be.below(1e-12);
			// the normals agree there: the saddle's derivative across the side has no part along the plane's normal
			var d = Eval.rationalSurfaceDerivatives(saddle, out.uvA[n - 1][0], 0, 1);
			Math.abs(Vec.dot(d[0][1], R([0, 0, 1])) / Vec.norm(d[0][1])).should.be.below(1e-12);
			// and the start, 0.4 from the side v = 1, beyond reach, stays where it was
			Vec.dist(out.points[0], R([0.3, 0.6, 0])).should.equal(0);
			// a branch that comes in at an angle: z = v (u - 0.3 + v) over u from 0.1 to 1 meets the plane along v = 0 and
			// along u = 0.3 - v, which reaches the side at (0.3, 0, 0), 0.212 from the branch's end at (0.15, 0.15), while
			// the side's corner (0.1, 0, 0) is only 0.158 from it: the side's crossing for that branch is the root alone,
			// not the corner as well
			var bent = new NSD(1, 2, [0, 0, 1, 1], [0, 0, 0, 1, 1, 1], net([[[0.1, 0, 0], [0.1, 0.5, -0.1], [0.1, 1, 0.8]], [[1, 0, 0], [1, 0.5, 0.35], [1, 1, 1.7]]]));
			var crossings = SurfaceIntersect.leavesSide(bent, false, 0, 0.05 / 0.9, plane, [1.15 / 3, 1.15 / 3], 1e-10);
			crossings.length.should.equal(1);
			Vec.dist(crossings[0].point, R([0.3, 0, 0])).should.be.below(1e-12);
			Math.abs(crossings[0].t - 0.2 / 0.9).should.be.below(1e-12);
			// and the branch running into that side ends there, ahead of it (#436 refuses Newton's crossing behind)
			var ws = [0.19, 0.17, 0.15];
			var b = { points : ws.map(function (v) { return R([0.3 - v, v, 0]); }), uvA : ws.map(function (v) { return [(0.2 - v) / 0.9, v]; }),
				uvB : ws.map(function (v) { return [(1.3 - v) / 3, (v + 1) / 3]; }), seamA : [0, 0, 0], seamB : [0, 0, 0], closed : false };
			var bout = SurfaceIntersect.extendToEdges({ surface : bent }, { surface : plane }, b, 0.3, 1e-10);
			var m = bout.points.length;
			Vec.dist(bout.points[m - 1], R([0.3, 0, 0])).should.be.below(1e-12);
			Math.abs(bout.uvA[m - 1][0] - 0.2 / 0.9).should.be.below(1e-12);
		});
	});

	it('splits a loop that crosses a seam into a piece from one side of the domain to the other', function(){
		var rods = crossingRods(48);
		var fa = rods[0].faces[0], fb = rods[1].faces[0];
		var c = SurfaceIntersect.surfaces(BrepSolid.domainOf(fa), BrepSolid.domainOf(fb), { step : 0.5 })[0];
		var pieces = BrepBoolean.facePieces(fb, c.uvB, c.seamB, c.points);
		pieces.length.should.be.equal(1);
		var p = pieces[0];
		p.closed.should.be.false();
		var v = p.uv.map(function(x){ return x[1]; });
		[v[0], v[v.length - 1]].sort().should.be.eql([0, 1]);
		Vec.dist(p.points[0], p.points[p.points.length - 1]).should.be.lessThan(1e-12);
	});
});

describe("verb.solid.BrepSolid", function(){
	it('orients the faces of a capped tube outward and tessellates it watertight', function(){
		var rod = crossingRods(48)[0];
		var m = rod.tessellate();
		m.checkClosedManifold().closedManifold.should.be.true();
		m.signedVolume().should.be.approximately(Math.PI * 100 * 60, Math.PI * 100 * 60 * 0.01);
	});
});

describe("verb.solid.BrepBoolean", function(){
	var rods = crossingRods(96);
	var exact = exactCommonVolume();
	var meshes = rods.map(function(r){ return r.tessellate(); });
	var cases = {
		union : [function(){ return BrepBoolean.union(rods); }, function(a, b){ return a.add(b); }, 0],
		intersection : [function(){ return BrepBoolean.intersection(rods); }, function(a, b){ return a.intersect(b); }, 0],
		difference : [function(){ return BrepBoolean.difference(rods[0], [rods[1]]); }, function(a, b){ return a.subtract(b); }, 1],
	};
	Object.keys(cases).forEach(function(name){
		it(name + ' of two rods is watertight and agrees with manifold-3d', function(){
			var r = cases[name][0]();
			r.report.manifold.closedManifold.should.be.true();
			r.report.manifold.genus.should.be.equal(cases[name][2]);
			r.report.intersectionCurves.should.be.equal(2);
			r.report.maxCurveError.should.be.lessThan(1e-8);
			// neighbouring regions agree on their sides: the same across own edges, opposite across a seam (#250)
			r.report.regionConflicts.should.be.equal(0);
			var m = manifold(r.mesh);
			m.status().should.be.equal('NoError');
			var ref = cases[name][1](manifold(meshes[0]), manifold(meshes[1]));
			m.volume().should.be.approximately(ref.volume(), ref.volume() * 2e-3);
			m.genus().should.be.equal(ref.genus());
		});
	});

	it('intersection of two rods matches the exact common volume', function(){
		var r = BrepBoolean.intersection(rods);
		r.report.volume.should.be.approximately(exact, exact * 3e-3);
	});

	it('inclusion-exclusion holds: |A| + |B| = |A u B| + |A n B|', function(){
		var u = BrepBoolean.union(rods).report.volume, i = BrepBoolean.intersection(rods).report.volume;
		(meshes[0].signedVolume() + meshes[1].signedVolume()).should.be.approximately(u + i, (u + i) * 1e-3);
	});

	it('returns trimmed faces with trim loops in their parameter domains', function(){
		var r = BrepBoolean.difference(rods[0], [rods[1]]);
		// the thick rod's wall keeps one region with two holes; the thin rod keeps the band through the hole
		var wall = r.faces.filter(function(f){ return f.solid == 0 && f.name == 'tube'; });
		wall.length.should.be.equal(1);
		wall[0].loops.length.should.be.greaterThan(2);
		var band = r.faces.filter(function(f){ return f.solid == 1; });
		band.length.should.be.equal(1);
		// it now bounds the hole, so it faces the other way
		band[0].reversed.should.not.equal(rods[1].faces[0].reversed);
		band[0].loops.forEach(function(l){ l.forEach(function(uv){
			uv[0].should.be.within(0, 1); uv[1].should.be.within(0, 1);
		}); });
	});

	it('evaluates any expression: (A - B) u (A n B) is A', function(){
		var r = BrepBoolean.evaluate(rods, function(f){ return (f[0] && !f[1]) || (f[0] && f[1]); });
		r.report.manifold.closedManifold.should.be.true();
		r.report.intersectionCurves.should.be.equal(2);
		r.report.volume.should.be.approximately(meshes[0].signedVolume(), 1e-4 * meshes[0].signedVolume());
	});
});

describe("verb.solid.BrepBoolean region graph (#250)", function(){
	// two primitives, B moved by (x, y, z) and turned about y, united
	var unite = function(a, b, move, turn){
		return new lib.Graph().evaluate({ version : 2, nodes : { a : a, b0 : b,
			bt : { type : 'transform/rotate', in : { of : '@b0', axis : 'y', degrees : turn } },
			b : { type : 'transform/move', in : { of : '@bt', x : move[0], y : move[1], z : move[2] } },
			u : { type : 'boolean/union', in : { a : '@a', b : '@b' } } }, outputs : { u : '@u' } });
	};
	var sphere = { type : 'primitive/sphere', in : { radius : 6 } };
	var torus = { type : 'primitive/torus', in : { major : 7, minor : 2.5, minor_z : 2.5 } };
	var capsule = { type : 'primitive/capsule', in : { radius : 3, length : 12 } };
	var box = { type : 'primitive/box', in : { width : 10, depth : 10, height : 10 } };
	var cylinder = { type : 'primitive/cylinder', in : { radius : 3, height : 20 } };
	[['a sphere through a torus\' tube', sphere, torus, [7, 0, 1], 0],
	 ['two capsules crossed at right angles', capsule, capsule, [0, 0, 6], 90],
	 ['a cylinder through a box', box, cylinder, [2, 1, -5], 30]].forEach(function(x){
		it(x[0] + ': seams link regions of one face, and every link keeps the rule: no conflict', function(){
			var r = unite(x[1], x[2], x[3], x[4]).result;
			r.report.manifold.closedManifold.should.be.true();
			r.report.intersectionCurves.should.be.above(0);
			// a closed seam splits a face of each solid: one seam link on each solid at least (a seam crossing an edge
			// of a solid is pieces of several branches, still one link where its two sides are one region each)
			r.report.regionLinks.seam.should.be.aboveOrEqual(2);
			r.report.regionConflicts.should.be.equal(0);
		});
	});
	it('a box\'s faces meet at own edges: own links join regions of different faces', function(){
		var r = unite(box, cylinder, [2, 1, -5], 30).result;
		// the box's twelve edges, each between two of its faces (the cylinder's caps meet its side at two more)
		r.report.regionLinks.own.should.be.aboveOrEqual(12);
	});
	it('flags a flipped region: across a seam with j the sides of j differ, across an own edge they agree', function(){
		var g = new lib.RegionGraph();
		g.nodes = [0, 1, 2].map(function(f){ return { solid : 0, face : f, triangles : [0] }; });
		g.links = [{ a : 0, b : 1, kind : 'seam', other : 1, edges : 4 }, { a : 1, b : 2, kind : 'own', other : -1, edges : 3 }];
		var sides = [[false, true], [false, false], [false, false]];
		var at = function(n){ return sides[n]; };
		g.conflicts(at, 2).length.should.equal(0);
		// region 1 flipped: both its links break the rule, about solid 1
		sides[1] = [false, true];
		g.conflicts(at, 2).should.eql([{ link : 0, solid : 1 }, { link : 1, solid : 1 }]);
		// a region not classified checks nothing; the side of its own solid is never checked
		g.conflicts(function(n){ return n == 1 ? null : sides[n]; }, 2).length.should.equal(0);
		sides[1] = [true, false];
		g.conflicts(at, 2).length.should.equal(0);
	});

	it("two boxes flush on a third's top face: one seam with each, and the line between them carries no rule", function(){
		// A = [0,10]^3; B and C stand on A's top face, flush at x = 5. The two branches along x = 5 (A's top with B's
		// side and with C's) are one cut of A's top: the footprints on either side of it flip with respect to both B
		// and C, so the cut is mixed, and the exact results report no conflict
		var RG = lib.RegionGraph, build = RG.build, g = null;
		RG.build = function(){ g = build.apply(this, arguments); return g; };
		try {
			var solids = [BrepSolid.box([0,0,0],[10,10,10]), BrepSolid.box([2,2,5],[5,8,15]), BrepSolid.box([5,2,5],[8,8,15])];
			[ [function(x){ return x[0] || x[1] || x[2]; }, 1180], [function(x){ return x[0] && !x[1] && !x[2]; }, 820] ].forEach(function(c){
				var r = BrepBoolean.evaluate(solids, c[0]);
				r.report.manifold.closedManifold.should.be.true();
				r.report.volume.should.be.approximately(c[1], 1e-6);
				r.report.regionConflicts.should.equal(0);
				var top = g.links.filter(function(l){ var a = g.nodes[l.a], b = g.nodes[l.b]; return a.solid == 0 && b.solid == 0 && a.face == b.face && l.kind != "own"; });
				top.map(function(l){ return l.kind + ":" + l.other; }).sort().should.eql(["mixed:-1", "seam:1", "seam:2"]);
			});
		} finally { RG.build = build; }
	});
});

describe("verb.solid.BrepBoolean degenerate configurations", function(){
	// faces that coincide, sides that lie on faces, edges and vertices that touch: each comes out a closed manifold
	// with the exact volume (to the tessellation, for curved faces). Near-tangent and tangent pairs are not here yet.
	var P = Math.PI;
	function B(a, b) { return BrepSolid.box(a, b, 12); }
	function C(a, b, r) { return BrepSolid.cappedTube(Sweep.pipe(line(a, b), r).surface, [24, 96]); }
	var cases = [
		['two boxes sharing a face', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), B([10,0,0],[20,10,10])]); }, 2000],
		['offset boxes, coplanar tops and bottoms (union)', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), B([5,5,0],[15,15,10])]); }, 1750],
		['offset boxes, coplanar tops and bottoms (difference)', function(){ return BrepBoolean.difference(B([0,0,0],[10,10,10]), [B([5,5,0],[15,15,10])]); }, 750],
		['a slot flush with top and bottom', function(){ return BrepBoolean.difference(B([0,0,0],[10,10,10]), [B([3,-1,0],[7,11,10])]); }, 600],
		['a pocket flush with the top', function(){ return BrepBoolean.difference(B([0,0,0],[10,10,10]), [B([3,3,5],[7,7,10])]); }, 920],
		['a notch with three flush faces', function(){ return BrepBoolean.difference(B([0,0,0],[10,10,10]), [B([5,5,5],[10,10,10])]); }, 875],
		['a box on a box, an edge on a face', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), B([2,2,10],[8,8,14])]); }, 1144],
		['a box on a box, partly over the edge', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), B([5,5,10],[15,15,20])]); }, 2000],
		['a box flush with a corner, its edges on the faces', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), B([5,5,5],[10,10,15])]); }, 1125],
		['equal boxes (union)', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), B([0,0,0],[10,10,10])]); }, 1000],
		['equal boxes (intersection)', function(){ return BrepBoolean.intersection([B([0,0,0],[10,10,10]), B([0,0,0],[10,10,10])]); }, 1000],
		['boxes touching at a vertex', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), B([10,10,10],[20,20,20])]); }, 2000],
		['a bore through a box\'s corner', function(){ return BrepBoolean.difference(B([0,0,0],[10,10,10]), [C([10,10,-5],[10,10,15],3)]); }, 1000 - P * 9 * 10 / 4],
		['a bore whose axis is a box\'s edge', function(){ return BrepBoolean.difference(B([0,0,0],[10,10,10]), [C([10,5,-5],[10,5,15],3)]); }, 1000 - P * 9 * 10 / 2],
		['a blind bore flush with the top', function(){ return BrepBoolean.difference(B([0,0,0],[10,10,10]), [C([5,5,3],[5,5,10],2)]); }, 1000 - P * 4 * 7],
		['a boss standing on a face', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), C([5,5,10],[5,5,15],3)]); }, 1000 + P * 9 * 5],
		['a boss and a coaxial bore through both (three solids)', function(){ return BrepBoolean.evaluate([B([0,0,0],[10,10,10]), C([5,5,10],[5,5,15],3), C([5,5,-1],[5,5,16],1.4)], function(f){ return (f[0] || f[1]) && !f[2]; }); }, 1000 + P * 9 * 5 - P * 1.96 * 15],
		['stacked cylinders', function(){ return BrepBoolean.union([C([0,0,0],[0,0,10],3), C([0,0,10],[0,0,20],3)]); }, P * 9 * 20],
		['stacked cylinders of two radii', function(){ return BrepBoolean.union([C([0,0,0],[0,0,10],3), C([0,0,10],[0,0,20],2)]); }, P * 9 * 10 + P * 4 * 10],
		['a counterbore flush with a cylinder\'s end', function(){ return BrepBoolean.difference(C([0,0,0],[0,0,10],5), [C([0,0,5],[0,0,10],2)]); }, P * 25 * 10 - P * 4 * 5],
		// the meshes' intersection breaks up where both put vertices on the branch: traced again from the pieces
		['a bore at half a coaxial cap\'s radius', function(){ return BrepBoolean.difference(C([5,5,10],[5,5,15],3), [C([5,5,-1],[5,5,16],1.5)]); }, P * (9 - 2.25) * 5],
		['a boss and a coaxial bore at half its radius (three solids)', function(){ return BrepBoolean.evaluate([B([0,0,0],[10,10,10]), C([5,5,10],[5,5,15],3), C([5,5,-1],[5,5,16],1.5)], function(f){ return (f[0] || f[1]) && !f[2]; }); }, 1000 + P * 9 * 5 - P * 2.25 * 15],
		// a box's edges lying on a cylinder's caps over a stretch only, where the cylinder pokes out of the box
		['a cylinder flush with a box\'s top and bottom, wider than it', function(){ return BrepBoolean.union([B([0,0,0],[10,10,10]), C([5,5,0],[5,5,10],6)]); }, 1000 + 10 * (P * 36 - (P * 36 - 4 * 18 * (2 * Math.acos(5 / 6) - Math.sin(2 * Math.acos(5 / 6)))))]
	];
	cases.forEach(function(c){
		it(c[0], function(){
			var r = c[1]();
			r.report.manifold.closedManifold.should.be.true();
			r.report.volume.should.be.approximately(c[2], 2e-3 * c[2]);
		});
	});
	it('a cylinder lying on a box\'s face touches it along a line: no branch, the volume of both, not a manifold', function(){
		var r = BrepBoolean.union([B([0,0,0],[10,10,10]), C([5,13,-5],[5,13,15],3)]);
		r.report.tangentContacts.should.be.above(0);
		r.report.intersectionCurves.should.be.equal(0);
		r.report.volume.should.be.approximately(1000 + P * 9 * 20, 2e-3 * (1000 + P * 9 * 20));
		r.report.manifold.closedManifold.should.be.false();
	});
	it('a disc lying flat on a cylinder, its centre on the line where they touch: no crossing branch (#232)', function(){
		// the disc's centre is a degenerate point of its surface (dS/du vanishes): its normal is the limit from inside,
		// not rounding noise, so the contact is seen as tangent all along, whatever way the disc's seam points
		var R = 12, r = 2.5, cyl = Make.cylindricalSurface([0,0,1], [-1,0,0], [0,0,-5], 10, R);
		[0, 45, 137.77].forEach(function (degrees) {
			var t = degrees * Math.PI / 180;
			var disc = Make.revolvedSurface(line([R,0,0], [R, r * Math.sin(t), r * Math.cos(t)]), [R,0,0], [1,0,0], 2 * Math.PI);
			var res = SurfaceIntersect.analyze({ surface : cyl }, { surface : disc });
			res.curves.length.should.equal(0);
			// the tangent branches found (there may be none: a contact need not be found, a crossing must) run on the line x = R, y = 0 of contact: across a tangency a point refined to 1e-9
			// on both surfaces can slide sideways by up to sqrt(2 R 1e-9)
			var side = Math.sqrt(2 * R * 1e-9);
			res.tangent.forEach(function (c) { c.points.forEach(function (p) { Math.abs(p[0] - R).should.be.below(1e-9); Math.abs(p[1]).should.be.below(side); }); });
		});
	});
	it('a disc lying on a cylinder, its seam turned every 15° about its centre on the line of contact: no seam crossing placed at the centre, no crossing branch (#235)', function(){
		// a branch through a disc's centre jumps its angle by half a turn: at the centre (a pole) that angle means
		// nothing, and no crossing of the disc's seam is placed there (on main, 90° threw and 0° crossed)
		var R = 12, r = 2.5, cyl = Make.cylindricalSurface([0,0,1], [-1,0,0], [0,0,-5], 10, R);
		for (var degrees = 0; degrees <= 180; degrees += 15) {
			var t = degrees * Math.PI / 180;
			var disc = Make.revolvedSurface(line([R,0,0], [R, r * Math.sin(t), r * Math.cos(t)]), [R,0,0], [1,0,0], 2 * Math.PI);
			var res = SurfaceIntersect.analyze({ surface : cyl }, { surface : disc });
			res.curves.length.should.equal(0);
		}
	});
	it('notches across a disc\'s rim, on its seam and off it, and a bored crank pin on the seam\'s line (#95) @slow', function(){
		var cyl = function (r, h) { return { type : 'primitive/cylinder', in : { radius : r, height : h } }; };
		var mv = function (of, x, y, z) { return { type : 'transform/move', in : { of : '@' + of, x : x, y : y, z : z } }; };
		var build = function (nodes) {
			var r = new lib.Graph().evaluate({ version : 2, meta : { name : 'seams' }, nodes : nodes, outputs : { s : '@u' } }, { output : 's', mesh : 'print' });
			made(r.verdict, (r.verdict.reasons || []).join('; '));
			r.result.report.manifold.closedManifold.should.be.true();
			r.export.mesh.checkClosedManifold().closedManifold.should.be.true();
			return r.result.report.volume;
		};
		// the area a circle of radius r at distance d from the centre of a disc of radius R shares with it
		var lens = function (R, r, d) {
			return r * r * Math.acos((d * d + r * r - R * R) / (2 * d * r)) + R * R * Math.acos((d * d + R * R - r * r) / (2 * d * R))
				- 0.5 * Math.sqrt((-d + r + R) * (d + r - R) * (d - r + R) * (d + r + R));
		};
		// a disc of radius 20 less a pin of radius 1 straddling its rim: on its seam (+x), just off it, and a quarter turn
		// away (the disc's chords: within 1e-3)
		[[19.8, 0], [19.796, 0.383], [19.8, 1.5], [0, 19.8]].forEach(function (c) {
			build({ d : cyl(20, 3), n : cyl(1, 5), m : mv('n', c[0], c[1], -1), u : { type : 'boolean/difference', in : { from : '@d', minus : '@m' } } })
				.should.be.approximately(P * 400 * 3 - 3 * lens(20, 1, Math.hypot(c[0], c[1])), 1e-3 * 3770);
		});
		// a bored disc with a bored crank pin standing on it at angle 0
		build({ d : cyl(30, 6), b : cyl(2.5, 8), bm : mv('b', 0, 0, -1), db : { type : 'boolean/difference', in : { from : '@d', minus : '@bm' } },
			p : cyl(3, 7), pm : mv('p', 20, 0, 6), h : cyl(1.4, 9), hm : mv('h', 20, 0, 5), ph : { type : 'boolean/difference', in : { from : '@pm', minus : '@hm' } },
			u : { type : 'boolean/union', in : { a : '@db', b : '@ph' } } })
			.should.be.approximately(P * (900 - 6.25) * 6 + P * (9 - 1.96) * 7, 1e-3 * 17000);
	});
	it('a countersink whose cone meets its hole in the plate\'s top plane: three branches on one circle (#92)', function(){
		// the cone (radius 5.5 at z = -1, 45 degrees) meets the hole (radius 1.5) at z = 3, the plate's top; and 0.2 below
		var doc = function (r) { return { version : 2, meta : { name : 'countersink' }, nodes : {
			plate : { type : 'primitive/box', in : { width : 30, depth : 30, height : 3 } },
			cS : { type : 'primitive/cone', in : { radius : r, height : r - 1.2, top_radius : 1.2 } }, c : { type : 'transform/move', in : { of : '@cS', x : 0, y : 0, z : -1 } },
			hS : { type : 'primitive/cylinder', in : { radius : 1.5, height : 5 } }, h : { type : 'transform/move', in : { of : '@hS', x : 0, y : 0, z : 0.5 } },
			cut : { type : 'boolean/union', in : { a : '@c', b : '@h' } }, t : { type : 'boolean/difference', in : { from : '@plate', minus : '@cut' } } },
			outputs : { t : '@t' } }; };
		[[5.5, 0], [5.3, 0.2]].forEach(function (x) {
			var r = new lib.Graph().evaluate(doc(x[0]), { output : 't', mesh : 'print' });
			made(r.verdict);
			r.result.report.manifold.closedManifold.should.be.true();
			r.export.mesh.checkClosedManifold().closedManifold.should.be.true();
			// the plate less the frustum of the cone within it, and the hole above where they meet
			var R = x[0] - 1, top = 3 - x[1], rt = R - top;
			var cone = P * top / 3 * (R * R + R * rt + rt * rt) + P * 2.25 * x[1];
			r.result.report.volume.should.be.approximately(2700 - cone, 2e-3 * 2700);
		});
	});
	it('unites a cube with a copy turned about its corner, at any angle: closed, a quarter of the turned one inside (#239) @slow', function(){
		// the copy is turned about z and centred on the first cube's corner: whatever the angle, a quarter of it lies
		// inside, so the union is 2000 - 250. Its top lands at 9.999999999999998, not 10: the two tops lie on each other
		// to rounding. At 42.5, 47.5 and 137.77 a turned cube's corner sat on the other's side; at the others the tops
		// were not paired and the union stayed open
		var doc = function (degrees, swap) { return { version : 2, nodes : {
			a : { type : 'primitive/box', in : { width : 10, depth : 10, height : 10 } },
			b : { type : 'primitive/box', in : { width : 10, depth : 10, height : 10 } },
			t : { type : 'transform/rotate', in : { of : '@b', axis : 'z', degrees : degrees } },
			m : { type : 'transform/move', in : { of : '@t', x : 5, y : 5, z : 0 } },
			u : { type : 'boolean/union', in : swap ? { a : '@m', b : '@a' } : { a : '@a', b : '@m' } } },
			outputs : { u : '@u' } }; };
		[42.5, 47.5, 95, 105, 137.77, 145, 212.5, 265].forEach(function (degrees) {
			[false, true].forEach(function (swap) {
				var r = new lib.Graph().evaluate(doc(degrees, swap), { mesh : 'print' });
				r.verdict.kind.should.not.equal('visual');
				r.result.mesh.checkClosedManifold().closedManifold.should.be.true();
				r.export.mesh.checkClosedManifold().closedManifold.should.be.true();
				r.result.mesh.signedVolume().should.be.approximately(1750, 1e-6);
				r.export.mesh.signedVolume().should.be.approximately(1750, 1e-6);
			});
		});
	});
	it('equal cylinders whose axes meet: the four branches end on the two points of tangency, exactly the same points (#240)', function(){
		// a cylinder of radius 3 along z and one along the turned x axis: two ellipses that cross where the surfaces are
		// tangent, at (-3 sin d, 3 cos d, 0) and its opposite. The tracer used to turn back at each step past that point
		// (the normals' cross product changes sign there), and the branches crossed each other without a shared vertex
		[0, 10, 12.5, 27.432, 45, 90.001, 137.77].forEach(function (d) {
			var r = d * Math.PI / 180, ax = [Math.cos(r), Math.sin(r), 0];
			var A = Make.cylindricalSurface([0, 0, 1], [1, 0, 0], [0, 0, -15], 30, 3);
			var B = Make.cylindricalSurface(ax, [0, 0, 1], Vec.mul(-15, ax), 30, 3);
			var res = SurfaceIntersect.analyze({ surface : A, periodic : [true, false] }, { surface : B, periodic : [true, false] });
			var tangency = [[-3 * Math.sin(r), 3 * Math.cos(r), 0], [3 * Math.sin(r), -3 * Math.cos(r), 0]];
			var ends = {};
			res.curves.forEach(function (c) {
				c.points.forEach(function (p) {
					// on both cylinders
					Math.abs(Math.hypot(p[0], p[1]) - 3).should.be.below(1e-8);
					var t = Vec.dot(p, ax);
					Math.abs(Vec.norm(Vec.sub(p, Vec.mul(t, ax))) - 3).should.be.below(1e-8);
				});
				if (!c.closed) [c.points[0], c.points[c.points.length - 1]].forEach(function (p) { ends[p.join(',')] = (ends[p.join(',')] || 0) + 1; });
			});
			tangency.forEach(function (q) {
				// four branch ends at one point, bit for bit, within 1e-9 of the point of tangency
				var at = Object.keys(ends).filter(function (k) { return Vec.dist(k.split(',').map(Number), q) < 1e-9; });
				at.length.should.equal(1, d + ': one point at ' + q);
				ends[at[0]].should.equal(4, d + ': four ends at ' + q);
			});
		});
	});
	it('unites two equal cylinders whose axes meet at any turn: closed, genus 0, volume 2 pi r^2 L - 16 r^3 / 3 (#240) @slow', function(){
		// (twelve unions with their print meshes: about 18 s here, past the suite's 20 s on CI)
		this.timeout(budget(120000));
		// the turned one stays at right angles to the other, so the common part is the Steinmetz solid at every turn
		var doc = function (d, swap) { return { version : 2, nodes : {
			a : { type : 'primitive/cylinder', in : { radius : 3, height : 30 } }, a0 : { type : 'transform/move', in : { of : '@a', x : 0, y : 0, z : -15 } },
			b : { type : 'primitive/cylinder', in : { radius : 3, height : 30 } }, b0 : { type : 'transform/move', in : { of : '@b', x : 0, y : 0, z : -15 } },
			by : { type : 'transform/rotate', in : { of : '@b0', axis : 'y', degrees : 90 } }, bz : { type : 'transform/rotate', in : { of : '@by', axis : 'z', degrees : d } },
			u : { type : 'boolean/union', in : swap ? { a : '@bz', b : '@a0' } : { a : '@a0', b : '@bz' } } }, outputs : { u : '@u' } }; };
		var exact = 2 * Math.PI * 9 * 30 - 16 / 3 * 27;
		[0, 10, 45, 90, 135, 12.5].forEach(function (d) {
			[false, true].forEach(function (swap) {
				var r = new lib.Graph().evaluate(doc(d, swap), { mesh : 'print' });
				r.verdict.kind.should.not.equal('visual');
				r.result.report.manifold.closedManifold.should.be.true();
				r.result.report.manifold.genus.should.equal(0);
				r.export.mesh.checkClosedManifold().closedManifold.should.be.true();
				// the meshes' chords lose a little of the round
				Math.abs(r.result.mesh.signedVolume() / exact - 1).should.be.below(1e-3);
				Math.abs(r.export.mesh.signedVolume() / exact - 1).should.be.below(5e-3);
			});
		});
	});
	it('a slab turned at random through a box: union, common part and both differences closed, their volumes adding up exactly (#250)', function(){
		// found by the fuzz test (scripts/fuzz-booleans.mjs, seed 1, case 9): the slab's side cuts 0.9 mm off a corner
		// of the box's bottom, shorter than a tracing step (1.2 mm). The branch was found where the box's edge crosses
		// the slab's side, but the first step left the bottom face and the trace gave up, so the bottom kept the corner
		var doc = function (op) {
			var nodes = {
				a : { type : 'primitive/box', in : { width : 10, depth : 10, height : 10 } }, A : { type : 'transform/move', in : { of : '@a', x : 0, y : 0, z : -5 } },
				b : { type : 'primitive/box', in : { width : 16, depth : 12, height : 4 } }, b0 : { type : 'transform/move', in : { of : '@b', x : 0, y : 0, z : -2 } },
				t1 : { type : 'transform/rotate', in : { of : '@b0', axis : 'z', degrees : 118.698 } },
				t2 : { type : 'transform/rotate', in : { of : '@t1', axis : 'x', degrees : 259.443 } },
				t3 : { type : 'transform/rotate', in : { of : '@t2', axis : 'z', degrees : 311.547 } },
				B : { type : 'transform/move', in : { of : '@t3', x : -4.061, y : -2.494, z : 3.698 } },
			};
			nodes.r = op == 'a-b' ? { type : 'boolean/difference', in : { from : '@A', minus : '@B' } }
				: op == 'b-a' ? { type : 'boolean/difference', in : { from : '@B', minus : '@A' } }
				: { type : 'boolean/' + op, in : { a : '@A', b : '@B' } };
			return { version : 2, nodes : nodes, outputs : { r : '@r' } };
		};
		var V = {};
		['union', 'intersection', 'a-b', 'b-a'].forEach(function (op) {
			var g = new lib.Graph(), r = g.evaluate(doc(op), { mesh : 'print' });
			r.verdict.kind.should.not.equal('visual', op);
			r.result.mesh.checkClosedManifold().closedManifold.should.be.true();
			r.export.mesh.checkClosedManifold().closedManifold.should.be.true();
			V[op] = g.massProperties(r).volume;
		});
		// the box holds 1000 mm3 and the slab 768: on flat faces the exact volumes add up to rounding
		Math.abs(V.union + V.intersection - 1768).should.be.below(1e-9 * 1768);
		Math.abs(V['a-b'] - (1000 - V.intersection)).should.be.below(1e-9 * 1768);
		Math.abs(V['b-a'] - (768 - V.intersection)).should.be.below(1e-9 * 1768);
		V.intersection.should.be.above(100);
	});
	it('equal boxes (difference) leave nothing', function(){
		var r = BrepBoolean.difference(B([0,0,0],[10,10,10]), [B([0,0,0],[10,10,10])]);
		r.mesh.triangles.length.should.be.equal(0);
	});
});

describe("verb.solid.BrepBoolean fillets across a seam", function(){
	// a contact curve on the bore's tube ends a rounding error off its seam (v = 1e-15 instead of 0): that end must
	// still close the cut, or a sliver triangle bridges it and the tube merges with the fillet's strip and is dropped
	[2.5, 3, 4, 4.5].forEach(function(radius){
		it('keeps the bore of radius ' + radius + ' when its rims are rounded', function(){
			var box = BrepSolid.box([0,0,0],[40,28,20], 12);
			var bore = BrepSolid.cappedTube(Sweep.pipe(line([8,14,-5],[8,14,25]), radius).surface, [24, 96]);
			var r = BrepBoolean.difference(box, [bore], {fillet: 1});
			r.report.manifold.closedManifold.should.be.true();
			r.faces.map(function(f){ return f.name; }).filter(function(n){ return n == 'tube'; }).length.should.be.equal(1);
		});
	});
});

describe("verb.solid.BrepBoolean across face edges", function(){
	// the thin rod crosses the end of the thick one, so every intersection branch runs from the thick rod's wall
	// onto its end cap
	var a = BrepSolid.cappedTube(Sweep.pipe(line([-30,0,0],[30,0,0]), 10).surface, [24, 64]);
	var b = BrepSolid.cappedTube(Sweep.pipe(line([28,-30,1],[28,30,1]), 6).surface, [24, 64]);
	var ma = a.tessellate(), mb = b.tessellate();
	var cases = {
		union : [function(){ return BrepBoolean.union([a, b]); }, function(x, y){ return x.add(y); }],
		intersection : [function(){ return BrepBoolean.intersection([a, b]); }, function(x, y){ return x.intersect(y); }],
		difference : [function(){ return BrepBoolean.difference(a, [b]); }, function(x, y){ return x.subtract(y); }],
	};
	Object.keys(cases).forEach(function(name){
		it(name + ' is watertight when branches cross the edge between wall and cap', function(){
			var r = cases[name][0]();
			r.report.manifold.closedManifold.should.be.true();
			r.curves.filter(function(e){ return !e.curve.closed; }).length.should.be.equal(4);
			// branches that meet at the edge share their end point exactly
			var ends = [];
			r.curves.forEach(function(e){ ends.push(e.curve.points[0], e.curve.points[e.curve.points.length - 1]); });
			ends.forEach(function(p){ ends.filter(function(q){ return q === p; }).length.should.be.equal(2); });
			var m = manifold(r.mesh);
			m.status().should.be.equal('NoError');
			var ref = cases[name][1](manifold(ma), manifold(mb));
			m.volume().should.be.approximately(ref.volume(), ref.volume() * 2e-3);
		});
	});
});

describe("verb.recipes.BooleanObjectsRecipe", function(){
	this.timeout(budget(60000));

	it('mug: (body + handle) - cavity is a genus 1 solid accepted by manifold-3d', function(){
		var o = lib.BooleanObjectsRecipe.mug({ divsU : 32, divsV : 128 });
		o.result.report.manifold.closedManifold.should.be.true();
		o.result.report.manifold.genus.should.be.equal(1);
		o.result.report.intersectionCurves.should.be.equal(5);
		var m = manifold(o.result.mesh);
		m.status().should.be.equal('NoError');
		m.genus().should.be.equal(1);
		var ref = manifold(o.body.tessellate()).add(manifold(o.handle.tessellate())).subtract(manifold(o.cavity.tessellate()));
		m.volume().should.be.approximately(ref.volume(), ref.volume() * 1e-3);
	});

	function folds(k) {
		return lib.FreeformVesselRecipe.DEFAULT_HARMONICS.map(function(h){
			return { frequency : h.frequency, amplitude : [h.amplitude[0] * k, h.amplitude[1] * k], phase : h.phase }; });
	}
	function closedWithoutCrossings(r) {
		r.report.manifold.closedManifold.should.be.true();
		r.mesh.selfIntersections().pairs.should.be.equal(0);
	}

	it('mug: a short mug with a long handle keeps the handle legs apart, and its joint fillets clear of each other @slow', function(){
		this.timeout(budget(120000));
		var base = { height : 80, radius : [48, 62], harmonics : folds(0.5), wallThickness : 3.1, handleRadius : 5.2, handleReach : 48,
		             handleHeights : [0.41, 0.68], offsetTolerance : 0.02, divsU : 48, divsV : 192 };
		// a fillet that fits as asked (this one also met a flat sliver in the wall's mesh, on three collinear nodes)
		var small = lib.BooleanObjectsRecipe.mug(Object.assign({ fillet : 1 }, base)).result;
		closedWithoutCrossings(small);
		small.report.filletsReduced.should.be.equal(0);
		// fillets whose contact curves would cross on the wall between the legs are made smaller, not left to clash
		var big = lib.BooleanObjectsRecipe.mug(Object.assign({ fillet : 2.5 }, base)).result;
		closedWithoutCrossings(big);
		big.report.filletsReduced.should.be.equal(2);
		big.report.filletsFailed.should.be.equal(0);
		big.report.manifold.genus.should.be.equal(1);
		// still buildable, and the verdict says the fillets were made smaller
		var v = lib.Model.verdict(big);
		made(v);
		v.notes.some(function(n){ return /2 fillet\(s\) made smaller/.test(n); }).should.be.true();
		lib.Model.verdict(small).notes.some(function(n){ return /made smaller/.test(n); }).should.be.false();
	});

	it('rim notches on folded and narrowing walls: each notch arc is one branch, from rim to rim @slow', function(){
		this.timeout(budget(120000));
		// a deep fold under the notch (the meshes cross at a grazing angle, and their intersection doubled back)
		var a = lib.BooleanObjectsRecipe.pierced({ height : 172, radius : [55, 75], harmonics : folds(1.4), wallThickness : 4.7,
			holes : 0, notches : 1, notchRadius : 8, notchPhase : 0.05, divsU : 48, divsV : 192 });
		// a narrow notch on a wide wall (its ends on the rim are closer than a mesh edge, and it was taken for a loop)
		var b = lib.BooleanObjectsRecipe.pierced({ height : 155, radius : [82, 79], harmonics : folds(0.15), wallThickness : 4.4,
			holes : 0, notches : 1, notchRadius : 4.5, notchPhase : 0.05, divsU : 48, divsV : 192 });
		// a vessel narrowing to its rim (the notch tool used to start inside the wall)
		var c = lib.BooleanObjectsRecipe.pierced({ height : 127, radius : [80, 51], harmonics : folds(0.8), wallThickness : 2.9,
			holes : 0, notches : 1, notchRadius : 3.5, notchPhase : 0.3, divsU : 48, divsV : 192 });
		[a, b, c].forEach(function(o){
			closedWithoutCrossings(o.result);
			o.result.report.manifold.genus.should.be.equal(0);
			var arcs = o.result.curves.filter(function(x){ return x.solids[0] == 0 && x.solids[1] == 2 && x.faces[0] == 0; });
			arcs.length.should.be.equal(1);
			arcs[0].curve.closed.should.be.false();
		});
	});

	it('rim notches: three faces meet at triple points, and the result is still watertight @slow', function(){
		var o = lib.BooleanObjectsRecipe.pierced({ holes : 0, notches : 3, divsU : 48, divsV : 192 });
		o.result.report.manifold.closedManifold.should.be.true();
		o.result.report.manifold.genus.should.be.equal(0);
		var m = manifold(o.result.mesh);
		m.status().should.be.equal('NoError');
		var tess = [o.body, o.cavity].concat(o.tools).map(function(s){ return manifold(s.tessellate()); });
		var ref = tess.slice(1).reduce(function(x, y){ return x.subtract(y); }, tess[0]);
		m.volume().should.be.approximately(ref.volume(), ref.volume() * 1e-3);
	});

	it('rim notches at a coarse resolution: a triple point on a coarse branch still joins it (watertight) @slow', function(){
		[0.5, 0.45].forEach(function(phase){
			var o = lib.BooleanObjectsRecipe.pierced({ holes : 0, notches : 3, notchPhase : phase, divsU : 24, divsV : 96, offsetTolerance : 0.08 });
			o.result.report.manifold.closedManifold.should.be.true();
			o.result.report.manifold.genus.should.be.equal(0);
		});
		var f = lib.BooleanObjectsRecipe.pierced({ notches : 9, fillet : 0.8, divsU : 24, divsV : 96, offsetTolerance : 0.08 });
		f.result.report.manifold.closedManifold.should.be.true();
		// 18 holes (two closed edges each) and 9 notches (four edges each, meeting at mitred corners)
		f.result.report.fillets.should.be.equal(72);
		f.result.report.filletsSkipped.should.be.equal(0);
	});

	it('rounds the edges of rim notches through their corners, mitred where two fillets meet a sharp edge @slow', function(){
		var base = { holes : 0, rows : 0, notches : 3, divsU : 24, divsV : 96, offsetTolerance : 0.08 };
		var sharp = lib.BooleanObjectsRecipe.pierced(base).result;
		[0.5, 1, 1.2].forEach(function(r){
			var o = lib.BooleanObjectsRecipe.pierced(Object.assign({ fillet : r }, base));
			var rep = o.result.report;
			rep.manifold.closedManifold.should.be.true();
			rep.manifold.genus.should.be.equal(0);
			rep.fillets.should.be.equal(12);
			rep.filletsSkipped.should.be.equal(0);
			// rounding convex edges takes material away: about r^2 (1 - pi/4) per unit of edge length
			var lost = sharp.report.volume - rep.volume;
			lost.should.be.above(0);
			lost.should.be.below(12 * 30 * r * r * (1 - Math.PI / 4));
			var m = manifold(o.result.mesh);
			m.status().should.be.equal('NoError');
			// open blends are trimmed: no fillet face reaches beyond its notch
			o.result.fillets.forEach(function(f){ f.blend.closed.should.be.false(); });
		});
	});

	it('rounds the rim too: where three fillets of one radius meet, a ball corner (a spherical triangle) joins them', function(){
		var o = lib.BooleanObjectsRecipe.pierced({ holes : 0, rows : 0, notches : 3, fillet : 1, rimFillet : 1, divsU : 24, divsV : 96, offsetTolerance : 0.08 });
		var rep = o.result.report;
		rep.manifold.closedManifold.should.be.true();
		rep.manifold.genus.should.be.equal(0);
		// 12 notch edges and the rim's 3 runs between the notches; every notch has two inner corners
		rep.fillets.should.be.equal(15);
		rep.filletsFailed.should.be.equal(0);
		rep.filletsSkipped.should.be.equal(0);
		var corners = o.result.faces.map(function(f, i){ return f.name == 'fillet corner' ? i : -1; }).filter(function(i){ return i >= 0; });
		corners.length.should.be.equal(6);
		// each corner lies on its ball, which touches all three faces: every vertex at the radius from its centre
		o.result.corners.length.should.be.equal(6);
		o.result.corners.forEach(function(c){
			c.kind.should.be.equal('ball');
			c.radius.should.be.approximately(1, 1e-9);
			var n = 0;
			o.result.mesh.triangles.forEach(function(t, k){
				if (o.result.faceOf[k] != c.face) return;
				n++;
				t.forEach(function(v){ lib.Vec.dist(o.result.mesh.vertices[v], c.centre).should.be.approximately(1, 1e-6); });
			});
			n.should.be.above(3);
		});
		manifold(o.result.mesh).status().should.be.equal('NoError');
	});

	it('where three fillets of different radii meet, a setback vertex blend joins them smoothly @slow', function(){
		[[1, 0.6], [0.5, 1]].forEach(function(r){
			var o = lib.BooleanObjectsRecipe.pierced({ holes : 0, rows : 0, notches : 3, fillet : r[0], rimFillet : r[1], divsU : 24, divsV : 96, offsetTolerance : 0.08 });
			var R = o.result, rep = R.report;
			rep.manifold.closedManifold.should.be.true();
			rep.manifold.genus.should.be.equal(0);
			rep.fillets.should.be.equal(15);
			rep.filletsSkipped.should.be.equal(0);
			R.corners.length.should.be.equal(6);
			R.corners.forEach(function(c){ c.kind.should.be.equal('setback'); c.radius.should.be.approximately(Math.max(r[0], r[1]), 1e-6); });
			// the corner patches meet the blends and the faces without a crease: the angle between the normals of
			// triangles across a patch's boundary is no more than across the blends' own triangles
			var V = R.mesh.vertices;
			var nrm = function(t){ return lib.Vec.normalized(lib.Vec.cross(lib.Vec.sub(V[t[1]], V[t[0]]), lib.Vec.sub(V[t[2]], V[t[0]]))); };
			var edges = new Map();
			R.mesh.triangles.forEach(function(t, k){ for (var i = 0; i < 3; i++) {
				var key = Math.min(t[i], t[(i + 1) % 3]) + ',' + Math.max(t[i], t[(i + 1) % 3]);
				if (!edges.has(key)) edges.set(key, []); edges.get(key).push(k); } });
			var name = function(k){ return R.faces[R.faceOf[k]].name; };
			var across = 0, blend = 0;
			edges.forEach(function(l){
				var a = name(l[0]), b = name(l[1]);
				var ang = Math.acos(Math.max(-1, Math.min(1, lib.Vec.dot(nrm(R.mesh.triangles[l[0]]), nrm(R.mesh.triangles[l[1]]))))) * 180 / Math.PI;
				if ((a == 'fillet corner') != (b == 'fillet corner')) across = Math.max(across, ang);
				if (a == 'fillet' && b == 'fillet') blend = Math.max(blend, ang);
			});
			across.should.be.below(Math.max(blend, 20));
			manifold(R.mesh).status().should.be.equal('NoError');
		});
	});

	it('curvature-continuous fillets go round the same corners, with curvature-continuous (setback) corners @slow', function(){
		var o = lib.BooleanObjectsRecipe.pierced({ holes : 0, rows : 0, notches : 3, fillet : 1, rimFillet : 1, filletShape : 'curvature', divsU : 24, divsV : 96, offsetTolerance : 0.08 });
		var rep = o.result.report;
		rep.manifold.closedManifold.should.be.true();
		rep.manifold.genus.should.be.equal(0);
		rep.fillets.should.be.equal(15);
		rep.filletsSkipped.should.be.equal(0);
		o.result.corners.length.should.be.equal(6);
		o.result.corners.forEach(function(c){ c.kind.should.be.equal('setback'); });
		manifold(o.result.mesh).status().should.be.equal('NoError');
	});

	it('chamfers the same edges: straight sections, flat corners where equal chamfers meet, facets where unequal ones do @slow', function(){
		var round = lib.BooleanObjectsRecipe.pierced({ holes : 0, rows : 0, notches : 3, fillet : 1, rimFillet : 1, divsU : 24, divsV : 96, offsetTolerance : 0.08 });
		var o = lib.BooleanObjectsRecipe.pierced({ holes : 0, rows : 0, notches : 3, fillet : 1, rimFillet : 1, filletShape : 'chamfer', divsU : 24, divsV : 96, offsetTolerance : 0.08 });
		var R = o.result;
		R.report.manifold.closedManifold.should.be.true();
		R.report.fillets.should.be.equal(15);
		R.report.filletsSkipped.should.be.equal(0);
		// the edges are convex: a chamfer cuts off more than a round of the same contacts
		R.report.volume.should.be.below(round.result.report.volume);
		R.corners.length.should.be.equal(6);
		R.corners.forEach(function(c){
			c.kind.should.be.equal('ball');
			// a flat triangle: every vertex on the plane of the first triangle
			var tri = R.mesh.triangles.filter(function(t, k){ return R.faceOf[k] == c.face; });
			var V = R.mesh.vertices, t0 = tri[0];
			var n = lib.Vec.normalized(lib.Vec.cross(lib.Vec.sub(V[t0[1]], V[t0[0]]), lib.Vec.sub(V[t0[2]], V[t0[0]])));
			tri.forEach(function(t){ t.forEach(function(v){ Math.abs(lib.Vec.dot(lib.Vec.sub(V[v], V[t0[0]]), n)).should.be.below(1e-6); }); });
		});
		manifold(R.mesh).status().should.be.equal('NoError');
		var u = lib.BooleanObjectsRecipe.pierced({ holes : 0, rows : 0, notches : 3, fillet : 1, rimFillet : 0.6, filletShape : 'chamfer', divsU : 24, divsV : 96, offsetTolerance : 0.08 });
		u.result.report.manifold.closedManifold.should.be.true();
		u.result.report.filletsSkipped.should.be.equal(0);
		u.result.corners.map(function(c){ return c.kind; }).should.be.eql(['setback', 'setback', 'setback', 'setback', 'setback', 'setback']);
		manifold(u.result.mesh).status().should.be.equal('NoError');
	});

	it('leaves a notch sharp when its fillets would swallow the rim (radius near half the wall)', function(){
		var o = lib.BooleanObjectsRecipe.pierced({ holes : 0, rows : 0, notches : 3, fillet : 1.5, divsU : 24, divsV : 96, offsetTolerance : 0.08 });
		o.result.report.manifold.closedManifold.should.be.true();
		o.result.report.filletsSkipped.should.be.equal(12);
	});

	it('pierced vessel has one handle-like hole per tool', function(){
		var o = lib.BooleanObjectsRecipe.pierced({ holes : 5, rows : 1, divsU : 32, divsV : 128 });
		o.result.report.manifold.closedManifold.should.be.true();
		o.result.report.manifold.genus.should.be.equal(5);
		var m = manifold(o.result.mesh);
		m.status().should.be.equal('NoError');
		m.genus().should.be.equal(5);
	});

	it('proves the pierced vessel\'s seams only when asked, without changing the solid, and the verdict reports it @slow', function(){
		this.timeout(budget(120000));
		var o = { holes : 3, rows : 1, notches : 0, harmonics : [], divsU : 16, divsV : 64, offsetTolerance : 0.1 };
		var plain = lib.BooleanObjectsRecipe.pierced(o);
		var proven = lib.BooleanObjectsRecipe.pierced(Object.assign({ certify : true }, o));
		should(plain.result.report.certificate).be.undefined();
		var c = proven.result.report.certificate;
		// every pair of faces whose boxes meet is either proven or named
		c.pairs.should.be.above(0);
		(c.proven + c.unproven.length).should.be.equal(c.pairs);
		c.proven.should.be.above(c.pairs / 2);
		// the same solid, to the last bit
		proven.result.report.volume.should.be.equal(plain.result.report.volume);
		proven.result.mesh.triangles.length.should.be.equal(plain.result.mesh.triangles.length);
		// the Model verdict on a recipe's result: buildable, with the certificate in its notes and the machine's report
		var v = lib.Model.verdict(proven.result, 'fdm');
		made(v);
		v.notes.some(function(n){ return /pairs of faces/.test(n); }).should.be.true();
		v.makeable.machine.name.should.be.equal(lib.Makeable.MACHINES.fdm.name);
		// the wall is the vessel's 3 mm, measured on the mesh
		v.makeable.wall.p01.should.be.within(2.5, 3.2);
	});
});

describe("verb.solid.BrepBoolean coverage of a later face (#531)", function(){
	// A later operand's triangle counts as lying on an earlier operand's trimmed face only when no trim of that face
	// reaches into it: samples at its corners, sides and centre miss a hole smaller than the triangle (#539, review).
	// The face: the square [0, 10]^2 of a plane, with a square hole [4, 5]^2.
	var plane = Make.fourPointSurface([0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], 1);
	var d = SurfaceIntersect.domain(plane), sq = function (a, b) {
		var s = function (u, v) { return [d[0] + (d[1] - d[0]) * u / 10, d[2] + (d[3] - d[2]) * v / 10]; };
		return [s(a, a), s(b, a), s(b, b), s(a, b)];
	};
	var g = { surface : plane, periodic : [false, false], divs : [1, 1], reversed : false, trims : [sq(0, 10), sq(4, 5)] };
	var at = function (u, v) { return [d[0] + (d[1] - d[0]) * u / 10, d[2] + (d[3] - d[2]) * v / 10]; };
	var clear = function (a, b, c) { return BrepBoolean.trimsClear(g, at(a[0], a[1]), at(b[0], b[1]), at(c[0], c[1])); };

	it('a triangle round the hole, every sample of it on the face, is not clear of the trims', function(){
		clear([1, 1], [9, 1], [5, 9]).should.be.false();
		// its corners, the points a third along its sides and its centre all lie inside the trims: only the trim test sees the hole
		[[1, 1], [9, 1], [5, 9], [11 / 3, 1], [19 / 3, 1], [23 / 3, 11 / 3], [19 / 3, 19 / 3], [11 / 3, 19 / 3], [7 / 3, 11 / 3], [5, 11 / 3]].forEach(function (p) {
			BrepSolid.insideTrims(g.trims, at(p[0], p[1])).should.be.true(p.join(', '));
		});
	});

	it('with certify, every pair of faces that may meet is intersected and certified, even one a later operand alone would skip (#539, review)', function(){
		// A u (B n C), C far from both: B matters nowhere, so without certify A's pairs with B are skipped; with it,
		// they are intersected and certified as before #531
		var A = BrepSolid.box([0, 0, 0], [10, 10, 10], 4), B = BrepSolid.box([5, 5, 5], [15, 15, 15], 4), C = BrepSolid.box([30, 30, 30], [40, 40, 40], 4);
		var e = function (f) { return f[0] || (f[1] && f[2]); };
		var r = BrepBoolean.evaluate([A, B, C], e, { certify : true });
		r.report.facePairs.skipped.should.equal(0);
		r.report.certificate.pairs.should.equal(r.report.facePairs.intersected);
		r.report.facePairs.intersected.should.be.above(0);
		r.report.manifold.closedManifold.should.be.true();
	});

	it('a triangle away from the hole is clear; one crossing the hole\'s side or touching the outline is not', function(){
		clear([1, 1], [3, 1], [2, 3]).should.be.true();
		clear([3, 4.5], [6, 4.5], [4.5, 8]).should.be.false();
		clear([0, 0], [3, 0], [1, 2]).should.be.false();
	});
});
