// gate:fast draws: editor/auto.ts editor/autoView.ts editor/rays.ts editor/viewStatus.ts editor/samples.ts src/engine/ src/model/RayPlans.ts src/model/Model.ts
var should = require('should');
var fs = require('fs'), path = require('path');
var esbuild = require('esbuild');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');

// Auto, the View menu's default (#650, slice 7; editor/auto.ts, editor/autoView.ts, editor/rays.ts): how it decides per part
// from latencies measured on the device (the chooser), how the rays' feed applies its verdicts, and what it changes in the
// editor's requests (#640: a view mesh only where the mesh is drawn), driven end to end with a real engine in this process,
// the editor's own planner and feed, and a stand-in GPU adapter (the gate's Chrome is a software GPU, where Auto draws the
// mesh: test/testEditorView.cjs). The latencies a real GPU gives are measured by the Rays adapter's spec on SwiftShader and
// by hand on a GPU (tools/exact-view/auto.cjs).

var ROOT = path.join(__dirname, '..');
var E, S;
// the page's RayPlans.plan calls (#650 slice 7e): the feed's bundle reads the library through a stand-in that counts them
// (the preview worker's planner, editor/shelfPlanning.ts, is bundled apart, with the library as it is)
var pagePlans = { n : 0, lib : lib };
var countPlans = { name : 'count-plans', setup : function (b) {
	b.onResolve({ filter : /\/src\/index\.js$/ }, function (a) { return a.importer.indexOf(path.join(ROOT, 'editor')) == 0 ? { path : 'library', namespace : 'counted' } : undefined; });
	b.onLoad({ filter : /.*/, namespace : 'counted' }, function () {
		return { contents : 'const lib = globalThis.__pagePlans.lib; module.exports = Object.assign({}, lib, { RayPlans : Object.assign({}, lib.RayPlans, { plan : function () { globalThis.__pagePlans.n++; return lib.RayPlans.plan.apply(null, arguments); } }) });', loader : 'js' };
	});
} };
before(async function () {
	globalThis.__pagePlans = pagePlans;
	var out = await esbuild.build({ stdin : { contents : 'export * from "./rays.ts"; export * from "./auto.ts"; export * from "./autoView.ts"; export * from "./viewStatus.ts";', resolveDir : path.join(ROOT, 'editor'), loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error', plugins : [countPlans] });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	E = m.exports;
	var planner = esbuild.buildSync({ entryPoints : [ path.join(ROOT, 'editor', 'shelfPlanning.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var n = { exports : {} };
	new Function('module', 'exports', 'require', planner.outputFiles[0].text)(n, n.exports, require);
	S = n.exports;
});

var docOf = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var BRACKET = 'test/fixtures/samples/wall-bracket.graph.json', VINE = 'test/fixtures/samples/vine-column.graph.json', BATTENS = 'test/fixtures/batten-bracket-holes.graph.json';
/** The uniform vectors a plan may take on the stand-in device (a GPU's typical 1024, less the rays' own 64). */
var MAX = 960;
var flush = function () { return new Promise(function (ok) { setImmediate(function () { setImmediate(ok); }); }); };
var settle = async function () { for (var i = 0; i < 12; i++) await flush(); };
// waits on events, not on time: `when(cond)` is kept at the first `poke()` (called where the event happens: a sample, an
// ask) after which `cond` holds; a wait whose event never comes ends at mocha's timeout
var events = function () {
	var waits = [];
	return {
		when : function (cond) { return cond() ? Promise.resolve() : new Promise(function (ok) { waits.push({ cond : cond, ok : ok }); }); },
		poke : function () { waits = waits.filter(function (w) { if (!w.cond()) return true; w.ok(); return false; }); }
	};
};
// the preview engine as the feed sees it: a graph of its own, answering a turn later
var trees = function () {
	var g = new lib.Graph();
	var f = function (doc, output) { f.asked++; return new Promise(function (ok) { setImmediate(function () { try { ok({ tree : g.previewTree(doc, output == null ? {} : { output : output }) }); } catch (e) { ok({ error : e.message }); } }); }); };
	f.asked = 0;
	return f;
};
// the preview engine's shelf as the feed sees it (#650 slice 7e): every output's tree, planned by the worker's own planner
// (editor/shelfPlanning.ts, a cache kept between values as the worker keeps one), answering a turn later
var shelfTrees = function () {
	var g = new lib.Graph(), cache = new S.ShelfPlanCache();
	var f = function (text, maxVectors, trial) {
		var doc = JSON.parse(text);
		f.asked++;
		f.trials.push(trial === true);
		var t = g.previewTrees(doc), p = S.planShelf(t, (doc.view || {}).shelf || null, maxVectors, cache, trial === true);
		return new Promise(function (ok) { setImmediate(function () { ok(p.unsupported != null ? { unsupported : p.unsupported, ms : 2 } : { plan : p, ms : 2 }); }); });
	};
	f.asked = 0;
	f.trials = [];
	f.cache = cache;
	return f;
};
// a stand-in GPU Rays adapter that draws: what it shows, whether it is on screen, the frame it takes (ms, or null for no
// answer), its losses (lose/restore), a shader failure, the GPU's end of a drag's picture (`finished`, held with `hold`).
// Like the real adapter, each show, and each change of activation, calls its `onChange`, which feedOf wires as main.tsx
// does: the feed's retry, a microtask later
var gpu = function (frame) {
	var f = { part : null, active : false, lost : false, losses_ : 0, broken : null, frames : 0, frame : frame, held : null, shown : [], changes : 0, onChange : null };
	var changed = function () { f.changes++; if (f.onChange != null) f.onChange(); };
	f.show = function (p) { f.part = p; f.shown.push(p); changed(); };
	f.activate = function (on) { if (on == f.active) return; f.active = on; changed(); };
	f.drawing = function () { return f.active && !f.lost && f.part != null && f.part.unsupported == null && f.broken == null && f.compiling == null; };
	// a program that compiles for long (`compile()`, then `compiled()`): not drawing meanwhile, and its frame timed after, as RaysAdapter.frameTime waits
	f.compiling = null;
	f.compile = function () { f.compiling = []; };
	f.compiled = function () { var w = f.compiling; f.compiling = null; changed(); w.forEach(function (ok) { ok(); }); };
	f.moving = function () {};
	f.looks = function (looks, box) { f.box = box; };
	f.volume = function () { return Promise.resolve(f.drawing() ? { volume : 1 } : null); };
	f.maxVectors = function () { return f.lost ? null : MAX; };
	// (a frame as RaysAdapter.frameTime gives it: { ms }, or why none; `frame` null stands for a GPU that never finishes)
	f.frameTime = function () {
		if (f.compiling != null) return new Promise(function (ok) { f.compiling.push(ok); }).then(f.frameTime);
		f.frames++;
		if (f.lost) return Promise.resolve({ missed : 'lost' });
		if (!f.drawing()) return Promise.resolve({ missed : 'none' });
		var ms = typeof f.frame == 'function' ? f.frame() : f.frame;
		return Promise.resolve(ms == null ? { missed : 'timeout' } : typeof ms == 'object' ? ms : { ms : ms });
	};
	f.finished = function () { var at = Date.now(); if (f.held != null) return new Promise(function (ok) { f.held.push(function (dt) { ok(require('perf_hooks').performance.now() + (dt || 0)); }); }); return Promise.resolve(require('perf_hooks').performance.now()); };
	f.losses = function () { return f.losses_; };
	f.failure = function () { return f.broken; };
	f.lose = function () { f.lost = true; f.losses_++; };
	f.restore = function () { f.lost = false; };
	return f;
};
// a page that is quiet as soon as the part is drawn (the editor's pageQuiet times its event loop's turns), checked every
// 2 ms, never past 5 s
var quietNow = function (ready) { return new Promise(function (ok) { var until = Date.now() + 5000; (function turn() { if (ready()) ok(true); else if (Date.now() > until) ok(false); else setTimeout(turn, 2); })(); }); };
var feedOf = function (rays, chooser) {
	var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, chooser, quietNow);
	rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
	return feed;
};
var recordOf = function (doc, output) { return function () { return { doc : JSON.stringify(doc), output : output }; }; };

describe('Auto\'s chooser decides per part from latencies measured on the device (#650, slice 7)', function () {
	it('holds a part on trial for AUTO_PROBES latencies, then draws it by rays at or under the 35 ms bar and as the mesh above it', function () {
		E.AUTO_BAR_MS.should.equal(35);
		// the View menu's words under Auto say once that the mesh is drawn (the Rays note's own words end with it)
		E.autoWords({ rays : false, reason : E.AUTO_PREVIEWS + ': the mesh is drawn' }).should.equal('Drawn as the mesh: ' + E.AUTO_PREVIEWS);
		E.autoWords({ rays : false, reason : 'this browser gives no WebGL 2 context, so the mesh is drawn' }).should.equal('Drawn as the mesh: this browser gives no WebGL 2 context');
		E.autoWords({ rays : false, reason : "the GPU dropped the rays' drawing context: the mesh is drawn until it is back" }).should.equal("Drawn as the mesh: the GPU dropped the rays' drawing context, until it is back");
		E.autoWords({ rays : false, reason : "the mesh is drawn while the rays' shader is built" }).should.equal("Drawn as the mesh while the rays' shader is built");
		E.autoWords({ rays : true, ms : 26.6 }).should.equal('Drawn by rays, from the exact formulas: about 27 ms (estimated) from a value to the picture here (the bar is 35 ms)');
		E.autoWords({ rays : true, ms : 26.6, estimated : false }).should.equal('Drawn by rays, from the exact formulas: about 27 ms from a value to the picture here (the bar is 35 ms)');
		E.AUTO_PROBES.should.equal(3);
		var c = new E.AutoChooser();
		c.verdict('vine').kind.should.equal('trial');
		c.sample('vine', 26).kind.should.equal('trial');
		c.sample('vine', 27).kind.should.equal('trial');
		c.sample('vine', 35).kind.should.equal('rays', 'median 27 ms');
		c.pending('vine').should.equal(false, 'under the bar: not pending');
		// within AUTO_TRIAL_BAND_MS past the bar: starts on rays, pending until its drags judge it
		E.AUTO_TRIAL_BAND_MS.should.equal(8);
		c.sample('krater', 34); c.sample('krater', 43);
		c.sample('krater', 40).kind.should.equal('rays', 'median 40 ms, within the band');
		c.pending('krater').should.equal(true);
		E.autoWords({ rays : true, ms : 40, pending : true, timesDrag : true }).should.equal('Drawn by rays, from the exact formulas: about 40 ms (estimated, past the bar: its first drags decide) from a value to the picture here (the bar is 35 ms)');
		E.autoWords({ rays : true, ms : 40, pending : true, timesDrag : false }).should.equal('Drawn by rays, from the exact formulas: about 40 ms (estimated, past the bar) from a value to the picture here (the bar is 35 ms)', 'no drags promised where none is timed (the shelf)');
		E.autoWords({ rays : true, ms : 24, live : true }).should.equal('Drawn by rays, from the exact formulas: about 24 ms to draw a value here (estimated; the bar is 35 ms)');
		c.sample('far', 34); c.sample('far', 44);
		var v = c.sample('far', 44);
		v.kind.should.equal('mesh', 'median 44 ms, past the band');
		v.reason.should.match(/44 ms.*35 ms bar/);
		// non-finite or negative latencies are not measures
		c.sample('x', NaN).kind.should.equal('trial'); c.sample('x', -1); c.sample('x', Infinity);
		c.judged('x').should.equal(false);
	});

	it('holds a part on rays to the 35 ms bar by its real drags: the median of its latest AUTO_WINDOW values, AUTO_DRAG_SHARE at most from each drag (so three drags or more, none a majority), past the bar sends it to the mesh, for good', function () {
		E.AUTO_WINDOW.should.equal(7);
		E.AUTO_DRAG_SHARE.should.equal(3);
		E.AUTO_DRAGS.should.equal(3);
		should.not.exist(E.AUTO_LEAVE_MS, 'no hysteresis: the mesh is final');
		var drag = function (c, k, n, xs) { return xs.map(function (x) { return c.sample(k, x, { drag : n, measured : true }).kind; }); };
		var c = new E.AutoChooser();
		[30, 31, 32].forEach(function (x) { c.sample('p', x); });
		c.verdict('p').kind.should.equal('rays');
		// one slow drag, however long, never decides alone
		for (var i = 0; i < 20; i++) c.sample('p', 90, { drag : 1, measured : true }).kind.should.equal('rays');
		// nor with one value of the next drag: its share is 3 of the window, which holds 4 values from 2 drags
		c.sample('p', 20, { drag : 2, measured : true }).kind.should.equal('rays', 'a slow drag plus one value of the next does not decide');
		c.latency('p').should.equal(90);
		// 4 slow values and 3 fast do not decide: the slow drag gives 3, the window is not full
		drag(c, 'p', 2, [20, 20]).should.eql(['rays', 'rays']);
		c.pending('p').should.equal(false);
		// a third drag fills it: 3 slow, 3 fast and its value; a fast one keeps the part on rays (median 20)
		drag(c, 'p', 3, [20]).should.eql(['rays'], 'the slow drag holds no majority');
		// three slow drags in a row: the median past the bar, the mesh for good
		var m = new E.AutoChooser();
		[30, 31, 32].forEach(function (x) { m.sample('m', x); });
		drag(m, 'm', 1, [90, 90, 90, 90]); drag(m, 'm', 2, [20, 20, 20]);
		var v = drag(m, 'm', 3, [90])[0];
		v.should.equal('mesh', 'slow values from two of three drags: median 90');
		m.verdict('m').reason.should.match(/drags took 90 ms.*35 ms bar/);
		for (var j = 0; j < 20; j++) m.sample('m', 10, { drag : 4, measured : true }).kind.should.equal('mesh', 'final');
		// many short drags judge a part once seven values from three drags or more are in: drags of 2 values each
		var q = new E.AutoChooser();
		[38, 39, 40].forEach(function (x) { q.sample('q', x); });
		q.pending('q').should.equal(true, 'within the band: pending');
		drag(q, 'q', 1, [24, 24]).concat(drag(q, 'q', 2, [24, 24]), drag(q, 'q', 3, [24, 24])).every(function (k) { return k == 'rays'; }).should.equal(true);
		q.pending('q').should.equal(true, 'six values: not judged yet');
		drag(q, 'q', 4, [24]);
		q.pending('q').should.equal(false, 'seven values from four drags of two: judged');
		q.verdict('q').kind.should.equal('rays');
		// and short slow drags send a pending part to the mesh
		var s = new E.AutoChooser();
		[38, 39, 40].forEach(function (x) { s.sample('s', x); });
		drag(s, 's', 1, [41, 42, 41]); drag(s, 's', 2, [40, 41, 42]);
		drag(s, 's', 3, [41]).should.eql(['mesh']);
		// the window reaches back over drags; a drag's values past its share are not judged
		var o = new E.AutoChooser();
		[30, 31, 32].forEach(function (x) { o.sample('o', x); });
		drag(o, 'o', 4, [20, 20, 20, 20, 20, 20]);
		drag(o, 'o', 5, [36, 36, 36]).should.eql(['rays', 'rays', 'rays']);
		drag(o, 'o', 6, [20]).should.eql(['rays']);
		o.latency('o').should.equal(20, 'three of drag 4 (its share), three of drag 5, one of drag 6: median 20');
		drag(o, 'o', 7, [36]);
		o.latency('o').should.equal(36, 'the window moves on: two of drag 4, three of drag 5, one of drag 6, one of drag 7');
		o.verdict('o').kind.should.equal('mesh');
		// a part never timed at rest is judged by its drags too
		var r = new E.AutoChooser();
		drag(r, 'r', 1, [24, 25, 26, 24]);
		drag(r, 'r', 2, [24, 25, 24]).should.eql(['trial', 'trial', 'trial']);
		drag(r, 'r', 3, [24]).should.eql(['rays']);
		r.measured('r').should.equal(true);
		r.live('r').should.equal(false);
		var l = new E.AutoChooser();
		l.sample('l', 20, { drag : 1, measured : false });
		l.live('l').should.equal(true, 'live values alone');
	});

	it('never flaps on a GPU that falls in and out of a slow mode (#683): over 200 latencies in any order, a part changes its way at most once', function () {
		// the helix tube's frames as slice 6 measured them: most runs 17 to 31 ms, some 60 to 97 ms
		var fast = [17, 21, 25, 29, 31], slow = [60, 72, 84, 97];
		// a repeatable order (no Math.random): runs of fast and slow frames of lengths drawn from a linear congruence
		for (var seed = 1; seed <= 50; seed++) {
			var c = new E.AutoChooser(), x = seed, last = c.verdict('h').kind, changes = 0;
			for (var k = 0; k < 200; ) {
				x = (x * 1103515245 + 12345) % 2147483648;
				var run = 1 + (x % 9), list = (x >> 8) % 3 == 0 ? slow : fast;
				for (var r = 0; r < run && k < 200; r++, k++) {
					// (the trial's three estimates first, then each run of frames a drag of its own)
					var now = (k < E.AUTO_PROBES ? c.sample('h', fast[k]) : c.sample('h', list[(x >> 4) % list.length], { drag : seed * 1000 + k - r, measured : true })).kind;
					if (now != last && last != 'trial') changes++;
					last = now;
				}
			}
			changes.should.be.belowOrEqual(1, 'seed ' + seed);
		}
	});

	it('keeps the mesh at once for a shader that did not compile, and after AUTO_LOST_LIMIT losses of the context, not one', function () {
		E.AUTO_LOST_LIMIT.should.equal(2);
		var c = new E.AutoChooser();
		c.failed('a', 'ERROR: 0:12: x').reason.should.match(/did not compile.*0:12/);
		c.lost('b').kind.should.equal('trial');
		var v = c.lost('b');
		v.kind.should.equal('mesh');
		v.reason.should.match(/dropped.*2 times/);
		[20, 20, 20].forEach(function (x) { c.sample('d', x); });
		c.lost('d').kind.should.equal('rays');
	});
});

describe('under Auto, the rays\' feed draws each part as its chooser judges it (#650, slice 7)', function () {
	it('draws a part on trial by rays, times it AUTO_PROBES times once drawn (tree, plan and frame added), and keeps drawing it under the bar', async function () {
		var rays = gpu(5), feed = feedOf(rays), doc = docOf(BRACKET);
		feed.expects(false).should.equal(false, 'under Mesh, never');
		feed.update('auto', false, false);
		feed.expects(false).should.equal(true, 'a part not planned yet is on trial: expected by rays');
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		await settle();
		should.not.exist(rays.part.unsupported);
		rays.frames.should.equal(E.AUTO_PROBES + 1, 'a first round, dropped, then AUTO_PROBES');
		rays.drawing().should.equal(true);
		feed.expects(false).should.equal(true);
		feed.drawsDrag().should.equal(true);
		// the looks' box with no view mesh: the part's exact box (RayPlans.box)
		rays.box.should.eql(lib.RayPlans.box(new lib.Graph().previewTree(doc, {})));
	});

	it('a part whose frames take too long here is shown as the mesh with the chooser\'s reason; its drag goes to the GPU preview; Rays still draws it', async function () {
		var rays = gpu(80), feed = feedOf(rays);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		rays.part.unsupported.should.match(/past the 35 ms bar/);
		feed.expects(false).should.equal(false);
		feed.drawsDrag().should.equal(false);
		feed.update('rays', false, false);
		await settle();
		should.not.exist(rays.part.unsupported, 'Rays draws what Auto does not');
		feed.update('auto', false, false);
		await settle();
		rays.part.unsupported.should.match(/past the 35 ms bar/);
	});

	it('a single part whose program compiles for long asks no view mesh: the analysis mesh stands in, and none is asked once the rays draw (#640)', async function () {
		var rays = gpu(5), feed = feedOf(rays), told = 0;
		feed.onJudged(function () { told++; });
		rays.compile();
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		rays.drawing().should.equal(false);
		await new Promise(function (ok) { setTimeout(ok, E.AUTO_COMPILE_WAIT_MS + 100); });
		told.should.equal(0, 'nothing to ask while it compiles');
		feed.expects(false).should.equal(true, 'no view mesh is asked for a single part compiling');
		rays.compiled();
		await settle();
		rays.drawing().should.equal(true);
		feed.expects(false).should.equal(true, 'drawn by rays: no view mesh');
	});

	it('the shelf whose program compiles past AUTO_COMPILE_WAIT_MS gets its view mesh asked once, while no ray picture of it is drawn; none once the rays draw it', async function () {
		var rays = gpu(5), feed = feedOf(rays), told = 0, doc = docOf(BATTENS);
		feed.shelfFrom(shelfTrees(), { dress : function () { return { looks : null, box : null }; }, onVolumes : function () {} });
		feed.onJudged(function () { told++; });
		rays.compile();
		feed.result({ seq : 1, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		await settle();
		feed.expects(true).should.equal(true, 'on trial, compiling for less than the wait');
		await new Promise(function (ok) { setTimeout(ok, E.AUTO_COMPILE_WAIT_MS + 100); });
		told.should.equal(1, 'the editor is told, so that it asks the view mesh');
		feed.expects(true).should.equal(false);
		rays.compiled();
		await settle();
		feed.expects(true).should.equal(true, 'drawn by rays: no view mesh again');
		feed.result({ seq : 2, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		await settle();
		await new Promise(function (ok) { setTimeout(ok, E.AUTO_COMPILE_WAIT_MS + 100); });
		feed.expects(true).should.equal(true, 'a shelf the rays drew is never waited for again');
	});

	it('a page busy while it opens (slow round trips and frames until it is quiet) never sends a part that is fast warm to the mesh (XV-34)', async function () {
		// the page is busy until the test says it is quiet: each tree's round trip then takes 150 ms more and each frame
		// 120 ms; once quiet, the tree comes a turn later and the frame takes 5 ms (delays of the stand-ins, not the clock)
		var busy = true, wake = [];
		var source = trees(), slowTrees = function (doc, output) { return busy ? new Promise(function (ok) { setTimeout(ok, 150); }).then(function () { return source(doc, output); }) : source(doc, output); };
		var rays = gpu(function () { return busy ? 120 : 5; }), samples = [], c = new E.AutoChooser(), sample = c.sample.bind(c);
		c.sample = function (k, ms) { samples.push(ms); return sample(k, ms); };
		var quietWhenTold = function (ready) { return new Promise(function (ok) { wake.push(function () { (function turn() { if (ready()) ok(true); else setImmediate(turn); })(); }); }); };
		var feed = new E.RaysFeed(rays, slowTrees, slowTrees, function () {}, c, quietWhenTold);
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		for (var i = 0; i < 40 && wake.length == 0; i++) await new Promise(function (ok) { setTimeout(ok, 20); });
		wake.length.should.equal(1, 'the trial waits for the page to be quiet');
		samples.length.should.equal(0, 'nothing is timed while the page is busy');
		busy = false;
		wake[0]();
		for (var j = 0; j < 100 && samples.length < E.AUTO_PROBES; j++) await settle();
		samples.length.should.equal(E.AUTO_PROBES);
		samples.forEach(function (ms) { ms.should.be.below(E.AUTO_BAR_MS, 'each latency is the warm one: ' + samples.join(', ')); });
		should.not.exist(rays.part.unsupported, 'drawn by rays');
		c.verdict(lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : MAX }).key).kind.should.equal('rays');
		// the same opening judged on its first probes, as before XV-34: the mesh
		var early = new E.AutoChooser(); [150 + 120 + E.AUTO_REST_MARGIN_MS, 150 + 120 + E.AUTO_REST_MARGIN_MS, 5].forEach(function (ms) { early.sample('k', ms); });
		early.verdict('k').kind.should.equal('mesh');
	});

	it('a part left untimed because its program was still compiling when the page gave up is timed once the rays draw it (B2)', async function () {
		var rays = gpu(5), c = new E.AutoChooser(), told = 0, asked = 0;
		var quietOnlyIfDrawn = function (ready) { asked++; return Promise.resolve(ready()); };
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietOnlyIfDrawn);
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		feed.onJudged(function () { told++; });
		rays.compile();
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		feed.shownBusy().should.equal(true, 'untimed while it compiles');
		rays.compiled();
		for (var i = 0; i < 20 && feed.shownBusy(); i++) await settle();
		await settle();
		feed.shownBusy().should.equal(false);
		asked.should.equal(2, 'probed again once drawn');
		rays.frames.should.equal(E.AUTO_PROBES + 1);
		should.exist(feed.shownLatency());
	});

	it('a live gesture\'s values feed the verdict: each result\'s rays picture is timed, the margin added, and a part whose live pictures run past the 35 ms bar over three drags goes to the mesh (B1)', async function () {
		var held = [], rays = gpu(5), c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c);
		c.sample = function (k, ms, from) { samples.push({ ms : ms, from : from }); return sample(k, ms, from); };
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow), doc = docOf(BRACKET);
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		for (var i = 0; i < 20 && c.verdict(lib.RayPlans.plan(new lib.Graph().previewTree(doc, {}), { maxVectors : MAX }).key).kind == 'trial'; i++) await settle();
		var key = lib.RayPlans.plan(new lib.Graph().previewTree(doc, {}), { maxVectors : MAX }).key;
		c.verdict(key).kind.should.equal('rays');
		var trial = samples.length;
		// each live result's picture finishes 60 ms after it is shown (the GPU's end, held by the stand-in)
		rays.finished = function () { return new Promise(function (ok) { setTimeout(function () { ok(require('perf_hooks').performance.now()); }, 60); }); };
		for (var n = 2; n < 2 + E.AUTO_WINDOW; n++) {
			// (pauses past AUTO_LIVE_WINDOW_MS after the third and fifth values: three drags of live values)
			if (n == 5 || n == 7) feed.liveAt = -Infinity;
			feed.liveValue();
			feed.result({ seq : n, ok : true, shelf : false }, recordOf(doc));
			feed.update('auto', false, false);
			await new Promise(function (ok) { setTimeout(ok, 90); });
			await settle();
		}
		var live = samples.slice(trial);
		live.length.should.equal(E.AUTO_WINDOW, 'every live value timed: ' + JSON.stringify(live));
		live.forEach(function (x) { x.ms.should.be.above(60 + E.AUTO_REST_MARGIN_MS - 1); x.from.measured.should.equal(false); });
		new Set(live.map(function (x) { return x.from.drag; })).size.should.equal(3, 'three drags');
		c.verdict(key).kind.should.equal('mesh', 'live pictures past the bar: the mesh');
		rays.part.unsupported.should.match(/drags took \d+ ms.*past the 35 ms bar/);
		// a result long after the last live value is not timed
		var before = samples.length;
		feed.liveAt = -Infinity;
		feed.result({ seq : 99, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		await settle();
		samples.length.should.equal(before);
	});

	// The View menu told after each timed value (#650 slice 7e; editor/viewStatus.ts): a trial's probe and a drag's value each
	// tell the page how Auto draws now, as main.tsx wires it, and the menu is rendered again only when its words change, not
	// at every tell (each one rendered the whole editor again before, 16 ms on the pottery's page, which the next value's
	// tree waited for).
	it('tells the View menu after each timed value, a trial\'s probes and a drag\'s values, and renders it again only when its words change', async function () {
		var rays = gpu(5), c = new E.AutoChooser(), status = new E.ViewStatus(), tells = 0, words = [], ev = events();
		rays.fallback = function () { return null; };
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow), doc = docOf(BRACKET);
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		var seen = 0;
		status.subscribe(function () { seen++; });
		feed.onJudged(function () { tells++; status.tell(rays.fallback(), E.autoStateOf(rays, feed)); words.push(status.get().auto); ev.poke(); });
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		var key = lib.RayPlans.plan(new lib.Graph().previewTree(doc, {}), { maxVectors : MAX }).key;
		for (var i = 0; i < 20 && c.verdict(key).kind == 'trial'; i++) await settle();
		c.verdict(key).kind.should.equal('rays');
		// a drag of live values, each picture finished 8 ms after it is shown, each value given once the one before is told.
		// The words name the latency to the millisecond: on the page's clock a loaded machine stretches some values by a
		// millisecond or more and the words change with them, so the drag runs on a clock that moves only by those 8 ms,
		// and every value takes the same time
		var clock = performance.now();
		Object.defineProperty(performance, 'now', { configurable : true, writable : true, value : function () { return clock; } });
		try {
			rays.finished = function () { return new Promise(function (ok) { setTimeout(function () { clock += 8; ok(clock); }, 8); }); };
			for (var n = 2; n < 14; n++) {
				var told = tells;
				feed.liveValue();
				feed.result({ seq : n, ok : true, shelf : false }, recordOf(doc));
				feed.update('auto', false, false);
				await ev.when(function () { return tells > told; });
				await settle();
			}
		} finally { delete performance.now; }
		performance.now().should.be.above(clock - 1, 'the page\'s clock back');
		var changed = words.filter(function (w, j) { return w !== (j == 0 ? E.autoWords(null) : words[j - 1]); }).length;
		console.log('      ' + tells + ' tells, ' + status.changes + ' renders of the menu; the words: ' + JSON.stringify(Array.from(new Set(words))));
		tells.should.be.above(10, 'the probes and the values each told');
		status.changes.should.equal(changed, 'a render for each change of the words, none else');
		seen.should.equal(status.changes);
		status.changes.should.be.below(tells / 2, 'most tells change nothing the menu shows');
		status.get().auto.should.match(/^Drawn by rays/);
	});

	// slice 7b (#650): a part whose first program draws while its faster one compiles (RayView.kept). Auto judges the
	// program the part keeps: the trial's frames wait for the swap (as RaysAdapter.frameTime waits on RayView.kept), and a
	// drag's values drawn by the first program are not timed; those drawn once the faster one is in are
	it('a part whose faster program is still compiling is judged on the program it keeps: its trial waits for the swap, and drag values drawn before it are not timed (#650 slice 7b)', async function () {
		var c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c);
		c.sample = function (k, ms, from) { samples.push({ ms : ms, from : from }); return sample(k, ms, from); };
		var rays = gpu(5), waiting = [], frameTime = rays.frameTime;
		rays.kept = false;
		rays.keeping = function () { return rays.drawing() && rays.kept; };
		rays.frameTime = function () { return rays.kept ? frameTime() : new Promise(function (ok) { waiting.push(ok); }).then(rays.frameTime); };
		var feed = feedOf(rays, c), doc = docOf(BRACKET);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		for (var i = 0; i < 10; i++) await settle();
		rays.drawing().should.equal(true, 'the first program draws');
		samples.length.should.equal(0, 'no frame timed before the faster program is in');
		// a drag while the faster program compiles: drawn, not timed
		rays.held = [];
		feed.gesture(true);
		for (var v = 0; v < 3; v++) { feed.drag(doc, undefined); await settle(); }
		rays.held.length.should.equal(0, 'no value of the first program is timed');
		feed.gesture(false);
		await settle();
		// the faster program swapped in: the trial's frames come, then a drag's values are timed
		rays.kept = true;
		waiting.splice(0).forEach(function (ok) { ok(); });
		for (var j = 0; j < 40 && samples.length < E.AUTO_PROBES; j++) await settle();
		samples.length.should.equal(E.AUTO_PROBES, 'the trial, on the program kept');
		feed.gesture(true);
		feed.drag(doc, undefined);
		for (var w = 0; w < 20 && rays.held.length == 0; w++) await settle();
		rays.held.length.should.equal(1, 'a value of the program kept is timed');
		rays.held[0](0);
		await settle();
		feed.gesture(false);
		samples.length.should.equal(E.AUTO_PROBES + 1);
		samples[samples.length - 1].from.measured.should.equal(true);
	});

	// a part's trial at `trialFrame` ms of frame, then two held drags of 4 values each whose pictures end `dragMs` after
	// their input (the stand-in's GPU end, held): what Auto keeps
	var trialThenDrags = async function (trialFrame, dragMs) {
		var rays = gpu(trialFrame), c = new E.AutoChooser(), feed = feedOf(rays, c), doc = docOf(BRACKET), trial = [], drags = [], sample = c.sample.bind(c);
		c.sample = function (k, ms, from) { (from == null ? trial : drags).push(ms); return sample(k, ms, from); };
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		for (var i = 0; i < 40 && trial.length < E.AUTO_PROBES; i++) await settle();
		var key = lib.RayPlans.plan(new lib.Graph().previewTree(doc, {}), { maxVectors : MAX }).key, start = c.verdict(key).kind;
		rays.held = [];
		for (var d = 0; d < E.AUTO_DRAGS; d++) {
			feed.gesture(true);
			for (var v = 0; v < 4; v++) {
				feed.drag(doc, undefined);
				for (var w = 0; w < 20 && rays.held.length == 0; w++) await settle();
				// (none once the part is drawn as the mesh: its drags are no longer drawn by rays)
				if (rays.held.length == 0) break;
				rays.held.shift()(dragMs);
				await settle();
			}
			feed.gesture(false);
		}
		return { trial : trial, drags : drags, start : start, verdict : c.verdict(key), pending : c.pending(key), rays : rays };
	};

	it('a part whose trial says about 30 ms and whose real drags run at 38 goes to the mesh once its drags are in', async function () {
		var r = await trialThenDrags(18, 37);
		r.start.should.equal('rays', 'the trial gives the starting view: ' + r.trial.join(', '));
		r.drags.length.should.be.aboveOrEqual(E.AUTO_WINDOW);
		r.drags.forEach(function (ms) { ms.should.be.above(E.AUTO_BAR_MS); });
		r.verdict.kind.should.equal('mesh');
		r.rays.part.unsupported.should.match(/past the 35 ms bar/);
	});

	it('a part whose trial says about 33 ms and whose real drags run at 24 stays on rays', async function () {
		var r = await trialThenDrags(21, 22);
		r.start.should.equal('rays', 'the trial gives the starting view: ' + r.trial.join(', '));
		r.drags.length.should.be.aboveOrEqual(E.AUTO_WINDOW);
		r.drags.forEach(function (ms) { ms.should.be.below(E.AUTO_BAR_MS); });
		r.verdict.kind.should.equal('rays');
		should.not.exist(r.rays.part.unsupported);
	});

	it('a part whose trial says about 40 ms, within the band, and whose real drags run at 24 stays on rays, no longer pending', async function () {
		var r = await trialThenDrags(28, 22);
		r.start.should.equal('rays', 'within the band, it starts on rays: ' + r.trial.join(', '));
		r.trial.slice().sort(function (a, b) { return a - b; })[1].should.be.within(E.AUTO_BAR_MS, E.AUTO_BAR_MS + E.AUTO_TRIAL_BAND_MS);
		r.drags.length.should.be.aboveOrEqual(E.AUTO_WINDOW);
		r.drags.forEach(function (ms) { ms.should.be.below(E.AUTO_BAR_MS); });
		r.verdict.kind.should.equal('rays');
		r.pending.should.equal(false, 'judged by its drags');
		should.not.exist(r.rays.part.unsupported);
	});

	it('a superseded frame is asked again, only a GPU that never finishes counts as AUTO_NO_ANSWER_MS', async function () {
		var calls = 0, rays = gpu(function () { calls++; return calls % 2 == 1 ? { missed : 'superseded' } : { ms : 5 }; }), c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c);
		c.sample = function (k, ms) { samples.push(ms); return sample(k, ms); };
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		for (var i = 0; i < 20 && samples.length < E.AUTO_PROBES; i++) await settle();
		samples.length.should.equal(E.AUTO_PROBES);
		samples.forEach(function (ms) { ms.should.be.below(E.AUTO_NO_ANSWER_MS, 'a superseded frame is never counted as no answer'); });
	});

	it('choosing Auto again forgets the verdicts: a part judged "mesh" is on trial again', async function () {
		var rays = gpu(80), feed = feedOf(rays);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		rays.part.unsupported.should.match(/past the 35 ms bar/);
		rays.frame = 5;
		feed.update('mesh', false, false);
		feed.resetAuto();
		feed.update('auto', false, false);
		for (var i = 0; i < 20 && rays.part.unsupported != null; i++) await settle();
		should.not.exist(rays.part.unsupported, 'timed anew, now under the bar');
	});

	it('a hidden page postpones the trial until it is shown, and a probe the page was hidden during is dropped and taken again', async function () {
		var listeners = [], hidden = true, fire = function () { listeners.slice().forEach(function (f) { f(); }); };
		global.document = { get hidden() { return hidden; }, addEventListener : function (t, f) { listeners.push(f); }, removeEventListener : function (t, f) { var i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); } };
		try {
			// the second timed frame: the page is hidden while it is drawn, then shown again a little later
			var n = 0, rays = gpu(function () { if (++n == 3) { hidden = true; fire(); setTimeout(function () { hidden = false; fire(); }, 30); return 80; } return 5; });
			var c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c);
			c.sample = function (k, ms, from) { samples.push(ms); return sample(k, ms, from); };
			var feed = feedOf(rays, c);
			feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
			feed.update('auto', false, false);
			await settle();
			rays.frames.should.equal(0, 'no probe while hidden');
			hidden = false;
			fire();
			for (var i = 0; i < 40 && samples.length < E.AUTO_PROBES; i++) { await settle(); await new Promise(function (ok) { setTimeout(ok, 5); }); }
			samples.length.should.equal(E.AUTO_PROBES);
			rays.frames.should.equal(E.AUTO_PROBES + 2, 'a first round, the probes, and the one taken again');
			samples.forEach(function (ms) { ms.should.be.below(E.AUTO_BAR_MS, 'the hidden probe\'s 80 ms is not counted: ' + samples.join(', ')); });
		} finally { delete global.document; }
	});

	it('a page never quiet within the wait keeps the part on rays, not judged, and the menu says it was not timed (XV-34)', async function () {
		var rays = gpu(5), c = new E.AutoChooser(), told = 0;
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, function () { return Promise.resolve(false); });
		feed.onJudged(function () { told++; });
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		rays.frames.should.equal(0, 'no probe on a busy page');
		told.should.equal(1);
		feed.shownBusy().should.equal(true);
		should.not.exist(rays.part.unsupported, 'the view it had: the rays, on trial');
		E.autoWords({ rays : true, ms : null, busy : feed.shownBusy(), timesDrag : feed.drawsDrag() }).should.equal('Drawn by rays, from the exact formulas: not timed yet, the page stayed busy (a drag will time it)');
		E.autoWords({ rays : true, ms : null, busy : true, timesDrag : false }).should.equal('Drawn by rays, from the exact formulas: not timed yet, the page stayed busy', 'no drag promised where none is timed');
	});

	it('the editor\'s pageQuiet: true on an idle event loop once the part is drawn, false while it is not drawn or the loop stays busy', async function () {
		(await E.pageQuiet(function () { return true; }, 2000)).should.equal(true);
		(await E.pageQuiet(function () { return false; }, 400)).should.equal(false);
		var stop = Date.now() + 600, hog = setInterval(function () { var t = Date.now() + 20; while (Date.now() < t) { /* a busy page: 20 ms turns */ } if (Date.now() > stop) clearInterval(hog); }, 0);
		(await E.pageQuiet(function () { return true; }, 400)).should.equal(false, 'turns of 20 ms are past AUTO_QUIET_LAG_MS');
		clearInterval(hog);
	});

	it('counts a probe the GPU never answers as AUTO_NO_ANSWER_MS, so a part never stays on trial', async function () {
		var rays = gpu(null), feed = feedOf(rays);
		rays.frameTime = function () { rays.frames++; return Promise.resolve({ missed : 'timeout' }); };
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		// the no-answer's 2000 ms, the rest margin, and the local engine's round trip for the tree and its plan
		var took = +/took (\d+) ms/.exec(rays.part.unsupported)[1];
		took.should.be.within(E.AUTO_NO_ANSWER_MS + E.AUTO_REST_MARGIN_MS, E.AUTO_NO_ANSWER_MS + E.AUTO_REST_MARGIN_MS + 500);
	});

	it('a lost context: not expected by rays while lost, by rays again once restored; AUTO_LOST_LIMIT losses keep the mesh', async function () {
		var rays = gpu(5), feed = feedOf(rays);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		rays.lose(); feed.retry();
		feed.expects(false).should.equal(false);
		rays.restore(); feed.retry(); await settle();
		feed.expects(false).should.equal(true);
		should.not.exist(rays.part.unsupported);
		rays.lose(); feed.retry(); rays.restore(); feed.retry(); await settle();
		rays.part.unsupported.should.match(/dropped/);
		feed.expects(false).should.equal(false);
	});

	it('a shader that did not compile keeps the mesh, with the driver\'s first line', async function () {
		var rays = gpu(5), feed = feedOf(rays);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		rays.broken = 'ERROR: 0:7: too many uniforms\nmore';
		feed.retry(); await settle();
		rays.part.unsupported.should.match(/did not compile here \(ERROR: 0:7: too many uniforms\)/);
	});

	it('previewed values beside the part: the mesh, which draws them; by rays again once they are gone', async function () {
		var rays = gpu(5), feed = feedOf(rays);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, true);
		await settle();
		rays.part.unsupported.should.equal(E.AUTO_PREVIEWS);
		// (the adapter's onChange retries the feed: the previews' note is shown once, not again at each retry)
		rays.shown.filter(function (p) { return p.unsupported === E.AUTO_PREVIEWS; }).length.should.equal(1);
		feed.expects(false).should.equal(false);
		feed.drawsDrag().should.equal(false);
		feed.update('auto', false, false);
		await settle();
		should.not.exist(rays.part.unsupported);
	});

	it('a slow drag\'s values each give a latency from input to the GPU\'s end of the picture, one in flight at a time', async function () {
		var c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c);
		c.sample = function (k, ms) { samples.push(ms); return sample(k, ms); };
		var rays = gpu(5), feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow), doc = docOf(BRACKET);
		feed.result({ seq : 1, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		await settle();
		samples.length.should.equal(E.AUTO_PROBES);
		rays.held = [];
		feed.gesture(true);
		for (var i = 0; i < 4; i++) { feed.drag(doc, undefined); await settle(); }
		rays.held.length.should.equal(1, 'one sample in flight: the values drawn meanwhile are not timed');
		rays.held[0](0);
		await settle();
		samples.length.should.equal(E.AUTO_PROBES + 1);
		samples[samples.length - 1].should.be.above(0);
	});

	it('the shelf is one part to Auto: timed and drawn by rays under the bar, its pieces dressed in their exact boxes with no view mesh', async function () {
		var rays = gpu(5), feed = feedOf(rays), doc = docOf(BATTENS);
		var host = { dress : function () { return { looks : null, box : null }; }, onVolumes : function () {} };
		feed.shelfFrom(shelfTrees(), host);
		var leafBoxes = [];
		rays.looks = function (l, b, leaves) { leafBoxes = leaves; };
		feed.result({ seq : 1, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		await settle();
		should.not.exist(rays.part.unsupported);
		// (its rounds time a value's whole path to the canvas, `finished`: the offscreen frame is drawn only once, after the
		// first round, while the program it keeps is waited for)
		rays.frames.should.equal(1, 'the first round\'s frame alone');
		feed.expects(true).should.equal(true);
		leafBoxes.length.should.be.above(0);
		leafBoxes.every(function (b) { return b != null; }).should.equal(true, 'each leaf takes its piece\'s exact box');
	});

	// A round of the shelf's trial pays what a real shelf value pays (#650 slice 7e, the review's B1): the plan it asks is
	// shown as a value's is (presented, its numbers given the adapter with a piece's spans to upload again, dressed, its
	// volumes asked) and timed from the ask to the GPU's end of the picture on the canvas (`finished`), as `sampleLive`
	// times a value; the same document, so the same plan, number for number, and no offscreen frame.
	it('a round of the shelf\'s trial goes through a value\'s path: the plan shown, a piece re-uploaded, the pieces dressed, timed to the picture on the canvas', async function () {
		var rays = gpu(5), c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c), ev = events();
		c.sample = function (k, ms, from) { samples.push({ ms : ms, from : from }); var r = sample(k, ms, from); ev.poke(); return r; };
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow), doc = docOf(BATTENS), source = shelfTrees();
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		// (a device of few uniforms: the shelf's numbers go in a texture, which a value writes in place)
		rays.maxVectors = function () { return 64; };
		var dressed = 0, volumes = 0, ends = 0;
		rays.looks = function () { dressed++; };
		feed.shelfFrom(source, { dress : function () { return { looks : null, box : null }; }, onVolumes : function () { volumes++; } });
		// (each picture on the canvas ends 10 ms after it is asked)
		rays.finished = function () { ends++; return new Promise(function (ok) { setTimeout(function () { ok(require('perf_hooks').performance.now()); }, 10); }); };
		feed.result({ seq : 1, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		await ev.when(function () { return samples.length >= E.AUTO_PROBES; });
		samples.length.should.equal(E.AUTO_PROBES);
		var rounds = 1 + E.AUTO_PROBES;
		var plans = rays.shown.filter(function (p) { return p.unsupported == null; });
		plans.length.should.equal(1 + rounds, 'the result\'s plan, then each round\'s, presented');
		dressed.should.equal(1 + rounds, 'the pieces dressed at each');
		volumes.should.be.aboveOrEqual(1 + rounds, 'their volumes asked at each');
		ends.should.equal(rounds, 'each round timed to its picture\'s end on the canvas');
		rays.frames.should.equal(1, 'no offscreen frame but the first round\'s');
		samples.forEach(function (x) { x.ms.should.be.aboveOrEqual(10 + E.AUTO_REST_MARGIN_MS - 1, 'from the ask to the picture\'s end, the margin added'); });
		// the same plan each time, number for number; a round's names the changed piece's spans to upload again
		var first = plans[0];
		should(first.reupload).equal(undefined, 'a value\'s plan uploads what changed alone');
		plans.slice(1).forEach(function (p) {
			p.key.should.equal(first.key);
			Buffer.from(p.rows.buffer).equals(Buffer.from(first.rows.buffer)).should.equal(true, 'the same rows');
			Buffer.from(p.values.buffer).equals(Buffer.from(first.values.buffer)).should.equal(true, 'the same values');
			p.reupload.length.should.be.above(0);
		});
		source.trials.should.eql([false].concat(Array(rounds).fill(true)));
	});

	// A shelf result kept again during the trial (its pieces built again: the same document, the same plan's key) gives the
	// trial its own round, and the trial goes on with it to its verdict: before, the first round went on asking for the
	// result before, which was no longer kept, until its retries ran out, and the shelf stayed in trial with no verdict.
	it('a shelf result kept again during the trial: the trial goes on with the new result\'s rounds to its verdict', async function () {
		var rays = gpu(5), c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c), ev = events();
		c.sample = function (k, ms, from) { samples.push(k); var r = sample(k, ms, from); ev.poke(); return r; };
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow), doc = docOf(BATTENS), source = shelfTrees();
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		rays.maxVectors = function () { return 64; };
		feed.shelfFrom(source, { dress : function () { return { looks : null, box : null }; }, onVolumes : function () {} });
		rays.finished = function () { return new Promise(function (ok) { setTimeout(function () { ok(require('perf_hooks').performance.now()); }, 10); }); };
		feed.result({ seq : 1, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		// (kept again at the trial's first sample: its next round is 10 ms away at least)
		await ev.when(function () { return samples.length >= 1; });
		samples.length.should.equal(1, 'the trial under way');
		feed.result({ seq : 2, ok : true, shelf : true }, recordOf(docOf(BATTENS)));
		feed.update('auto', true, false);
		await ev.when(function () { return samples.length >= E.AUTO_PROBES; });
		samples.length.should.equal(E.AUTO_PROBES, 'every probe of the trial timed');
		c.verdict(samples[0]).kind.should.not.equal('trial', 'judged');
	});

	// The shelf's source keeps one ask waiting behind the one in flight, and a later ask takes the waiting one's place
	// (`ShelfSource`, resolved with null). A trial's round must not take the place of a value's ask: the value would never
	// be shown and the rays stay off (a review's finding on #718).
	it('a trial round never takes the place of a value\'s ask waiting at the shelf\'s source: the value is shown, the rays on', async function () {
		var rays = gpu(5), c = new E.AutoChooser(), samples = 0, sample = c.sample.bind(c), ev = events();
		c.sample = function (k, ms, from) { samples++; var r = sample(k, ms, from); ev.poke(); return r; };
		var inner = shelfTrees(), busy = false, waiting = null, dropped = [];
		// the contract of editor/previewTrees.ts's shelfSource, over the test's source, each answer 15 ms later
		var source = function (text, max, trial) {
			return new Promise(function (done) {
				var ask = function (q) {
					busy = true;
					inner(q.text, q.max, q.trial).then(function (a) { setTimeout(function () {
						busy = false; q.done(a);
						var next = waiting; waiting = null; if (next != null) ask(next);
						ev.poke();
					}, 15); });
					ev.poke();
				};
				var q = { text : text, max : max, trial : trial === true, done : done };
				if (!busy) { ask(q); return; }
				if (waiting != null) { dropped.push({ trial : waiting.trial, by : q.trial }); waiting.done(null); }
				waiting = q;
			});
		};
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow), doc = docOf(BATTENS);
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		rays.maxVectors = function () { return 64; };
		feed.shelfFrom(source, { dress : function () { return { looks : null, box : null }; }, onVolumes : function () {} });
		rays.finished = function () { return new Promise(function (ok) { setTimeout(function () { ok(require('perf_hooks').performance.now()); }, 5); }); };
		feed.result({ seq : 1, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		var flying = function () { return inner.trials[inner.trials.length - 1]; };
		// (each wait below is kept at the ask it names, while that ask is in flight: its answer is 15 ms away)
		await ev.when(function () { return busy && inner.trials.length >= 3 && flying() === true; });
		flying().should.equal(true, 'a round of the trial asked');
		// a value while a round is asked (it waits, then is asked), and another while that one is asked: the trial's next
		// rounds come meanwhile
		var values = inner.trials.filter(function (t) { return !t; }).length;
		feed.result({ seq : 2, ok : true, shelf : true }, recordOf(docOf(BATTENS)));
		feed.update('auto', true, false);
		await ev.when(function () { return inner.trials.filter(function (t) { return !t; }).length > values; });
		flying().should.equal(false, 'the value asked');
		feed.result({ seq : 3, ok : true, shelf : true }, recordOf(docOf(BATTENS)));
		feed.update('auto', true, false);
		// (the last value shown and nothing asked any more: no ask left that could drop another)
		await ev.when(function () { return !busy && waiting == null && feed.shelfShown == 3; });
		await settle();
		dropped.filter(function (d) { return !d.trial && d.by; }).length.should.equal(0, 'no value\'s ask dropped for a round\'s');
		rays.active.should.equal(true, 'the rays on, the last value shown');
		feed.shelfShown.should.equal(3, 'the last value shown');
	});

	// A picture of the shelf the GPU does not finish within the fence's wait (`finished` gives null, the context kept):
	// counted as AUTO_NO_ANSWER_MS, as a single part's frame that does not answer, so the shelf is judged and never stays on
	// trial (a review's finding on #718).
	it('a shelf round whose picture the GPU does not finish counts as no answer: the shelf judged, on the mesh', async function () {
		var rays = gpu(5), c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c), ev = events();
		c.sample = function (k, ms, from) { samples.push({ k : k, ms : ms }); var r = sample(k, ms, from); ev.poke(); return r; };
		var feed = new E.RaysFeed(rays, trees(), trees(), function () {}, c, quietNow), doc = docOf(BATTENS);
		rays.onChange = function () { queueMicrotask(function () { feed.retry(); }); };
		rays.maxVectors = function () { return 64; };
		rays.losses = function () { return 0; };
		feed.shelfFrom(shelfTrees(), { dress : function () { return { looks : null, box : null }; }, onVolumes : function () {} });
		rays.finished = function () { return new Promise(function (ok) { setTimeout(function () { ok(null); }, 5); }); };
		feed.result({ seq : 1, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		await ev.when(function () { return samples.length > 0 && c.verdict(samples[0].k).kind != 'trial'; });
		samples.length.should.be.above(0, 'timed');
		samples.forEach(function (x) { x.ms.should.be.aboveOrEqual(E.AUTO_NO_ANSWER_MS, 'no answer'); });
		c.verdict(samples[0].k).kind.should.equal('mesh', 'judged: the mesh');
	});

	// The changed piece's spans (`pieceSpans`): each piece's leaves' rows, numbers and culling boxes and its islands' boxes;
	// over every piece, disjoint, and covering every number of the plan but the boxes of the islands pieces share.
	it('each piece\'s spans of the shelf\'s plan are its own: disjoint, and together every number of the plan but shared islands\' boxes', function () {
		var doc = docOf(BATTENS), t = new lib.Graph().previewTrees(doc), p = S.planShelf(t, (doc.view || {}).shelf || null, MAX, new S.ShelfPlanCache());
		should.not.exist(p.unsupported);
		var data = p.data, total = data.rows.length + data.values.length, owner = new Int32Array(total).fill(-1);
		var index = {}; p.names.forEach(function (n, k) { index[n] = k; });
		var piece = data.pieces.map(function (n) { return index[n]; });
		(data.rows.length / piece.length).should.equal(12, 'three rows of four a leaf');
		p.names.forEach(function (n, k) {
			S.pieceSpans(data, piece, k, p.islands[k]).forEach(function (sp) {
				sp[0].should.be.aboveOrEqual(0); (sp[0] + sp[1]).should.be.belowOrEqual(total);
				for (var j = sp[0]; j < sp[0] + sp[1]; j++) { owner[j].should.equal(-1, 'float ' + j + ' in one piece\'s spans alone'); owner[j] = k; }
			});
		});
		var shared = 0;
		p.islands.forEach(function (g) { if (g == null) shared++; });
		var left = 0; for (var j = 0; j < total; j++) if (owner[j] < 0) left++;
		var isles = data.islands.length, ownIsles = 0;
		p.islands.forEach(function (g) { if (g != null) ownIsles += g.length; });
		left.should.equal(8 * (isles - ownIsles), 'only the shared islands\' boxes are no piece\'s own');
		shared.should.be.aboveOrEqual(0);
	});

	// The preview worker's port (editor/shelfPlanning.ts) turns a trial's request into one the engine solves afresh
	// (`afresh`, one sketch solved again), and gives the plan the changed piece's spans; a value's request neither.
	it('the worker\'s port asks the engine to solve afresh for a trial, and gives the trial\'s plan the piece with the most leaves to upload again; a value, neither', async function () {
		var doc = docOf(BATTENS), listeners = [], replies = [], asked = [];
		var port = { addEventListener : function (t, l) { listeners.push(l); }, postMessage : function (m) { replies.push(m); } };
		var engine = new lib.Engine(), seen = { handle : function (q, send) { asked.push(q); return engine.handle(q, send); } };
		lib.Engine.serve(S.shelfPlanning(port), seen);
		var send = async function (seq, trial) {
			var q = { kind : 'preview', view : 'shelf', seq : seq, doc : doc, outputs : 'all' };
			// (a device of few uniforms: the plan's numbers in a texture)
			q[S.RAYS_SHELF] = Object.assign({ maxVectors : 64, have : null }, trial ? { trial : true } : {});
			listeners.forEach(function (l) { l({ data : q }); });
			for (var i = 0; i < 50 && replies.length < seq; i++) await flush();
			return replies[seq - 1][S.RAYS_SHELF];
		};
		var value = await send(1, false), trial = await send(2, true);
		should(asked[0].afresh).equal(undefined, 'a value\'s request as it was');
		asked[1].afresh.should.equal(true, 'a trial\'s: one sketch solved again');
		value.plan.data.texture.should.equal(true);
		should(value.plan.data.reupload).equal(undefined);
		var t = new lib.Graph().previewTrees(doc), most = null, leaves = -1;
		Object.keys(t).forEach(function (n) { if (t[n].leaves.length > leaves) { leaves = t[n].leaves.length; most = n; } });
		var data = trial.plan.data, k = trial.plan.names.indexOf(most), index = {};
		trial.plan.names.forEach(function (n, j) { index[n] = j; });
		data.reupload.should.eql(S.pieceSpans(data, data.pieces.map(function (n) { return index[n]; }), k, trial.plan.islands[k]), 'the spans of the piece with the most leaves');
		Buffer.from(data.values.buffer).equals(Buffer.from(value.plan.data.values.buffer)).should.equal(true, 'the same numbers');
	});

	it('the page makes no ray plan of the shelf: neither at its result nor at its trial\'s rounds, which ask the preview worker for the plan; a single part is still planned on the page (#650 slice 7e, XV-40)', async function () {
		var rays = gpu(5), feed = feedOf(rays), doc = docOf(BATTENS), source = shelfTrees();
		feed.shelfFrom(source, { dress : function () { return { looks : null, box : null }; }, onVolumes : function () {} });
		var before = pagePlans.n;
		feed.result({ seq : 1, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		await settle();
		should.not.exist(rays.part.unsupported, 'the shelf is drawn by rays');
		rays.part.pieces.length.should.be.above(1);
		source.asked.should.equal(1 + 1 + E.AUTO_PROBES, 'its result, a first round dropped, and AUTO_PROBES rounds: each one request for the plan');
		(pagePlans.n - before).should.equal(0, 'no RayPlans.plan on the page');
		// (each round of the trial costs what a value that changes a piece costs: asked as a trial, and the worker composes
		// a plan each time, never giving the last one again, though the document is the same)
		source.trials.should.eql([false].concat(Array(1 + E.AUTO_PROBES).fill(true)), 'the result, then the trial\'s rounds as trials');
		source.cache.planned.should.equal(source.asked, 'a plan composed for every request, none reused');
		// a second shelf result: still none
		feed.result({ seq : 2, ok : true, shelf : true }, recordOf(doc));
		feed.update('auto', true, false);
		await settle();
		(pagePlans.n - before).should.equal(0);
		// (the count is the page's own: a single part's tree is planned on the page, as before)
		feed.result({ seq : 3, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
		feed.update('auto', false, false);
		await settle();
		(pagePlans.n - before).should.be.above(0);
	});
});

describe('under Auto, a view mesh only where the mesh is drawn (#640, #650 slice 7)', function () {
	this.timeout(budget(120000));
	// the editor's view of the engine, with its own profile overrides (editor/main.tsx)
	var QUALITY = { moving : { meshes : { view : lib.Quality.PROFILES.editing.meshes.view, brep : true } }, editing : { meshes : { brep : true } }, viewing : { meshes : { brep : true } } };
	var refines = function (replies) { return replies.filter(function (r) { return r.kind == 'refine' || (r.kind == 'part' && r.refine === true); }).length; };
	// the editor's loop, as main.tsx runs it: each request takes the quality AutoView gives; its result is kept by the feed
	var editor = function (rays) {
		var client = lib.EngineClient.local(), view = client.view('editor', { quality : QUALITY }), feed = feedOf(rays), av = new E.AutoView(feed), seq = 0;
		// (the view is chosen before the first request, as the editor's view effect runs before its first evaluation)
		feed.update('auto', false, false);
		return { client : client, feed : feed, av : av, send : async function (doc, shelf, output) {
			var s = ++seq, q = av.request(s, !!shelf, output);
			var replies = await view.run(Object.assign({ seq : s, doc : doc, shelf : !!shelf, have : {}, task : 'editing' }, output != null ? { output : output } : {}, q != null ? { quality : q } : {}));
			var result = replies.find(function (r) { return r.kind == 'result' || r.kind == 'shelf'; });
			feed.result({ seq : s, ok : result.ok, shelf : !!shelf }, recordOf(doc, output));
			feed.update('auto', !!shelf, false);
			await settle();
			return { seq : s, replies : replies, result : result };
		} };
	};

	it('the wall bracket at rest under Auto: no view mesh asked, the same verdict, volume and faces as with one, and the same STL', async function () {
		var e = editor(gpu(5)), doc = docOf(BRACKET);
		var a = await e.send(doc);
		refines(a.replies).should.equal(0);
		e.av.withoutViewMesh(a.seq).should.equal(true);
		e.av.ask(a.seq, false).should.equal(false, 'drawn by rays: nothing to ask');
		var plain = await lib.EngineClient.local().view('plain', { quality : QUALITY }).run({ seq : 1, doc : doc, have : {}, task : 'editing' });
		refines(plain).should.equal(1, 'with no Auto, the view mesh comes');
		var r0 = plain.find(function (r) { return r.kind == 'result'; });
		a.result.verdict.should.eql(r0.verdict);
		a.result.volume.should.equal(r0.volume);
		a.result.faces.should.equal(r0.faces);
		var out = Object.keys(doc.outputs)[0];
		var s1 = await e.client.export({ id : 'a', doc : doc, output : out, format : 'stl' });
		var s2 = await lib.EngineClient.local().export({ id : 'a', doc : doc, output : out, format : 'stl' });
		s1.ok.should.equal(true);
		Buffer.from(s1.data).equals(Buffer.from(s2.data)).should.equal(true, 'the STL is the export\'s own, byte for byte');
	});

	it('a loss asks the view mesh once: one request more, one refine; not again for the same result; by rays again, the next request asks none', async function () {
		var rays = gpu(5), e = editor(rays), doc = docOf(BRACKET);
		var a = await e.send(doc);
		rays.lose(); e.feed.retry();
		e.av.ask(a.seq, false).should.equal(true);
		var b = await e.send(doc);
		refines(b.replies).should.equal(1);
		e.av.ask(a.seq, false).should.equal(false, 'asked once');
		e.av.ask(b.seq, false).should.equal(false, 'that result has its view mesh');
		rays.restore(); e.feed.retry(); await settle();
		var c = await e.send(doc);
		refines(c.replies).should.equal(0);
	});

	it('a part judged too slow, a part the rays do not draw, and previewed values each ask the view mesh once', async function () {
		var slow = editor(gpu(80)), a = await slow.send(docOf(BRACKET));
		refines(a.replies).should.equal(0, 'on trial when asked');
		slow.av.ask(a.seq, false).should.equal(true);
		refines((await slow.send(docOf(BRACKET))).replies).should.equal(1);
		slow.av.ask(a.seq, false).should.equal(false);
		// a rounding: no formula (slice 8 draws it by counting)
		var rounded = docOf(BRACKET);
		rounded.nodes.rounded = { type : 'finish/round', in : { of : '@bracket', edges : '*', radius : 1, shape : 'circular' } };
		rounded.outputs = { rounded : '@rounded' };
		var r = editor(gpu(5)), x = await r.send(rounded);
		r.av.ask(x.seq, false).should.equal(true, 'not drawn by rays');
		var y = await r.send(rounded);
		refines(y.replies).should.equal(1, 'its next request asks the view mesh at once');
		var p = editor(gpu(5)), z = await p.send(docOf(BRACKET));
		p.feed.update('auto', false, true);
		p.av.ask(z.seq, false).should.equal(true);
	});

	it('the vine column and a shelf of outputs at rest under Auto: no view mesh, no refined part @slow', async function () {
		var e = editor(gpu(5));
		refines((await e.send(docOf(VINE))).replies).should.equal(0);
		e.feed.shelfFrom(shelfTrees(), { dress : function () { return null; }, onVolumes : function () {} });
		var s = await e.send(docOf(BATTENS), true);
		s.replies.filter(function (r) { return r.kind == 'part'; }).length.should.be.above(1);
		refines(s.replies).should.equal(0);
	});
});

describe('what the gate can count of Auto on the menu (#650, slice 7, XV-24)', function () {
	this.timeout(budget(300000));
	// every document the menu lists, read as test/testRaysCoverage.cjs reads them
	var menuFiles = function () {
		var menu = fs.readFileSync(path.join(ROOT, 'editor/samples.ts'), 'utf8'), files = [], m, re = /^import \w+ from "\.\/(samples\/[^"]+\.json)";$|^import \w+ from "\.\.\/(test\/[^"]+\.json)";$/gm;
		while ((m = re.exec(menu)) != null) files.push(m[1] != null ? 'editor/' + m[1] : m[2]);
		return files;
	};
	it('of the menu\'s 97 parts, 96 or more are planned by rays and not kept on the mesh for previewed values; the others named (the 35 ms bar is judged on a GPU, by hand) @slow', function () {
		var g = new lib.Graph(), total = 0, drawn = 0, missed = [];
		menuFiles().forEach(function (f) {
			var doc = docOf(f), previews = ((doc.view || {}).preview || []).length > 0;
			Object.keys(doc.outputs).forEach(function (o) {
				total++;
				var part = E.raysPart({ tree : g.previewTree(doc, { output : o }) }, doc, MAX);
				if (part.unsupported != null) { missed.push(path.basename(f) + ' ' + o + ': ' + part.unsupported); return; }
				if (previews) { missed.push(path.basename(f) + ' ' + o + ': ' + E.AUTO_PREVIEWS); return; }
				drawn++;
			});
		});
		console.log('      ' + drawn + ' of ' + total + ' menu parts for the rays under Auto; the mesh for: ' + missed.join('; '));
		total.should.equal(97);
		drawn.should.be.aboveOrEqual(96);
	});
});
