var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');
var checks = require('./support/sceneChecks.cjs');

// The scene (src/scene): glTF 2.0 itself (#194). The vase's engine mesh becomes a part of a glTF scene, is written as a .glb
// and as a .gltf plus a .bin, and comes back bit for bit. The engine meshes are the ones the editor received before
// (test/fixtures/engine-meshes.json): their digests are compared first, then the scene's corners with the meshes.

var ROOT = path.join(__dirname, '..');
var VASE = 'test/fixtures/samples/art-nouveau-vase.graph.json';
var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
var bits = function (a) { return new Uint32Array(a.buffer, a.byteOffset, a.length); };
var empty = function () { return { pos : new Float32Array(0), idx : new Uint32Array(0) }; };

describe("the scene (src/scene)", function () {
	this.timeout(budget(240000));

	it("makes the vase's engine mesh a glTF part with every corner's exact normal, written as .glb and .gltf plus .bin and read back bit for bit @slow", function () {
		var d = doc(VASE), output = Object.keys(d.outputs)[0], key = VASE + '#' + output;
		var r = new lib.Graph().evaluate(d, { output : output });
		var packed = lib.Meshes.analysis(r);
		// the mesh is the one the editor received
		hash.meshDigest(lib, output, r, packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis, key);
		var scene = lib.Scenes.part({ id : output, mesh : packed, edges : empty(), seams : empty(), looks : [] });
		hash.meshDigest(lib, output, r, packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis, "Scenes.part changed the mesh");

		var parts = lib.Scenes.parts(scene);
		parts.length.should.equal(1);
		var part = parts[0], v = part.vertices, nTri = packed.idx.length / 3;
		part.id.should.equal(output);
		part.groups.length.should.equal(1);
		part.index.length.should.equal(packed.idx.length);

		// (a) at every corner: the engine's position, bit for bit, and the face the triangle has
		var pb = bits(packed.pos), vb = bits(v.position);
		for (var t = 0; t < nTri; t++) {
			for (var k = 0; k < 3; k++) {
				var vi = part.index[3 * t + k], ei = packed.idx[3 * t + k];
				for (var c = 0; c < 3; c++) if (vb[3 * vi + c] !== pb[3 * ei + c]) throw new Error("triangle " + t + " corner " + k + ": position " + c + " differs from the engine's");
				if (part.names[v.face[vi]] !== packed.names[packed.face[t]]) throw new Error("triangle " + t + " corner " + k + ": the vertex names a different face");
				// (e) one feature ID per triangle, below featureCount
				if (v.face[vi] !== v.face[part.index[3 * t]]) throw new Error("triangle " + t + ": its vertices have different feature IDs");
				if (!(v.face[vi] < part.names.length)) throw new Error("triangle " + t + ": its feature ID is beyond featureCount");
			}
		}
		// (b) every corner's exact normal, bit for bit: with one group in the engine's order the bytes are the engine's
		should(part.cornerNormals).not.be.null();
		Buffer.compare(bytes(part.cornerNormals), bytes(packed.normal)).should.equal(0);
		// only the corners whose exact normal is not their vertex's NORMAL are listed: some, and few, on the vase
		should(checks.listedCorners(scene, part)).be.null();
		var listed = scene.gltf.accessors[scene.gltf.meshes[0].extras['nurbs-ts'].cornerNormals.corners].count;
		listed.should.be.above(0).and.below(3 * nTri / 10);
		// (c) every NORMAL has unit length
		for (var i = 0; i < v.normal.length / 3; i++) {
			var len = Math.hypot(v.normal[3 * i], v.normal[3 * i + 1], v.normal[3 * i + 2]);
			if (!(Math.abs(len - 1) < 1e-6)) throw new Error("vertex " + i + ": normal of length " + len);
		}
		// (d) POSITION's min and max are the vertices', and the part's bounds
		var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
		for (var j = 0; j < v.position.length; j++) { mn[j % 3] = Math.min(mn[j % 3], v.position[j]); mx[j % 3] = Math.max(mx[j % 3], v.position[j]); }
		var pa = scene.gltf.accessors[scene.gltf.meshes[0].primitives[0].attributes.POSITION];
		pa.min.should.eql(mn); pa.max.should.eql(mx);
		part.bounds.should.eql({ min : mn, max : mx });
		// (e) featureCount, the property table's count and the names
		var prim = scene.gltf.meshes[0].primitives[0], f = prim.extensions.EXT_mesh_features.featureIds[0];
		var table = scene.gltf.extensions.EXT_structural_metadata.propertyTables[f.propertyTable];
		f.featureCount.should.equal(part.names.length);
		table.count.should.equal(part.names.length);
		f.label.should.equal('face');
		part.names.should.eql(packed.names);
		// (i) every bufferView at a multiple of 8, none overlapping
		var views = scene.gltf.bufferViews.map(function (b) { return [b.byteOffset, b.byteOffset + b.byteLength]; }).sort(function (a, b) { return a[0] - b[0]; });
		views.forEach(function (w, n) {
			(w[0] % 8).should.equal(0, "bufferView at " + w[0]);
			if (n > 0) w[0].should.not.be.below(views[n - 1][1], "bufferViews overlap");
		});
		// (j) one ArrayBuffer, listed once
		lib.Scenes.transfer(scene).should.have.length(1);
		lib.Scenes.transfer(lib.Scenes.merge([scene, scene])).should.have.length(1);

		// (g) nothing large in the JSON, and the names not as a list
		var text = JSON.stringify(scene.gltf);
		var walk = function (x, p) {
			if (Array.isArray(x)) {
				if (x.length > 16 && x.every(function (e) { return typeof e == 'number'; })) throw new Error(p + " holds " + x.length + " numbers");
				x.forEach(function (e, n) { walk(e, p + "[" + n + "]"); });
			} else if (x != null && typeof x == 'object') Object.keys(x).forEach(function (k) { walk(x[k], p + "." + k); });
		};
		walk(scene.gltf, 'gltf');
		text.indexOf(JSON.stringify(packed.names)).should.equal(-1);
		text.length.should.be.below(4096);

		// (f) round trips: .glb, and .gltf plus .bin
		var accessorBytes = function (s, n) { var a = lib.Scenes.array(s, n); return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
		var same = function (a, b) {
			a.gltf.accessors.length.should.equal(b.gltf.accessors.length);
			a.gltf.accessors.forEach(function (x, n) { Buffer.compare(accessorBytes(a, n), accessorBytes(b, n)).should.equal(0, "accessor " + n); });
			var strip = function (g) { var c = JSON.parse(JSON.stringify(g)); delete c.buffers; c.bufferViews.forEach(function (w) { delete w.buffer; delete w.byteOffset; }); return c; };
			strip(b.gltf).should.eql(strip(a.gltf));
		};
		var glb = lib.Scenes.toGlb(scene), back = lib.Scenes.fromGlb(glb);
		same(scene, back);
		Buffer.compare(Buffer.from(lib.Scenes.toGlb(back)), Buffer.from(glb)).should.equal(0);
		var gl = lib.Scenes.toGltf(scene, 'vase.bin'), back2 = lib.Scenes.fromGltf(gl.json, gl.bin);
		same(scene, back2);
		var again = lib.Scenes.toGltf(back2, 'vase.bin');
		again.json.should.equal(gl.json);
		Buffer.compare(Buffer.from(again.bin), Buffer.from(gl.bin)).should.equal(0);
		JSON.parse(gl.json).buffers[0].uri.should.equal('vase.bin');
		var cn = lib.Scenes.parts(back2)[0].cornerNormals;
		Buffer.compare(bytes(cn), bytes(packed.normal)).should.equal(0);
		// (h) the mesh still has its digest
		hash.meshDigest(lib, output, r, packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis);
	});
});

describe("the scene (src/scene): the engine's part builder", function () {
	this.timeout(budget(240000));

	// the vase's first output evaluated once, its analysis mesh packed, and its recorded digest
	var vase = function () {
		var d = doc(VASE), output = Object.keys(d.outputs)[0], key = VASE + '#' + output;
		var r = new lib.Graph().evaluate(d, { output : output }), packed = lib.Meshes.analysis(r);
		hash.meshDigest(lib, output, r, packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis, key);
		return { output : output, key : key, r : r, packed : packed };
	};
	// a deep copy of a scene, buffers included
	var copy = function (s) { return { gltf : JSON.parse(JSON.stringify(s.gltf)), buffers : s.buffers.map(function (b) { return b.slice(0); }) }; };
	var rejects = async function (promise, pattern) {
		var message = null;
		try { await promise; } catch (e) { message = e.message; }
		should(message).not.be.null();
		message.should.match(pattern);
	};

	it("Parts.of builds the vase's part: what the editor draws, bit for bit, and every corner's exact normal @slow", async function () {
		var v = vase(), scene = lib.Parts.of(v.output, v.r, v.packed).scene;
		var info = await checks.checkPart(lib, scene, v.packed, v.key);
		console.log("      " + v.key + ": " + info.vertices + " split vertices over " + v.packed.pos.length / 3 + " engine vertices, " + info.triangles + " triangles; "
			+ info.cornersApart + " corners have an exact normal apart from their vertex's, the largest by " + info.maxAngle.toFixed(3) + " degrees");
		hash.meshDigest(lib, v.output, v.r, v.packed).should.equal(require('./fixtures/engine-meshes.json')[v.key].analysis);
	});

	it("a part with several triangle groups keeps the engine's triangles in the order the groups give @slow", async function () {
		var v = vase();
		var looks = [
			{ id : 'ware', kind : 'material', values : { color : '#b5653a', roughness : 0.88, metalness : 0, clearcoat : 0 }, faces : v.packed.names.slice(0, 3) },
			{ id : 'glaze', kind : 'material', values : { color : '#2f6f78', roughness : 0.15, metalness : 0, clearcoat : 0.9 }, faces : v.packed.names.slice(3, 5) },
			{ id : 'band', kind : 'band', values : { color : '#ffffff' }, faces : v.packed.names.slice(5, 7) }
		];
		var scene = lib.Scenes.part({ id : v.output, mesh : v.packed, edges : empty(), seams : empty(), looks : looks });
		var part = lib.Scenes.parts(scene)[0];
		part.groups.length.should.be.aboveOrEqual(2);
		scene.gltf.materials.length.should.equal(3); // ware, glaze, and the plain look of the faces no look names (the band's too)
		scene.gltf.extensionsUsed.should.containEql('KHR_materials_clearcoat');
		var order = checks.engineOrder(v.packed, looks);
		order.length.should.equal(v.packed.face.length);
		new Set(order).size.should.equal(order.length);
		await checks.checkPart(lib, scene, v.packed, v.key + " with looks");
	});

	it("fails where it must: one flipped bit of one corner normal, or no corner normals @slow", async function () {
		var v = vase(), scene = lib.Parts.of(v.output, v.r, v.packed).scene;
		// one bit of the first listed corner's normal, component 0 (the float's lowest bit)
		var bad = copy(scene), own = bad.gltf.meshes[0].extras['nurbs-ts'].cornerNormals;
		var cAcc = bad.gltf.accessors[own.corners], cView = bad.gltf.bufferViews[cAcc.bufferView];
		var first = new Uint32Array(bad.buffers[cView.buffer], cView.byteOffset, cAcc.count)[0];
		var nAcc = bad.gltf.accessors[own.normals], nView = bad.gltf.bufferViews[nAcc.bufferView];
		new Uint8Array(bad.buffers[nView.buffer])[nView.byteOffset] ^= 1;
		await rejects(checks.checkPart(lib, bad, v.packed, "flipped"), new RegExp('flipped.*triangle ' + Math.floor(first / 3) + ' corner ' + (first % 3)));
		var none = copy(scene);
		delete none.gltf.meshes[0].extras['nurbs-ts'].cornerNormals;
		await rejects(checks.checkPart(lib, none, v.packed, "no normals"), /no normals.*no corner normals/);
	});

	it("refuses a broken list of corner normals: one list without the other, a corner out of range or out of order, counts that differ @slow", function () {
		var v = vase(), scene = lib.Parts.of(v.output, v.r, v.packed).scene;
		var broken = function (change) {
			var s = copy(scene), own = s.gltf.meshes[0].extras['nurbs-ts'].cornerNormals, acc = s.gltf.accessors[own.corners], view = s.gltf.bufferViews[acc.bufferView];
			change(s, own, new Uint32Array(s.buffers[view.buffer], view.byteOffset, acc.count), acc);
			return function () { lib.Scenes.parts(s); };
		};
		broken(function (s, own) { delete own.normals; }).should.throw(/corners and normals come together/);
		broken(function (s, own, c) { c[c.length - 1] = 3 * v.packed.idx.length; }).should.throw(/corner \d+ is out of range/);
		broken(function (s, own, c) { var t = c[0]; c[0] = c[1]; c[1] = t; }).should.throw(/not in increasing order/);
		broken(function (s, own, c, acc) { acc.count -= 1; }).should.throw(/\d+ corners, \d+ normals/);
		broken(function (s, own) { own.corners = own.normals; }).should.throw(/the corners are not SCALAR UNSIGNED_INT/);
		broken(function (s, own, c, acc) { acc.type = 'VEC3'; acc.count = Math.floor(acc.count / 3); }).should.throw(/the corners are not SCALAR UNSIGNED_INT/);
		[ 3, [], null ].forEach(function (x) { broken(function (s) { s.gltf.meshes[0].extras['nurbs-ts'].cornerNormals = x; }).should.throw(/the corner normals are not \{ corners, normals \}/); });
		broken(function (s) { var p = s.gltf.meshes[0].primitives[0]; s.gltf.accessors[p.attributes.NORMAL].count -= 1; }).should.throw(/NORMAL is not one per vertex/);
	});
});

describe("the scene (src/scene): edges and seams, and every fixture", function () {
	this.timeout(budget(600000));

	var validator = require('gltf-validator');
	var validate = async function (glb, label, seen) {
		var report = await validator.validateBytes(new Uint8Array(glb), { maxIssues : 0, writeTimestamp : false, format : 'glb' });
		var first = report.issues.messages.filter(function (m) { return m.severity == 0; })[0];
		if (report.issues.numErrors != 0) throw new Error(label + ": the Khronos validator found " + report.issues.numErrors + " errors, the first " + first.code + " at " + first.pointer + ": " + first.message);
		if (seen) report.issues.messages.forEach(function (m) { var k = ["error", "warning", "information", "hint"][m.severity] + " " + m.code; seen[k] = (seen[k] || 0) + 1; });
	};
	// a result of the first output of a document, and its packed meshes: analysis first, then the view (the engine's order)
	var evaluate = function (file, output, resolve) {
		var d = doc(file), out = output || Object.keys(d.outputs)[0], graph = new lib.Graph();
		var r = graph.evaluate(d, { output : out, resolve : resolve });
		return { graph : graph, r : r, output : out, key : file + '#' + out };
	};
	var round = function (x) { return Math.round(x * 1e3) / 1e3; };
	var layerOf = function (view, name) { return view.layers.filter(function (l) { return l.name == name; })[0]; };
	// the polylines of a lines set as one list of segments' end points, in order
	var close = function (a, b, label) {
		a.length.should.equal(b.length, label + ": length");
		for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) throw new Error(label + ": number " + i + " is " + a[i] + " against " + b[i]);
	};
	var FILES = [VASE, 'test/fixtures/507/D-six-windows.graph.json', 'test/fixtures/formats/cone-cut.graph.json', 'test/fixtures/poles/cone.graph.json', 'test/fixtures/poles/sphere.graph.json'];

	it("FaceEdges gives the lines Inspect.brep draws, on the result's own mesh and on a view mesh @slow", function () {
		FILES.forEach(function (file) {
			var e = evaluate(file), R = e.r.result;
			// on the result's own mesh: every sample a segment
			var plain = lib.Inspect.brep(R, 'brep'), mine = lib.FaceEdges.lines(R, null);
			[['Trim edges', 'trim'], ['Natural edges', 'natural'], ['Seams', 'seam']].forEach(function (p) {
				var layer = layerOf(plain, p[0]);
				close(mine[p[1]].positions, layer.positions, e.key + " " + p[0] + " positions");
				close(mine[p[1]].indices, layer.indices, e.key + " " + p[0] + " indices");
			});
			mine.lengths.length.should.equal(R.faces.length);
			// on a view export mesh: polylines thinned to the tolerance, compared after Inspect's micrometre rounding
			var tol = lib.ShellMesher.tolerance(lib.Meshes.DISPLAY).chordal, ex = e.graph.exportMesh(e.r, lib.Meshes.DISPLAY);
			var lean = lib.Inspect.brep(R, 'brep', { mesh : ex, tolerance : tol }), thin = lib.FaceEdges.lines(R, tol);
			[['Trim edges', 'trim'], ['Natural edges', 'natural'], ['Seams', 'seam']].forEach(function (p) {
				var layer = layerOf(lean, p[0]);
				close(thin[p[1]].positions.map(round), layer.positions, e.key + " lean " + p[0] + " positions");
				close(thin[p[1]].indices, layer.indices, e.key + " lean " + p[0] + " indices");
			});
			console.log("      " + e.key + ": " + mine.trim.indices.length / 2 + " trim, " + mine.natural.indices.length / 2 + " natural, " + mine.seam.indices.length / 2 + " seam segments on the result's mesh; "
				+ thin.trim.indices.length / 2 + ", " + thin.natural.indices.length / 2 + ", " + thin.seam.indices.length / 2 + " on the view mesh");
		});
	});

	// FaceEdges evaluates its samples with its own copy of Eval.rationalSurfacePoint's arithmetic (#194, 02-08: without
	// Eval's working arrays): every vertex of its lines must be, bit for bit, Eval.rationalSurfacePoint at one of the walk's
	// sample parameters, the corners a and c of each segment of a face's loops and the points a + (c - a) t between them at
	// the parameters FaceEdges.samples gives (#303: the knots it crosses, refined to the view mesh's chordal tolerance)
	it("FaceEdges' points are Eval.rationalSurfacePoint's, bit for bit, at the walk's samples (#194) @slow", function () {
		var chord = lib.ShellMesher.tolerance('view').chordal, files = FILES.concat(['test/fixtures/formats/crank.graph.json']), total = 0;
		files.forEach(function (file) {
			var e = evaluate(file), R = e.r.result, mine = lib.FaceEdges.lines(R, null), known = new Set(), samples = 0;
			var key = function (p) { return Buffer.from(new Float64Array([p[0], p[1], p[2]]).buffer).toString('hex'); };
			R.faces.forEach(function (f) {
				var s = f.surface;
				f.loops.forEach(function (loop) {
					loop.forEach(function (a, k) {
						var c = loop[(k + 1) % loop.length], ts = lib.FaceEdges.samples(s, a, c, chord);
						ts[0].should.equal(0); ts[ts.length - 1].should.equal(1);
						ts.forEach(function (t, j) {
							if (j > 0) t.should.be.above(ts[j - 1]);
							known.add(key(t == 0 ? lib.Eval.rationalSurfacePoint(s, a[0], a[1]) : t == 1 ? lib.Eval.rationalSurfacePoint(s, c[0], c[1])
								: lib.Eval.rationalSurfacePoint(s, a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t)));
							samples++;
						});
					});
				});
			});
			var checked = 0;
			['trim', 'natural', 'seam'].forEach(function (kind) {
				var p = mine[kind].positions;
				for (var i = 0; i < p.length; i += 3) {
					if (!known.has(key([p[i], p[i + 1], p[i + 2]]))) throw new Error(e.key + ': ' + kind + ' vertex ' + i / 3 + ' (' + p[i] + ', ' + p[i + 1] + ', ' + p[i + 2] + ') is no point Eval gives at a sample');
					checked++;
				}
			});
			// enough vertices to mean something: since #303 the sphere's seam is 32 chords within 0.1 mm (it was 96 on the
			// old grid), so the floor per file is 20 and the floor of all the files together is 100 per file
			checked.should.be.above(20, e.key + ': enough vertices to mean something');
			total += checked;
			// rational faces of degree 2 and 3 among them (the cone, the vase's revolved profile), not only planes
			R.faces.some(function (f) { return f.surface.degreeU >= 2 || f.surface.degreeV >= 2; }).should.be.true(e.key + ': a curved face');
			console.log('      ' + e.key + ': ' + checked + ' vertices, every one among the ' + samples + ' points Eval gives at the samples');
		});
		total.should.be.above(100 * files.length, 'vertices in all the files');
	});

	// The farthest that the points of a set of segments lie from a triangle mesh: both ends of every segment and the points
	// at 1/4, 1/2 and 3/4 of it, so that a chord that cuts across a curved surface between two ends on it is measured too
	// (CodeRabbit on #295). Returns { ends, inside, worst } (distances in mm, worst the segment whose inside is farthest).
	var segmentDistances = function (mesh, sets) {
		var pos = mesh.pos, idx = mesh.idx, nTri = idx.length / 3;
		// distance from p to triangle abc (Ericson, Real-Time Collision Detection, 5.1.5)
		var dist2 = function (p, a, b, c) {
			var sub = function (u, v) { return [u[0] - v[0], u[1] - v[1], u[2] - v[2]]; }, dot = function (u, v) { return u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; };
			var ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
			var at = function (u, s) { return [a[0] + u[0] * s, a[1] + u[1] * s, a[2] + u[2] * s]; };
			var done = function (x) { var d = sub(p, x); return dot(d, d); };
			if (d1 <= 0 && d2 <= 0) return done(a);
			var bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
			if (d3 >= 0 && d4 <= d3) return done(b);
			var vc = d1 * d4 - d3 * d2;
			if (vc <= 0 && d1 >= 0 && d3 <= 0) return done(at(ab, d1 / (d1 - d3)));
			var cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
			if (d6 >= 0 && d5 <= d6) return done(c);
			var vb = d5 * d2 - d1 * d6;
			if (vb <= 0 && d2 >= 0 && d6 <= 0) return done(at(ac, d2 / (d2 - d6)));
			var va = d3 * d6 - d5 * d4;
			if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { var w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return done([b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]); }
			var den = 1 / (va + vb + vc), vv = vb * den, ww = vc * den;
			return done([a[0] + ab[0] * vv + ac[0] * ww, a[1] + ab[1] * vv + ac[1] * ww, a[2] + ab[2] * vv + ac[2] * ww]);
		};
		var tri = []; for (var t = 0; t < nTri; t++) tri.push([0, 1, 2].map(function (k) { var i = idx[3 * t + k]; return [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]; }));
		var near = function (p) {
			var best = Infinity;
			for (var t = 0; t < nTri; t++) {
				var T = tri[t];
				// a triangle whose box is farther than the best so far cannot be nearer
				var lo = Math.min(T[0][0], T[1][0], T[2][0]) - p[0], hi = p[0] - Math.max(T[0][0], T[1][0], T[2][0]);
				if (lo > 0 && lo * lo > best || hi > 0 && hi * hi > best) continue;
				var d = dist2(p, T[0], T[1], T[2]);
				if (d < best) best = d;
			}
			return Math.sqrt(best);
		};
		var out = { ends : 0, inside : 0, worst : null, segments : 0 };
		sets.forEach(function (set) {
			var P = function (i) { return [set.position[3 * i], set.position[3 * i + 1], set.position[3 * i + 2]]; };
			for (var s = 0; s < set.index.length; s += 2) {
				var a = P(set.index[s]), b = P(set.index[s + 1]);
				out.ends = Math.max(out.ends, near(a), near(b));
				[0.25, 0.5, 0.75].forEach(function (f) {
					var d = near([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
					if (d > out.inside) { out.inside = d; out.worst = [a, b]; }
				});
				out.segments++;
			}
		});
		return out;
	};

	it("edges and seams lie on the drawn surface, their ends and the points inside each segment @slow", function () {
		[VASE, 'test/fixtures/507/D-six-windows.graph.json'].forEach(function (file) {
			var e = evaluate(file);
			var analysis = lib.Meshes.analysis(e.r), view = lib.Meshes.view(e.graph, e.r);
			should(view).not.be.null();
			var scene = lib.Parts.of(e.output, e.r, view).scene, part = lib.Scenes.parts(scene)[0];
			var allowed = Math.max(lib.ShellMesher.tolerance(lib.Meshes.DISPLAY).chordal, view.deviation == null ? 0 : view.deviation) + 1e-4;
			[part.edges, part.seams].forEach(function (set) { should(set).not.be.null(); });
			var d = segmentDistances(view, [part.edges, part.seams]);
			console.log("      " + e.key + ": " + d.segments + " segments, ends at most " + d.ends.toExponential(2) + " mm and points inside at most " + d.inside.toExponential(2) + " mm from the view mesh (allowed " + allowed.toExponential(2) + ")");
			d.ends.should.be.belowOrEqual(allowed, e.key + ": an end");
			d.inside.should.be.belowOrEqual(allowed, e.key + ": a point inside a segment, of the segment " + JSON.stringify(d.worst));
			if (file == VASE) {
				part.seams.index.length.should.be.above(0, "the vase has a seam");
				// the check catches a chord that cuts across the surface between two ends that lie on it: the first edge vertex
				// joined to the edge vertex farthest from it
				var pos = part.edges.position, far = 0, bestJ = 0;
				for (var j = 0; j < pos.length / 3; j++) { var dj = Math.hypot(pos[3 * j] - pos[0], pos[3 * j + 1] - pos[1], pos[3 * j + 2] - pos[2]); if (dj > far) { far = dj; bestJ = j; } }
				var cut = segmentDistances(view, [{ position : pos, index : Uint32Array.from([0, bestJ]) }]);
				cut.ends.should.be.belowOrEqual(allowed, "the cutting chord's ends lie on the surface");
				cut.inside.should.be.above(allowed, "the cutting chord's inside is caught");
			}
			analysis.pos.length.should.be.above(0);
		});
	});

	it("every fixture: one face name per triangle, the editor's bytes, valid glTF, a bit-for-bit round trip @slow", async function () {
		var baseline = require('./fixtures/engine-meshes.json'), seen = {}, checked = 0, parts = 0, worst = { angle : 0, key : null }, started = Date.now();
		var apartTotal = 0, vertices = 0, engineVertices = 0, mergedParts = 0;
		var byFile = {};
		hash.KEYS.filter(function (k) { return baseline[k].error == null; }).forEach(function (k) { var f = k.slice(0, k.indexOf('#')); (byFile[f] = byFile[f] || []).push(k); });
		var files = Object.keys(byFile);
		for (var fi = 0; fi < files.length; fi++) {
			var scenes = [], single = [];
			var graph = new lib.Graph(), d = doc(files[fi]);
			for (var ki = 0; ki < byFile[files[fi]].length; ki++) {
				var key = byFile[files[fi]][ki], output = key.slice(key.indexOf('#') + 1), base = baseline[key];
				var r = graph.evaluate(d, { output : output });
				// the engine's order: the analysis mesh first, then the view mesh
				var analysis = lib.Meshes.analysis(r), view = lib.Meshes.view(graph, r);
				hash.meshDigest(lib, output, r, analysis).should.equal(base.analysis, key + ": the analysis mesh is not the one the editor received");
				if (base.view == null) should(view).be.null(); else hash.meshDigest(lib, output, r, view).should.equal(base.view, key + ": the view mesh is not the one the editor received");
				var todo = [['analysis', analysis]]; if (view != null) todo.push(['view', view]);
				for (var ti = 0; ti < todo.length; ti++) {
					var label = key + " (" + todo[ti][0] + ")", scene = lib.Parts.of(output, r, todo[ti][1]).scene;
					var info = await checks.checkPart(lib, scene, todo[ti][1], label, { validate : function (glb) { return validate(glb, label, seen); } });
					// the lines: pairs, and only existing vertices
					var part = lib.Scenes.parts(scene)[0];
					[part.edges, part.seams].forEach(function (set) { if (set != null) { (set.index.length % 2).should.equal(0, label); set.index.forEach(function (i) { (i < set.position.length / 3).should.be.true(label); }); } });
					// every triangle primitive has a material with its three factors (glTF's default is a black metal)
					scene.gltf.meshes[0].primitives.filter(function (p) { return p.mode == 4; }).forEach(function (p) {
						should(typeof p.material).equal("number", label);
						var pbr = scene.gltf.materials[p.material].pbrMetallicRoughness;
						pbr.baseColorFactor.length.should.equal(4, label);
						[pbr.metallicFactor, pbr.roughnessFactor].forEach(function (x) { should(x).be.a.Number(); x.should.be.within(0, 1); });
					});
					scenes.push(scene); single.push(part); parts++;
					apartTotal += info.cornersApart; vertices += info.vertices; engineVertices += todo[ti][1].pos.length / 3;
					if (info.maxAngle > worst.angle) worst = { angle : info.maxAngle, key : label };
				}
				checked++;
			}
			// the document's parts together
			var merged = lib.Scenes.merge(scenes), glb = lib.Scenes.toGlb(merged);
			await validate(glb, files[fi] + " (merged)", seen);
			checks.sameScene(lib, merged, lib.Scenes.fromGlb(glb), files[fi] + " merged .glb");
			var gl = lib.Scenes.toGltf(merged, 'merged.bin');
			checks.sameScene(lib, merged, lib.Scenes.fromGltf(gl.json, gl.bin), files[fi] + " merged .gltf");
			var after = lib.Scenes.parts(merged);
			after.length.should.equal(single.length, files[fi]);
			after.forEach(function (p, i) {
				Buffer.compare(bytes(p.cornerNormals), bytes(single[i].cornerNormals)).should.equal(0, files[fi] + " merged part " + i + ": corner normals");
				p.names.should.eql(single[i].names);
			});
			mergedParts += after.length;
		}
		console.log("      " + checked + " keys checked (" + parts + " parts, " + mergedParts + " in " + files.length + " merged scenes) in " + ((Date.now() - started) / 1000).toFixed(1) + " s");
		console.log("      " + vertices + " split vertices over " + engineVertices + " engine vertices; " + apartTotal + " corners have an exact normal apart from their vertex's; the largest angle " + worst.angle.toFixed(4) + " degrees at " + worst.key);
		console.log("      the validator's warnings and informations by code: " + JSON.stringify(seen));
		checked.should.be.aboveOrEqual(30);
	});
});

// Edges that run into a pole (#302): where a side of a face's domain collapses to a point (a cone's apex, a sphere's pole),
// a segment of the face's loop that runs along that side is the point itself and no edge, but a natural edge or a seam that
// only ends there is a real edge, drawn up to the point. A face's loops are its mesh's boundary in (u, v), which zigzags
// along a pole between the pole and the mesh's first row: those pieces are fan edges of the mesh and stay out.
describe("the scene (src/scene): edges that run into a pole (#302)", function () {
	this.timeout(budget(60000));

	// the segments of a lines set, as pairs of points, with their lengths
	var segments = function (l) {
		var out = [];
		for (var i = 0; i < l.indices.length; i += 2) {
			var a = l.indices[i], b = l.indices[i + 1], p = l.positions;
			var A = [p[3 * a], p[3 * a + 1], p[3 * a + 2]], B = [p[3 * b], p[3 * b + 1], p[3 * b + 2]];
			out.push({ a : A, b : B, len : Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) });
		}
		return out;
	};
	var dist = function (p, q) { return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
	var sum = function (ss) { return ss.reduce(function (t, s) { return t + s.len; }, 0); };
	// the distance from q to a segment { a, b }
	var toSegment = function (q, s) {
		var ab = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]], aq = [q[0] - s.a[0], q[1] - s.a[1], q[2] - s.a[2]];
		var l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2], t = l2 > 0 ? Math.max(0, Math.min(1, (aq[0] * ab[0] + aq[1] * ab[1] + aq[2] * ab[2]) / l2)) : 0;
		return Math.hypot(aq[0] - t * ab[0], aq[1] - t * ab[1], aq[2] - t * ab[2]);
	};
	var nearest = function (ss, q) { var best = Infinity; ss.forEach(function (s) { best = Math.min(best, dist(s.a, q), dist(s.b, q)); }); return best; };

	// S(u, v) = (u, u v, 0) on the unit square: its side u = 0 collapses to the origin, its sides v = 0 (from the origin to
	// (1, 0, 0), of length 1) and v = 1 (from the origin to (1, 1, 0), of length sqrt 2) run into that pole, and its side
	// u = 1 (from (1, 0, 0) to (1, 1, 0), of length 1) does not touch it
	var wedge = { faces : [{ solid : 0, face : 0, name : 'wedge', reversed : false, loops : [[[0, 0], [1, 0], [1, 1], [0, 1]]],
		surface : { degreeU : 1, degreeV : 1, knotsU : [0, 0, 1, 1], knotsV : [0, 0, 1, 1], controlPoints : [[[0, 0, 0, 1], [0, 0, 0, 1]], [[1, 0, 0, 1], [1, 1, 0, 1]]] } }] };

	[[null, "every sample a segment"], [1e-3, "thinned to 1e-3 mm"]].forEach(function (c) {
		it("a face whose side collapses to a pole keeps both real sides that run into it, of lengths 1 and sqrt 2 to 1e-9, " + c[1], function () {
			var L = lib.FaceEdges.lines(wedge, c[0]);
			L.trim.indices.length.should.equal(0, "no trim");
			L.seam.indices.length.should.equal(0, "no seam");
			var ss = segments(L.natural), v0 = [], v1 = [], u1 = [];
			ss.forEach(function (s) {
				s.len.should.be.above(1e-12, "a segment of zero length at " + JSON.stringify(s.a));
				// nothing along u = 0: both ends at the origin
				(dist(s.a, [0, 0, 0]) < 1e-12 && dist(s.b, [0, 0, 0]) < 1e-12).should.be.false("a segment along the pole");
				[s.a, s.b].forEach(function (p) { Math.abs(p[2]).should.be.below(1e-12); });
				if (Math.abs(s.a[1]) < 1e-12 && Math.abs(s.b[1]) < 1e-12) v0.push(s);
				else if (Math.abs(s.a[0] - 1) < 1e-12 && Math.abs(s.b[0] - 1) < 1e-12) u1.push(s);
				else if (Math.abs(s.a[1] - s.a[0]) < 1e-12 && Math.abs(s.b[1] - s.b[0]) < 1e-12) v1.push(s);
				else throw new Error("a segment on no side of the face: " + JSON.stringify(s));
			});
			Math.abs(sum(v0) - 1).should.be.below(1e-9, "the side v = 0");
			Math.abs(sum(v1) - Math.SQRT2).should.be.below(1e-9, "the side v = 1");
			Math.abs(sum(u1) - 1).should.be.below(1e-9, "the side u = 1");
			// both run all the way into the pole
			nearest(v0, [0, 0, 0]).should.be.below(1e-12);
			nearest(v1, [0, 0, 0]).should.be.below(1e-12);
			Math.abs(L.lengths[0].natural - (2 + Math.SQRT2)).should.be.below(1e-9, "the face's natural length");
		});
	});

	var evaluate = function (name) {
		var file = 'test/fixtures/poles/' + name + '.graph.json', graph = new lib.Graph(), r = graph.evaluate(doc(file), { output : name });
		return { name : name, graph : graph, r : r, R : r.result, key : file + '#' + name };
	};
	// the scene's part (Parts.of on the view mesh, as the engine sends it), with its edges and seams
	var scene = function (e) { return lib.Scenes.parts(lib.Parts.of(e.name, e.r, lib.Meshes.view(e.graph, e.r)).scene)[0]; };
	var floats = function (set) { return segments({ positions : Array.from(set.position), indices : Array.from(set.index) }); };

	it("a cone's seam runs from its rim into its apex, a straight line of length sqrt(15^2 + 30^2) to 1e-9, and no line crosses its faces", function () {
		var e = evaluate('cone'), L = lib.FaceEdges.lines(e.R, null), apex = [0, 0, 30];
		var side = e.R.faces.map(function (f) { return f.name; }).indexOf('side');
		side.should.be.aboveOrEqual(0);
		Math.abs(L.lengths[side].seam - Math.hypot(15, 30)).should.be.below(1e-9, "the side's seam");
		var seams = segments(L.seam);
		nearest(seams, apex).should.be.below(1e-9, "the seam reaches the apex");
		// every seam point lies on the line from the rim (15, 0, 0) to the apex, or on the bottom's radius (z = 0) to the rim
		seams.forEach(function (s) { [s.a, s.b].forEach(function (p) { Math.abs(p[1]).should.be.below(1e-9); Math.min(Math.abs(p[0] / 15 + p[2] / 30 - 1), Math.abs(p[2])).should.be.below(1e-9); }); });
		['trim', 'natural', 'seam'].forEach(function (k) { segments(L[k]).forEach(function (s) { s.len.should.be.above(1e-12, k + ": a segment of zero length"); }); });
		// the natural edges are the rim: every point at z = 0, 15 from the axis
		segments(L.natural).forEach(function (s) { [s.a, s.b].forEach(function (p) { Math.abs(p[2]).should.be.below(1e-9); Math.abs(Math.hypot(p[0], p[1]) - 15).should.be.below(1e-9); }); });
		// the mesh's fan edges at the apex and at the bottom's centre are no lines: an untrimmed cone has no trim
		L.trim.indices.length.should.equal(0, "trim segments");
		// the scene the engine sends has the seam into the apex too (float32)
		var part = scene(e);
		nearest(floats(part.seams), apex).should.be.below(1e-5, "the scene's seam reaches the apex");
		part.edges.index.length.should.be.above(0);
		console.log("      " + e.key + ": side seam " + L.lengths[side].seam.toFixed(9) + " mm, " + seams.length + " seam segments, 0 trims; the scene's seam ends " + nearest(floats(part.seams), apex).toExponential(2) + " mm from the apex");
	});

	it("a sphere's seam runs from pole to pole, every point 15 from the centre to 1e-9, its chords within the 0.1 mm tolerance of the half circle, and no line crosses its face", function () {
		var e = evaluate('sphere'), L = lib.FaceEdges.lines(e.R, null), south = [0, 0, 0], north = [0, 0, 30], centre = [0, 0, 15];
		var seams = segments(L.seam);
		nearest(seams, south).should.be.below(1e-9, "the seam reaches the pole at z = 0");
		nearest(seams, north).should.be.below(1e-9, "the seam reaches the pole at z = 30");
		seams.forEach(function (s) {
			s.len.should.be.above(1e-12, "a segment of zero length");
			[s.a, s.b].forEach(function (p) { Math.abs(dist(p, centre) - 15).should.be.below(1e-9); Math.abs(p[1]).should.be.below(1e-9); });
		});
		// chords of the half circle, sampled to the view mesh's chordal tolerance (#303): a little shorter than pi r, never
		// longer. A chord of angle 2x whose height over its arc is at most tol has cos x >= 1 - tol / r, and its length is
		// sin x / x of the arc's, so the seam is at least pi r sin x / x with x = acos(1 - tol / r)
		var half = Math.PI * 15, x = Math.acos(1 - lib.ShellMesher.tolerance('view').chordal / 15);
		L.lengths[0].seam.should.be.belowOrEqual(half + 1e-9);
		L.lengths[0].seam.should.be.aboveOrEqual(half * Math.sin(x) / x);
		// and every point of the half circle, at 10 000 points, lies within that tolerance of the drawn chords
		var gap = 0;
		for (var j = 0; j <= 10000; j++) {
			var th = Math.PI * j / 10000, q = [15 * Math.sin(th), 0, 15 - 15 * Math.cos(th)];
			var best = Infinity; seams.forEach(function (s) { best = Math.min(best, toSegment(q, s)); });
			gap = Math.max(gap, best);
		}
		gap.should.be.belowOrEqual(lib.ShellMesher.tolerance('view').chordal, "the largest gap between the half circle and the seam");
		L.trim.indices.length.should.equal(0, "trim segments");
		L.natural.indices.length.should.equal(0, "natural segments");
		var part = scene(e), fl = floats(part.seams);
		nearest(fl, south).should.be.below(1e-5, "the scene's seam reaches the pole at z = 0");
		nearest(fl, north).should.be.below(1e-5, "the scene's seam reaches the pole at z = 30");
		console.log("      " + e.key + ": seam " + L.lengths[0].seam.toFixed(6) + " mm against pi r = " + half.toFixed(6) + ", " + seams.length + " segments, 0 trims");
	});

	it("Inspect.brep draws the cone's and the sphere's lines into the pole, the ones FaceEdges gives", function () {
		['cone', 'sphere'].forEach(function (name) {
			var e = evaluate(name), view = lib.Inspect.brep(e.R, 'brep'), L = lib.FaceEdges.lines(e.R, null);
			var seam = view.layers.filter(function (l) { return l.name == 'Seams'; })[0];
			seam.positions.should.eql(L.seam.positions);
			seam.indices.should.eql(L.seam.indices);
			nearest(segments(seam), [0, 0, 30]).should.be.below(1e-9, name + ": Inspect's seam reaches the point at z = 30");
		});
	});
});

