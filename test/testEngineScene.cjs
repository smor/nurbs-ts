var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');
var checks = require('./support/sceneChecks.cjs');
var editorSplit = require('./support/editorSplit.cjs');

// The scenes on the engine's replies (#194, PD-6): every reply that carries a mesh also carries `scene`, a one-part glTF
// scene built from that mesh, in a buffer of its own that the reply hands over. The flat arrays stay as they were, so the
// apps that read them (and 507) are unchanged; the meshes are the ones the editor received before the engine existed
// (test/fixtures/engine-meshes.json), compared by digest first.

var ROOT = path.join(__dirname, '..');
var VASE = 'editor/samples/art-nouveau-vase.graph.json';
var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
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

		it("lists `scene` among the protocol's fields, so that a request extra of that name is refused", async function () {
			lib.PROTOCOL_FIELDS.should.containEql("scene");
			lib.ENGINE_PROTOCOL.should.equal(1);
			var replies = await lib.EngineClient.local().view("v").run({ doc : doc('test/fixtures/formats/cone-cut.graph.json'), scene : 1 });
			replies.map(function (r) { return r.kind; }).should.eql(["refused"]);
			replies[0].error.should.match(/"scene"/);
		});
	});
});
