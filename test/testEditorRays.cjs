var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var lib = require('../dist/index.js');

// What the editor gives the Rays adapter (#650, slice 2; editor/rays.ts, `RaysFeed`): the part of the exact result the
// mesh shows, planned by the editor's own planner (`raysPart`) from the document that result was built from. The adapter
// here is a stand-in that keeps what a real one would put on screen: the part it was last given, drawn while it is active,
// and replayed when it is made active again (as `raysAdapter` does). What is compared is the plans the real planner makes
// of two boxes of different widths: their values carry each box's size.

var ROOT = path.join(__dirname, '..');
var fs = require('fs');
var budget = require('./support/budget.cjs');
var R, S, D, P;
before(function () {
	var load = function (file) {
		var out = esbuild.buildSync({ entryPoints : [ path.join(ROOT, 'editor', file) ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		return m.exports;
	};
	R = load('rays.ts');
	// the preview worker's shelf planner (#650 slice 7e), bundled as the editor's worker bundles it
	S = load('shelfPlanning.ts');
	// the shelf's document as a change of its text (#650 slice 7e), and the page's shelf source that sends it
	D = load('docText.ts');
	P = load('previewTrees.ts');
});

/** The uniform vectors a plan may take on the stand-in device (a GPU's typical 1024, less the rays' own). */
var MAX = 1000;
var boxDoc = function (width) { return { version : 2, nodes : { b : { type : 'primitive/box', in : { width : width, depth : 20, height : 10 } } }, outputs : { part : '@b' } }; };
var recordOf = function (width) { return { doc : JSON.stringify(boxDoc(width)), output : undefined }; };
var values = function (part) { should.not.exist(part.unsupported, 'a box has a ray plan'); return Array.from(part.values); };
// the preview engine as the editor's feed sees it: a tree source answering from a graph of its own, a turn later (as a
// worker's reply comes), counting what it was asked; `hold` keeps the answers until `release`
var fakeTrees = function () {
	var g = new lib.Graph(), held = null;
	var f = function (doc, output) {
		f.asked.push(doc);
		var answer = function () { try { return { tree : g.previewTree(doc, output == null ? {} : { output : output }) }; } catch (e) { return { error : e.message }; } };
		return new Promise(function (ok) { var go = function () { ok(answer()); }; if (held) held.push(go); else setImmediate(go); });
	};
	f.asked = [];
	f.hold = function () { held = []; };
	f.release = function (order) { var h = held; held = null; (order ? order.map(function (i) { return h[i]; }) : h).forEach(function (go) { go(); }); };
	return f;
};
// the plan the editor's planner makes of a box's tree
var planOf = function (width) { return R.raysPart({ tree : new lib.Graph().previewTree(boxDoc(width)) }, boxDoc(width), MAX); };
// lets the trees' answers, a turn away, arrive
var flush = function () { return new Promise(function (ok) { setImmediate(function () { setImmediate(ok); }); }); };

// a stand-in Rays adapter: `seen` is each part put on screen (drawn while active, replayed on activation)
var fakeRays = function () {
	var f = { part : null, active : false, max : MAX, seen : [], asked : 0 };
	f.show = function (p) { f.part = p; if (f.active) f.seen.push(p); };
	f.activate = function (on) { if (on == f.active) return; f.active = on; if (on && f.part != null) f.seen.push(f.part); };
	// the drag's pixel ratio (whether `moving` is on), and the volumes asked (the grid's n); a volume is the plan's number of
	// values, a stand-in that tells the parts apart
	f.moves = []; f.grids = [];
	f.moving = function (on) { f.moves.push(on); };
	f.boxes = []; f.islands = [];
	f.volume = function (n, box, island) { f.grids.push(n); f.boxes.push(box); f.islands.push(island); var p = f.part;
		// (a shelf's island: a stand-in volume that tells the islands apart)
		if (box != null && p != null && p.unsupported == null) return Promise.resolve({ volume : 1000 + island }); return Promise.resolve(p == null || p.unsupported != null ? null : { volume : p.values[4] * 1000 + n }); };
	f.maxVectors = function () { f.asked++; return f.max; };
	// the looks given (#650, slice 5), each with the part shown when it came
	f.dressed = [];
	f.looks = function (looks, box, leafBoxes) { f.dressed.push({ looks : looks, box : box, leafBoxes : leafBoxes, part : f.part }); };
	return f;
};

describe('the editor gives the Rays adapter the part the mesh shows (#650)', function () {
	it('after a failed edit, choosing Rays draws the last part built, not the older one it drew before', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees());
		var A = values(planOf(40)), B = values(planOf(80));
		A.should.not.eql(B, 'the two boxes\' plans differ');
		// box A drawn in Rays, then Mesh chosen
		feed.result({ seq : 1, ok : true, shelf : false }, function () { return recordOf(40); });
		feed.update(true, false);
		await flush();
		values(rays.seen[rays.seen.length - 1]).should.eql(A);
		feed.update(false, false);
		// box B built (the mesh shows it), then an edit that fails (the mesh keeps B)
		feed.result({ seq : 2, ok : true, shelf : false }, function () { return recordOf(80); });
		feed.update(false, false);
		feed.result({ seq : 3, ok : false, shelf : false }, function () { return recordOf(-5); });
		feed.update(false, false);
		// Rays chosen: every part put on screen from now on is B
		var from = rays.seen.length;
		feed.update(true, false);
		await flush();
		rays.seen.length.should.be.above(from, 'Rays draws a part');
		rays.seen.slice(from).forEach(function (p) { values(p).should.eql(B, 'Rays draws box B, the part the mesh shows'); });
	});

	it('plans the shown result from the document it was built from, also once its request\'s record is no longer kept', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees());
		// the editor's records by seq (it keeps the last 20), and the document as it is now (unbuilt)
		var records = new Map([ [ 7, recordOf(40) ] ]), now = recordOf(90);
		var lookup = function (seq) { return function () { return records.get(seq) || now; }; };
		feed.result({ seq : 7, ok : true, shelf : false }, lookup(7));
		feed.update(false, false);
		// more requests (on the shelf, say) push the record of the result shown out of the 20 kept
		records.delete(7);
		feed.update(true, false);
		await flush();
		values(rays.seen[rays.seen.length - 1]).should.eql(values(planOf(40)), 'Rays draws the result shown (40 mm), not the document as it is now (90 mm)');
	});

	it('plans nothing while the device\'s limit is unknown (a lost context), and plans the part shown once it is known again', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees());
		rays.max = null;
		feed.result({ seq : 4, ok : true, shelf : false }, function () { return recordOf(60); });
		feed.update(true, false);
		await flush();
		rays.seen.filter(function (p) { return p.unsupported == null; }).should.eql([], 'no plan is drawn while the limit is unknown');
		rays.seen.filter(function (p) { return p.unsupported != null; }).should.eql([], 'and no refusal is given for it');
		// the context is back: the adapter tells the editor, which plans the part shown
		rays.max = MAX;
		feed.retry();
		await flush();
		values(rays.seen[rays.seen.length - 1]).should.eql(values(planOf(60)));
		// once planned, a retry plans nothing again
		var n = rays.seen.length;
		feed.retry();
		await flush();
		rays.seen.length.should.equal(n);
	});

	it('on the shelf with no source of its trees, says the rays are given none; back on the one solid, draws its part again', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees());
		feed.result({ seq : 1, ok : true, shelf : false }, function () { return recordOf(40); });
		feed.update(true, false);
		await flush();
		feed.update(true, true);
		should(rays.part.unsupported).match(/shelf/, 'no plan on the shelf: the reason names it');
		feed.result({ seq : 2, ok : true, shelf : true }, function () { return recordOf(55); });
		feed.update(true, true);
		feed.update(true, false);
		await flush();
		values(rays.part).should.eql(values(planOf(40)), 'the solid\'s part, not the shelf\'s request');
	});
});

