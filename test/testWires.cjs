var should = require('should');
var fs = require('fs');
var path = require('path');
var Ajv2020 = require('ajv/dist/2020').default;
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph, Wires = lib.Wires, GraphError = lib.GraphError;

// Wire types (#175): a curve built once feeds a pipe and a sweep, equal to the inline form; wrong wires and doubled
// inputs are refused; one table of conversions.

var root = path.join(__dirname, '..');
var read = function (p) { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); };
var shared = function () { return read('test/fixtures/wires/curve-shared.graph.json'); };
var inline = function () { return read('test/fixtures/wires/curve-inline.graph.json'); };
var OUTPUTS = ['tube', 'groove', 'lever'];

var ajv = new Ajv2020({ allErrors : true, strict : true, allowUnionTypes : true });
var validGraph = ajv.compile(read('schema/graph.v2.schema.json'));

// the error a document's compile throws
function refused(doc) {
	try { Graph.compile(doc); } catch (e) { return e; }
	throw new Error('compile did not throw');
}

describe("wire types (#175)", function () {
	this.timeout(budget(120000));

	describe("a curve wired into pipes and sweeps equals its inline form", function () {
		it('both documents are valid under the checked-in schema', function () {
			[shared(), inline()].forEach(function (doc) {
				if (!validGraph(doc)) throw new Error(ajv.errorsText(validGraph.errors));
			});
		});

		it('wires one curve into a pipe and a sweep and two into a two-rail sweep, and the pipe and the sweeps are given nothing else for them', function () {
			var d = shared();
			d.nodes.tube.in.path.should.equal('@rail');
			d.nodes.groove.in.path.should.equal('@rail');
			d.nodes.lever.in.path.should.equal('@spine');
			d.nodes.lever.in.path2.should.equal('@edge');
			['x', 'y', 'z'].forEach(function (k) {
				should.not.exist(d.nodes.tube.in[k]);
				should.not.exist(d.nodes.groove.in[k]);
				should.not.exist(d.nodes.lever.in[k]);
				should.not.exist(d.nodes.lever.in[k + '2']);
			});
		});

		it('compiles to the same features and parameters, expression for expression', function () {
			OUTPUTS.forEach(function (name) {
				var a = Graph.compile(shared(), { output : name }), b = Graph.compile(inline(), { output : name });
				a.features.should.eql(b.features);
				a.parameters.should.eql(b.parameters);
				a.output.should.equal(b.output);
			});
		});

		it('gives the sweeps the same end outputs as their inline twins', function () {
			var a = Graph.compile(shared()).parameters, b = Graph.compile(inline()).parameters;
			var ends = Object.keys(b).filter(function (k) { return /^(groove|lever)_(start|end)_/.test(k); });
			// start and end of a sweep: x y z, tx..tz, ux..uz, vx..vz (12 each); a two-rail sweep has x2 y2 z2 as well
			ends.length.should.equal(2 * 12 + 2 * 15);
			ends.forEach(function (k) { a[k].should.equal(b[k], k); });
			a.should.have.property('groove_start_x');
			a.should.have.property('groove_end_vz');
		});

		OUTPUTS.forEach(function (name) {
			it('builds ' + name + ' to the same volume to 1e-12, the same analysis mesh vertex for vertex and the same face names', function () {
				var a = new Graph().evaluate(shared(), { output : name }), b = new Graph().evaluate(inline(), { output : name });
				var va = a.result.report.volume, vb = b.result.report.volume;
				va.should.be.greaterThan(0);
				Math.abs(va - vb).should.be.belowOrEqual(1e-12 * Math.abs(vb));
				var ma = a.result.mesh, mb = b.result.mesh;
				ma.vertices.length.should.equal(mb.vertices.length);
				ma.triangles.length.should.equal(mb.triangles.length);
				var worst = 0;
				ma.vertices.forEach(function (p, i) { for (var k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(p[k] - mb.vertices[i][k])); });
				worst.should.be.belowOrEqual(1e-12);
				ma.triangles.should.eql(mb.triangles);
				a.faceNames.should.eql(b.faceNames);
				a.faceNames.length.should.be.greaterThan(0);
			});

			it('builds ' + name + ' as a closed 2-manifold that manifold-3d accepts', async function () {
				var r = new Graph().evaluate(shared(), { output : name });
				var rep = r.result.mesh.checkClosedManifold();
				rep.closedManifold.should.be.true();
				rep.boundaryEdges.should.equal(0);
				rep.badEdges.should.equal(0);
				var Module = (await import('manifold-3d')).default;
				var wasm = await Module();
				wasm.setup();
				var m = new wasm.Manifold(new wasm.Mesh(r.result.mesh.toManifoldMesh()));
				try {
					m.status().should.equal('NoError');
					// manifold-3d reads the mesh as it is: its volume is the mesh's (the divergence theorem over the triangles)
					var mesh = r.result.mesh, v = 0;
					mesh.triangles.forEach(function (t) {
						var a = mesh.vertices[t[0]], b = mesh.vertices[t[1]], c = mesh.vertices[t[2]];
						v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
					});
					m.volume().should.be.approximately(v, 1e-6 * v);  // manifold-3d keeps single precision vertices
					// and the mesh stands for the exact solid within the analysis tolerance
					v.should.be.approximately(r.result.report.volume, r.result.report.volume * 1e-3);
				} finally { m.delete(); }
			});
		});
	});

	describe("wires that do not fit are refused, naming the node, the port and both types", function () {
		var box = function () { return { type : 'primitive/box' }; };
		var curve = function () { return { type : 'curve/function' }; };

		it('refuses a curve in a solid port', function () {
			var e = refused({ version : 2, nodes : { c : curve(), b : box(), u : { type : 'boolean/union', in : { a : '@c', b : '@b' } } }, outputs : { s : '@u' } });
			e.should.be.instanceof(GraphError);
			e.node.should.equal('u');
			e.port.should.equal('a');
			e.message.should.equal('Graph: "u.a" takes a solid, but "c.curve" is a curve, and a curve cannot become a solid; connect a solid output instead');
		});

		it('refuses a solid in a curve port', function () {
			var e = refused({ version : 2, nodes : { b : box(), p : { type : 'freeform/pipe', in : { path : '@b' } } }, outputs : { s : '@p' } });
			e.should.be.instanceof(GraphError);
			e.node.should.equal('p');
			e.port.should.equal('path');
			e.message.should.equal('Graph: "p.path" takes a curve, but "b.solid" is a solid, and a solid cannot become a curve; connect a curve output instead');
		});

		it('keeps the opening of the released message for a solid in a number port, and adds the next step', function () {
			var d = { version : 2, nodes : { b : box(), c : { type : 'primitive/box', in : { height : '@b' } } }, outputs : { s : '@c' } };
			var e = refused(d);
			e.node.should.equal('c');
			e.port.should.equal('height');
			e.message.should.startWith('Graph: "c.height" takes a number, but "b.solid" is a solid');
			e.message.should.endWith('and a solid cannot become a number; connect a number output instead');
		});

		it('refuses a pipe given a path together with x, y or z, and a two-rail sweep given path2 with x2, y2 or z2', function () {
			var withPipe = function (extra) {
				return { version : 2, nodes : { c : curve(), p : { type : 'freeform/pipe', in : Object.assign({ path : '@c' }, extra) } }, outputs : { s : '@p' } };
			};
			['x', 'y', 'z'].forEach(function (k) {
				var extra = {}; extra[k] = '5 * t';
				var e = refused(withPipe(extra));
				e.should.be.instanceof(GraphError);
				e.node.should.equal('p');
				e.port.should.equal('path');
				e.message.should.equal('Graph: "p.path" is wired, so "p.' + k + '" would be ignored; remove x, y and z from "p" or the wire');
			});
			var sweep = { version : 2, nodes : { a : curve(), b : curve(), s : { type : 'profile/sweep2', in : { path : '@a', path2 : '@b', z2 : '1' } } }, outputs : { s : '@s' } };
			var e = refused(sweep);
			e.node.should.equal('s');
			e.port.should.equal('path2');
			e.message.should.equal('Graph: "s.path2" is wired, so "s.z2" would be ignored; remove x2, y2 and z2 from "s" or the wire');
			var one = { version : 2, nodes : { c : curve(), s : { type : 'profile/sweep', in : { path : '@c', x : 't' } } }, outputs : { s : '@s' } };
			refused(one).message.should.equal('Graph: "s.path" is wired, so "s.x" would be ignored; remove x, y and z from "s" or the wire');
		});

		it('still builds a pipe and a sweep with no path from their own functions', function () {
			var r = new Graph().evaluate({ version : 2, nodes : { p : { type : 'freeform/pipe', in : { samples : 8 } } }, outputs : { s : '@p' } });
			r.result.report.volume.should.be.greaterThan(0);
		});
	});

	describe("the table of conversions, version 1", function () {
		it('has version 1 and four entries: point to vector, number to domain, integer to number, solid to mesh', function () {
			Wires.CONVERSIONS.version.should.equal(1);
			Wires.CONVERSIONS.entries.map(function (c) { return [c.from, c.to, c.lossless]; }).should.eql([
				['point', 'vector', true], ['number', 'domain', true], ['integer', 'number', true], ['solid', 'mesh', false]]);
			Wires.CONVERSIONS.entries[3].converter.should.equal('mesh/from-solid');
			Wires.TYPES.should.eql(['point', 'vector', 'plane', 'domain', 'curve', 'surface', 'solid', 'mesh', 'number', 'integer', 'boolean', 'text', 'colour']);
		});

		it('accepts a type into itself, converts the lossless ones, and refuses the lossy one and the rest', function () {
			Wires.accepts('curve', 'curve').should.eql({ verdict : 'exact' });
			Wires.accepts('curve', 'solid').should.eql({ verdict : 'refused', why : 'none' });
			Wires.accepts('solid', 'curve').should.eql({ verdict : 'refused', why : 'none' });
			var up = Wires.accepts('domain', 'number');
			up.verdict.should.equal('converted');
			up.conversion.from.should.equal('number');
			Wires.accepts('number', 'integer').verdict.should.equal('converted');
			Wires.accepts('vector', 'point').verdict.should.equal('converted');
			// nothing converts back: a vector is not a point, a number is not an integer
			Wires.accepts('point', 'vector').should.eql({ verdict : 'refused', why : 'none' });
			Wires.accepts('integer', 'number').should.eql({ verdict : 'refused', why : 'none' });
			var lossy = Wires.accepts('mesh', 'solid');
			lossy.verdict.should.equal('refused');
			lossy.why.should.equal('lossy');
			lossy.conversion.converter.should.equal('mesh/from-solid');
			Wires.refusal({ node : 'm', port : 'of', from : 's', out : 'solid' }, 'mesh', 'solid', lossy)
				.should.equal('Graph: "m.of" takes a mesh, but "s.solid" is a solid; turning one into the other loses information, use a "mesh/from-solid" node');
		});

		it('writes "an" before integer only', function () {
			Wires.article('integer').should.equal('an');
			Wires.TYPES.filter(function (t) { return t != 'integer'; }).forEach(function (t) { Wires.article(t).should.equal('a'); });
		});

		it('is asked by Graph.accepts for a port: curve into curve exact, solid into curve and curve into solid refused', function () {
			var pipe = Graph.REGISTRY['freeform/pipe'].inputs, union = Graph.REGISTRY['boolean/union'].inputs;
			Graph.portType(pipe.path).should.equal('curve');
			Graph.portType(union.a).should.equal('solid');
			Graph.portType(pipe.radius).should.equal('number');
			should.not.exist(Graph.portType(pipe.x));
			Graph.accepts(pipe.path, 'curve').should.eql({ verdict : 'exact' });
			Graph.accepts(pipe.path, 'solid').should.eql({ verdict : 'refused', why : 'none' });
			Graph.accepts(union.a, 'curve').should.eql({ verdict : 'refused', why : 'none' });
			Graph.accepts(pipe.x, 'curve').should.eql({ verdict : 'refused', why : 'none' });
		});
	});

	describe("the registry", function () {
		it('gives pipes and sweeps their released ports and path (and path2 on sweep2), nothing else', function () {
			var released = {
				'freeform/pipe' : ['x', 'y', 'z', 'radius', 'samples'],
				'profile/sweep' : ['profile', 'x', 'y', 'z', 'rail', 'frame', 'axis', 'samples'],
				'profile/sweep2' : ['profile', 'x', 'y', 'z', 'x2', 'y2', 'z2', 'rail', 'height', 'samples'],
			};
			var added = { 'freeform/pipe' : ['path'], 'profile/sweep' : ['path'], 'profile/sweep2' : ['path', 'path2'] };
			Object.keys(released).forEach(function (type) {
				var inputs = Object.keys(Graph.REGISTRY[type].inputs);
				inputs.should.eql(released[type].concat(added[type]));
				added[type].forEach(function (k) {
					var p = Graph.REGISTRY[type].inputs[k];
					p.kind.should.equal('curve');
					p.optional.should.be.true();
					should.not.exist(p.value);
					should.not.exist(p.options);
				});
			});
			Graph.REGISTRY['freeform/pipe'].inputs.path.replaces.should.eql(['x', 'y', 'z']);
			Graph.REGISTRY['profile/sweep2'].inputs.path2.replaces.should.eql(['x2', 'y2', 'z2']);
		});

		it('keeps the released rail choice of the two sweeps: open or closed, open by default', function () {
			['profile/sweep', 'profile/sweep2'].forEach(function (type) {
				var rail = Graph.REGISTRY[type].inputs.rail;
				rail.options.should.eql(['open', 'closed']);
				rail.value.should.equal('open');
			});
		});

		it('has the node type curve/function, which gives a curve and compiles to nothing', function () {
			var t = Graph.REGISTRY['curve/function'];
			t.category.should.equal('curve');
			t.outputs.should.eql({ curve : 'curve' });
			Object.keys(t.inputs).should.eql(['x', 'y', 'z']);
			var m = Graph.compile({ version : 2, nodes : { c : { type : 'curve/function' }, b : { type : 'primitive/box' } }, outputs : { s : '@b' } });
			Object.keys(m.features).should.eql(['b']);
			Object.keys(m.parameters).should.eql([]);
		});

		it('is in the schema: the curve node, and the path ports as references like the solid ports', function () {
			var s = JSON.parse(JSON.stringify(Graph.schema())).$defs;
			s['curve.function'].properties.in.properties.x.type.should.equal('string');
			s['freeform.pipe'].properties.in.properties.path.pattern.should.equal(s['boolean.union'].properties.in.properties.a.pattern);
			s['profile.sweep2'].properties.in.properties.path2.type.should.equal('string');
		});
	});
});
