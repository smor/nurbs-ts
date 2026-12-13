var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');

// The scenes the engine keeps (src/engine/KeptScenes.ts, #194, the owner's decision of 2026-12-12): an edit does not build
// again the scene of an output it left unchanged. A kept scene must be the bytes a scene built from scratch would be,
// whatever was sent before (each reply here is handed over as a page gets it: structuredClone with its transfer list,
// which detaches the buffers sent), and any change of what a scene is built from must build a new one.

// two outputs that share nothing: A, a box of width w with a material; B, a cylinder moved aside
var DOC = function (edit) {
	var d = {
		version : 2,
		nodes : {
			w : { type : 'number', in : { value : 30 } },
			a : { type : 'primitive/box', in : { width : 'w', depth : 20, height : 10 } },
			ua : { type : 'look/material', in : { of : '@a', color : '#aa3333', roughness : 0.5, metalness : 0, clearcoat : 0, grain : 0 } },
			b : { type : 'primitive/cylinder', in : { radius : 12, height : 25 } },
			bm : { type : 'transform/move', in : { of : '@b', x : 60 } }
		},
		outputs : { A : '@ua', B : '@bm' }
	};
	if (edit) edit(d);
	return d;
};

// a scene as bytes: its glTF JSON and every buffer
var bytesOf = function (scene) {
	return Buffer.concat([Buffer.from(JSON.stringify(scene.gltf), 'utf8')].concat(scene.buffers.map(function (b) { return Buffer.from(b); })));
};

// The scenes of an output built from scratch, in a graph of their own, as the engine built them before it kept scenes:
// the first request takes the edges and seams, then the analysis mesh, then the view mesh, which builds the exact shell
// and can move the result's surfaces (#220); a later request takes all three again on the moved surfaces
var scratch = function (doc, output) {
	var g = new lib.Graph(), r = g.evaluate(doc, { output : output }), lines = lib.Parts.lines(r);
	var first = lib.Parts.of(output, r, lib.Meshes.analysis(r), lines).scene;
	var v = lib.Meshes.view(g, r), view = v == null ? null : lib.Parts.of(output, r, v, lines).scene;
	var again = lib.Parts.lines(r);
	var after = lib.Parts.of(output, r, lib.Meshes.analysis(r), again).scene;
	var v2 = lib.Meshes.view(g, r), viewAfter = v2 == null ? null : lib.Parts.of(output, r, v2, again).scene;
	return { first : bytesOf(first), view : view == null ? null : bytesOf(view), after : bytesOf(after), viewAfter : viewAfter == null ? null : bytesOf(viewAfter) };
};

// an engine driven through `handle` with a send that hands each reply over as a port does (the transferred buffers are
// detached on the engine's side), and that counts the scenes Parts.of builds, by output name
var rig = function () {
	var engine = new lib.Engine(), replies = [], built = [], real = lib.Parts.of;
	var send = function (reply, transfer) { replies.push(structuredClone(reply, { transfer : transfer })); };
	return {
		engine : engine,
		run : async function (request) {
			replies.length = 0; built.length = 0;
			lib.Parts.of = function (id) { built.push(id); return real.apply(lib.Parts, arguments); };
			try { await engine.handle(Object.assign({ kind : 'evaluate', view : 'v' }, request), send); }
			finally { lib.Parts.of = real; }
			return { replies : replies.slice(), built : built.slice() };
		},
		kept : function () { return engine.kept.get(send).get('v').size(); }
	};
};

var partsOf = function (replies, name) {
	var a = replies.filter(function (r) { return r.kind == 'part' && r.part == name && !r.refine; });
	var v = replies.filter(function (r) { return r.kind == 'part' && r.part == name && r.refine; });
	return { analysis : a.length == 1 ? bytesOf(a[0].scene) : null, view : v.length == 1 ? bytesOf(v[0].scene) : null };
};

var same = function (got, want, what) { Buffer.compare(got, want).should.equal(0, what + ': byte for byte'); };

