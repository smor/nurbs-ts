var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var jitter = require('../dist/core/Jitter.js').jitter;
var budget = require('./support/budget.cjs');
var exactSolid = require('./support/exactSolid.cjs');

// The exact view by rays, slice 3 (#650, plan 03-01): the shapes the rays draw beyond boxes, cylinders, cones and rounded
// prisms. An extrusion of a sketched or catalogue profile (lines, arcs, any rational curve up to degree 3, holes), whose
// sides are crossed by the roots of a cubic (RayRoots, Yuksel's root finder), and a polyhedron (planar polygons: the slab
// method when convex, the polygon test otherwise). Catalogue primitives are described by `Catalog.describe`, which builds
// nothing. Here, in Node, against the exact solids the kernel builds:
//   1. each shape's formula classifies points as the exact faces do, outside 1e-9 of the boundary (float64);
//   2. each crossing a shape's formula gives lies on its boundary: the membership flips across it;
//   3. the first point the ray caster keeps along a ray is the built part's first crossing within 0.05 mm, on a face
//      of that name (a whole part, every leaf, through the plan's float32 numbers);
//   4. the volume by rays is the exact one within 0.2 %;
//   5. a catalogue description has no state of its own, and the drag preview, which has no mesh for these shapes,
//      refuses them with the words it had before.
// The shader itself is drawn and compared with this twin in Chrome by test/testRayDraw.cjs.

var ROOT = path.join(__dirname, '..');
var V = lib.Vec;
var fixture = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var primitive = function (shape) { return { version : 1, features : { p : { type : 'primitive', shape : shape } }, output : 'p' }; };
var PLATE = 'editor/samples/sketched-plate.graph.json';
var TV = 'editor/samples/support-tv-vivatech.graph.json';
var WINDOWS = 'test/fixtures/507/D-six-windows.graph.json';
var POTTERY = 'editor/samples/ceramics/italy-by-period.graph.json';
var REVOLVE = { version : 1, features : { p : { type : 'revolve', profile : [[18, 0], [22, 10], [12, 30], [16, 46]] } }, output : 'p' };

