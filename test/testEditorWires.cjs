var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph, GraphError = lib.GraphError;

// The editor's wire rules (editor/wires.ts, #175): the editor asks the library's own table, so it cannot allow a wire
// the compiler refuses. Bundled here against the built library, as test/testEditorMeshes.cjs does for editor/meshes.ts.

var root = path.join(__dirname, '..');
var W;
before(function () {
	var out = esbuild.buildSync({ entryPoints : [path.join(root, 'editor', 'wires.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] });
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, req);
	W = m.exports;
});

var port = function (type, name) { return Graph.REGISTRY[type].inputs[name]; };

describe("the editor's wire rules ask the compiler's table (#175)", function () {
	this.timeout(budget(60000));

	describe('verdict, portWire and edgeClass', function () {
		it('takes a curve into a pipe path exactly, and refuses a curve into a union and a solid into a path', function () {
			W.verdict('curve', port('freeform/pipe', 'path')).should.eql({ verdict : 'exact' });
			W.verdict('curve', port('boolean/union', 'a')).verdict.should.equal('refused');
			W.verdict('solid', port('freeform/pipe', 'path')).verdict.should.equal('refused');
		});

		it('takes a number into a number port exactly', function () {
			W.verdict('number', port('primitive/box', 'width')).should.eql({ verdict : 'exact' });
		});

		it('names the wire a port takes, and none for a port that takes no wire', function () {
			W.portWire(port('freeform/pipe', 'path')).should.equal('curve');
			W.portWire(port('boolean/union', 'a')).should.equal('solid');
			W.portWire(port('primitive/box', 'width')).should.equal('number');
			should(W.portWire(port('freeform/pipe', 'x'))).equal(null);
		});

		it('refuses every wire into a port that takes none', function () {
			['curve', 'solid', 'number'].forEach(function (have) {
				W.verdict(have, port('freeform/pipe', 'x')).verdict.should.equal('refused');
			});
		});

		it('names an edge class after the wire type', function () {
			W.edgeClass('curve').should.equal('e-curve');
			W.edgeClass('number').should.equal('e-number');
			W.edgeClass('solid').should.equal('e-solid');
		});
	});

	describe('the editor refuses exactly what Graph.compile refuses', function () {
		// one node of each source type, and the output it gives
		var SOURCES = { curve : 'curve/function', solid : 'primitive/box', number : 'number' };

		// what compile says of the wire from `src` into `type.k`, in a document of the two nodes with a box (`ok`) in every other
		// solid port so that no other port is the first at fault: the GraphError at that node whose message names that port, or null. A port that must
		// be written inline (a count of samples) is refused for any wire, with a message of its own.
		var compileSays = function (src, type, k) {
			var doc = { version : 2, nodes : { src : { type : SOURCES[src] }, ok : { type : 'primitive/box' }, dst : { type : type, in : {} } }, outputs : { out : '@dst' } };
			var inputs = Graph.REGISTRY[type].inputs;
			Object.keys(inputs).forEach(function (other) { if (W.portWire(inputs[other]) == 'solid') doc.nodes.dst.in[other] = '@ok'; });
			doc.nodes.dst.in[k] = '@src';
			try { Graph.compile(doc); } catch (e) {
				return e instanceof GraphError && e.node == 'dst' && e.message.indexOf('"dst.' + k + '"') >= 0 ? e : null;
			}
			return null;
		};

		Object.keys(SOURCES).forEach(function (have) {
			it('agrees for a ' + have + ' wire into every curve, solid and number port of the registry', function () {
				var n = 0;
				Object.keys(Graph.REGISTRY).forEach(function (type) {
					var inputs = Graph.REGISTRY[type].inputs;
					Object.keys(inputs).forEach(function (k) {
						if (W.portWire(inputs[k]) == null) return;
						n++;
						var says = compileSays(have, type, k), at = type + '.' + k + ' from a ' + have;
						if (W.verdict(have, inputs[k]).verdict == 'refused') should(says).not.equal(null, at);
						else should(says == null || !/ takes an? /.test(says.message)).equal(true, at);
					});
				});
				n.should.be.above(100);
			});
		});
	});
});
