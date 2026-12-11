// The per-part checks of the scene (#194), one definition of each, shared by test/testScene.cjs, the engine's and the editor's
// tests (Plans 04 and 07) and the check page's table (Plan 03, through createRequire). Each compares a part of a scene with the
// engine's packed mesh it was made from, whose digest the caller has already compared with test/fixtures/engine-meshes.json
// (so the mesh is the one the editor received), and with the editor's own split (test/support/editorSplit.cjs, rebuilt with
// three.js). They share no code with src/: the grouping of triangles is re-derived here from the looks.
var editorSplit = require('./editorSplit.cjs');

var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
var bits = function (a) { return new Uint32Array(a.buffer, a.byteOffset, a.length); };

// For each triangle of the part, in the order its index lists them, the engine triangle it is. A face's material is the last
// look of kind "material" covering its name; the groups come in the order their first triangle comes (faces with no material
// are one group of their own); inside a group the triangles keep the engine's order (PD-3).
function engineOrder(packed, looks) {
	var nameAt = {};
	packed.names.forEach(function (n, i) { nameAt[n] = i; });
	var matOf = packed.names.map(function () { return -1; });
	(looks || []).forEach(function (l, i) {
		if (l.kind != 'material') return;
		l.faces.forEach(function (f) { if (nameAt[f] !== undefined) matOf[nameAt[f]] = i; });
	});
	var order = [], groups = [], members = {};
	for (var t = 0; t < packed.face.length; t++) {
		var m = matOf[packed.face[t]];
		if (members[m] === undefined) { members[m] = []; groups.push(m); }
		members[m].push(t);
	}
	groups.forEach(function (m) { order = order.concat(members[m]); });
	return Uint32Array.from(order);
}

// null when the part's corner normals hold, at element 3s + k, the bits of the engine's normal at corner k of the engine's
// triangle order[s]; else the reason, with the first triangle and corner that differ and both values' bits
function cornerNormalsDiffer(part, packed, order) {
	var nTri = packed.idx.length / 3;
	if (part.cornerNormals == null) return "the part carries no corner normals";
	if (part.cornerNormals.length != 9 * nTri) return "the corner normals hold " + part.cornerNormals.length + " floats, " + 9 * nTri + " expected";
	var a = bits(part.cornerNormals), b = bits(packed.normal);
	for (var s = 0; s < nTri; s++) for (var k = 0; k < 3; k++) for (var c = 0; c < 3; c++) {
		var x = a[9 * s + 3 * k + c], y = b[9 * order[s] + 3 * k + c];
		if (x !== y) return "triangle " + s + " corner " + k + " component " + c + ": the scene has 0x" + x.toString(16) + ", the engine's normal 0x" + y.toString(16);
	}
	return null;
}

// walks the JSON: no array of more than 16 numbers, and no list of the part's names (outside the looks)
function checkJson(gltf, names, label) {
	var walk = function (x, p) {
		if (Array.isArray(x)) {
			if (x.length > 16 && x.every(function (e) { return typeof e == 'number'; })) throw new Error(label + ": " + p + " holds " + x.length + " numbers in the JSON");
			x.forEach(function (e, n) { walk(e, p + "[" + n + "]"); });
		} else if (x != null && typeof x == 'object') Object.keys(x).forEach(function (k) { walk(x[k], p + "." + k); });
	};
	walk(gltf, 'gltf');
	// a look names the faces it covers (the engine's own looks, as it sends them), and may cover all of them: those lists are not
	// the part's names, so the search leaves the looks out
	var rest = JSON.parse(JSON.stringify(gltf));
	(rest.meshes || []).forEach(function (m) { if (m.extras && m.extras['nurbs-ts']) delete m.extras['nurbs-ts'].looks; });
	if (names.length > 1 && JSON.stringify(rest).indexOf(JSON.stringify(names)) >= 0) throw new Error(label + ": the face names are listed in the JSON");
}

