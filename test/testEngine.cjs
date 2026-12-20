var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// The engine (src/engine): a typed message protocol over a port. Each fixture document's outputs go through EngineClient,
// Engine and Meshes, and the meshes that come back are compared, byte for byte, with test/fixtures/engine-meshes.json,
// the digests the editor's own code gave before the engine existed (test/support/engineHash.cjs says how they are made).
// The analysis mesh is built before the view mesh, as the editor's worker does. Until #220, building the view first changed
// the analysis mesh of wall-bracket#bracket, N-stacked-rings#solid and O-flush-walls#solid; test/testViewLeavesResult.cjs
// now checks on every key that it does not.

var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')); };

// the replies of one request to an engine, as they come out of Engine.handle (no port in between)
var talk = async function (engine, request) {
	var replies = [];
	await engine.handle(request, function (reply) { replies.push(reply); });
	return replies;
};
var kindsOf = function (replies) { return replies.map(function (r) { return r.kind; }); };

// a binary STL file read back: its triangle count, unit normals' lengths, corners, and the volume its facets enclose
// (float64 sums over the float32 corners, a.(b x c)/6 per facet)
var readStl = function (data) {
	var v = new DataView(data), n = v.getUint32(80, true), volume = 0, normals = [], corners = [];
	for (var i = 0; i < n; i++) {
		var o = 84 + 50 * i, f = [];
		for (var k = 0; k < 12; k++) f.push(v.getFloat32(o + 4 * k, true));
		normals.push(Math.hypot(f[0], f[1], f[2]));
		corners.push(f.slice(3, 6), f.slice(6, 9), f.slice(9, 12));
		var a = f.slice(3, 6), b = f.slice(6, 9), c = f.slice(9, 12);
		volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
	}
	return { triangles : n, volume : volume, normals : normals, corners : corners, header : Buffer.from(data, 0, 80).toString('utf8').replace(/\0+$/, '') };
};

// the print mesh of an output as the library gives it, and its result
var printOf = function (d, output, resolve) {
	var graph = new lib.Graph(), r = graph.evaluate(d, { output : output, resolve : resolve });
	return { r : r, mesh : graph.exportMesh(r, "print").mesh };
};

// components next to a fixture, read by path, as test/testFormats.cjs does
var resolveNextTo = function (file) {
	return function (use) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', path.dirname(file), use), 'utf8')); };
};

