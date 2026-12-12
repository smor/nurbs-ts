var should = require('should');
var fs = require('fs');
var path = require('path');
var url = require('url');
var os = require('os');
var vm = require('vm');
var cp = require('child_process');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// The speed table of the check page (#194, D-07, D-08): the statistics, the edits that never repeat a value, the
// interleaving of the two builds, and one short real run of the engine over a worker_threads MessageChannel, checked
// for the scene's share, the bytes handed over and that every array's buffer is handed over and none is cloned.

var root = path.join(__dirname, '..');
var VASE = 'editor/samples/art-nouveau-vase.graph.json';
var mod = function (f) { return import(url.pathToFileURL(path.join(root, 'scripts/check-page', f)).href); };
var read = function (p) { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); };

// the files editor/samples.ts imports, which the script bundles from its root
var SAMPLE_FILES = [ 'editor/samples.ts', 'editor/sample.ts', 'test/fixtures/formats/crank.graph.json', 'test/fixtures/507/A-pin-overhanging-window.graph.json',
	'test/fixtures/507/D-six-windows.graph.json', 'test/fixtures/507/E-flush-union.graph.json' ];

describe('the check page: the speed table (#194)', function () {
	this.timeout(budget(600000));
	var S, D, B, repo, repoDirty;

	// a temporary repository holding the editor's samples, with a build that re-exports this checkout's dist/ (as
	// test/testScenePage.cjs does), so that the script, which refuses a dirty tree and a stale build, runs on a committed tree
	var makeRepo = function () {
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-speed-'));
		var git = function () { return cp.execFileSync('git', Array.prototype.slice.call(arguments), { cwd : dir, encoding : 'utf8', env : D.gitEnv() }).trim(); };
		fs.mkdirSync(path.join(dir, 'src'));
		fs.mkdirSync(path.join(dir, 'dist'));
		fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n');
		fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}\n');
		fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}\n');
		fs.writeFileSync(path.join(dir, '.gitignore'), 'dist/\nnode_modules\n');
		fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
		var copy = function (f) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive : true }); fs.copyFileSync(path.join(root, f), path.join(dir, f)); };
		SAMPLE_FILES.forEach(copy);
		var walk = function (d) { fs.readdirSync(path.join(root, d), { withFileTypes : true }).forEach(function (e) { if (e.isDirectory()) walk(d + '/' + e.name); else copy(d + '/' + e.name); }); };
		walk('editor/samples');
		git('init', '-q');
		git('add', '-A');
		git('-c', 'user.name=check-page test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Fixture for the speed test (#194)');
		var t = Date.now() / 1000;
		fs.utimesSync(path.join(dir, 'src', 'a.ts'), t - 100, t - 100);
		fs.utimesSync(path.join(dir, 'tsconfig.json'), t - 100, t - 100);
		fs.writeFileSync(path.join(dir, 'dist', 'index.js'), 'export * from ' + JSON.stringify(url.pathToFileURL(path.join(root, 'dist', 'index.js')).href) + ';\n');
		return dir;
	};

	before(async function () {
		S = await mod('speed.mjs');
		D = await mod('data.mjs');
		B = await mod('build.mjs');
		repo = makeRepo();
	});

	after(function () {
		[ repo, repoDirty ].forEach(function (d) { if (d) fs.rmSync(d, { recursive : true, force : true }); });
	});

	it('takes the median and the percentiles of a list by linear interpolation between ranks, whatever its order', function () {
		S.median([ 5, 1, 3 ]).should.equal(3);
		S.median([ 4, 1, 2, 3 ]).should.equal(2.5);
		S.percentile([ 10, 20, 30, 40, 50 ], 0.25).should.equal(20);
		S.percentile([ 10, 20, 30, 40, 50 ], 0.75).should.equal(40);
		S.percentile([ 1, 2, 3, 4 ], 0.25).should.be.approximately(1.75, 1e-12);
		S.percentile([ 7 ], 0.9).should.equal(7);
		S.percentile([], 0.5).should.be.NaN();
		S.spread([ 9, 1, 5, 3, 7 ]).should.eql({ median : 5, p25 : 3, p75 : 7 });
	});

	it('alternates the builds: before then after on even runs, after then before on odd runs (PD-10), 9 runs', function () {
		var o = S.order(9);
		o.length.should.equal(9);
		o.forEach(function (pair, j) { pair.should.eql(j % 2 == 0 ? [ 'before', 'after' ] : [ 'after', 'before' ]); });
		o.filter(function (p) { return p[0] == 'before'; }).length.should.equal(5);
		S.order(0).should.eql([]);
	});

	it('balances the added time over the order the builds ran in, from hand-made pairs with an order effect (#194)', function () {
		// 10 runs: the after build adds 8 ms to a 200 ms edit; the build that runs second is 30 ms quicker. Before-first
		// runs (even j): before 200, after 208 - 30 = 178, a difference of -22. After-first runs (odd j): after 208, before
		// 170, +38. Two runs drift: run 4 (+3 ms on both builds), run 7 (+5 on both)
		var before = [], after = [];
		for (var j = 0; j < 10; j++) {
			var drift = j == 4 ? 3 : j == 7 ? 5 : 0;
			before.push((j % 2 == 0 ? 200 : 170) + drift);
			after.push((j % 2 == 0 ? 178 : 208) + drift);
		}
		var b = S.balanced(before, after);
		b.beforeFirst.runs.should.equal(5);
		b.afterFirst.runs.should.equal(5);
		b.beforeFirst.pairDiff.median.should.equal(-22);
		b.afterFirst.pairDiff.median.should.equal(38);
		// the mean of the two orders' medians is the 8 ms the after build adds, whatever the first-run cost, over the median
		// of every before run (170 four times, 175, 200 four times, 203: 187.5)
		var base = S.median(before);
		base.should.equal(187.5);
		b.added.should.equal(8 / 187.5);
		b.beforeFirst.added.should.equal(-22 / 187.5);
		b.afterFirst.added.should.equal(38 / 187.5);
		// both orders' medians of each build
		b.beforeFirst.before.should.equal(200); b.beforeFirst.after.should.equal(178);
		b.afterFirst.before.should.equal(170); b.afterFirst.after.should.equal(208);
		b.after.should.equal((178 + 208) / 2);
		// a quantity of the after build's runs (its scene time) balanced the same way: the mean of the two orders' medians
		S.balancedMedian([ 1, 10, 2, 20, 3, 30 ]).should.equal((2 + 20) / 2);
		// an odd count cannot be balanced
		(function () { S.balanced([ 1, 2, 3 ], [ 1, 2, 3 ]); }).should.throw(/3 runs, an odd count/);
		(function () { S.balancedMedian([ 1, 2, 3 ]); }).should.throw(/3 runs: an even count is needed/);
		(function () { S.balanced([ 1, 2 ], [ 1 ]); }).should.throw(/must pair/);
		S.orderLine({ beforeFirst: b.beforeFirst, afterFirst: b.afterFirst }).should.equal('before first: 200.0 -> 178.0 ms, -11.73%; after first: 170.0 -> 208.0 ms, +20.27%');
	});

	it('lists a document\'s number nodes first, then its other numbers, and edits one value by 1 + k/1000 on a copy', function () {
		var doc = { version : 2, nodes : { a : { type : 'primitive/box', in : { width : 5, height : '@h', flags : [ 2, 'x' ] } }, h : { type : 'number', in : { value : 24 } } } };
		S.candidates(doc).map(function (p) { return p.join('.'); }).should.eql([ 'nodes.h.in.value', 'nodes.a.in.width', 'nodes.a.in.flags.0' ]);
		var d = S.editedDocument(doc, [ 'nodes', 'h', 'in', 'value' ], 5);
		d.nodes.h.in.value.should.be.approximately(24 * 1.005, 1e-12);
		doc.nodes.h.in.value.should.equal(24);
		S.candidates({ version : 2, nodes : { a : { type : 'primitive/box', in : { width : 5, depth : 4 } } } }).map(function (p) { return p.join('.'); }).should.eql([ 'nodes.a.in.width', 'nodes.a.in.depth' ]);
	});

	it('edits the first number written in a text, such as a freeform profile, and names an edit given by hand', function () {
		var doc = { version : 2, nodes : { v : { type : 'freeform/vessel', in : { outer : '17 0; 23.2 3.9', height : 4 } } } };
		S.editedDocument(doc, [ 'nodes', 'v', 'in', 'outer' ], 10).nodes.v.in.outer.should.equal('17.17 0; 23.2 3.9');
		S.editedDocument(doc, [ 'nodes', 'v', 'in', 'outer' ], 1).nodes.v.in.outer.should.equal('17.017 0; 23.2 3.9');
		doc.nodes.v.in.outer.should.equal('17 0; 23.2 3.9');
		S.editedDocument(doc, [ 'nodes', 'v', 'in', 'height' ], 10).nodes.v.in.height.should.be.approximately(4.04, 1e-12);
	});

	it('edits the vase 9 times to 9 values never used before, each giving a mesh no other edit gives @slow', async function () {
		var doc = read(VASE), p = S.candidates(doc)[0];
		doc.nodes[p[1]].type.should.equal('number');
		var values = [], digests = new Set(), client = lib.EngineClient.local(), view = client.view('edits');
		try {
			var one = async function (d) {
				var replies = await view.run({ doc : d });
				var r = replies.filter(function (x) { return x.kind == 'result'; })[0];
				should(r).not.be.undefined();
				return hash.digest(r);
			};
			digests.add(await one(doc));
			for (var k = 1; k <= 9; k++) {
				var d = S.editedDocument(doc, p, k);
				values.push(d.nodes[p[1]].in.value);
				digests.add(await one(d));
			}
		} finally {
			client.close();
		}
		new Set(values).size.should.equal(9);
		digests.size.should.equal(10);
	});

	it('refuses fewer than 8 runs, an odd count and a dirty tree, and names what it is missing', async function () {
		var message = async function (argv) { try { await S.run(argv); } catch (e) { return e.message; } return null; };
		(await message([ '--root', repo, '--before', repo, '--runs', '6' ])).should.match(/refused: 6 runs; at least 8 are needed, an even count/);
		// each build must run first in as many runs as the other (the owner's decision of 2026-12-12 on #194)
		(await message([ '--root', repo, '--before', repo, '--runs', '41' ])).should.match(/refused: 41 runs; an odd count: each build must run first in as many runs as the other/);
		should(S.runsRefusal(42)).be.null();
		should(S.runsRefusal(8)).be.null();
		(await message([ '--root', repo ])).should.match(/--before/);
		(await message([ '--root', repo, '--before', repo, '--edit', 'nodes.h.in.value' ])).should.match(/give --only/);
		(await message([ '--root', repo, '--before', repo, '--only', 'No such sample' ])).should.match(/no sample is titled/);
		repoDirty = makeRepo();
		fs.writeFileSync(path.join(repoDirty, 'stray.txt'), 'not committed\n');
		(await message([ '--root', repoDirty, '--before', repo ])).should.match(/uncommitted changes/);
	});

	it('a real run on "Fern sprout" gives finite times, a share between 0 and 1, every buffer handed over, the corner normals in every scene and as many wrapped Parts.of calls as mesh replies @slow', async function () {
		var out = await S.run([ '--root', repo, '--before', repo, '--runs', '8', '--only', 'Fern sprout' ]);
		var d = out.data;
		d.samples.length.should.equal(1);
		var r = d.samples[0];
		r.title.should.equal('Fern sprout');
		should(r.edit).not.be.null();
		d.runs.should.equal(8);
		[ r.before, r.after ].forEach(function (t) {
			t.all.length.should.equal(8);
			t.all.forEach(function (x) { Number.isFinite(x).should.be.true(); x.should.be.above(0); });
			t.median.should.be.within(t.p25, t.p75);
			Number.isFinite(t.p75).should.be.true();
		});
		r.share.all.length.should.equal(8);
		r.share.median.should.be.above(0).and.below(1);
		r.share.all.forEach(function (x) { Number.isFinite(x).should.be.true(); x.should.be.above(0); });
		// the verdict is the whole edit (the owner, 2026-12-11), balanced over the order the builds ran in (the owner,
		// 2026-12-12): the mean of the two orders' median paired differences over the before median, with both orders kept
		var pairs = r.after.all.map(function (x, i) { return x - r.before.all[i]; });
		var even = pairs.filter(function (_, i) { return i % 2 == 0; }), odd = pairs.filter(function (_, i) { return i % 2 == 1; });
		r.added.should.equal((S.median(even) + S.median(odd)) / 2 / r.before.median);
		r.addedOk.should.equal(r.added <= 0.05);
		r.orders.beforeFirst.runs.should.equal(4);
		r.orders.afterFirst.runs.should.equal(4);
		r.orders.beforeFirst.pairDiff.median.should.equal(S.median(even));
		r.orders.afterFirst.pairDiff.median.should.equal(S.median(odd));
		r.orders.beforeFirst.before.should.equal(S.median(r.before.all.filter(function (_, i) { return i % 2 == 0; })));
		r.orders.afterFirst.after.should.equal(S.median(r.after.all.filter(function (_, i) { return i % 2 == 1; })));
		r.sceneMs.balanced.should.equal(S.balancedMedian(r.sceneMs.all));
		r.share.balanced.should.equal(S.balancedMedian(r.share.all));
		// the record the page reads passes its own check (build.mjs speedData), and one whose added time is changed does not
		var file = path.join(os.tmpdir(), 'speed-' + process.pid + '.json');
		try {
			fs.writeFileSync(file, JSON.stringify(d));
			B.speedData(file).samples[0].added.should.equal(r.added);
			fs.writeFileSync(file, JSON.stringify(Object.assign({}, d, { samples: [ Object.assign({}, r, { added: r.added + 0.01 }) ] })));
			(function () { B.speedData(file); }).should.throw(/speed.json gives added .* for "Fern sprout", but its runs give/);
			fs.writeFileSync(file, JSON.stringify(Object.assign({}, d, { samples: [ Object.assign({}, r, { orders: { beforeFirst: r.orders.afterFirst, afterFirst: r.orders.beforeFirst } }) ] })));
			(function () { B.speedData(file); }).should.throw(/speed.json gives orders/);
		} finally { fs.rmSync(file, { force: true }); }
		should(r.shareOk).be.undefined();
		// each build in a Node process of its own, neither this one (the owner, 2026-12-11)
		r.processes.before.should.not.equal(r.processes.after);
		[ r.processes.before, r.processes.after ].should.not.containEql(process.pid);
		r.transferred.should.eql({ ok : true, reason : null });
		r.transferredBefore.ok.should.be.true();
		r.distinct.should.be.true();
		// the timers wrapped every Parts.of call the engine made, and the engine made one per reply that carries a mesh
		r.wrapped.meshReplies.should.be.above(0);
		r.wrapped.calls.should.equal(r.wrapped.meshReplies);
		// every scene read with Scenes.parts keeps every corner's exact normal, so the timed calls wrote them; they travel
		// with the scene: at least its triangles' indices, 3 corners of 4 bytes, 12 bytes per triangle of the reply's mesh, in the
		// scene's own buffer (the corner normals are only those that are not their vertex's NORMAL, so they set no lower bound)
		r.cornerNormals.should.be.true();
		r.bytes.after.triangles.should.be.above(1000);
		r.bytes.after.scene.should.be.aboveOrEqual(12 * r.bytes.after.triangles);
		r.bytes.after.flat.should.equal(r.bytes.before.flat);
		r.bytes.after.total.should.equal(r.bytes.after.flat + r.bytes.after.scene);
		// the data's machine line and the page that shows it
		d.machine.cpu.should.be.a.String();
		d.machine.node.should.equal(process.version);
		var html = B.page({ commit : d.commit, before : d.before, sameCommit : false, gate : null, docs : [], speed : d }, { title : 'x' });
		html.should.containEql('id="speed-band"');
		html.should.not.containEql('<!--speed-->');
		var bare = B.page({ commit : d.commit, before : d.before, sameCommit : false, gate : null, docs : [] }, { title : 'x' });
		bare.should.not.containEql('speed-band');
		// every inline script of the page still compiles
		var scripts = html.match(/<script>[\s\S]*?<\/script>/g);
		scripts.length.should.be.above(0);
		scripts.forEach(function (s) { new vm.Script(s.slice(8, -9)); });
	});

	it('gives transferred.ok false, naming the field, when a reply\'s buffer is left out of its transfer list @slow', async function () {
		var samples = await S.loadSamples(repo), sample = samples.filter(function (s) { return s.title == 'Box less a cone, rounded'; })[0];
		should(sample).not.be.undefined();
		var found = await S.findEdit(lib, sample.doc, false, 1);
		should(found.edit).not.be.null();
		var libs = { before : lib, after : lib };
		var whole = await S.measureSample(sample, libs, { runs : 2, warmups : 0, edit : found.edit });
		whole.transferred.should.eql({ ok : true, reason : null });
		// a port that drops the first buffer of every list
		var bad = await S.measureSample(sample, libs, { runs : 2, warmups : 0, edit : found.edit, filter : function (t) { return t.slice(1); } });
		bad.transferred.ok.should.be.false();
		bad.transferred.reason.should.match(/the field \S+ \(\d+ bytes\) is not in the transfer list/);
		bad.transferredBefore.ok.should.be.true();
		// a list that holds a buffer twice
		var twice = await S.measureSample(sample, libs, { runs : 2, warmups : 0, edit : found.edit, filter : function (t) { return t.concat(t.slice(0, 1)); } });
		twice.transferred.ok.should.be.false();
		twice.transferred.reason.should.match(/listed twice/);
	});

	it('warms each session\'s engine up once before its first run, untimed and not counted as the scene (#194)', async function () {
		var P = lib.Parts, w = S.wrapParts(lib), wrappedOf = P.of, built = 0, sess = null;
		P.of = function () { built++; return wrappedOf.apply(P, arguments); };
		try {
			sess = S.session(lib, w.stats, null);
			var warm = await sess.warmup();
			// the warm-up ran the scene path: a shelf of two outputs (two scenes each) and one output (two scenes)
			built.should.equal(6);
			warm.replies.should.be.above(4);
			warm.ms.should.be.above(0);
			// and none of it was counted
			warm.sceneCounted.should.equal(0);
			warm.callsCounted.should.equal(0);
			w.stats.acc.should.equal(0);
			w.stats.calls.should.equal(0);
			// a run after it is counted as before, and the warm-up's view kept nothing the timed view could take
			var doc = JSON.parse(JSON.stringify(S.WARMUP_DOC));
			doc.nodes.a.in.width = 31;
			var r = await sess.run(doc, true);
			(r.error === undefined).should.be.true(String(r.error));
			r.scene.should.be.above(0);
			r.calls.should.equal(4, 'both outputs built on the timed view: A changed, and B was kept only on the warm-up view');
			// counted from the run's start: what it spent until its redraw reply, and then its view parts
			w.stats.acc.should.be.aboveOrEqual(r.scene);
		} finally {
			if (sess !== null) await sess.close();
			P.of = wrappedOf; w.restore();
		}
	});

	it('answers every viewer example once, untimed, before it times any (#194)', async function () {
		var rows = await S.viewerSceneTimes(path.join(__dirname, '..'), { runs : 1, warmups : 0, only : 'circle' });
		rows.warmup.examples.should.equal(1);
		rows.warmup.sceneMs.should.be.above(0);
		rows.length.should.equal(1);
		rows[0].sceneMs.all.length.should.equal(1, 'the warm-up answer is not among the timed ones');
	});

	it('times the copies and surface checks of the kept scenes with the scene, when the build has them (#194)', async function () {
		var K = await S.loadKept(path.join(__dirname, '..'));
		(K !== null).should.be.true('this build keeps scenes');
		var copy = K.copy, surfaces = K.surfaces, w = S.wrapParts(lib, K);
		try {
			K.copy.should.not.equal(copy); K.surfaces.should.not.equal(surfaces);
			var d = read('test/fixtures/formats/cone-cut.graph.json'), g = new lib.Graph(), r = g.evaluate(d, { output : Object.keys(d.outputs)[0] });
			var scene = lib.Parts.of('v', r, lib.Meshes.analysis(r)).scene;
			K.copy(scene); K.surfaces(r.result.faces);
			w.stats.acc.should.equal(0, 'not counted while inactive');
			w.stats.active = true;
			var c = K.copy(scene), n = K.surfaces(r.result.faces);
			w.stats.acc.should.be.above(0);
			w.stats.calls.should.equal(0, 'only Parts.of is counted as a scene built');
			// the copy is the scene, in buffers of its own
			JSON.stringify(c.gltf).should.equal(JSON.stringify(scene.gltf));
			Buffer.compare(Buffer.from(c.buffers[0]), Buffer.from(scene.buffers[0])).should.equal(0);
			(c.buffers[0] === scene.buffers[0]).should.be.false();
			n.length.should.be.above(r.result.faces.length);
		} finally { w.restore(); }
		K.copy.should.equal(copy); K.surfaces.should.equal(surfaces);
		should(await S.loadKept(path.join(__dirname, 'no-such-build'))).equal(null);
	});

	it('wraps Parts.lines and Parts.of with timers that count only while active, and restores them', function () {
		var P = lib.Parts, lines = P.lines, of = P.of, w = S.wrapParts(lib);
		try {
			P.lines.should.not.equal(lines);
			var d = read('test/fixtures/formats/cone-cut.graph.json'), g = new lib.Graph(), r = g.evaluate(d, { output : Object.keys(d.outputs)[0] }), m = lib.Meshes.analysis(r);
			P.of('v', r, m);
			w.stats.acc.should.equal(0);
			w.stats.calls.should.equal(0);
			w.stats.active = true;
			P.of('v', r, m);
			// Parts.of without lines calls Parts.lines inside: counted once, in the outer call
			w.stats.calls.should.equal(1);
			w.stats.acc.should.be.above(0);
			w.stats.depth.should.equal(0);
		} finally {
			w.restore();
		}
		P.lines.should.equal(lines);
		P.of.should.equal(of);
	});
});
