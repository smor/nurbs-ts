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
var VASE = 'editor/samples/art-nouveau-vase.graph.json', VINE = 'editor/samples/vine-column.graph.json';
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
		// a pipe in a union: the vase's handles are tubes whose ends sit inside the turned body (their caps inside it, the
		// crossings grouped across a revolution and two tubes, less the hollow), the vine column's three tendrils round it.
		// Both are read through a mesh at 0.0005 mm: at CHORDAL, 6 of the vase's 1,540 rays and 2 of the column's 1,257
		// were further apart than TOL, all grazing a turned wall (1.4 to 3.6 degrees), 0.0018 to 0.0035 mm apart along
		// its normal, the mesh's triangles sagging inside the curved wall a little past the chord its edges keep; at
		// 0.0005 mm none is.
		{ name : 'the art nouveau vase (a body turned, two tube handles, hollowed)', doc : fixture(VASE), output : 'vase', chordal : 0.0005 },
		{ name : 'the vine column (a turned column, three tubes round it)', doc : fixture(VINE), output : 'column', chordal : 0.0005 },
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
			var chordal = part.chordal || CHORDAL, r = g.evaluate(part.doc, Object.assign({ mesh : { chordal : chordal } }, opts)), ex = r.export, verts = ex.mesh.vertices;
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
				if (!(gap <= TOL)) {
					// how the ray meets the surface there: its angle to the face the ray caster gives, and the gap along that
					// face's normal, to set beside the export mesh's chord (CHORDAL), which lies inside a curved face
					var miss = { gap : gap, face : h == null ? null : plan.faces[h.leaf][h.face] };
					if (h != null && te < Infinity) {
						var cos = Math.abs(V.dot(V.normalized(h.normal), ray.d));
						miss.degrees = 90 - Math.acos(Math.min(1, cos)) * 180 / Math.PI;
						miss.normal = gap * cos;
					}
					far.push(miss);
					continue;
				}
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
			far.forEach(function (m) {
				console.log('        further apart: ' + m.gap.toFixed(4) + ' mm along the ray' + (m.degrees == null ? ', one of the two misses' : ', at ' + m.degrees.toFixed(2) + ' degrees to "' + m.face + '", '
					+ m.normal.toFixed(4) + ' mm along its normal (the export mesh\'s chordal tolerance ' + chordal + ' mm)'));
			});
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

	// The reference is the closed form where there is one (the torus, 2 pi^2 R r^2 with R = 20 and r = 6, its defaults),
	// else the built part's export mesh at a chord of 0.002 mm, its volume by the divergence theorem. Both meshes fall
	// short of a curved part (#612): on the torus the export mesh at 0.002 mm is 0.039 % short of the closed form, and the
	// editor's report, which reads the view mesh (0.1 mm chords), 0.32 %.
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
		{ name : 'the catalogue\'s torus, rays along the axis', doc : primitive('torus'), exact : 2 * Math.PI * Math.PI * 20 * 36 },
		{ name : 'the catalogue\'s torus, rays across the axis', doc : primitive('torus'), across : true, exact : 2 * Math.PI * Math.PI * 20 * 36 },
		{ name : 'the catalogue\'s egg, rays across the axis', doc : primitive('egg'), across : true },
		{ name : 'the pottery\'s jug, rays across the axis', doc : fixture(POTTERY), output : 'EBA_jug', across : true },
		{ name : 'the art nouveau vase (two tube handles in a turned body), rays across the axis', doc : fixture(VASE), output : 'vase', across : true },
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
			var volume = sum * (w / N) * (h / N), exact = part.exact != null ? part.exact : meshVolume(ex.mesh), off = volume / exact - 1;
			console.log('      ' + part.name + ': ' + volume.toFixed(2) + ' mm3 by rays, ' + exact.toFixed(2) + ' exact, ' + (100 * off).toFixed(4) + ' %');
			Math.abs(off).should.be.below(LIMIT);
		});
	});
});

