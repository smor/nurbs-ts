var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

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
