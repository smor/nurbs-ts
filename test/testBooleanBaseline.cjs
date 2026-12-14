var should = require('should');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var baseline = require('./support/booleanBaseline.cjs');

// Every output of the fixture documents that hold a Boolean gives the meshes, face names, volume and curves recorded in
// test/fixtures/boolean-baseline.json before phase 7 of milestone 1 changed how a Boolean finds its work (#66; see
// test/support/booleanBaseline.cjs). Speed-ups that change search and bookkeeping only must leave every key as it was.
describe('Boolean results are the ones recorded before the speed-ups (#66)', function () {
	this.timeout(budget(240000));
	var recorded = require('./fixtures/boolean-baseline.json');

	it('records the same keys: every output of every fixture document with a Boolean', function () {
		baseline.keys().should.eql(Object.keys(recorded).sort());
	});

	it('gives every key the recorded mesh hash, volume, manifoldness and curve count @slow', function () {
		var changed = [];
		baseline.keys().forEach(function (k) {
			var r = baseline.record(lib, k);
			if (JSON.stringify(r) !== JSON.stringify(recorded[k])) changed.push(k + ': ' + JSON.stringify(r) + ', recorded ' + JSON.stringify(recorded[k]));
		});
		changed.should.eql([], changed.join('\n'));
	});
});