// Edges sampled to the chordal tolerance (#303): each segment of a face's loop is the curve S(a + (c - a) t) in space,
// sampled first at the surface's knots it crosses, then halved until each piece is within the tolerance of its chord;
// the engine's lines are then thinned to the rest of the tolerance. Every point of the exact boundary must lie within the
// tolerance of the lines drawn, measured at many points, on hand-made faces whose boundary is known exactly and on samples.
describe("the scene (src/scene): edges sampled to the chordal tolerance, from the knots (#303)", function () {
	this.timeout(budget(120000));
	var TOL = lib.ShellMesher.tolerance('view').chordal;
	var segments = function (l) {
		var out = [];
		for (var i = 0; i < l.indices.length; i += 2) {
			var a = l.indices[i], b = l.indices[i + 1], p = l.positions;
			out.push({ a : [p[3 * a], p[3 * a + 1], p[3 * a + 2]], b : [p[3 * b], p[3 * b + 1], p[3 * b + 2]] });
		}
		return out;
	};
	var toSegment = function (q, s) {
		var ab = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]], aq = [q[0] - s.a[0], q[1] - s.a[1], q[2] - s.a[2]];
		var l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2], t = l2 > 0 ? Math.max(0, Math.min(1, (aq[0] * ab[0] + aq[1] * ab[1] + aq[2] * ab[2]) / l2)) : 0;
		return Math.hypot(aq[0] - t * ab[0], aq[1] - t * ab[1], aq[2] - t * ab[2]);
	};
	var toLines = function (ss, q) { var best = Infinity; for (var i = 0; i < ss.length; i++) best = Math.min(best, toSegment(q, ss[i])); return best; };
	// the largest distance from the points curve(j / n), j = 0 .. n, to a set of segments
	var gapOf = function (ss, curve, n) { var worst = 0; for (var j = 0; j <= n; j++) worst = Math.max(worst, toLines(ss, curve(j / n))); return worst; };

	// The issue's face: a plane of degree one, 100 by 50 mm, whose side v = 0 has a bump 1 mm high, from u = 0.001 to
	// u = 0.003 (x from 0.1 to 0.3 mm) with its tip at u = 0.002: knots of the surface, between two of the old grid's
	// samples (j / 96), so that the old walk drew that side straight, 1 mm from the tip
	var U = [0, 0.001, 0.002, 0.003, 1], BUMP = [0, 0, -1, 0, 0];
	var bumped = { faces : [{ solid : 0, face : 0, name : 'bumped', reversed : false, loops : [[[0, 0], [1, 0], [1, 1], [0, 1]]],
		surface : { degreeU : 1, degreeV : 1, knotsU : [0, 0, 0.001, 0.002, 0.003, 1, 1], knotsV : [0, 0, 1, 1],
			controlPoints : U.map(function (u, i) { return [[100 * u, BUMP[i], 0, 1], [100 * u, 50, 0, 1]]; }) } }] };
	// the side v = 0 exactly: the polyline through the control points, at u
	var side = function (u) {
		for (var i = 1; i < U.length; i++) if (u <= U[i]) { var w = (u - U[i - 1]) / (U[i] - U[i - 1]); return [100 * u, BUMP[i - 1] + (BUMP[i] - BUMP[i - 1]) * w, 0]; }
		return [100, 0, 0];
	};
	var sideLength = 0.1 + 2 * Math.hypot(0.1, 1) + 99.7;

	[[TOL, "thinned, as the scene draws it"], [null, "every sample a segment, as Inspect draws it"]].forEach(function (c) {
		it("chordal: a planar face's side with a 1 mm bump between two knots is drawn within 0.1 mm at 10 000 points, its tip on the line, " + c[1], function () {
			var L = lib.FaceEdges.lines(bumped, c[0]), ss = segments(L.natural);
			L.trim.indices.length.should.equal(0); L.seam.indices.length.should.equal(0);
			var gap = gapOf(ss, side, 10000);
			gap.should.be.belowOrEqual(TOL, "the largest gap between the bumped side and the lines");
			// the tip, a knot, is a vertex of the lines, and the four sides' length is exact: no corner is cut
			toLines(ss, [0.2, -1, 0]).should.be.below(1e-12, "the tip of the bump");
			Math.abs(L.lengths[0].natural - (sideLength + 50 + 100 + 50)).should.be.below(1e-9, "the face's natural length");
			console.log("      " + (c[0] == null ? "unthinned" : "thinned to " + c[0] + " mm") + ": " + ss.length + " segments, the largest gap " + gap.toExponential(2) + " mm at 10 000 points (the bump is 1 mm)");
		});
	});

	it("chordal: FaceEdges.samples starts at every knot the segment crosses, in u and in v, and cuts no straight piece", function () {
		var s = bumped.faces[0].surface;
		// along the bumped side: 0, the three knots inside, 1, and nothing else, as every piece is straight
		var ts = lib.FaceEdges.samples(s, [0, 0], [1, 0], TOL);
		ts.length.should.equal(5);
		[0, 0.001, 0.002, 0.003, 1].forEach(function (k, i) { Math.abs(ts[i] - k).should.be.below(1e-15); });
		// a diagonal from (0.0025, 0) to (0.0005, 1) crosses the knots 0.002 and 0.001 in u, at t = 1/4 and 3/4
		var d = lib.FaceEdges.samples(s, [0.0025, 0], [0.0005, 1], TOL), at = function (t) { return 0.0025 + (0.0005 - 0.0025) * t; };
		[0.002, 0.001].forEach(function (k) { d.some(function (t) { return Math.abs(at(t) - k) < 1e-15; }).should.be.true("a sample at the knot u = " + k); });
		// a segment inside one knot span is a straight line on this face: its two ends only
		lib.FaceEdges.samples(s, [0.2, 0.1], [0.9, 0.8], TOL).should.eql([0, 1]);
	});

	// A face of one knot span, cubic in u, whose side v = 0 is a symmetric S through its chord's middle (control points
	// (0, 0), (100/3, 30), (200/3, -30), (100, 0)): the middle of the span lies on the chord, the S strays 8.66 mm from it
	// (the reviewer's case on #303). The exact side is the Bezier curve itself (de Casteljau, Piegl and Tiller, "The NURBS
	// Book", 2nd ed., Springer 1997, section 1.3)
	var S_PTS = [[0, 0], [100 / 3, 30], [200 / 3, -30], [100, 0]];
	var sface = { faces : [{ solid : 0, face : 0, name : 's', reversed : false, loops : [[[0, 0], [1, 0], [1, 1], [0, 1]]],
		surface : { degreeU : 3, degreeV : 1, knotsU : [0, 0, 0, 0, 1, 1, 1, 1], knotsV : [0, 0, 1, 1],
			controlPoints : S_PTS.map(function (p) { return [[p[0], p[1], 0, 1], [p[0], p[1] + 80, 0, 1]]; }) } }] };
	var bezier = function (t) { var m = 1 - t, b = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t]; return [0, 1].map(function (k) { return b.reduce(function (acc, w, i) { return acc + w * S_PTS[i][k]; }, 0); }).concat([0]); };

	[[TOL, "thinned"], [null, "unthinned"], [0.01, "thinned to 0.01 mm"]].forEach(function (c) {
		it("chordal: a side that bends both ways across one knot span, crossing its chord at the middle, is drawn within the tolerance at 10 000 points, " + c[1], function () {
			var tol = c[0] == null ? TOL : c[0], L = lib.FaceEdges.lines(sface, c[0]);
			var side0 = segments(L.natural).filter(function (s) { return s.a[1] < 40 && s.b[1] < 40 && !(Math.abs(s.a[0]) < 1e-9 && Math.abs(s.b[0]) < 1e-9) && !(Math.abs(s.a[0] - 100) < 1e-9 && Math.abs(s.b[0] - 100) < 1e-9); });
			var gap = gapOf(side0, bezier, 10000);
			gap.should.be.belowOrEqual(tol, "the largest gap between the S and its line");
			side0.length.should.be.above(2);
			console.log("      " + c[1] + ": " + side0.length + " segments, the largest gap " + gap.toExponential(2) + " mm (the S strays 8.66 mm from its chord)");
		});
	});

	it("chordal: a tolerance that is not a positive length is refused, by FaceEdges.lines and FaceEdges.samples, and one below 1e-6 mm is taken as 1e-6 mm", function () {
		[0, -0.1, NaN].forEach(function (t) {
			(function () { lib.FaceEdges.lines(bumped, t); }).should.throw(/positive length/);
			(function () { lib.FaceEdges.samples(bumped.faces[0].surface, [0, 0], [1, 0], t); }).should.throw(/positive length/);
		});
		// a tolerance far below the points' rounding is taken as Constants.TOLERANCE (1e-6 mm): the cylinder's circles are
		// then cut into a few thousand chords, not refined to the rounding, and still lie within 1e-6 mm at 1 000 points
		var L = lib.FaceEdges.lines(cylinder, 1e-12), ss = segments(L.natural).filter(function (s) { return Math.abs(s.a[2]) < 1e-9 && Math.abs(s.b[2]) < 1e-9; });
		ss.length.should.be.belowOrEqual(2 * fewest(R, lib.Constants.TOLERANCE));
		gapOf(ss, function (t) { return [R * Math.cos(2 * Math.PI * t), R * Math.sin(2 * Math.PI * t), 0]; }, 1000).should.be.belowOrEqual(lib.Constants.TOLERANCE);
	});

	// A cylinder of radius 50 and height 20, its circles rational quadratics (Piegl and Tiller, "The NURBS Book", 2nd ed.,
	// Springer 1997, section 7.5: nine points, weights 1 and 1/sqrt 2, knots at the quarters). Its sides v = 0 and v = 1 are
	// circles, natural edges; u = 0 and u = 1 its seam
	var R = 50, H = 20, h = Math.SQRT1_2;
	var circle = [[1, 0, 1], [1, 1, h], [0, 1, 1], [-1, 1, h], [-1, 0, 1], [-1, -1, h], [0, -1, 1], [1, -1, h], [1, 0, 1]];
	var cylinder = { faces : [{ solid : 0, face : 0, name : 'side', reversed : false, loops : [[[0, 0], [1, 0], [1, 1], [0, 1]]],
		surface : { degreeU : 2, degreeV : 1, knotsU : [0, 0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1, 1, 1], knotsV : [0, 0, 1, 1],
			controlPoints : circle.map(function (p) { return [[R * p[0] * p[2], R * p[1] * p[2], 0, p[2]], [R * p[0] * p[2], R * p[1] * p[2], H * p[2], p[2]]]; }) } }] };
	// the fewest chords of a circle of radius r within tol of it: each spans at most 2 acos(1 - tol / r)
	var fewest = function (r, tol) { return Math.ceil(Math.PI / Math.acos(1 - tol / r)); };

	[[TOL, TOL], [0.01, 0.01], [null, TOL]].forEach(function (c) {
		it("chordal: a cylinder's circles are drawn within " + c[1] + " mm at 10 000 points each, with at most twice the fewest chords that can" + (c[0] == null ? " (unthinned)" : ""), function () {
			var L = lib.FaceEdges.lines(cylinder, c[0]), ss = segments(L.natural);
			[0, H].forEach(function (z) {
				var mine = ss.filter(function (s) { return Math.abs(s.a[2] - z) < 1e-9 && Math.abs(s.b[2] - z) < 1e-9; });
				var gap = gapOf(mine, function (t) { return [R * Math.cos(2 * Math.PI * t), R * Math.sin(2 * Math.PI * t), z]; }, 10000);
				gap.should.be.belowOrEqual(c[1], "the circle at z = " + z);
				mine.length.should.be.aboveOrEqual(fewest(R, c[1]));
				mine.length.should.be.belowOrEqual(2 * fewest(R, c[1]), "the circle at z = " + z + " is sampled finer than it needs");
				if (z == 0) console.log("      tolerance " + c[1] + " mm" + (c[0] == null ? ", unthinned" : "") + ": " + mine.length + " chords (the fewest " + fewest(R, c[1]) + "), the largest gap " + gap.toExponential(2) + " mm");
			});
			// the seam: one straight segment from z = 0 to z = H
			segments(L.seam).length.should.equal(1);
		});
	});

	// The boundary pieces the walk draws (its classification, FaceEdges.lines), each measured at 64 points: their largest
	// distance to the lines of their kind
	var drawnGap = function (Rr, L, perSegment) {
		var S = { trim : segments(L.trim), natural : segments(L.natural), seam : segments(L.seam) }, worst = 0;
		// a grid of 1 mm cells over the segments, so each point looks only near itself
		var grids = {};
		Object.keys(S).forEach(function (k) {
			var g = new Map();
			S[k].forEach(function (s) {
				var lo = [0, 1, 2].map(function (i) { return Math.floor(Math.min(s.a[i], s.b[i])); }), hi = [0, 1, 2].map(function (i) { return Math.floor(Math.max(s.a[i], s.b[i])); });
				for (var x = lo[0]; x <= hi[0]; x++) for (var y = lo[1]; y <= hi[1]; y++) for (var z = lo[2]; z <= hi[2]; z++) { var key = x + ',' + y + ',' + z; if (!g.has(key)) g.set(key, []); g.get(key).push(s); }
			});
			grids[k] = g;
		});
		var near = function (k, p) {
			var c = p.map(Math.floor), best = Infinity;
			for (var x = -1; x <= 1; x++) for (var y = -1; y <= 1; y++) for (var z = -1; z <= 1; z++) { var l = grids[k].get((c[0] + x) + ',' + (c[1] + y) + ',' + (c[2] + z)); if (l) best = Math.min(best, toLines(l, p)); }
			return best <= 1 ? best : toLines(S[k], p);
		};
		Rr.faces.forEach(function (f) {
			var s = f.surface, d = [s.knotsU[0], s.knotsU[s.knotsU.length - 1], s.knotsV[0], s.knotsV[s.knotsV.length - 1]];
			var eps = 1e-9 * (1 + Math.abs(d[1] - d[0]) + Math.abs(d[3] - d[2])), P = function (u, v) { return lib.Eval.rationalSurfacePoint(s, u, v); };
			var closed = function (uDir) { var C = s.controlPoints, n = uDir ? C[0].length : C.length; for (var i = 0; i < n; i++) { var a = uDir ? C[0][i] : C[i][0], b = uDir ? C[C.length - 1][i] : C[i][C[0].length - 1]; if (!(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]) < 1e-10)) return false; } return true; };
			var per = [closed(true), closed(false)];
			var pole = function (g) { var a = g(0); for (var k = 1; k <= 6; k++) { var b = g(k / 6); if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1e-9 * (1 + Math.hypot(a[0], a[1], a[2]))) return false; } return true; };
			var ps = [pole(function (t) { return P(d[0], d[2] + (d[3] - d[2]) * t); }), pole(function (t) { return P(d[1], d[2] + (d[3] - d[2]) * t); }),
				pole(function (t) { return P(d[0] + (d[1] - d[0]) * t, d[2]); }), pole(function (t) { return P(d[0] + (d[1] - d[0]) * t, d[3]); })];
			var bits = function (q) { return (ps[0] && Math.abs(q[0] - d[0]) < eps ? 1 : 0) | (ps[1] && Math.abs(q[0] - d[1]) < eps ? 2 : 0) | (ps[2] && Math.abs(q[1] - d[2]) < eps ? 4 : 0) | (ps[3] && Math.abs(q[1] - d[3]) < eps ? 8 : 0); };
			var on = function (q) { return [Math.abs(q[0] - d[0]) < eps || Math.abs(q[0] - d[1]) < eps, Math.abs(q[1] - d[2]) < eps || Math.abs(q[1] - d[3]) < eps]; };
			f.loops.forEach(function (loop) {
				loop.forEach(function (a, k) {
					var c = loop[(k + 1) % loop.length], pa = bits(a), pc = bits(c);
					// (a loop of one point is a segment from it to itself: nothing to draw)
					if ((pa & pc) || (a[0] === c[0] && a[1] === c[1])) return;
					var oa = on(a), oc = on(c), alongU = oa[0] && oc[0] && Math.abs(a[0] - c[0]) < eps, alongV = oa[1] && oc[1] && Math.abs(a[1] - c[1]) < eps;
					var kind = alongU || alongV ? ((alongU && per[0]) || (alongV && per[1]) ? 'seam' : 'natural') : 'trim';
					if ((pa | pc) && kind == 'trim') return;
					if (kind == 'seam' && (alongU ? Math.abs(a[0] - d[1]) < eps : Math.abs(a[1] - d[3]) < eps)) return;
					for (var j = 0; j <= perSegment; j++) { var t = j / perSegment; worst = Math.max(worst, near(kind, P(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t))); }
				});
			});
		});
		return worst;
	};

	it("chordal: the lines of the vase, every output of six windows and the wall bracket lie within 0.1 mm of every boundary they draw, at 64 points per segment of a loop @slow", function () {
		[VASE, 'test/fixtures/507/D-six-windows.graph.json', 'test/fixtures/samples/wall-bracket.graph.json'].forEach(function (file) {
			var d = doc(file), graph = new lib.Graph();
			Object.keys(d.outputs).forEach(function (out) {
				var Rr = graph.evaluate(d, { output : out }).result;
				var L = lib.FaceEdges.lines(Rr, TOL), n = function (l) { return l.indices.length / 2; };
				var gap = drawnGap(Rr, L, 64);
				gap.should.be.belowOrEqual(TOL, file + ": the largest gap");
				console.log("      " + file + '#' + out + ": " + n(L.trim) + " trim, " + n(L.natural) + " natural, " + n(L.seam) + " seam segments thinned to " + TOL + " mm, the largest gap " + gap.toExponential(2) + " mm");
			});
		});
	});
});