// While a slow slider is dragged under Rays (#650, slice 4): each value's tree comes from the preview engine and is planned
// and drawn; the exact result takes over once the released values are built. Where the rays do not draw (Mesh chosen, the
// shelf, an unknown limit), the editor's GPU preview (#497) draws the gesture instead (`drawsDrag`).
describe('under Rays, a drag draws each value by rays (#650)', function () {
	var T;
	before(function () {
		var out = esbuild.buildSync({ entryPoints : [ path.join(ROOT, 'editor', 'previewTrees.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		T = m.exports;
	});

	it('draws the newest value\'s part, never an older reply over a newer one, and keeps it until the exact result is planned', async function () {
		var rays = fakeRays(), exact = fakeTrees(), drag = fakeTrees(), feed = new R.RaysFeed(rays, exact, drag);
		feed.result({ seq : 1, ok : true, shelf : false }, function () { return recordOf(40); });
		feed.update(true, false);
		await flush();
		feed.drawsDrag().should.equal(true);
		feed.gesture(true);
		// three values; their trees come back last first
		drag.hold();
		[ 50, 60, 70 ].forEach(function (w) { feed.drag(boxDoc(w), undefined); });
		drag.release([ 2, 1, 0 ]);
		await flush();
		values(rays.part).should.eql(values(planOf(70)), 'the newest value is on screen, and the older replies after it were not drawn');
		rays.active.should.equal(true);
		// a result of an older request, kept while the gesture lasts, is not drawn over the drag
		feed.result({ seq : 2, ok : true, shelf : false }, function () { return recordOf(55); });
		feed.update(true, false);
		await flush();
		values(rays.part).should.eql(values(planOf(70)));
		// released: the drag's part stays until the exact result of 70 is kept and planned; the adapter stays on meanwhile
		feed.gesture(false);
		feed.result({ seq : 3, ok : true, shelf : false }, function () { return recordOf(70); });
		feed.settle();
		exact.hold();
		feed.update(true, false);
		rays.active.should.equal(true, 'the drag\'s part (the same values) stays drawn while the exact tree is asked');
		exact.release();
		await flush();
		values(rays.part).should.eql(values(planOf(70)));
		exact.asked.length.should.equal(2, 'the first result\'s tree, then the released values\' (the older result of 55 was never asked)');
		exact.asked[1].nodes.b.in.width.should.equal(70);
	});

	it('gives each exact result\'s part its looks and box, also when its scene comes after it, and leaves a dragged value\'s part the last ones (#650, slice 5)', async function () {
		var rays = fakeRays(), drag = fakeTrees(), feed = new R.RaysFeed(rays, fakeTrees(), drag);
		var glaze = [ { id : 'g', kind : 'material', values : { color : '#1d4e5f' }, faces : [ 'b.+z' ] } ], box = { min : [0, 0, 0], max : [40, 20, 10] };
		feed.result({ seq : 1, ok : true, shelf : false }, function () { return recordOf(40); });
		feed.update(true, false);
		await flush();
		// the result's part was drawn before its scene (and looks) came: it wears none yet, then its looks once they come
		rays.dressed.length.should.equal(1);
		should(rays.dressed[0].looks).equal(null);
		feed.dress(1, { looks : glaze, box : box });
		rays.dressed.length.should.equal(2);
		rays.dressed[1].looks.should.equal(glaze);
		rays.dressed[1].box.should.equal(box);
		// a looks of another result than the one drawn is kept, not given
		feed.dress(2, { looks : [], box : null });
		rays.dressed.length.should.equal(2);
		// a drag's parts take no looks of their own (the view keeps the last, its box moved with the part)
		feed.gesture(true);
		feed.drag(boxDoc(60), undefined);
		await flush();
		values(rays.part).should.eql(values(planOf(60)));
		rays.dressed.length.should.equal(2);
		// the next exact result, its scene already in: its part and its looks together
		feed.gesture(false);
		feed.result({ seq : 2, ok : true, shelf : false }, function () { return recordOf(60); });
		feed.dress(2, { looks : glaze, box : box });
		feed.settle();
		feed.update(true, false);
		await flush();
		rays.dressed.length.should.equal(3);
		rays.dressed[2].looks.should.equal(glaze);
		values(rays.dressed[2].part).should.eql(values(planOf(60)));
	});

	it('leaves the gesture to the GPU preview where the rays do not draw: Mesh chosen, the shelf, an unknown limit', async function () {
		var rays = fakeRays(), drag = fakeTrees(), feed = new R.RaysFeed(rays, fakeTrees(), drag);
		feed.update(false, false);
		feed.drawsDrag().should.equal(false, 'Mesh chosen');
		feed.update(true, true);
		feed.drawsDrag().should.equal(false, 'on the shelf');
		feed.update(true, false);
		rays.max = null;
		feed.drawsDrag().should.equal(false, 'the device\'s limit unknown');
		rays.max = MAX;
		feed.drawsDrag().should.equal(true);
		// and a value sent outside a gesture asks nothing
		feed.drag(boxDoc(30), undefined);
		await flush();
		drag.asked.length.should.equal(0);
	});

	it('asks the preview engine one tree at a time: a value sent meanwhile waits, and a later one takes its place', async function () {
		var asked = [], answers = [];
		var asker = { preview : function (q) { asked.push(q.doc.nodes.b.in.width); return new Promise(function (ok) { answers.push(function () { ok({ kind : 'preview', ok : true, seq : asked.length, tree : new lib.Graph().previewTree(q.doc) }); }); }); } };
		var trees = T.treeSource(function () { return asker; });
		var a = trees(boxDoc(10)), b = trees(boxDoc(20)), c = trees(boxDoc(30));
		asked.should.eql([ 10 ]);
		should(await b).equal(null, 'the waiting value gave its place to a later one');
		answers.shift()();
		(await a).tree.leaves.length.should.equal(1);
		await flush();
		asked.should.eql([ 10, 30 ]);
		answers.shift()();
		var got = await c;
		(got.tree.leaves[0].shape.max[0] - got.tree.leaves[0].shape.min[0]).should.equal(30);
		// a document the engine cannot read: its words
		var bad = T.treeSource(function () { return { preview : function () { return Promise.resolve({ kind : 'preview', ok : false, error : 'no such node' }); } }; });
		(await bad(boxDoc(1))).should.eql({ error : 'no such node' });
	});

	it('draws a drag at one pixel per CSS pixel and the exact result at the screen\'s ratio, and tells the volume by rays of each part drawn', async function () {
		var rays = fakeRays(), told = [], feed = new R.RaysFeed(rays, fakeTrees(), fakeTrees(), function (m) { told.push(m); });
		feed.result({ seq : 1, ok : true, shelf : false }, function () { return recordOf(40); });
		feed.update(true, false);
		await flush();
		var exact40 = planOf(40).values[4] * 1000;
		told[told.length - 1].should.eql({ volume : exact40 + R.VOLUME_GRID, dragging : false }, 'the exact result\'s volume, on the fine grid');
		feed.gesture(true);
		rays.moves[rays.moves.length - 1].should.equal(true, 'the drag draws at ratio 1');
		feed.drag(boxDoc(70), undefined);
		await flush();
		told[told.length - 1].should.eql({ volume : planOf(70).values[4] * 1000 + R.VOLUME_GRID_MOVING, dragging : true }, 'the dragged value\'s volume, on the coarse grid');
		feed.gesture(false);
		feed.result({ seq : 2, ok : true, shelf : false }, function () { return recordOf(70); });
		feed.settle();
		feed.update(true, false);
		await flush();
		rays.moves[rays.moves.length - 1].should.equal(false, 'the exact result at the screen\'s ratio');
		told[told.length - 1].should.eql({ volume : planOf(70).values[4] * 1000 + R.VOLUME_GRID, dragging : false });
		// Mesh chosen, or the shelf: no volume by rays
		feed.update(false, false);
		should(told[told.length - 1]).equal(null);
		feed.update(true, true);
		should(told[told.length - 1]).equal(null);
	});

	it('the readout says the volume by rays: approximate while a value is dragged, with its gap to the exact volume after', function () {
		should(R.raysVolumeLine(null, 21670.4)).equal(null);
		R.raysVolumeLine({ volume : 21670.0, dragging : false }, 21670.4).should.equal('By rays: 21.67 cm³, −0.00 % from the exact volume.');
		R.raysVolumeLine({ volume : 872333.2, dragging : false }, 871028.5).should.equal('By rays: 872.33 cm³, +0.15 % from the exact volume.');
		R.raysVolumeLine({ volume : 55479.2, dragging : true }, 55000).should.equal('By rays: ≈ 55.48 cm³ at these values; the verdict, the exact volume and the STL follow on release.');
		R.raysVolumeLine({ volume : 1000, dragging : false }, null).should.equal('By rays: 1.00 cm³.');
	});
});

// The shelf by rays (#650, slice 6, XV-20): every output's tree from the preview engine (`shelfFrom`), laid out from their
// exact boxes as the mesh's shelf is, planned as one tree in islands, each pot wearing its own looks and box, and each
// piece's volume by rays measured over its island's box. The mesh stays on screen while the shelf is asked and planned.
describe('the editor gives the Rays adapter the shelf, every output in one plan (#650, slice 6)', function () {
	// three boxes of different widths on a shelf of one row
	var shelfDoc = function (w) { return { version : 2, nodes : { a : { type : 'primitive/box', in : { width : w, depth : 20, height : 10 } }, b : { type : 'primitive/box', in : { width : 30, depth : 20, height : 15 } }, c : { type : 'primitive/cylinder', in : { radius : 8, height : 25 } } },
		outputs : { a : '@a', b : '@b', c : '@c' }, view : { shelf : { rows : [ { key : 'r', label : 'one' } ], columns : [ { key : 'x', label : 'a' }, { key : 'y', label : 'b' }, { key : 'z', label : 'c' } ], place : { a : ['r', 'x'], b : ['r', 'y'], c : ['r', 'z'] } } } }; };
	var shelfRecord = function (w) { return { doc : JSON.stringify(shelfDoc(w)), output : undefined }; };
	// the preview engine's shelf answer (#650 slice 7e): every output's tree planned by the worker's planner, a turn later,
	// counting what it was asked
	var answerOf = function (trees, doc, maxVectors, cache) {
		var p = S.planShelf(trees, (doc.view || {}).shelf || null, maxVectors, cache);
		return p.unsupported != null ? { unsupported : p.unsupported, ms : 3 } : { plan : p, ms : 3 };
	};
	var fakeShelf = function () {
		var cache = new S.ShelfPlanCache();
		var f = function (text, maxVectors) {
			var doc = JSON.parse(text);
			f.asked.push(doc);
			var a = answerOf(new lib.Graph().previewTrees(doc), doc, maxVectors, cache);
			return new Promise(function (ok) { setImmediate(function () { ok(a); }); });
		};
		f.asked = [];
		return f;
	};
	var host = function () {
		var h = { volumes : [], trees : [] };
		h.dress = function (n) { return { looks : [ { faces : [n + '.side'], material : { color : '#c33' } } ], box : { min : [0, 0, 0], max : [1, 1, 1] } }; };
		h.onVolumes = function (v) { h.volumes.push(v); };
		h.onTrees = function (ms) { h.trees.push(ms); };
		return h;
	};
	var settle = async function () { for (var i = 0; i < 8; i++) await flush(); };
	// the pieces' volumes are measured once the shelf has shown no other value for a while (SHELF_VOLUME_IDLE_MS in the
	// editor): here the spec says when that pause has come (`RaysFeed`'s `paused`), and the measures then run
	var pauser = function () {
		var waiting = [];
		var f = function (then) { waiting.push(then); };
		f.pending = function () { return waiting.length; };
		f.come = async function () { waiting.splice(0).forEach(function (then) { then(); }); await settle(); };
		return f;
	};
	var feedOf = function (rays, pause) { return new R.RaysFeed(rays, fakeTrees(), undefined, undefined, undefined, undefined, pause); };

	it('draws every output as one plan whose leaves name their pieces, keeps the mesh while it is asked, dresses each piece, and measures each piece once by its tree', async function () {
		var rays = fakeRays(), pause = pauser(), feed = feedOf(rays, pause), shelf = fakeShelf(), h = host();
		feed.shelfFrom(shelf, h);
		feed.result({ seq : 1, ok : true, shelf : true }, function () { return shelfRecord(40); });
		feed.update(true, true);
		rays.active.should.equal(false, 'the mesh shows while the shelf is asked and planned');
		await settle();
		rays.active.should.equal(true);
		should.not.exist(rays.part.unsupported, 'the shelf has a ray plan');
		rays.part.pieces.should.eql(['a', 'b', 'c']);
		rays.part.islands.length.should.equal(3, 'three pieces apart: three islands');
		// laid out as the mesh's shelf is: from left to right, apart, on the ground
		var boxes = rays.part.islands.map(function (g) { return g.box; });
		boxes[0].max[0].should.be.below(boxes[1].min[0]);
		boxes[1].max[0].should.be.below(boxes[2].min[0]);
		var dress = rays.dressed[rays.dressed.length - 1];
		dress.looks.length.should.equal(3, 'every piece\'s looks');
		dress.leafBoxes.length.should.equal(rays.part.pieces.length, 'a box for each leaf');
		// each leaf's paint box is its piece's built box, moved where the shelf put it (inside its island, x apart)
		dress.leafBoxes[1].min[0].should.be.above(dress.leafBoxes[0].min[0]);
		h.trees.should.eql([3]);
		rays.grids.length.should.equal(0, 'no volume measured until the shelf has shown no other value for a while');
		pause.pending().should.be.above(0, 'the measures wait for the pause');
		await pause.come();
		rays.grids.should.eql([R.VOLUME_GRID, R.VOLUME_GRID, R.VOLUME_GRID], 'each piece measured once');
		rays.boxes.should.eql(boxes, 'each over its island\'s box');
		Object.keys(h.volumes[h.volumes.length - 1]).should.eql(['a', 'b', 'c']);
		// a value of one piece changed: the shelf is asked again, and only that piece is measured again
		feed.result({ seq : 2, ok : true, shelf : true }, function () { return shelfRecord(55); });
		feed.update(true, true);
		await settle();
		rays.grids.length.should.equal(3, 'not measured at once');
		await pause.come();
		shelf.asked.length.should.equal(2);
		rays.grids.length.should.equal(4, 'one piece measured again');
		Object.keys(h.volumes[h.volumes.length - 1]).sort().should.eql(['a', 'b', 'c']);
		// back on the one solid, no shelf volumes
		feed.update(true, false);
		h.volumes[h.volumes.length - 1].should.eql({});
	});

	// A drag on the shelf (#650 slice 7e, the owner's decision of 2026-12-22): its values come faster than
	// SHELF_VOLUME_IDLE_MS apart, and no volume pass is drawn behind their pictures; once they stop, only the pieces they
	// changed are measured, once.
	it('measures no volume while the shelf\'s values come quickly, and the changed piece once they stop', async function () {
		var rays = fakeRays(), pause = pauser(), feed = feedOf(rays, pause), shelf = fakeShelf(), h = host();
		feed.shelfFrom(shelf, h);
		feed.result({ seq : 1, ok : true, shelf : true }, function () { return shelfRecord(40); });
		feed.update(true, true);
		await settle(); await pause.come();
		rays.grids.length.should.equal(3, 'the three pieces measured at rest');
		// (each value shown before the pause comes: no pass drawn behind its picture)
		for (var k = 0; k < 6; k++) {
			var w = 41 + k;
			feed.result({ seq : 2 + k, ok : true, shelf : true }, (function (w) { return function () { return shelfRecord(w); }; })(w));
			feed.update(true, true);
			await settle();
			feed.shelfShown.should.equal(2 + k, 'value ' + (k + 1) + ' shown');
			rays.grids.length.should.equal(3, 'no volume pass while the values come (value ' + (k + 1) + ')');
		}
		shelf.asked.length.should.equal(7, 'each value shown');
		// (the pause comes: only the last value's measure runs, the values before it superseded)
		await pause.come();
		rays.grids.length.should.equal(4, 'the changed piece measured once, after the last value');
		Object.keys(h.volumes[h.volumes.length - 1]).sort().should.eql(['a', 'b', 'c']);
	});

	it('says why a shelf is not drawn by rays when one of its pieces cannot be, and the mesh stands in', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees()), h = host();
		feed.shelfFrom(function (text, max) { return Promise.resolve(answerOf({ a : { unsupported : 'a sweep along a spline', feature : 'a' } }, JSON.parse(text), max)); }, h);
		feed.result({ seq : 1, ok : true, shelf : true }, function () { return shelfRecord(40); });
		feed.update(true, true);
		await settle();
		rays.part.unsupported.should.match(/the piece "a" is not drawn by rays \(a sweep along a spline\)/);
		rays.active.should.equal(true, 'the adapter says it (its fallback), the mesh draws');
	});

	it('measures a piece of two separate bodies over each of its two islands and tells their sum', async function () {
		var rays = fakeRays(), pause = pauser(), feed = feedOf(rays, pause), h = host();
		var doc = shelfDoc(40);
		// "a": two boxes 60 mm apart, one piece of two bodies
		doc.nodes.a1 = { type : 'primitive/box', in : { width : 10, depth : 20, height : 10 } };
		doc.nodes.a2 = { type : 'transform/move', in : { of : '@a1', x : 60, y : 0, z : 0 } };
		doc.nodes.u = { type : 'boolean/union', in : { a : '@a', b : '@a2' } };
		doc.outputs.a = '@u';
		feed.shelfFrom(fakeShelf(), h);
		feed.result({ seq : 1, ok : true, shelf : true }, function () { return { doc : JSON.stringify(doc), output : undefined }; });
		feed.update(true, true);
		await settle();
		await pause.come();
		should.not.exist(rays.part.unsupported, 'the shelf has a ray plan');
		rays.part.islands.length.should.equal(4, 'two islands for "a", one each for "b" and "c"');
		var aIslands = rays.part.islands.map(function (g, i) { return { g : g, i : i }; }).filter(function (x) { return x.g.leaves.every(function (l) { return rays.part.pieces[l] == 'a'; }); });
		aIslands.length.should.equal(2);
		var asked = rays.islands.filter(function (i) { return aIslands.some(function (x) { return x.i == i; }); });
		asked.sort().should.eql(aIslands.map(function (x) { return x.i; }).sort(), 'both of "a"\'s islands measured, each alone');
		var last = h.volumes[h.volumes.length - 1];
		last.a.should.equal(2000 + aIslands[0].i + aIslands[1].i, 'the sum of its islands\' volumes');
		rays.grids.length.should.equal(4, 'four islands measured, once each');
	});
});

// The shelf planned in the preview worker (#650 slice 7e, XV-40; editor/shelfPlanning.ts): the editor's worker serves the
// engine through a port that answers a shelf request carrying `raysShelf` with the shelf's plan in place of its trees. The
// plan is held to an independent composition of the same steps (test/support/shelf.cjs: each piece's box, the layout, one
// tree, its plan in islands, every box and packing computed afresh), number for number; the worker's cache to a plan made
// from nothing.
describe('the preview worker plans the shelf, keeping what a value does not change (#650 slice 7e)', function () {
	var support = require('./support/shelf.cjs');
	var shelfDoc = function (w) { return { version : 2, nodes : { a : { type : 'primitive/box', in : { width : w, depth : 20, height : 10 } }, b : { type : 'primitive/box', in : { width : 30, depth : 20, height : 15 } }, c : { type : 'primitive/cylinder', in : { radius : 8, height : 25 } } },
		outputs : { a : '@a', b : '@b', c : '@c' }, view : { shelf : { rows : [ { key : 'r', label : 'one' } ], columns : [ { key : 'x', label : 'a' }, { key : 'y', label : 'b' }, { key : 'z', label : 'c' } ], place : { a : ['r', 'x'], b : ['r', 'y'], c : ['r', 'z'] } } } }; };
	// an engine served in this process through the worker's port: what the page would post, and every reply it receives
	var served = function () {
		var listeners = [], replies = [];
		var port = { addEventListener : function (t, l) { listeners.push(l); }, postMessage : function (m, transfer) { replies.push({ m : m, transfer : transfer }); } };
		lib.Engine.serve(S.shelfPlanning(port));
		return { replies : replies, post : function (q) { listeners.forEach(function (l) { l({ data : q }); }); } };
	};
	var until = async function (f) { for (var i = 0; i < 200 && !f(); i++) await new Promise(function (ok) { setImmediate(ok); }); };
	var same = function (a, b, what) {
		a.key.should.equal(b.key, what + ': the key');
		a.glsl.should.equal(b.glsl, what + ': the first program');
		should(a.fast).equal(b.fast, what + ': the faster program');
		Array.from(a.rows).should.eql(Array.from(b.rows), what + ': the rows');
		Array.from(a.values).should.eql(Array.from(b.values), what + ': the values');
		Array.from(a.code || []).should.eql(Array.from(b.code || []), what + ': the generic program\'s tree');
		JSON.stringify(a.islands).should.equal(JSON.stringify(b.islands), what + ': the islands');
		a.facesKey.should.equal(b.facesKey, what + ': the faces');
		JSON.stringify(a.kinds).should.equal(JSON.stringify(b.kinds), what + ': the leaves\' kinds');
		JSON.stringify(a.offsets).should.equal(JSON.stringify(b.offsets), what + ': the leaves\' offsets');
		JSON.stringify(a.bounds).should.equal(JSON.stringify(b.bounds), what + ': the bounds');
		should(a.dataWidth).equal(b.dataWidth, what + ': the texture\'s width');
		should(a.texture).equal(b.texture, what + ': read from a texture');
	};

	it('answers a shelf request with raysShelf by the plan, its numbers transferred and no trees, equal number for number to the plan composed afresh; its programs only for a key the page does not hold; a request without it keeps its trees', async function () {
		var e = served(), doc = shelfDoc(40);
		e.post({ kind : 'preview', view : 'shelf', seq : 1, doc : doc, outputs : 'all', raysShelf : { maxVectors : MAX, have : null } });
		await until(function () { return e.replies.length == 1; });
		var r = e.replies[0].m, w = r.raysShelf;
		r.kind.should.equal('preview');
		r.ok.should.equal(true);
		should(r.trees).equal(undefined, 'the trees stay in the worker');
		r.ms.should.be.a.Number();
		should.exist(w.plan, 'the plan');
		var trees = new lib.Graph().previewTrees(doc), names = Object.keys(doc.outputs), fresh = support.shelfOf(trees, names, doc.view.shelf, { maxVectors : MAX, dataTexture : true });
		same(w.plan.data, fresh.plan, 'the worker\'s plan against one composed afresh');
		w.plan.names.should.eql(names);
		names.forEach(function (n) { w.plan.moves[n].should.eql(fresh.layout.move[n]); });
		w.plan.data.pieces.should.eql(fresh.piece.map(function (k) { return names[k]; }));
		w.plan.keys.length.should.equal(3);
		w.plan.keys.forEach(function (k) { k.should.match(/^[0-9a-f]{32}$/); });
		e.replies[0].transfer.should.containEql(w.plan.data.rows.buffer);
		e.replies[0].transfer.should.containEql(w.plan.data.values.buffer);
		// the same shelf asked by a page that holds its key: no programs sent, the same numbers
		e.post({ kind : 'preview', view : 'shelf', seq : 2, doc : doc, outputs : 'all', raysShelf : { maxVectors : MAX, have : w.plan.data.key } });
		await until(function () { return e.replies.length == 2; });
		var again = e.replies[1].m.raysShelf.plan.data;
		should(again.glsl).equal(undefined, 'no first program for the key the page holds');
		should(again.fast).equal(undefined);
		Array.from(again.values).should.eql(Array.from(fresh.plan.values));
		// the engine's protocol unchanged: a request for every output without raysShelf gets its trees
		e.post({ kind : 'preview', view : 'shelf', seq : 3, doc : doc, outputs : 'all' });
		await until(function () { return e.replies.length == 3; });
		Object.keys(e.replies[2].m.trees).should.eql(names);
		should(e.replies[2].m.raysShelf).equal(undefined);
		// a piece the rays do not draw: why, in the reply
		var rounded = shelfDoc(40);
		rounded.nodes.r = { type : 'finish/round', in : { of : '@a', radius : 2, edges : 'a.*|a.*' } };
		rounded.outputs.a = '@r';
		e.post({ kind : 'preview', view : 'shelf', seq : 4, doc : rounded, outputs : 'all', raysShelf : { maxVectors : MAX, have : null } });
		await until(function () { return e.replies.length == 4; });
		e.replies[3].m.raysShelf.unsupported.should.match(/^the piece "a" is not drawn by rays/);
	});

	it('a value that changes one piece packs that piece\'s leaves alone and computes its boxes alone, and the plan equals one made from nothing; a value that changes none gives the same plan', function () {
		var g = new lib.Graph(), spec = shelfDoc(40).view.shelf, cache = new S.ShelfPlanCache();
		var t1 = g.previewTrees(shelfDoc(40)), p1 = S.planShelf(t1, spec, MAX, cache);
		cache.packed.should.equal(3, 'three leaves packed');
		cache.boxed.should.equal(3, 'three pieces\' boxes');
		var t2 = g.previewTrees(shelfDoc(55)), p2 = S.planShelf(t2, spec, MAX, cache);
		cache.packed.should.equal(4, 'only piece a\'s leaf packed again');
		cache.boxed.should.equal(4, 'only piece a\'s boxes again');
		same(p2.data, S.planShelf(t2, spec, MAX).data, 'one piece changed against a plan made from nothing');
		p2.keys[0].should.not.equal(p1.keys[0], 'piece a has another key');
		p2.keys.slice(1).should.eql(p1.keys.slice(1), 'pieces b and c keep theirs');
		p2.moves.b[0].should.be.above(p1.moves.b[0], 'the wider a pushes b along the shelf');
		// the same trees again (Auto's trial asks the same document): the last plan
		var p3 = S.planShelf(g.previewTrees(shelfDoc(55)), spec, MAX, cache);
		p3.should.equal(p2);
		cache.packed.should.equal(4);
		// Auto's trial asks the same document as a value that changes one piece: never the last plan; the piece with the most
		// leaves boxed and packed again, the rest kept; the same numbers as a plan made from nothing
		var most = Math.max.apply(null, Object.keys(t2).map(function (n) { return t2[n].leaves.length; }));
		var planned = cache.planned, packed = cache.packed, boxed = cache.boxed;
		var pt = S.planShelf(g.previewTrees(shelfDoc(55)), spec, MAX, cache, true);
		pt.should.not.equal(p2, 'a trial round reuses no plan');
		(cache.planned - planned).should.equal(1, 'a plan composed');
		(cache.packed - packed).should.equal(most, 'one piece\'s leaves packed again, the piece with the most');
		(cache.boxed - boxed).should.equal(1, 'one piece boxed again');
		same(pt.data, S.planShelf(t2, spec, MAX).data, 'a trial round');
		// another limit of the device: planned again, with the pieces' packing kept
		var p4 = S.planShelf(g.previewTrees(shelfDoc(55)), spec, MAX - 1, cache);
		p4.should.not.equal(p2);
		cache.packed.should.equal(4 + most);
		same(p4.data, S.planShelf(t2, spec, MAX - 1).data, 'another limit');
	});

	it('on the pottery\'s 73 pots, the worker\'s plan equals the plan composed afresh, and after one pot\'s height changes it packs that pot\'s leaves alone, equal to a plan made from nothing @slow', function () {
		var doc = JSON.parse(require('fs').readFileSync(path.join(ROOT, 'editor/samples/ceramics/italy-by-period.graph.json'), 'utf8'));
		var g = new lib.Graph(), names = Object.keys(doc.outputs), cache = new S.ShelfPlanCache();
		var trees = g.previewTrees(doc), p = S.planShelf(trees, doc.view.shelf, 960, cache);
		same(p.data, support.shelfOf(trees, names, doc.view.shelf, { maxVectors : 960, dataTexture : true }).plan, 'the pottery');
		var leaves = cache.packed;
		leaves.should.equal(p.data.kinds.length);
		var d = JSON.parse(JSON.stringify(doc)), sec = d.nodes.EBA_cup_section.sketch.params;
		sec.H = sec.H + 0.5;
		var t2 = g.previewTrees(d), p2 = S.planShelf(t2, d.view.shelf, 960, cache);
		var changed = p2.keys.filter(function (k, i) { return k != p.keys[i]; }).length;
		changed.should.be.above(0);
		changed.should.be.below(names.length);
		(cache.packed - leaves).should.be.below(names.length, 'only the changed pots\' leaves packed again');
		same(p2.data, S.planShelf(t2, d.view.shelf, 960).data, 'one pot changed against a plan made from nothing');
	});
});

describe('the page\'s shelf source puts back the programs the worker leaves out (#650 slice 7e)', function () {
	it('asks with the key it holds, and a plan of that key that comes without its programs gets them back; a plan of another key needs its own', async function () {
		var P = (function () {
			var out = esbuild.buildSync({ entryPoints : [ path.join(ROOT, 'editor', 'previewTrees.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
			var m = { exports : {} };
			new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
			return m.exports;
		})();
		var asked = [], answers = [];
		var plan = function (key, glsl) { var d = { key : key, rows : new Float32Array(4), values : new Float32Array(4), pieces : [] }; if (glsl != null) { d.glsl = glsl; d.fast = glsl + ' fast'; } return { plan : { data : d, names : [], moves : {}, islands : [], boxes : {}, keys : [] }, ms : 1 }; };
		var asker = function () { return { preview : function (q) { asked.push(q.raysShelf); return Promise.resolve({ kind : 'preview', ok : true, ms : 2, tree : {}, raysShelf : answers.shift() }); } }; };
		var source = P.shelfSource(asker), doc = JSON.stringify({ version : 2, nodes : {}, outputs : {} });
		answers.push(plan('k1', 'one'));
		var a = await source(doc, 500);
		a.plan.data.glsl.should.equal('one');
		should(asked[0]).eql({ maxVectors : 500, have : null });
		answers.push(plan('k1', null));
		var b = await source(doc, 500);
		asked[1].have.should.equal('k1');
		b.plan.data.glsl.should.equal('one', 'put back');
		b.plan.data.fast.should.equal('one fast');
		b.ms.should.equal(2);
		answers.push(plan('k2', null));
		var c = await source(doc, 500);
		c.error.should.match(/without its programs/);
	});
});

// The shelf's document sent as a change of its text (#650 slice 7e, the owner's decision of 2026-12-23; editor/docText.ts):
// the page sends the worker what changed in the request's text, and the worker keeps the document and parses again only
// the nodes the change touches. The worker's document must always be the page's text's: each spec edits a working document
// the way the editor does, in place included (the change an identity check on objects would miss), and holds the worker's
// document to the page's text, character for character.
describe('the shelf\'s document goes to the preview worker as a change of its text (#650 slice 7e)', function () {
	this.timeout(budget(120000));
	var POTTERY = path.join(ROOT, 'editor/samples/ceramics/italy-by-period.graph.json');
	// a repeatable sequence of numbers for the edits (no Math.random in a spec's choices)
	var lcg = function (seed) { var x = seed >>> 0; return function () { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; };

	it('finds where two texts part: the start they share, the characters cut and the text put in their place, so that applying it gives the new text', function () {
		var r = lcg(7), alphabet = 'ab{}":,0123456789';
		for (var k = 0; k < 400; k++) {
			var len = Math.floor(r() * 9000), a = '';
			for (var i = 0; i < len; i++) a += alphabet[Math.floor(r() * alphabet.length)];
			var at = Math.floor(r() * (a.length + 1)), cut = Math.floor(r() * Math.min(20, a.length - at + 1)), ins = '';
			for (var i2 = 0, n = Math.floor(r() * 12); i2 < n; i2++) ins += alphabet[Math.floor(r() * alphabet.length)];
			var b = a.slice(0, at) + ins + a.slice(at + cut), c = D.textChange(a, b);
			(a.slice(0, c.at) + c.insert + a.slice(c.at + c.cut)).should.equal(b);
			// (the longest common start: the texts agree before it and part at it)
			a.slice(0, c.at).should.equal(b.slice(0, c.at));
			(c.at == Math.min(a.length, b.length) || a[c.at] != b[c.at]).should.be.true();
			(c.at + c.cut <= a.length).should.be.true();
		}
		D.textChange('same', 'same').should.eql({ at : 4, cut : 0, insert : '' });
	});

	it('keeps the worker\'s document equal to the page\'s text through edits made in place, nodes replaced, added and removed, and changes outside the nodes; a node edit parses that node alone, and the engine leaves the document as it was @slow', function () {
		var page = JSON.parse(fs.readFileSync(POTTERY, 'utf8')), sender = new D.DocTextSender(), store = new D.DocTextStore(), g = new lib.Graph();
		var send = function () { var text = JSON.stringify(page), d = sender.next(text), doc = store.apply(d); JSON.stringify(doc).should.equal(text, 'the worker\'s document is the page\'s text'); return { d : d, doc : doc, text : text }; };
		var first = send();
		should.exist(first.d.text, 'the first text goes whole');
		store.parsedWhole.should.equal(1);
		var ids = Object.keys(page.nodes), sketches = ids.filter(function (id) { return page.nodes[id].sketch != null; }), r = lcg(11);
		var whole = store.parsedWhole;
		for (var k = 0; k < 40; k++) {
			// in place, as the editor writes some of its edits: the same objects, another value (an identity check misses it)
			var id = sketches[Math.floor(r() * sketches.length)], params = page.nodes[id].sketch.params, key = Object.keys(params)[0];
			var nodesBefore = store.parsedNodes;
			params[key] = Math.round((params[key] + 0.25 + r()) * 1000) / 1000;
			var s1 = send();
			should.not.exist(s1.d.text, 'a change, not the whole text');
			s1.d.insert.length.should.be.below(40, 'a few characters sent');
			(store.parsedNodes - nodesBefore).should.equal(1, 'the edited node parsed again, alone');
			s1.doc.nodes[id].sketch.params[key].should.equal(params[key]);
			// the engine reads the document as the worker gives it; it must leave it as it was
			if (k % 10 == 0) { g.previewTrees(s1.doc); JSON.stringify(s1.doc).should.equal(s1.text, 'the engine changed no object of the document'); }
		}
		store.parsedWhole.should.equal(whole, 'no text parsed whole for node edits');
		// a node replaced by a new object (G().nodes[id] = …), one added, one removed
		page.nodes[ids[3]] = { type : 'number', in : { value : 42 } };
		send();
		page.nodes.added_one = { type : 'number', in : { value : 7 } };
		send();
		delete page.nodes[ids[5]];
		send();
		// changes outside the nodes: the view, the outputs, the meta (parsed whole, and still equal)
		page.view = Object.assign({}, page.view, { show : ids[0] });
		send();
		page.outputs = Object.assign({}, page.outputs);
		delete page.outputs[Object.keys(page.outputs)[0]];
		send();
		page.meta.name = 'renamed';
		send();
		// the same text again: nothing parsed, the same document; asked as a change (Auto's trial), its largest node parsed again
		var n0 = store.parsedNodes, w0 = store.parsedWhole, again = send();
		store.parsedNodes.should.equal(n0);
		var trial = store.apply(sender.next(again.text), true);
		JSON.stringify(trial).should.equal(again.text);
		(store.parsedNodes - n0).should.equal(1, 'a trial parses a node again, as a value would');
		store.parsedWhole.should.equal(w0);
	});

	it('refuses a change of a text it does not hold, and the page\'s source then sends the whole text; through the worker\'s port, the plan of a document edited in place is the plan of the page\'s text', async function () {
		var listeners = [], replies = [];
		var port = { addEventListener : function (t, l) { listeners.push(l); }, postMessage : function (m) { replies.push(m); } };
		lib.Engine.serve(S.shelfPlanning(port));
		var seqs = 0, sent = [];
		var asker = function () { return { preview : function (q) {
			var seq = ++seqs, m = Object.assign({}, q, { kind : 'preview', view : 'shelf', seq : seq });
			sent.push(m);
			listeners.forEach(function (l) { l({ data : m }); });
			return new Promise(function (ok) { (function look() { var r = replies.find(function (x) { return x.seq == seq; }); if (r) ok(r); else setImmediate(look); })(); });
		} }; };
		var page = { version : 2, nodes : { a : { type : 'primitive/box', in : { width : 40, depth : 20, height : 10 } }, b : { type : 'primitive/box', in : { width : 30, depth : 20, height : 15 } } },
			outputs : { a : '@a', b : '@b' }, view : { shelf : { rows : [ { key : 'r', label : 'one' } ], columns : [ { key : 'x', label : 'a' }, { key : 'y', label : 'b' } ], place : { a : ['r', 'x'], b : ['r', 'y'] } } } };
		var source = P.shelfSource(asker), planOf = function (doc) { return S.planShelf(new lib.Graph().previewTrees(doc), doc.view.shelf, MAX).data; };
		var a1 = await source(JSON.stringify(page), MAX);
		Array.from(a1.plan.data.values).should.eql(Array.from(planOf(page).values));
		should.exist(sent[0].raysShelfText.text, 'the first text goes whole');
		should(sent[0].doc.nodes.a).equal(undefined, 'the request carries a stand-in document, not the page\'s');
		// edited in place: the worker plans the edited document
		page.nodes.a.in.width = 55;
		var a2 = await source(JSON.stringify(page), MAX);
		should.not.exist(sent[1].raysShelfText.text, 'a change of the text');
		Array.from(a2.plan.data.values).should.eql(Array.from(planOf(page).values), 'the plan of the edited text');
		JSON.stringify(a2.plan.moves).should.equal(JSON.stringify(S.planShelf(new lib.Graph().previewTrees(page), page.view.shelf, MAX).moves));
		// a new worker (its store empty): the change is refused, and the source sends the whole text
		var fresh = [];
		listeners.length = 0;
		lib.Engine.serve(S.shelfPlanning({ addEventListener : function (t, l) { listeners.push(l); fresh.push(l); }, postMessage : function (m) { replies.push(m); } }));
		page.nodes.b.in.height = 22;
		var before = sent.length, a3 = await source(JSON.stringify(page), MAX);
		(sent.length - before).should.equal(2, 'the change, refused, then the whole text');
		should.not.exist(sent[before].raysShelfText.text);
		should.exist(sent[before + 1].raysShelfText.text);
		replies.some(function (x) { return x.kind == 'refused' && x.error == D.DOC_TEXT_BEHIND; }).should.be.true();
		Array.from(a3.plan.data.values).should.eql(Array.from(planOf(page).values));
		should(replies.filter(function (x) { return x.kind == 'preview'; }).every(function (x) { return x.raysShelfText === undefined; })).be.true('no reply carries the text back');
	});
});
