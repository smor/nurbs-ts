var should = require('should');
var fs = require('fs');
var path = require('path');
var Ajv2020 = require('ajv/dist/2020').default;
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph, Wires = lib.Wires, GraphError = lib.GraphError, Model = lib.Model;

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

		it('takes an empty x, y or z beside a wired path as not given, as the other replaced ports are read', function () {
			var c = { version : 2, nodes : { c : { type : 'curve/line', in : { from : [0, 0, 0], to : [0, 0, 20] } }, p : { type : 'freeform/pipe', in : { path : '@c', x : '', y : ' ', z : '' } } }, outputs : { s : '@p' } };
			var plain = { version : 2, nodes : { c : { type : 'curve/line', in : { from : [0, 0, 0], to : [0, 0, 20] } }, p : { type : 'freeform/pipe', in : { path : '@c' } } }, outputs : { s : '@p' } };
			JSON.stringify(Graph.compile(c)).should.equal(JSON.stringify(Graph.compile(plain)));
			var s2 = { version : 2, nodes : { a : curve(), b : curve(), s : { type : 'profile/sweep2', in : { path : '@a', path2 : '@b', x2 : '' } } }, outputs : { s : '@s' } };
			Graph.compile(s2).features.should.have.property('s');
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
			Wires.TYPES.should.eql(['point', 'vector', 'plane', 'domain', 'curve', 'surface', 'solid', 'mesh', 'number', 'integer', 'boolean', 'text', 'colour', 'sketch', 'region']);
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
				// and, since #323, the region of a sketch in place of the profile, on the two sweeps
				inputs.should.eql(released[type].concat(added[type]).concat(type == 'freeform/pipe' ? [] : ['region']));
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
			Graph.REGISTRY['profile/sweep'].inputs.region.should.eql({ kind : 'region', label : 'region', optional : true, replaces : ['profile'] });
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

	describe("every wire type has a node, a JSON form in the schema and its conversions (#175)", function () {
		var types = function () { return read('test/fixtures/wires/types.graph.json'); };
		var VALUE_TYPES = ['integer', 'boolean', 'text', 'colour', 'domain', 'point', 'vector', 'plane', 'curve', 'surface'];
		var doc = function (nodes, outputs) { return { version : 2, nodes : Object.assign({ b : { type : 'primitive/box' } }, nodes), outputs : outputs || { s : '@b' } }; };
		var valueDoc = function (type, v) { return doc({ x : { type : type, in : { value : v } } }); };

		it('has a node for each of the ten value types, in this order after the released ones, each with one input "value" and one output "value"', function () {
			var keys = Object.keys(Graph.REGISTRY);
			keys.slice(keys.indexOf('integer'), keys.indexOf('integer') + 10).should.eql(VALUE_TYPES);
			VALUE_TYPES.forEach(function (type) {
				var t = Graph.REGISTRY[type];
				Object.keys(t.inputs).should.eql(['value']);
				t.outputs.should.eql({ value : type });
				should(Graph.portType(t.inputs.value)).equal(type == 'text' ? null : type);
			});
			['value', 'point', 'curve', 'surface'].forEach(function (c) {
				Object.values(Graph.REGISTRY).some(function (t) { return t.category == c; }).should.be.true(c);
			});
		});

		it('has the default of each type: integer 1, boolean false, text empty, colour #b5653a, domain [0, 1], point [0, 0, 0], vector [0, 0, 1], the xy plane', function () {
			var value = function (type) { return Graph.REGISTRY[type].inputs.value.value; };
			value('integer').should.equal(1);
			value('boolean').should.equal(false);
			value('text').should.equal('');
			value('colour').should.equal('#b5653a');
			value('domain').should.eql([0, 1]);
			value('point').should.eql([0, 0, 0]);
			value('vector').should.eql([0, 0, 1]);
			value('plane').should.eql({ origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0] });
			should.not.exist(Wires.check('curve', value('curve')));
			should.not.exist(Wires.check('surface', value('surface')));
		});

		it('takes the default of its type for a value node with no "value", and an empty text is a valid text', function () {
			var nodes = {};
			VALUE_TYPES.forEach(function (type) { nodes[type + '_node'] = { type : type }; });
			var m = Graph.compile(doc(nodes));
			m.parameters.should.eql({ integer_node : 1 });
			Object.keys(m.features).should.eql(['b']);
			var r = new Graph().evaluate(doc(nodes));
			VALUE_TYPES.forEach(function (type) { r.nodes[type + '_node'].should.equal('parameter'); });
			should.not.exist(Wires.check('text', ''));
		});

		it('is valid under the schema with a node of every type, each literal in its JSON form, and Graph.compile accepts it', function () {
			if (!validGraph(types())) throw new Error(ajv.errorsText(validGraph.errors));
			var d = types();
			VALUE_TYPES.forEach(function (type) { Object.values(d.nodes).some(function (n) { return n.type == type; }).should.be.true(type); });
			var m = Graph.compile(d);
			m.parameters.should.eql({ n : 12, i : 7 });
			m.features.box.max[0].should.equal('(i) / 2');
		});

		it('refuses one wrong literal per type, in the schema where it can see it and in Graph.compile always, naming the node, the port "value" and the type', function () {
			var plane = { origin : [0, 0, 0], x : [1, 0, 0] };
			var curve = { degree : 1, knots : [0, 0, 1, 1, 1], points : [[0, 0, 0], [1, 0, 0]] };
			var surface = { degreeU : 1, degreeV : 1, knotsU : [0, 0, 1, 1], points : [[[0, 0, 0], [0, 1, 0]], [[1, 0, 0], [1, 1, 0]]] };
			// [type, wrong value, does the schema see it]: the knot count of a curve against its points is arithmetic that a
			// JSON Schema cannot express, so Graph.compile alone refuses it
			[['point', [1, 2], true], ['colour', 'red', true], ['domain', [0, 1, 2], true], ['plane', plane, true], ['curve', curve, false],
				['surface', surface, true], ['boolean', 'yes', true], ['integer', 2.5, true], ['vector', [1, 2, 3, 4], true]].forEach(function (c) {
				var d = valueDoc(c[0], c[1]);
				validGraph(d).should.equal(!c[2], c[0] + ' in the schema');
				var e = refused(d);
				e.should.be.instanceof(GraphError);
				e.node.should.equal('x');
				e.port.should.equal('value');
				e.message.should.containEql('"x.value" takes ' + Wires.article(c[0]) + ' ' + c[0]);
			});
			refused(valueDoc('point', [1, 2])).message.should.equal('Graph: "x.value" takes a point, but the value is not one: a point has 3 coordinates; correct the value at "x.value"');
			refused(valueDoc('colour', 'red')).message.should.endWith('a colour is written #rrggbb; correct the value at "x.value"');
			refused(valueDoc('curve', { degree : 1, knots : [0, 0, 1, 1, 1], points : [[0, 0, 0], [1, 0, 0]] })).message
				.should.containEql('knots must number points + degree + 1 = 4, not 5');
			refused(valueDoc('surface', surface)).message.should.containEql('"knotsV"');
			refused(valueDoc('plane', plane)).message.should.containEql('needs "y"');
		});

		it('checks a literal as the schema does: a colour is #rrggbb in either case, a domain has two values, a point three', function () {
			[valueDoc('colour', '#abcdef'), valueDoc('colour', '#ABCDEF'), valueDoc('domain', [0, 'n']), valueDoc('point', [1, 'n / 2', 3])].forEach(function (d) {
				if (d.nodes.x.in.value[1] == 'n') d.nodes.n = { type : 'number' };
				if (d.nodes.x.in.value[1] == 'n / 2') d.nodes.n = { type : 'number' };
				validGraph(d).should.be.true();
				Graph.compile(d);
			});
			['#abc', '#abcdeg', 'abcdef', '#abcdef0', 7].forEach(function (c) { validGraph(valueDoc('colour', c)).should.be.false(String(c)); refused(valueDoc('colour', c)); });
			var unknown = refused(valueDoc('point', ['nope', 0, 0]));
			unknown.message.should.equal('Graph: "x.value" uses "nope", which is not a number node');
			unknown.port.should.equal('value');
		});

		it('reads a coordinate written as text only as a finite decimal number or an expression, refusing "Infinity", "NaN" and "0x10" by node, port and text', function () {
			['1.5', '-.5', '+2', '1e3', ' 7 '].forEach(function (c) { Graph.compile(valueDoc('point', [c, 0, 0])); });
			['Infinity', '-Infinity', '0x10', '0b1', '1e999'].forEach(function (c) {
				var e = refused(valueDoc('point', [c, 0, 0]));
				e.should.be.instanceof(GraphError);
				e.node.should.equal('x');
				e.port.should.equal('value');
				e.message.should.equal('Graph: "x.value" has "' + c + '", which is not a finite number; write a decimal number or an expression');
			});
			var nan = refused(valueDoc('domain', [0, 'NaN']));
			nan.node.should.equal('x');
			nan.port.should.equal('value');
			nan.message.should.equal('Graph: "x.value" uses "NaN", which is not a number node');
			refused(valueDoc('vector', [0, 'Infinity', 1])).message.should.containEql('"Infinity", which is not a finite number');
		});

		it('keeps a text byte for byte as its JSON string, in the schema as a string, and a colour as written', function () {
			var d = types();
			var text = d.nodes.t.in.value;
			JSON.parse(JSON.stringify(d)).nodes.t.in.value.should.equal(text);
			text.should.equal('line one "quoted"\néè ☃');
			Graph.schema().$defs.text.properties.in.properties.value.type.should.equal('string');
			should.not.exist(Wires.check('colour', d.nodes.c.in.value));
			d.nodes.c.in.value.should.equal('#A0b1C2');
			Graph.compile(d);
			refused(valueDoc('text', 7)).message.should.equal('Graph: "x.value" takes a text, but the value is not one: a text is a string; correct the value at "x.value"');
		});

		it('has the schema of a typed port with a default as the wire or its JSON form, with the default, and of one without as the wire alone', function () {
			var s = JSON.parse(JSON.stringify(Graph.schema())).$defs;
			var point = s.point.properties.in.properties.value;
			point.anyOf.length.should.equal(2);
			point.anyOf[0].pattern.should.equal(s['boolean.union'].properties.in.properties.a.pattern);
			point.anyOf[1].should.eql({ type : 'array', items : { type : ['number', 'string'] }, minItems : 3, maxItems : 3 });
			point.default.should.eql([0, 0, 0]);
			s.integer.properties.in.properties.value.default.should.equal(1);
			s.integer.properties.in.properties.value.anyOf[1].should.eql({ type : ['integer', 'string'] });
			s.colour.properties.in.properties.value.anyOf[1].pattern.should.equal('^#[0-9a-fA-F]{6}$');
			s.plane.properties.in.properties.value.anyOf[1].required.should.eql(['origin', 'x', 'y']);
			s.plane.properties.in.properties.value.anyOf[1].additionalProperties.should.be.false();
			s.curve.properties.in.properties.value.anyOf[1].additionalProperties.should.be.false();
			s['freeform.pipe'].properties.in.properties.path.should.not.have.property('anyOf');
		});

		it('keeps the released text ports as they were: inline text, kind text, and their schema', function () {
			var s = JSON.parse(JSON.stringify(Graph.schema())).$defs;
			s['finish.round'].properties.in.properties.edges.should.eql({ type : 'string', description : 'edges', default : '*' });
			s['finish.shell'].properties.in.properties.open.should.eql({ type : 'string', description : 'open faces', default : '' });
			s.expression.properties.in.properties.expr.should.eql({ type : 'string', description : 'expression', default : '1' });
			Graph.REGISTRY['finish/round'].inputs.edges.kind.should.equal('text');
			Graph.REGISTRY['expression'].inputs.expr.kind.should.equal('text');
		});
	});

	describe("conversions apply the table of version 1 and nothing else (#175)", function () {
		var nodes = function (extra) { return { version : 2, nodes : Object.assign({ b : { type : 'primitive/box' } }, extra), outputs : { s : '@b' } }; };

		it('accepts a point into a vector port, a number into a domain port and an integer into a number port', function () {
			Graph.compile(nodes({ p : { type : 'point' }, v : { type : 'vector', in : { value : '@p' } } }));
			Graph.compile(nodes({ n : { type : 'number' }, d : { type : 'domain', in : { value : '@n' } } }));
			var m = Graph.compile(nodes({ i : { type : 'integer', in : { value : 4 } }, w : { type : 'primitive/box', in : { width : '@i', height : '@i' } } }));
			m.parameters.should.eql({ i : 4 });
			m.features.w.max.should.eql(['(i) / 2', 15, 'i']);
		});

		it('refuses a vector into a point port, a number into an integer port and a curve into a surface port, with the no-conversion message', function () {
			var cases = [
				[{ v : { type : 'vector' }, x : { type : 'point', in : { value : '@v' } } }, 'x', 'v.value', 'a point', 'a vector'],
				[{ n : { type : 'number' }, x : { type : 'integer', in : { value : '@n' } } }, 'x', 'n.value', 'an integer', 'a number'],
				[{ c : { type : 'curve' }, x : { type : 'surface', in : { value : '@c' } } }, 'x', 'c.value', 'a surface', 'a curve'],
			];
			cases.forEach(function (c) {
				var e = refused(nodes(c[0]));
				e.should.be.instanceof(GraphError);
				e.node.should.equal('x');
				e.port.should.equal('value');
				e.message.should.equal('Graph: "x.value" takes ' + c[3] + ', but "' + c[2] + '" is ' + c[4] + ', and ' + c[4] + ' cannot become ' + c[3] + '; connect ' + c[3] + ' output instead');
			});
		});

		it('refuses the conversions that are not in the table, in every direction: nothing converts transitively or backwards', function () {
			var make = {
				number : { type : 'number' }, integer : { type : 'integer' }, boolean : { type : 'boolean' }, colour : { type : 'colour' }, domain : { type : 'domain' },
				point : { type : 'point' }, vector : { type : 'vector' }, plane : { type : 'plane' }, curve : { type : 'curve' }, surface : { type : 'surface' },
			};
			var consumers = ['integer', 'boolean', 'colour', 'domain', 'point', 'vector', 'plane', 'surface', 'curve'];
			var allowed = ['point>vector', 'number>domain'];
			Object.keys(make).forEach(function (from) {
				consumers.forEach(function (to) {
					var d = nodes({ src : make[from], x : { type : to, in : { value : '@src' } } });
					var fits = from == to || allowed.indexOf(from + '>' + to) >= 0;
					if (fits) Graph.compile(d);
					else refused(d).message.should.startWith('Graph: "x.value" takes ' + Wires.article(to) + ' ' + to + ', but "src.value" is ' + Wires.article(from) + ' ' + from);
				});
			});
		});

		it('refuses a text node wired into a number port, naming the node, the port, number and text; no port takes a text wire', function () {
			var e = refused(nodes({ t : { type : 'text', in : { value : 'hi' } }, c : { type : 'primitive/box', in : { width : '@t' } } }));
			e.node.should.equal('c');
			e.port.should.equal('width');
			e.message.should.equal('Graph: "c.width" takes a number, but "t.value" is a text, and a text cannot become a number; connect a number output instead');
			var taking = 0;
			Object.keys(Graph.REGISTRY).forEach(function (type) {
				Object.keys(Graph.REGISTRY[type].inputs).forEach(function (k) {
					var p = Graph.REGISTRY[type].inputs[k];
					if (p.kind == 'text') should.not.exist(Graph.portType(p), type + '.' + k);
					if (Graph.accepts(p, 'text').verdict != 'refused') taking++;
				});
			});
			taking.should.equal(0);
			// the text node's own value takes no wire either: "@a" in it is the text "@a"
			Graph.accepts(Graph.REGISTRY.text.inputs.value, 'text').verdict.should.equal('refused');
		});

		it('keeps every released number port a number (D-09)', function () {
			Graph.portType(Graph.REGISTRY['primitive/box'].inputs.width).should.equal('number');
			Object.keys(Graph.REGISTRY).forEach(function (type) {
				Object.keys(Graph.REGISTRY[type].inputs).forEach(function (k) {
					var p = Graph.REGISTRY[type].inputs[k];
					if (type != 'integer') p.kind.should.not.equal('integer', type + '.' + k);
				});
			});
		});

		it('writes the value-level message of the UI spec, and refuses a cycle of value wires', function () {
			Wires.failed({ node : 'a', port : 'plane', from : 'pl', out : 'value' }, 'plane', 'plane', 'its x axis has no length')
				.should.equal('Graph: "a.plane" takes a plane; converting "pl.value" from a plane failed: its x axis has no length; change the value at "pl.value" or connect another plane output');
			Wires.failed({ node : 'i', port : 'value', from : 'n', out : 'value' }, 'integer', 'number', 'it is 2.5')
				.should.equal('Graph: "i.value" takes an integer; converting "n.value" from a number failed: it is 2.5; change the value at "n.value" or connect another integer output');
			var e = refused(nodes({ a : { type : 'point', in : { value : '@c' } }, c : { type : 'point', in : { value : '@a' } } }));
			e.message.should.containEql('goes through itself');
		});
	});

	describe("an integer is a whole number (#175)", function () {
		var make = function (v, extra) { return { version : 2, nodes : Object.assign({ i : { type : 'integer', in : { value : v } }, b : { type : 'primitive/box' } }, extra), outputs : { s : '@b' } }; };

		it('accepts 0, -3 and 9007199254740991 and refuses 2.5 and 9007199254740992 at compile, naming the node, the port and the type', function () {
			[0, -3, 9007199254740991].forEach(function (v) { Graph.compile(make(v)).parameters.i.should.equal(v); });
			[2.5, 9007199254740992].forEach(function (v) {
				var e = refused(make(v));
				e.should.be.instanceof(GraphError);
				e.node.should.equal('i');
				e.type.should.equal('integer');
				e.port.should.equal('value');
				e.message.should.equal('Graph: "i.value" takes an integer, but it is ' + v + '; give a whole number');
			});
		});

		it('refuses at evaluate an expression that is not whole, naming the node, the port and the type, and evaluates one that is', function () {
			var d = make('n / 2', { n : { type : 'number', in : { value : 5 } } });
			var e;
			try { new Graph().evaluate(d); } catch (x) { e = x; }
			e.should.be.instanceof(GraphError);
			e.node.should.equal('i');
			e.type.should.equal('integer');
			e.port.should.equal('value');
			e.message.should.equal('Graph: "i.value" takes an integer, but it is 2.5; give a whole number');
			d.nodes.n.in.value = 4;
			var r = new Graph().evaluate(d);
			r.model.parameters.i.should.equal('(n / 2)');
			r.nodes.i.should.equal('parameter');
		});

		it('is named by expressions and read by number ports as itself', function () {
			var m = Graph.compile(make(3, { ex : { type : 'expression', in : { expr : 'i * 2' } } }));
			m.parameters.ex.should.equal('i * 2');
			new Graph().evaluate(make(3, { ex : { type : 'expression', in : { expr : 'i * 2' } } })).parameters.ex.should.equal(6);
		});
	});

	describe("a literal is never read by name from what a document parses (T-04-03, T-04-04)", function () {
		var valueDoc = function (type, v) { return { version : 2, nodes : { b : { type : 'primitive/box' }, x : { type : type, in : { value : v } } }, outputs : { s : '@b' } }; };

		it('refuses a plane that carries a "__proto__" key and leaves Object.prototype alone', function () {
			var plane = JSON.parse('{"origin":[0,0,0],"x":[1,0,0],"y":[0,1,0],"__proto__":{"polluted":1}}');
			var e = refused(valueDoc('plane', plane));
			e.message.should.containEql('"__proto__" is not a key of a plane');
			should.not.exist(({}).polluted);
			should.not.exist(Object.prototype.polluted);
			var curve = JSON.parse('{"degree":1,"knots":[0,0,1,1],"points":[[0,0,0],[1,0,0]],"constructor":{"prototype":{"polluted":1}}}');
			refused(valueDoc('curve', curve)).message.should.containEql('"constructor" is not a key of a curve');
			should.not.exist(({}).polluted);
		});

		it('refuses a degree above 11, more than 10 000 control points and a surface grid beyond 100 by 100, with the bound in the message', function () {
			var line = function (n, p) {
				var points = [], knots = [];
				for (var i = 0; i < n; i++) points.push([i, 0, 0]);
				for (var j = 0; j <= p; j++) knots.push(0);
				for (var k = 1; k < n - p; k++) knots.push(k);
				for (var l = 0; l <= p; l++) knots.push(Math.max(1, n - p));
				return { degree : p, knots : knots, points : points };
			};
			Graph.compile(valueDoc('curve', line(12, 11)));
			refused(valueDoc('curve', line(14, 12))).message.should.containEql('from 1 to 11');
			Graph.compile(valueDoc('curve', line(10000, 1)));
			refused(valueDoc('curve', line(10001, 1))).message.should.containEql('up to 10000 points');
			var grid = function (n) {
				var row = [], knots = [0, 0];
				for (var i = 0; i < n; i++) row.push([i, 0, 0]);
				for (var k = 1; k < n - 1; k++) knots.push(k);
				knots.push(n - 1, n - 1);
				return { degreeU : 1, degreeV : 1, knotsU : knots, knotsV : knots, points : row.map(function () { return row; }) };
			};
			Graph.compile(valueDoc('surface', grid(100)));
			refused(valueDoc('surface', grid(101))).message.should.containEql('to 100 rows');
			validGraph(valueDoc('curve', line(14, 12))).should.be.false();
		});
	});

	describe("the format is the same bytes when it is made twice (#175)", function () {
		it('lists its types and conversions in a fixed order and makes the same schema every time', function () {
			JSON.stringify(Graph.schema()).should.equal(JSON.stringify(Graph.schema()));
			Wires.TYPES.slice().should.eql(['point', 'vector', 'plane', 'domain', 'curve', 'surface', 'solid', 'mesh', 'number', 'integer', 'boolean', 'text', 'colour', 'sketch', 'region']);
			var defs = Object.keys(Graph.schema().$defs);
			defs.indexOf('integer').should.be.lessThan(defs.indexOf('surface'));
			defs.slice(defs.indexOf('integer'), defs.indexOf('integer') + 10).should.eql(['integer', 'boolean', 'text', 'colour', 'domain', 'point', 'vector', 'plane', 'curve', 'surface']);
		});
	});

	describe("lines, arcs, circles and NURBS curves feed pipes and sweeps, equal to the inline form (#175)", function () {
		var kinds = function () { return read('test/fixtures/wires/curve-kinds.graph.json'); };
		var kindsInline = function () { return read('test/fixtures/wires/curve-kinds-inline.graph.json'); };
		// a coordinate of a compiled sample, which is a number or an expression over the model's parameters
		var scopeOf = function (model) { return lib.Model.parameters(model.parameters || {}); };
		var at = function (v, scope) { return typeof v == 'number' ? v : lib.Expr.evaluate(v, scope); };
		var evaluated = function (model, list) {
			var scope = scopeOf(model);
			return list.map(function (p) { return p.map(function (c) { return at(c, scope); }); });
		};
		var railOf = function (doc, name) { var m = Graph.compile(doc, { output : name }); return evaluated(m, m.features[name].rail || m.features[name].through); };
		var worst = function (a, b) {
			a.length.should.equal(b.length);
			var w = 0;
			a.forEach(function (p, i) { for (var k = 0; k < 3; k++) w = Math.max(w, Math.abs(p[k] - b[i][k])); });
			return w;
		};
		var genus = function (mesh) { return 1 - (mesh.vertices.length - mesh.triangles.length / 2) / 2; };
		var manifold = async function (r) {
			var rep = r.result.mesh.checkClosedManifold();
			rep.closedManifold.should.be.true();
			rep.boundaryEdges.should.equal(0);
			var Module = (await import('manifold-3d')).default;
			var wasm = await Module();
			wasm.setup();
			var m = new wasm.Manifold(new wasm.Mesh(r.result.mesh.toManifoldMesh()));
			try { m.status().should.equal('NoError'); } finally { m.delete(); }
		};

		it('has curve/line, curve/arc, curve/circle and mesh/from-solid in the registry and 128 definitions in the schema (the sketch node\'s since #323, freeform/vessel\'s gone since #416)', function () {
			['curve/line', 'curve/arc', 'curve/circle'].forEach(function (t) { Graph.REGISTRY[t].outputs.should.eql({ curve : 'curve' }); Graph.REGISTRY[t].category.should.equal('curve'); });
			Graph.REGISTRY['mesh/from-solid'].outputs.should.eql({ mesh : 'mesh' });
			Graph.REGISTRY['mesh/from-solid'].category.should.equal('mesh');
			Object.keys(Graph.REGISTRY['curve/arc'].inputs).should.eql(['plane', 'radius', 'angles']);
			Graph.REGISTRY['curve/arc'].inputs.angles.value.should.eql([0, 90]);
			var defs = read('schema/graph.v2.schema.json').$defs;
			Object.keys(defs).length.should.equal(128);
			['curve.line', 'curve.arc', 'curve.circle', 'mesh.from-solid'].forEach(function (k) { should.exist(defs[k], k); });
			[kinds(), kindsInline()].forEach(function (d) { if (!validGraph(d)) throw new Error(ajv.errorsText(validGraph.errors)); });
		});

		it('goes up the lattice for free: every curve kind into a curve port is exact, into a point or a surface port refused', function () {
			var pipe = Graph.REGISTRY['freeform/pipe'].inputs.path;
			['curve/function', 'curve/line', 'curve/arc', 'curve/circle', 'curve'].forEach(function (t) {
				var out = Graph.REGISTRY[t].outputs.curve || Graph.REGISTRY[t].outputs.value;
				out.should.equal('curve');
				Graph.accepts(pipe, out).should.eql({ verdict : 'exact' });
			});
			var d = { version : 2, nodes : { b : { type : 'primitive/box' }, c : { type : 'curve/arc' }, p : { type : 'point', in : { value : '@c' } } }, outputs : { s : '@b' } };
			refused(d).message.should.equal('Graph: "p.value" takes a point, but "c.curve" is a curve, and a curve cannot become a point; connect a point output instead');
			d.nodes.p = { type : 'curve/line', in : { from : '@c' } };
			var e = refused(d);
			e.node.should.equal('p');
			e.port.should.equal('from');
			e.message.should.startWith('Graph: "p.from" takes a point, but "c.curve" is a curve');
		});

		['tube', 'groove'].forEach(function (name) {
			it('feeds the arc into ' + name + ' like its inline twin: rail samples within 1e-12, volumes within 1e-12 relative, the same face names, a closed 2-manifold', async function () {
				var a = railOf(kinds(), name), b = railOf(kindsInline(), name);
				a.length.should.equal(name == 'tube' ? 24 : 65);
				worst(a, b).should.be.belowOrEqual(1e-12);
				var ra = new Graph().evaluate(kinds(), { output : name }), rb = new Graph().evaluate(kindsInline(), { output : name });
				var va = ra.result.report.volume, vb = rb.result.report.volume;
				va.should.be.greaterThan(0);
				Math.abs(va - vb).should.be.belowOrEqual(1e-12 * Math.abs(vb));
				ra.faceNames.should.eql(rb.faceNames);
				ra.faceNames.length.should.be.greaterThan(0);
				await manifold(ra);
			});
		});

		it('feeds the circle into a closed sweep like its inline twin: 64 samples within 1e-12, no end tangents, the same volume and face names, a closed 2-manifold of genus 1', async function () {
			var wired = Graph.compile(kinds(), { output : 'ring' }), twin = Graph.compile(kindsInline(), { output : 'ring' });
			wired.features.ring.rail.length.should.equal(64);
			twin.features.ring.rail.length.should.equal(64);
			should.not.exist(wired.features.ring.tangents);
			should.not.exist(twin.features.ring.tangents);
			wired.features.ring.closed.should.be.true();
			worst(evaluated(wired, wired.features.ring.rail), evaluated(twin, twin.features.ring.rail)).should.be.belowOrEqual(1e-12);
			var ra = new Graph().evaluate(kinds(), { output : 'ring' }), rb = new Graph().evaluate(kindsInline(), { output : 'ring' });
			Math.abs(ra.result.report.volume - rb.result.report.volume).should.be.belowOrEqual(1e-12 * rb.result.report.volume);
			ra.faceNames.should.eql(rb.faceNames);
			genus(ra.result.mesh).should.equal(1);
			await manifold(ra);
		});

		it('feeds the line into a pipe at exactly [0, 0, 0], [7.5, 10, 0], [15, 20, 0], [22.5, 30, 0], [30, 40, 0], and a degree 1 curve literal within 1e-12 of its straight pieces', function () {
			var m = Graph.compile(kinds(), { output : 'line_tube' });
			m.features.line_tube.through.should.eql([[0, 0, 0], [7.5, 10, 0], [15, 20, 0], [22.5, 30, 0], [30, 40, 0]]);
			var P = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [20, 10, 0]];
			var through = evaluated(m, m.features.poly_tube.through);
			through.length.should.equal(7);
			through.forEach(function (p, i) {
				var u = 3 * (i / 6), j = Math.min(Math.floor(u), 2), f = u - j;
				for (var k = 0; k < 3; k++) Math.abs(p[k] - (P[j][k] + f * (P[j + 1][k] - P[j][k]))).should.be.belowOrEqual(1e-12);
			});
		});

		it('a rational quadratic circle on a wire feeds a closed sweep: every sample equals Eval.rationalCurvePoint within 1e-12 and lies on curve/circle\'s ring', async function () {
			var d = kinds(), lit = d.nodes.nurbs_circle.in.value;
			var curve = new lib.NurbsCurveData(lit.degree, lit.knots, lib.Eval.homogenize1d(lit.points, lit.weights || null));
			var k = lit.knots, p = lit.degree, mm = k.length - 1;
			var m = Graph.compile(d, { output : 'nurbs_ring' });
			var rail = evaluated(m, m.features.nurbs_ring.rail), ring = railOf(d, 'ring');
			rail.length.should.equal(64);
			m.features.nurbs_ring.closed.should.be.true();
			should.not.exist(m.features.nurbs_ring.tangents);
			var largest = 0;
			rail.forEach(function (q, i) {
				var u = k[p] + (i / 64) * (k[mm - p] - k[p]);
				var want = lib.Eval.rationalCurvePoint(curve, u);
				for (var c = 0; c < 3; c++) { Math.abs(q[c] - want[c]).should.be.belowOrEqual(1e-12); largest = Math.max(largest, Math.abs(q[c] - want[c])); }
				Math.abs(Math.hypot(q[0], q[1]) - 15).should.be.belowOrEqual(1e-12);
				Math.abs(q[2]).should.be.belowOrEqual(1e-12);
			});
			largest.should.be.belowOrEqual(1e-12);
			for (var i = 0; i < 64; i += 8) for (var c = 0; c < 3; c++) Math.abs(rail[i][c] - ring[i][c]).should.be.belowOrEqual(1e-12);
			var rn = new Graph().evaluate(d, { output : 'nurbs_ring' }), rr = new Graph().evaluate(d, { output : 'ring' });
			Math.abs(rn.result.report.volume - rr.result.report.volume).should.be.belowOrEqual(1e-5 * rr.result.report.volume);
			genus(rn.result.mesh).should.equal(genus(rr.result.mesh));
			await manifold(rn);
		});

		it('a cubic NURBS on a wire feeds a pipe: every sample, one on each interior knot, equals Eval.rationalCurvePoint within 1e-12', async function () {
			var d = kinds(), lit = d.nodes.cubic.in.value;
			var curve = new lib.NurbsCurveData(lit.degree, lit.knots, lib.Eval.homogenize1d(lit.points, null));
			var k = lit.knots, p = lit.degree, mm = k.length - 1;
			var m = Graph.compile(d, { output : 'cubic_tube' });
			var through = evaluated(m, m.features.cubic_tube.through);
			through.length.should.equal(9);
			var u = function (i) { return k[p] + (i / 8) * (k[mm - p] - k[p]); };
			// the samples at i = 2 and 6 are the interior knots 1 and 3, and the last the end knot 4: exactly
			(u(2) === 1).should.be.true();
			(u(6) === 3).should.be.true();
			(u(8) === 4).should.be.true();
			through.forEach(function (q, i) {
				var want = lib.Eval.rationalCurvePoint(curve, u(i));
				for (var c = 0; c < 3; c++) Math.abs(q[c] - want[c]).should.be.belowOrEqual(1e-12);
			});
			for (var c = 0; c < 3; c++) { Math.abs(through[0][c] - [0, 0, 0][c]).should.be.belowOrEqual(1e-12); Math.abs(through[8][c] - [50, 10, 0][c]).should.be.belowOrEqual(1e-12); }
			await manifold(new Graph().evaluate(d, { output : 'cubic_tube' }));
		});

		it('makes the axes of a plane unit, whatever their length, and follows number nodes through expressions', function () {
			var sample = function (arc, t, nodes) {
				var d = { version : 2, nodes : Object.assign({ c : arc, p : { type : 'freeform/pipe', in : { path : '@c', samples : 3 } } }, nodes || {}), outputs : { p : '@p' } };
				var m = Graph.compile(d);
				return evaluated(m, m.features.p.through)[t];
			};
			// x of length 2 and y of length 5, at right angles: the arc still runs along unit axes, 10 from the origin
			var lean = { origin : [1, 2, 3], x : [0, 2, 0], y : [0, 0, 5] };
			var q = sample({ type : 'curve/arc', in : { plane : lean, radius : 10, angles : [0, 90] } }, 2);
			[q[0], q[1], q[2]].forEach(function (v, i) { Math.abs(v - [1, 2, 13][i]).should.be.belowOrEqual(1e-12); });
			var h = sample({ type : 'curve/arc', in : { plane : lean, radius : 10, angles : [0, 90] } }, 0);
			[h[0], h[1], h[2]].forEach(function (v, i) { Math.abs(v - [1, 12, 3][i]).should.be.belowOrEqual(1e-12); });
			// the same plane written with number nodes gives the same numbers, as expressions over them
			var wired = { origin : ['ox', 2, 3], x : [0, 'sx', 0], y : [0, 0, 5] };
			var nodes = { ox : { type : 'number', in : { value : 1 } }, sx : { type : 'number', in : { value : 2 } } };
			var d = { version : 2, nodes : Object.assign({ c : { type : 'curve/arc', in : { plane : wired, radius : 10, angles : [0, 90] } }, p : { type : 'freeform/pipe', in : { path : '@c', samples : 3 } } }, nodes), outputs : { p : '@p' } };
			var m = Graph.compile(d);
			(typeof m.features.p.through[1][0]).should.equal('string');
			evaluated(m, m.features.p.through).forEach(function (r, i) { for (var c = 0; c < 3; c++) Math.abs(r[c] - sample({ type : 'curve/arc', in : { plane : lean, radius : 10, angles : [0, 90] } }, i)[c]).should.be.belowOrEqual(1e-12); });
			// a number on the angles port is the domain from 0 to it
			var viaNumber = Graph.compile({ version : 2, nodes : { a : { type : 'number', in : { value : 90 } }, c : { type : 'curve/arc', in : { radius : 10, angles : '@a' } },
				p : { type : 'freeform/pipe', in : { path : '@c', samples : 3 } } }, outputs : { p : '@p' } });
			var literal = Graph.compile({ version : 2, nodes : { c : { type : 'curve/arc', in : { radius : 10, angles : [0, 90] } }, p : { type : 'freeform/pipe', in : { path : '@c', samples : 3 } } }, outputs : { p : '@p' } });
			worst(evaluated(viaNumber, viaNumber.features.p.through), evaluated(literal, literal.features.p.through)).should.be.belowOrEqual(1e-12);
		});

		it('refuses a plane whose y is not at right angles to x: written on a port, wired, on transform/place, in a model frame, and through parameters', function () {
			var skew = { origin : [0, 0, 0], x : [1, 0, 0], y : [1, 1, 0] };
			// on an arc's own plane port, naming the arc and the port (the arc used by a pipe, so it is built)
			var e = refused({ version : 2, nodes : { a : { type : 'curve/arc', in : { plane : skew, radius : 5, angles : [0, 90] } }, p : { type : 'freeform/pipe', in : { path : '@a', samples : 3 } } }, outputs : { s : '@p' } });
			e.should.be.instanceof(GraphError); e.node.should.equal('a'); e.port.should.equal('plane');
			e.message.should.match(/its y axis is at 45° to its x axis, not at right angles/);
			// wired from a plane node
			e = refused({ version : 2, nodes : { b : { type : 'primitive/box' }, pl : { type : 'plane', in : { value : skew } }, a : { type : 'curve/circle', in : { plane : '@pl' } } }, outputs : { s : '@b' } });
			e.node.should.equal('a'); e.message.should.match(/at 45° to its x axis/);
			// transform/place on a solid, when it is built, naming the node
			e = (function () { try { new Graph().evaluate({ version : 2, nodes : { b : { type : 'primitive/box' }, t : { type : 'transform/place', in : { of : '@b', ux : 1, uy : 0, uz : 0, vx : 1, vy : 1, vz : 0 } } }, outputs : { s : '@t' } }); } catch (x) { return x; } return null; })();
			should.exist(e, 'a skewed place is refused');
			e.node.should.equal('t'); e.message.should.match(/a frame is skewed: its y axis is at 45° to its x axis, not at right angles/);
			// a model document's frame, at evaluation
			(function () { new Model().evaluate({ version : 1, parameters : {}, features : { b : { type : 'box', size : [1, 1, 1] }, t : { type : 'transform', of : 'b', frame : { origin : [0, 0, 0], x : [1, 0, 0], y : [1, 1, 0] } } }, output : 't' }); })
				.should.throw(/a frame is skewed: its y axis is at 45°/);
			// through parameters: square at a = 0, skewed once a changes (as a customizer would set it)
			var turned = { version : 2, nodes : { a : { type : 'number', in : { value : 0 } }, b : { type : 'primitive/box' },
				c : { type : 'curve/circle', in : { plane : { origin : [0, 0, 0], x : [1, 0, 0], y : ['sin(a)', 'cos(a)', 0] }, radius : 3 } },
				p : { type : 'freeform/pipe', in : { path : '@c', samples : 8 } } }, outputs : { s : '@b' } };
			Graph.compile(turned);
			e = (function () { try { Graph.compile(turned, { set : { a : 0.5 } }); } catch (x) { return x; } return null; })();
			should.exist(e, 'a skew from a parameter is refused');
			e.node.should.equal('c'); e.message.should.match(/its y axis is at 61\.35\d*° to its x axis/);
			// a plane facing any way, its axes square, is accepted: a frame along a helix at t = 1
			var t = 1, tx = [-Math.sin(t), Math.cos(t), 0.2], n = [-Math.cos(t), -Math.sin(t), 0];
			Graph.compile({ version : 2, nodes : { b : { type : 'primitive/box' }, a : { type : 'curve/circle', in : { plane : { origin : [Math.cos(t), Math.sin(t), 0.2 * t], x : n, y : tx }, radius : 1 } } }, outputs : { s : '@b' } });
		});

		it('checks a component\'s plane at each instance\'s values: refused when the instance skews it, naming the path, and built when it squares it', function () {
			// the component: a circle whose plane's y leans by its number "a", along a pipe
			var comp = function (a) { return { version : 2, nodes : { a : { type : 'number', in : { value : a } },
				c : { type : 'curve/circle', in : { plane : { origin : [0, 0, 0], x : [1, 0, 0], y : ['a', 1, 0] }, radius : 3 } },
				p : { type : 'freeform/pipe', in : { path : '@c', samples : 8 } } }, outputs : { s : '@p' } }; };
			var use = function (a, value) { return { version : 2, components : { k : comp(a) }, nodes : { q : { type : 'number', in : { value : value } },
				i : { type : 'component', use : '#k', in : { a : 'q' } } }, outputs : { s : '@i.s' } }; };
			// square by default, skewed by the instance (a = 1: y = (1, 1, 0), at 45 degrees)
			var e = refused(use(0, 1));
			e.node.should.equal('i/c'); e.port.should.equal('plane');
			e.message.should.match(/its y axis is at 45° to its x axis, not at right angles/);
			// and through a setting, as a customizer would give it
			e = (function () { try { Graph.compile(use(0, 0), { set : { q : 1 } }); } catch (x) { return x; } return null; })();
			should.exist(e, 'a setting that skews a component\'s plane is refused');
			e.node.should.equal('i/c');
			// skewed by default, squared by the instance: built, with the volume of the same pipe written with its plane square
			var built = new Graph().evaluate(use(1, 0)).result.report.volume;
			var direct = new Graph().evaluate(comp(0)).result.report.volume;
			built.should.be.above(0);
			Math.abs(built - direct).should.be.belowOrEqual(1e-12 * direct);
		});

		it('refuses a plane with no x axis or a y along x, naming the arc, its port plane and the plane\'s node', function () {
			var nodes = function (plane) { return { version : 2, nodes : { b : { type : 'primitive/box' }, pl : { type : 'plane', in : { value : plane } }, a : { type : 'curve/circle', in : { plane : '@pl' } } }, outputs : { s : '@b' } }; };
			var e = refused(nodes({ origin : [0, 0, 0], x : [0, 0, 0], y : [0, 1, 0] }));
			e.should.be.instanceof(GraphError);
			e.node.should.equal('a');
			e.port.should.equal('plane');
			e.message.should.equal('Graph: "a.plane" takes a plane; converting "pl.value" from a plane failed: its x axis has no length; change the value at "pl.value" or connect another plane output');
			refused(nodes({ origin : [0, 0, 0], x : [1, 0, 0], y : [2, 0, 0] })).message.should.containEql('its y axis lies along its x axis');
			// axes at right angles, of any length, are accepted
			Graph.compile(nodes({ origin : [0, 0, 0], x : [1, 0, 0], y : [0, 3, 0] }));
		});

		it('has Solid to mesh: a node that builds nothing, whose mesh no solid port takes, and a lossy wire refused with its name', function () {
			var d = { version : 2, nodes : { b : { type : 'primitive/box' }, m : { type : 'mesh/from-solid', in : { of : '@b', tolerance : 0.05 } } }, outputs : { s : '@b' } };
			var compiled = Graph.compile(d);
			Object.keys(compiled.features).should.eql(['b']);
			Object.keys(compiled.parameters).should.eql([]);
			var r = new Graph().evaluate(d);
			r.nodes.m.should.equal('parameter');
			var e = refused({ version : 2, nodes : { b : { type : 'primitive/box' }, m : { type : 'mesh/from-solid', in : { of : '@b' } }, u : { type : 'boolean/union', in : { a : '@m', b : '@b' } } }, outputs : { s : '@u' } });
			e.message.should.equal('Graph: "u.a" takes a solid, but "m.mesh" is a mesh, and a mesh cannot become a solid; connect a solid output instead');
			Object.keys(Graph.REGISTRY).forEach(function (t) {
				Object.keys(Graph.REGISTRY[t].inputs).forEach(function (k) {
					var p = Graph.REGISTRY[t].inputs[k];
					if (Graph.portType(p) == 'solid') Graph.accepts(p, 'mesh').verdict.should.equal('refused');
				});
			});
			var lossy = Graph.accepts({ kind : 'mesh', label : 'mesh' }, 'solid');
			lossy.verdict.should.equal('refused');
			lossy.why.should.equal('lossy');
			lossy.conversion.converter.should.equal('mesh/from-solid');
			var missing = refused({ version : 2, nodes : { b : { type : 'primitive/box' }, m : { type : 'mesh/from-solid' } }, outputs : { s : '@b' } });
			missing.node.should.equal('m');
			missing.port.should.equal('of');
			missing.message.should.equal('Graph: "m.of" (solid) needs a solid');
		});

		it('refuses a required typed port left unwired, naming its type', function () {
			var port = Graph.REGISTRY['freeform/pipe'].inputs.path;
			port.optional = false;
			try {
				var e = refused({ version : 2, nodes : { p : { type : 'freeform/pipe' } }, outputs : { s : '@p' } });
				e.node.should.equal('p');
				e.port.should.equal('path');
				e.message.should.equal('Graph: "p.path" (path) needs a curve');
			} finally { port.optional = true; }
			Graph.compile({ version : 2, nodes : { p : { type : 'freeform/pipe' } }, outputs : { s : '@p' } });
		});
	});

	describe("transforms take a curve, a surface or a mesh beside the solid (#175, D-12)", function () {
		var geometry = function () { return read('test/fixtures/wires/geometry.graph.json'); };
		var MOVES = ['transform/move', 'transform/rotate', 'transform/scale', 'transform/place'];
		var scopeOf = function (model) { return lib.Model.parameters(model.parameters || {}); };
		var at = function (v, scope) { return typeof v == 'number' ? v : lib.Expr.evaluate(v, scope); };
		var evaluated = function (model, list) {
			var scope = scopeOf(model);
			return list.map(function (p) { return p.map(function (c) { return at(c, scope); }); });
		};
		// the 9 samples (t = 0, 1/8, ..., 1) of the curve a node gives, as a pipe through it takes them
		var samplesOf = function (doc, id) {
			var d = JSON.parse(JSON.stringify(doc));
			d.nodes.probe = { type : 'freeform/pipe', in : { path : '@' + id + (/^transform\//.test(d.nodes[id].type) ? '.geometry' : ''), radius : 1, samples : 9 } };
			var m = Graph.compile(d, { output : '@probe' });
			return evaluated(m, m.features.probe.through);
		};
		var worst = function (a, b) {
			a.length.should.equal(b.length);
			var w = 0;
			a.forEach(function (p, i) { for (var k = 0; k < 3; k++) w = Math.max(w, Math.abs(p[k] - b[i][k])); });
			return w;
		};
		// the affine map each transform of the tests is, written here from its definition and not from the compiler
		var rad = 30 * Math.PI / 180;
		var MAPS = {
			move : function (p) { return [p[0] + 5, p[1] - 3, p[2] + 2]; },
			rotate : function (p) { return [Math.cos(rad) * p[0] + Math.sin(rad) * p[2], p[1], -Math.sin(rad) * p[0] + Math.cos(rad) * p[2]]; },
			scale : function (p) { return [-1.5 * p[0], -1.5 * p[1], -1.5 * p[2]]; },
			// origin (1, 2, 3), u = (0, 1, 0), v = (0, 0, 1): x -> u, y -> v, z -> u x v = (1, 0, 0)
			place : function (p) { return [1 + p[2], 2 + p[0], 3 + p[1]]; }
		};
		var TRANSFORMS = {
			move : { type : 'transform/move', in : { x : 5, y : -3, z : 2 } },
			rotate : { type : 'transform/rotate', in : { axis : 'y', degrees : 30 } },
			scale : { type : 'transform/scale', in : { factor : -1.5 } },
			place : { type : 'transform/place', in : { x : 1, y : 2, z : 3, ux : 0, uy : 1, uz : 0, vx : 0, vy : 0, vz : 1 } }
		};
		var ORIGINALS = {
			arc : { type : 'curve/arc', in : { plane : { origin : [1, 2, 3], x : [1, 0, 0], y : [0, 0.6, 0.8] }, radius : '@r', angles : [20, 250] } },
			line : { type : 'curve/line', in : { from : [1, 2, 3], to : [-7, 4, 0.5] } },
			literal : { type : 'curve', in : { value : { degree : 3, knots : [0, 0, 0, 0, 1, 1, 1, 1], points : [[0, 0, 0], [10, 20, 3], [30, -10, 6], [40, 10, 9]] } } },
			function : { type : 'curve/function', in : { x : '20 * cos(2 * pi * t) + r', y : '12 * sin(3 * t)', z : '30 * t' } },
			circle : { type : 'curve/circle', in : { plane : { origin : [0, 0, 1], x : [1, 0, 0], y : [0, 1, 0] }, radius : 6 } }
		};
		var base = function () { return { version : 2, nodes : { r : { type : 'number', in : { value : 7 } }, box : { type : 'primitive/box' } }, outputs : { s : '@box' } }; };

		it('keeps the released ports of the four transforms and adds an optional geometry input and a geometry output after them', function () {
			MOVES.forEach(function (t) {
				var T = Graph.REGISTRY[t];
				T.inputs.of.should.eql({ kind : 'solid', label : 'solid' });
				Object.keys(T.outputs).should.eql(['solid', 'geometry']);
				T.outputs.solid.should.equal('solid');
				T.outputs.geometry.should.equal('geometry');
				T.inputs.geometry.should.eql({ kind : 'geometry', label : 'geometry', kinds : ['curve', 'surface', 'mesh'], optional : true, replaces : ['of'] });
				var keys = Object.keys(T.inputs);
				keys[0].should.equal('of');
				keys[keys.length - 1].should.equal('geometry');
				T.help.should.match(/curve/);
				T.help.should.match(/surface/);
				T.help.should.match(/mesh/);
				T.help.should.match(/"of"/);
			});
		});

		it('writes the geometry port in the schema as the wire form, saying a solid goes to "of"', function () {
			var defs = read('schema/graph.v2.schema.json').$defs;
			MOVES.forEach(function (t) {
				var g = defs[t.replace('/', '.')].properties.in.properties.geometry;
				g.type.should.equal('string');
				g.pattern.should.equal(defs[t.replace('/', '.')].properties.in.properties.of.pattern);
				g.description.should.equal('geometry: a curve, a surface or a mesh, "@node"; a solid goes to "of"');
				should.not.exist(defs[t.replace('/', '.')].properties.in.properties.of.anyOf);
			});
			if (!validGraph(geometry())) throw new Error(ajv.errorsText(validGraph.errors));
		});

		it('compiles a box moved through "of" to the model feature it always compiled to, and builds a union with it', function () {
			var d = { version : 2, nodes : { b : { type : 'primitive/box' }, m : { type : 'transform/move', in : { of : '@b', x : 3, y : -1, z : 0.5 } },
				c : { type : 'primitive/box' }, u : { type : 'boolean/union', in : { a : '@m', b : '@c' } } }, outputs : { u : '@u' } };
			var c = Graph.compile(d);
			c.features.m.should.eql({ type : 'transform', of : 'b', translate : [3, -1, 0.5] });
			var r = new Graph().evaluate(geometry(), { output : 'union' });
			r.nodes.mb.should.equal('built');
			r.result.mesh.checkClosedManifold().closedManifold.should.be.true();
			// the box 20 x 10 x 5 and the cube 10 x 10 x 10, the first moved by 10 along x: they overlap in 5 x 10 x 5
			Math.abs(r.result.report.volume - (1000 + 1000 - 250)).should.be.belowOrEqual(1e-6 * 1750);
		});

		Object.keys(ORIGINALS).forEach(function (kind) {
			Object.keys(TRANSFORMS).forEach(function (xf) {
				it('gives a ' + kind + ' through ' + xf + '.geometry the exact image of the ' + kind + ': 9 samples within 1e-12', function () {
					var d = base();
					d.nodes.c = ORIGINALS[kind];
					d.nodes.t = JSON.parse(JSON.stringify(TRANSFORMS[xf]));
					d.nodes.t.in.geometry = '@c';
					var was = samplesOf(d, 'c'), now = samplesOf(d, 't');
					was.length.should.equal(9);
					var want = was.map(MAPS[xf]);
					worst(now, want).should.be.belowOrEqual(1e-12);
					// a transform changes where the curve is: some sample moved
					worst(now, was).should.be.greaterThan(1e-3);
				});
			});
		});

		it('gives the transformed curve of a moved move the image under both maps, in order', function () {
			var d = geometry();
			var was = samplesOf(d, 'a'), now = samplesOf(d, 'm2');
			worst(now, was.map(function (p) { return [p[0] + 6, p[1] - 3, p[2] + 2]; })).should.be.belowOrEqual(1e-12);
		});

		it('keeps an arc an arc: a mirrored arc is the same circle of radius |factor| r about the scaled centre, in a plane of unit axes', function () {
			var d = geometry();
			var c = Graph.compileValues(d).filter(function (v) { return v.node == 'sc'; })[0];
			c.type.should.equal('curve');
			c.kind.should.equal('arc');
			c.value.kind.should.equal('arc');
			var scope = scopeOf(Graph.compile(d));
			var len = function (v) { return Math.hypot(at(v[0], scope), at(v[1], scope), at(v[2], scope)); };
			len(c.value.plane.x).should.be.within(1 - 1e-12, 1 + 1e-12);
			len(c.value.plane.y).should.be.within(1 - 1e-12, 1 + 1e-12);
			at(c.value.radius, scope).should.be.within(12 - 1e-12, 12 + 1e-12);
		});

		it('moves every control point of a surface by exactly (0, 0, 7)', function () {
			var lit = { degreeU : 2, degreeV : 1, knotsU : [0, 0, 0, 1, 1, 1], knotsV : [0, 0, 1, 1],
				points : [[[0, 0, 0], [0, 10, 1]], [[5, 0, 2], [5, 10, 3.5]], [[10, 0, 0], [10, 10, -1]]], weights : [[1, 1], [0.5, 2], [1, 1]] };
			var d = { version : 2, nodes : { s : { type : 'surface', in : { value : lit } }, m : { type : 'transform/move', in : { geometry : '@s', z : 7 } }, b : { type : 'primitive/box' } }, outputs : { o : '@b' } };
			var v = Graph.compileValues(d).filter(function (x) { return x.node == 'm'; })[0];
			v.type.should.equal('surface');
			var moved = v.value;
			moved.points.length.should.equal(3);
			moved.points.forEach(function (row, i) { row.forEach(function (p, j) { p.should.eql([lit.points[i][j][0], lit.points[i][j][1], lit.points[i][j][2] + 7]); }); });
			moved.weights.should.eql(lit.weights);
			moved.knotsU.should.eql(lit.knotsU);
			moved.degreeU.should.equal(2);
		});

		it('keeps a mesh as the source mesh with the rows of the map appended, for evaluation', function () {
			var v = Graph.compileValues(geometry()).filter(function (x) { return x.node == 'mm'; })[0];
			v.type.should.equal('mesh');
			v.value.kind.should.equal('from-solid');
			v.value.of.should.equal('box');
			v.value.maps.should.eql([[[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 4]]]);
		});

		it('refuses a point at "geometry", naming the kinds and the point', function () {
			var d = base();
			d.nodes.p = { type : 'point' };
			d.nodes.m = { type : 'transform/move', in : { geometry : '@p' } };
			var e = refused(d);
			e.node.should.equal('m');
			e.port.should.equal('geometry');
			e.message.should.equal('Graph: "m.geometry" takes a curve, a surface or a mesh, but "p.value" is a point; connect a curve, a surface or a mesh output instead');
		});

		it('refuses a solid at "geometry", naming "m.of" as where it goes', function () {
			var d = base();
			d.nodes.m = { type : 'transform/rotate', in : { geometry : '@box' } };
			var e = refused(d);
			e.node.should.equal('m');
			e.port.should.equal('geometry');
			e.message.should.equal('Graph: "m.geometry" takes a curve, a surface or a mesh, but "box.solid" is a solid; wire it into "m.of" instead');
		});

		it('refuses "of" and "geometry" together, naming "of" as the input that would be ignored', function () {
			var d = base();
			d.nodes.c = ORIGINALS.line;
			d.nodes.m = { type : 'transform/scale', in : { of : '@box', geometry : '@c' } };
			var e = refused(d);
			e.node.should.equal('m');
			e.port.should.equal('geometry');
			e.message.should.equal('Graph: "m.geometry" is wired, so "m.of" would be ignored; remove of from "m" or the wire');
		});

		it('keeps the released message when neither is given', function () {
			var d = base();
			d.nodes.m = { type : 'transform/place' };
			var e = refused(d);
			e.node.should.equal('m');
			e.port.should.equal('of');
			e.message.should.equal('Graph: "m.of" (solid) needs a solid');
		});

		it('refuses a moved curve wired into a union, naming curve and solid', function () {
			var d = base();
			d.nodes.c = ORIGINALS.line;
			d.nodes.m = { type : 'transform/move', in : { geometry : '@c' } };
			d.nodes.u = { type : 'boolean/union', in : { a : '@box', b : '@m.geometry' } };
			var e = refused(d);
			e.node.should.equal('u');
			e.port.should.equal('b');
			e.message.should.equal('Graph: "u.b" takes a solid, but "m.geometry" is a curve, and a curve cannot become a solid; connect a solid output instead');
		});

		it('refuses the solid output of a move that has only "geometry", naming "m.of" as the input to wire', function () {
			var d = base();
			d.nodes.c = ORIGINALS.line;
			d.nodes.m = { type : 'transform/move', in : { geometry : '@c' } };
			d.nodes.u = { type : 'boolean/union', in : { a : '@box', b : '@m' } };
			var e = refused(d);
			e.node.should.equal('u');
			e.port.should.equal('b');
			e.message.should.equal('Graph: "u.b" takes a solid, but "m.solid" gives nothing: "m.of" is not wired; wire "m.of" or connect another solid output');
		});

		it('refuses the geometry output of a move that has only "of", naming "m.geometry" as the input to wire', function () {
			var d = base();
			d.nodes.m = { type : 'transform/move', in : { of : '@box' } };
			d.nodes.p = { type : 'freeform/pipe', in : { path : '@m.geometry' } };
			var e = refused(d);
			e.node.should.equal('p');
			e.port.should.equal('path');
			e.message.should.equal('Graph: "p.path" takes a curve, but "m.geometry" gives nothing: "m.geometry" is not wired; wire "m.geometry" or connect another curve output');
		});

		it('takes a mesh through "geometry" and refuses the mesh at a solid port as before', function () {
			var d = geometry();
			Graph.compile(d);
			d.nodes.x = { type : 'boolean/union', in : { a : '@mm.geometry', b : '@box' } };
			refused(d).message.should.equal('Graph: "x.a" takes a solid, but "mm.geometry" is a mesh, and a mesh cannot become a solid; connect a solid output instead');
		});

		it('reads the geometry port from the same table the editor reads: Graph.accepts of a geometry port', function () {
			var p = Graph.REGISTRY['transform/move'].inputs.geometry;
			Graph.portType(p).should.eql({ geometry : ['curve', 'surface', 'mesh'] });
			['curve', 'surface', 'mesh'].forEach(function (t) { Graph.accepts(p, t).should.eql({ verdict : 'exact' }); });
			['point', 'solid', 'number', 'vector'].forEach(function (t) { Graph.accepts(p, t).should.eql({ verdict : 'refused', why : 'kind' }); });
			Wires.kinds(['curve']).should.equal('a curve');
			Wires.kinds(['curve', 'mesh']).should.equal('a curve or a mesh');
			Wires.kinds(['curve', 'surface', 'mesh']).should.equal('a curve, a surface or a mesh');
			Wires.GEOMETRY.should.eql(['curve', 'surface', 'solid', 'mesh']);
		});

		it('compiles 20 chained moves of a parametric arc in under a second (T-04-05)', function () {
			var d = base();
			d.nodes.a = { type : 'curve/arc', in : { plane : { origin : ['r', 0, 0], x : [1, 0, 0], y : [0, 1, 0] }, radius : '@r' } };
			var prev = 'a';
			for (var i = 0; i < 20; i++) {
				d.nodes['m' + i] = { type : 'transform/move', in : { geometry : '@' + prev + (i == 0 ? '' : '.geometry'), x : '@r' } };
				prev = 'm' + i;
			}
			d.nodes.p = { type : 'freeform/pipe', in : { path : '@' + prev + '.geometry', radius : 1, samples : 9 } };
			var t0 = Date.now();
			var m = Graph.compile(d, { output : '@p' });
			(Date.now() - t0).should.be.below(budget(1000));
			var x = evaluated(m, m.features.p.through);
			// the arc's first point: centre r + 20 moves of r, plus the radius r, on the x axis
			Math.abs(x[0][0] - (7 + 20 * 7 + 7)).should.be.belowOrEqual(1e-9);
		});
	});

	describe("values carry their persistent names through wires and transforms (#175, WIRE-03)", function () {
		var geometry = function () { return read('test/fixtures/wires/geometry.graph.json'); };
		var names = function (doc) {
			var list = [];
			Object.keys(doc.nodes).forEach(function (id) {
				Object.keys(Graph.REGISTRY[doc.nodes[id].type].outputs).forEach(function (port) {
					var r = Graph.resolvedType(doc, id, port);
					if (r != null) list.push({ node : id, port : port, type : r.type, kind : r.kind, name : r.name });
				});
			});
			return list;
		};

		it('says, without evaluating, the type, kind and name of an output: a moved arc is "m/a", a moved box "mb"', function () {
			var d = geometry();
			Graph.resolvedType(d, 'm', 'geometry').should.eql({ type : 'curve', kind : 'arc', name : 'm/a' });
			Graph.resolvedType(d, 'mb', 'solid').should.eql({ type : 'solid', name : 'mb' });
			Graph.resolvedType(d, 'mb').should.eql({ type : 'solid', name : 'mb' });
			Graph.resolvedType(d, 'a').should.eql({ type : 'curve', kind : 'arc', name : 'a' });
			Graph.resolvedType(d, 'l').should.eql({ type : 'curve', kind : 'line', name : 'l' });
			Graph.resolvedType(d, 'tip').should.eql({ type : 'point', name : 'tip' });
			Graph.resolvedType(d, 'mm', 'geometry').should.eql({ type : 'mesh', name : 'mm/ms' });
			Graph.resolvedType(d, 'cc').should.eql({ type : 'curve', kind : 'arc', name : 'cc' });
			Graph.resolvedType(d, 'ex').should.eql({ type : 'solid', name : 'ex' });
			should(Graph.resolvedType(d, 'nope')).equal(null);
			should(Graph.resolvedType(d, 'a', 'nope')).equal(null);
		});

		it('names a move of a move of a curve "m2/m1/c", a mirrored move of a literal "t/n", and keeps a kind through every step', function () {
			var d = { version : 2, nodes : { c : { type : 'curve/circle' }, m1 : { type : 'transform/move', in : { geometry : '@c', x : 1 } },
				m2 : { type : 'transform/rotate', in : { geometry : '@m1.geometry', degrees : 10 } }, b : { type : 'primitive/box' } }, outputs : { s : '@b' } };
			Graph.resolvedType(d, 'm2', 'geometry').should.eql({ type : 'curve', kind : 'circle', name : 'm2/m1/c' });
			var v = Graph.compileValues(d).filter(function (x) { return x.node == 'm2'; })[0];
			v.name.should.equal('m2/m1/c');
			v.kind.should.equal('circle');
			v.value.name.should.equal('m2/m1/c');
			v.value.kind.should.equal('circle');
		});

		it('gives null for both outputs of a transform with nothing wired, never an empty name', function () {
			var d = { version : 2, nodes : { m : { type : 'transform/move' }, b : { type : 'primitive/box' } }, outputs : { s : '@b' } };
			should(Graph.resolvedType(d, 'm', 'solid')).equal(null);
			should(Graph.resolvedType(d, 'm', 'geometry')).equal(null);
			// and a transform of an unwired transform has no name either
			d.nodes.n = { type : 'transform/move', in : { geometry : '@m.geometry' } };
			should(Graph.resolvedType(d, 'n', 'geometry')).equal(null);
			// a move with "of" gives the solid and nothing at "geometry"
			d.nodes.m.in = { of : '@b' };
			Graph.resolvedType(d, 'm', 'solid').should.eql({ type : 'solid', name : 'm' });
			should(Graph.resolvedType(d, 'm', 'geometry')).equal(null);
		});

		it('names an instance output "{instance}/{output}" and refuses an output the component does not have', function () {
			var d = { version : 2, components : { part : { version : 2, nodes : { b : { type : 'primitive/box' } }, outputs : { body : '@b' } } },
				nodes : { inst : { type : 'component', use : '#part' } }, outputs : { s : '@inst.body' } };
			Graph.resolvedType(d, 'inst', 'body').should.eql({ type : 'solid', name : 'inst/body' });
			should(Graph.resolvedType(d, 'inst', 'other')).equal(null);
		});

		it('holds, on every value the compiler gives for geometry.graph.json, the name resolvedType says: the same type, kind and name', function () {
			var d = geometry();
			var values = Graph.compileValues(d);
			values.map(function (v) { return v.node; }).should.eql(['pl', 'tip', 'a', 'l', 'm', 'ro', 'sc', 'pc', 'm2', 'ms', 'mm', 'cc', 'ci', 'flat'].sort(function (x, y) { return Object.keys(d.nodes).indexOf(x) - Object.keys(d.nodes).indexOf(y); }));
			values.forEach(function (v) {
				var r = Graph.resolvedType(d, v.node, v.port);
				should.exist(r, v.node);
				r.type.should.equal(v.type, v.node);
				should(r.kind).equal(v.kind, v.node);
				r.name.should.equal(v.name, v.node);
				v.name.length.should.be.greaterThan(0);
			});
			var byNode = {};
			values.forEach(function (v) { byNode[v.node] = v.name; });
			byNode.should.eql({ pl : 'pl', tip : 'tip', a : 'a', l : 'l', m : 'm/a', ro : 'ro/a', sc : 'sc/a', pc : 'pc/a', m2 : 'm2/m/a', ms : 'ms', mm : 'mm/ms', cc : 'cc', flat : 'flat', ci : 'ci' });
		});

		it('has names that are never empty, never hold an index and are unique in the document', function () {
			var d = geometry();
			var all = names(d);
			all.length.should.be.greaterThan(15);
			var seen = {};
			all.forEach(function (n) {
				n.name.length.should.be.greaterThan(0);
				n.name.split('/').forEach(function (seg) { /^[0-9]*$/.test(seg).should.equal(false, n.name); });
				should.not.exist(seen[n.name], n.name);
				seen[n.name] = true;
			});
			var again = names(d);
			again.should.eql(all);
		});

		it('compares names as exact strings: a transform only adds a prefix "{id}/" and never rewrites the name inside it', function () {
			var d = geometry();
			var a = Graph.resolvedType(d, 'a').name, m = Graph.resolvedType(d, 'm', 'geometry').name;
			m.should.equal('m/' + a);
			// a renamed node is a different name, and a label is never part of it
			d.nodes.a.label = 'Quarter arc';
			Graph.resolvedType(d, 'm', 'geometry').name.should.equal('m/a');
			// an edit of an upstream parameter leaves every name as it was
			d.nodes.r.in.value = 11;
			names(d).should.eql(names(geometry()));
			Graph.compileValues(d).map(function (v) { return v.name; }).should.eql(Graph.compileValues(geometry()).map(function (v) { return v.name; }));
		});

		it('keeps the source value\'s name through a converted wire: a point wired into a vector node is the vector node\'s own value, named by it', function () {
			var d = { version : 2, nodes : { p : { type : 'point', in : { value : [1, 2, 3] } }, v : { type : 'vector', in : { value : '@p' } }, b : { type : 'primitive/box' } }, outputs : { s : '@b' } };
			var values = Graph.compileValues(d);
			values.map(function (x) { return x.name; }).should.eql(['p', 'v']);
			values[1].value.should.eql([1, 2, 3]);
			Graph.resolvedType(d, 'v').should.eql({ type : 'vector', name : 'v' });
		});
	});

	describe("profile/extrude takes a closed curve in place of its outline (#175, D-13, D-20)", function () {
		var geometry = function () { return read('test/fixtures/wires/geometry.graph.json'); };
		var manifold = async function (r) {
			var rep = r.result.mesh.checkClosedManifold();
			rep.closedManifold.should.be.true();
			rep.boundaryEdges.should.equal(0);
			var Module = (await import('manifold-3d')).default;
			var wasm = await Module();
			wasm.setup();
			var m = new wasm.Manifold(new wasm.Mesh(r.result.mesh.toManifoldMesh()));
			try { m.status().should.equal('NoError'); } finally { m.delete(); }
		};
		var graphOf = function (nodes) { return { version : 2, nodes : Object.assign({ b : { type : 'primitive/box' } }, nodes), outputs : { s : '@x' } }; };
		var RECT = { degree : 1, knots : [0, 0, 1, 2, 3, 4, 4], points : [[0, 0, 0], [20, 0, 0], [20, 10, 0], [0, 10, 0], [0, 0, 0]] };
		var withHeight = function (outer, extra) { return Object.assign({ x : { type : 'profile/extrude', in : Object.assign({ outer : outer, height : 5 }, extra || {}) } }, {}); };

		it('has the port outer on profile/extrude, a curve that replaces profile, and keeps revolve outlines and sweep sections as they were', function () {
			var o = Graph.REGISTRY['profile/extrude'].inputs.outer;
			o.should.eql({ kind : 'curve', label : 'outer', optional : true, replaces : ['profile'] });
			['profile/revolve', 'profile/sweep', 'profile/sweep2'].forEach(function (t) {
				Graph.REGISTRY[t].inputs.profile.kind.should.equal('outline');
				// no curve stands in for their profile; only a sketch's region does (#323)
				Object.keys(Graph.REGISTRY[t].inputs).forEach(function (k) {
					var p = Graph.REGISTRY[t].inputs[k];
					if (k == 'region') p.kind.should.equal('region'); else (p.replaces || []).should.not.containEql('profile');
				});
			});
			var h = Graph.REGISTRY['profile/extrude'].help;
			h.should.containEql('outer: a closed curve in place of the profile, drawn in z = 0 and written in numbers: a circle (its radius and centre numbers) or a closed polynomial NURBS curve of degree 1 to 3 (its points numbers); the solid stands at z');
			h.should.not.containEql('any plane');
		});

		// the released profile circle of the same size and place as the fixture's wired one: centre (5, 0), radius 8, height 12
		var released = function (extra) {
			var d = geometry();
			d.nodes.ex.in = Object.assign({ profile : { outer : { kind : 'circle', center : [5, 0], r : 8 } }, height : 12 }, extra || {});
			delete d.nodes.ex.in.outer;
			return d;
		};
		var uniqueFaces = function (r) { return r.faceNames.filter(function (n, i) { return r.faceNames.indexOf(n) == i; }).sort(); };

		it('builds a circle of radius 8 and height 12 in z = 0 at its own radius: faces ex.bottom, ex.outer.0 and ex.top, the released circle\'s volume, pi 8^2 12 within 1e-9, a closed 2-manifold', async function () {
			var g = new Graph(), r = g.evaluate(geometry(), { output : 'cylinder' }), q = g.evaluate(released(), { output : 'cylinder' });
			uniqueFaces(r).should.eql(['ex.bottom', 'ex.outer.0', 'ex.top']);
			uniqueFaces(r).should.eql(uniqueFaces(q));
			r.result.report.volume.should.equal(q.result.report.volume);
			var want = Math.PI * 64 * 12;
			Math.abs(r.result.report.volume - want).should.be.belowOrEqual(1e-9 * want);
			await manifold(r);
			// it stands on z = 0 and rises to 12, about its centre (5, 0): the mesh's vertices lie within radius 8 of that axis, the outer ones on it
			var zs = r.result.mesh.vertices.map(function (v) { return v[2]; }), rs = r.result.mesh.vertices.map(function (v) { return Math.hypot(v[0] - 5, v[1]); });
			Math.min.apply(null, zs).should.be.within(-1e-9, 1e-9);
			Math.max.apply(null, zs).should.be.within(12 - 1e-9, 12 + 1e-9);
			Math.max.apply(null, rs).should.be.within(8 - 1e-9, 8 + 1e-9);
		});

		it('compiles a circle to one extrude feature of the outline\'s own circle under the node\'s id, the released circle\'s feature, with no transform', function () {
			var c = Graph.compile(geometry(), { output : 'cylinder' });
			Object.keys(c.features).filter(function (k) { return k == 'ex' || k.startsWith('ex/'); }).should.eql(['ex']);
			c.features.ex.should.eql({ type : 'extrude', profile : { outer : { kind : 'circle', center : [5, 0], r : 8 } }, height : 12, z : 0, twist : 0, scaleTop : 1 });
			c.features.ex.should.eql(Graph.compile(released(), { output : 'cylinder' }).features.ex);
			c.output.should.equal('ex');
		});

		it('offsets the wired circle as the released one: an offset of 1 gives the same volume and faces', function () {
			var off = function (d) { d.nodes.of = { type : 'finish/offset', in : { of : '@ex', distance : 1 } }; d.outputs.of = '@of'; return d; };
			var g = new Graph(), r = g.evaluate(off(geometry()), { output : 'of' }), q = g.evaluate(off(released()), { output : 'of' });
			r.result.report.volume.should.equal(q.result.report.volume);
			// the offset cylinder of radius 9 and height 14, within the offset's 1e-4 tolerance on the radius (+-2 * 1e-4 / 9 on the area)
			Math.abs(r.result.report.volume - Math.PI * 81 * 14).should.be.belowOrEqual(2e-3 * Math.PI * 81 * 14);
			uniqueFaces(r).should.eql(uniqueFaces(q));
		});

		it('names the wired circle\'s top "ex.top" for a shell, which then meets the kernel\'s limit on extrusions exactly as the released circle does', function () {
			var shell = function (d) { d.nodes.sh = { type : 'finish/shell', in : { of : '@ex', thickness : 1, open : 'ex.top' } }; d.outputs.sh = '@sh'; return d; };
			var failed = function (d) { try { new Graph().evaluate(d, { output : 'sh' }); } catch (e) { return e.message; } throw new Error('the shell built'); };
			var m = failed(shell(geometry()));
			m.should.not.containEql('names no face');
			m.should.equal('Model: a shell cannot yet offset the extrusion "ex"');
			m.should.equal(failed(shell(released())));
		});

		it('refuses a circle whose radius or centre is an expression, by name: the extrusion\'s profile holds numbers only', function () {
			var d = geometry();
			d.nodes.cr = { type : 'number', in : { value : 8 } };
			d.nodes.ci.in.radius = '@cr';
			var e = refused(d);
			e.node.should.equal('ex');
			e.port.should.equal('outer');
			e.message.should.equal('Graph: "ex.outer" cannot draw "ci.curve" as an outline: a circle outline\'s radius, centre and plane are numbers here (an extrusion\'s profile holds numbers only), and its radius is the expression "cr"; write it as a number; '
				+ 'an outline is drawn exactly only from a circle or a closed polynomial NURBS curve of degree 1 to 3, written in numbers in the plane z = 0; change the curve at "ci.curve" or connect another curve output');
			var f = geometry();
			f.nodes.ci.in.plane = '@pl';
			f.nodes.pl.in.value.origin = ['r / 2', 0, 0];
			refused(f).message.should.containEql('and its centre x is the expression "(r / 2)"; write it as a number');
		});

		it('draws a closed degree 1 curve literal of the rectangle 20 by 10 in z = 0, extruded 5, as 1000 mm^3 with faces outer.0 to outer.3', function () {
			var d = graphOf(withHeight('@c'));
			d.nodes.c = { type : 'curve', in : { value : RECT } };
			var r = new Graph().evaluate(d);
			Math.abs(r.result.report.volume - 1000).should.be.belowOrEqual(1e-9 * 1000);
			['outer.0', 'outer.1', 'outer.2', 'outer.3'].forEach(function (n) { r.faceNames.some(function (f) { return f.endsWith(n); }).should.equal(true, n); });
			Graph.compile(d).features.x.profile.outer.segments.length.should.equal(4);
		});

		it('raises the node\'s z: a NURBS outline stands at z and rises along +z', function () {
			var d = graphOf(withHeight('@c', { z : 7 }));
			d.nodes.c = { type : 'curve', in : { value : RECT } };
			var r = new Graph().evaluate(d);
			var zs = r.result.mesh.vertices.map(function (v) { return v[2]; });
			Math.min.apply(null, zs).should.be.within(7 - 1e-9, 7 + 1e-9);
			Math.max.apply(null, zs).should.be.within(12 - 1e-9, 12 + 1e-9);
		});

		it('draws a closed cubic literal in z = 0 as a closed 2-manifold whose top face lies at z = height', async function () {
			var d = graphOf(withHeight('@c'));
			d.nodes.c = { type : 'curve', in : { value : { degree : 3, knots : [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2],
				points : [[0, 0, 0], [10, -10, 0], [30, -10, 0], [40, 0, 0], [30, 10, 0], [10, 10, 0], [0, 0, 0]] } } };
			var r = new Graph().evaluate(d);
			await manifold(r);
			var zs = r.result.mesh.vertices.map(function (v) { return v[2]; });
			Math.min.apply(null, zs).should.be.within(-1e-9, 1e-9);
			Math.max.apply(null, zs).should.be.within(5 - 1e-9, 5 + 1e-9);
			r.faceNames.some(function (f) { return f.endsWith('.top'); }).should.be.true();
			Graph.compile(d).features.x.profile.outer.segments.map(function (s) { return s.type; }).should.eql(['cubic', 'cubic']);
		});

		it('raises a quadratic piece to a cubic exactly: two parabolic arcs, 2/3 of the chord times the sagitta each, 400 mm^3 at height 3', function () {
			var d = graphOf(withHeight('@c', { height : 3 }));
			d.nodes.c = { type : 'curve', in : { value : { degree : 2, knots : [0, 0, 0, 1, 1, 2, 2, 2], points : [[0, 0, 0], [10, 10, 0], [20, 0, 0], [10, -10, 0], [0, 0, 0]] } } };
			var r = new Graph().evaluate(d);
			Math.abs(r.result.report.volume - 400).should.be.belowOrEqual(1e-6 * 400);
		});

		it('takes a circle-kind curve in z = 0: an arc of 0 to 360, the circle turned about z, and the circle scaled by -2 (radius 16), each at its own radius', function () {
			var g = new Graph();
			var d = geometry();
			d.nodes.ci = { type : 'curve/arc', in : { plane : '@flat', radius : 8, angles : [0, 360] } };
			var r = g.evaluate(d, { output : 'cylinder' });
			Graph.compile(d, { output : 'cylinder' }).features.ex.profile.should.eql({ outer : { kind : 'circle', center : [5, 0], r : 8 } });
			uniqueFaces(r).should.eql(['ex.bottom', 'ex.outer.0', 'ex.top']);
			Math.abs(r.result.report.volume - Math.PI * 64 * 12).should.be.belowOrEqual(1e-9 * Math.PI * 64 * 12);
			// turned about z by 90 degrees: the centre (5, 0) goes to (0, 5)
			var e = geometry();
			e.nodes.spun = { type : 'transform/rotate', in : { geometry : '@ci', axis : 'z', degrees : 90 } };
			e.nodes.ex.in.outer = '@spun.geometry';
			var c = Graph.compile(e, { output : 'cylinder' }).features.ex.profile.outer;
			c.r.should.equal(8);
			c.center[0].should.be.within(-1e-12, 1e-12);
			c.center[1].should.be.within(5 - 1e-12, 5 + 1e-12);
			uniqueFaces(g.evaluate(e, { output : 'cylinder' })).should.eql(['ex.bottom', 'ex.outer.0', 'ex.top']);
			// scaled by -2 about the origin: radius 16 about (-10, 0)
			var f = geometry();
			f.nodes.big = { type : 'transform/scale', in : { geometry : '@ci', factor : -2 } };
			f.nodes.ex.in.outer = '@big.geometry';
			Graph.compile(f, { output : 'cylinder' }).features.ex.profile.should.eql({ outer : { kind : 'circle', center : [-10, 0], r : 16 } });
			var w = g.evaluate(f, { output : 'cylinder' });
			Math.abs(w.result.report.volume - Math.PI * 256 * 12).should.be.belowOrEqual(1e-9 * Math.PI * 256 * 12);
		});

		it('refuses a circle off z = 0, naming z = 0 and the way out: on a tilted plane, parallel at z = 5, and a circle of z = 0 turned about x by 20 degrees', function () {
			var message = function (src) {
				return 'Graph: "ex.outer" cannot draw "' + src + '" as an outline: a circle outline is drawn in the plane z = 0, and this circle\'s plane is not that plane; draw it there, then raise it with z or move, rotate or place the extruded solid; '
					+ 'an outline is drawn exactly only from a circle or a closed polynomial NURBS curve of degree 1 to 3, written in numbers in the plane z = 0; change the curve at "' + src + '" or connect another curve output';
			};
			var check = function (d, src) {
				var e = refused(d);
				e.node.should.equal('ex');
				e.port.should.equal('outer');
				e.type.should.equal('profile/extrude');
				e.message.should.equal(message(src));
			};
			var tilted = geometry();
			tilted.nodes.flat.in.value = { origin : [5, 0, 10], x : [1, 0, 0], y : [0, 0.8660254037844387, 0.5] };
			check(tilted, 'ci.curve');
			var high = geometry();
			high.nodes.flat.in.value.origin = [5, 0, 5];
			check(high, 'ci.curve');
			var turned = geometry();
			turned.nodes.spun = { type : 'transform/rotate', in : { geometry : '@ci', axis : 'x', degrees : 20 } };
			turned.nodes.ex.in.outer = '@spun.geometry';
			check(turned, 'spun.geometry');
			// a 360 degree arc on the tilted plane too
			var arc = geometry();
			arc.nodes.flat.in.value = { origin : [5, 0, 10], x : [1, 0, 0], y : [0, 0.8660254037844387, 0.5] };
			arc.nodes.ci = { type : 'curve/arc', in : { plane : '@flat', radius : 8, angles : [0, 360] } };
			check(arc, 'ci.curve');
		});

		var refusedOuter = function (curve, extra) {
			var d = graphOf(withHeight('@c', extra));
			d.nodes.r = { type : 'number' };
			d.nodes.c = curve;
			var e = refused(d);
			e.node.should.equal('x');
			e.port.should.equal('outer');
			e.type.should.equal('profile/extrude');
			return e.message;
		};

		it('refuses an open arc, a line and a function curve, naming the node, the port and the reason, never sampling them', function () {
			refusedOuter({ type : 'curve/arc' }).should.startWith('Graph: "x.outer" cannot draw "c.curve" as an outline: an outline must be closed');
			refusedOuter({ type : 'curve/line' }).should.containEql('an outline must be closed, and a line is not');
			refusedOuter({ type : 'curve/function' }).should.containEql('a function curve cannot be drawn exactly');
			refusedOuter({ type : 'curve/arc', in : { angles : ['@r', 360] } }).should.containEql('angles must be numbers 360 degrees apart');
		});

		it('refuses a rational literal, a literal with a point at z = 1 and one whose points are expressions, and an open or too steep one', function () {
			var rational = { degree : 2, knots : [0, 0, 0, 1, 1, 1], points : [[0, 0, 0], [10, 10, 0], [0, 0, 0]], weights : [1, 0.5, 1] };
			refusedOuter({ type : 'curve', in : { value : rational } }).should.containEql('a rational curve other than a circle cannot be drawn exactly');
			var up = JSON.parse(JSON.stringify(RECT));
			up.points[2][2] = 1;
			refusedOuter({ type : 'curve', in : { value : up } }).should.containEql('the plane z = 0');
			var expr = JSON.parse(JSON.stringify(RECT));
			expr.points[1][0] = 'r';
			var d = graphOf(withHeight('@c'));
			d.nodes.r = { type : 'number' };
			d.nodes.c = { type : 'curve', in : { value : expr } };
			var e = refused(d);
			e.port.should.equal('outer');
			e.message.should.containEql("a curve's points must be numbers here");
			var open = JSON.parse(JSON.stringify(RECT));
			open.points[4] = [1, 0, 0];
			refusedOuter({ type : 'curve', in : { value : open } }).should.containEql("first and last points differ");
			var steep = { degree : 4, knots : [0, 0, 0, 0, 0, 1, 1, 1, 1, 1], points : [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 0]] };
			refusedOuter({ type : 'curve', in : { value : steep } }).should.containEql('a NURBS outline is of degree 1 to 3, not 4');
			// every reason says what can be drawn
			refusedOuter({ type : 'curve/line' }).should.containEql('only from a circle or a closed polynomial NURBS curve of degree 1 to 3, written in numbers in the plane z = 0');
		});

		it('refuses a closed cubic of one Bezier piece by its reason and next step, not the kernel\'s "segment 0 has no length", and draws it split in two', function () {
			var loop = { degree : 3, knots : [0, 0, 0, 0, 1, 1, 1, 1], points : [[0, 0, 0], [20, 0, 0], [20, 20, 0], [0, 0, 0]] };
			var m = refusedOuter({ type : 'curve', in : { value : loop } });
			m.should.equal('Graph: "x.outer" cannot draw "c.value" as an outline: its Bezier piece 1 of 1 ends where it starts, and each piece of an outline must run between two different points; add a knot inside that piece to split it in two; '
				+ 'an outline is drawn exactly only from a circle or a closed polynomial NURBS curve of degree 1 to 3, written in numbers in the plane z = 0; change the curve at "c.value" or connect another curve output');
			m.should.not.containEql('has no length');
			// a closed quadratic of one piece, too
			var quad = { degree : 2, knots : [0, 0, 0, 1, 1, 1], points : [[0, 0, 0], [20, 10, 0], [0, 0, 0]] };
			refusedOuter({ type : 'curve', in : { value : quad } }).should.containEql('its Bezier piece 1 of 1 ends where it starts');
			// the same loop with a knot at 0.5 (de Boor's insertion, by hand: two pieces) is drawn, a closed solid of positive volume
			var split = { degree : 3, knots : [0, 0, 0, 0, 0.5, 1, 1, 1, 1], points : [[0, 0, 0], [10, 0, 0], [20, 10, 0], [10, 10, 0], [0, 0, 0]] };
			var d = graphOf(withHeight('@c'));
			d.nodes.c = { type : 'curve', in : { value : split } };
			new Graph().evaluate(d).result.report.volume.should.be.greaterThan(0);
		});

		it('refuses a NURBS off z = 0, naming z = 0 and the way out: tilted (rotated about x by 30 degrees) and parallel at z = 5', function () {
			var rect = JSON.parse(JSON.stringify(RECT));
			var d = graphOf(withHeight('@t.geometry'));
			d.nodes.c = { type : 'curve', in : { value : rect } };
			d.nodes.t = { type : 'transform/rotate', in : { geometry : '@c', axis : 'x', degrees : 30 } };
			var e = refused(d);
			e.node.should.equal('x');
			e.port.should.equal('outer');
			e.message.should.containEql('drawn in the plane z = 0');
			e.message.should.containEql('draw it there, then raise it with z or move, rotate or place the extruded solid');
			e.message.should.not.containEql("circle's plane");
			var high = JSON.parse(JSON.stringify(RECT));
			high.points = high.points.map(function (p) { return [p[0], p[1], 5]; });
			var m = refusedOuter({ type : 'curve', in : { value : high } });
			m.should.containEql('drawn in the plane z = 0');
			m.should.containEql('raise it with z or move, rotate or place the extruded solid');
			m.should.not.containEql("circle's plane");
		});

		it('takes a NURBS rotated about z, which stays in z = 0, and builds it at the rotated place', function () {
			var d = graphOf(withHeight('@t.geometry'));
			d.nodes.c = { type : 'curve', in : { value : RECT } };
			d.nodes.t = { type : 'transform/rotate', in : { geometry : '@c', axis : 'z', degrees : 90 } };
			var r = new Graph().evaluate(d);
			Math.abs(r.result.report.volume - 1000).should.be.belowOrEqual(1e-9 * 1000);
			var xs = r.result.mesh.vertices.map(function (v) { return v[0]; });
			Math.max.apply(null, xs).should.be.within(1e-9 - 10 - 1e-9, 1e-9);
		});

		it('refuses outer and profile together, naming "profile" as the input that would be ignored, and a solid in outer by its type', function () {
			var d = graphOf(withHeight('@c'));
			d.nodes.c = { type : 'curve', in : { value : RECT } };
			d.nodes.x.in.profile = { outer : { kind : 'circle', center : [0, 0], r : 3 } };
			var e = refused(d);
			e.node.should.equal('x');
			e.port.should.equal('outer');
			e.message.should.equal('Graph: "x.outer" is wired, so "x.profile" would be ignored; remove profile from "x" or the wire');
			var f = graphOf(withHeight('@b'));
			refused(f).message.should.equal('Graph: "x.outer" takes a curve, but "b.solid" is a solid, and a solid cannot become a curve; connect a curve output instead');
		});

		it('leaves released documents as they were: profile/extrude without outer compiles to the extrude feature of its profile', function () {
			var d = graphOf({ x : { type : 'profile/extrude', in : { height : 4 } } });
			var c = Graph.compile(d);
			Object.keys(c.features).should.eql(['b', 'x']);
			c.features.x.type.should.equal('extrude');
			c.features.x.height.should.equal(4);
		});
	});
});