// Rays within 1e-4 of level (plan 03-02's must-have; the regime of the pinholes fixed in 3e931ac0, where a ray runs along
// a parallel and one of the two equations of its crossing loses its digits): for the torus, the egg and the jug, rays
// with dz in {0, +-1e-9, +-1e-7, +-1e-5, +-1e-4}, at 40 heights across the shape and at its top and bottom parallels and
// 1e-6, 1e-4 and 1e-2 of the span inside them, from 5 directions round the axis, passing the axis at 4 distances.
describe('rays within 1e-4 of level on a revolution (#650)', function () {
	this.timeout(budget(300000));

	var DZ = [0, 1e-9, -1e-9, 1e-7, -1e-7, 1e-5, -1e-5, 1e-4, -1e-4];
	// The first point is held to an exact reference where there is one: the torus's implicit equation (R = 20, r = 6, its
	// middle at z = 6), sampled every 0.002 mm along the ray and bisected to 1e-12 mm. Elsewhere it is held to the export
	// mesh at 0.002 mm, except within 0.01 mm of the top and bottom parallels: there the mesh, inscribed in the faces, lies
	// up to its chord below them and misses the short chords a level ray cuts, which the formula keeps.
	var TORUS = function (p) { var x = p[0], y = p[1], z = p[2] - 6, q = x * x + y * y + z * z + 400 - 36; return q * q - 1600 * (x * x + y * y); };
	// the length of the ray inside the reference (F < 0), its spans between the roots found as firstRoot finds them
	var insideLength = function (F, from, d, length) {
		var STEP = 0.002, prev = F(from), last = 0, total = 0;
		for (var t = STEP; t <= length; t += STEP) {
			var f = F(V.add(from, V.mul(t, d)));
			if ((f < 0) != (prev < 0)) {
				var lo = t - STEP, hi = t, flo = prev;
				while (hi - lo > 1e-12) { var mid = 0.5 * (lo + hi), fm = F(V.add(from, V.mul(mid, d))); if ((fm < 0) == (flo < 0)) { lo = mid; flo = fm; } else hi = mid; }
				var x = 0.5 * (lo + hi);
				if (prev < 0) total += x - last;
				last = x;
			}
			prev = f;
		}
		return total;
	};
	var firstRoot = function (F, from, d, length) {
		var STEP = 0.002, prev = F(from);
		for (var t = STEP; t <= length; t += STEP) {
			var f = F(V.add(from, V.mul(t, d)));
			if ((f < 0) != (prev < 0)) {
				var lo = t - STEP, hi = t, flo = prev;
				while (hi - lo > 1e-12) { var mid = 0.5 * (lo + hi), fm = F(V.add(from, V.mul(mid, d))); if ((fm < 0) == (flo < 0)) { lo = mid; flo = fm; } else hi = mid; }
				return 0.5 * (lo + hi);
			}
			prev = f;
		}
		return Infinity;
	};
	var CASES = [
		{ name : 'the catalogue\'s torus', doc : primitive('torus'), implicit : TORUS },
		{ name : 'the catalogue\'s egg', doc : primitive('egg') },
		{ name : 'the pottery\'s jug', doc : fixture(POTTERY), output : 'EBA_jug' },
	];
	// the rays: each { from, d, end } (end: at a top or bottom parallel exactly, where a level ray only touches the shape)
	var raysOf = function (bb) {
		var lo = bb.min[2], hi = bb.max[2], span = hi - lo, R = Math.max(bb.max[0], -bb.min[0], bb.max[1], -bb.min[1]), out = [];
		var heights = [];
		for (var k = 1; k <= 40; k++) heights.push({ z : lo + span * (k - 0.5) / 40, end : false, edge : span * (0.5 - Math.abs((k - 0.5) / 40 - 0.5)) });
		heights.push({ z : lo, end : true, edge : 0 }, { z : hi, end : true, edge : 0 });
		[1e-6, 1e-4, 1e-2].forEach(function (f) { heights.push({ z : lo + f * span, end : false, edge : f * span }, { z : hi - f * span, end : false, edge : f * span }); });
		heights.forEach(function (h) {
			for (var a = 0; a < 5; a++) {
				var th = 0.37 + a * 2 * Math.PI / 5, u = [Math.cos(th), Math.sin(th)], n = [-u[1], u[0]];
				[0, 0.3, 0.7, 0.95].forEach(function (off) {
					DZ.forEach(function (dz) {
						var d = V.normalized([u[0], u[1], dz]);
						// from 3 R back along the ray, at height h.z where the ray passes nearest the axis
						var mid = [off * R * n[0], off * R * n[1], h.z];
						out.push({ from : V.sub(mid, V.mul(3 * R, d)), d : d, end : h.end, edge : h.edge, length : 6 * R });
					});
				});
			}
		});
		return out;
	};
	CASES.forEach(function (c, ci) {
		it('on ' + c.name + ', every crossing of a near-level ray lies on the boundary, and the first point is the built part\'s within 0.05 mm @slow', function () {
			var g = new lib.Graph(), opts = c.output == null ? {} : { output : c.output }, tree = g.previewTree(c.doc, opts);
			tree.leaves.length.should.equal(1);
			tree.leaves[0].shape.kind.should.equal('revolution');
			// level in the model is level in the formula's frame: the leaf is not turned
			tree.leaves[0].matrix.forEach(function (row, i) { row.slice(0, 3).should.eql([0, 1, 2].map(function (j) { return i == j ? 1 : 0; })); });
			var plan = lib.RayPlans.plan(tree, { maxVectors : 100000 });
			var k = lib.Canonical.pack(tree.leaves[0].shape), toFormula = lib.Canonical.inverse(lib.Canonical.compose(tree.leaves[0].matrix, k.frame));
			var inside = function (p) { return lib.Canonical.insidePacked(k.kind, k.values, 0, lib.Canonical.apply(toFormula, p)); };
			var ex = g.evaluate(c.doc, Object.assign({ mesh : { chordal : 0.002 } }, opts)).export, bb = ex.mesh.boundingBox(), bvh = bvhOf(ex.mesh.vertices, ex.mesh.triangles);
			var eps = 1e-7 * V.dist(bb.min, bb.max), rays = raysOf(bb), lengths = 0, worstLength = 0, longer = 0, crossings = 0, flips = 0, onFace = 0, grazes = 0, both = 0, agree = 0, far = 0, worst = 0;
			// a graze (below) is within RAY_RIM of the shape's size, the size the formula's first numbers carry
			var rim = require('../dist/core/Constants.js').RAY_RIM * k.values[1];
			rays.forEach(function (r) {
				// every crossing off the end parallels lies on the boundary (at an end parallel a level ray only touches), the
				// formula's own crossings in float64 (the plan's numbers are float32, 1e-6 off, far more than eps), in the
				// formula's frame (the leaf is not turned, so level stays level)
				var found = [], o = lib.Canonical.apply(toFormula, r.from), d = lib.Canonical.apply(toFormula, V.add(r.from, r.d)).map(function (q, i) { return q - o[i]; });
				var insideF = function (q) { return lib.Canonical.insidePacked(k.kind, k.values, 0, q); };
				lib.Canonical.hits(k.kind, k.values, 0, o, d, found);
				// (one crossing found twice on a face, within the hair, is one: the ray caster keeps the first found, `rayConsider`,
				// which is the root of G; a touch near it, taken at the turn's height between two near roots, lies up to a hair off)
				var kept = found.filter(function (x, i) { return !found.slice(0, i).some(function (y) { return y.face == x.face && Math.abs(y.t - x.t) <= 1e-4 + 2e-5 * x.t; }); });
				if (!r.end) kept.forEach(function (x) {
					crossings++;
					var p = V.add(o, V.mul(x.t, d)), n = V.normalized(x.normal);
					var flipsAt = function (w, dl) { return insideF(V.add(p, V.mul(-dl, w))) != insideF(V.add(p, V.mul(dl, w))); };
					// the membership flips across the crossing along the ray; or, where the ray runs nearly along the surface
					// (near a top or bottom parallel), across the surface within eps of the point: there the crossing's t is
					// ill-conditioned (1e-3 off along the ray is 2e-6 off the surface near the torus's bottom), not the point
					if (flipsAt(d, eps)) flips++;
					else if (flipsAt(n, eps)) onFace++;
					// else a graze: a turn of G taken as a touch where a level ray passes within RAY_RIM of the surface without
					// crossing it, which the formula takes on purpose (RAY_TOUCH) and which changes nothing, as the part's
					// membership is read between crossings; it must still be within the rim of the boundary: the membership
					// is not the same all round the point at that distance (along the normal, the ray and the three axes; at a
					// sharp rim, as the jug's lip, the nearest boundary is the rim's corner, not along the face's normal)
					else if ([n, d, [1, 0, 0], [0, 1, 0], [0, 0, 1]].some(function (w) { var here = insideF(p); return insideF(V.add(p, V.mul(rim, w))) != here || insideF(V.add(p, V.mul(-rim, w))) != here; })) grazes++;
				});
				// the length inside along the ray, against the exact one where there is a reference equation: a pair of
				// crossings missed (a short chord the formula loses) shows as a length short by that chord
				if (c.implicit != null && !r.end) {
					var gapLength = Math.abs(lib.RayPlans.length(plan, r.from, r.d) - insideLength(c.implicit, r.from, r.d, r.length));
					lengths++;
					worstLength = Math.max(worstLength, gapLength);
					if (gapLength > 0.05) longer++;
				}
				if (c.implicit == null && r.edge < 0.01) return;
				// (nor at an end parallel by a ray within 1e-9 of level: it touches the shape, or dips into it by 3 R 1e-9, 8e-8 mm
				// on the torus, below the float's reach of its size, and a hit there is the rounding's choice, the reference's too)
				if (r.end && Math.abs(r.d[2]) <= 1e-9) return;
				var h = lib.RayPlans.trace(plan, r.from, r.d), tp = h == null ? Infinity : h.t, te = c.implicit != null ? firstRoot(c.implicit, r.from, r.d, r.length) : bvh.raycast(r.from, r.d);
				if (tp == Infinity && te == Infinity) return;
				both++;
				var gap = Math.abs(tp - te);
				if (gap <= 0.05) { agree++; worst = Math.max(worst, gap); } else far++;
			});
			console.log('      ' + c.name + ': ' + rays.length + ' near-level rays, ' + crossings + ' crossings off the end parallels: ' + flips + ' flip the membership along the ray, '
				+ onFace + ' within ' + eps.toExponential(1) + ' mm of the surface, ' + grazes + ' grazes within ' + rim.toExponential(1) + ' mm; '
				+ agree + ' of ' + both + ' first points within 0.05 mm of the built part (largest ' + worst.toFixed(5) + '), ' + far + ' further apart');
			rays.length.should.be.aboveOrEqual(2000);
			crossings.should.be.above(1000);
			(flips + onFace + grazes).should.equal(crossings);
			// grazes stay rare: they come only within 1e-4 of the span of a top or bottom parallel (measured: 0.93 % on the torus, 220 of 23641)
			grazes.should.be.belowOrEqual(crossings * 0.02);
			both.should.be.above(1000);
			far.should.equal(0);
			if (c.implicit != null) {
				console.log('      ' + c.name + ': the length inside along ' + lengths + ' rays off the end parallels, against its equation: largest gap ' + worstLength.toFixed(5) + ' mm, ' + longer + ' over 0.05 mm');
				lengths.should.be.above(1000);
				longer.should.equal(0);
			}
		});
	});
});

