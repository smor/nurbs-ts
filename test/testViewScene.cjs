var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');

// ViewScene (src/view/ViewScene.ts, #194, reading 3 of issuecomment-7601860089): an Inspect view as a glTF scene, and
// back to the arrays the viewer draws. The scenes are checked by the Khronos glTF Validator, and every field of a View
// is placed in the glTF and read back through a table.

var ROOT = path.join(__dirname, '..');
var NO_DATA = -3.4028234663852886e38;
var fround = Math.fround;
var validator = require('gltf-validator');
var seen = {}; // the validator's warnings and informations by code, over all views

// The reference: the packing viewer/worker.ts does on main (pack(), at commit 8f7c34a), re-typed here: Float32Array of
// positions and normals, Uint32Array of indices, Int32Array of pick, field values with non-finite ones as NaN.
var reference = function (l) {
	var fields = {};
	for (var k in (l.fields || {})) { var f = l.fields[k]; fields[k] = { values : new Float32Array(f.values.map(function (x) { return isFinite(x) ? x : NaN; })), unit : f.unit, symmetric : f.symmetric }; }
	return { name : l.name, kind : l.kind, color : l.color, visible : l.visible, dashed : !!l.dashed, itemColors : !!l.itemColors,
		pos : new Float32Array(l.positions), idx : l.indices != null ? new Uint32Array(l.indices) : null, pick : l.pick != null ? new Int32Array(l.pick) : null,
		nrm : l.normals != null ? new Float32Array(l.normals) : null, fields : fields };
};
// a typed array or list as plain data, NaN and -0 made visible, so deepEqual compares them
var plain = function (a) { return a == null ? a : Array.from(a, function (x) { return Number.isNaN(x) ? 'NaN' : Object.is(x, -0) ? '-0' : x; }); };
var same = function (got, want, label) { should(plain(got)).eql(plain(want), label); };
var drawsNothing = function (ref) { return ref.pos.length == 0 || (ref.kind != 'points' && ref.idx != null && ref.idx.length == 0); };

// a layer read back against the reference of the view's layer
var checkLayer = function (got, l, label) {
	var ref = reference(l);
	['name', 'kind', 'color', 'visible', 'dashed', 'itemColors'].forEach(function (k) { got[k].should.equal(ref[k], label + " " + k); });
	if (drawsNothing(ref)) { got.pos.length.should.equal(0, label + " pos"); (got.idx == null || got.idx.length == 0).should.equal(true, label + " idx"); return; }
	got.pos.should.be.instanceof(Float32Array);
	same(got.pos, ref.pos, label + " pos");
	ref.idx == null ? should(got.idx).be.null() : (got.idx.should.be.instanceof(Uint32Array), same(got.idx, ref.idx, label + " idx"));
	ref.nrm == null ? should(got.nrm).be.null() : same(got.nrm.map(function (x) { return x; }), ref.nrm.map(function (x) { return Number.isFinite(x) ? x : NaN; }), label + " nrm");
	if (ref.pick == null) should(got.pick).be.null();
	else { got.pick.should.be.instanceof(Float32Array); same(got.pick, ref.pick, label + " pick"); }
	Object.keys(got.fields).should.eql(Object.keys(ref.fields), label + " field names");
	Object.keys(ref.fields).forEach(function (k) {
		got.fields[k].values.should.be.instanceof(Float32Array);
		same(got.fields[k].values, ref.fields[k].values, label + " field " + k);
		got.fields[k].unit.should.equal(ref.fields[k].unit); got.fields[k].symmetric.should.equal(ref.fields[k].symmetric);
	});
};
var checkView = function (back, v, label) {
	back.title.should.equal(v.title); back.kind.should.equal(v.kind);
	back.facts.should.eql(v.facts, label + " facts");
	back.layers.length.should.equal(v.layers.length, label + " layers");
	v.layers.forEach(function (l, i) { checkLayer(back.layers[i], l, label + " layer " + l.name); });
	back.items.length.should.equal(v.items.length, label + " items");
	v.items.forEach(function (it, i) {
		back.items[i].label.should.equal(it.label); back.items[i].type.should.equal(it.type); back.items[i].facts.should.eql(it.facts);
		back.items[i].overlay.length.should.equal(it.overlay.length);
		it.overlay.forEach(function (l, j) { checkLayer(back.items[i].overlay[j], l, label + " item " + i + " overlay " + l.name); });
	});
};
var validate = async function (glb, label) {
	var report = await validator.validateBytes(new Uint8Array(glb), { maxIssues : 0, writeTimestamp : false, format : 'glb' });
	var first = report.issues.messages.filter(function (m) { return m.severity == 0; })[0];
	if (report.issues.numErrors != 0) throw new Error(label + ": the Khronos validator found " + report.issues.numErrors + " errors, the first " + first.code + " at " + first.pointer + ": " + first.message);
	report.issues.messages.forEach(function (m) { var k = ["error", "warning", "information", "hint"][m.severity] + " " + m.code; seen[k] = (seen[k] || 0) + 1; });
};
// the scene, its .glb, the validator, and the read form of both the scene and the file read back
var roundTrip = async function (v, label) {
	var scene = lib.ViewScene.of(v), back = lib.ViewScene.read(scene);
	checkView(back, v, label);
	var glb = lib.Scenes.toGlb(scene);
	await validate(glb, label);
	var again = lib.Scenes.fromGlb(new Uint8Array(glb));
	(again.gltf.accessors || []).forEach(function (a, i) {
		var x = lib.Scenes.array(scene, i), y = lib.Scenes.array(again, i);
		Buffer.compare(Buffer.from(x.buffer, x.byteOffset, x.byteLength), Buffer.from(y.buffer, y.byteOffset, y.byteLength)).should.equal(0, label + " accessor " + i);
	});
	checkView(lib.ViewScene.read(again), v, label + " from .glb");
	// the same scene written twice gives the same bytes
	Buffer.compare(Buffer.from(glb), Buffer.from(lib.Scenes.toGlb(lib.ViewScene.of(v)))).should.equal(0, label + " is not deterministic");
	return scene;
};

