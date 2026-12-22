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