describe("the engine's kept scenes (src/engine/KeptScenes.ts)", function () {
	this.timeout(budget(120000));

	it("an output an edit leaves unchanged is not built again, and its kept scene is the scene built from scratch, byte for byte (#194)", async function () {
		var t = rig(), d1 = DOC(), d2 = DOC(function (d) { d.nodes.w.in.value = 34; }), d3 = DOC(function (d) { d.nodes.w.in.value = 38; });
		var s1 = await t.run({ seq : 1, doc : d1, shelf : true });
		s1.built.sort().should.eql(['A', 'A', 'B', 'B'], 'the first time, every scene is built');
		// two edits of w: A changes each time, B never
		var s2 = await t.run({ seq : 2, doc : d2, shelf : true });
		var s3 = await t.run({ seq : 3, doc : d3, shelf : true });
		s2.built.should.not.containEql('B');
		s3.built.should.eql(['A', 'A'], 'only the output the edit changed');
		var b = scratch(d3, 'B');
		[s1, s2, s3].forEach(function (s, i) {
			var p = partsOf(s.replies, 'B');
			same(p.analysis, i == 0 ? b.first : b.after, 'B analysis, request ' + (i + 1));
			same(p.view, i == 0 ? b.view : b.viewAfter, 'B view, request ' + (i + 1));
		});
		var a = scratch(d3, 'A'), p3 = partsOf(s3.replies, 'A');
		same(p3.analysis, a.first, 'A analysis after the edit');
		same(p3.view, a.view, 'A view after the edit');
		// the same through one-output requests, which answer with result and refine replies
		var o = await t.run({ seq : 4, doc : d3, output : 'B' });
		o.built.should.eql([], 'B from what is kept');
		same(bytesOf(o.replies[0].scene), b.after, 'B result');
		same(bytesOf(o.replies[1].scene), b.viewAfter, 'B refine');
		should(o.replies[1].deviation).equal(s3.replies.filter(function (r) { return r.part == 'B' && r.refine; })[0].deviation, 'the kept deviation');
	});

	it("keeps a scene the exact shell changed as the engine sends it: wall-bracket's analysis mesh after its view mesh (#220), the same as from scratch", async function () {
		var file = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'editor/samples/wall-bracket.graph.json'), 'utf8'));
		var t = rig(), want = scratch(file, 'bracket');
		Buffer.compare(want.first, want.after).should.not.equal(0, 'the shell changes this analysis mesh');
		var r1 = await t.run({ seq : 1, doc : file, output : 'bracket' });
		var r2 = await t.run({ seq : 2, doc : file, output : 'bracket' });
		var r3 = await t.run({ seq : 3, doc : file, output : 'bracket' });
		same(bytesOf(r1.replies[0].scene), want.first, 'first result');
		same(bytesOf(r2.replies[0].scene), want.after, 'second result: built again on the moved surfaces');
		same(bytesOf(r3.replies[0].scene), want.after, 'third result: kept');
		r1.built.should.eql(['bracket', 'bracket']);
		r2.built.should.eql(['bracket', 'bracket'], 'both built again on the moved surfaces');
		r3.built.should.eql([], 'both kept');
		same(bytesOf(r1.replies[1].scene), want.view, 'refine 1');
		same(bytesOf(r2.replies[1].scene), want.viewAfter, 'refine 2');
		same(bytesOf(r3.replies[1].scene), want.viewAfter, 'refine 3');
	});

	it("builds a new scene when what it is built from changes: a parameter, an upstream node, the looks, the output's name, two names swapped; and lets a removed output go", async function () {
		var t = rig();
		await t.run({ seq : 1, doc : DOC(), shelf : true });
		await t.run({ seq : 2, doc : DOC(), shelf : true });
		var check = async function (seq, doc, changed, what) {
			var s = await t.run({ seq : seq, doc : doc, shelf : true });
			s.built.slice().sort().should.eql(changed.concat(changed).sort(), what + ': the scenes built');
			changed.forEach(function (name) {
				var want = scratch(doc, name), p = partsOf(s.replies, name);
				same(p.analysis, want.first, what + ': ' + name + ' analysis');
				same(p.view, want.view, what + ': ' + name + ' view');
			});
			return s;
		};
		// a number node A reads
		await check(3, DOC(function (d) { d.nodes.w.in.value = 31; }), ['A'], 'a parameter');
		// an input of the node B is moved from
		await check(4, DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; }), ['B'], 'an upstream node');
		// A's material: the solid is the graph's cached result, the scene's looks are new
		var before = await t.run({ seq : 5, doc : DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; }), shelf : true });
		before.built.should.eql([]);
		var looked = await check(6, DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#33aa33'; }), ['A'], 'the looks');
		Buffer.compare(partsOf(looked.replies, 'A').analysis, partsOf(before.replies, 'A').analysis).should.not.equal(0, 'another material');
		// B renamed C: the same node, a part of another name
		var renamed = DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#33aa33'; d.outputs = { A : '@ua', C : '@bm' }; });
		await check(7, renamed, ['C'], 'the name');
		var c = await t.run({ seq : 8, doc : renamed, output : 'C' });
		c.built.should.eql([], 'C from what is kept');
		lib.Scenes.parts(c.replies[0].scene)[0].id.should.equal('C');
		// C removed: its scenes are let go at once, and built again when it comes back
		var full = t.kept();
		full.outputs.should.equal(2);
		var gone = DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#33aa33'; d.outputs = { A : '@ua' }; });
		(await t.run({ seq : 9, doc : gone, shelf : true })).built.should.eql([]);
		var left = t.kept();
		left.outputs.should.equal(1);
		left.bytes.should.be.below(full.bytes, 'the removed output\'s buffers are let go');
		await check(10, renamed, ['C'], 'the output back');
		// the two names swapped: each name now finds the other node's result, and neither takes its old scenes
		var swapped = DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#33aa33'; d.outputs = { A : '@bm', C : '@ua' }; });
		await check(11, swapped, ['A', 'C'], 'the names swapped');
		t.kept().outputs.should.equal(2);
	});

	it("builds a new scene when only a lattice's own values change, though the solid it fills is kept: the bytes of a fresh build, not the last scene (#194, issuecomment-7672570447) @slow", async function () {
		this.timeout(budget(240000));
		// a rounded box filled with a gyroid lattice (test/testImplicit.cjs); a model document, which the engine takes as it is
		var LAT = function (lattice) {
			return { version : 1, parameters : { w : 1.5 }, features : {
				body : { type : 'box', min : [0, 0, 0], max : [40, 28, 20] },
				r : { type : 'round', of : 'body', rules : [{ edges : '*', radius : 4 }] },
				lat : Object.assign({ type : 'lattice', of : 'r', pattern : 'gyroid', cell : 10, wall : 'w', skin : 1.6, blend : 1, size : 0.7, open : ['body.+z'] }, lattice) },
				output : 'lat', machine : 'sla' };
		};
		// the scenes a fresh graph builds: the result reply's, of the analysis mesh (the solid the lattice fills), and the
		// refine reply's, of the view mesh, which for a lattice is the lattice's own mesh (Graph.exportMesh)
		var fresh = function (doc) {
			var g = new lib.Graph(), r = g.evaluate(doc, {}), lines = lib.Parts.lines(r);
			return { analysis : bytesOf(lib.Parts.of(r.output, r, lib.Meshes.analysis(r), lines).scene), view : bytesOf(lib.Parts.of(r.output, r, lib.Meshes.view(g, r), lines).scene) };
		};
		var d1 = LAT({}), d2 = LAT({ grade : { axis : 'z', to : 2.4 } });
		var t = rig();
		var r1 = await t.run({ seq : 1, doc : d1 });
		var r2 = await t.run({ seq : 2, doc : d2 });
		var of = function (r, kind) { var x = r.replies.filter(function (y) { return y.kind == kind; }); x.length.should.equal(1, kind); return bytesOf(x[0].scene); };
		var res2 = r2.replies.filter(function (x) { return x.kind == 'result'; })[0];
		// the solid it fills was kept: only the lattice was built again (the model's own report)
		res2.nodes.r.should.equal('cached');
		res2.nodes.lat.should.equal('built');
		var f1 = fresh(d1), f2 = fresh(d2);
		Buffer.compare(f1.view, f2.view).should.not.equal(0, 'the grade changes the lattice');
		Buffer.compare(of(r2, 'refine'), of(r1, 'refine')).should.not.equal(0, 'the graded lattice is not the last scene sent');
		same(of(r2, 'refine'), f2.view, 'the graded lattice: a fresh build');
		same(of(r1, 'refine'), f1.view, 'the first lattice: a fresh build');
		// the result reply's scene (the analysis mesh of the solid it fills) is a fresh build's, before the edit and after
		same(of(r1, 'result'), f1.analysis, 'the first result');
		same(of(r2, 'result'), f2.analysis, 'the result after the edit');
		r2.built.should.eql(['lat', 'lat'], 'both its scenes built again');
	});
});
