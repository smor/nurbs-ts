var should = require('should');
var fs = require('fs');
var path = require('path');
var cp = require('child_process');
var wt = require('worker_threads');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// Several views and clients on one engine (src/engine): they share its content-hash cache, a newer request of a view stops
// only that view's older work (of the same connection), and Engine.serve answers over a real MessagePort. Meshes are
// compared by test/support/engineHash.cjs's digest (the bytes of pos, idx, face and normal, and the names as JSON in UTF-8)
// against test/fixtures/engine-meshes.json.

var baseline = require('./fixtures/engine-meshes.json');
var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')); };

var SHARED = 'test/fixtures/507/E-flush-union.graph.json';
var SHARED_OUTPUT = 'rim-spoke';
var CONE = 'test/fixtures/formats/cone-cut.graph.json';
var CONE_OUTPUT = 'solid';

var count = function (nodes, state) { return Object.keys(nodes).filter(function (k) { return nodes[k] == state; }).length; };
var kindsOf = function (replies) { return replies.map(function (r) { return r.kind; }); };
var doneOf = function (replies) { return replies[replies.length - 1]; };

describe("engine views (src/engine)", function () {
	this.timeout(budget(180000));

	var closers;
	beforeEach(function () { closers = []; });
	afterEach(function () { closers.forEach(function (c) { c(); }); });
	var own = function (client) { closers.push(function () { client.close(); }); return client; };

	it("two views of one client share the cache: the second asks for an evaluated document and 0 nodes are built", async function () {
		var d = doc(SHARED), client = own(lib.EngineClient.local());
		var a = await client.view("a").run({ doc : d, output : SHARED_OUTPUT });
		var b = await client.view("b").run({ doc : d, output : SHARED_OUTPUT });
		var key = SHARED + '#' + SHARED_OUTPUT;
		// the first view built the document; the second built nothing, and took it from the cache
		count(a[0].nodes, "built").should.be.above(0);
		count(b[0].nodes, "built").should.equal(0);
		count(b[0].nodes, "cached").should.be.above(0);
		// the same bytes: the first view's, and the baseline's
		hash.digest(b[0]).should.equal(hash.digest(a[0]));
		hash.digest(b[0]).should.equal(baseline[key].analysis);
		hash.digest(b[1]).should.equal(hash.digest(a[1]));
		hash.digest(b[1]).should.equal(baseline[key].view);
		kindsOf(b).should.eql(["result", "refine", "done"]);
		doneOf(b).superseded.should.equal(false);
	});

	it("two clients on one engine share the cache, and both may name their view \"main\" @slow", async function () {
		var d = doc(SHARED), engine = new lib.Engine();
		var one = own(lib.EngineClient.local(engine)), two = own(lib.EngineClient.local(engine));
		var a = await one.view("main").run({ doc : d, output : SHARED_OUTPUT });
		var b = await two.view("main").run({ doc : d, output : SHARED_OUTPUT });
		count(a[0].nodes, "built").should.be.above(0);
		count(b[0].nodes, "built").should.equal(0);
		count(b[0].nodes, "cached").should.be.above(0);
		hash.digest(b[0]).should.equal(baseline[SHARED + '#' + SHARED_OUTPUT].analysis);
		hash.digest(b[1]).should.equal(baseline[SHARED + '#' + SHARED_OUTPUT].view);
		// a client of another engine shares nothing
		var other = own(lib.EngineClient.local()), c = await other.view("main").run({ doc : d, output : SHARED_OUTPUT });
		count(c[0].nodes, "built").should.be.above(0);
	});

	it("a request of a view named \"main\" on one client does not supersede the \"main\" of another client", async function () {
		var engine = new lib.Engine();
		var one = own(lib.EngineClient.local(engine)), two = own(lib.EngineClient.local(engine));
		// the same tick, the same view name, different documents, and a higher seq on the second client: were the newest seq kept
		// by view name alone, the first client's work would look stale; kept by connection, neither is stopped
		var both = await Promise.all([
			one.view("main").run({ doc : doc(CONE), output : CONE_OUTPUT }),
			two.view("main").run({ doc : doc('test/fixtures/507/B-rounded-rectangle-prism.graph.json'), output : 'slotted', seq : 7 })
		]);
		both.forEach(function (replies) {
			kindsOf(replies).should.eql(["result", "refine", "done"]);
			doneOf(replies).superseded.should.equal(false);
		});
		hash.digest(both[0][0]).should.equal(baseline[CONE + '#' + CONE_OUTPUT].analysis);
		hash.digest(both[1][1]).should.equal(baseline['test/fixtures/507/B-rounded-rectangle-prism.graph.json#slotted'].view);
	});

	it("a newer request of one view stops the older one: result, then done with superseded true and no refine", async function () {
		var client = own(lib.EngineClient.local()), view = client.view("v");
		var both = await Promise.all([
			view.run({ doc : doc(CONE), output : CONE_OUTPUT }),
			view.run({ doc : doc('test/fixtures/507/B-rounded-rectangle-prism.graph.json'), output : 'slotted' })
		]);
		kindsOf(both[0]).should.eql(["result", "done"]);
		both[0][0].seq.should.equal(1);
		doneOf(both[0]).superseded.should.equal(true);
		kindsOf(both[1]).should.eql(["result", "refine", "done"]);
		both[1][0].seq.should.equal(2);
		doneOf(both[1]).superseded.should.equal(false);
		hash.digest(both[1][1]).should.equal(baseline['test/fixtures/507/B-rounded-rectangle-prism.graph.json#slotted'].view);
	});

	it("two views, one request each in the same tick: both are served to their done", async function () {
		var client = own(lib.EngineClient.local());
		var both = await Promise.all([
			client.view("a").run({ doc : doc(CONE), output : CONE_OUTPUT }),
			client.view("b").run({ doc : doc('test/fixtures/507/B-rounded-rectangle-prism.graph.json'), output : 'slotted' })
		]);
		both.forEach(function (replies) {
			kindsOf(replies).should.eql(["result", "refine", "done"]);
			doneOf(replies).superseded.should.equal(false);
		});
		both[0][0].view.should.equal("a");
		both[1][0].view.should.equal("b");
		hash.digest(both[0][1]).should.equal(baseline[CONE + '#' + CONE_OUTPUT].view);
	});

	it("an export beside views is not stopped by their requests, and stops none", async function () {
		var client = own(lib.EngineClient.local()), view = client.view("v");
		var run = view.run({ doc : doc(CONE), output : CONE_OUTPUT });
		var file = await client.export({ id : CONE_OUTPUT + '#1', doc : doc(CONE), output : CONE_OUTPUT, format : 'stl' });
		file.ok.should.equal(true);
		hash.fileDigest(file.data).should.equal(baseline[CONE + '#' + CONE_OUTPUT].stl);
		var replies = await run;
		kindsOf(replies).should.eql(["result", "refine", "done"]);
		doneOf(replies).superseded.should.equal(false);
	});

	it("a real MessagePort: Engine.serve and EngineClient give the baseline's meshes, and closing lets the process end", async function () {
		var channel = new wt.MessageChannel();
		var engine = lib.Engine.serve(channel.port2);
		engine.should.be.instanceof(lib.Engine);
		var client = new lib.EngineClient(channel.port1), d = doc(SHARED), key = SHARED + '#' + SHARED_OUTPUT;
		try {
			var a = await client.view("one").run({ doc : d, output : SHARED_OUTPUT });
			kindsOf(a).should.eql(["result", "refine", "done"]);
			hash.digest(a[0]).should.equal(baseline[key].analysis);
			hash.digest(a[1]).should.equal(baseline[key].view);
			// a second port of the same engine: its replies come from the cache
			var second = new wt.MessageChannel();
			lib.Engine.serve(second.port2, engine).should.equal(engine);
			var other = new lib.EngineClient(second.port1);
			try {
				var b = await other.view("one").run({ doc : d, output : SHARED_OUTPUT });
				count(b[0].nodes, "built").should.equal(0);
				hash.digest(b[0]).should.equal(baseline[key].analysis);
				hash.digest(b[1]).should.equal(baseline[key].view);
			} finally { other.close(); second.port2.close(); }
		} finally { client.close(); channel.port2.close(); }
	});

	it("the process ends by itself once the client is closed (a script over a MessageChannel, closing only the client)", function (done) {
		// the script is ours (a string given to node's -e); the child gets its own timeout, so a port left open fails here
		var script = [
			"var wt = require('worker_threads'), fs = require('fs'), lib = require('./dist/index.js');",
			"var ch = new wt.MessageChannel(); lib.Engine.serve(ch.port2);",
			"var client = new lib.EngineClient(ch.port1);",
			"client.view('v').run({ doc : JSON.parse(fs.readFileSync(process.argv[1], 'utf8')), output : process.argv[2] }).then(function (replies) {",
			"  process.stdout.write(replies.map(function (r) { return r.kind; }).join(',') + '\\n');",
			"  client.close();",
			"});"
		].join('\n');
		var t0 = Date.now();
		cp.execFile(process.execPath, ['-e', script, path.join(__dirname, '..', CONE), CONE_OUTPUT], { cwd : path.join(__dirname, '..'), timeout : budget(15000) }, function (err, stdout) {
			try {
				should(err).be.null();
				stdout.trim().should.equal("result,refine,done");
				(Date.now() - t0).should.be.below(budget(15000));
				done();
			} catch (e) { done(e); }
		});
	});

	it("opening a view with an id already open throws, and the id is free again after close; replies for a closed view reach the client's own listener", async function () {
		var client = own(lib.EngineClient.local());
		var first = client.view("dup");
		should.throws(function () { client.view("dup"); }, function (e) { return e instanceof Error && /"dup"/.test(e.message); });
		// an automatic id is never one that is open
		client.view("view-1");
		client.view().id.should.not.equal("view-1");
		var heard = [], donePromise = new Promise(function (resolve) {
			client.listen(function (reply) { heard.push(reply); if (reply.kind == "done") resolve(); });
		});
		var viewHeard = [];
		first.listen(function (reply) { viewHeard.push(reply); });
		first.evaluate({ doc : doc(CONE), output : CONE_OUTPUT });
		first.close();
		first.close();
		await donePromise;
		kindsOf(heard).should.eql(["result", "refine", "done"]);
		heard[0].view.should.equal("dup");
		viewHeard.length.should.equal(0);
		should.throws(function () { first.evaluate({ doc : doc(CONE) }); }, /closed/);
		// the id is free again, and the new view hears its own
		var again = await client.view("dup").run({ doc : doc(CONE), output : CONE_OUTPUT });
		kindsOf(again).should.eql(["result", "refine", "done"]);
		hash.digest(again[0]).should.equal(baseline[CONE + '#' + CONE_OUTPUT].analysis);
		count(again[0].nodes, "built").should.equal(0);
	});

	it("a view reopened under a name before the old request's done: run returns only its own replies, and the old work is superseded", async function () {
		var client = own(lib.EngineClient.local()), B = 'test/fixtures/507/B-rounded-rectangle-prism.graph.json', key = B + '#slotted';
		var first = client.view("dup");
		first.evaluate({ doc : doc(CONE), output : CONE_OUTPUT, tag_ : 'old' });
		// closed and reopened at once: the old request's replies are still to come, under the same name
		first.close();
		var again = client.view("dup"), heard = [];
		again.listen(function (reply) { heard.push(reply); });
		var replies = await again.run({ doc : doc(B), output : 'slotted', tag_ : 'new' });
		// only the new request's replies, with a seq the old view never used, and the baseline's meshes of the new document
		kindsOf(replies).should.eql(["result", "refine", "done"]);
		replies.forEach(function (r) { r.tag_.should.equal('new'); r.seq.should.equal(2); });
		hash.digest(replies[0]).should.equal(baseline[key].analysis);
		hash.digest(replies[1]).should.equal(baseline[key].view);
		doneOf(replies).superseded.should.equal(false);
		// the engine saw two requests of the view: the old one (seq 1) was stopped after its result
		var old = heard.filter(function (r) { return r.tag_ == 'old'; });
		kindsOf(old).should.eql(["result", "done"]);
		old.forEach(function (r) { r.seq.should.equal(1); });
		doneOf(old).superseded.should.equal(true);
	});

	it("with the shared cache, a second view of wall-bracket and of N-stacked-rings gets the baseline's analysis mesh, as the first did (#220) @slow", async function () {
		// Graph.evaluate gives the same result on a cache hit, after the first view's view mesh built its exact shell. Until
		// #220 the shell wrote its edges' ends into the result's surfaces, and the second view's analysis mesh was another;
		// the shell now works on copies, so both views get the baseline's bytes (the limit is gone from docs/engine.md)
		for (var file of ['test/fixtures/samples/wall-bracket.graph.json', 'test/fixtures/export-open/N-stacked-rings.graph.json']) {
			var output = file.indexOf('wall-bracket') >= 0 ? 'bracket' : 'solid', key = file + '#' + output, client = own(lib.EngineClient.local());
			var a = await client.view("a").run({ doc : doc(file), output : output });
			var b = await client.view("b").run({ doc : doc(file), output : output });
			hash.digest(a[0]).should.equal(baseline[key].analysis, key + ': first view, analysis');
			hash.digest(a[1]).should.equal(baseline[key].view, key + ': first view, view');
			// from the cache: 0 nodes built, and the same analysis and view meshes as the first view's
			count(b[0].nodes, "built").should.equal(0, key);
			hash.digest(b[0]).should.equal(baseline[key].analysis, key + ': second view, analysis');
			hash.digest(b[1]).should.equal(baseline[key].view, key + ': second view, view');
		}
	});

	it("a failure after the result ends the request with a done that carries the error, never a refusal (one output and a shelf)", async function () {
		var client = own(lib.EngineClient.local()), view = client.view("v"), real = lib.Meshes.view;
		lib.Meshes.view = function () { throw new Error("no view mesh here"); };
		try {
			var one = await view.run({ doc : doc(CONE), output : CONE_OUTPUT, tag_ : 'one' });
			kindsOf(one).should.eql(["result", "done"]);
			one[0].ok.should.equal(true);
			hash.digest(one[0]).should.equal(baseline[CONE + '#' + CONE_OUTPUT].analysis);
			doneOf(one).error.should.equal("no view mesh here");
			doneOf(one).superseded.should.equal(false);
			doneOf(one).tag_.should.equal('one');
			var shelf = await view.run({ doc : doc(CONE), shelf : true });
			kindsOf(shelf).should.not.containEql("refused");
			kindsOf(shelf).slice(-2).should.eql(["shelf", "done"]);
			doneOf(shelf).error.should.equal("no view mesh here");
		} finally { lib.Meshes.view = real; }
	});

	it("an export whose request names an open view (a reserved extra) settles with its refusal", async function () {
		var client = own(lib.EngineClient.local()), view = client.view("x"), heard = [];
		view.listen(function (reply) { heard.push(reply); });
		var file = await client.export({ id : 'e1', doc : doc(CONE), output : CONE_OUTPUT, format : 'stl', view : 'x' });
		file.kind.should.equal("refused");
		file.id.should.equal('e1');
		file.error.should.match(/"view"/);
		heard.length.should.equal(0);
	});

	it("a closed client hears nothing more and its closed port takes no more", async function () {
		var client = lib.EngineClient.local(), heard = 0;
		client.listen(function () { heard++; });
		var run = client.view("v").run({ doc : doc(CONE), output : CONE_OUTPUT });
		client.close();
		client.close();
		// the run is never answered: give the engine's replies time to be dropped
		await new Promise(function (resolve) { setTimeout(resolve, 500); });
		heard.should.equal(0);
		var settled = false;
		run.then(function () { settled = true; });
		await new Promise(function (resolve) { setTimeout(resolve, 50); });
		settled.should.equal(false);
	});
});