// A revolution's segment whose box the ray's path misses (CanonicalRevolution.within, #650 slice 7f) is not solved: it
// must be one that gives no crossing, or a picture would change. Every point of such a segment is held to lie farther from
// the ray's path than ten times the most a crossing may lie off its point (RAY_RIM of the size in height, twice it of the
// size squared in squared radius, `rayRevolutionTake`), on rays from every side, near-level ones included; on a pot, the
// box refuses more than half the segments the band lets through.
describe('a meridian segment whose box the ray misses gives no crossing (#650 slice 7f)', function () {
	this.timeout(budget(120000));
	var C = require('../dist/core/Constants.js');
	[
		{ name : 'the catalogue\'s torus', doc : primitive('torus') },
		{ name : 'the catalogue\'s conical tube', doc : primitive('conical tube') },
		{ name : 'the pottery\'s jug', doc : fixture(POTTERY), output : 'EBA_jug', share : 0.5, slow : true },
		{ name : 'the pottery\'s krater', doc : fixture(POTTERY), output : 'EIA2_krater', share : 0.5, slow : true },
	].forEach(function (c, ci) {
		// (a pot's seventy-odd segments make its case take 3.6 s on a quiet machine: tagged slow)
		it('on ' + c.name + ', no point of a refused segment is within ten times a crossing\'s tolerance of the ray' + (c.slow ? ' @slow' : ''), function () {
			var g = new lib.Graph(), tree = g.previewTree(c.doc, c.output == null ? {} : { output : c.output });
			tree.leaves.length.should.equal(1);
			var v = lib.Canonical.pack(tree.leaves[0].shape).values, n = v[0], size = v[1], zc = v[2];
			var rim = C.RAY_RIM * size, grow = 1 + C.RAY_SEGMENT_MARGIN, margin = C.RAY_SEGMENT_MARGIN * size;
			var banded = 0, refused = 0, near = 0, R0 = 0, lo = Infinity, hi = -Infinity;
			for (var i = 0; i < n; i++) { var sg = lib.CanonicalRegion.segmentAt(v, 0, i); R0 = Math.max(R0, v[sg + 1]); lo = Math.min(lo, v[sg + 2]); hi = Math.max(hi, v[sg + 3]); }
			var rays = [];
			for (var k = 0; k < 3000; k++) {
				// from a sphere round the shape towards a point of its box; a third of them within 1e-4 of level
				var dir = V.normalized([jitter(700 + ci, k, 1) - 0.5, jitter(700 + ci, k, 2) - 0.5, k % 3 == 0 ? 2e-4 * (jitter(700 + ci, k, 3) - 0.5) : jitter(700 + ci, k, 3) - 0.5]);
				var to = [R0 * (2 * jitter(700 + ci, k, 4) - 1), R0 * (2 * jitter(700 + ci, k, 5) - 1), lo + (hi - lo) * jitter(700 + ci, k, 6)];
				rays.push({ o : V.sub(to, V.mul(4 * size, dir)), d : dir });
			}
			rays.forEach(function (r) {
				// the ray's terms as `hits` takes them, from its point nearest the shape's middle
				var o = r.o, d = r.d, t0 = -(o[0] * d[0] + o[1] * d[1] + (o[2] - zc) * d[2]) / V.dot(d, d);
				var px = o[0] + t0 * d[0], py = o[1] + t0 * d[1], pz = o[2] + t0 * d[2];
				var a = d[0] * d[0] + d[1] * d[1], b2 = px * d[0] + py * d[1], m2 = px * px + py * py, dz = d[2];
				for (var i = 0; i < n; i++) {
					var sg = lib.CanonicalRegion.segmentAt(v, 0, i), R = grow * v[sg + 1], disc = b2 * b2 - a * (m2 - R * R);
					// the band's test first, as `hits` runs it
					if (a > 0) {
						if (disc < 0) continue;
						var w = Math.sqrt(disc), za = pz + dz * (-b2 - w) / a, zb = pz + dz * (-b2 + w) / a;
						if (Math.max(za, zb) < v[sg + 2] - margin || Math.min(za, zb) > v[sg + 3] + margin) continue;
					} else if (m2 > R * R) continue;
					banded++;
					if (lib.CanonicalRevolution.within(v[sg], R, v[sg + 2], v[sg + 3], size, pz, dz, a, b2, m2)) continue;
					refused++;
					for (var q = 0; q <= 400; q++) {
						var p = lib.CanonicalRegion.point(v, sg, q / 400), rr = p[0] / p[2], z = p[1] / p[2];
						// the ray's squared distance from the axis at the point's height, and its heights at the point's distance
						if (dz != 0) { var u = (z - pz) / dz; if (Math.abs(m2 + 2 * b2 * u + a * u * u - rr * rr) <= 10 * 2 * rim * size) near++; }
						var e = b2 * b2 - a * (m2 - rr * rr);
						if (a > 0 && e >= 0) [-1, 1].forEach(function (sgn) { var u = (-b2 + sgn * Math.sqrt(e)) / a; if (Math.abs(pz + dz * u - z) <= 10 * rim) near++; });
					}
				}
			});
			console.log('      ' + c.name + ': ' + refused + ' of the ' + banded + ' segments the band lets through are refused by their box');
			// (a pot's meridian has some seventy segments, most out of a ray's way; a catalogue shape's few long ones seldom are)
			if (c.share != null) refused.should.be.above(c.share * banded);
			near.should.equal(0);
		});
	});
});