describe("engine (src/engine)", function () {
	this.timeout(budget(240000));

	// one output, every gate (#657): a Boolean with a view mesh, through the same engine requests as the loop below
	it("gives a fixture's output the analysis mesh, then the view mesh, then done, byte for byte as the editor received it", async function () {
		var baseline = require('./fixtures/engine-meshes.json'), key = 'test/fixtures/507/B-rounded-rectangle-prism.graph.json#box-slotted', kinds = null;
		var got = await hash.collect(lib, [ key ], function (k, replies) { kinds = kindsOf(replies); });
		Object.keys(got).should.eql([ key ]);
		should(baseline[key].view).not.be.null();
		kinds.should.eql(["result", "refine", "done"]);
		got[key].should.eql(baseline[key]);
	});

	// every fixture, every night: the loop takes minutes in a busy container, so it is @slow (#657)
	it("gives each fixture's first output the analysis mesh, then the view mesh, then done, byte for byte as the editor received them @slow", async function () {
		var baseline = require('./fixtures/engine-meshes.json'), kinds = {};
		var got = await hash.collect(lib, undefined, function (key, replies) { kinds[key] = replies.map(function (r) { return r.kind; }); });
		// every key of the baseline, and no other
		Object.keys(got).should.eql(Object.keys(baseline));
		Object.keys(baseline).forEach(function (key) {
			// the order of the replies: result, refine (where the baseline has a view mesh), done
			kinds[key].should.eql(baseline[key].error != null || baseline[key].view == null ? ["result", "done"] : ["result", "refine", "done"], key);
			got[key].should.eql(baseline[key], key);
		});
		// the first output of each of the 23 fixture documents is among them (the two sketched plates, #323, and the batten
		// bracket sample, #281)
		hash.FIXTURES.length.should.equal(23);
		hash.FIXTURES.forEach(function (f) { should(got[f.file + '#' + f.outputs[0]]).not.be.undefined(); });
	});

	it("keeps every field the worker sent @slow", async function () {
		var d = doc('test/fixtures/formats/cone-cut.graph.json');
		var replies = await lib.EngineClient.local().view("v").run({ doc : d });
		replies.map(function (r) { return r.kind; }).should.eql(["result", "refine", "done"]);
		var result = replies[0], refine = replies[1], r = new lib.Graph().evaluate(d), a = lib.Meshes.analysis(r);
		result.ok.should.equal(true);
		["kind", "view", "seq", "ok", "scene", "ms", "volume", "faces", "verdict", "nodes", "model", "params", "looks"].forEach(function (k) {
			result.should.have.property(k);
		});
		// the mesh is the scene alone: no flat mesh field since ENGINE_PROTOCOL 2 (#194)
		["pos", "idx", "face", "names", "normal"].forEach(function (k) { result.should.not.have.property(k); refine.should.not.have.property(k); });
		lib.ENGINE_PROTOCOL.should.equal(2);
		result.view.should.equal("v");
		result.seq.should.equal(1);
		result.ms.should.be.a.Number();
		// the same values the evaluation gives, by name: the scene is the one of the analysis mesh
		hash.digest(result).should.equal(hash.digest(lib.Parts.of(r.output, r, a)));
		result.volume.should.equal(r.result.report.volume);
		result.faces.should.equal(r.faceNames.length);
		result.verdict.should.eql({ kind : r.verdict.kind, reasons : r.verdict.reasons });
		result.nodes.should.eql(r.nodes);
		JSON.stringify(result.model).should.equal(JSON.stringify(r.model));
		result.params.should.eql(r.parameters);
		["kind", "view", "seq", "refine", "scene", "deviation"].forEach(function (k) {
			refine.should.have.property(k);
		});
		refine.refine.should.equal(true);
		hash.digest(refine).should.equal(hash.digest(lib.Parts.of(r.output, r, lib.Meshes.view(new lib.Graph(), r))));
		should(refine.deviation).equal(lib.Meshes.view(new lib.Graph(), r).deviation);
		replies[2].should.eql({ kind : "done", view : "v", seq : 1, superseded : false });
	});

	it("answers a document that does not build with its error, then done", async function () {
		var view = lib.EngineClient.local().view("v");
		var failed = await view.run({ doc : { version : 1, nodes : {}, outputs : { part : "nothing" } } });
		failed.map(function (r) { return r.kind; }).should.eql(["result", "done"]);
		failed[0].ok.should.equal(false);
		failed[0].error.should.be.a.String();
		failed[0].ms.should.be.a.Number();
	});

	it("packs into working buffers with reuse: the same bytes as fresh arrays, nothing to transfer, overwritten by the next packing @slow", function () {
		var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
		var same = function (got, want, what) {
			['pos', 'idx', 'face', 'normal'].forEach(function (k) {
				got[k].constructor.should.equal(want[k].constructor, what + ' ' + k);
				Buffer.compare(bytes(got[k]), bytes(want[k])).should.equal(0, what + ' ' + k + ' byte for byte');
			});
			got.names.should.eql(want.names, what + ' names');
		};
		// a large mesh then a small one, so the second packing reuses (and only partly overwrites) the first one's buffers;
		// the small one has corners with no normal, which must read 0, 0, 0 although the buffer held the large one's
		var g = new lib.Graph(), big = g.evaluate(doc('test/fixtures/formats/cone-cut.graph.json')), small = g.evaluate(doc('test/fixtures/507/D-six-windows.graph.json'));
		var freshBig = lib.Meshes.analysis(big), freshSmall = lib.Meshes.analysis(small), freshView = lib.Meshes.view(g, small);
		var b = lib.Meshes.analysis(big, { reuse : true });
		same(b, freshBig, 'cone-cut');
		b.transfer.should.eql([], 'the working buffers stay with the engine');
		var s = lib.Meshes.analysis(small, { reuse : true });
		same(s, freshSmall, '507/D after cone-cut');
		(s.pos.buffer === b.pos.buffer || s.pos.length > b.pos.length).should.be.true('the next packing reuses the buffer when it is large enough');
		var v = lib.Meshes.view(g, small, { reuse : true });
		same(v, freshView, '507/D view');
		v.deviation.should.equal(freshView.deviation);
		// corners with no normal read 0, 0, 0, although the working buffer held cone-cut's normals there: a quad of two
		// triangles packed by hand, the second triangle's corners given none
		var m = new lib.TriMesh();
		[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]].forEach(function (p) { m.addVertex(p); });
		m.addTriangle(0, 1, 2); m.addTriangle(0, 2, 3);
		var at = function (t) { return t == 0 ? [0, 0, 2] : null; };
		lib.Meshes.analysis(big, { reuse : true });
		var q = lib.Meshes.pack(m, ['a', 'b'], at, { reuse : true }), fresh = lib.Meshes.pack(m, ['a', 'b'], at);
		same(q, fresh, 'the quad');
		Array.from(q.normal).should.eql([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
	});

	it("drops a packed mesh's corner (u, v) and their faces, and only their buffers from the transfer list, when no exact part goes with it (#256)", function () {
		// a quad of two triangles packed by hand, each corner given (u, v) and each triangle a face
		var q = new lib.TriMesh();
		[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]].forEach(function (p) { q.addVertex(p); });
		q.addTriangle(0, 1, 2); q.addTriangle(0, 2, 3);
		var m = lib.Meshes.pack(q, ['a', 'b'], function () { return [0, 0, 1]; }, { uv : true }, function (t, k) { return [t, k]; }, function (t) { return t; });
		(m.uv != null && m.source != null).should.be.true('the packing asked for them has them');
		m.transfer.should.containEql(m.uv.buffer);
		m.transfer.should.containEql(m.source.buffer);
		var bare = lib.Meshes.withoutUV(m);
		should(bare.uv).be.undefined();
		should(bare.source).be.undefined();
		bare.transfer.should.eql(m.transfer.filter(function (b) { return b !== m.uv.buffer && b !== m.source.buffer; }));
		bare.transfer.length.should.equal(m.transfer.length - 2);
		['pos', 'idx', 'face', 'normal', 'names'].forEach(function (k) { bare[k].should.equal(m[k], k); });
	});

	it("checks once per result whether its mesh is closed: a cached result's export mesh is the same, and its mesh's edges are not sorted again (#194) @slow", function () {
		// two results with no exact shell of their own: Graph.exportMesh asks whether the result's mesh is closed (an open
		// one exports that mesh as it is, #162) before it meshes the exact shell
		var g = new lib.Graph(), calls = 0, real = lib.TriMesh.prototype.checkClosedManifold;
		var a = g.evaluate(doc('test/fixtures/export-open/N-stacked-rings.graph.json'), { output : 'solid' });
		var b = g.evaluate(doc('test/fixtures/samples/wall-bracket.graph.json'), { output : 'bracket' });
		(a.shell == null && b.shell == null).should.be.true('no exact shell of their own');
		lib.TriMesh.prototype.checkClosedManifold = function () { calls++; return real.call(this); };
		try {
			var a1 = g.exportMesh(a, 'view'), b1 = g.exportMesh(b, 'view');
			calls.should.equal(2, 'once for each result, the first time');
			calls = 0;
			var a2 = g.exportMesh(a, 'view'), b2 = g.exportMesh(b, 'view');
			calls.should.equal(0, 'asked again: answered from what was checked');
			a2.mesh.should.equal(a1.mesh); b2.mesh.should.equal(b1.mesh);
			a2.faceNames.should.eql(a1.faceNames); b2.faceNames.should.eql(b1.faceNames);
			// what was checked is the check's answer: the same export mesh as a graph that checks afresh
			var fresh = new lib.Graph();
			fresh.exportMesh(b, 'view').mesh.triangles.should.eql(b1.mesh.triangles);
			(fresh.exportMesh(a, 'view').mesh === a.result.mesh).should.equal(a1.mesh === a.result.mesh);
			calls.should.equal(2, 'a new graph checks again');
		} finally { lib.TriMesh.prototype.checkClosedManifold = real; }
	});

	it("hands the engine a copy of the request, so a change made after posting changes nothing", async function () {
		var d = doc('test/fixtures/formats/cone-cut.graph.json'), view = lib.EngineClient.local().view("v");
		var pending = view.run({ doc : d });
		d.nodes = {}; // changed after posting: the engine has its own copy
		var replies = await pending;
		replies[0].ok.should.equal(true);
	});

	describe("shelf", function () {
		this.timeout(budget(600000));

		// the checks of one shelf request, against the baseline's parts
		var checkShelf = function (got, file) {
			var baseline = require('./fixtures/engine-meshes.json');
			var fixture = hash.FIXTURES.find(function (f) { return f.file == file; }), replies = got[file].replies;
			var withView = fixture.outputs.filter(function (o) { return baseline[file + '#' + o].view != null; });
			// one part per built output (analysis), the summary, one refine part per output with a view mesh, done
			var expected = fixture.outputs.map(function () { return "part"; }).concat(["shelf"], withView.map(function () { return "part"; }), ["done"]);
			kindsOf(replies).should.eql(expected, file);
			var analysis = replies.slice(0, fixture.outputs.length), refines = replies.slice(fixture.outputs.length + 1, -1);
			analysis.map(function (r) { return r.part; }).should.eql(fixture.outputs, file);
			analysis.forEach(function (r) { should(r.refine).be.undefined(); });
			refines.map(function (r) { return r.part; }).should.eql(withView, file);
			refines.forEach(function (r) { r.refine.should.equal(true); r.deviation.should.be.a.Number(); });
			fixture.outputs.forEach(function (o) {
				var b = baseline[file + '#' + o], p = got[file].parts[o];
				p.analysis.should.equal(b.analysis, file + '#' + o);
				should(p.view).equal(b.view);
				p.verdict.should.equal(b.verdict);
				should(p.looks).equal(b.looks);
			});
			var summary = replies[fixture.outputs.length];
			summary.ok.should.equal(true);
			summary.shelf.should.equal(true);
			summary.off.should.eql([]);
			summary.failures.should.eql([]);
			summary.faces.should.equal(0);
			should(summary.error).be.undefined();
			var volume = fixture.outputs.reduce(function (sum, o) { return sum + baseline[file + '#' + o].volume; }, 0);
			Math.abs(summary.volume - volume).should.be.below(1e-9 * volume);
			var buildable = fixture.outputs.filter(function (o) { return baseline[file + '#' + o].verdict == "buildable"; }).length;
			summary.verdict.reasons[0].should.startWith(buildable + " of " + fixture.outputs.length + " outputs buildable");
			summary.view.should.equal(replies[0].view);
			summary.seq.should.equal(replies[0].seq);
			replies[replies.length - 1].should.eql({ kind : "done", view : summary.view, seq : summary.seq, superseded : false });
		};

		// one shelf fixture, the quickest (C, 2.6 s alone on a quiet container, 3.6 to 4.1 s beside a gate): still over
		// the line when the machine is busy, so @slow too; every gate keeps the shelf protocol through the switched-off
		// case below and the single-output digests through the fixture case above (#657)
		it("shelf: a fixture's analysis meshes, then the summary, then its view meshes, then done, each part as the baseline has it @slow", async function () {
			var file = 'test/fixtures/507/C-operand-order.graph.json';
			var got = await hash.collectShelf(lib, undefined, [ file ]);
			Object.keys(got).should.eql([ file ]);
			checkShelf(got, file);
		});

		// every shelf fixture, every night (#657)
		it("shelf: every output's analysis mesh, then the summary, then every view mesh, then done, each part as the baseline has it @slow", async function () {
			var baseline = require('./fixtures/engine-meshes.json');
			var got = await hash.collectShelf(lib);
			// the shelf fixtures that build without a resolver (crank-pair's components need one)
			var files = Object.keys(got).filter(function (f) { return !/crank-pair/.test(f); });
			// the shelf fixtures as the committed baseline records them (files with more than one key), not as collectShelf picks them
			var recorded = {};
			Object.keys(baseline).forEach(function (key) { var file = key.slice(0, key.indexOf('#')); recorded[file] = (recorded[file] || 0) + 1; });
			files.sort().should.eql(Object.keys(recorded).filter(function (f) { return recorded[f] > 1 && !/crank-pair/.test(f); }).sort());
			files.forEach(function (file) { checkShelf(got, file); });
		});

		it("shelf: an output that is switched off is listed in off, not as a part or a fault", async function () {
			var d = { version : 2, nodes : {
				on : { type : 'number', in : { value : 0 } },
				p : { type : 'primitive/box', in : { width : 40, depth : 30, height : 5 } },
				c : { type : 'primitive/cylinder', in : { radius : 4, height : 10 } },
				sw : { type : 'logic/switch', in : { on : 'on', on_solid : '@c' } },
				moved : { type : 'transform/move', in : { of : '@sw', x : 1 } } },
				outputs : { plate : '@p', peg : '@moved' } };
			var replies = await talk(new lib.Engine(), { kind : "evaluate", view : "v", seq : 1, doc : d, shelf : true });
			kindsOf(replies).should.eql(["part", "shelf", "part", "done"]);
			replies[0].part.should.equal("plate");
			var s = replies[1];
			s.off.should.eql(["peg"]);
			s.failures.should.eql([]);
			s.ok.should.equal(true);
			s.volume.should.be.approximately(40 * 30 * 5, 1e-6);
			s.verdict.reasons.should.eql(["1 of 1 outputs buildable", "switched off: peg"]);
		});
	});

	describe("STL files", function () {
		this.timeout(budget(240000));

		it("STL file: one reply of 84 + 50 n bytes with unit facet normals, enclosing the print mesh's volume @slow", async function () {
			var d = doc('test/fixtures/formats/crank.graph.json'), client = lib.EngineClient.local();
			var file = await client.export({ id : "flywheel#1", doc : d, output : "flywheel", format : "stl" });
			file.kind.should.equal("file");
			file.id.should.equal("flywheel#1");
			file.format.should.equal("stl");
			file.ok.should.equal(true);
			file.data.byteLength.should.equal(84 + 50 * file.triangles);
			var stl = readStl(file.data), pm = printOf(d, "flywheel").mesh;
			stl.triangles.should.equal(file.triangles);
			stl.normals.forEach(function (l) { Math.abs(l - 1).should.be.below(1e-6); });
			var volume = pm.triangles.reduce(function (sum, q) {
				var a = pm.vertices[q[0]], b = pm.vertices[q[1]], c = pm.vertices[q[2]];
				return sum + (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
			}, 0);
			Math.abs(stl.volume - volume).should.be.below(1e-5 * volume);
			stl.header.should.equal("flywheel#1, from nurbs-ts");
			// a name for the header, apart from the id
			var named = await client.export({ id : "e2", name : "crank wheel", doc : d, output : "flywheel", format : "stl" });
			readStl(named.data).header.should.equal("crank wheel, from nurbs-ts");
			named.triangles.should.equal(file.triangles);
		});

		it("STL file: every key of the baseline that records one has that digest from the engine's export @slow", async function () {
			var baseline = require('./fixtures/engine-meshes.json');
			var keys = Object.keys(baseline).filter(function (k) { return baseline[k].stl != null; });
			keys.length.should.be.aboveOrEqual(29);
			// the whole of `collect` runs in the first test; here a few keys through one client, to name the digest by itself
			var client = lib.EngineClient.local();
			for (var key of keys.filter(function (k, i) { return i % 8 == 0; })) {
				var at = key.indexOf('#'), output = key.slice(at + 1);
				var file = await client.export({ id : output + '#1', doc : doc(key.slice(0, at)), output : output, format : "stl" });
				file.ok.should.equal(true);
				hash.fileDigest(file.data).should.equal(baseline[key].stl, key);
			}
		});
	});

	describe("manifold print meshes", function () {
		this.timeout(budget(600000));
		var wasm;
		before(async function () {
			wasm = (await import('manifold-3d')).default;
			wasm = await wasm();
			wasm.setup();
		});

		// one solid output of each shelf fixture; `resolve` where its components are files next to it
		var ROWS = [
			["test/fixtures/507/A-pin-overhanging-window.graph.json", "flywheel"],
			["test/fixtures/507/B-rounded-rectangle-prism.graph.json", "slotted"],
			["test/fixtures/507/C-operand-order.graph.json", "tube-flange"],
			["test/fixtures/507/D-six-windows.graph.json", "one-by-one-2"],
			// open edges at the disc's centre until the Boolean fixes of #236 to #266; closed since (docs/booleans.md)
			["test/fixtures/507/D-six-windows.graph.json", "one-by-one-4"],
			["test/fixtures/507/D-six-windows.graph.json", "one-by-one-6"],
			["test/fixtures/formats/crank.graph.json", "flywheel"],
			["test/fixtures/formats/crank-pair.graph.json", "rod-2", true],
		];

		// the row under 3 s in the cloud on 2026-12-20, which every gate keeps; the others take 3 to 27 s and run every night (#657)
		var QUICK = ["test/fixtures/formats/crank-pair.graph.json#rod-2"];

		ROWS.forEach(function (row) {
			var tag = QUICK.indexOf(row[0] + '#' + row[1]) >= 0 ? "" : " @slow";
			it("manifold: the print mesh of " + row[0].split('/').pop().replace('.graph.json', '') + " " + row[1] + " is a closed 2-manifold that manifold-3d accepts" + tag, async function () {
				var d = doc(row[0]), resolve = row[2] ? resolveNextTo(row[0]) : undefined;
				var file = await lib.EngineClient.local(new lib.Engine({ resolve : resolve })).export({ id : row[1] + "#1", doc : d, output : row[1], format : "stl" });
				file.ok.should.equal(true);
				var p = printOf(d, row[1], resolve), pm = p.mesh, stl = readStl(file.data);
				file.triangles.should.equal(pm.triangles.length);
				var report = pm.checkClosedManifold();
				report.closedManifold.should.equal(true);
				report.boundaryEdges.should.equal(0);
				report.badEdges.should.equal(0);
				var m = new wasm.Manifold(new wasm.Mesh(pm.toManifoldMesh()));
				try {
					m.status().should.equal('NoError');
					m.genus().should.equal(p.r.result.report.manifold.genus);
					Math.abs(m.volume() - stl.volume).should.be.below(1e-5 * Math.abs(stl.volume));
				} finally { m.delete(); }
			});
		});

		it("manifold: the file of crank flywheel holds exactly the print mesh's triangles, with distinct float32 vertices @slow", async function () {
			var d = doc('test/fixtures/formats/crank.graph.json');
			var file = await lib.EngineClient.local().export({ id : "flywheel#1", doc : d, output : "flywheel", format : "stl" });
			var pm = printOf(d, "flywheel").mesh, stl = readStl(file.data);
			stl.triangles.should.equal(pm.triangles.length);
			pm.triangles.forEach(function (q, i) {
				for (var k = 0; k < 3; k++) {
					var corner = stl.corners[3 * i + k], v = pm.vertices[q[k]];
					[0, 1, 2].forEach(function (j) { Object.is(corner[j], Math.fround(v[j])).should.equal(true, "facet " + i + " corner " + k); });
				}
			});
			var keys = new Set(pm.vertices.map(function (v) { return Buffer.from(new Float32Array(v).buffer).toString('hex'); }));
			keys.size.should.equal(pm.vertices.length);
		});
	});

	it("an export beside an evaluation stops nothing: the refine still comes, and the file is one reply @slow", async function () {
		var d = doc('test/fixtures/formats/crank.graph.json'), engine = new lib.Engine(), replies = [];
		var send = function (reply) { replies.push(reply); };
		// the evaluate's result is sent, and its work waits for a newer request; the export comes in then
		var evaluating = engine.handle({ kind : "evaluate", view : "v", seq : 1, doc : d, output : "flywheel" }, send);
		kindsOf(replies).should.eql(["result"]);
		await engine.handle({ kind : "export", id : "flywheel#1", doc : d, output : "flywheel", format : "stl" }, send);
		await evaluating;
		kindsOf(replies).should.eql(["result", "file", "refine", "done"]);
		replies[3].superseded.should.equal(false);
		var baseline = require('./fixtures/engine-meshes.json')['test/fixtures/formats/crank.graph.json#flywheel'];
		hash.digest(replies[2]).should.equal(baseline.view);
		replies[1].ok.should.equal(true);
		hash.fileDigest(replies[1].data).should.equal(baseline.stl);
	});

	describe("failures", function () {
		this.timeout(budget(240000));

		// crank's bore points at a node that does not exist
		var broken = function () {
			var d = doc('test/fixtures/formats/crank.graph.json');
			d.nodes.bore.in.of = "@nothing";
			return d;
		};

		it("failure: a node that cannot be read is a result with ok false and the node, type and port that failed", async function () {
			var replies = await lib.EngineClient.local().view("v").run({ doc : broken(), output : "flywheel" });
			kindsOf(replies).should.eql(["result", "done"]);
			replies[0].ok.should.equal(false);
			replies[0].error.should.match(/bore\.of/);
			replies[0].failure.should.eql({ stage : "node", node : "bore", type : "transform/move", port : "of" });
			// what the Graph says itself
			var thrown;
			try { new lib.Graph().evaluate(broken(), { output : "flywheel" }); } catch (e) { thrown = e; }
			replies[0].error.should.equal(thrown.message);
			thrown.stage.should.equal(replies[0].failure.stage);
		});

		it("failure: a shelf lists each output that failed, with its error and where", async function () {
			var replies = await lib.EngineClient.local().view("v").run({ doc : broken(), shelf : true });
			var summary = replies.find(function (r) { return r.kind == "shelf"; });
			summary.ok.should.equal(false);
			summary.failures.length.should.be.above(0);
			summary.failures.forEach(function (f) {
				f.output.should.be.oneOf(["flywheel", "connecting-rod"]);
				f.error.should.match(/bore\.of/);
				f.stage.should.equal("node");
				f.node.should.equal("bore");
			});
			summary.failures.map(function (f) { return f.output + ": " + f.error; }).join("; ").should.equal(summary.error);
			summary.verdict.reasons.slice(1).should.eql(summary.failures.map(function (f) { return f.output + ": " + f.error; }));
			replies.filter(function (r) { return r.kind == "part"; }).length.should.equal(2 - summary.failures.length);
		});

		it("failure: a component with nothing to read it is the baseline's error, and with a resolver the output builds", async function () {
			var file = 'test/fixtures/formats/crank-pair.graph.json', baseline = require('./fixtures/engine-meshes.json');
			var without = await lib.EngineClient.local().view("v").run({ doc : doc(file), output : "flywheel-1" });
			without[0].ok.should.equal(false);
			without[0].error.should.equal(baseline[file + '#flywheel-1'].error);
			var withIt = await lib.EngineClient.local(new lib.Engine({ resolve : resolveNextTo(file) })).view("v").run({ doc : doc(file), output : "flywheel-1" });
			kindsOf(withIt).should.eql(["result", "refine", "done"]);
			withIt[0].ok.should.equal(true);
			withIt[0].volume.should.be.above(0);
		});

		it("failure: an export of a document that fails is a file reply with ok false and the failure", async function () {
			var file = await lib.EngineClient.local().export({ id : "x#1", doc : broken(), output : "flywheel", format : "stl" });
			file.kind.should.equal("file");
			file.ok.should.equal(false);
			file.id.should.equal("x#1");
			file.error.should.match(/bore\.of/);
			file.failure.node.should.equal("bore");
		});
	});

	describe("unknown fields", function () {
		this.timeout(budget(240000));
		var extras = function () { return { note : "x", x507 : { job : 12, parts : ["a", "b"], at : [1.5, -2] } }; };

		it("unknown field: an evaluate request's extras come back on its result, refine and done", async function () {
			var replies = await lib.EngineClient.local().view("v").run(Object.assign({ doc : doc('test/fixtures/formats/cone-cut.graph.json') }, extras()));
			kindsOf(replies).should.eql(["result", "refine", "done"]);
			replies.forEach(function (r) { r.note.should.equal("x"); r.x507.should.eql(extras().x507); });
		});

		it("unknown field: a shelf's extras come back on every part, the summary and done", async function () {
			var replies = await lib.EngineClient.local().view("v").run(Object.assign({ doc : doc('test/fixtures/formats/cone-cut.graph.json'), shelf : true }, extras()));
			kindsOf(replies).should.eql(["part", "shelf", "part", "done"]);
			replies.forEach(function (r) { r.note.should.equal("x"); r.x507.should.eql(extras().x507); });
		});

		it("unknown field: an export's extras come back on its file reply", async function () {
			var file = await lib.EngineClient.local().export(Object.assign({ doc : doc('test/fixtures/formats/cone-cut.graph.json'), format : "stl" }, extras()));
			file.ok.should.equal(true);
			file.note.should.equal("x");
			file.x507.should.eql(extras().x507);
			file.id.should.equal("export-1");
		});

		it("unknown field: a __proto__ key comes back as an own field and pollutes nothing", async function () {
			var text = '{"kind":"evaluate","view":"v","seq":1,"doc":{"version":1,"nodes":{},"outputs":{}},"__proto__":{"polluted":true},"note":"y"}';
			var request = JSON.parse(text);
			Object.prototype.hasOwnProperty.call(request, "__proto__").should.equal(true);
			var direct = await talk(new lib.Engine(), request);
			// and through a client, which copies the request and its replies with structuredClone
			var extra = JSON.parse('{"__proto__":{"polluted":true},"note":"y"}');
			var through = await lib.EngineClient.local().view("v").run({ doc : { version : 1, nodes : {}, outputs : {} }, ...extra });
			[direct, through].forEach(function (replies) {
				kindsOf(replies).should.eql(["result", "done"]);
				replies.forEach(function (r) {
					r.note.should.equal("y");
					Object.prototype.hasOwnProperty.call(r, "__proto__").should.equal(true);
					Object.getOwnPropertyDescriptor(r, "__proto__").value.should.eql({ polluted : true });
					Object.getPrototypeOf(r).should.equal(Object.prototype);
					should(r.polluted).be.undefined();
				});
			});
			should(({}).polluted).be.undefined();
			should(Object.prototype.polluted).be.undefined();
		});
	});

	describe("refused requests", function () {

		it("refuse: an extra that has a protocol field's name gets one refusal naming it, and no result", async function () {
			var d = doc('test/fixtures/formats/cone-cut.graph.json');
			var replies = await lib.EngineClient.local().view("v").run({ doc : d, volume : 5 });
			kindsOf(replies).should.eql(["refused"]);
			replies[0].error.should.match(/"volume"/);
			replies[0].view.should.equal("v");
			replies[0].seq.should.equal(1);
			// every field of the protocol is reserved, and PROTOCOL_FIELDS lists them as plain, frozen names
			Object.isFrozen(lib.PROTOCOL_FIELDS).should.equal(true);
			["kind", "view", "seq", "doc", "output", "shelf", "id", "format", "name", "ok", "error", "failure", "failures", "ms", "volume", "faces", "verdict", "nodes",
				"model", "params", "looks", "pos", "idx", "face", "names", "normal", "refine", "deviation", "part", "off", "data", "triangles", "superseded"].forEach(function (f) {
				lib.PROTOCOL_FIELDS.should.containEql(f);
			});
			// an evaluate request's `name` and `id` are the export's: reserved too
			(await lib.EngineClient.local().view("v").run({ doc : d, name : "x" }))[0].error.should.match(/"name"/);
		});

		it("refuse: an unknown kind, a request that is no object, and an evaluate request without a view, a seq or a document each get one refusal", async function () {
			var engine = new lib.Engine(), d = { version : 1, nodes : {}, outputs : {} };
			var cases = [
				[{ kind : "frobnicate", view : "v", seq : 4, doc : d }, /frobnicate/, { view : "v", seq : 4 }],
				[null, /not an object/, {}],
				["evaluate", /not an object/, {}],
				[[1, 2], /unknown request kind/, {}],
				[{ kind : "evaluate", seq : 3, doc : d }, /view/, { seq : 3 }],
				[{ kind : "evaluate", view : "", seq : 3, doc : d }, /view/, { seq : 3 }],
				[{ kind : "evaluate", view : "v", doc : d }, /seq/, { view : "v" }],
				[{ kind : "evaluate", view : "v", seq : NaN, doc : d }, /seq/, { view : "v" }],
				[{ kind : "evaluate", view : "v", seq : 2 }, /doc/, { view : "v", seq : 2 }],
				[{ kind : "evaluate", view : "v", seq : 2, doc : "text" }, /doc/, { view : "v", seq : 2 }],
				[{ kind : "export", doc : d, format : "stl" }, /id/, {}],
				[{ kind : "export", id : "e", doc : d, format : "obj" }, /"obj"/, { id : "e" }],
				[{ kind : "export", id : "e", doc : d }, /format/, { id : "e" }],
			];
			for (var c of cases) {
				var replies = await talk(engine, c[0]);
				replies.length.should.equal(1, JSON.stringify(c[0]));
				replies[0].kind.should.equal("refused");
				replies[0].error.should.match(c[1]);
				var carried = Object.assign({}, replies[0]);
				delete carried.kind; delete carried.error;
				carried.should.eql(c[2]);
			}
		});

		it("refuse: a client's export of a format that is not STL gets the refusal under its id", async function () {
			var refused = await lib.EngineClient.local().export({ id : "o#1", doc : { version : 1, nodes : {}, outputs : {} }, format : "obj" });
			refused.kind.should.equal("refused");
			refused.id.should.equal("o#1");
			refused.error.should.match(/"obj"/);
		});

		it("refuse: a reply that no view and no export claims reaches the client's listeners, until they are removed", function () {
			var listeners = [], port = { postMessage : function () {}, addEventListener : function (type, l) { listeners.push(l); } };
			var client = new lib.EngineClient(port), got = [];
			var stop = client.listen(function (r) { got.push(r); });
			var deliver = function (data) { listeners.forEach(function (l) { l({ data : data }); }); };
			deliver({ kind : "refused", error : "e" });
			deliver({ kind : "file", id : "nobody", format : "stl", ok : false, error : "e" });
			deliver(null);
			got.map(function (r) { return r.kind; }).should.eql(["refused", "file"]);
			stop();
			deliver({ kind : "refused", error : "again" });
			got.length.should.equal(2);
		});
	});

	describe("documents with no outputs", function () {

		it("no outputs: one output gives a failed result with an error, then done", async function () {
			for (var d of [{ version : 1, nodes : {}, outputs : {} }, { version : 1, nodes : {} }]) {
				var replies = await lib.EngineClient.local().view("v").run({ doc : d });
				kindsOf(replies).should.eql(["result", "done"]);
				replies[0].ok.should.equal(false);
				replies[0].error.length.should.be.above(0);
			}
		});

		it("no outputs: a shelf gives a summary of 0 parts and no part reply, then done", async function () {
			for (var d of [{ version : 1, nodes : {}, outputs : {} }, { version : 1, nodes : {} }]) {
				var replies = await lib.EngineClient.local().view("v").run({ doc : d, shelf : true });
				kindsOf(replies).should.eql(["shelf", "done"]);
				replies[0].ok.should.equal(true);
				replies[0].volume.should.equal(0);
				replies[0].off.should.eql([]);
				replies[0].failures.should.eql([]);
				replies[0].verdict.reasons[0].should.equal("0 of 0 outputs buildable");
			}
		});
	});
});
