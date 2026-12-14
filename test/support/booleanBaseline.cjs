// Every output of the fixture documents that hold a Boolean, as built before phase 7 of milestone 1 changed how a
// Boolean finds its work (#66): the hash of its analysis and print meshes with their face names
// (test/support/meshHash.cjs, every coordinate to the last bit), its volume, whether it is a closed 2-manifold, and the
// number of intersection curves it found. test/fixtures/boolean-baseline.json was recorded by this file from the code
// before that change; test/testBooleanBaseline.cjs compares every key with it. It is regenerated only when a change
// moves a mesh on purpose, saying which keys and why in the commit, never to make the comparison pass.
var fs = require('fs');
var path = require('path');
var meshHash = require('./meshHash.cjs');

var FIXTURES = path.join(__dirname, '..', 'fixtures');
var DIRS = ['507', 'formats'];

// the keys: "<dir>/<file>#<output>" for every output of every document in DIRS with a boolean node, sorted
function keys() {
	var out = [];
	DIRS.forEach(function (d) {
		fs.readdirSync(path.join(FIXTURES, d)).filter(function (f) { return f.endsWith('.graph.json'); }).sort().forEach(function (f) {
			var doc = JSON.parse(fs.readFileSync(path.join(FIXTURES, d, f), 'utf8'));
			var nodes = doc.nodes || {};
			if (!Object.keys(nodes).some(function (k) { return /^boolean\//.test(nodes[k].type); })) return;
			Object.keys(doc.outputs || {}).forEach(function (o) { out.push(d + '/' + f + '#' + o); });
		});
	});
	return out.sort();
}

// one key's record, built by a fresh graph at the print preset
function record(lib, key) {
	var at = key.lastIndexOf('#'), file = key.slice(0, at), output = key.slice(at + 1);
	var doc = JSON.parse(fs.readFileSync(path.join(FIXTURES, file), 'utf8'));
	var r = new lib.Graph().evaluate(doc, { output : output, mesh : 'print' });
	var rep = r.result && r.result.report;
	return {
		hash : meshHash.hashOf(r),
		volume : rep ? rep.volume : null,
		closed : rep ? rep.manifold.closedManifold : null,
		curves : r.result && r.result.curves ? r.result.curves.length : null,
	};
}

function records(lib) {
	var out = {};
	keys().forEach(function (k) { out[k] = record(lib, k); });
	return out;
}

module.exports = { keys : keys, record : record, records : records };

// run as a script: print the records as JSON, one key a line
if (require.main === module) {
	var r = records(require('../../dist/index.js'));
	process.stdout.write('{\n' + Object.keys(r).map(function (k) { return '\t' + JSON.stringify(k) + ' : ' + JSON.stringify(r[k]); }).join(',\n') + '\n}\n');
}