// Pipes (plan 03-03): a circle swept along a rail (a curve through the feature's points), drawn by rays as a canal
// surface: sphere tracing on the distance to the rail less the radius, the rail's foot found per Bezier segment
// (CanonicalTube). The five pipes of the Samples menu, and a straight and a bent one. The built pipe is a swept surface
// fitted to the ideal one within Sweep's 1e-3 mm (its default tolerance), so points nearer the built boundary than FIT
// are not counted; a crossing, the first point and the volume are held as for every other shape.
describe('a pipe by rays is the pipe the kernel builds (#650)', function () {
	this.timeout(budget(600000));

	var FIT = 1e-3;
	var typed = function (file, output, leaf) {
		var m = lib.Graph.compileTyped(fixture(file), { output : output }).model;
		return Object.assign({}, m, { output : leaf });
	};
	var pipe = function (through, radius) { return { version : 1, features : { p : { type : 'pipe', through : through, radius : radius } }, output : 'p' }; };
	var PIPES = [
		{ name : 'the art nouveau vase\'s handle', doc : typed('editor/samples/art-nouveau-vase.graph.json', 'vase', 'handle') },
		{ name : 'the vine column\'s first vine', doc : typed('editor/samples/vine-column.graph.json', 'column', 'v1') },
		// (its tip curls tighter than the others' bends: 200 x 200 rays read it 0.18 % over, 400 x 400 0.06 %)
		{ name : 'the fern sprout\'s frond (a flat spiral)', doc : typed('editor/samples/fern-sprout.graph.json', 'sprout', 'frond'), rays : 400 },
		{ name : 'the tulip lamp\'s stem', doc : typed('editor/samples/tulip-lamp.graph.json', 'lamp', 'stem') },
		{ name : 'the helix tube (61 segments)', doc : typed('editor/samples/helix-frames.graph.json', 'tube', 'tube') },
		{ name : 'a straight pipe through two points', doc : pipe([[0, 0, 0], [30, 10, 20]], 4) },
		{ name : 'a pipe bent through four points', doc : pipe([[0, 0, 0], [20, 0, 10], [30, 15, 30], [10, 30, 40]], 3) },
	];
	var leafOf = function (c) {
		var g = new lib.Graph(), tree = g.previewTree(c.doc);
		should(tree.unsupported).equal(undefined);
		tree.leaves.length.should.equal(1);
		var leaf = tree.leaves[0];
		leaf.shape.kind.should.equal('tube');
		var k = lib.Canonical.pack(leaf.shape);
		return { g : g, tree : tree, leaf : leaf, k : k, inv : lib.Canonical.inverse(lib.Canonical.compose(leaf.matrix, k.frame)) };
	};

	PIPES.forEach(function (c, ci) {
		it('on ' + c.name + ', the formula classifies 2,000 points like the exact faces, outside ' + FIT + ' mm of the built boundary @slow', function () {
			var s = leafOf(c), solid = s.g.evaluate(c.doc, { mesh : { chordal : 0.002 } }).result, v = solid.mesh.vertices, tris = solid.mesh.triangles, bb = boxOf(v);
			var reference = exactSolid.exact(solid, s.leaf.shape), toFormula = lib.Canonical.inverse(s.leaf.matrix), pts = [];
			for (var k = 0; k < 1000; k++) pts.push([0, 1, 2].map(function (i) { var w = bb.max[i] - bb.min[i]; return bb.min[i] - 0.2 * w + 1.4 * w * jitter(700 + ci, k, i); }));
			// near the boundary: a point of the built mesh moved along a drawn direction by 0.001 to 1 mm (FIT to 1 mm), either
			// way, on a logarithmic scale
			for (k = 0; k < 1000; k++) {
				var t = tris[Math.floor(jitter(710 + ci, k, 0) * tris.length)], a = jitter(710 + ci, k, 1), b = jitter(710 + ci, k, 2);
				if (a + b > 1) { a = 1 - a; b = 1 - b; }
				var dir = V.normalized([jitter(710 + ci, k, 3) - 0.5, jitter(710 + ci, k, 4) - 0.5, jitter(710 + ci, k, 5) - 0.5]);
				var step = Math.pow(10, -3 + 3 * jitter(710 + ci, k, 6)) * (jitter(710 + ci, k, 7) < 0.5 ? -1 : 1);
				pts.push([0, 1, 2].map(function (i) { var A = v[t[0]][i], B = v[t[1]][i], C = v[t[2]][i]; return A + a * (B - A) + b * (C - A) + step * dir[i]; }));
			}
			var counted = 0, inside = 0, wrong = [], least = Infinity;
			pts.forEach(function (p) {
				var e = reference(p);
				if (e.distance < FIT) return;
				counted++;
				least = Math.min(least, e.distance);
				if (e.inside) inside++;
				if (lib.Canonical.inside(s.leaf.shape, lib.Canonical.apply(toFormula, p)) != e.inside) wrong.push({ p : p, exact : e });
			});
			console.log('      ' + c.name + ': ' + s.k.values[0] + ' segments, ' + counted + ' points counted (' + inside + ' inside, the nearest ' + least.toExponential(2) + ' mm from the boundary), ' + wrong.length + ' classified differently');
			counted.should.be.above(1800);
			// the band is sampled down to FIT: some points counted lie within twice FIT of the boundary
			least.should.be.below(2 * FIT);
			inside.should.be.above(200);
			(counted - inside).should.be.above(200);
			wrong.slice(0, 5).should.eql([]);
		});

		it('on 500 rays through ' + c.name + ', the membership differs either side of every crossing, and they come in and out in turn', function () {
			var s = leafOf(c), k = s.k, inside = function (p) { return lib.Canonical.insidePacked(k.kind, k.values, 0, p); };
			var bb = boxOf(s.g.evaluate(c.doc).result.mesh.vertices), eps = 1e-7 * V.dist(bb.min, bb.max), crossings = 0, flips = 0, turns = 0, rays = 0;
			for (var r = 0; r < 500; r++) {
				var ray = rayOf(bb, 720 + ci, r), o = lib.Canonical.apply(s.inv, ray.from), d = V.sub(lib.Canonical.apply(s.inv, V.add(ray.from, ray.d)), o), out = [];
				lib.Canonical.hits(k.kind, k.values, 0, o, d, out);
				out.sort(function (x, y) { return x.t - y.t; });
				out.length.should.be.belowOrEqual(lib.Canonical.maxHits(k.kind, k.values, 0));
				if (out.length > 0) rays++;
				var was = false;
				out.forEach(function (h) {
					crossings++;
					var at = function (t) { return [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]; };
					var after = inside(at(h.t + eps));
					if (inside(at(h.t - eps)) != after) flips++;
					if (after != was) turns++;
					was = after;
					[0, 1, 2].should.containEql(h.face);
				});
				was.should.be.false('the ray ends outside the pipe');
			}
			console.log('      ' + c.name + ': ' + rays + ' of 500 rays meet it, ' + crossings + ' crossings, ' + flips + ' with the membership different either side, ' + turns + ' in turn');
			rays.should.be.above(50);
			flips.should.equal(crossings);
			turns.should.equal(crossings);
		});

		it('on ' + c.name + ', the first point kept along each of 500 rays is the built pipe\'s first crossing within 0.05 mm, on the face of that name @slow', function () {
			var s = leafOf(c), plan = lib.RayPlans.plan(s.tree, { maxVectors : 100000 });
			should(plan.unsupported).equal(undefined);
			var r = s.g.evaluate(c.doc, { mesh : { chordal : 0.002 } }), ex = r.export, verts = ex.mesh.vertices;
			var byFace = r.result.faces.map(function () { return []; });
			ex.mesh.triangles.forEach(function (t, k) { byFace[ex.faceOf[k]].push(t); });
			var faces = byFace.map(function (ts) { return ts.length == 0 ? null : bvhOf(verts, ts); });
			var bb = ex.mesh.boundingBox(), both = 0, agree = 0, same = 0, worst = 0, far = [];
			for (var k = 0; k < 500; k++) {
				var ray = rayOf(bb, 730 + ci, k), te = Infinity, fe = -1;
				faces.forEach(function (b, f) { if (b == null) return; var t = b.raycast(ray.from, ray.d); if (t < te) { te = t; fe = f; } });
				var h = lib.RayPlans.trace(plan, ray.from, ray.d), tp = h == null ? Infinity : h.t;
				if (te == Infinity && tp == Infinity) continue;
				both++;
				var gap = Math.abs(te - tp);
				if (!(gap <= 0.05)) { far.push(gap); continue; }
				agree++;
				worst = Math.max(worst, gap);
				if (plan.faces[h.leaf][h.face] == whole(r.faceNames[fe])) same++;
			}
			console.log('      ' + c.name + ': ' + agree + ' of ' + both + ' first crossings within 0.05 mm (largest ' + worst.toFixed(5) + '), ' + same + ' named as the built pipe\'s face, ' + far.length + ' further apart');
			both.should.be.above(50);
			far.should.eql([]);
			same.should.be.aboveOrEqual(agree * 0.99);
		});

		it('on ' + c.name + ', ' + (c.rays || 200) + ' x ' + (c.rays || 200) + ' rays across its thinnest side measure the volume within 0.2 % of pi r^2 L @slow', function () {
			var s = leafOf(c), plan = lib.RayPlans.plan(s.tree, { maxVectors : 100000 }), rail = s.leaf.shape.rail, R = s.leaf.shape.radius;
			// pi r^2 L holds while no disk of the pipe meets another: the rail's least radius of curvature exceeds r (sampled)
			var u0 = rail.knots[0], u1 = rail.knots[rail.knots.length - 1], least = Infinity;
			for (var i = 0; i <= 2000; i++) {
				var D = lib.Eval.rationalCurveDerivatives(rail, u0 + (u1 - u0) * i / 2000, 2), sp = V.norm(D[1]);
				least = Math.min(least, sp * sp * sp / V.norm(V.cross(D[1], D[2])));
			}
			least.should.be.above(R);
			var M = s.leaf.matrix, det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
			var exact = Math.PI * R * R * lib.Analyze.rationalCurveArcLength(rail) * Math.abs(det);
			// rays along the box's thinnest axis: a flat pipe (the frond's spiral) is then crossed square to its plane, not
			// along it, where a ray runs along the wall for long stretches; through the cells' centres (the midpoint rule: on
			// the tulip lamp's thin stem, a point drawn in each cell gave -0.163 %, the centres +0.006 %, -0.002 % at 400 x 400)
			var bb = boxOf(s.g.evaluate(c.doc).result.mesh.vertices), size = [0, 1, 2].map(function (x) { return bb.max[x] - bb.min[x]; });
			var cAxis = size.indexOf(Math.min.apply(null, size)), a = (cAxis + 1) % 3, b = (cAxis + 2) % 3, N = c.rays || 200, sum = 0, dir = [0, 0, 0];
			dir[cAxis] = 1;
			for (i = 0; i < N; i++) for (var j = 0; j < N; j++) {
				var o = [0, 0, 0];
				o[a] = bb.min[a] + size[a] * (i + 0.5) / N;
				o[b] = bb.min[b] + size[b] * (j + 0.5) / N;
				o[cAxis] = bb.min[cAxis] - 1;
				sum += lib.RayPlans.length(plan, o, dir);
			}
			var volume = sum * (size[a] / N) * (size[b] / N), off = volume / exact - 1;
			console.log('      ' + c.name + ': ' + volume.toFixed(3) + ' mm3 by rays, ' + exact.toFixed(3) + ' = pi r^2 L, ' + (100 * off).toFixed(4) + ' % (least radius of curvature ' + least.toFixed(2) + ', r ' + R + ')');
			Math.abs(off).should.be.below(0.002);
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
		lib.PreviewPlans.plan(g.previewTree({ version : 1, features : { p : { type : 'pipe', through : [[0, 0, 0], [30, 10, 20]], radius : 4 } }, output : 'p' }, {}), opts).should.eql({ unsupported : 'a pipe has no formula for a preview yet', feature : 'p' });
		// the cone keeps its mesh and its preview
		should(lib.PreviewPlans.plan(g.previewTree(primitive('cone'), {}), opts).unsupported).equal(undefined);
	});
});