// every buffer view at a multiple of 8, none overlapping (within one buffer)
function checkViews(gltf, label) {
	var views = (gltf.bufferViews || []).map(function (b) { return { buffer : b.buffer, from : b.byteOffset || 0, to : (b.byteOffset || 0) + b.byteLength }; });
	views.sort(function (a, b) { return a.buffer - b.buffer || a.from - b.from; });
	views.forEach(function (w, n) {
		if (w.from % 8 != 0) throw new Error(label + ": a bufferView starts at " + w.from + ", not a multiple of 8");
		if (n > 0 && views[n - 1].buffer == w.buffer && w.from < views[n - 1].to) throw new Error(label + ": bufferViews overlap at " + w.from);
	});
}

// every accessor's bytes of a scene
function accessorBytes(lib, scene) {
	return (scene.gltf.accessors || []).map(function (a, i) { var t = lib.Scenes.array(scene, i); return bytes(t); });
}

// the JSON without what a file moves: the buffers, and each view's buffer and offset
function stripped(g) {
	var c = JSON.parse(JSON.stringify(g));
	delete c.buffers;
	(c.bufferViews || []).forEach(function (w) { delete w.buffer; delete w.byteOffset; });
	return c;
}

function sameScene(lib, a, b, label) {
	var x = accessorBytes(lib, a), y = accessorBytes(lib, b);
	if (x.length != y.length) throw new Error(label + ": " + x.length + " accessors written, " + y.length + " read");
	x.forEach(function (e, i) { if (Buffer.compare(e, y[i]) != 0) throw new Error(label + ": accessor " + i + " differs after the round trip"); });
	if (JSON.stringify(stripped(a.gltf)) !== JSON.stringify(stripped(b.gltf))) throw new Error(label + ": the JSON differs after the round trip");
}

// As information only (never a result): how many triangle corners have an exact engine normal that is not (0, 0, 0) and differs
// from their vertex's NORMAL (the drawn normal is one per face and vertex, PD-16), and the largest angle between the two, in degrees.
// The check page's table uses it too.
function cornerStats(part) {
	var v = part.vertices, nTri = part.index.length / 3, apart = 0, maxAngle = 0;
	for (var u = 0; u < nTri; u++) for (var kk = 0; kk < 3; kk++) {
		var x = part.cornerNormals[9 * u + 3 * kk], y = part.cornerNormals[9 * u + 3 * kk + 1], z = part.cornerNormals[9 * u + 3 * kk + 2];
		if (x == 0 && y == 0 && z == 0) continue;
		var vv = part.index[3 * u + kk], a = v.normal[3 * vv], b = v.normal[3 * vv + 1], cc = v.normal[3 * vv + 2];
		if (x === a && y === b && z === cc) continue;
		apart++;
		var cos = (x * a + y * b + z * cc) / (Math.hypot(x, y, z) * Math.hypot(a, b, cc));
		maxAngle = Math.max(maxAngle, Math.acos(Math.min(1, Math.max(-1, cos))) * 180 / Math.PI);
	}
	return { cornersApart : apart, maxAngle : maxAngle };
}

