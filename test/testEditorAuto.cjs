// gate:fast draws: editor/auto.ts editor/autoView.ts editor/rays.ts editor/samples.ts src/engine/ src/model/RayPlans.ts src/model/Model.ts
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
var E;
before(function () {
	var out = esbuild.buildSync({ stdin : { contents : 'export * from "./rays.ts"; export * from "./auto.ts"; export * from "./autoView.ts";', resolveDir : path.join(ROOT, 'editor'), loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	E = m.exports;
});

var docOf = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var BRACKET = 'test/fixtures/samples/wall-bracket.graph.json', VINE = 'test/fixtures/samples/vine-column.graph.json', BATTENS = 'test/fixtures/batten-bracket-holes.graph.json';
/** The uniform vectors a plan may take on the stand-in device (a GPU's typical 1024, less the rays' own 64). */
var MAX = 960;
var flush = function () { return new Promise(function (ok) { setImmediate(function () { setImmediate(ok); }); }); };
var settle = async function () { for (var i = 0; i < 12; i++) await flush(); };
// the preview engine as the feed sees it: a graph of its own, answering a turn later
var trees = function () {
	var g = new lib.Graph();
	var f = function (doc, output) { f.asked++; return new Promise(function (ok) { setImmediate(function () { try { ok({ tree : g.previewTree(doc, output == null ? {} : { output : output }) }); } catch (e) { ok({ error : e.message }); } }); }); };
	f.asked = 0;
	return f;
};
var shelfTrees = function () { return function (doc) { var t = new lib.Graph().previewTrees(doc); return new Promise(function (ok) { setImmediate(function () { ok({ trees : t, ms : 2 }); }); }); }; };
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
		c.sample('krater', 34); c.sample('krater', 37);
		var v = c.sample('krater', 36);
		v.kind.should.equal('mesh', 'median 36 ms, past the bar');
		v.reason.should.match(/36 ms.*35 ms bar/);
		// non-finite or negative latencies are not measures
		c.sample('x', NaN).kind.should.equal('trial'); c.sample('x', -1); c.sample('x', Infinity);
		c.judged('x').should.equal(false);
	});

	it('takes a part drawn by rays to the mesh only once the median of its last AUTO_WINDOW latencies passes AUTO_LEAVE_MS, and never back', function () {
		E.AUTO_LEAVE_MS.should.equal(45);
		var c = new E.AutoChooser();
		[30, 31, 32].forEach(function (x) { c.sample('p', x); });
		c.verdict('p').kind.should.equal('rays');
		// between the bar and the leave: stays
		for (var i = 0; i < 20; i++) c.sample('p', 40).kind.should.equal('rays');
		// three slow ones among seven: the median is 40, stays
		[90, 90, 90].forEach(function (x) { c.sample('p', x).kind.should.equal('rays'); });
		c.sample('p', 90).kind.should.equal('mesh', 'four of seven past 45 ms');
		// final: fast latencies after do not bring it back
		for (var j = 0; j < 20; j++) c.sample('p', 10).kind.should.equal('mesh');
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
					var now = c.sample('h', list[(x >> 4) % list.length]).kind;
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

	it('a live gesture\'s values feed the verdict: each result\'s rays picture is timed, the margin added, and a part whose live pictures run past AUTO_LEAVE_MS goes to the mesh (B1)', async function () {
		var held = [], rays = gpu(5), c = new E.AutoChooser(), samples = [], sample = c.sample.bind(c);
		c.sample = function (k, ms, measured) { samples.push({ ms : ms, measured : measured === true }); return sample(k, ms, measured); };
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
			feed.liveValue();
			feed.result({ seq : n, ok : true, shelf : false }, recordOf(doc));
			feed.update('auto', false, false);
			await new Promise(function (ok) { setTimeout(ok, 90); });
			await settle();
		}
		var live = samples.slice(trial);
		// (each live value timed until the median of the last AUTO_WINDOW passes AUTO_LEAVE_MS: with the trial's 3 fast ones
		// in the window, the 4th slow one; then the part is the mesh and is timed no more)
		live.length.should.equal((E.AUTO_WINDOW >> 1) + 1, 'live values timed: ' + JSON.stringify(live));
		live.forEach(function (x) { x.ms.should.be.above(60 + E.AUTO_REST_MARGIN_MS - 1); x.measured.should.equal(false); });
		c.verdict(key).kind.should.equal('mesh', 'live pictures past AUTO_LEAVE_MS: the mesh');
		rays.part.unsupported.should.match(/past 45 ms/);
		// a result long after the last live value is not timed
		var before = samples.length;
		feed.liveAt = -Infinity;
		feed.result({ seq : 99, ok : true, shelf : false }, recordOf(doc));
		feed.update('auto', false, false);
		await settle();
		samples.length.should.equal(before);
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

	it('a hidden page postpones the trial until it is shown', async function () {
		var listeners = [], hidden = true;
		global.document = { get hidden() { return hidden; }, addEventListener : function (t, f) { listeners.push(f); }, removeEventListener : function () {} };
		try {
			var rays = gpu(5), feed = feedOf(rays);
			feed.result({ seq : 1, ok : true, shelf : false }, recordOf(docOf(BRACKET)));
			feed.update('auto', false, false);
			await settle();
			rays.frames.should.equal(0, 'no probe while hidden');
			hidden = false;
			listeners.forEach(function (f) { f(); });
			for (var i = 0; i < 20 && rays.frames < E.AUTO_PROBES + 1; i++) await settle();
			rays.frames.should.equal(E.AUTO_PROBES + 1);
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
		rays.frames.should.equal(E.AUTO_PROBES + 1, 'a first round, dropped, then AUTO_PROBES');
		feed.expects(true).should.equal(true);
		leafBoxes.length.should.be.above(0);
		leafBoxes.every(function (b) { return b != null; }).should.equal(true, 'each leaf takes its piece\'s exact box');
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
