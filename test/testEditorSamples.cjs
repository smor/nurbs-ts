var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var fs = require('fs');
var Ajv2020 = require('ajv/dist/2020').default;

// The samples the editor offers to open (editor/samples.ts) and the node its 3D view draws for each (editor/geometry.ts
// shownNode). A sample opens on its finished part: the node drawn feeds no other node of the graph. "507: six windows"
// opened on the disc with two of its six windows cut (its first output, one-by-one-2), an intermediate step.

var load = function (stdin) {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, stdin : { contents : stdin, resolveDir : path.join(__dirname, '..', 'editor'), loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	return m.exports;
};
var E = load('export { SAMPLES } from "./samples.ts"; export { shownNode } from "./geometry.ts";');

// the ids of the nodes whose result another node of `doc` takes, read from every "@id" or "@id.port" in the nodes' inputs
var consumed = function (doc) {
	var ids = new Set();
	var walk = function (v) {
		if (typeof v == 'string') { var m = /^\s*@([^.\s]+)/.exec(v); if (m) ids.add(m[1]); }
		else if (Array.isArray(v)) v.forEach(walk);
		else if (v != null && typeof v == 'object') Object.values(v).forEach(walk);
	};
	Object.values(doc.nodes).forEach(function (n) { walk(n.in); });
	return ids;
};

describe('editor samples', function () {

	// The gallery is no test fixture (#623): the specs read frozen copies in test/fixtures/samples. This check keeps the
	// gallery itself honest without freezing anything: every sample it offers is a valid graph document.
	it('every sample is a valid graph document (schema/graph.v2.schema.json)', function () {
		var ajv = new Ajv2020({ allErrors : true, strict : true, allowUnionTypes : true });
		var validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schema', 'graph.v2.schema.json'), 'utf8')));
		E.SAMPLES.forEach(function (s) {
			validate(s.doc).should.be.true(s.title + ': ' + ajv.errorsText(validate.errors));
		});
	});

	it('every sample opens on its finished part: the node the 3D view draws exists and feeds no other node', function () {
		E.SAMPLES.length.should.be.above(10);
		E.SAMPLES.forEach(function (s) {
			var id = E.shownNode(s.doc);
			should.exist(s.doc.nodes[id], s.title + ': the shown node "' + id + '" is in the graph');
			consumed(s.doc).has(id).should.be.false(s.title + ': the shown node "' + id + '" feeds another node, so it is an intermediate step');
		});
	});

	it('"507: six windows" opens on the disc with all six windows cut, and the fixture it comes from is left as it is', function () {
		var s = E.SAMPLES.find(function (x) { return x.title == '507: six windows'; });
		var id = E.shownNode(s.doc), n = s.doc.nodes[id];
		n.type.should.equal('boolean/difference');
		// follow the chain of differences back to the disc: six cuts, each by a window turned to its own angle
		var angles = [], cur = n;
		while (cur.type == 'boolean/difference') {
			var w = s.doc.nodes[cur.in.minus.slice(1)];
			w.type.should.equal('transform/rotate');
			angles.push(w.in.degrees);
			cur = s.doc.nodes[cur.in.from.slice(1)];
		}
		cur.type.should.equal('primitive/cylinder');
		angles.sort(function (a, b) { return a - b; }).should.eql([30, 90, 150, 210, 270, 330]);
		var fixture = require('./fixtures/507/D-six-windows.graph.json');
		should.not.exist(fixture.view, 'the test fixture keeps no view: only the sample opens on the finished part');
	});
});