// Checks one part of a scene against the packed mesh it was made from. Throws, naming `label` and the first thing that
// differs. Returns, as information only, `cornersApart` (the corners whose exact engine normal is not (0, 0, 0) and differs from
// their vertex's NORMAL) and `maxAngle` (the largest angle between the two, in degrees) and `vertices` (the part's vertices).
// `options.validate( glbBytes )`, when given, is awaited on the part's .glb and may throw.
async function checkPart(lib, scene, packed, label, options) {
	options = options || {};
	var fail = function (m) { throw new Error(label + ": " + m); };
	var parts = lib.Scenes.parts(scene);
	if (parts.length != 1) fail(parts.length + " parts, 1 expected");
	var part = parts[0], nTri = packed.idx.length / 3, v = part.vertices;
	var order = engineOrder(packed, part.looks);

	// (a) (l) triangle s of the part is the engine's triangle order[s]: at each corner its position bit for bit, its face name, one feature ID
	if (part.index.length != packed.idx.length) fail("the index has " + part.index.length + " entries, " + packed.idx.length + " expected");
	var groupTriangles = 0;
	part.groups.forEach(function (g) { if (g.start != groupTriangles) fail("groups are not contiguous"); groupTriangles += g.count; });
	if (groupTriangles != nTri) fail("the groups hold " + groupTriangles + " triangles, " + nTri + " expected");
	var pb = bits(packed.pos), vb = bits(v.position);
	for (var s = 0; s < nTri; s++) {
		var t = order[s], fid = v.face[part.index[3 * s]];
		for (var k = 0; k < 3; k++) {
			var vi = part.index[3 * s + k], ei = packed.idx[3 * t + k];
			if (!(vi < v.position.length / 3)) fail("triangle " + s + " corner " + k + ": index " + vi + " is out of range");
			for (var c = 0; c < 3; c++) if (vb[3 * vi + c] !== pb[3 * ei + c]) fail("triangle " + s + " (engine " + t + ") corner " + k + ": position " + c + " is not the engine's");
			if (v.face[vi] !== fid) fail("triangle " + s + ": its vertices have different feature IDs (one name per triangle)");
			if (!(fid < part.names.length)) fail("triangle " + s + ": feature ID " + fid + " is beyond featureCount " + part.names.length);
			if (part.names[v.face[vi]] !== packed.names[packed.face[t]]) fail("triangle " + s + " (engine " + t + ") corner " + k + ": the vertex names '" + part.names[v.face[vi]] + "', the engine's face is '" + packed.names[packed.face[t]] + "'");
		}
	}
	if (JSON.stringify(part.names) !== JSON.stringify(packed.names)) fail("the names differ from the engine's");

	// (b) every corner's exact normal, bit for bit; put back in the engine's order, the bytes of the engine's `normal`
	var why = cornerNormalsDiffer(part, packed, order);
	if (why != null) fail(why);
	var back = new Float32Array(9 * nTri);
	for (var q = 0; q < nTri; q++) back.set(part.cornerNormals.subarray(9 * q, 9 * q + 9), 9 * order[q]);
	if (Buffer.compare(bytes(back), bytes(packed.normal)) != 0) fail("the corner normals, put back in the engine's order, are not the engine's normal bytes");
	var why2 = listedCorners(scene, part);
	if (why2 != null) fail(why2);

	// (c) unit NORMALs
	for (var i = 0; i < v.normal.length / 3; i++) {
		var len = Math.hypot(v.normal[3 * i], v.normal[3 * i + 1], v.normal[3 * i + 2]);
		if (!(Math.abs(len - 1) < 1e-6)) fail("vertex " + i + ": a normal of length " + len);
	}
	// (d) POSITION's min and max, and the part's bounds
	var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
	for (var j = 0; j < v.position.length; j++) { mn[j % 3] = Math.min(mn[j % 3], v.position[j]); mx[j % 3] = Math.max(mx[j % 3], v.position[j]); }
	var prim = scene.gltf.meshes[0].primitives[0], pa = scene.gltf.accessors[prim.attributes.POSITION];
	if (JSON.stringify(pa.min) !== JSON.stringify(mn) || JSON.stringify(pa.max) !== JSON.stringify(mx)) fail("POSITION's min and max are not the vertices'");
	if (JSON.stringify(part.bounds) !== JSON.stringify({ min : mn, max : mx })) fail("the part's bounds are not the vertices' box");
	// (e) featureCount, the property table's count and the names' count
	scene.gltf.meshes[0].primitives.forEach(function (p) {
		if (p.mode !== 4) return;
		var f = p.extensions.EXT_mesh_features.featureIds[0];
		var table = scene.gltf.extensions.EXT_structural_metadata.propertyTables[f.propertyTable];
		if (f.featureCount !== part.names.length || table.count !== part.names.length) fail("featureCount " + f.featureCount + ", the table's count " + table.count + " and the names' " + part.names.length + " are not equal");
		if (f.label !== 'face') fail("the feature IDs are labelled '" + f.label + "'");
	});
	checkJson(scene.gltf, part.names, label);
	checkViews(scene.gltf, label);
	var listed = lib.Scenes.transfer(scene);
	if (listed.length != new Set(listed).size || listed.length != scene.buffers.length) fail("the transfer list does not hold each buffer once");

	// (k) what is drawn: the editor's own split, rebuilt with three.js, byte for byte (a vertex whose triangles all have zero
	// area has no normal there, and the scene gives it the unit NO_NORMAL)
	var e = await editorSplit.split(packed);
	if (e.position.length != v.position.length) fail("the editor splits into " + e.position.length / 3 + " vertices, the scene has " + v.position.length / 3);
	if (Buffer.compare(bytes(e.position), bytes(v.position)) != 0) fail("the vertices are not the ones the editor draws");
	for (var m = 0; m < e.vface.length; m++) if (e.vface[m] !== v.face[m]) fail("vertex " + m + ": the face index is not the editor's");
	var eb = bits(e.normal), nb = bits(v.normal), none = bits(Float32Array.from(lib.NO_NORMAL));
	for (var w = 0; w < e.vface.length; w++) {
		var zero = e.normal[3 * w] == 0 && e.normal[3 * w + 1] == 0 && e.normal[3 * w + 2] == 0;
		for (var d = 0; d < 3; d++) {
			var want = zero ? none[d] : eb[3 * w + d];
			if (nb[3 * w + d] !== want) fail("vertex " + w + ": the drawn normal is not the editor's (component " + d + ")");
		}
	}

	// round trips: .glb, and .gltf plus .bin
	var glb = lib.Scenes.toGlb(scene), read = lib.Scenes.fromGlb(glb);
	sameScene(lib, scene, read, label + " (.glb)");
	if (Buffer.compare(Buffer.from(lib.Scenes.toGlb(read)), Buffer.from(glb)) != 0) fail("writing the .glb that was read gives other bytes");
	var gl = lib.Scenes.toGltf(scene, 'part.bin'), read2 = lib.Scenes.fromGltf(gl.json, gl.bin), again = lib.Scenes.toGltf(read2, 'part.bin');
	sameScene(lib, scene, read2, label + " (.gltf)");
	if (again.json !== gl.json || Buffer.compare(Buffer.from(again.bin), Buffer.from(gl.bin)) != 0) fail("writing the .gltf and .bin that were read gives other bytes");
	var cn = lib.Scenes.parts(read2)[0].cornerNormals;
	if (Buffer.compare(bytes(cn), bytes(part.cornerNormals)) != 0) fail("the corner normals changed in the .gltf round trip");
	if (options.validate) await options.validate(glb);

	// as information: the corners whose own exact normal is not their vertex's, and the largest angle between the two
	var info = cornerStats(part);
	return { cornersApart : info.cornersApart, maxAngle : info.maxAngle, vertices : v.position.length / 3, triangles : nTri };
}

