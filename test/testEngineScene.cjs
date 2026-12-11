var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');
var checks = require('./support/sceneChecks.cjs');
var editorSplit = require('./support/editorSplit.cjs');
var wt = require('node:worker_threads');
var url = require('node:url');

// The scenes on the engine's replies (#194, PD-6): every reply that carries a mesh also carries `scene`, a one-part glTF
// scene built from that mesh, in a buffer of its own that the reply hands over. The flat arrays stay as they were, so the
// apps that read them (and 507) are unchanged; the meshes are the ones the editor received before the engine existed
// (test/fixtures/engine-meshes.json), compared by digest first.

var ROOT = path.join(__dirname, '..');
var VASE = 'editor/samples/art-nouveau-vase.graph.json';
var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var SIX = 'test/fixtures/507/D-six-windows.graph.json';
var ITALY = 'editor/samples/ceramics/italy-by-period.graph.json';
var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };

describe("the engine's scenes (src/engine)", function () {
	this.timeout(budget(240000));

	describe("the result reply", function () {

		it("carries the vase as a one-part glTF scene made from its own mesh, in a buffer of its own @slow", async function () {
			var baseline = require('./fixtures/engine-meshes.json');
			var replies = await lib.EngineClient.local().view("v").run({ doc : doc(VASE) });
			var result = replies.find(function (r) { return r.kind == 'result'; });
			result.ok.should.equal(true);
			// the flat mesh is the one the editor received
			var output = Object.keys(doc(VASE).outputs)[0];
			hash.digest(result).should.equal(baseline[VASE + '#' + output].analysis);
			// one part, named for the output, with the scene's version
			var parts = lib.Scenes.parts(result.scene);
			parts.length.should.equal(1);
			var part = parts[0];
			part.id.should.equal(output);
			result.scene.gltf.asset.extras['nurbs-ts'].version.should.equal(1);
			// its vertices are the editor's split of the flat arrays, and every corner carries the reply's exact normal bit for bit
			var split = await editorSplit.split(result);
			Buffer.compare(bytes(part.vertices.position), bytes(split.position)).should.equal(0);
			Buffer.compare(bytes(part.vertices.normal), bytes(split.normal)).should.equal(0);
			should(checks.cornerNormalsDiffer(part, result, checks.engineOrder(result, part.looks))).equal(null);
			// edges and seams, the identity transform, the result's looks
			part.edges.index.length.should.be.above(0);
			part.seams.index.length.should.be.above(0);
			part.transform.should.eql([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
			JSON.parse(JSON.stringify(part.looks)).should.eql(JSON.parse(JSON.stringify(result.looks || [])));
			// the scene's buffers are its own: no flat array's
			var flat = new Set([result.pos, result.idx, result.face, result.normal].map(function (a) { return a.buffer; }));
			result.scene.buffers.length.should.be.above(0);
			result.scene.buffers.forEach(function (b) { flat.has(b).should.equal(false); });
			// the whole part holds, against the packed mesh
			await checks.checkPart(lib, result.scene, result, 'vase');
		});

		it("lists `scene` and `sceneError` among the protocol's fields, so that a request extra of either name is refused", async function () {
			lib.ENGINE_PROTOCOL.should.equal(1);
			for (var k of [ "scene", "sceneError" ]) {
				lib.PROTOCOL_FIELDS.should.containEql(k);
				var replies = await lib.EngineClient.local().view("v").run(Object.assign({ doc : doc('test/fixtures/formats/cone-cut.graph.json') }, { [k] : 1 }));
				replies.map(function (r) { return r.kind; }).should.eql(["refused"]);
				replies[0].error.should.match(new RegExp('"' + k + '"'));
			}
		});
	});
	// every ArrayBuffer reachable from a message: the buffers of typed arrays, and ArrayBuffers themselves, each once
	var reachable = function (message) {
		var seen = new Set(), found = new Set();
		var walk = function (x) {
			if (x === null || typeof x != 'object' || seen.has(x)) return;
			seen.add(x);
			if (x instanceof ArrayBuffer) { found.add(x); return; }
			if (ArrayBuffer.isView(x)) { found.add(x.buffer); return; }
			Object.keys(x).forEach(function (k) { walk(x[k]); });
		};
		walk(message);
		return found;
	};

	// the channels of the test in hand, closed after it so that a failure never keeps the process alive
	var open = [];
	afterEach(function () { open.splice(0).forEach(function (c) { c.port1.close(); c.port2.close(); }); });

	// an engine served on a real MessageChannel of node:worker_threads: what its port is told to post, and what the posting did
	// to every buffer reachable from the message (the record is made before the post, and the byte lengths after it)
	var served = function () {
		var channel = new wt.MessageChannel(), posts = [];
		open.push(channel);
		var port = {
			postMessage : function (message, transfer) {
				var flat = new Set(), own = new Set(), all = reachable(message);
				['pos', 'idx', 'face', 'normal'].forEach(function (k) { if (message[k] != null) flat.add(message[k].buffer); });
				if (message.scene != null) message.scene.buffers.forEach(function (b) { own.add(b); });
				var record = { kind : message.kind, message : message, all : Array.from(all), transfer : transfer, flat : flat, own : own,
					listed : Array.from(all).map(function (b) { return transfer.includes(b); }), before : Array.from(all).map(function (b) { return b.byteLength; }) };
				channel.port1.postMessage(message, transfer);
				record.after = record.all.map(function (b) { return b.byteLength; });
				posts.push(record);
			},
			addEventListener : function (type, listener) { channel.port1.addEventListener(type, listener); },
			start : function () { channel.port1.start(); }
		};
		return { engine : lib.Engine.serve(port), channel : channel, posts : posts };
	};

	// one request over the channel: the replies as they arrive at the other end, until the request's "done" (or a refusal)
	var asked = function (server, request) {
		return new Promise(function (resolve, reject) {
			var replies = [], port = server.channel.port2;
			port.on('message', function listener(m) {
				replies.push(m);
				if (m.kind == 'done' || m.kind == 'refused') { port.off('message', listener); resolve(replies); }
			});
			port.postMessage(request);
		});
	};

	// the vertices of a received part are the editor's split of the flat arrays received (the NORMAL where the editor has none: the unit NO_NORMAL)
	var sameAsEditor = async function (reply, label) {
		var part = lib.Scenes.parts(reply.scene)[0], e = await editorSplit.split(reply), v = part.vertices;
		part.id.should.be.a.String();
		Buffer.compare(bytes(v.position), bytes(e.position)).should.equal(0, label + ': positions');
		e.vface.length.should.equal(v.face.length, label);
		for (var i = 0; i < e.vface.length; i++) if (e.vface[i] !== v.face[i]) throw new Error(label + ': face of vertex ' + i);
		for (var w = 0; w < e.vface.length; w++) {
			if (e.normal[3 * w] == 0 && e.normal[3 * w + 1] == 0 && e.normal[3 * w + 2] == 0) continue;
			for (var d = 0; d < 3; d++) if (v.normal[3 * w + d] !== e.normal[3 * w + d]) throw new Error(label + ': normal of vertex ' + w);
		}
		return part;
	};

	describe("a scene that cannot be built", function () {
		this.timeout(budget(600000));

		// Parts.of throws for one output, as Scenes.part does on a non-finite number or too many names (#194 review)
		var breaking = async function (broken, run) {
			var orig = lib.Parts.of;
			lib.Parts.of = function (id) { if (id === broken) throw new Error('no scene for ' + id); return orig.apply(lib.Parts, arguments); };
			try { return await run(); } finally { lib.Parts.of = orig; }
		};

		it("leaves only that reply's scene out: the result and refine replies still carry their meshes, with the reason @slow", async function () {
			var d = doc(VASE), out = Object.keys(d.outputs)[0];
			var replies = await breaking(out, function () { return lib.EngineClient.local().view('v').run({ doc : d, output : out }); });
			replies.map(function (r) { return r.kind; }).should.eql([ 'result', 'refine', 'done' ]);
			replies.slice(0, 2).forEach(function (r) {
				should(r.scene).be.undefined();
				r.sceneError.should.equal('no scene for ' + out);
				(r.idx.length / 3).should.be.above(1000);
				r.face.length.should.equal(r.idx.length / 3);
			});
			replies[0].ok.should.be.true();
			replies[0].volume.should.be.above(0);
		});

		it("leaves one output's scene out of a shelf: every part still comes, the others with their scenes, and the shelf reply is ok @slow", async function () {
			var italy = doc(ITALY), first = Object.keys(italy.outputs).slice(0, 3), kept = {};
			first.forEach(function (n) { kept[n] = italy.outputs[n]; });
			italy.outputs = kept;
			var replies = await breaking(first[1], function () { return lib.EngineClient.local().view('v').run({ doc : italy, shelf : true }); });
			var shelf = replies.find(function (r) { return r.kind === 'shelf'; });
			shelf.ok.should.be.true();
			shelf.failures.should.eql([]);
			var parts = replies.filter(function (r) { return r.kind === 'part'; });
			parts.length.should.equal(6);
			parts.forEach(function (r) {
				(r.idx.length / 3).should.be.above(0);
				if (r.part === first[1]) { should(r.scene).be.undefined(); r.sceneError.should.equal('no scene for ' + first[1]); }
				else { should(r.sceneError).be.undefined(); lib.Scenes.parts(r.scene)[0].id.should.equal(r.part); }
			});
			replies[replies.length - 1].kind.should.equal('done');
		});

		it("is that output's error on the check page, and the others keep the engine's scenes @slow", async function () {
			var D = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/data.mjs')).href);
			var italy = doc(ITALY), first = Object.keys(italy.outputs).slice(0, 3), kept = {};
			first.forEach(function (n) { kept[n] = italy.outputs[n]; });
			italy.outputs = kept;
			var got = await breaking(first[1], function () { return D.engineParts(lib, italy, first); });
			should(got).not.be.null();
			got.get(first[1]).error.should.equal('the engine built no scene for this reply: no scene for ' + first[1]);
			[ first[0], first[2] ].forEach(function (o) { should(got.get(o).error).be.undefined(); lib.Scenes.parts(got.get(o).analysis.scene)[0].id.should.equal(o); });
		});
	});

	describe("the replies cross a real worker boundary", function () {
		this.timeout(budget(600000));

		var cases = function () {
			var italy = doc(ITALY), first = Object.keys(italy.outputs).slice(0, 3), kept = {};
			first.forEach(function (n) { kept[n] = italy.outputs[n]; });
			italy.outputs = kept;
			return [['the vase', doc(VASE), {}], ['ceramics/italy-by-period, its first three outputs', italy, { shelf : true }], ['507/D-six-windows', doc(SIX), {}]];
		};

		it("arrays are transferred, not cloned (D-08): every buffer of a reply is in its transfer list once, reads byteLength 0 after the post, and the scene shares none with the flat arrays @slow", async function () {
			var cs = cases();
			for (var c = 0; c < cs.length; c++) {
				var label = cs[c][0], server = served(), request = Object.assign({ kind : 'evaluate', view : 'w', seq : 1, doc : cs[c][1] }, cs[c][2]);
				var received = await asked(server, request);
				var meshReplies = server.posts.filter(function (r) { return r.message.scene != null; });
				meshReplies.length.should.be.above(0, label);
				if (cs[c][2].shelf) meshReplies.length.should.equal(6, label + ': three analysis parts and three view parts');
				server.posts.forEach(function (r, i) {
					var at = label + ', reply ' + i + ' (' + r.kind + ')';
					r.transfer.length.should.equal(new Set(r.transfer).size, at + ': a buffer is listed twice');
					r.listed.forEach(function (l) { l.should.equal(true, at + ': a reachable buffer is not in the transfer list'); });
					r.transfer.forEach(function (b) { r.all.includes(b).should.equal(true, at + ': a listed buffer no field reaches'); });
					r.before.forEach(function (n) { n.should.be.above(0, at + ': an empty buffer before the post'); });
					r.after.forEach(function (n) { n.should.equal(0, at + ': a buffer was not handed over'); });
					r.own.forEach(function (b) { r.flat.has(b).should.equal(false, at + ': a scene buffer is also a flat array\'s'); });
					if (r.message.scene != null) r.own.size.should.be.above(0, at);
				});
				// no buffer of one reply is in another's list: nothing detached earlier reaches a later reply
				var all = [].concat.apply([], server.posts.map(function (r) { return r.transfer; }));
				all.length.should.equal(new Set(all).size, label + ': a buffer is handed over by two replies');
				// the other end: the scene reads, and its vertices are the editor's split of the flat arrays received
				var got = received.filter(function (r) { return r.scene != null; });
				got.length.should.equal(meshReplies.length, label);
				for (var g = 0; g < got.length; g++) {
					var part = await sameAsEditor(got[g], label + ' reply ' + g);
					if (got[g].kind == 'refine' || got[g].refine) part.edges.index.length.should.be.above(0, label + ': the view part\'s edges, after the first replies were posted');
				}
			}
		});
	});
	describe("the scenes of every fixture", function () {
		this.timeout(budget(3600000));

		var validator = require('gltf-validator');
		var validate = async function (glb, label) {
			var report = await validator.validateBytes(new Uint8Array(glb), { maxIssues : 0, writeTimestamp : false, format : 'glb' });
			if (report.issues.numErrors != 0) {
				var first = report.issues.messages.find(function (m) { return m.severity === 0; });
				throw new Error(label + ": the Khronos validator found " + report.issues.numErrors + " errors, the first " + first.code + " at " + first.pointer + ": " + first.message);
			}
		};

		it("carry the editor's bytes and every corner's exact normal, and are valid glTF, for every key of the recorded meshes @slow", async function () {
			var baseline = require('./fixtures/engine-meshes.json'), client = lib.EngineClient.local(), view = client.view(), checked = 0, started = Date.now();
			var verify = async function (reply, digest, label, want) {
				if (digest != null) hash.digest(reply).should.equal(digest, label + ': the flat mesh is not the recorded one');
				reply.scene.should.be.an.Object();
				var info = await checks.checkPart(lib, reply.scene, reply, label, { validate : function (glb) { return validate(glb, label); } });
				lib.Scenes.parts(reply.scene)[0].id.should.equal(want, label + ': the part is not named for its output');
				checked++;
				return info;
			};
			var keys = hash.KEYS.filter(function (k) { return baseline[k].error == null; });
			keys.length.should.be.above(20);
			// one single-output request per key: the result's scene (analysis) and the refine reply's (view)
			for (var i = 0; i < keys.length; i++) {
				var at = keys[i].indexOf('#'), file = keys[i].slice(0, at), output = keys[i].slice(at + 1), rec = baseline[keys[i]];
				var replies = await view.run({ doc : doc(file), output : output });
				var result = replies.find(function (r) { return r.kind == 'result'; }), refine = replies.find(function (r) { return r.kind == 'refine'; });
				result.ok.should.equal(true, keys[i]);
				await verify(result, rec.analysis, keys[i] + ' (result)', output);
				if (rec.view == null) should(refine).equal(undefined, keys[i]);
				else await verify(refine, rec.view, keys[i] + ' (refine)', output);
			}
			// the shelf documents again, as one shelf request each: every part reply carries its own scene
			var shelves = await hash.collectShelf(lib);
			var files = Object.keys(shelves);
			files.length.should.be.above(0);
			for (var f = 0; f < files.length; f++) {
				var parts = shelves[files[f]].replies.filter(function (r) { return r.kind == 'part'; });
				for (var p = 0; p < parts.length; p++) {
					var key = files[f] + '#' + parts[p].part, label = key + (parts[p].refine ? ' (shelf refine part)' : ' (shelf part)');
					await verify(parts[p], parts[p].refine ? baseline[key].view : baseline[key].analysis, label, parts[p].part);
				}
			}
			console.log("      " + checked + " scenes checked in " + Math.round((Date.now() - started) / 1000) + " s");
		});
	});

	describe("the check page", function () {
		this.timeout(budget(900000));

		it("reads the engine's scenes: every row says so, and the .glb files are those of the replies' scenes @slow", async function () {
			var D = await import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page/data.mjs')).href);
			var cs = [[VASE, doc(VASE)], [SIX, doc(SIX)]];
			for (var c = 0; c < cs.length; c++) {
				var file = cs[c][0], d = cs[c][1], outputs = Object.keys(d.outputs);
				var parts = await D.engineParts(lib, d, outputs);
				parts.should.be.an.instanceOf(Map);
				// the replies of an engine of its own: the same bytes, since the engine is deterministic
				var ref = new Map(), mine = lib.EngineClient.local().view('mine');
				for (var o = 0; o < outputs.length; o++) {
					var replies = await mine.run({ doc : d, output : outputs[o] });
					ref.set(outputs[o], { analysis : replies.find(function (r) { return r.kind == 'result'; }), view : replies.find(function (r) { return r.kind == 'refine'; }) });
				}
				for (var q = 0; q < outputs.length; q++) {
					var rows = await D.sceneRows(lib, null, { file : file, doc : d, out : outputs[q] }, parts.get(outputs[q]));
					rows.length.should.equal(2, file + '#' + outputs[q]);
					rows.forEach(function (row) {
						row.source.should.equal('engine');
						should(row.error).equal(undefined, file + '#' + outputs[q] + ' ' + row.kind);
						D.allFive(row).should.equal(true, file + '#' + outputs[q] + ' ' + row.kind + ' ' + JSON.stringify(row.results));
						var scene = ref.get(row.out)[row.kind == 'analysis' ? 'analysis' : 'view'].scene;
						row.glbBytes.should.equal(lib.Scenes.toGlb(scene).length);
						var theirs = parts.get(row.out)[row.kind].scene;
						Buffer.compare(Buffer.from(lib.Scenes.toGlb(theirs)), Buffer.from(lib.Scenes.toGlb(scene))).should.equal(0, file + '#' + row.out + ' ' + row.kind + ': the .glb differs from the reply\'s scene');
					});
				}
				// the scene file: the merged refine replies' scenes, and the rows' source
				var f = D.sceneFileOf(lib, d, file, parts);
				f.source.should.equal('engine');
				f.skipped.should.eql([]);
				var merged = lib.Scenes.merge(outputs.map(function (n) { return ref.get(n).view.scene; }));
				f.glb.should.equal(Buffer.from(lib.Scenes.toGlb(merged)).toString('base64'));
			}
			// a build whose engine sends no scene falls back to Parts.of, and its rows say so
			var old = Object.assign({}, lib, { EngineClient : { local : function () { return { view : function () { return { run : async function (r) {
				var replies = await lib.EngineClient.local().view('old').run(r);
				return replies.map(function (m) { var c = Object.assign({}, m); delete c.scene; return c; });
			} }; } }; } } });
			should(await D.engineParts(old, doc(VASE), Object.keys(doc(VASE).outputs))).equal(null);
			var rows2 = await D.sceneRows(lib, null, { file : VASE, doc : doc(VASE), out : Object.keys(doc(VASE).outputs)[0] });
			rows2.forEach(function (row) { row.source.should.equal('Parts.of'); });
			D.sceneFileOf(lib, doc(VASE), VASE).source.should.equal('Parts.of');
		});
	});
});
