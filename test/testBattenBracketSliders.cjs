var should = require('should');
var fs = require('fs'), path = require('path');
var verb = require('../dist/index.js');
var Graph = verb.Graph;
var budget = require('./support/budget.cjs');

// The batten bracket sample's sliders (#281), apart from testBattenBracket.cjs so that the two files run side by side.
// Each slider at each end of its range, the others at their values, makes the whole part. Combinations of ends are
// not all checked; the sample's description says so.

var FILE = path.join(__dirname, '..', 'editor', 'samples', 'batten-bracket.graph.json');
function doc(values) {
	var d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
	Object.keys(values).forEach(function (k) { d.nodes[k].in.value = values[k]; });
	return d;
}

describe('the batten bracket sample\'s sliders (#281)', function () {
	var params = JSON.parse(fs.readFileSync(FILE, 'utf8')).view.params;
	Object.keys(params).forEach(function (k) {
		[ 'min', 'max' ].forEach(function (end) {
			var values = {};
			values[k] = params[k][end];
			it('is a closed 2-manifold of genus 6 with ' + k + ' at its ' + end + ', ' + params[k][end] + ' @slow', function () {
				this.timeout(budget(30000));
				var m = new Graph().evaluate(doc(values)).result.mesh.checkClosedManifold();
				m.closedManifold.should.be.true();
				m.genus.should.equal(6);
			});
		});
	});
});
