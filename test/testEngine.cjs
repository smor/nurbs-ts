var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// The engine (src/engine): a typed message protocol over a port. Each fixture document's outputs go through EngineClient,
// Engine and Meshes, and the meshes that come back are compared, byte for byte, with test/fixtures/engine-meshes.json,
// the digests the editor's own code gave before the engine existed (test/support/engineHash.cjs says how they are made).
// The analysis mesh is built before the view mesh, as the editor's worker does: for wall-bracket#bracket, N-stacked-rings#solid
// and O-flush-walls#solid building the view first changes the analysis mesh, so the byte comparison below enforces the order.

var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')); };

describe("engine (src/engine)", function () {
	this.timeout(budget(240000));

	it("gives each fixture's first output the analysis mesh, then the view mesh, then done, byte for byte as the editor received them", async function () {
		var baseline = require('./fixtures/engine-meshes.json'), kinds = {};
		var got = await hash.collect(lib, undefined, function (key, replies) { kinds[key] = replies.map(function (r) { return r.kind; }); });
		// every key of the baseline, and no other
		Object.keys(got).should.eql(Object.keys(baseline));
		Object.keys(baseline).forEach(function (key) {
			// the order of the replies: result, refine (where the baseline has a view mesh), done
			kinds[key].should.eql(baseline[key].error != null || baseline[key].view == null ? ["result", "done"] : ["result", "refine", "done"], key);
			got[key].should.eql(baseline[key], key);
		});
		// the first output of each of the 19 fixture documents is among them
		hash.FIXTURES.length.should.equal(19);
		hash.FIXTURES.forEach(function (f) { should(got[f.file + '#' + f.outputs[0]]).not.be.undefined(); });
	});

	it("keeps every field the worker sent", async function () {
		var d = doc('test/fixtures/formats/cone-cut.graph.json');
		var replies = await lib.EngineClient.local().view("v").run({ doc : d });
		replies.map(function (r) { return r.kind; }).should.eql(["result", "refine", "done"]);
		var result = replies[0], refine = replies[1], r = new lib.Graph().evaluate(d), a = lib.Meshes.analysis(r);
		result.ok.should.equal(true);
		["kind", "view", "seq", "ok", "pos", "idx", "face", "names", "normal", "ms", "volume", "faces", "verdict", "nodes", "model", "params", "looks"].forEach(function (k) {
			result.should.have.property(k);
		});
		result.view.should.equal("v");
		result.seq.should.equal(1);
		result.pos.should.be.instanceof(Float32Array);
		result.idx.should.be.instanceof(Uint32Array);
		result.ms.should.be.a.Number();
		// the same values the evaluation gives, by name
		hash.digest(result).should.equal(hash.digest(a));
		result.volume.should.equal(r.result.report.volume);
		result.faces.should.equal(r.faceNames.length);
		result.verdict.should.eql({ kind : r.verdict.kind, reasons : r.verdict.reasons });
		result.nodes.should.eql(r.nodes);
		JSON.stringify(result.model).should.equal(JSON.stringify(r.model));
		result.params.should.eql(r.parameters);
		["kind", "view", "seq", "refine", "pos", "idx", "face", "names", "normal", "deviation"].forEach(function (k) {
			refine.should.have.property(k);
		});
		refine.refine.should.equal(true);
		hash.digest(refine).should.equal(hash.digest(lib.Meshes.view(new lib.Graph(), r)));
		should(refine.deviation).equal(lib.Meshes.view(new lib.Graph(), r).deviation);
		replies[2].should.eql({ kind : "done", view : "v", seq : 1, superseded : false });
	});

	it("answers a document that fails with the failure, then done, and a request it cannot take with a refusal", async function () {
		var client = lib.EngineClient.local(), view = client.view("v");
		var failed = await view.run({ doc : { version : 1, nodes : {}, outputs : { part : "nothing" } } });
		failed.map(function (r) { return r.kind; }).should.eql(["result", "done"]);
		failed[0].ok.should.equal(false);
		failed[0].error.should.be.a.String();
		failed[0].ms.should.be.a.Number();
		var refused = await view.run({ doc : d(), shelf : true });
		refused.map(function (r) { return r.kind; }).should.eql(["refused"]);
		refused[0].error.should.be.a.String();
		function d() { return doc('test/fixtures/formats/cone-cut.graph.json'); }
	});

	it("hands the engine a copy of the request, so a change made after posting changes nothing", async function () {
		var d = doc('test/fixtures/formats/cone-cut.graph.json'), view = lib.EngineClient.local().view("v");
		var pending = view.run({ doc : d });
		d.nodes = {}; // changed after posting: the engine has its own copy
		var replies = await pending;
		replies[0].ok.should.equal(true);
	});
});
