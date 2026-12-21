var should = require('should');

// A diagnosis reused while a value moves (#650, slice 4; the owner's decision of 2026-12-20): `solveSketch( doc, { params,
// diagnosis } )` takes the diagnosis of an earlier solve of the same drawing instead of diagnosing again. Without the option
// nothing changes (the default path is the same call as before); with it the solved geometry is the full solve's, bit for
// bit, and only what the diagnosis decides comes from the earlier one. Every comparison here is between two real solves.
describe("solveSketch with a reused diagnosis (packages/sketch, #650)", function(){
	var lib = require('@nurbs-ts/sketch');
	var S = require('./support/sketches.cjs');
	var solve = lib.solveSketch;
	// a result as JSON, typed arrays as lists: two results are byte-identical when these strings are equal
	var text = r => JSON.stringify(r, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v);
	// the geometry a solve gives: points, radii, each constraint's status and residual, each orientation's value
	var geometry = r => ({ points : r.points, radii : r.radii, residuals : r.constraints.map(c => [ c.id, c.status, c.residual, c.measured ]),
		signs : r.signs.map(s => [ s.name, s.value, s.state ]), maxResidual : r.maxResidual });
	// each sketch of the package's tests, with one parameter swept through 10 values the drawing keeps its shape over
	var SWEEPS = [
		{ name : 'the rectangle', make : p => S.rectangle(p), base : { w : 40, h : 20 }, key : 'w', values : [ 30, 32, 34, 36, 38, 42, 44, 46, 48, 50 ] },
		{ name : 'Hoffmann\'s profile', make : p => S.hoffmann(p), base : { alpha : 45, beta : 68 }, key : 'alpha', values : [ 40, 41, 42, 43, 44, 46, 47, 48, 49, 50 ] },
		{ name : 'the slot', make : p => S.slot(p), base : { len : 30, r : 6 }, key : 'len', values : [ 20, 22, 24, 26, 28, 32, 34, 36, 38, 40 ] },
	];

	it('with the diagnosis of a full solve at the same values, gives that full solve byte for byte', function(){
		for (var s of SWEEPS) {
			var full = solve(s.make(s.base), { params : s.base });
			text(solve(s.make(s.base), { params : s.base, diagnosis : full.diagnosis })).should.equal(text(full), s.name);
		}
		var free = solve(S.partial());
		text(solve(S.partial(), { diagnosis : free.diagnosis })).should.equal(text(free), 'the partial sketch');
	});

	it('uses the diagnosis it is given as it is, and solves to the full solve\'s geometry bit for bit, over 10 values of a parameter', function(){
		for (var s of SWEEPS) {
			var first = solve(s.make(s.base), { params : s.base }), inFull = 0, reusing = 0;
			for (var v of s.values) {
				var p = Object.assign({}, s.base, { [s.key] : v });
				var t0 = process.hrtime.bigint(), reused = solve(s.make(s.base), { params : p, diagnosis : first.diagnosis });
				var t1 = process.hrtime.bigint(), full = solve(s.make(s.base), { params : p });
				inFull += Number(process.hrtime.bigint() - t1); reusing += Number(t1 - t0);
				// the very object handed in (diagnose makes a new one at each call): it was not diagnosed again
				reused.diagnosis.should.equal(first.diagnosis, s.name + ' at ' + v);
				full.diagnosis.should.not.equal(first.diagnosis);
				text(geometry(reused)).should.equal(text(geometry(full)), s.name + ' at ' + s.key + ' = ' + v);
				reused.status.should.equal(full.status);
				reused.state.should.equal(full.state);
			}
			console.log('      ' + s.name + ': 10 solves ' + (inFull / 1e6).toFixed(1) + ' ms in full, ' + (reusing / 1e6).toFixed(1) + ' ms with the diagnosis reused');
		}
	});

	it('leaves nothing behind: a solve without the option after reused ones is the same as one that never followed them', function(){
		for (var s of SWEEPS) {
			var p = Object.assign({}, s.base, { [s.key] : s.values[9] });
			var alone = text(solve(s.make(s.base), { params : p }));
			var first = solve(s.make(s.base), { params : s.base });
			for (var v of s.values) solve(s.make(s.base), { params : Object.assign({}, s.base, { [s.key] : v }), diagnosis : first.diagnosis });
			var after = solve(s.make(s.base), { params : p });
			after.diagnosis.should.not.equal(first.diagnosis);
			text(after).should.equal(alone, s.name);
		}
	});

	it('refuses the diagnosis of a drawing with another number of variables, and says both numbers', function(){
		var other = solve(S.slot({ len : 30, r : 6 }), { params : { len : 30, r : 6 } });
		var rect = S.rectangle({ w : 40, h : 20 });
		var mine = solve(rect, { params : { w : 40, h : 20 } });
		mine.diagnosis.variables.should.not.equal(other.diagnosis.variables, 'two drawings of different sizes');
		var e = null;
		try { solve(rect, { params : { w : 40, h : 20 }, diagnosis : other.diagnosis }); } catch (x) { e = x; }
		should.exist(e, 'refused');
		e.should.be.instanceOf(lib.SketchError);
		e.reason.should.equal('bad-value');
		e.message.should.containEql(String(other.diagnosis.variables)).and.containEql(String(mine.diagnosis.variables));
	});

	it('without the option, or with it left undefined, diagnoses as always', function(){
		for (var s of SWEEPS) {
			var a = solve(s.make(s.base), { params : s.base }), b = solve(s.make(s.base), { params : s.base, diagnosis : undefined });
			text(b).should.equal(text(a), s.name);
		}
	});
});
