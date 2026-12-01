var should = require('should');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var wireBaseline = require('./support/wireBaseline.cjs');
var baseline = require('./fixtures/wire-baseline.json');

// Every released graph document keeps building what it built before wire types (#175, WIRE-06): its compiled model
// document, the volume of its result and its face names, recomputed here and compared key by key with the record that
// test/fixtures/wire-baseline.json made from origin/main before any change. The record is never regenerated to make
// this pass: a fixture that moves is fixed in src/. Volumes are compared to 1e-12 relative, everything else exactly. The recorder takes about 25 s; the budget keeps a wide margin.

// how far a recorded volume may move, relative, between platforms (the last bits of sin and cos): far below any change of a part
var VOLUME_REL = 1e-12;

describe('fixtures keep what they build (#175)', function () {
	this.timeout(budget(240000));

	it('every fixture output gives the recorded model digest, volume and face-name digest', function () {
		var now = wireBaseline.record(lib);
		Object.keys(now).sort().should.eql(Object.keys(baseline).sort());
		Object.keys(baseline).forEach(function (key) {
			var was = baseline[key], is = now[key];
			// the compiled model and the face names byte for byte; the volume to 1e-12 relative, because the last bits of a
			// volume depend on the platform's sin and cos (Node 22 on CI gives 48165.426992885594 for the art nouveau vase,
			// recorded as 48165.42699288563): the owner's decision of 2026-12-01 on #175, a waiver of bit equality for volumes only
			Object.keys(is).sort().should.eql(Object.keys(was).sort(), key);
			Object.keys(was).forEach(function (field) {
				if (field == 'volume' && typeof was.volume == 'number' && typeof is.volume == 'number')
					Math.abs(is.volume - was.volume).should.be.belowOrEqual(VOLUME_REL * Math.abs(was.volume), key + ' volume ' + is.volume + ' against ' + was.volume);
				else should(is[field]).eql(was[field], key + ' ' + field);
			});
		});
	});
});
