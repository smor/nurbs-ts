var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');

// The engine's preview request (#650, slice 4; src/engine): `{ kind : "preview" }` is answered with the output's preview
// tree, the one `Graph.previewTree` gives, or with why the document cannot be read; it starts and stops no evaluation. The
// editor sends it to an engine of its own, so that the page's thread solves no sketch while a value moves.

var ROOT = path.join(__dirname, '..');
var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var strip = function (t) { return JSON.parse(JSON.stringify(t)); };
var POTTERY = 'editor/samples/ceramics/italy-by-period.graph.json';
var PLATE = 'editor/samples/sketched-plate.graph.json', BRACKET = 'test/fixtures/samples/wall-bracket.graph.json', VINE = 'editor/samples/vine-column.graph.json';

describe('the engine\'s preview request (#650)', function () {
	this.timeout(budget(120000));

	it('answers with the tree Graph.previewTree gives, for one output or the first, through a real message port', async function () {
		var client = lib.EngineClient.local(), view = client.view('trees');
		var cases = [ [ PLATE, undefined ], [ BRACKET, undefined ], [ VINE, 'column' ] ];
		for (var c of cases) {
			var d = doc(c[0]), r = await view.preview(c[1] == null ? { doc : d } : { doc : d, output : c[1] });
			r.kind.should.equal('preview');
			r.ok.should.equal(true, c[0]);
			r.view.should.equal('trees');
			r.ms.should.be.aboveOrEqual(0);
			strip(r.tree).should.eql(strip(new lib.Graph().previewTree(d, c[1] == null ? {} : { output : c[1] })), c[0]);
			r.tree.leaves.length.should.be.above(0);
		}
	});

	it('answers outputs "all" with every output\'s tree, each the one Graph.previewTree gives, keyed by output (#650, slice 6)', async function () {
		var view = lib.EngineClient.local().view('shelf'), d = doc('test/fixtures/batten-bracket-holes.graph.json');
		var r = await view.preview({ doc : d, outputs : 'all' });
		r.ok.should.equal(true);
		Object.keys(r.trees).should.eql(Object.keys(d.outputs));
		Object.keys(d.outputs).forEach(function (o) { strip(r.trees[o]).should.eql(strip(new lib.Graph().previewTree(d, { output : o })), o); });
		strip(r.tree).should.eql(strip(r.trees[Object.keys(d.outputs)[0]]), 'the first output\'s tree as tree');
		var bad = await view.preview({ doc : d, outputs : 'some' });
		bad.kind.should.equal('refused');
		bad.error.should.match(/outputs "some" is not "all"/);
	});

	it('follows a value: each seq\'s reply holds the tree at that value, the newest last', async function () {
		var client = lib.EngineClient.local(), view = client.view('drag');
		var widths = [ 60, 62, 64 ], got = await Promise.all(widths.map(function (w) {
			var d = doc(PLATE); d.nodes.length.in.value = w;
			return view.preview({ doc : d });
		}));
		got.map(function (r) { return r.seq; }).should.eql([ 1, 2, 3 ]);
		got.forEach(function (r, i) {
			var d = doc(PLATE); d.nodes.length.in.value = widths[i];
			strip(r.tree).should.eql(strip(new lib.Graph().previewTree(d)));
		});
		// the sketched plate's length is the extrusion's region: the trees differ from one value to the next
		JSON.stringify(got[0].tree).should.not.equal(JSON.stringify(got[2].tree));
	});

	it('says why a document cannot be read, and refuses a malformed request', async function () {
		var client = lib.EngineClient.local(), view = client.view('bad');
		var d = doc(PLATE); d.nodes.plate.in.height = '@nowhere';
		var r = await view.preview({ doc : d });
		r.kind.should.equal('preview');
		r.ok.should.equal(false);
		r.error.should.match(/nowhere/);
		var engine = new lib.Engine(), replies = [];
		await engine.handle({ kind : 'preview', view : 'x', seq : 'one', doc : {} }, function (m) { replies.push(m); });
		await engine.handle({ kind : 'preview', view : 'x', seq : 1, doc : doc(PLATE), tree : 1 }, function (m) { replies.push(m); });
		replies.map(function (m) { return m.kind; }).should.eql([ 'refused', 'refused' ]);
		replies[0].error.should.match(/seq/);
		replies[1].error.should.match(/"tree" is used by the protocol/);
	});

	// Auto's trial (#650 slice 7e) asks the same document again and again, and is to cost what a value that changes one
	// piece costs: with `afresh`, the engine solves one sketch again as such a value would (the one of the most entities
	// and constraints), not taking its cache's solve; the trees are the same, and the cache is left as it was.
	it('a preview with afresh solves one sketch again, the trees the same and the cache as it was; without it, none @slow', async function () {
		this.timeout(budget(120000));
		var d = doc(POTTERY), engine = new lib.Engine();
		var ask = async function (afresh) {
			var replies = [], before = lib.Model.sketchSolves;
			await engine.handle(Object.assign({ kind : 'preview', view : 'shelf', seq : 1, doc : d, outputs : 'all' }, afresh ? { afresh : true } : {}), function (m) { replies.push(m); });
			replies.length.should.equal(1);
			replies[0].ok.should.equal(true, replies[0].error);
			should(replies[0].afresh).equal(undefined, 'a field of the request, not an extra copied into the reply');
			return { trees : strip(replies[0].trees), solved : lib.Model.sketchSolves - before };
		};
		var first = await ask(false);
		Object.keys(first.trees).length.should.equal(Object.keys(d.outputs).length);
		first.solved.should.be.above(1, 'the first preview solves every sketch');
		var again = await ask(false), trial = await ask(true), after = await ask(false);
		again.solved.should.equal(0, 'the same document again: every solve from the cache');
		trial.solved.should.equal(1, 'a trial: one sketch solved again');
		after.solved.should.equal(0, 'the cache left as it was');
		trial.trees.should.eql(first.trees, 'the same trees');
		// (the request's field is the protocol's: refused when it is not true, never copied into the reply as an extra)
		var refused = [];
		await engine.handle({ kind : 'preview', view : 'x', seq : 1, doc : d, outputs : 'all', afresh : 1 }, function (m) { refused.push(m); });
		refused[0].kind.should.equal('refused');
		refused[0].error.should.match(/afresh/);
	});

	// `Graph.previewTree` reads a compiled model document (version 1) too: `afresh` is passed on for it as for a graph
	// document (a review's finding on #718).
	it('Graph.previewTree solves one sketch again with afresh for a model document too, the tree the same', function () {
		this.timeout(budget(60000));
		var d = doc(POTTERY), output = Object.keys(d.outputs)[0], model = lib.Graph.compile(d, { output : output }), g = new lib.Graph();
		model.version.should.equal(1);
		var count = function (f) { var before = lib.Model.sketchSolves, t = f(); return { t : strip(t), solved : lib.Model.sketchSolves - before }; };
		var first = count(function () { return g.previewTree(model); });
		should.not.exist(first.t.unsupported);
		first.solved.should.be.above(0, 'its sketches solved');
		count(function () { return g.previewTree(model); }).solved.should.equal(0, 'the same again: from the cache');
		var trial = count(function () { return g.previewTree(model, { afresh : true }); });
		trial.solved.should.equal(1, 'with afresh: one sketch solved again');
		trial.t.should.eql(first.t, 'the same tree');
		count(function () { return g.previewTree(model); }).solved.should.equal(0, 'the cache as it was');
	});

	it('starts and stops no evaluation: an evaluation of the same view runs to its view mesh with previews sent between', async function () {
		var client = lib.EngineClient.local(), view = client.view('both');
		var run = view.run({ doc : doc(BRACKET) });
		var trees = await Promise.all([ view.preview({ doc : doc(BRACKET) }), view.preview({ doc : doc(BRACKET) }) ]);
		var replies = await run;
		trees.every(function (t) { return t.ok; }).should.equal(true);
		replies.map(function (m) { return m.kind; }).should.eql([ 'result', 'refine', 'done' ]);
		replies[2].superseded.should.equal(false);
	});
});
