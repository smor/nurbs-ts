var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var editorSplit = require('./support/editorSplit.cjs');
var hash = require('./support/engineHash.cjs');

// The editor draws from the engine's glTF scene (#194, D-17, D-19, D-20): editor/geometry.ts `geometryOf` makes the
// three.js geometry straight from a scene part, with no split of its own. What it gives is checked against the editor's
// own split of the flat arrays as main drew them (test/support/editorSplit.cjs, the loop of editor/main.tsx at 8f7c34a;
// since ENGINE_PROTOCOL 2 the replies carry no flat arrays, so they are the packed mesh the scene was made from, built here
// and checked to be that mesh by test/support/engineHash.cjs `flatOf`):
// the same vertices, normals and per-vertex faces bit for bit, the same triangles with the same faces, the same box, and
// after editor/looks.ts `dress` the same index and the same groups. The editor files are bundled with esbuild against the
// built library, three from node_modules, as test/testEditorPreviews.cjs bundles previews.ts.

var root = path.join(__dirname, '..');
var E, THREE;
before(function () {
	var out = esbuild.buildSync({ stdin : { contents : 'export * from "./geometry.ts"; export { dress } from "./looks.ts"; export * as THREE from "three";', resolveDir : path.join(root, 'editor'), loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error', external : ['../src/index.js'] });
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, req);
	E = m.exports; THREE = E.THREE;
});

var doc = function (f) { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); };
var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
var FALLBACK = { color : '#8fa7bf', roughness : 0.45, metalness : 0.15 };

// the geometry the editor drew from a flat reply on main: editor/main.tsx toGeometry (8f7c34a), its arrays from editorSplit
var mainGeometry = async function (r) {
	var s = await editorSplit.split(r);
	var g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
	g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3));
	g.setIndex(new THREE.BufferAttribute(s.index, 1));
	g.computeBoundingBox();
	g.userData = { face : r.face, names : r.names, vface : s.vface, lit : -1 };
	return g;
};

// each triangle as its three positions and its face's name, sorted: the triangles as a multiset, whatever their order
var triangles = function (g) {
	var u = g.userData, idx = g.getIndex().array, p = g.getAttribute('position').array, out = [];
	for (var t = 0; t < idx.length / 3; t++) {
		var corners = [];
		for (var k = 0; k < 3; k++) { var v = idx[3 * t + k]; corners.push(v + ':' + p[3 * v] + ',' + p[3 * v + 1] + ',' + p[3 * v + 2]); }
		out.push(corners.join(' ') + ' | ' + u.names[u.face[t]]);
	}
	return out.sort();
};

// (`flat`: the packed mesh the reply's scene was made from, as the flat reply of main carried it; `looks`: what the editor
// dressed the flat mesh in on main; a refine reply has none, the editor kept the result's)
var compare = async function (r, flat, what, looks) {
	should.exist(r.scene, what + ': the reply has a scene');
	(r.pos === undefined).should.be.true(what + ': no flat mesh in the reply (ENGINE_PROTOCOL 2)');
	var part = lib.Scenes.parts(r.scene)[0], g = E.geometryOf(part), m = await mainGeometry(flat);
	// the drawn arrays, bit for bit (the views of the scene's buffer, not copies)
	g.getAttribute('position').array.should.equal(part.vertices.position);
	bytes(g.getAttribute('position').array).equals(bytes(m.getAttribute('position').array)).should.be.true(what + ': position');
	bytes(g.getAttribute('normal').array).equals(bytes(m.getAttribute('normal').array)).should.be.true(what + ': normal');
	bytes(g.userData.vface).equals(bytes(m.userData.vface)).should.be.true(what + ': the face of each vertex');
	g.getAttribute('color').count.should.equal(g.getAttribute('position').count);
	g.userData.names.should.eql(m.userData.names);
	g.userData.lit.should.equal(-1);
	// the same triangles, each on the same face (the scene groups them by material, so their order may differ)
	g.userData.face.length.should.equal(flat.face.length);
	triangles(g).should.eql(triangles(m), what + ': the triangles and their faces');
	g.boundingBox.min.toArray().should.eql(m.boundingBox.min.toArray());
	g.boundingBox.max.toArray().should.eql(m.boundingBox.max.toArray());
	// dressed in the looks (the scene's on one side, the reply's on the other), the same index and the same groups
	var plain = new THREE.MeshStandardMaterial();
	var mg = E.dress(g, part.looks, plain, FALLBACK), mm = E.dress(m, looks, plain, FALLBACK);
	(Array.isArray(mg)).should.equal(Array.isArray(mm), what + ': dressed in looks on both sides or on neither');
	bytes(g.getIndex().array).equals(bytes(m.getIndex().array)).should.be.true(what + ': the dressed index');
	g.groups.should.eql(m.groups, what + ': the groups');
	bytes(g.userData.face).equals(bytes(m.userData.face)).should.be.true(what + ': the dressed faces');
	return { triangles : flat.face.length, groups : g.groups.length };
};

