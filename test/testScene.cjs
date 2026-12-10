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
var VASE = 'editor/samples/art-nouveau-vase.graph.json';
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
		hash.digest(packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis, key);
		var scene = lib.Scenes.part({ id : output, mesh : packed, edges : empty(), seams : empty(), looks : [] });
		hash.digest(packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis, "Scenes.part changed the mesh");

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
		var named = scene.gltf.meshes[0].extras['nurbs-ts'].cornerNormals, acc = scene.gltf.accessors[named];
		acc.name.should.equal('corner normals');
		acc.count.should.equal(3 * nTri);
		scene.gltf.accessors.filter(function (a) { return a.bufferView === acc.bufferView; }).length.should.equal(1);
		should(scene.gltf.bufferViews[acc.bufferView].target).be.undefined();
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
		hash.digest(packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis);
	});
});

describe("the scene (src/scene): the engine's part builder", function () {
	this.timeout(budget(240000));

	// the vase's first output evaluated once, its analysis mesh packed, and its recorded digest
	var vase = function () {
		var d = doc(VASE), output = Object.keys(d.outputs)[0], key = VASE + '#' + output;
		var r = new lib.Graph().evaluate(d, { output : output }), packed = lib.Meshes.analysis(r);
		hash.digest(packed).should.equal(require('./fixtures/engine-meshes.json')[key].analysis, key);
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
		hash.digest(v.packed).should.equal(require('./fixtures/engine-meshes.json')[v.key].analysis);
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
		scene.gltf.materials.length.should.equal(2);
		scene.gltf.extensionsUsed.should.containEql('KHR_materials_clearcoat');
		var order = checks.engineOrder(v.packed, looks);
		order.length.should.equal(v.packed.face.length);
		new Set(order).size.should.equal(order.length);
		await checks.checkPart(lib, scene, v.packed, v.key + " with looks");
	});

	it("fails where it must: one flipped bit of one corner normal, or no corner normals @slow", async function () {
		var v = vase(), scene = lib.Parts.of(v.output, v.r, v.packed).scene;
		// one bit of the corner normal at triangle 7, corner 1, component 0 (the float's lowest bit)
		var bad = copy(scene), acc = bad.gltf.accessors[bad.gltf.meshes[0].extras['nurbs-ts'].cornerNormals], view = bad.gltf.bufferViews[acc.bufferView];
		new Uint8Array(bad.buffers[view.buffer])[view.byteOffset + 4 * (3 * 7 + 1) * 3] ^= 1;
		await rejects(checks.checkPart(lib, bad, v.packed, "flipped"), /flipped.*triangle 7 corner 1/);
		var none = copy(scene);
		delete none.gltf.meshes[0].extras['nurbs-ts'].cornerNormals;
		await rejects(checks.checkPart(lib, none, v.packed, "no normals"), /no normals.*no corner normals/);
	});
});

describe("the scene (src/scene): edges and seams, and every fixture", function () {
	this.timeout(budget(1500000));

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
	var FILES = [VASE, 'test/fixtures/507/D-six-windows.graph.json', 'test/fixtures/formats/cone-cut.graph.json'];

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

	it("edges and seams lie on the drawn surface @slow", function () {
		[VASE, 'test/fixtures/507/D-six-windows.graph.json'].forEach(function (file) {
			var e = evaluate(file);
			var analysis = lib.Meshes.analysis(e.r), view = lib.Meshes.view(e.graph, e.r);
			should(view).not.be.null();
			var scene = lib.Parts.of(e.output, e.r, view).scene, part = lib.Scenes.parts(scene)[0];
			var allowed = Math.max(lib.ShellMesher.tolerance(lib.Meshes.DISPLAY).chordal, view.deviation == null ? 0 : view.deviation) + 1e-4;
			var pos = view.pos, idx = view.idx, nTri = idx.length / 3;
			// distance from p to triangle abc (Ericson, Real-Time Collision Detection, 5.1.5)
			var dist2 = function (p, a, b, c) {
				var sub = function (u, v) { return [u[0] - v[0], u[1] - v[1], u[2] - v[2]]; }, dot = function (u, v) { return u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; };
				var ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap), q;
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
				q = [a[0] + ab[0] * vv + ac[0] * ww, a[1] + ab[1] * vv + ac[1] * ww, a[2] + ab[2] * vv + ac[2] * ww];
				return done(q);
			};
			var tri = []; for (var t = 0; t < nTri; t++) tri.push([0, 1, 2].map(function (k) { var i = idx[3 * t + k]; return [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]; }));
			var far = 0, count = 0;
			[part.edges, part.seams].forEach(function (set, which) {
				should(set).not.be.null();
				var seen = {};
				for (var i = 0; i < set.index.length; i++) {
					if (seen[set.index[i]]) continue; seen[set.index[i]] = true;
					var p = [set.position[3 * set.index[i]], set.position[3 * set.index[i] + 1], set.position[3 * set.index[i] + 2]], best = Infinity;
					for (var t = 0; t < nTri; t++) {
						var T = tri[t];
						// a triangle whose box is farther than the best so far cannot be nearer
						var lo = Math.min(T[0][0], T[1][0], T[2][0]) - p[0], hi = p[0] - Math.max(T[0][0], T[1][0], T[2][0]);
						if (lo > 0 && lo * lo > best || hi > 0 && hi * hi > best) continue;
						var d = dist2(p, T[0], T[1], T[2]);
						if (d < best) best = d;
					}
					count++;
					far = Math.max(far, Math.sqrt(best));
				}
			});
			console.log("      " + e.key + ": " + count + " line vertices, the farthest " + far.toExponential(2) + " mm from the view mesh (allowed " + allowed.toExponential(2) + ")");
			far.should.be.belowOrEqual(allowed, e.key);
			if (file == VASE) part.seams.index.length.should.be.above(0, "the vase has a seam");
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
				hash.digest(analysis).should.equal(base.analysis, key + ": the analysis mesh is not the one the editor received");
				if (base.view == null) should(view).be.null(); else hash.digest(view).should.equal(base.view, key + ": the view mesh is not the one the editor received");
				var todo = [['analysis', analysis]]; if (view != null) todo.push(['view', view]);
				for (var ti = 0; ti < todo.length; ti++) {
					var label = key + " (" + todo[ti][0] + ")", scene = lib.Parts.of(output, r, todo[ti][1]).scene;
					var info = await checks.checkPart(lib, scene, todo[ti][1], label, { validate : function (glb) { return validate(glb, label, seen); } });
					// the lines: pairs, and only existing vertices
					var part = lib.Scenes.parts(scene)[0];
					[part.edges, part.seams].forEach(function (set) { if (set != null) { (set.index.length % 2).should.equal(0, label); set.index.forEach(function (i) { (i < set.position.length / 3).should.be.true(label); }); } });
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
