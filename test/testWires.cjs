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
			Wires.TYPES.slice().should.eql(['point', 'vector', 'plane', 'domain', 'curve', 'surface', 'solid', 'mesh', 'number', 'integer', 'boolean', 'text', 'colour']);
			var defs = Object.keys(Graph.schema().$defs);
			defs.indexOf('integer').should.be.lessThan(defs.indexOf('surface'));
			defs.slice(defs.indexOf('integer'), defs.indexOf('integer') + 10).should.eql(['integer', 'boolean', 'text', 'colour', 'domain', 'point', 'vector', 'plane', 'curve', 'surface']);
		});
	});
});