var cube = function () {
	var m = new lib.TriMesh();
	var v = [];
	for (var k = 0; k < 8; k++) v.push(m.addVertex([10 * (k & 1), 10 * ((k >> 1) & 1), 10 * ((k >> 2) & 1)]));
	[[0,2,3,1],[4,5,7,6],[0,1,5,4],[2,6,7,3],[0,4,6,2],[1,3,7,5]].forEach(function (f) { m.addQuad(v[f[0]], v[f[1]], v[f[2]], v[f[3]]); });
	return m;
};
var patch = function () {
	var cps = [];
	for (var i = 0; i < 4; i++) { cps.push([]); for (var j = 0; j < 4; j++) cps[i].push([(i - 1.5) * 20, (j - 1.5) * 20, 12 * Math.sin(1.3 * i + 0.4) * Math.cos(0.9 * j + 0.2), 1]); }
	return new lib.NurbsSurfaceData(3, 3, [0, 0, 0, 0, 1, 1, 1, 1], [0, 0, 0, 0, 1, 1, 1, 1], cps);
};
var SIX = 'test/fixtures/507/D-six-windows.graph.json';

describe("ViewScene: an Inspect view as a glTF scene (src/view/ViewScene.ts)", function () {
	this.timeout(budget(240000));

	after(function () { console.log("      the validator's warnings and informations by code, over all views: " + JSON.stringify(seen)); });

	it("an exact circle, a bicubic patch with its curvature fields and a cube mesh: valid glTF, read back as the arrays the viewer draws @slow", async function () {
		await roundTrip(lib.Inspect.curve(lib.Make.arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 40, 0, 2 * Math.PI), 'Exact circle'), 'circle');
		var s = lib.Inspect.surface(patch(), 'patch', { samples : 12 });
		Object.keys(s.layers.filter(function (l) { return l.fields; }).map(function (l) { return l.fields; })[0]).length.should.be.above(1);
		await roundTrip(s, 'patch');
		await roundTrip(lib.Inspect.mesh(cube(), 'cube'), 'cube');
	});

	it("a B-rep (507/D-six-windows): items with overlays, valid glTF, read back as the arrays the viewer draws @slow", async function () {
		var d = JSON.parse(fs.readFileSync(path.join(ROOT, SIX), 'utf8')), out = Object.keys(d.outputs)[0];
		var r = new lib.Graph().evaluate(d, { output : out });
		var v = lib.Inspect.brep(r.result, 'six windows');
		v.items.length.should.be.above(1);
		v.items.filter(function (it) { return it.overlay.length > 0; }).length.should.be.above(0);
		var scene = await roundTrip(v, 'six windows');
		var x = scene.gltf.scenes[0].extras['nurbs-ts'];
		x.items.length.should.equal(v.items.length);
		console.log("      six windows: " + v.layers.length + " layers, " + v.items.length + " items, " + scene.gltf.nodes.length + " nodes, " + scene.buffers[0].byteLength + " buffer bytes");
	});

	it("a layer whose normals hold a NaN puts them in _VIEW_NORMAL, and reads NaN back at the same places", async function () {
		var l = { name : 'm', kind : 'mesh', color : '#ff0000', visible : true, positions : [0, 0, 0, 1, 0, 0, 0, 1, 0], indices : [0, 1, 2], normals : [0, 0, 1, NaN, 0, 1, 0, Infinity, 1] };
		var v = { title : 't', kind : 'mesh', layers : [l], items : [], facts : [] };
		var scene = await roundTrip(v, 'NaN normals');
		var prim = scene.gltf.meshes[0].primitives[0];
		should(prim.attributes.NORMAL).be.undefined();
		prim.attributes._VIEW_NORMAL.should.be.a.Number();
		var n = lib.ViewScene.read(scene).layers[0].nrm;
		same(n, [0, 0, 1, NaN, 0, 1, 0, NaN, 1]);
	});

	it("a layer with no vertices is a node with no mesh and reads back empty; a scene with no layer is valid glTF with no buffer", async function () {
		var e = { name : 'empty', kind : 'lines', color : '#00ff00', visible : false, positions : [], indices : [] };
		var p = { name : 'none', kind : 'points', color : '#00ff00', visible : true, positions : [] };
		var scene = await roundTrip({ title : 'empty', kind : 'curve', layers : [e, p], items : [], facts : [['a', 'b']] }, 'empty layers');
		scene.gltf.nodes[1].name.should.equal('empty'); should(scene.gltf.nodes[1].mesh).be.undefined();
		should(scene.gltf.meshes).be.undefined(); scene.buffers.length.should.equal(0);
		var back = lib.ViewScene.read(scene);
		back.layers[0].pos.should.be.instanceof(Float32Array); back.layers[0].pos.length.should.equal(0);
		back.layers[0].idx.should.be.instanceof(Uint32Array); back.layers[0].idx.length.should.equal(0);
		should(back.layers[1].idx).be.null();
		// no layer at all: no children under the model frame
		var none = await roundTrip({ title : 'nothing', kind : 'mesh', layers : [], items : [], facts : [] }, 'no layer');
		should(none.gltf.nodes[0].children).be.undefined(); none.buffers.length.should.equal(0);
	});

	it("normals within VIEW_NORMAL_LENGTH_TOL of unit length are NORMAL, and ones a little beyond it are _VIEW_NORMAL, never a validator error", async function () {
		var tol = lib.VIEW_NORMAL_LENGTH_TOL;
		tol.should.equal(5e-4);
		var layer = function (len) {
			return { name : 'm', kind : 'mesh', color : '#336699', visible : true, positions : [0, 0, 0, 1, 0, 0, 0, 1, 0], indices : [0, 1, 2], normals : [0, 0, len, 0, 0, len, 0, 0, len] };
		};
		var attr = async function (len, label) {
			var scene = await roundTrip({ title : label, kind : 'mesh', layers : [layer(len)], items : [], facts : [] }, label);
			return Object.keys(scene.gltf.meshes[0].primitives[0].attributes);
		};
		(await attr(1 + 0.9 * tol, 'just inside')).should.containEql('NORMAL');
		(await attr(1 - 0.9 * tol, 'just inside, short')).should.containEql('NORMAL');
		(await attr(1 + 1.1 * tol, 'just beyond')).should.containEql('_VIEW_NORMAL').and.not.containEql('NORMAL');
		(await attr(1 - 1.1 * tol, 'just beyond, short')).should.containEql('_VIEW_NORMAL').and.not.containEql('NORMAL');
		(await attr(0, 'zero normals')).should.containEql('_VIEW_NORMAL');
	});

	it("a layer with NaN normals and no field names the no-data marker in its primitive's extras, as a layer with fields does", async function () {
		var l = { name : 'n', kind : 'mesh', color : '#ff0000', visible : true, positions : [0, 0, 0, 1, 0, 0, 0, 1, 0], indices : [0, 1, 2], normals : [0, 0, 1, NaN, 0, 1, 0, 0, 1] };
		var scene = await roundTrip({ title : 't', kind : 'mesh', layers : [l], items : [], facts : [] }, 'NaN normals, no field');
		var prim = scene.gltf.meshes[0].primitives[0];
		should(prim.extras && prim.extras['nurbs-ts'] && prim.extras['nurbs-ts'].noData).equal(NO_DATA);
		// the marker sits in the bytes where the NaN was, and nowhere else
		var a = lib.Scenes.array(scene, prim.attributes._VIEW_NORMAL);
		same(Array.from(a).map(function (x, i) { return x == NO_DATA ? i : -1; }).filter(function (i) { return i >= 0; }), [3]);
	});

	it("refuses a finite field value or _VIEW_NORMAL number equal to the no-data marker, naming the layer and the value, rather than read it back as NaN", function () {
		var layer = function () { return { name : 'f', kind : 'mesh', color : '#336699', visible : true, positions : [0, 0, 0, 1, 0, 0, 0, 1, 0], indices : [0, 1, 2] }; };
		var of = function (l) { return function () { lib.ViewScene.of({ title : 't', kind : 'mesh', layers : [l], items : [], facts : [] }); }; };
		var l = layer(); l.fields = { k : { values : [1, NO_DATA, 2], unit : '1/mm', symmetric : false } };
		of(l).should.throw(/layer 0 "f": field "k" value 1 is -3\.4028234663852886e\+38, the marker of no data/);
		// a double that float32 rounds to the marker is the marker once written
		l.fields.k.values[1] = NO_DATA * (1 + 1e-9);
		of(l).should.throw(/field "k" value 1 is .*the marker of no data/);
		var n = layer(); n.normals = [0, 0, 2, NO_DATA, 0, 1, 0, 0, 1];
		of(n).should.throw(/layer 0 "f": normals\[3\] is -3\.4028234663852886e\+38, the marker of no data/);
		// the float32 just above the marker is kept, exactly
		var above = fround(NO_DATA * (1 - Math.pow(2, -23))), ok = layer(); ok.fields = { k : { values : [1, above, NaN], unit : '', symmetric : true } };
		var back = lib.ViewScene.read(lib.ViewScene.of({ title : 't', kind : 'mesh', layers : [ok], items : [], facts : [] }));
		same(back.layers[0].fields.k.values, [1, above, NaN]);
	});

	it("a view merged first with a part after it reads back as the view, and the part as a part", function () {
		var l = { name : 'm', kind : 'mesh', color : '#ff0000', visible : true, positions : [0, 0, 0, 1, 0, 0, 0, 1, 0], indices : [0, 1, 2], normals : [0, 0, 1, 0, 0, 1, 0, 0, 1] };
		var o = { name : 'o', kind : 'lines', color : '#00ff00', visible : true, positions : [0, 0, 0, 1, 1, 1], indices : [0, 1] };
		var v = { title : 'with a part', kind : 'brep', layers : [l], items : [{ label : 'one', type : 'face', facts : [], overlay : [o] }], facts : [['k', 'v']] };
		var nothing = { pos : new Float32Array(0), idx : new Uint32Array(0) };
		var part = lib.Scenes.part({ id : 'p', mesh : { pos : Float32Array.from([0, 0, 0, 5, 0, 0, 0, 5, 0]), idx : Uint32Array.from([0, 1, 2]), face : Uint32Array.from([0]), names : ['top'], normal : new Float32Array(9) }, edges : nothing, seams : nothing, looks : [] });
		var merged = lib.Scenes.merge([lib.ViewScene.of(v), part]);
		checkView(lib.ViewScene.read(merged), v, 'merged');
		var glb = lib.Scenes.toGlb(merged);
		checkView(lib.ViewScene.read(lib.Scenes.fromGlb(glb)), v, 'merged, from .glb');
		var parts = lib.Scenes.parts(merged);
		parts.length.should.equal(1); parts[0].id.should.equal('p'); parts[0].names.should.eql(['top']);
		// a node under the frame that is neither a layer nor a part is still refused
		var broken = lib.Scenes.merge([lib.ViewScene.of(v), part]); delete broken.gltf.nodes[1].extras;
		(function () { lib.ViewScene.read(broken); }).should.throw(/node 1 holds no layer/);
	});

	it("refuses what no viewer could draw, naming the layer", function () {
		var base = function () { return { name : 'bad', kind : 'mesh', color : '#336699', visible : true, positions : [0, 0, 0, 1, 0, 0, 0, 1, 0], indices : [0, 1, 2] }; };
		var of = function (edit) { var l = base(); edit(l); return function () { lib.ViewScene.of({ title : 't', kind : 'mesh', layers : [l], items : [], facts : [] }); }; };
		of(function (l) { l.positions[4] = NaN; }).should.throw(/layer 0 "bad".*positions\[4\]/);
		of(function (l) { l.positions.push(1); }).should.throw(/three per vertex/);
		of(function (l) { l.indices = [0, 1, 3]; }).should.throw(/indices\[2\]/);
		of(function (l) { l.indices = [0, 1]; }).should.throw(/3 per triangle/);
		of(function (l) { l.indices = [0, 1, 1.5]; }).should.throw(/indices\[2\]/);
		of(function (l) { l.normals = [0, 0, 1]; }).should.throw(/normal numbers for 3 vertices/);
		of(function (l) { l.fields = { a : { values : [1, 2], unit : '', symmetric : false } }; }).should.throw(/field "a" has 2 values/);
		of(function (l) { l.pick = [0.5]; }).should.throw(/pick\[0\]/);
		of(function (l) { l.pick = [1 << 24]; }).should.throw(/pick\[0\]/);
		of(function (l) { l.kind = 'blob'; }).should.throw(/kind "blob"/);
		// reading a scene that is not a view
		var scene = lib.Scenes.part({ id : 'x', mesh : { pos : new Float32Array(9), idx : new Uint32Array([0, 1, 2]), face : new Uint32Array([0]), names : ['a'], normal : new Float32Array(9) }, edges : { pos : new Float32Array(0), idx : new Uint32Array(0) }, seams : { pos : new Float32Array(0), idx : new Uint32Array(0) }, looks : [] });
		(function () { lib.ViewScene.read(scene); }).should.throw(/holds no view/);
		var v = lib.ViewScene.of({ title : 't', kind : 'mesh', layers : [], items : [], facts : [] });
		v.gltf.asset.extras['nurbs-ts'].version = lib.SCENE_VERSION + 1;
		(function () { lib.ViewScene.read(v); }).should.throw(/version/);
	});

	describe("Every field of a View has its place in the scene and comes back from ViewScene.read", function () {
		// a hand-made View: every field of View, of ViewLayer in each kind with every optional field, and of ViewItem (overlay included), each to a value of its own
		var layer = function (kind, name, color, n) {
			var nv = 4, positions = [], normals = [], i;
			for (i = 0; i < nv; i++) { positions.push(n + i * 1.25, n - i * 0.5 + 0.1, (i % 2) * 2.5 + n / 8); normals.push(0, 0, 1); }
			var per = kind == 'lines' ? 2 : kind == 'mesh' ? 3 : 1;
			var indices = kind == 'mesh' ? [0, 1, 2, 0, 2, 3] : kind == 'lines' ? [0, 1, 2, 3, 1, 2] : [3, 1, 0];
			return { name : name, kind : kind, color : color, visible : n % 2 == 0, positions : positions, indices : indices, normals : normals,
				pick : indices.slice(0, indices.length / per).map(function (_, k) { return (k + n) % 5; }),
				fields : { 'speed (m/s)' : { values : [n, -n / 4, NaN, 0.5 * n].slice(0, nv), unit : 'm/s', symmetric : true }, height : { values : [1, 2, 3.5, Infinity].slice(0, nv), unit : 'mm', symmetric : false } },
				itemColors : n % 3 == 0, dashed : n % 2 == 1 };
		};
		var handMade = function () {
			var lines = layer('lines', 'a line', '#0a141e', 3);
			lines.normals = [0, 0, 2, 0, 0, 2, 0, 0, 2, 0, 0, 2]; // not unit length: _VIEW_NORMAL
			return {
				title : 'a view', kind : 'brep',
				layers : [layer('points', 'some points', '#102030', 2), lines, layer('mesh', 'a mesh', '#fa8072', 6)],
				items : [
					{ label : 'face 0', type : 'plane', facts : [['Area', '12 mm2'], ['Loops', '1']], overlay : [layer('lines', 'net of 0', '#112233', 5), layer('points', 'poles of 0', '#445566', 7)] },
					{ label : 'face 1', type : 'cylinder', facts : [['Radius', '3']], overlay : [layer('mesh', 'patch of 1', '#778899', 9)] },
					{ label : 'face 2', type : 'sphere', facts : [], overlay : [] }
				],
				facts : [['Faces', '3'], ['Solid', 'yes']]
			};
		};
		var kindOf = { 0 : 'points', 1 : 'lines', 4 : 'mesh' };
		var ours = function (o) { return o.extras['nurbs-ts']; };
		// the glTF value of a view's numbers: float32, a non-finite one as the no-data value
		var stored = function (a) { return a.map(function (x) { return Number.isFinite(fround(x)) ? fround(x) : NO_DATA; }); };
		// each row: where the field is in the glTF (at), what it must hold (want), and what ViewScene.read gives (back, against the view's own value)
		var arr = function (c, i) { return Array.from(lib.Scenes.array(c.scene, i)); };
		var layerRows = {
			'ViewLayer.name' : { at : function (c) { return c.node.name; }, want : function (l) { return l.name; }, back : function (r, l) { return [r.name, l.name]; } },
			'ViewLayer.kind' : { at : function (c) { return [kindOf[c.prim.mode], ours(c.node).layer.kind]; }, want : function (l) { return [l.kind, l.kind]; }, back : function (r, l) { return [r.kind, l.kind]; } },
			'ViewLayer.color' : { at : function (c) { return [ours(c.node).layer.color, plain(c.scene.gltf.materials[c.prim.material].pbrMetallicRoughness.baseColorFactor)]; },
				want : function (l) { return [l.color, plain(lib.Scenes.linearColor(l.color).concat([1]))]; }, back : function (r, l) { return [r.color, l.color]; } },
			'ViewLayer.visible' : { at : function (c) { return ours(c.node).layer.visible; }, want : function (l) { return l.visible; }, back : function (r, l) { return [r.visible, l.visible]; } },
			'ViewLayer.dashed' : { at : function (c) { return ours(c.node).layer.dashed; }, want : function (l) { return l.dashed; }, back : function (r, l) { return [r.dashed, l.dashed]; } },
			'ViewLayer.itemColors' : { at : function (c) { return ours(c.node).layer.itemColors; }, want : function (l) { return l.itemColors; }, back : function (r, l) { return [r.itemColors, l.itemColors]; } },
			'ViewLayer.positions' : { at : function (c) { return arr(c, c.prim.attributes.POSITION); }, want : function (l) { return l.positions.map(fround); }, back : function (r, l) { return [r.pos, l.positions.map(fround)]; } },
			'ViewLayer.indices' : { at : function (c) { return arr(c, c.prim.indices); }, want : function (l) { return l.indices; }, back : function (r, l) { return [r.idx, l.indices]; } },
			'ViewLayer.normals' : { at : function (c) { return arr(c, c.prim.attributes.NORMAL != null ? c.prim.attributes.NORMAL : c.prim.attributes._VIEW_NORMAL); }, want : function (l) { return stored(l.normals); }, back : function (r, l) { return [r.nrm, l.normals.map(fround)]; } },
			'ViewLayer.pick' : { at : function (c) { return arr(c, ours(c.prim).pick); }, want : function (l) { return l.pick; }, back : function (r, l) { return [r.pick, l.pick]; } },
			// the names of the fields, in order, each with its `_FIELD_n` attribute (a field's own keys are placed by the rows below)
			'ViewLayer.fields' : { at : function (c) { return ours(c.prim).fields.map(function (f, k) { return [f.name, c.prim.attributes['_FIELD_' + k] != null]; }); },
				want : function (l) { return Object.keys(l.fields).map(function (n) { return [n, true]; }); }, back : function (r, l) { return [Object.keys(r.fields), Object.keys(l.fields)]; } }
		};
		var fieldRows = {
			'ViewLayerField.values' : { at : function (c, k) { return arr(c, c.prim.attributes['_FIELD_' + k]); }, want : function (f) { return stored(f.values); }, back : function (r, f, name) { return [r.fields[name].values, f.values.map(function (x) { return Number.isFinite(x) ? fround(x) : NaN; })]; } },
			'ViewLayerField.unit' : { at : function (c, k) { return ours(c.prim).fields[k].unit; }, want : function (f) { return f.unit; }, back : function (r, f, name) { return [r.fields[name].unit, f.unit]; } },
			'ViewLayerField.symmetric' : { at : function (c, k) { return ours(c.prim).fields[k].symmetric; }, want : function (f) { return f.symmetric; }, back : function (r, f, name) { return [r.fields[name].symmetric, f.symmetric]; } }
		};
		var viewRows = {
			'View.title' : function (x, v) { return [x.title, v.title]; },
			'View.kind' : function (x, v) { return [x.kind, v.kind]; },
			'View.facts' : function (x, v) { return [x.facts, v.facts]; },
			// the layers: the nodes under the model frame, in the view's order, named for the layers
			'View.layers' : function (x, v, s) { return [s.gltf.nodes[0].children.map(function (n) { return s.gltf.nodes[n].name; }), v.layers.map(function (l) { return l.name; })]; },
			'View.items' : function (x, v) { return [x.items.map(function (i) { return i.label; }), v.items.map(function (i) { return i.label; })]; }
		};
		var itemRows = {
			'ViewItem.label' : function (x, it, i) { return [x.items[i].label, it.label]; },
			'ViewItem.type' : function (x, it, i) { return [x.items[i].type, it.type]; },
			'ViewItem.facts' : function (x, it, i) { return [x.items[i].facts, it.facts]; },
			// the overlay: the nodes the item names, one per overlay layer, named for them
			'ViewItem.overlay' : function (x, it, i, s) { return [x.items[i].overlay.map(function (n) { return s.gltf.nodes[n].name; }), it.overlay.map(function (l) { return l.name; })]; }
		};
		var backRows = {
			'View.title' : function (b, v) { return [b.title, v.title]; }, 'View.kind' : function (b, v) { return [b.kind, v.kind]; }, 'View.facts' : function (b, v) { return [b.facts, v.facts]; },
			'View.layers' : function (b, v) { return [b.layers.map(function (l) { return l.name; }), v.layers.map(function (l) { return l.name; })]; },
			'View.items' : function (b, v) { return [b.items.map(function (i) { return i.label; }), v.items.map(function (i) { return i.label; })]; },
			'ViewItem.label' : function (b, it, i) { return [b.items[i].label, it.label]; }, 'ViewItem.type' : function (b, it, i) { return [b.items[i].type, it.type]; },
			'ViewItem.facts' : function (b, it, i) { return [b.items[i].facts, it.facts]; },
			'ViewItem.overlay' : function (b, it, i) { return [b.items[i].overlay.map(function (l) { return l.name; }), it.overlay.map(function (l) { return l.name; })]; }
		};
		var rowsOf = function () { return Object.keys(layerRows).concat(Object.keys(fieldRows), Object.keys(viewRows), Object.keys(itemRows)); };
		// every key at every level of a view that has no row in the table
		var unplaced = function (v) {
			var missing = [], rows = rowsOf();
			var check = function (obj, level) { Object.keys(obj).forEach(function (k) { if (rows.indexOf(level + '.' + k) < 0) missing.push(level + '.' + k); }); };
			var layer = function (l) { check(l, 'ViewLayer'); Object.keys(l.fields || {}).forEach(function (n) { check(l.fields[n], 'ViewLayerField'); }); };
			check(v, 'View'); v.layers.forEach(layer);
			v.items.forEach(function (it) { check(it, 'ViewItem'); it.overlay.forEach(layer); });
			return missing;
		};

		it("a table places each field in the glTF and in what read gives back; a field the table does not place fails the test", function () {
			var v = handMade(), scene = lib.ViewScene.of(v), back = lib.ViewScene.read(scene), g = scene.gltf, x = g.scenes[0].extras['nurbs-ts'];
			unplaced(v).should.eql([], "a field of View has no place in the table: add one");
			// the guard works: a key of every level that the table does not know is named
			var odd = handMade(); odd.extra = 1; odd.layers[0].extra = 2; odd.items[0].extra = 3; odd.items[0].overlay[0].extra = 4; odd.layers[1].fields['speed (m/s)'].extra = 5;
			unplaced(odd).sort().should.eql(['View.extra', 'ViewItem.extra', 'ViewLayer.extra', 'ViewLayer.extra', 'ViewLayerField.extra']);
			// every row's key is a key of the hand-made view (the table holds no field that does not exist)
			var used = {};
			var layerCheck = function (l, n, backLayer, where) {
				var node = g.nodes[n], prim = g.meshes[node.mesh].primitives[0], c = { scene : scene, node : node, prim : prim };
				Object.keys(l).forEach(function (k) {
					var row = layerRows['ViewLayer.' + k]; used['ViewLayer.' + k] = true;
					same(row.at(c), row.want(l), where + ' ' + k + ' in the glTF');
					var b = row.back(backLayer, l); same(b[0], b[1], where + ' ' + k + ' read back');
				});
				Object.keys(l.fields).forEach(function (name, k) {
					Object.keys(l.fields[name]).forEach(function (fk) {
						var row = fieldRows['ViewLayerField.' + fk]; used['ViewLayerField.' + fk] = true;
						same(row.at(c, k), row.want(l.fields[name]), where + ' field ' + name + ' ' + fk + ' in the glTF');
						var b = row.back(backLayer, l.fields[name], name); same(b[0], b[1], where + ' field ' + name + ' ' + fk + ' read back');
					});
				});
			};
			Object.keys(v).forEach(function (k) {
				used['View.' + k] = true;
				var at = viewRows['View.' + k](x, v, scene); same(at[0], at[1], 'View.' + k + ' in the glTF');
				var b = backRows['View.' + k](back, v); same(b[0], b[1], 'View.' + k + ' read back');
			});
			var top = g.nodes[0].children;
			top.length.should.equal(3);
			v.layers.forEach(function (l, i) { layerCheck(l, top[i], back.layers[i], 'layer ' + l.name); });
			v.items.forEach(function (it, i) {
				Object.keys(it).forEach(function (k) {
					used['ViewItem.' + k] = true;
					var at = itemRows['ViewItem.' + k](x, it, i, scene); same(at[0], at[1], 'ViewItem.' + k + ' in the glTF');
					var b = backRows['ViewItem.' + k](back, it, i); same(b[0], b[1], 'ViewItem.' + k + ' read back');
				});
				it.overlay.forEach(function (l, j) { layerCheck(l, x.items[i].overlay[j], back.items[i].overlay[j], 'item ' + i + ' overlay ' + l.name); });
			});
			// the overlay nodes are outside the scene's tree, and the normals of the 'a line' layer are not unit length
			x.items[0].overlay.forEach(function (n) { top.indexOf(n).should.equal(-1); });
			should(g.meshes[g.nodes[top[1]].mesh].primitives[0].attributes.NORMAL).be.undefined();
			should(g.meshes[g.nodes[top[0]].mesh].primitives[0].attributes.NORMAL).be.a.Number();
			// every row of the table was exercised by the hand-made view
			rowsOf().filter(function (k) { return !used[k]; }).should.eql([], "a row of the table is not used by the hand-made view");
			// a field's value that is NaN or Infinity is the no-data value in the glTF, and NaN back
			var f0 = g.meshes[g.nodes[top[0]].mesh].primitives[0], speed = Array.from(lib.Scenes.array(scene, f0.attributes._FIELD_0));
			speed[2].should.equal(NO_DATA);
			ours(f0).noData.should.equal(NO_DATA);
			Number.isNaN(back.layers[0].fields['speed (m/s)'].values[2]).should.equal(true);
			Number.isNaN(back.layers[0].fields.height.values[3]).should.equal(true);
		});

		it("the hand-made view is valid glTF and survives .glb and .gltf plus .bin", async function () {
			var v = handMade();
			var scene = await roundTrip(v, 'hand-made view');
			var json = lib.Scenes.toGltf(scene, 'view.bin');
			checkView(lib.ViewScene.read(lib.Scenes.fromGltf(json.json, json.bin)), v, 'hand-made view from .gltf');
		});
	});
});
