var should = require('should');
var fs = require('fs'), path = require('path');
var verb = require('../dist/index.js');
var Graph = verb.Graph, ShellBuilder = verb.ShellBuilder;
var budget = require('./support/budget.cjs');

// The batten bracket (équerre de liteaux), an editor sample and a configurator (#281): a side profile (a strap C-A-B
// bent at A, a brace E-D leaving a triangular window) extruded across the width, four countersunk screws square to
// the legs, a slot in the brace to drive the two near A, the ends' corners rounded in the strap's face.

var bb = require('./support/battenBracket.cjs'), FILE = bb.FILE, doc = bb.doc, numbers = bb.numbers, expected = bb.expected, evaluated = bb.evaluated;

describe('the batten bracket sample (#281)', function () {
	// the default; a smaller angle and a longer, thicker, wider bracket; a flat angle where L and J leave their quarter
	// (144°, where the quarter put the slot 0.004 mm from J's countersink); a short bracket that keeps F and H alone; and
	// a thick, flat one where the brace fills the angle and the window goes too
	[ {}, { alpha : 105, L : 100, t : 5, w : 25 }, { alpha : 144 }, { L : 40 }, { alpha : 150, t : 8 } ].forEach(function (values) {
		it('is a closed 2-manifold of the expected genus whose exact volume is the closed form, to 1e-6, at ' + JSON.stringify(values) + ' @slow', function () {
			this.timeout(budget(90000));
			var d = doc(values), r = new Graph().evaluate(d), e = expected(numbers(d));
			var m = r.result.mesh.checkClosedManifold();
			m.closedManifold.should.be.true();
			m.genus.should.equal(e.genus);
			var V = ShellBuilder.volume(ShellBuilder.fromResult(r.result, { tolerance : 1e-4 }), 12);
			Math.abs(V - e.volume).should.be.below(e.volume * 1e-6);
		});
	});

	// where the graph puts L and J, and whether it makes them and the window, against the closed form's rule: the
	// rule's cases one by one, then a sweep of the angle, length, thickness, head and gap over their ranges
	var agrees = function (values) {
		var d = doc(values), v = evaluated(d), e = expected(numbers(d));
		(2 + v.winFits + 3 * v.fits).should.equal(e.genus, JSON.stringify(values));
		if (e.at != null) v.sa.should.be.approximately(e.at, 1e-9, JSON.stringify(values));
		return { v : v, e : e };
	};
	it('keeps L and J at a quarter of the legs where the walls allow, moves them at flat angles, and leaves them out of a short bracket', function () {
		var q = agrees({ alpha : 120 });
		q.e.genus.should.equal(6);
		q.v.sa.should.equal(q.e.quarter); // 120°: AL = LD, as the sketch has it
		var d = agrees({});
		d.v.sa.should.be.within(d.e.quarter - 1, d.e.quarter - 0.5); // 135°: 0.68 mm towards A, for the countersink's wall
		var f = agrees({ alpha : 144 });
		f.e.genus.should.equal(6);
		f.v.sa.should.be.below(f.e.quarter - 1); // moved towards A, clear of the brace's foot
		agrees({ L : 40 }).e.genus.should.equal(3); // window, F and H
		agrees({ alpha : 150, t : 8 }).e.genus.should.equal(2); // F and H
	});

	it('places L and J where the closed form does on 2,560 settings across the ranges @slow', function () {
		var n = 0;
		for (var alpha = 90; alpha <= 150; alpha += 3) [ 40, 55, 80, 140, 200 ].forEach(function (L) { [ 2, 4, 6, 8 ].forEach(function (t) {
			[ 6, 10 ].forEach(function (head) { [ 0.8, 2 ].forEach(function (gap) { [ 0.45, 0.65 ].forEach(function (kd) { if (alpha % 6 == 0 || kd == 0.45) { agrees({ alpha : alpha, L : L, t : t, head : head, gap : gap, kd : kd }); n++; } }); }); });
		}); });
		n.should.equal(2560);
	});

	it('offers its parameters on sliders, grouped, each with a range that holds its value', function () {
		var d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
		var params = d.view.params;
		Object.keys(params).length.should.equal(14);
		Object.keys(params).forEach(function (k) {
			d.nodes[k].type.should.equal('number');
			d.view.groups.should.containEql(params[k].group);
			d.nodes[k].in.value.should.be.within(params[k].min, params[k].max);
		});
	});
});
