var should = require('should');
var lib = require('@nurbs-ts/constraints');
var { henneberg, toSystem, toPlaneGcs } = require('./support/henneberg.cjs');
var corpus = require('./fixtures/henneberg-seeds.json');

// PlaneGCS, FreeCAD's sketch solver, as an oracle on a fixed corpus (#320). It is LGPL, so it is a dev dependency of
// this package only, used here and never shipped (decision D12 of 2026-12-12, on #197). Each case is a Henneberg graph
// of 6 to 60 points and its distances (test/support/henneberg.cjs), drawn from a seed of fixtures/henneberg-seeds.json,
// and both solvers start from the same positions.
//
// Two solvers can land on different solutions of one system (a framework of distances has its mirror images). The
// corpus says, in `oracleElsewhere`, the cases where PlaneGCS lands on another solution than the one the case was drawn
// from; the test checks that this list is exact, so a change of either solver that moves a case is seen.
describe("the solver against PlaneGCS on 200 Henneberg graphs (packages/constraints, #320)", function(){
	var pg, mod;
	before(async function(){
		pg = await import('@salusoft89/planegcs');
		mod = await pg.init_planegcs_module();
	});

	// the corpus as a whole, then its 200 cases in four tests of 50 (#510): under coverage the solver runs about 17 times
	// slower than plain (each call of Dense.ts's bounds-checked `get` in the QR loop is counted), and one test of 200 sat
	// too close to its limit on a busy night. Same cases, same tolerances; each quarter checks its part of `oracleElsewhere`.
	// The corpus is sorted by size and a QR solve costs about n³, so cutting it in four runs would put two thirds of the
	// time in the last quarter: each quarter takes every fourth case instead, and the four cost about the same.
	var QUARTER = 50;
	it('holds 200 cases of 6 to 60 points, which the four quarters below cover once each', function(){
		corpus.cases.length.should.equal(200);
		var sizes = corpus.cases.map(function(c){ return c.vertices; });
		Math.min.apply(null, sizes).should.equal(6);
		Math.max.apply(null, sizes).should.equal(60);
		(4 * QUARTER).should.equal(corpus.cases.length);
		var seeds = corpus.cases.map(function(c){ return c.seed; });
		new Set(seeds).size.should.equal(200);
		corpus.oracleElsewhere.forEach(function(seed){ seeds.should.containEql(seed); });
		// in corpus order, as the single test of 200 required: each quarter checks the order within it only
		var at = corpus.oracleElsewhere.map(function(seed){ return seeds.indexOf(seed); });
		at.should.eql(at.slice().sort(function(a, b){ return a - b; }));
	});

	[0, 1, 2, 3].forEach(function(q){
		it('solves every fourth case from case ' + (q + 1) + ' (50 of 200) to the residual tolerance, on the solution it was drawn from, as PlaneGCS does @slow', function(){
			this.timeout(120000);
			var part = corpus.cases.filter(function(_, i){ return i % 4 === q; });
			part.length.should.equal(QUARTER);
			var elsewhere = [], worstOurs = 0, worstAgree = 0, worstDrawn = 0;
			part.forEach(function(entry){
				var c = henneberg(entry.seed, entry.vertices);
				c.edges.length.should.equal(2 * entry.vertices - 4);   // 2n - 3 distances of a Laman graph, less the fixed base
				var r = lib.solve(toSystem(c, lib).system);
				r.status.should.equal('solved', 'seed ' + entry.seed);
				var ours = c.start.map(function(_, i){ return [ r.value('p' + i + '.x'), r.value('p' + i + '.y') ]; });

				var g = new pg.GcsWrapper(new mod.GcsSystem());
				g.push_primitives_and_params(toPlaneGcs(c));
				g.solve(pg.Algorithm.DogLeg).should.equal(pg.SolveStatus.Success, 'PlaneGCS on seed ' + entry.seed);
				g.apply_solution();
				var byId = {};
				g.sketch_index.get_primitives().forEach(function(p){ byId[p.id] = p; });
				var theirs = c.start.map(function(_, i){ return [ byId['p' + i].x, byId['p' + i].y ]; });
				g.destroy_gcs_module();

				// every distance held, measured here from the points (not the solver's own residuals), by both
				var worst = function(pts){
					return Math.max.apply(null, c.edges.map(function(e){
						return Math.abs(Math.hypot(pts[e[0]][0] - pts[e[1]][0], pts[e[0]][1] - pts[e[1]][1]) - e[2]);
					}));
				};
				worstOurs = Math.max(worstOurs, worst(ours));
				worst(theirs).should.be.below(1e-9, 'PlaneGCS on seed ' + entry.seed);
				var gap = function(p, q){ return Math.max.apply(null, p.map(function(u, i){ return Math.max(Math.abs(u[0] - q[i][0]), Math.abs(u[1] - q[i][1])); })); };
				// ours on the solution the case was drawn from (the generating points, through rounded distances)
				worstDrawn = Math.max(worstDrawn, gap(ours, c.positions));
				if (gap(theirs, c.positions) > 1e-6) elsewhere.push(entry.seed);
				else worstAgree = Math.max(worstAgree, gap(ours, theirs));
			});
			worstOurs.should.be.belowOrEqual(lib.RESIDUAL_TOLERANCE);
			worstDrawn.should.be.below(1e-9);
			worstAgree.should.be.below(1e-9);
			var inPart = part.map(function(e){ return e.seed; });
			elsewhere.should.eql(corpus.oracleElsewhere.filter(function(seed){ return inPart.indexOf(seed) >= 0; }));
		});
	});
});