// the result and the refine reply of one output, through the engine as the editor asks for them
var each = async function (d, output, what) {
	var replies = await lib.EngineClient.local().view('v').run({ doc : d, output : output });
	var result = replies.find(function (x) { return x.kind == 'result'; }), refine = replies.find(function (x) { return x.kind == 'refine'; });
	should.exist(result, what + ': a result'); result.ok.should.be.true(what + ': ' + result.error);
	should.exist(refine, what + ': a refine reply');
	var p = hash.packed(lib, d, output);
	return [await compare(result, hash.flatOf(lib, result, p), what + ' (result)', result.looks),
		await compare(refine, hash.flatOf(lib, refine, p), what + ' (refine)', result.looks)];
};

describe('the editor draws from the engine\'s glTF scene (#194, D-17, D-19, D-20)', function () {
	this.timeout(budget(120000));

	it('the vase: geometryOf gives the editor\'s split, bit for bit, and dress the same groups @slow', async function () {
		var got = await each(doc('editor/samples/art-nouveau-vase.graph.json'), undefined, 'vase');
		got[1].triangles.should.be.above(1000);
	});

	it('507/D-six-windows: the same, on a solid with holes', async function () {
		await each(doc('test/fixtures/507/D-six-windows.graph.json'), undefined, '507/D');
	});

	it('formats/cone-cut: the same, on a cut cone', async function () {
		await each(doc('test/fixtures/formats/cone-cut.graph.json'), undefined, 'cone-cut');
	});

	it('a vessel of the pottery sample with a material and painted bands: the same index and groups after dress @slow', async function () {
		var d = doc('editor/samples/ceramics/italy-by-period.graph.json');
		var got = await each(d, 'RBA_footed_cup', 'RBA_footed_cup');
		// dressed: one group per style (a material and the bands painted over it), on both sides
		got[0].groups.should.be.above(0);
		var replies = await lib.EngineClient.local().view('v').run({ doc : d, output : 'RBA_footed_cup' });
		var kinds = lib.Scenes.parts(replies.find(function (x) { return x.kind == 'result'; }).scene)[0].looks.map(function (l) { return l.kind; });
		kinds.should.containEql('material'); kinds.should.containEql('band');
	});

	it('two materials over a union, and a band over both: the scene\'s groups by material regroup by style as the page\'s split did', async function () {
		var d = { version : 2, nodes : {
			b : { type : 'primitive/box', in : { width : 30, depth : 30, height : 20 } },
			c : { type : 'primitive/cylinder', in : { radius : 8, height : 40 } },
			mb : { type : 'look/material', in : { of : '@b', color : '#aa3311', roughness : 0.5 } },
			mc : { type : 'look/material', in : { of : '@c', color : '#1133aa', metalness : 0.8 } },
			u : { type : 'boolean/union', in : { a : '@mb', b : '@mc' } },
			p : { type : 'look/band', in : { of : '@u', color : '#222222', from : 0.2, to : 0.4 } }
		}, outputs : { u : '@p' } };
		var replies = await lib.EngineClient.local().view('v').run({ doc : d });
		var result = replies.find(function (x) { return x.kind == 'result'; });
		result.ok.should.be.true(result.error);
		var part = lib.Scenes.parts(result.scene)[0];
		part.groups.length.should.be.above(1, 'two materials: the scene has a triangle group for each');
		var got = await compare(result, hash.flatOf(lib, result, hash.packed(lib, d)), 'union (result)', result.looks);
		got.groups.should.be.above(1);
	});

	it('a part with no triangles gives an empty geometry', function () {
		var g = E.geometryOf({ id : 'x', node : 1, transform : [], bounds : null, names : [], looks : [], vertices : { position : new Float32Array(0), normal : new Float32Array(0), face : new Float32Array(0) },
			index : new Uint32Array(0), groups : [], cornerNormals : null, edges : null, seams : null });
		g.getAttribute('position').count.should.equal(0);
		g.getIndex().count.should.equal(0);
		g.userData.face.length.should.equal(0);
	});

	it('light lights up the vertices of one face and puts them back', async function () {
		var replies = await lib.EngineClient.local().view('v').run({ doc : doc('test/fixtures/formats/cone-cut.graph.json') });
		var part = lib.Scenes.parts(replies.find(function (x) { return x.kind == 'result'; }).scene)[0], g = E.geometryOf(part);
		E.light(g, 0);
		var col = g.getAttribute('color'), lit = 0;
		for (var i = 0; i < col.count; i++) if (part.vertices.face[i] == 0) { lit++; col.getX(i).should.equal(1.25); } else col.getX(i).should.equal(1);
		lit.should.be.above(0);
		E.light(g, -1);
		for (var j = 0; j < col.count; j++) col.getX(j).should.equal(1);
	});
});
