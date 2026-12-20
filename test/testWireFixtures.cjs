var should = require('should');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var wireBaseline = require('./support/wireBaseline.cjs');
var baseline = require('./fixtures/wire-baseline.json');

// Every released graph document keeps building what it built before wire types (#175, WIRE-06): its compiled model
// document, the volume of its result and its face names, recomputed here and compared key by key with the record that
// test/fixtures/wire-baseline.json made from origin/main before any change. The record is never regenerated to make
// this pass: a fixture that moves is fixed in src/. The recorder takes about 25 s; the budget keeps a wide margin.

describe('fixtures keep what they build (#175)', function () {
	this.timeout(budget(240000));

	// one fixture, every gate (#657): a Boolean of two operands, with its compiled model, volume and face names
	it('a fixture output gives the recorded model digest, volume and face-name digest', function () {
		var file = 'test/fixtures/formats/cone-cut.graph.json';
		var now = wireBaseline.record(lib, [ file ]);
		var keys = Object.keys(baseline).filter(function (key) { return key.startsWith(file + '#'); });
		keys.length.should.be.above(0);
		Object.keys(now).sort().should.eql(keys.sort());
		keys.forEach(function (key) { now[key].should.eql(baseline[key], key); });
	});

	// every fixture, every night: the loop takes minutes in a busy container, so it is @slow (#657)
	it('every fixture output gives the recorded model digest, volume and face-name digest @slow', function () {
		var now = wireBaseline.record(lib);
		Object.keys(now).sort().should.eql(Object.keys(baseline).sort());
		Object.keys(baseline).forEach(function (key) {
			now[key].should.eql(baseline[key], key);
		});
	});
});