// rays aimed at a box: from a point on the sphere round it (radius its diagonal) to a point drawn inside it
var rayOf = function (bb, seed, k) {
	var c = V.mul(0.5, V.add(bb.min, bb.max)), R = V.dist(bb.min, bb.max);
	var from = V.add(c, V.mul(R, V.normalized([jitter(seed, k, 1) - 0.5, jitter(seed, k, 2) - 0.5, jitter(seed, k, 3) - 0.5])));
	var to = [0, 1, 2].map(function (i) { return bb.min[i] + (bb.max[i] - bb.min[i]) * jitter(seed, k, 4 + i); });
	return { from : from, d : V.normalized(V.sub(to, from)) };
};
var bvhOf = function (vertices, triangles) {
	var m = new lib.TriMesh();
	vertices.forEach(function (p) { m.addVertex(p); });
	triangles.forEach(function (t) { m.addTriangle(t[0], t[1], t[2]); });
	return new lib.MeshBVH(m);
};
var boxOf = function (vertices) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	vertices.forEach(function (p) { for (var c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); } });
	return { min : lo, max : hi };
};
// the name of a face without its piece ("base.+z#2" is "base.+z")
var whole = function (name) { return name.replace(/#[0-9]+$/, ''); };

// One leaf each, every new kind and the profiles that test it: lines and a full circle (a hole) from a constrained sketch,
// rational arcs, a profile of several loops whose caps the kernel splits, rounded corners, a polyhedron that is not convex
// and two that are.
var SINGLE = [
	{ name : 'the sketched plate (lines, a circular hole)', doc : fixture(PLATE), kind : 'extrusion' },
	{ name : 'the catalogue\'s heart prism (arcs)', doc : primitive('heart prism'), kind : 'extrusion' },
	{ name : 'the catalogue\'s U section (caps split in three faces)', doc : primitive('U section'), kind : 'extrusion' },
	{ name : 'the catalogue\'s rounded polygon prism', doc : primitive('rounded polygon prism'), kind : 'extrusion' },
	{ name : 'the catalogue\'s star pyramid (not convex)', doc : primitive('star pyramid'), kind : 'polyhedron' },
	{ name : 'the catalogue\'s icosahedron', doc : primitive('icosahedron'), kind : 'polyhedron' },
	{ name : 'the catalogue\'s frustum (a scaled prism)', doc : primitive('frustum'), kind : 'polyhedron' },
	{ name : 'the catalogue\'s torus (a closed meridian off the axis)', doc : primitive('torus'), kind : 'revolution' },
	{ name : 'the catalogue\'s spherical sector', doc : primitive('spherical sector'), kind : 'revolution' },
	{ name : 'the catalogue\'s egg (a rational meridian)', doc : primitive('egg'), kind : 'revolution' },
	{ name : 'the catalogue\'s conical tube (a hole along the axis)', doc : primitive('conical tube'), kind : 'revolution' },
	{ name : 'a revolved profile through four circles', doc : REVOLVE, kind : 'revolution' },
	{ name : 'the pottery\'s jug (a sketched section turned)', doc : fixture(POTTERY), output : 'EBA_jug', kind : 'revolution' },
];
// a single-leaf case's tree, its leaf's map to its formula's frame, and the exact solid
var single = function (c) {
	var g = new lib.Graph(), opts = c.output == null ? {} : { output : c.output }, tree = g.previewTree(c.doc, opts);
	should(tree.unsupported).equal(undefined);
	tree.leaves.length.should.equal(1);
	tree.form.should.equal(0);
	var leaf = tree.leaves[0];
	leaf.shape.kind.should.equal(c.kind);
	var r = g.evaluate(c.doc, opts);
	return { leaf : leaf, toFormula : lib.Canonical.inverse(leaf.matrix), solid : r.result };
};

describe('a slice 3 shape\'s formula classifies points as the exact solid does (#650)', function () {
	this.timeout(budget(300000));

	// 4,000 points a shape: half through its box grown by a fifth, half near its boundary (a point of the built part's mesh
	// moved along a drawn direction by a distance drawn between 1e-7 and 0.1 mm, on a logarithmic scale, either way)
	var POINTS = 2000;
	SINGLE.forEach(function (c, ci) {
		it('on ' + c.name + ', the formula classifies 4,000 points like the exact faces, outside 1e-9 of the boundary @slow', function () {
			var s = single(c), mesh = s.solid.mesh, v = mesh.vertices, tris = mesh.triangles, bb = boxOf(v);
			// An extrusion is held to its exact faces (test/support/exactSolid.cjs). A polyhedron's faces are planar, and the
			// nearest-face rule, which projects on a face's untrimmed surface, does not hold for a trimmed plane (a star's
			// base, seen from below, projects inside its rectangle); its built mesh is its faces exactly (a plane is
			// triangulated with no chord), so a point is held to the mesh's containment, at float64's rounding of the
			// corners (1e-14 of 20 mm), with every point counted.
			var reference = c.kind == 'polyhedron' ? (function (bvh) { return function (p) { return { inside : bvh.contains(p), distance : Infinity }; }; })(bvhOf(v, tris)) : exactSolid.exact(s.solid, s.leaf.shape);
			var pts = [];
			for (var k = 0; k < POINTS; k++) pts.push([0, 1, 2].map(function (i) { var w = bb.max[i] - bb.min[i]; return bb.min[i] - 0.2 * w + 1.4 * w * jitter(300 + ci, k, i); }));
			for (k = 0; k < POINTS; k++) {
				var t = tris[Math.floor(jitter(300 + ci, k, 10) * tris.length)], a = jitter(300 + ci, k, 11), b = jitter(300 + ci, k, 12);
				if (a + b > 1) { a = 1 - a; b = 1 - b; }
				var dir = V.normalized([jitter(300 + ci, k, 13) - 0.5, jitter(300 + ci, k, 14) - 0.5, jitter(300 + ci, k, 15) - 0.5]);
				var step = Math.pow(10, -7 + 6 * jitter(300 + ci, k, 16)) * (jitter(300 + ci, k, 17) < 0.5 ? -1 : 1);
				pts.push([0, 1, 2].map(function (i) { var A = v[t[0]][i], B = v[t[1]][i], C = v[t[2]][i]; return A + a * (B - A) + b * (C - A) + step * dir[i]; }));
			}
			var counted = 0, inside = 0, wrong = [];
			pts.forEach(function (p) {
				var e = reference(p);
				if (e.distance < exactSolid.BOUNDARY) return;
				counted++;
				if (e.inside) inside++;
				if (lib.Canonical.inside(s.leaf.shape, lib.Canonical.apply(s.toFormula, p)) != e.inside) wrong.push({ p : p, exact : e });
			});
			console.log('      ' + c.name + ': ' + counted + ' points counted (' + inside + ' inside), ' + wrong.length + ' classified differently');
			counted.should.be.above(3950);
			inside.should.be.above(400);
			(counted - inside).should.be.above(400);
			wrong.slice(0, 5).should.eql([]);
		});
	});
});

describe('each crossing a slice 3 shape\'s formula gives lies on its boundary (#650)', function () {
	this.timeout(budget(60000));

	// How far either side of a crossing its membership is read, as a share of the shape's size (testRayPlans.cjs's SIDE)
	var SIDE = 1e-7;
	SINGLE.forEach(function (c, ci) {
		it('on 2,000 rays through ' + c.name + ', the membership differs either side of every crossing, and the crossings come in and out in turn', function () {
			var s = single(c), k = lib.Canonical.pack(s.leaf.shape), inv = lib.Canonical.inverse(lib.Canonical.compose(s.leaf.matrix, k.frame));
			var inside = function (p) { return lib.Canonical.insidePacked(k.kind, k.values, 0, p); };
			var bb = boxOf(s.solid.mesh.vertices), eps = SIDE * V.dist(bb.min, bb.max), crossings = 0, flips = 0, turns = 0, rays = 0, most = 0;
			for (var r = 0; r < 2000; r++) {
				var ray = rayOf(bb, 400 + ci, r);
				var o = lib.Canonical.apply(inv, ray.from), d = V.sub(lib.Canonical.apply(inv, V.add(ray.from, ray.d)), o), out = [];
				lib.Canonical.hits(k.kind, k.values, 0, o, d, out);
				out.sort(function (a, b) { return a.t - b.t; });
				if (out.length > 0) rays++;
				most = Math.max(most, out.length);
				out.length.should.be.belowOrEqual(lib.Canonical.maxHits(k.kind, k.values, 0));
				var was = false;
				out.forEach(function (h) {
					crossings++;
					var at = function (t) { return [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]; };
					var before = inside(at(h.t - eps)), after = inside(at(h.t + eps));
					if (before != after) flips++;
					if (after != was) turns++;
					was = after;
					h.face.should.be.aboveOrEqual(0);
				});
				was.should.be.false('the ray ends outside the shape');
			}
			console.log('      ' + c.name + ': ' + rays + ' of 2000 rays meet it, ' + crossings + ' crossings (at most ' + most + ' on a ray), ' + flips + ' with the membership different either side, ' + turns + ' in turn');
			rays.should.be.above(400);
			flips.should.be.aboveOrEqual(crossings * 0.999);
			turns.should.be.aboveOrEqual(crossings * 0.999);
		});
	});
});

describe('the first point the ray caster keeps on a slice 3 part is the built part\'s boundary (#650)', function () {
	this.timeout(budget(600000));

	// #650's 0.05 mm. The built part is read through its export mesh at a chordal tolerance of 0.002 mm (CHORDAL), so that
	// the mesh's own chords stay far below the bound: at the editor's 0.1 mm a circular hole of radius 5 is meshed 0.054 mm
	// inside its circle.
	var TOL = 0.05, CHORDAL = 0.002;
	var MULTI = [
		{ name : 'the sketched plate', doc : fixture(PLATE) },
		{ name : 'the TV support\'s façade (9 leaves)', doc : fixture(TV), output : 'facade' },
		{ name : 'the TV support', doc : fixture(TV), output : 'support' },
		{ name : 'the TV support\'s attachment', doc : fixture(TV), output : 'attache' },
		{ name : 'the six windows one by one (13 leaves)', doc : fixture(WINDOWS), output : 'one-by-one-6' },
		{ name : 'a revolved profile through four circles', doc : REVOLVE },
		{ name : 'the pottery\'s jug', doc : fixture(POTTERY), output : 'EBA_jug' },
		{ name : 'the pottery\'s amphora', doc : fixture(POTTERY), output : 'EBA_amphora' },
		{ name : 'the pottery\'s krater', doc : fixture(POTTERY), output : 'EIA2_krater' },
	];
	// every catalogue primitive that has a description (a prism, a polyhedron, a box or a revolution), at its defaults
	var CATALOGUE = lib.Catalog.ENTRIES.filter(function (e) { return e.describe != null; })
		.map(function (e) { return { name : 'the catalogue\'s ' + e.name, doc : primitive(e.name), rays : 500 }; });
	MULTI.concat(CATALOGUE).forEach(function (part, pi) {
		var N = part.rays || 2000;
		it('on ' + part.name + ', the first point kept along each of ' + N + ' rays is the built part\'s first crossing, within ' + TOL + ' mm, on a face of the name the ray caster gives @slow', function () {
			var g = new lib.Graph(), opts = part.output == null ? {} : { output : part.output };
			var tree = g.previewTree(part.doc, opts), plan = lib.RayPlans.plan(tree, { maxVectors : 100000 });
			should(plan.unsupported).equal(undefined);
			var r = g.evaluate(part.doc, Object.assign({ mesh : { chordal : CHORDAL } }, opts)), ex = r.export, verts = ex.mesh.vertices;
			// the built part's faces, each a tree of triangles; and all faces of one name (a face the ray caster names may be
			// several of the built part's: a cap split in pieces "bottom.0", "bottom.1"...)
			var byFace = r.result.faces.map(function () { return []; }), byName = {};
			ex.mesh.triangles.forEach(function (t, k) { byFace[ex.faceOf[k]].push(t); });
			byFace.forEach(function (ts, f) {
				var n = whole(r.faceNames[f]);
				[n, n.replace(/\.[0-9]+$/, '')].forEach(function (key) { var list = byName[key] = byName[key] || []; ts.forEach(function (t) { list.push(t); }); });
			});
			var faces = byFace.map(function (ts) { return ts.length == 0 ? null : bvhOf(verts, ts); }), named = {};
			var namedTree = function (n) { if (!(n in named)) named[n] = byName[n] == null ? null : bvhOf(verts, byName[n]); return named[n]; };
			var bb = ex.mesh.boundingBox(), both = 0, agree = 0, far = [], worst = 0, same = 0, through = 0, other = {};
			for (var k = 0; k < N; k++) {
				var ray = rayOf(bb, 500 + pi, k), te = Infinity, fe = -1;
				faces.forEach(function (b, f) { if (b == null) return; var t = b.raycast(ray.from, ray.d); if (t < te) { te = t; fe = f; } });
				var h = lib.RayPlans.trace(plan, ray.from, ray.d), tp = h == null ? Infinity : h.t;
				if (te == Infinity && tp == Infinity) continue;
				both++;
				var gap = Math.abs(te - tp);
				if (!(gap <= TOL)) { far.push(gap); continue; }
				agree++;
				worst = Math.max(worst, gap);
				var name = plan.faces[h.leaf][h.face], exact = whole(r.faceNames[fe]);
				if (name == exact || exact.indexOf(name + '.') == 0) same++;
				else other[name + ' / ' + exact] = (other[name + ' / ' + exact] || 0) + 1;
				// the face of that name passes through the point: where faces of two leaves coincide, either names it
				var b = namedTree(name);
				if (b != null && b.raycast(ray.from, ray.d, Math.max(0, tp - TOL)) <= tp + TOL) through++;
				V.dot(h.normal, ray.d).should.be.below(0);
			}
			var others = Object.keys(other).map(function (x) { return x + ' ' + other[x]; });
			console.log('      ' + part.name + ': leaves ' + tree.leaves.length + ', crossings kept ' + plan.hits + ', ' + ((plan.rows.length + plan.values.length) / 4) + ' vec4; ' + agree + ' of ' + both + ' first crossings within ' + TOL + ' mm (largest ' + worst.toFixed(5) + '), '
				+ same + ' named as the built part\'s first face, ' + through + ' on a face of their name, ' + far.length + ' further apart' + (others.length > 0 ? ' (other names: ' + others.slice(0, 4).join(', ') + ')' : ''));
			both.should.be.above(N / 5);
			far.length.should.be.belowOrEqual(both / 200);
			// named as the built part names its first face there (where faces of two leaves coincide, both after the earlier
			// leaf), and that face passes through the point: where faces meet at an edge, either may be named, 1 in 100
			same.should.be.aboveOrEqual(agree * 0.99);
			through.should.be.aboveOrEqual(agree * 0.99);
		});
	});
});

describe('the volume by rays of a slice 3 part is the exact volume (#650)', function () {
	this.timeout(budget(300000));

	// The reference is the built part's export mesh at a chord of 0.002 mm, its volume by the divergence theorem: the
	// editor's report reads its view mesh (0.1 mm chords), which on the catalogue's torus is 0.32 % short of 2 pi^2 R r^2.
	var LIMIT = 0.002, N = 300, CHORDAL = 0.002;
	var meshVolume = function (m) {
		var v = 0;
		m.triangles.forEach(function (t) { var a = m.vertices[t[0]], b = m.vertices[t[1]], c = m.vertices[t[2]]; v += V.dot(a, V.cross(b, c)) / 6; });
		return v;
	};
	var PARTS = [
		{ name : 'the sketched plate', doc : fixture(PLATE) },
		{ name : 'the TV support\'s façade', doc : fixture(TV), output : 'facade' },
		{ name : 'the six windows one by one', doc : fixture(WINDOWS), output : 'one-by-one-6' },
		{ name : 'the catalogue\'s U section', doc : primitive('U section') },
		{ name : 'the catalogue\'s star pyramid', doc : primitive('star pyramid') },
		{ name : 'the catalogue\'s snub cube', doc : primitive('snubCube') },
		{ name : 'the catalogue\'s torus, rays along the axis', doc : primitive('torus') },
		{ name : 'the catalogue\'s torus, rays across the axis', doc : primitive('torus'), across : true },
		{ name : 'the catalogue\'s egg, rays across the axis', doc : primitive('egg'), across : true },
		{ name : 'the pottery\'s jug, rays across the axis', doc : fixture(POTTERY), output : 'EBA_jug', across : true },
	];
	PARTS.forEach(function (part, pi) {
		it('on ' + part.name + ', ' + N + ' x ' + N + ' rays measure the volume within 0.2 % of the exact one @slow', function () {
			var g = new lib.Graph(), opts = part.output == null ? {} : { output : part.output };
			var plan = lib.RayPlans.plan(g.previewTree(part.doc, opts), { maxVectors : 100000 }), ex = g.evaluate(part.doc, Object.assign({ mesh : { chordal : CHORDAL } }, opts)).export, bb = ex.mesh.boundingBox();
			should(plan.unsupported).equal(undefined);
			// rays along z, or along x (across a revolution's axis: the level rays, whose crossings come from the circle)
			var a = part.across ? 1 : 0, b = 2, c = part.across ? 0 : 2;
			if (!part.across) { a = 0; b = 1; }
			var w = bb.max[a] - bb.min[a], h = bb.max[b] - bb.min[b], sum = 0, dir = [0, 0, 0];
			dir[c] = 1;
			for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) {
				var o = [0, 0, 0];
				o[a] = bb.min[a] + w * (i + jitter(600 + pi, i * N + j, 1)) / N;
				o[b] = bb.min[b] + h * (j + jitter(600 + pi, i * N + j, 2)) / N;
				o[c] = bb.min[c] - 1;
				sum += lib.RayPlans.length(plan, o, dir);
			}
			var volume = sum * (w / N) * (h / N), exact = meshVolume(ex.mesh), off = volume / exact - 1;
			console.log('      ' + part.name + ': ' + volume.toFixed(2) + ' mm3 by rays, ' + exact.toFixed(2) + ' exact, ' + (100 * off).toFixed(4) + ' %');
			Math.abs(off).should.be.below(LIMIT);
		});
	});
});

describe('a catalogue description and the drag preview (#650)', function () {
	it('two descriptions asked in turn each keep their own numbers: a description holds no state', function () {
		var a = JSON.stringify(lib.Catalog.describe('star prism', { points : 5 }));
		var b = JSON.stringify(lib.Catalog.describe('polygon prism', { sides : 9 }));
		JSON.stringify(lib.Catalog.describe('star prism', { points : 5 })).should.equal(a);
		JSON.stringify(lib.Catalog.describe('polygon prism', { sides : 9 })).should.equal(b);
		a.should.not.equal(b);
		(function () { lib.Catalog.describe('no such primitive', {}); }).should.throw(/no primitive named "no such primitive"/);
	});

	it('a shape drawn by rays alone is refused by the drag preview with the words it had before, naming the feature', function () {
		var g = new lib.Graph(), opts = { tolerance : 0.01 };
		lib.PreviewPlans.plan(g.previewTree(primitive('star prism'), {}), opts).should.eql({ unsupported : 'the primitive "star prism" has no formula for a preview yet', feature : 'p' });
		lib.PreviewPlans.plan(g.previewTree(primitive('icosahedron'), {}), opts).should.eql({ unsupported : 'the primitive "icosahedron" has no formula for a preview yet', feature : 'p' });
		lib.PreviewPlans.plan(g.previewTree(fixture(PLATE), {}), opts).should.eql({ unsupported : 'a extrude has no formula for a preview yet', feature : 'plate' });
		// the cone keeps its mesh and its preview
		should(lib.PreviewPlans.plan(g.previewTree(primitive('cone'), {}), opts).unsupported).equal(undefined);
	});
});