// Null when the scene's mesh lists exactly the corners whose exact normal is not, bit for bit, the NORMAL of their vertex
// (#194: the others are read from NORMAL), each in its own accessor and bufferView; else what is wrong.
function listedCorners(scene, part) {
	var g = scene.gltf, own = g.meshes && g.meshes[0].extras['nurbs-ts'].cornerNormals;
	if (own == null || typeof own != 'object') return "the mesh's extras hold no corner normals";
	var cb = bits(part.cornerNormals), nb = bits(part.vertices.normal), odd = 0;
	for (var c = 0; c < part.index.length; c++) {
		var w = 3 * part.index[c];
		if (cb[3 * c] != nb[w] || cb[3 * c + 1] != nb[w + 1] || cb[3 * c + 2] != nb[w + 2]) odd++;
	}
	var listed = own.corners == null ? 0 : g.accessors[own.corners].count;
	if (listed != odd) return "the scene lists " + listed + " corners whose normal is not their vertex's; " + odd + " are";
	if (listed == 0) return own.normals == null ? null : "normals are listed with no corners";
	var named = [ [ own.corners, 'corner normals: corners' ], [ own.normals, 'corner normals: normals' ] ];
	for (var i = 0; i < named.length; i++) {
		var acc = g.accessors[named[i][0]];
		if (acc == null || acc.name != named[i][1]) return "the mesh's extras do not name the accessor of the " + named[i][1];
		var sharing = g.accessors.filter(function (a) { return a.bufferView === acc.bufferView; }).length;
		if (sharing != 1) return "the " + named[i][1] + "' bufferView is used by " + sharing + " accessors";
		if (g.bufferViews[acc.bufferView].target !== undefined) return "the " + named[i][1] + "' bufferView has a target";
	}
	return null;
}

module.exports = { listedCorners : listedCorners, engineOrder : engineOrder, cornerStats : cornerStats, cornerNormalsDiffer : cornerNormalsDiffer, checkPart : checkPart, accessorBytes : accessorBytes, sameScene : sameScene, checkJson : checkJson, checkViews : checkViews };
