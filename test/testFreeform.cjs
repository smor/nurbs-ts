var should = require('should');
var made = require('./support/made.cjs');
var fs = require('fs');
var path = require('path');
var Ajv2020 = require('ajv/dist/2020').default;
var esbuild = require('esbuild');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph;

// The freeform nodes (freeform/revolve, freeform/pipe) and their function ports: expressions of t, 0 to 1, sampled
// into the model's revolve profile and pipe rail. And the editor's freeform samples (their copies in test/fixtures/samples), which must build.

var PI = Math.PI;
var doc = function (nodes, out) { return { version : 2, nodes : nodes, outputs : { solid : '@' + out } }; };
var build = function (d, options) {
	var r = new Graph().evaluate(d, options);
	made(r.verdict, (r.verdict.reasons || []).join('; '));
	r.result.report.manifold.closedManifold.should.be.true();
	return r;
};

describe('freeform nodes', function () {
	this.timeout(budget(60000));

	it('a revolve whose radius is linear in t is the frustum: volume pi h (R^2 + R r + r^2) / 3', function () {
		var r = build(doc({ f : { type : 'freeform/revolve', in : { radius : '15 - 6 * t', height : 40, samples : 6 } } }, 'f'));
		var R = 15, q = 9, h = 40;
		r.result.report.volume.should.be.approximately(PI * h * (R * R + R * q + q * q) / 3, 5e-3 * PI * h * R * R);
		r.result.report.manifold.genus.should.equal(0);
	});

	it('a revolve follows its radius function between samples: a bulb within 1% of the integral of pi r(z)^2', function () {
		var f = function (t) { return 18 + 7 * Math.sin(PI * (1.4 * t + 0.1)) - 6 * t; };
		var r = build(doc({ f : { type : 'freeform/revolve', in : { height : 90 } } }, 'f'));  // the default radius and 14 samples
		var n = 2000, v = 0;
		for (var i = 0; i < n; i++) { var t = (i + 0.5) / n; v += PI * f(t) * f(t) * 90 / n; }
		r.result.report.volume.should.be.approximately(v, 0.01 * v);
	});

	it('a pipe along a straight line is a cylinder, and along a helix has volume pi r^2 times the arc length', function () {
		var line = build(doc({ p : { type : 'freeform/pipe', in : { x : '0', y : '0', z : '50 * t', radius : 4, samples : 5 } } }, 'p'));
		line.result.report.volume.should.be.approximately(PI * 16 * 50, 5e-3 * PI * 16 * 50);
		// the default: radius 25, one and a half turns, rising 70; the curve's curvature radius stays above the tube's
		var helix = build(doc({ p : { type : 'freeform/pipe' } }, 'p'));
		var L = Math.sqrt(Math.pow(2 * PI * 25 * 1.5, 2) + 70 * 70);
		helix.result.report.volume.should.be.approximately(PI * 9 * L, 0.01 * PI * 9 * L);
	});

	it('function ports keep the number nodes they name, so the model stays parametric and an edit rebuilds only what follows', function () {
		var d = doc({
			h : { type : 'number', in : { value : 30 } },
			a : { type : 'number', in : { value : 10 } },
			f : { type : 'freeform/revolve', in : { radius : 'a + 2 * sin(pi * t)', height : '@h', samples : 5 } },
			p : { type : 'freeform/pipe', in : { x : '0', y : '0', z : 'h * t', radius : 2 } },
		}, 'f');
		var model = Graph.compile(d);
		model.features.f.profile.length.should.equal(5);
		model.features.f.profile[2][0].should.equal('(a + 2 * sin(pi * (0.5)))');
		model.features.f.profile[4][1].should.equal('(h) * 1');
		model.features.p.through.length.should.equal(24);
		var g = new Graph(), one = g.evaluate(d);
		d.nodes.a.in.value = 12;
		var two = g.evaluate(d);
		two.nodes.f.should.equal('built');
		two.result.report.volume.should.be.above(one.result.report.volume * 1.3);
		// a variable hides a number node of the same id
		var hidden = doc({ t : { type : 'number', in : { value : 100 } },
			f : { type : 'freeform/revolve', in : { radius : '10 + 0 * t', height : 20, samples : 3 } } }, 'f');
		build(hidden).result.report.volume.should.be.approximately(PI * 100 * 20, 5e-3 * PI * 100 * 20);
	});

	it('refuses an unknown name in a function, and samples that are not a whole number written as one', function () {
		var f = function (inputs) { return function () { Graph.compile(doc({ f : { type : 'freeform/revolve', in : inputs } }, 'f')); }; };
		f({ radius : '10 + s' }).should.throw(/"f.radius" uses "s", which is neither t nor a number node/);
		f({ samples : 2.5 }).should.throw(/"f.samples" must be a whole number from 2 to 64/);
		f({ samples : 65 }).should.throw(/"f.samples" must be a whole number/);
		f({ samples : 'h' }).should.throw(/written as a number/);
		f({ radius : '' }).should.throw(/must be an expression of t/);
	});
});