// The scene file's rules (#194, SCN-02, SCN-03, SCN-06): what passes through untouched, every edge of the file forms, and
// every refusal with its message. The parts here are tiny, so each test is quick; the vase's view part has the two
// extensions' rules.
describe("the scene file's rules", function () {
	this.timeout(budget(240000));
	var validator = require('gltf-validator');
	var NS = 'nurbs-ts';
	var noLines = function () { return { pos : new Float32Array(0), idx : new Uint32Array(0) }; };
	var validate = async function (glb, label) {
		var report = await validator.validateBytes(new Uint8Array(glb), { maxIssues : 0, writeTimestamp : false, format : 'glb' });
		var first = report.issues.messages.filter(function (m) { return m.severity == 0; })[0];
		if (report.issues.numErrors != 0) throw new Error(label + ": the Khronos validator found " + report.issues.numErrors + " errors, the first " + first.code + " at " + first.pointer + ": " + first.message);
	};
	// a part of two triangles on a quad, two faces named as given, one material look on the first
	var tiny = function (id, names, extra) {
		names = names || ['Fläche', 'été'];
		var o = Object.assign({
			pos : Float32Array.from([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]), idx : Uint32Array.from([0, 1, 2, 0, 2, 3]), face : Uint32Array.from([0, names.length > 1 ? 1 : 0]),
			names : names, normal : Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])
		}, extra || {});
		return lib.Scenes.part({ id : id, mesh : o, edges : { pos : Float32Array.from([0, 0, 0, 10, 0, 0]), idx : Uint32Array.from([0, 1]) }, seams : noLines(),
			looks : [{ id : 'red', kind : 'material', values : { color : '#ff0000', metalness : 0.5 }, faces : [names[0]] }] });
	};
	var KEYS = ['extras', 'extensions'];
	// an extras value holding every JSON type
	var everyType = function (tag) {
		return { string : tag, empty : '', int : 3, float : -1.5e-7, big : 1e21, yes : true, no : false, nothing : null, list : [1, 'two', [3], { four : 4 }, null, true], deep : { a : { b : { c : [] } } }, emptyObject : {} };
	};
	// extras and an unknown extension at every level of a scene, and inside our own extras
	var dress = function (scene, tag) {
		var g = scene.gltf, put = function (o, level) {
			o.extras = Object.assign({}, o.extras, { ['other ' + level] : everyType(tag + level) });
			o.extras[NS] = Object.assign({}, o.extras[NS], { ['future ' + level] : everyType(tag + 'ours ' + level) });
			o.extensions = Object.assign({}, o.extensions, { ['VENDOR_' + level] : everyType(tag + 'ext ' + level) });
		};
		put(g.asset, 'asset'); put(g, 'root'); put(g.scenes[0], 'scene'); put(g.nodes[1], 'node'); put(g.meshes[0], 'mesh'); put(g.meshes[0].primitives[0], 'primitive');
		put(g.materials[0], 'material'); put(g.accessors[0], 'accessor'); put(g.bufferViews[0], 'bufferView'); put(g.buffers[0], 'buffer');
		// every extension in the file is declared, as glTF asks and the validator checks
		g.extensionsUsed = (g.extensionsUsed || []).concat(['asset', 'root', 'scene', 'node', 'mesh', 'primitive', 'material', 'accessor', 'bufferView', 'buffer'].map(function (l) { return 'VENDOR_' + l; }));
		return scene;
	};
	var LEVELS = [['asset'], ['scenes', 0], ['nodes', 1], ['meshes', 0], ['meshes', 0, 'primitives', 0], ['materials', 0], ['accessors', 0], ['bufferViews', 0], ['buffers', 0]];
	var at = function (g, path) { return path.reduce(function (o, k) { return o[k]; }, g); };
	// the extras and extensions of every level, with our own accessor index of a mesh left out
	var carried = function (g, offset) {
		var out = {};
		LEVELS.concat([[]]).forEach(function (path) {
			var o = at(g, path), c = {};
			KEYS.forEach(function (k) { if (o[k] !== undefined) c[k] = JSON.parse(JSON.stringify(o[k])); });
			if (path[0] == 'meshes' && path.length == 2 && c.extras && c.extras[NS]) delete c.extras[NS].cornerNormals;
			// the two extensions of ours hold indices of their own (the property table of a primitive, the views of its names): Scenes.merge offsets them
			if (c.extensions) { delete c.extensions.EXT_mesh_features; delete c.extensions.EXT_structural_metadata; if (Object.keys(c.extensions).length == 0) delete c.extensions; }
			out[path.join('.')] = c;
		});
		return out;
	};
	var sameGltf = function (a, b, label) { should(JSON.parse(JSON.stringify(b.gltf))).eql(JSON.parse(JSON.stringify(a.gltf)), label); };
	var glbOf = function (json, bin) {
		var j = new TextEncoder().encode(JSON.stringify(json)), jl = Math.ceil(j.length / 4) * 4, bl = bin ? Math.ceil(bin.length / 4) * 4 : 0;
		var out = new Uint8Array(20 + jl + (bin ? 8 + bl : 0)), dv = new DataView(out.buffer);
		dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
		dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); out.fill(0x20, 20, 20 + jl); out.set(j, 20);
		if (bin) { dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004E4942, true); out.set(bin, 28 + jl); }
		return out;
	};
	var glbParts = function (scene) { var b = lib.Scenes.toGlb(scene), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), jl = dv.getUint32(12, true); return { bytes : b, dv : dv, jl : jl, json : b.subarray(20, 20 + jl), binAt : 20 + jl }; };
	var refuses = function (f, re) { f.should.throw(re); };

	it("extras and extensions at every level, an unknown extension and every JSON type come back deep-equal through toGlb and fromGlb", async function () {
		var scene = dress(tiny('part'), 'a ');
		var glb = lib.Scenes.toGlb(scene), back = lib.Scenes.fromGlb(glb);
		sameGltf(scene, back, 'the whole glTF');
		should(carried(back.gltf)).eql(carried(scene.gltf));
		back.gltf.extensionsUsed.should.containEql('VENDOR_root');
		back.gltf.asset.extras[NS]['future asset'].list.should.eql([1, 'two', [3], { four : 4 }, null, true]);
		await validate(glb, 'dressed part');
		// what the typed readers keep: the part is read as before
		lib.Scenes.parts(back)[0].names.should.eql(['Fläche', 'été']);
	});

	it("extras and extensions at every level come back deep-equal through toGltf and fromGltf", function () {
		var scene = dress(tiny('part'), 'b '), f = lib.Scenes.toGltf(scene, 'part.bin'), back = lib.Scenes.fromGltf(f.json, f.bin);
		should(JSON.parse(f.json).buffers[0].uri).equal('part.bin');
		should(back.gltf.buffers[0].uri).be.undefined();
		sameGltf(scene, back, 'the whole glTF');
		should(carried(back.gltf)).eql(carried(scene.gltf));
	});

	it("extras and extensions at every level survive Scenes.merge; only our own accessor indices, a mesh's corner normals, are offset", function () {
		// the second's triangle 1 has no exact normal at its corner 0: its vertex draws three.js's, so that corner is listed
		var odd = { normal : Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1]) };
		var a = dress(tiny('first'), 'a '), b = dress(tiny('second', ['x', 'y'], odd), 'b ');
		b.gltf.extras['only in b'] = { list : [1, { two : 2 }] }; b.gltf.extensions['VENDOR_only_in_b'] = { x : null }; b.gltf.extensionsUsed.push('VENDOR_only_in_b');
		var merged = lib.Scenes.merge([a, b]), g = merged.gltf;
		var aAcc = a.gltf.accessors.length;
		// the second scene's own objects, level by level, carry everything they carried
		var second = carried(b.gltf);
		var nBase = a.gltf.nodes.length - 1 + 1, mBase = a.gltf.meshes.length, matBase = a.gltf.materials.length, vBase = a.gltf.bufferViews.length, bBase = a.gltf.buffers.length;
		var map = { nodes : nBase, meshes : mBase, materials : matBase, accessors : aAcc, bufferViews : vBase, buffers : bBase };
		['nodes.1', 'meshes.0', 'meshes.0.primitives.0', 'materials.0', 'accessors.0', 'bufferViews.0', 'buffers.0'].forEach(function (key) {
			var p = key.split('.').map(function (x) { return /^\d+$/.test(x) ? +x : x; }), kind = p[0], i = p[1];
			var target = kind == 'nodes' ? map.nodes + (i - 1) : map[kind] + i;
			var path = [kind, target].concat(p.slice(2)), o = at(g, path), c = {};
			KEYS.forEach(function (k) { if (o[k] !== undefined) c[k] = JSON.parse(JSON.stringify(o[k])); });
			if (kind == 'meshes' && p.length == 2) delete c.extras[NS].cornerNormals;
			if (c.extensions) { delete c.extensions.EXT_mesh_features; delete c.extensions.EXT_structural_metadata; if (Object.keys(c.extensions).length == 0) delete c.extensions; }
			should(c).eql(second[key], key);
		});
		// our own accessor indices are offset and still name the corner normals, whose bytes are unchanged
		var own = g.meshes[mBase].extras[NS].cornerNormals, theirs = b.gltf.meshes[0].extras[NS].cornerNormals;
		own.corners.should.equal(theirs.corners + aAcc); own.normals.should.equal(theirs.normals + aAcc);
		g.accessors[own.corners].name.should.equal('corner normals: corners'); g.accessors[own.corners].count.should.equal(1);
		g.accessors[own.normals].name.should.equal('corner normals: normals');
		should(a.gltf.meshes[0].extras[NS].cornerNormals).eql({});
		var parts = lib.Scenes.parts(merged), single = lib.Scenes.parts(b)[0];
		Buffer.compare(bytes(parts[1].cornerNormals), bytes(single.cornerNormals)).should.equal(0);
		// the top: the first scene's own, and what only the second holds
		g.asset.extras['other asset'].string.should.equal('a asset');
		g.extensions['VENDOR_root'].string.should.equal('a ext root');
		g.extensionsUsed.should.containEql('VENDOR_root').and.containEql('VENDOR_only_in_b');
		should(g.extras['only in b']).eql({ list : [1, { two : 2 }] });
		should(g.extensions['VENDOR_only_in_b']).eql({ x : null });
	});

	it("an own __proto__ key stays an own field, and no object's prototype changes, through every reader and merge", function () {
		JSON.parse('{"a":{"__proto__":{"x":1}}}').a.hasOwnProperty('__proto__').should.be.true();
		var base = dress(tiny('part'), 'p ');
		var glb = lib.Scenes.toGlb(base);
		// a file whose asset extras carry a __proto__ key: written by hand, since a JS object literal would set the prototype
		var gl = lib.Scenes.toGltf(base, 'p.bin');
		var patched = gl.json.replace('"extras":{"nurbs-ts":{"version"', '"extras":{"__proto__":{"polluted":true},"nurbs-ts":{"version"');
		patched.should.not.equal(gl.json);
		var scene = lib.Scenes.fromGltf(patched, gl.bin);
		var protoOwn = function (o) { return Object.prototype.hasOwnProperty.call(o, '__proto__'); };
		protoOwn(scene.gltf.asset.extras).should.be.true();
		Object.getPrototypeOf(scene.gltf.asset.extras).should.equal(Object.prototype);
		should(({}).polluted).be.undefined();
		// every object of every reader and of merge and the writers has Object.prototype, and the field survives
		var walk = function (v, label) {
			if (v == null || typeof v != 'object') return;
			var p = Object.getPrototypeOf(v); (p === Object.prototype || p === Array.prototype).should.be.true(label);
			Object.keys(v).forEach(function (k) { walk(v[k], label + '.' + k); });
		};
		var other = tiny('other');
		[scene, lib.Scenes.merge([scene, other]), lib.Scenes.merge([other, scene]), lib.Scenes.fromGltf(lib.Scenes.toGltf(scene, 'p.bin').json, gl.bin)].forEach(function (s, i) {
			walk(s.gltf, 'scene ' + i);
		});
		protoOwn(lib.Scenes.merge([scene, other]).gltf.asset.extras).should.be.true();
		// the second scene's __proto__ key is adopted by merge as an own field, not as a prototype
		var adopted = lib.Scenes.merge([other, scene]);
		protoOwn(adopted.gltf.asset.extras).should.be.true();
		Object.getPrototypeOf(adopted.gltf.asset.extras).should.equal(Object.prototype);
		should(({}).polluted).be.undefined();
		lib.Scenes.fromGlb(glb); // and a written file reads as before
	});

	it("a scene with no parts writes no buffer and passes the validator; a part with no triangle and no line is a node with no mesh", async function () {
		var none = lib.Scenes.merge([lib.Scenes.part({ id : 'x', mesh : { pos : new Float32Array(0), idx : new Uint32Array(0), face : new Uint32Array(0), names : [], normal : new Float32Array(0) }, edges : noLines(), seams : noLines(), looks : [] })]);
		// a scene with no part at all: the model frame alone
		var frame = { gltf : structuredClone({ asset : none.gltf.asset, scene : 0, scenes : [{ nodes : [0] }], nodes : [none.gltf.nodes[0]] }), buffers : [] };
		delete frame.gltf.nodes[0].children;
		[frame, none].forEach(function (s, i) {
			s.buffers.length.should.equal(0);
			var glb = lib.Scenes.toGlb(s), back = lib.Scenes.fromGlb(glb);
			should(back.gltf.buffers).be.undefined();
			sameGltf(s, back, 'empty scene ' + i);
			lib.Scenes.parts(back).length.should.equal(i);
			// no BIN chunk: the file is the header and the JSON chunk
			new DataView(glb.buffer, glb.byteOffset, glb.byteLength).getUint32(12, true).should.equal(glb.length - 20);
		});
		return validate(lib.Scenes.toGlb(frame), 'a scene with no parts').then(function () { return validate(lib.Scenes.toGlb(none), 'a part with no triangle'); }).then(function () {
			var part = lib.Scenes.parts(none)[0];
			part.id.should.equal('x'); part.index.length.should.equal(0); part.names.should.eql([]); should(part.bounds).be.null();
			should(none.gltf.nodes[1].mesh).be.undefined();
			should(none.gltf.meshes).be.undefined();
		});
	});

	it("face names outside ASCII, one outside the Basic Multilingual Plane too, come back string-equal through the UTF-8 string table", async function () {
		var names = ['Fläche', 'été', '面\u{1D4B3}😀', 'plain'];
		var s = lib.Scenes.part({ id : 'u', mesh : { pos : Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), idx : Uint32Array.from([0, 1, 2, 2, 1, 3, 0, 1, 3, 0, 2, 3]), face : Uint32Array.from([0, 1, 2, 3]), names : names, normal : new Float32Array(36) }, edges : noLines(), seams : noLines(), looks : [] });
		lib.Scenes.parts(s)[0].names.should.eql(names);
		var glb = lib.Scenes.toGlb(s);
		lib.Scenes.parts(lib.Scenes.fromGlb(glb))[0].names.should.eql(names);
		var f = lib.Scenes.toGltf(s, 'u.bin');
		lib.Scenes.parts(lib.Scenes.fromGltf(f.json, f.bin))[0].names.should.eql(names);
		// the names are UTF-8 bytes in the binary, once each, and not in the JSON
		Buffer.from(lib.Scenes.toGlb(s).buffer).includes(Buffer.from('😀', 'utf8')).should.be.true();
		f.json.includes('😀').should.be.false();
		await validate(glb, 'UTF-8 names');
	});

	it("docs/scene.md's one-triangle part is what Scenes.part writes for one triangle named top with no looks, edges or seams, field for field", function () {
		var md = fs.readFileSync(path.join(ROOT, 'docs/scene.md'), 'utf8'), at = md.indexOf('### A one-triangle part');
		at.should.be.above(0);
		var start = md.indexOf('```json', at) + 7, json = JSON.parse(md.slice(start, md.indexOf('```', start)));
		var s = lib.Scenes.part({ id : 'tri', mesh : { pos : Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0]), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['top'], normal : Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]) }, edges : noLines(), seams : noLines(), looks : [] });
		should(json).eql(JSON.parse(JSON.stringify(s.gltf)));
		// the text around it: the buffer's bytes, and the views that hold the names and their offsets
		md.slice(at, start).should.containEql('the binary\nbuffer has ' + s.buffers[0].byteLength + ' bytes');
		var table = s.gltf.extensions.EXT_structural_metadata.propertyTables[0].properties.name, after = md.slice(md.indexOf('```', start) + 3, md.indexOf('```', start) + 200);
		after.should.containEql('Buffer view ' + table.values + ' holds the UTF-8 bytes of the names, buffer view ' + table.stringOffsets + ' the offsets `[0, 3]`');
	});

	it("-0 in a float accessor comes back byte-equal; -0 in the JSON comes back as 0, as docs/scene.md says", function () {
		var o = { pos : Float32Array.from([-0, -0, 0, 1, 0, -0, 0, 1, 0]), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['a'], normal : new Float32Array(9) };
		var s = lib.Scenes.part({ id : 'z', mesh : o, edges : noLines(), seams : noLines(), looks : [] });
		var vertices = lib.Scenes.fromGlb(lib.Scenes.toGlb(s)).gltf && lib.Scenes.parts(lib.Scenes.fromGlb(lib.Scenes.toGlb(s)))[0].vertices.position;
		Object.is(vertices[0], -0).should.be.true(); Object.is(vertices[1], -0).should.be.true(); Object.is(vertices[2], 0).should.be.true(); Object.is(vertices[5], -0).should.be.true();
		var p = lib.Scenes.parts(s)[0].vertices.position;
		Buffer.compare(bytes(p), bytes(vertices)).should.equal(0);
		var t = tiny('t'); t.gltf.nodes[1].translation = [-0, 2, -0];
		var back = lib.Scenes.fromGlb(lib.Scenes.toGlb(t));
		Object.is(back.gltf.nodes[1].translation[0], 0).should.be.true(); Object.is(back.gltf.nodes[1].translation[2], 0).should.be.true();
		back.gltf.nodes[1].translation[1].should.equal(2);
	});

	it("every bufferView starts at a multiple of 8 and none overlap, in a part, a merged scene and the files written from them", function () {
		var a = tiny('a'), b = tiny('b', ['p', 'q', 'r']), merged = lib.Scenes.merge([a, b]);
		var check = function (scene, label) {
			var views = scene.gltf.bufferViews.map(function (v, i) { return { i : i, buffer : v.buffer, at : v.byteOffset || 0, len : v.byteLength }; });
			views.forEach(function (v) { (v.at % 8).should.equal(0, label + " view " + v.i); (v.at + v.len <= scene.gltf.buffers[v.buffer].byteLength).should.be.true(label + " view " + v.i); });
			views.sort(function (x, y) { return x.buffer - y.buffer || x.at - y.at; });
			for (var i = 1; i < views.length; i++) if (views[i].buffer == views[i - 1].buffer) (views[i].at >= views[i - 1].at + views[i - 1].len).should.be.true(label + " views " + views[i - 1].i + " and " + views[i].i + " overlap");
		};
		check(a, 'a'); check(merged, 'merged'); merged.gltf.buffers.length.should.equal(2);
		check(lib.Scenes.fromGlb(lib.Scenes.toGlb(merged)), 'merged .glb');
		var f = lib.Scenes.toGltf(merged, 'm.bin'); check(lib.Scenes.fromGltf(f.json, f.bin), 'merged .gltf');
		lib.Scenes.fromGlb(lib.Scenes.toGlb(merged)).gltf.buffers.length.should.equal(1);
	});

	it("GLB chunks are padded to 4 bytes: the JSON with spaces, the BIN with zeros", function () {
		var odd = { gltf : { asset : { version : '2.0' }, buffers : [{ byteLength : 5 }], bufferViews : [{ buffer : 0, byteLength : 5 }], accessors : [{ bufferView : 0, componentType : 5121, count : 5, type : 'SCALAR' }] }, buffers : [Uint8Array.from([1, 2, 3, 4, 5]).buffer] };
		var p = glbParts(odd);
		(p.jl % 4).should.equal(0);
		var text = Buffer.from(p.json).toString('latin1'), end = text.lastIndexOf('}') + 1;
		end.should.equal(JSON.stringify(odd.gltf).length);
		Array.from(p.json.subarray(end)).every(function (x) { return x == 0x20; }).should.be.true();
		var bl = p.dv.getUint32(p.binAt, true);
		bl.should.equal(8); p.dv.getUint32(p.binAt + 4, true).should.equal(0x004E4942);
		Array.from(p.bytes.subarray(p.binAt + 8, p.binAt + 8 + bl)).should.eql([1, 2, 3, 4, 5, 0, 0, 0]);
		p.dv.getUint32(8, true).should.equal(p.bytes.length); (p.bytes.length % 4).should.equal(0);
		// and a part: both chunks end on a multiple of 4, and read back
		var q = glbParts(tiny('t'));
		(q.jl % 4).should.equal(0); (q.dv.getUint32(q.binAt, true) % 4).should.equal(0);
		lib.Scenes.fromGlb(p.bytes).buffers[0].byteLength.should.equal(5);
	});

	it("writing the same scene twice gives byte-identical files, and so does building it twice", function () {
		var s = tiny('t');
		Buffer.compare(Buffer.from(lib.Scenes.toGlb(s)), Buffer.from(lib.Scenes.toGlb(s))).should.equal(0);
		Buffer.compare(Buffer.from(lib.Scenes.toGlb(tiny('t'))), Buffer.from(lib.Scenes.toGlb(s))).should.equal(0);
		var a = lib.Scenes.toGltf(s, 't.bin'), b = lib.Scenes.toGltf(tiny('t'), 't.bin');
		a.json.should.equal(b.json); Buffer.compare(Buffer.from(a.bin), Buffer.from(b.bin)).should.equal(0);
		var m = lib.Scenes.merge([s, tiny('u')]), n = lib.Scenes.merge([tiny('t'), tiny('u')]);
		Buffer.compare(Buffer.from(lib.Scenes.toGlb(m)), Buffer.from(lib.Scenes.toGlb(n))).should.equal(0);
	});

	it("two faces that share one name are one entry of the property table, a part's feature IDs index only its own table, and names keep the order in which triangles first meet them", function () {
		// a name shared by two faces is listed once: Meshes.pack's dedup (#122)
		var m = new lib.TriMesh(), v = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]].map(function (p) { return m.addVertex(p); });
		m.addTriangle(v[0], v[1], v[2]); m.addTriangle(v[2], v[1], v[3]);
		var packed = lib.Meshes.pack(m, ['side', 'side'], function () { return null; });
		packed.names.should.eql(['side']); Array.from(packed.face).should.eql([0, 0]);
		var scene = lib.Scenes.part({ id : 'cyl', mesh : packed, edges : noLines(), seams : noLines(), looks : [] });
		var table = scene.gltf.extensions.EXT_structural_metadata.propertyTables[0];
		table.count.should.equal(1);
		var part = lib.Scenes.parts(scene)[0];
		part.names.should.eql(['side']);
		Array.from(part.vertices.face).every(function (x) { return x === 0; }).should.be.true();
		// names keep the order in which the triangles first meet them; two parts, each its own table
		var first = tiny('first', ['b', 'a']), second = tiny('second', ['z', 'y', 'x'], { face : Uint32Array.from([2, 0]) });
		var two = lib.Scenes.merge([first, second]), tables = two.gltf.extensions.EXT_structural_metadata.propertyTables;
		tables.length.should.equal(2); tables.map(function (t) { return t.count; }).should.eql([2, 3]);
		var parts = lib.Scenes.parts(two);
		parts[0].names.should.eql(['b', 'a']); parts[1].names.should.eql(['z', 'y', 'x']);
		two.gltf.meshes.map(function (me) { return me.primitives[0].extensions.EXT_mesh_features.featureIds[0].propertyTable; }).should.eql([0, 1]);
		parts[1].vertices.face.every(function (f) { return f < parts[1].names.length; }).should.be.true();
		parts.map(function (p) { return Array.from(new Set(p.vertices.face)).sort(); }).should.eql([[0, 1], [0, 2]]);
		parts[0].id.should.equal('first'); parts[1].id.should.equal('second');
	});

	it("Scenes.merge offsets every index, copies no byte, and Scenes.transfer lists each buffer once", function () {
		var a = tiny('a'), b = tiny('b', ['p', 'q']), merged = lib.Scenes.merge([a, b]), g = merged.gltf;
		merged.buffers.length.should.equal(2);
		merged.buffers[0].should.equal(a.buffers[0]); merged.buffers[1].should.equal(b.buffers[0]);
		var nB = a.gltf.nodes.length - 1, mB = a.gltf.meshes.length, matB = a.gltf.materials.length, aB = a.gltf.accessors.length, vB = a.gltf.bufferViews.length, bB = a.gltf.buffers.length;
		g.nodes[0].children.should.eql([1, 2]);
		var node = g.nodes[2 + nB - 1 + 0];
		node.mesh.should.equal(mB);
		g.meshes[mB].primitives.forEach(function (p, i) {
			var o = b.gltf.meshes[0].primitives[i];
			Object.keys(o.attributes).forEach(function (k) { p.attributes[k].should.equal(o.attributes[k] + aB); });
			if (o.indices != null) p.indices.should.equal(o.indices + aB);
			if (o.material != null) p.material.should.equal(o.material + matB);
			if (o.extensions && o.extensions.EXT_mesh_features) p.extensions.EXT_mesh_features.featureIds[0].propertyTable.should.equal(1);
		});
		b.gltf.accessors.forEach(function (x, i) { g.accessors[aB + i].bufferView.should.equal(x.bufferView + vB); });
		b.gltf.bufferViews.forEach(function (x, i) { g.bufferViews[vB + i].buffer.should.equal(x.buffer + bB); g.bufferViews[vB + i].byteOffset.should.equal(x.byteOffset); });
		var t = g.extensions.EXT_structural_metadata.propertyTables[1].properties.name;
		t.values.should.equal(b.gltf.extensions.EXT_structural_metadata.propertyTables[0].properties.name.values + vB);
		t.stringOffsets.should.equal(b.gltf.extensions.EXT_structural_metadata.propertyTables[0].properties.name.stringOffsets + vB);
		// both parts read as before
		lib.Scenes.parts(merged).map(function (p) { return p.names; }).should.eql([['Fläche', 'été'], ['p', 'q']]);
		g.buffers.length.should.equal(2);
		// the inputs are not changed
		should(a.gltf).eql(tiny('a').gltf); should(b.gltf).eql(tiny('b', ['p', 'q']).gltf);
		// transfer: each ArrayBuffer once, and a buffer listed twice is one
		lib.Scenes.transfer(merged).should.eql([a.buffers[0], b.buffers[0]]);
		lib.Scenes.transfer(lib.Scenes.merge([a, a])).length.should.equal(1);
		lib.Scenes.transfer(lib.Scenes.merge([a, a]))[0].should.equal(a.buffers[0]);
	});

	describe("refusals, each naming the object", function () {
		var good = function () { return lib.Scenes.toGlb(tiny('t')); };
		var modify = function (edit) { var s = tiny('t'); edit(s); return lib.Scenes.toGlb(s); };

		// A glTF written by hand, as another tool would: no NORMAL, no feature ID, no min and max, no material, 16-bit indices, a
		// second primitive with no indices, accessors of every component type, a node with no name. The scene reads it as it is.
		var handScene = function () {
			var bin = new Uint8Array(60), dv = new DataView(bin.buffer);
			[0, 0, 0, 4, 0, 0, 0, 4, 0].forEach(function (x, i) { dv.setFloat32(4 * i, x, true); });
			[0, 1, 2].forEach(function (x, i) { dv.setUint16(36 + 2 * i, x, true); });
			for (var i = 0; i < 16; i++) bin[44 + i] = i + 1;
			var acc = function (bv, ct, type, count, off) { var a = { bufferView : bv, componentType : ct, count : count, type : type }; if (off) a.byteOffset = off; return a; };
			return { gltf : { asset : { version : '2.0' }, scene : 0, scenes : [{ nodes : [0] }],
				nodes : [{ matrix : lib.MODEL_FRAME.slice(), children : [1, 9], extras : { 'nurbs-ts' : { frame : true } } }, { mesh : 0, extras : { 'nurbs-ts' : { part : true } } }],
				meshes : [{ primitives : [{ attributes : { POSITION : 0 }, indices : 1 }, { attributes : { POSITION : 0 }, mode : 4 }, { attributes : { POSITION : 0 }, mode : 1 }] }],
				accessors : [acc(0, 5126, 'VEC3', 3), acc(1, 5123, 'SCALAR', 3), acc(2, 5121, 'SCALAR', 16), acc(2, 5120, 'SCALAR', 4), acc(2, 5122, 'SCALAR', 4, 1), acc(2, 5123, 'SCALAR', 4)],
				bufferViews : [{ buffer : 0, byteLength : 36 }, { buffer : 0, byteOffset : 36, byteLength : 6 }, { buffer : 0, byteOffset : 44, byteLength : 16 }],
				buffers : [{ byteLength : 60 }] }, buffers : [bin.buffer] };
		};
		var emptyScene = function () { return { gltf : { asset : { version : '2.0' }, scene : 0, scenes : [{ nodes : [0] }], nodes : [{ matrix : lib.MODEL_FRAME.slice(), extras : { 'nurbs-ts' : { frame : true } } }] }, buffers : [] }; };
		var chunks = function (list, total) {
			var n = 12; list.forEach(function (c) { n += 8 + c[1].length; });
			// exactly the bytes the header declares (a reader refuses bytes past them)
			var out = new Uint8Array(total == null ? n : Math.max(n, total)), dv = new DataView(out.buffer), at = 12;
			dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total == null ? n : total, true);
			list.forEach(function (c) { dv.setUint32(at, c[2] == null ? c[1].length : c[2], true); dv.setUint32(at + 4, c[0], true); out.set(c[1], at + 8); at += 8 + c[1].length; });
			return out;
		};
		var JSONC = 0x4E4F534A, BINC = 0x004E4942, text = function (t) { return new TextEncoder().encode(t); };

		it("reads a glTF written by hand as it is: 16-bit indices, no normals, no names, accessors of every component type", function () {
			var h = handScene(), part = lib.Scenes.parts(h)[0];
			part.id.should.equal(''); part.names.should.eql([]); part.vertices.position.length.should.equal(9);
			part.index.should.be.instanceof(Uint32Array); Array.from(part.index).should.eql([0, 1, 2, 0, 1, 2]);
			part.groups.should.eql([{ start : 0, count : 1, material : null }, { start : 1, count : 1, material : null }]);
			part.bounds.should.eql({ min : [0, 0, 0], max : [4, 4, 0] });
			should(part.cornerNormals).be.null(); should(part.edges).be.null();
			[[2, Uint8Array, 16], [3, Int8Array, 4], [4, Int16Array, 4], [5, Uint16Array, 4]].forEach(function (c) {
				var a = lib.Scenes.array(h, c[0]); a.should.be.instanceof(c[1]); a.length.should.equal(c[2]);
			});
			Array.from(lib.Scenes.array(h, 2)).should.eql([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
			Array.from(lib.Scenes.array(h, 4)).should.eql([0x0302, 0x0504, 0x0706, 0x0908]); // byteOffset 1 of a view: not aligned, copied
			// it is written, read back, and a stride wider than its elements is copied out
			var back = lib.Scenes.fromGlb(lib.Scenes.toGlb(h));
			Array.from(lib.Scenes.parts(back)[0].index).should.eql([0, 1, 2, 0, 1, 2]);
			var strided = handScene(); strided.gltf.bufferViews[2].byteStride = 4; strided.gltf.accessors[2] = { bufferView : 2, componentType : 5121, count : 4, type : 'SCALAR' };
			Array.from(lib.Scenes.array(strided, 2)).should.eql([1, 5, 9, 13]);
			// a scene with no glTF scene lists no part; one whose first primitive is not FLOAT is refused
			lib.Scenes.parts({ gltf : { asset : { version : '2.0' } }, buffers : [] }).should.eql([]);
			var notFloat = handScene(); notFloat.gltf.accessors[0].componentType = 5123;
			refuses(function () { lib.Scenes.parts(notFloat); }, /POSITION is not FLOAT/);
		});

		it("refuses what no reader could read, in a hand-made glTF or in the bytes of a file, naming the problem", function () {
			var gltf = function (edit) { var h = handScene(); edit(h.gltf); return JSON.stringify(h.gltf); }, bin = new Uint8Array(handScene().buffers[0]);
			var from = function (edit) { return function () { lib.Scenes.fromGltf(gltf(edit), bin); }; };
			refuses(function () { lib.Scenes.fromGltf('{}', bin); }, /not a glTF \(no asset\.version\)/);
			refuses(function () { lib.Scenes.fromGltf('null', bin); }, /not a glTF/);
			refuses(function () { lib.Scenes.fromGltf('{nope', bin); }, /the JSON does not parse/);
			refuses(from(function (g) { g.asset.minVersion = '3.0'; }), /needs glTF 3\.0, newer than 2\.0/);
			['1.0', '2.0', '2'].forEach(function (v) { from(function (g) { g.asset.minVersion = v; })(); });
			refuses(from(function (g) { g.buffers.push({ byteLength : 4 }); }), /2 buffers; one is supported/);
			refuses(from(function (g) { g.bufferViews[0].buffer = 5; }), /bufferView 0 reads buffer 5, which does not exist/);
			refuses(from(function (g) { g.accessors[0].type = 'VEC9'; }), /accessor 0 has the unknown type VEC9/);
			refuses(from(function (g) { g.accessors[0].count = -1; }), /accessor 0 has the count -1/);
			refuses(from(function (g) { g.accessors[0].count = 1.5; }), /accessor 0 has the count 1\.5/);
			refuses(from(function (g) { g.accessors[0].bufferView = 9; }), /accessor 0 reads bufferView 9, which does not exist/);
			refuses(from(function (g) { g.bufferViews[0].byteStride = 4; }), /accessor 0: the stride 4 is smaller than its elements/);
			from(function (g) { delete g.accessors[0].bufferView; })(); // an accessor with no view is all zeros: not read here
			// bytes of a file: the chunks
			refuses(function () { lib.Scenes.fromGlb(chunks([[JSONC, text('{}  ')]], 28)); }, /a chunk header runs past the end/);
			refuses(function () { lib.Scenes.fromGlb(chunks([[JSONC, text('{}  '), 3]])); }, /the chunk at 12 has length 3, not a multiple of 4/);
			refuses(function () { lib.Scenes.fromGlb(chunks([[JSONC, text('{}  '), 64]])); }, /the chunk at 12 runs past the end/);
			refuses(function () { lib.Scenes.fromGlb(chunks([[BINC, text('{}  ')]])); }, /the first chunk is not JSON/);
			refuses(function () { lib.Scenes.fromGlb(chunks([[JSONC, text('{no ')]])); }, /the JSON chunk does not parse/);
			// an ArrayBuffer is read as well as a Uint8Array; a second BIN chunk and a chunk of another type are ignored
			var js = JSON.stringify(emptyScene().gltf), one = chunks([[JSONC, text(js + ' '.repeat((4 - js.length % 4) % 4))], [BINC, new Uint8Array(4)], [BINC, new Uint8Array(4)], [0x12345678, new Uint8Array(4)]]);
			var h = handScene(); var glb = lib.Scenes.toGlb(h);
			lib.Scenes.parts(lib.Scenes.fromGlb(glb.slice().buffer))[0].names.should.eql([]);
			lib.Scenes.fromGltf(JSON.stringify(handScene().gltf), handScene().buffers[0]).gltf.asset.version.should.equal('2.0');
			lib.Scenes.fromGlb(one).gltf.nodes.length.should.equal(1); // a scene with no buffer: the BIN chunks are not used
			// writing: the buffers listed and the glTF's agree
			var wrong = handScene(); wrong.buffers[0] = new ArrayBuffer(8);
			refuses(function () { lib.Scenes.toGlb(wrong); }, /buffer 0 has 8 bytes but the glTF says 60/);
			var two = handScene(); two.gltf.buffers.push({ byteLength : 8 });
			refuses(function () { lib.Scenes.toGlb(two); }, /the glTF and the scene list different numbers of buffers/);
			// accessors, as Scenes.array reads them
			var arr = function (edit) { var x = handScene(); edit(x.gltf); return function () { lib.Scenes.array(x, 2); }; };
			refuses(arr(function (g) { g.accessors[2].type = 'VEC9'; }), /accessor 2 has an unknown type or component type/);
			refuses(arr(function (g) { delete g.accessors[2].bufferView; }), /accessor 2 has no bufferView/);
			refuses(arr(function (g) { g.accessors[2].bufferView = 9; }), /bufferView 9 does not exist/);
			refuses(arr(function (g) { g.bufferViews[2].buffer = 3; }), /buffer 3 does not exist/);
			refuses(arr(function (g) { g.accessors[2].count = 99; }), /accessor 2 reaches outside its bytes/);
			refuses(arr(function (g) { g.bufferViews[2].byteStride = 0; }), /accessor 2 reaches outside its bytes/);
		});

		it("Scenes.part refuses an input that does not hold together, and a scene with no part and no buffer merges", function () {
			var mesh = function (over) { return Object.assign({ pos : Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['a'], normal : new Float32Array(9) }, over || {}); };
			var make = function (m, e, sm) { return function () { lib.Scenes.part({ id : 'x', mesh : m, edges : e || noLines(), seams : sm || noLines(), looks : [] }); }; };
			make(mesh())(); // the base case holds
			refuses(make(mesh({ idx : Uint32Array.from([0, 1]), face : new Uint32Array(0), normal : new Float32Array(0) })), /idx is not three per triangle/);
			refuses(make(mesh({ face : Uint32Array.from([0, 0]) })), /face is not one per triangle/);
			refuses(make(mesh({ pos : Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1]) })), /pos is not three per vertex/);
			refuses(make(mesh({ idx : new Uint32Array(0), face : new Uint32Array(0), normal : new Float32Array(0), names : new Array((1 << 24) + 1) })), /16777217 face names; at most 16777216 are kept/);
			refuses(make(mesh({ idx : Uint32Array.from([0, 1, 3]) })), /idx\[2\] is out of range/);
			refuses(make(mesh({ face : Uint32Array.from([1]) })), /face\[0\] is not a name/);
			var line = function (pos, idx) { return { pos : Float32Array.from(pos), idx : Uint32Array.from(idx) }; };
			refuses(make(mesh(), line([0, 0, 0, 1, 0, 0], [0, 1, 0])), /edges indices are not in pairs/);
			refuses(make(mesh(), line([0, 0, 0, 1, 0], [0, 1])), /edges positions are not in threes/);
			refuses(make(mesh(), null, line([0, 0, 0, 1, 0, 0], [0, 2])), /seams index 1 is out of range/);
			// a mesh with a triangle and lines on a few of the vertices only
			var sc = lib.Scenes.part({ id : 'x', mesh : mesh(), edges : line([0, 0, 0, 1, 0, 0, 5, 5, 5], [0, 1]), seams : noLines(), looks : [] });
			lib.Scenes.parts(sc)[0].edges.index.length.should.equal(2);
			// a scene with no part, merged: no mesh, no buffer, no accessor in the result
			var m = lib.Scenes.merge([emptyScene(), emptyScene()]);
			m.gltf.nodes.length.should.equal(1); m.buffers.length.should.equal(0); lib.Scenes.parts(m).should.eql([]);
			refuses(function () { lib.Scenes.merge([]); }, /no scenes/);
			var noFrame = emptyScene(); noFrame.gltf.scenes[0].nodes = [0, 0];
			refuses(function () { lib.Scenes.merge([emptyScene(), noFrame]); }, /scene 1 does not have the model frame as its node 0/);
			var noScene = emptyScene(); delete noScene.gltf.scenes;
			refuses(function () { lib.Scenes.merge([emptyScene(), noScene]); }, /scene 1 does not have the model frame/);
		});

		it("Scenes.merge refuses what it cannot join in a later scene, and offsets a primitive's pick accessor", function () {
			var NSK = 'nurbs-ts';
			// a later scene with textures, images, samplers, cameras, skins or animations: refused by name, not dropped
			['textures', 'images', 'samplers', 'cameras', 'skins', 'animations'].forEach(function (k) {
				var later = tiny('b'); later.gltf[k] = [{}];
				refuses(function () { lib.Scenes.merge([tiny('a'), later]); }, new RegExp('scene 1 has ' + k + ', which merge does not join'));
				later.gltf[k] = []; lib.Scenes.merge([tiny('a'), later]).gltf.nodes.length.should.equal(3); // an empty list is nothing
				var firstOnly = tiny('a'); firstOnly.gltf[k] = [{}];
				lib.Scenes.merge([firstOnly, tiny('b')]).gltf[k].length.should.equal(1); // the first scene is taken whole
			});
			var many = tiny('b'); many.gltf.scenes.push({ nodes : [] });
			refuses(function () { lib.Scenes.merge([tiny('a'), many]); }, /scene 1 has 2 glTF scenes/);
			var view = tiny('b'); view.gltf.scenes[0].extras = { [NSK] : { title : 'v', kind : 'brep', facts : [], items : [] } };
			refuses(function () { lib.Scenes.merge([tiny('a'), view]); }, /scene 1 is a view with items/);
			lib.Scenes.merge([view, tiny('a')]).gltf.scenes[0].extras[NSK].items.should.eql([]); // a view first is kept
			var newer = tiny('b'); newer.gltf.asset.extras[NSK].version = lib.SCENE_VERSION + 1;
			refuses(function () { lib.Scenes.merge([tiny('a'), newer]); }, new RegExp('scene 1 is version ' + (lib.SCENE_VERSION + 1) + ', scene 0 is version ' + lib.SCENE_VERSION));
			var bare = tiny('b'); delete bare.gltf.asset.extras;
			refuses(function () { lib.Scenes.merge([tiny('a'), bare]); }, /scene 1 is version undefined/);
			// a primitive's own pick accessor index is offset with the accessors
			var a = tiny('a'), b = tiny('b'), prim = b.gltf.meshes[0].primitives[0];
			prim.extras[NSK].pick = 2;
			var merged = lib.Scenes.merge([a, b]);
			merged.gltf.meshes[1].primitives[0].extras[NSK].pick.should.equal(a.gltf.accessors.length + 2);
			b.gltf.meshes[0].primitives[0].extras[NSK].pick.should.equal(2); // the argument is not changed
		});

		it("a face name that starts with U+FEFF keeps it, apart from the same name without it, in memory and through both files", function () {
			var names = ['﻿top', 'top'];
			var s = lib.Scenes.part({ id : 'bom', mesh : { pos : Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), idx : Uint32Array.from([0, 1, 2, 2, 1, 3]), face : Uint32Array.from([0, 1]), names : names, normal : new Float32Array(18) }, edges : noLines(), seams : noLines(), looks : [] });
			var read = [lib.Scenes.parts(s)[0].names, lib.Scenes.parts(lib.Scenes.fromGlb(lib.Scenes.toGlb(s)))[0].names];
			var f = lib.Scenes.toGltf(s, 'bom.bin'); read.push(lib.Scenes.parts(lib.Scenes.fromGltf(f.json, f.bin))[0].names);
			read.forEach(function (r) { r.should.eql(names); r[0].length.should.equal(4); r[0].charCodeAt(0).should.equal(0xFEFF); });
		});
		it("a buffer whose byteLength is not a whole number, in a .glb and a .gltf, before any byte is sliced", function () {
			var s = tiny('t'), n = s.buffers[0].byteLength;
			var g = JSON.parse(JSON.stringify(s.gltf)); g.buffers[0].byteLength = n - 0.5;
			refuses(function () { lib.Scenes.fromGlb(glbOf(g, new Uint8Array(s.buffers[0]))); }, new RegExp('buffer 0: byteLength ' + (n - 0.5) + ' is not a whole number of bytes'));
			refuses(function () { lib.Scenes.fromGltf(JSON.stringify(g), new Uint8Array(s.buffers[0])); }, /buffer 0: byteLength .* is not a whole number of bytes/);
			// the whole length still reads, every byte of the buffer kept
			lib.Scenes.fromGlb(glbOf(s.gltf, new Uint8Array(s.buffers[0]))).buffers[0].byteLength.should.equal(n);
		});
		it("a MAT2 of 1-byte components or a MAT3 of 1- or 2-byte components, whose columns are padded, in a file and given to Scenes.array; MAT2 of SHORT reads its numbers", function () {
			// a MAT3 of bytes, columns [1,2,3,pad, 4,5,6,pad, 7,8,9,pad] as glTF lays them out: read as nine bytes it would give 1..3, 0, 4..6, 0, 7
			var bin = Uint8Array.from([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 1, 0, 2, 0, 3, 0, 4, 0]);
			var hand = function (type, componentType, offset) {
				return { asset : { version : '2.0' }, accessors : [{ bufferView : 0, byteOffset : offset || 0, componentType : componentType, count : 1, type : type }],
					bufferViews : [{ buffer : 0, byteLength : 20 }], buffers : [{ byteLength : 20 }] };
			};
			[['MAT3', 5121, 'UNSIGNED_BYTE'], ['MAT3', 5120, 'BYTE'], ['MAT3', 5123, 'UNSIGNED_SHORT'], ['MAT3', 5122, 'SHORT'], ['MAT2', 5121, 'UNSIGNED_BYTE'], ['MAT2', 5120, 'BYTE']].forEach(function (c) {
				var re = new RegExp('accessor 0 is a ' + c[0] + ' of ' + c[2] + ', whose columns glTF pads to 4 bytes; it is not read');
				refuses(function () { lib.Scenes.fromGlb(glbOf(hand(c[0], c[1]), bin)); }, re);
				refuses(function () { lib.Scenes.array({ gltf : hand(c[0], c[1]), buffers : [bin.slice().buffer] }, 0); }, re);
			});
			// MAT2 of SHORT has columns of 4 bytes, no padding: its four numbers come back
			var m2 = lib.Scenes.fromGlb(glbOf(hand('MAT2', 5123, 12), bin));
			Array.from(lib.Scenes.array(m2, 0)).should.eql([1, 2, 3, 4]);
		});
		it("a GLB with bytes after the length its header declares; an exact view of a larger ArrayBuffer still reads", function () {
			var b = good(), longer = new Uint8Array(b.length + 4); longer.set(b);
			refuses(function () { lib.Scenes.fromGlb(longer); }, new RegExp('the header says ' + b.length + ' bytes, ' + (b.length + 4) + ' given'));
			refuses(function () { lib.Scenes.fromGlb(longer.buffer); }, new RegExp('the header says ' + b.length + ' bytes, ' + (b.length + 4) + ' given'));
			var host = new Uint8Array(b.length + 16); host.set(b, 8);
			var s = lib.Scenes.fromGlb(host.subarray(8, 8 + b.length));
			lib.Scenes.parts(s)[0].names.should.eql(['Fläche', 'été']);
		});
		it("Scenes.merge refuses a sparse accessor in a later scene, whose views it does not offset; the first scene's is kept", function () {
			var later = tiny('b');
			later.gltf.accessors.push({ componentType : 5126, count : 3, type : 'SCALAR', sparse : { count : 1, indices : { bufferView : 0, componentType : 5125 }, values : { bufferView : 1 } } });
			refuses(function () { lib.Scenes.merge([tiny('a'), later]); }, new RegExp('scene 1: accessor ' + (later.gltf.accessors.length - 1) + ' is sparse, whose buffer views merge does not offset'));
			var first = tiny('a'); first.gltf.accessors.push(later.gltf.accessors[later.gltf.accessors.length - 1]);
			var merged = lib.Scenes.merge([first, tiny('b')]);
			merged.gltf.accessors[first.gltf.accessors.length - 1].sparse.values.bufferView.should.equal(1);
		});
		it("writing a merged scene refuses a buffer field that joining the buffers into one would drop, naming it; one buffer keeps it", function () {
			['extras', 'extensions', 'name'].forEach(function (k) {
				var a = tiny('a'), b = tiny('b');
				b.gltf.buffers[0][k] = k == 'name' ? 'mine' : { VENDOR : { x : 1 } };
				var merged = lib.Scenes.merge([a, b]);
				should(merged.gltf.buffers[1][k]).eql(b.gltf.buffers[0][k]); // kept in memory
				var re = new RegExp('buffer 1 has ' + k + ', which cannot be kept when 2 buffers are joined into one');
				refuses(function () { lib.Scenes.toGlb(merged); }, re);
				refuses(function () { lib.Scenes.toGltf(merged, 'm.bin'); }, re);
				// a single buffer is written as it is, with the field
				should(lib.Scenes.fromGlb(lib.Scenes.toGlb(b)).gltf.buffers[0][k]).eql(b.gltf.buffers[0][k]);
			});
			// buffers with only their byteLength join, as before
			lib.Scenes.fromGlb(lib.Scenes.toGlb(lib.Scenes.merge([tiny('a'), tiny('b')]))).gltf.buffers.length.should.equal(1);
		});

		it("asset.version 3.0", function () { refuses(function () { lib.Scenes.fromGlb(modify(function (s) { s.gltf.asset.version = '3.0'; })); }, /glTF version 3\.0 is not 2\.x/); });
		it("asset.minVersion 2.1", function () { refuses(function () { lib.Scenes.fromGlb(modify(function (s) { s.gltf.asset.minVersion = '2.1'; })); }, /needs glTF 2\.1/); });
		it("a GLB with a wrong magic", function () { var b = good(); b[0] = 0x58; refuses(function () { lib.Scenes.fromGlb(b); }, /the magic is not glTF/); });
		it("a GLB with a wrong container version", function () { var b = good(); new DataView(b.buffer, b.byteOffset).setUint32(4, 1, true); refuses(function () { lib.Scenes.fromGlb(b); }, /container version 1, not 2/); });
		it("a GLB with a wrong length", function () {
			var b = good(), dv = new DataView(b.buffer, b.byteOffset);
			dv.setUint32(8, b.length + 4, true); refuses(function () { lib.Scenes.fromGlb(b); }, /the header says \d+ bytes, \d+ given/);
			dv.setUint32(8, 8, true); refuses(function () { lib.Scenes.fromGlb(b); }, /the header says 8 bytes/);
			refuses(function () { lib.Scenes.fromGlb(b.subarray(0, 12)); }, /fewer than 20 bytes/);
		});
		it("a BIN chunk shorter than its buffer", function () {
			var s = tiny('t'), n = s.buffers[0].byteLength;
			refuses(function () { lib.Scenes.fromGlb(glbOf(s.gltf, new Uint8Array(s.buffers[0], 0, n - 8))); }, new RegExp('buffer 0 says ' + n + ' bytes, the file holds ' + (n - 8)));
			refuses(function () { lib.Scenes.fromGlb(glbOf(s.gltf, null)); }, /buffer 0 has no bytes/);
		});
		it("a bufferView past its buffer", function () { refuses(function () { lib.Scenes.fromGlb(modify(function (s) { s.gltf.bufferViews[1].byteLength += 1 << 20; })); }, /bufferView 1 lies outside buffer 0/); });
		it("an accessor past its view", function () { refuses(function () { lib.Scenes.fromGlb(modify(function (s) { s.gltf.accessors[0].count += 1 << 20; })); }, /accessor 0 needs \d+ bytes of bufferView \d+, which has \d+/); });
		it("a negative or fractional byteOffset, byteLength or byteStride, in a file and given to Scenes.array", function () {
			// a negative accessor byteOffset would hand out the bytes of another view
			[[-64, /accessor 0: byteOffset -64 is not a whole number of bytes/], [0.5, /accessor 0: byteOffset 0\.5 is not a whole number/]].forEach(function (c) {
				refuses(function () { lib.Scenes.fromGlb(modify(function (s) { s.gltf.accessors[0].byteOffset = c[0]; })); }, c[1]);
				var s = tiny('t'); s.gltf.accessors[0].byteOffset = c[0];
				refuses(function () { lib.Scenes.array(s, 0); }, c[1]);
			});
			[['byteOffset', -4], ['byteLength', 1.5], ['byteStride', -12], ['byteStride', 4.5]].forEach(function (c) {
				var re = new RegExp('bufferView 1: ' + c[0] + ' ' + String(c[1]).replace('.', '\\.') + ' is not a whole number of bytes');
				refuses(function () { lib.Scenes.fromGlb(modify(function (s) { s.gltf.bufferViews[1][c[0]] = c[1]; })); }, re);
			});
			var t = tiny('t'), bv = t.gltf.accessors[0].bufferView; t.gltf.bufferViews[bv].byteOffset = -4;
			refuses(function () { lib.Scenes.array(t, 0); }, new RegExp('bufferView ' + bv + ': byteOffset -4 is not a whole number'));
		});
		it("an unknown componentType", function () { refuses(function () { lib.Scenes.fromGlb(modify(function (s) { s.gltf.accessors[1].componentType = 5124; })); }, /accessor 1 has the unknown component type 5124/); });
		it("a sparse accessor read as an array", function () {
			var s = tiny('t'); s.gltf.accessors[0].sparse = { count : 1 };
			refuses(function () { lib.Scenes.array(s, 0); }, /accessor 0 is sparse/);
			refuses(function () { lib.Scenes.array(s, 99); }, /accessor 99 does not exist/);
		});
		it("a NaN or an infinity in a float array given to Scenes.part", function () {
			var pos = function (x) { return Float32Array.from([0, 0, 0, 10, x, 0, 10, 10, 0]); };
			[NaN, Infinity, -Infinity].forEach(function (x) {
				refuses(function () { lib.Scenes.part({ id : 'n', mesh : { pos : pos(x), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['a'], normal : new Float32Array(9) }, edges : noLines(), seams : noLines(), looks : [] }); }, /pos\[4\] is not finite/);
			});
			refuses(function () { lib.Scenes.part({ id : 'n', mesh : { pos : pos(0), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['a'], normal : Float32Array.from([0, 0, 1, 0, NaN, 1, 0, 0, 1]) }, edges : noLines(), seams : noLines(), looks : [] }); }, /normal\[4\] is not finite/);
		});
		it("a normal that is not nine per triangle given to Scenes.part", function () {
			refuses(function () { lib.Scenes.part({ id : 'n', mesh : { pos : Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['a'], normal : new Float32Array(8) }, edges : noLines(), seams : noLines(), looks : [] }); }, /normal is not nine per triangle/);
		});
		it("a non-finite number in the JSON, at write time, naming its path", function () {
			var s = tiny('t'); s.gltf.nodes[1].translation = [0, Infinity, 0];
			refuses(function () { lib.Scenes.toGlb(s); }, /gltf\.nodes\[1\]\.translation\[1\] is not finite/);
			refuses(function () { lib.Scenes.toGltf(s, 't.bin'); }, /gltf\.nodes\[1\]\.translation\[1\] is not finite/);
			var t = tiny('t'); t.gltf.accessors[0].min[2] = NaN;
			refuses(function () { lib.Scenes.toGlb(t); }, /gltf\.accessors\[0\]\.min\[2\] is not finite/);
		});
		it("a nurbs-ts version one above SCENE_VERSION given to Scenes.parts", function () {
			var s = tiny('t'); s.gltf.asset.extras[NS].version = lib.SCENE_VERSION + 1;
			refuses(function () { lib.Scenes.parts(s); }, new RegExp('the scene is version ' + (lib.SCENE_VERSION + 1) + '; this reader knows up to ' + lib.SCENE_VERSION));
			s.gltf.asset.extras[NS].version = lib.SCENE_VERSION; lib.Scenes.parts(s).length.should.equal(1);
		});
	});

	// the editor's plain look (editor/main.tsx plainLook): what a face with no look wears, and the value a look lacks
	var linear = function (hex) { return [1, 3, 5].map(function (i) { var c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); };
	it("a triangle group with no look wears the editor's plain look, and a look's missing or out-of-range factor is the plain look's or clamped", function () {
		var src = fs.readFileSync(path.join(__dirname, '..', 'editor', 'main.tsx'), 'utf8').match(/const plainLook = \(\) => \(\{[^\n]*\}\);/)[0];
		src.should.containEql('"#8fa7bf"').and.containEql('roughness : 0.45').and.containEql('metalness : 0.15');
		var plain = function (m) {
			m.pbrMetallicRoughness.metallicFactor.should.equal(0.15); m.pbrMetallicRoughness.roughnessFactor.should.equal(0.45);
			m.pbrMetallicRoughness.baseColorFactor.slice(0, 3).forEach(function (x, i) { x.should.be.approximately(linear('#8fa7bf')[i], 1e-6); });
			m.pbrMetallicRoughness.baseColorFactor[3].should.equal(1);
		};
		// the two faces, the look names the first only: its group has the look, the other group the plain look
		var s = tiny('t'), prims = s.gltf.meshes[0].primitives.filter(function (p) { return p.mode == 4; });
		prims.length.should.equal(2);
		prims.forEach(function (p) { should(p.material).be.a.Number(); });
		var red = s.gltf.materials[prims[0].material], pl = s.gltf.materials[prims[1].material];
		red.name.should.equal('red'); red.pbrMetallicRoughness.baseColorFactor.should.eql([1, 0, 0, 1]);
		red.pbrMetallicRoughness.metallicFactor.should.equal(0.5);
		red.pbrMetallicRoughness.roughnessFactor.should.equal(0.45); // red names no roughness: the plain look's
		plain(pl);
		// no looks at all: one plain material, shared by the group
		var none = lib.Scenes.part({ id : 'n', mesh : { pos : Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0]), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['a'], normal : Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]) }, edges : noLines(), seams : noLines(), looks : [] });
		none.gltf.materials.length.should.equal(1); plain(none.gltf.materials[0]);
		none.gltf.meshes[0].primitives[0].material.should.equal(0);
		// a look with no values, and with numbers out of range, or not numbers
		var odd = function (values) {
			var sc = lib.Scenes.part({ id : 'o', mesh : { pos : Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0]), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['a'], normal : Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]) }, edges : noLines(), seams : noLines(), looks : [{ id : 'odd', kind : 'material', values : values, faces : ['a'] }] });
			return sc.gltf.materials[sc.gltf.meshes[0].primitives[0].material];
		};
		plain(odd({}));
		var hi = odd({ metalness : 7, roughness : -2, color : '#ffffff' }).pbrMetallicRoughness;
		hi.metallicFactor.should.equal(1); hi.roughnessFactor.should.equal(0); hi.baseColorFactor.should.eql([1, 1, 1, 1]);
		plain(odd({ metalness : NaN, roughness : 'rough', color : 'blue' }));
	});

	// EXT_structural_metadata has stringOffsetType on the property table's property (default UINT32), not on the schema's class
	it("the face names' offsets are read as the property's stringOffsetType says: UINT16, UINT8, the default UINT32, and UINT64 is refused", function () {
		var withOffsets = function (Type, name) {
			var s = tiny('t'), g = s.gltf, prop = g.extensions.EXT_structural_metadata.propertyTables[0].properties.name;
			var v = g.bufferViews[prop.stringOffsets], old = new Uint32Array(s.buffers[0], v.byteOffset, 3), narrow = Type.from(old);
			// the narrow offsets go to the end of the buffer, in a bufferView of their own
			var at = Math.ceil(s.buffers[0].byteLength / 8) * 8, bigger = new Uint8Array(at + 8);
			bigger.set(new Uint8Array(s.buffers[0])); bigger.set(new Uint8Array(narrow.buffer), at);
			s.buffers[0] = bigger.buffer; g.buffers[0].byteLength = bigger.length;
			g.bufferViews.push({ buffer : 0, byteOffset : at, byteLength : narrow.byteLength });
			prop.stringOffsets = g.bufferViews.length - 1;
			if (name) prop.stringOffsetType = name;
			return s;
		};
		var names = lib.Scenes.parts(tiny('t'))[0].names;
		names.should.eql(['Fläche', 'été']);
		lib.Scenes.parts(withOffsets(Uint16Array, 'UINT16'))[0].names.should.eql(names);
		lib.Scenes.parts(withOffsets(Uint8Array, 'UINT8'))[0].names.should.eql(names);
		// it survives the file, as a field of the property
		var back = lib.Scenes.fromGlb(lib.Scenes.toGlb(withOffsets(Uint16Array, 'UINT16')));
		back.gltf.extensions.EXT_structural_metadata.propertyTables[0].properties.name.stringOffsetType.should.equal('UINT16');
		lib.Scenes.parts(back)[0].names.should.eql(names);
		// a class-level stringOffsetType is not the property's: UINT16 offsets read as UINT32 are too short, and refused, not misread
		var wrong = withOffsets(Uint16Array, null);
		wrong.gltf.extensions.EXT_structural_metadata.schema.classes.face.properties.name.stringOffsetType = 'UINT16';
		refuses(function () { lib.Scenes.parts(wrong); }, /the face names' offsets are too short for their count/);
		var big = withOffsets(Uint16Array, 'UINT64');
		refuses(function () { lib.Scenes.parts(big); }, /the type UINT64, which is not read/);
	});

	it("the two extensions' rules hold on the vase's view part (the Khronos validator does not check them) @slow", function () {
		var d = doc(VASE), output = Object.keys(d.outputs)[0], graph = new lib.Graph(), r = graph.evaluate(d, { output : output });
		var view = lib.Meshes.view(graph, r);
		should(view).not.be.null();
		var scene = lib.Parts.of(output, r, view).scene, g = scene.gltf, part = lib.Scenes.parts(scene)[0];
		var prims = g.meshes[0].primitives.filter(function (p) { return p.extensions && p.extensions.EXT_mesh_features; });
		prims.length.should.be.above(0);
		prims.forEach(function (p) {
			// the feature ID attribute is _FEATURE_ID_0 and the extension names it by its number
			Object.keys(p.attributes).should.containEql('_FEATURE_ID_0');
			p.extensions.EXT_mesh_features.featureIds.length.should.equal(1);
			p.extensions.EXT_mesh_features.featureIds[0].attribute.should.equal(0);
			p.extensions.EXT_mesh_features.featureIds[0].propertyTable.should.equal(0);
			p.extensions.EXT_mesh_features.featureIds[0].featureCount.should.equal(part.names.length);
		});
		// the property table's stringOffsets start at 0, never decrease, end at the values view's length, and decode to the names
		var md = g.extensions.EXT_structural_metadata, table = md.propertyTables[0], name = table.properties.name;
		table.class.should.equal('face'); table.count.should.equal(part.names.length);
		var offs = lib.Scenes.array({ gltf : { asset : { version : '2.0' }, bufferViews : g.bufferViews, buffers : g.buffers, accessors : [{ bufferView : name.stringOffsets, componentType : 5125, count : table.count + 1, type : 'SCALAR' }] }, buffers : scene.buffers }, 0);
		offs[0].should.equal(0);
		for (var i = 1; i < offs.length; i++) offs[i].should.be.aboveOrEqual(offs[i - 1]);
		offs[offs.length - 1].should.equal(g.bufferViews[name.values].byteLength);
		var vb = g.bufferViews[name.values], values = new Uint8Array(scene.buffers[vb.buffer], vb.byteOffset, vb.byteLength), dec = new TextDecoder(), decoded = [];
		for (var j = 0; j < table.count; j++) decoded.push(dec.decode(values.subarray(offs[j], offs[j + 1])));
		decoded.should.eql(part.names);
		// the schema's class face has the STRING property name
		md.schema.classes.face.properties.name.type.should.equal('STRING');
		// the vase has no look: every triangle primitive wears the editor's plain look (#8fa7bf, roughness 0.45, metalness 0.15), not glTF's black metal
		prims.forEach(function (p) {
			var pbr = g.materials[p.material].pbrMetallicRoughness;
			pbr.metallicFactor.should.equal(0.15); pbr.roughnessFactor.should.equal(0.45);
			pbr.baseColorFactor.slice(0, 3).forEach(function (x, i) { x.should.be.approximately(linear('#8fa7bf')[i], 1e-6); });
		});
		// the extensions in use; none required
		g.extensionsUsed.should.containEql('EXT_mesh_features').and.containEql('EXT_structural_metadata');
		should(g.extensionsRequired).be.undefined();
		(g.extensionsUsed.indexOf('KHR_materials_clearcoat') >= 0).should.equal(g.materials.some(function (m) { return m.extensions && m.extensions.KHR_materials_clearcoat; }));
	});

	it("makes each part in a buffer of its own from its working arrays: a larger part made after it leaves its bytes as they were, and the same part made again, before and after a larger one, gives the same bytes (#194)", function () {
		var digest = function (scene) {
			var h = require('crypto').createHash('sha256');
			h.update(JSON.stringify(scene.gltf));
			scene.buffers.forEach(function (b) { h.update(new Uint8Array(b)); });
			return h.digest('hex');
		};
		// a small part with no exact normals (every NORMAL computed from the summed cross products, so the working sums
		// must start cleared) and the engine mesh of a box with a cone cut out, many times larger
		var small = function () {
			return lib.Scenes.part({ id : 's', mesh : { pos : Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), idx : Uint32Array.from([0, 1, 2, 2, 1, 3, 0, 1, 3, 0, 2, 3]), face : Uint32Array.from([0, 1, 2, 3]), names : ['a', 'b', 'c', 'd'], normal : new Float32Array(36) }, edges : empty(), seams : empty(), looks : [] });
		};
		var d = doc('test/fixtures/formats/cone-cut.graph.json'), output = Object.keys(d.outputs)[0];
		var r = new lib.Graph().evaluate(d, { output : output }), packed = lib.Meshes.analysis(r);
		var large = function () { return lib.Scenes.part({ id : output, mesh : packed, edges : empty(), seams : empty(), looks : [] }); };
		var s1 = small(), d1 = digest(s1);
		var l1 = large(), dl = digest(l1);
		(packed.idx.length).should.be.above(100 * 12);
		// the large part, made in the same working arrays, did not write into the small part's buffer
		digest(s1).should.equal(d1);
		// made again after the large one, the small part is the same bytes: nothing of the large one is left in it
		var s2 = small();
		digest(s2).should.equal(d1);
		s2.buffers[0].should.not.equal(s1.buffers[0]);
		// and the large one again, after the small one, is the same bytes too, in a buffer of its own
		var l2 = large();
		digest(l2).should.equal(dl);
		digest(l1).should.equal(dl);
		l2.buffers[0].should.not.equal(l1.buffers[0]);
		// each scene's buffer is exactly its glTF buffer's length, not a working array's
		l1.buffers[0].byteLength.should.equal(l1.gltf.buffers[0].byteLength);
		s1.buffers[0].byteLength.should.equal(s1.gltf.buffers[0].byteLength);
	});
});