describe('editor freeform samples (test/fixtures/samples)', function () {
	this.timeout(budget(120000));
	var dir = path.join(__dirname, '..', 'test', 'fixtures', 'samples');
	var ajv = new Ajv2020({ allErrors : true, strict : true, allowUnionTypes : true });
	var validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'schema', 'graph.v2.schema.json'), 'utf8')));
	// the genus of each: the vase's two handles, the column's three free vines
	var genus = { 'art-nouveau-vase' : 2, 'vine-column' : 3, 'fern-sprout' : 0, 'tulip-lamp' : 0, 'helix-frames' : 0 };
	// the samples that take 3 s or more (test/README.md, "Two levels")
	var slow = { 'art-nouveau-vase' : true, 'vine-column' : true };

	it('helix-frames: each of the 12 frames sits on the helix and faces along it, its ring in its plane, before and after R and H change', function () {
		var d = JSON.parse(fs.readFileSync(path.join(dir, 'helix-frames.graph.json'), 'utf8'));
		[{ R : 25, H : 70 }, { R : 40, H : 30 }].forEach(function (p) {
			var by = {};
			new Graph().values(d, { set : p }).values.forEach(function (v) { by[v.node] = v; });
			for (var k = 0; k < 12; k++) {
				var f = by['frame' + k], ring = by['ring' + k];
				should.not.exist(f.error, 'frame' + k + ' ' + f.error);
				// the helix at t = k / 12, (R cos 3 pi t, R sin 3 pi t, H t), and its tangent, computed here
				var t = k / 12, a = 3 * Math.PI * t;
				var on = [p.R * Math.cos(a), p.R * Math.sin(a), p.H * t];
				var tan = [-3 * Math.PI * p.R * Math.sin(a), 3 * Math.PI * p.R * Math.cos(a), p.H], lt = Math.hypot(tan[0], tan[1], tan[2]);
				for (var c = 0; c < 3; c++) Math.abs(f.value.origin[c] - on[c]).should.be.belowOrEqual(1e-12 * Math.max(1, p.R, p.H), 'frame' + k + ' origin');
				// the frame's normal z is along the tangent: their cross product vanishes
				var z = f.value.z, cr = [z[1] * tan[2] - z[2] * tan[1], z[2] * tan[0] - z[0] * tan[2], z[0] * tan[1] - z[1] * tan[0]];
				(Math.hypot(cr[0], cr[1], cr[2]) / lt).should.be.belowOrEqual(1e-12, 'frame' + k + ' faces along the helix');
				// every control point of the ring lies in the frame's plane
				ring.value.points.forEach(function (q, i) {
					// (a circle's control points are given as points, their weights apart)
					var e = [q[0] - on[0], q[1] - on[1], q[2] - on[2]];
					Math.abs(e[0] * z[0] + e[1] * z[1] + e[2] * z[2]).should.be.belowOrEqual(1e-12 * Math.max(1, p.R, p.H), 'ring' + k + ' point ' + i);
				});
			}
		});
	});

	Object.keys(genus).forEach(function (name) {
		it(name + ' is a valid graph that builds a closed 2-manifold of genus ' + genus[name] + (slow[name] ? ' @slow' : ''), function () {
			var d = JSON.parse(fs.readFileSync(path.join(dir, name + '.graph.json'), 'utf8'));
			validate(d).should.be.true(JSON.stringify(validate.errors));
			var r = build(d);
			r.result.report.manifold.genus.should.equal(genus[name]);
		});
	});

	// The vase is hollowed after its handles are added (#407): vase = (body ∪ handles) − cavity, so the cavity cuts the
	// handle ends flush with the inner wall. Until #407 it was (body − cavity) ∪ handles, and the handle ends stayed
	// inside the vase: 2.35 mm at the top end and the whole bottom end, at the default values.
	var vaseDoc = function () { return JSON.parse(fs.readFileSync(path.join(dir, 'art-nouveau-vase.graph.json'), 'utf8')); };
	var volumeOf = function (d, output, set) { return new Graph().evaluate(d, { output : output, set : set }).result.report.volume; };
	// the document with more nodes, read by `output`
	var withNodes = function (d, nodes) { var x = JSON.parse(JSON.stringify(d)); Object.assign(x.nodes, nodes); return x; };

	it('the vase is hollowed after the handles are added: its volume is (body ∪ handles) less the cavity, to 1e-6 relative @slow', function () {
		var d = vaseDoc();
		d.nodes.vase.type.should.equal('boolean/difference');
		d.nodes.vase.in.should.eql({ from : '@withHandles', minus : '@cavity' });
		d.nodes.withHandles.in.should.eql({ a : '@body', b : '@handles' });
		var x = withNodes(d, {
			inside : { type : 'boolean/intersection', in : { a : '@withHandles', b : '@cavity' } },
			stubs : { type : 'boolean/intersection', in : { a : '@handles', b : '@cavity' } },
			vessel : { type : 'boolean/difference', in : { from : '@body', minus : '@cavity' } },
			// the order the sample had until #407
			before : { type : 'boolean/union', in : { a : '@vessel', b : '@handles' } },
		});
		var vase = volumeOf(d), withHandles = volumeOf(d, '@withHandles'), inside = volumeOf(x, '@inside');
		// A − C has the volume of A less that of A ∩ C, each from its own Boolean
		Math.abs(vase - (withHandles - inside)).should.be.belowOrEqual(1e-6 * vase);
		// the old order kept the handles' part inside the cavity, and only that: (B − C) ∪ H less (B ∪ H) − C is H ∩ C
		var before = volumeOf(x, '@before'), stubs = volumeOf(x, '@stubs');
		// the stubs main kept are about 286 mm³ at the default values: well above round-off, so the identity below is not 0 = 0
		stubs.should.be.above(100);
		Math.abs((before - vase) - stubs).should.be.belowOrEqual(1e-6 * vase);
		// still hollow: more than the body less the cavity (the handles outside it), less than that plus the handles
		var body = volumeOf(d, '@body'), cavity = volumeOf(d, '@cavity'), handles = volumeOf(d, '@handles'), vessel = volumeOf(x, '@vessel');
		// the cavity reaches above the rim, so the vessel is the body less the cavity's part below the rim
		vessel.should.be.below(body - cavity * 0.95);
		vessel.should.be.above(0.1 * body);
		vase.should.be.above(vessel);
		vase.should.be.below(vessel + handles);
	});

	// The cavity's radius at a height z, from its own wall: a revolve's wall is a loft of circles turned so that u runs up
	// the axis and v around it (Model.primitive, "revolve"), so the curve v = 0 is its profile. Its height rises with u
	// (checked on 2000 samples), and bisection finds the u of z to the last bits. null outside the cavity's heights.
	var cavityRadius = function (wall) {
		var at = function (u) { return lib.Eval.rationalSurfacePoint(wall, u, 0); };
		var N = 2000, zs = [];
		for (var i = 0; i <= N; i++) zs.push(at(i / N)[2]);
		for (var k = 1; k <= N; k++) zs[k].should.be.above(zs[k - 1], 'the cavity\'s profile rises with u');
		// the wall is a surface of revolution: the same radius all around, at three heights
		[0.2, 0.5, 0.8].forEach(function (u) {
			var p = at(u), q = lib.Eval.rationalSurfacePoint(wall, u, 0.37);
			Math.abs(Math.hypot(q[0], q[1]) - Math.hypot(p[0], p[1])).should.be.below(1e-9);
			Math.abs(q[2] - p[2]).should.be.below(1e-9);
		});
		return function (z) {
			if (!(z > zs[0]) || !(z < zs[N])) return null;
			var lo = 0, hi = 1;
			for (var j = 0; j < 60; j++) { var m = (lo + hi) / 2; if (at(m)[2] < z) lo = m; else hi = m; }
			var p = at((lo + hi) / 2);
			return Math.hypot(p[0], p[1]);
		};
	};

	// The vase's handle faces, sampled on their exact surfaces at every corner and centre of their triangles (in the
	// face's own uv, from the result's cornerUV): the largest depth of a sample inside the cavity's radius at its height,
	// per handle (negative when every sample is outside), and the number of samples.
	var handleDepths = function (r, radius) {
		var R = r.result, worst = {}, samples = 0;
		for (var t = 0; t < R.faceOf.length; t++) {
			var fi = R.faceOf[t], name = r.faceNames[fi];
			if (!/^handle/.test(name)) continue;
			var handle = name.split('/')[0].split('.')[0], uv = R.cornerUV[t], surface = R.faces[fi].surface;
			var centre = [(uv[0][0] + uv[1][0] + uv[2][0]) / 3, (uv[0][1] + uv[1][1] + uv[2][1]) / 3];
			[uv[0], uv[1], uv[2], centre].forEach(function (q) {
				var p = lib.Eval.rationalSurfacePoint(surface, q[0], q[1]), rc = radius(p[2]);
				samples++;
				var depth = rc == null ? -Infinity : rc - Math.hypot(p[0], p[1]);
				if (!(handle in worst) || depth > worst[handle]) worst[handle] = depth;
			});
		}
		return { worst : worst, samples : samples };
	};

	// The ends of the editor's slider for each number node: its range as the editor resolves it (editor/main.tsx
	// ParamControl: the node's view.params range when given, else the default range at its value's scale)
	var sliderEnds = function (d) {
		var out = esbuild.buildSync({ entryPoints : [path.join(__dirname, '..', 'editor', 'controls', 'math.ts')], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		var params = (d.view && d.view.params) || {}, ends = [];
		Object.keys(d.nodes).filter(function (id) { return d.nodes[id].type == 'number'; }).forEach(function (id) {
			var meta = params[id] || {}, range = m.exports.resolve(d.nodes[id].in.value, { min : meta.min, max : meta.max, step : meta.step }, false, false);
			ends.push([id, range.min], [id, range.max]);
		});
		return ends;
	};

	describe('the vase\'s handles stop at its inner wall, at the default values and at each slider\'s end (#407)', function () {
		var wasm;
		before(async function () {
			var Module = (await import('manifold-3d')).default;
			wasm = await Module();
			wasm.setup();
		});
		var manifold = function (mesh) { return new wasm.Manifold(new wasm.Mesh(mesh.toManifoldMesh())); };

		var d = vaseDoc(), ends = sliderEnds(d);
		it('has 12 slider ends: 6 number nodes, each from 0 to 1, 2 or 5 × 10ⁿ', function () {
			ends.map(function (e) { return e[0] + '=' + e[1]; }).should.eql(['h=0', 'h=500', 'belly=0', 'belly=100', 'neck=0', 'neck=50',
				'flare=0', 'flare=50', 'wall=0', 'wall=10', 'base=0', 'base=20']);
		});
		// Two ends build no vase, on main as on this branch. h = 0: the cavity's radius divides by the height, refused at
		// once (checked below). wall = 0: the cavity's wall is the body's wall, and the Boolean refuses after about two
		// minutes ("could not place the seam crossing of an intersection curve"), too long for a test; not run here.
		var refused = { 'h=0' : /Expression/ }, notRun = { 'wall=0' : true };
		// The genus is 2, for the two handles, except at two ends, where main's order gives the same. base = 0: the cavity
		// reaches the bottom, the floor is gone and the vase is an open tube, one more hole (3). flare = 50: the lip's flare
		// widens the body over the handles, whose tubes then run inside the wall and only bulge out of it, so no handle
		// leaves a hole (0).
		var genusAt = { 'base=0' : 3, 'flare=50' : 0 };
		var cases = [['the default values', {}]].concat(ends.map(function (e) { var s = {}; s[e[0]] = e[1]; return [e[0] + '=' + e[1], s]; }));

		cases.forEach(function (c) {
			var name = c[0], set = c[1];
			if (notRun[name]) return;
			if (refused[name]) {
				it('at ' + name + ' the vase is refused, as on main', function () {
					(function () { new Graph().evaluate(d, { set : set }); }).should.throw(refused[name]);
				});
				return;
			}
			it('at ' + name + ': no sample of the handles lies inside the cavity (to 1e-6 mm), and the vase is a closed 2-manifold with manifold-3d\'s genus @slow', function () {
				var g = new Graph();
				var cav = g.evaluate(d, { output : '@cavity', set : set });
				var radius = cavityRadius(cav.result.faces[cav.faceNames.indexOf('cavity/cavityShape.wall')].surface);
				var r = g.evaluate(d, { set : set });
				made(r.verdict, (r.verdict.reasons || []).join('; '));
				var got = handleDepths(r, radius);
				Object.keys(got.worst).sort().should.eql(['handle', 'handle2'], 'both handles are in the vase');
				got.samples.should.be.above(1000);
				Object.keys(got.worst).forEach(function (h) { got.worst[h].should.be.belowOrEqual(1e-6, h + ' reaches into the cavity'); });
				// closed, and the genus manifold-3d gives the same Boolean on the operands' meshes
				var report = r.result.report.manifold;
				report.closedManifold.should.be.true();
				var m = manifold(r.result.mesh);
				m.status().should.equal('NoError');
				m.genus().should.equal(report.genus);
				var mesh = function (out) { return manifold(new Graph().evaluate(d, { output : out, set : set }).result.mesh); };
				var ref = mesh('@body').add(mesh('@handles')).subtract(mesh('@cavity'));
				ref.genus().should.equal(report.genus);
				report.genus.should.equal(name in genusAt ? genusAt[name] : 2);
				m.volume().should.be.approximately(ref.volume(), 2e-3 * ref.volume());
			});
		});
	});
});
