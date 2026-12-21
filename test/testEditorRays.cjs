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
var R;
before(function () {
	var out = esbuild.buildSync({ entryPoints : [ path.join(ROOT, 'editor', 'rays.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	R = m.exports;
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
	// the preview engine's every-output answer, a turn later, counting what it was asked
	var fakeShelf = function () {
		var f = function (doc) {
			f.asked.push(doc);
			var trees = new lib.Graph().previewTrees(doc);
			return new Promise(function (ok) { setImmediate(function () { ok({ trees : trees, ms : 3 }); }); });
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

	it('draws every output as one plan whose leaves name their pieces, keeps the mesh while it is asked, dresses each piece, and measures each piece once by its tree', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees()), shelf = fakeShelf(), h = host();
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
		rays.grids.should.eql([R.VOLUME_GRID, R.VOLUME_GRID, R.VOLUME_GRID], 'each piece measured once');
		rays.boxes.should.eql(boxes, 'each over its island\'s box');
		Object.keys(h.volumes[h.volumes.length - 1]).should.eql(['a', 'b', 'c']);
		// a value of one piece changed: the shelf is asked again, and only that piece is measured again
		feed.result({ seq : 2, ok : true, shelf : true }, function () { return shelfRecord(55); });
		feed.update(true, true);
		await settle();
		shelf.asked.length.should.equal(2);
		rays.grids.length.should.equal(4, 'one piece measured again');
		Object.keys(h.volumes[h.volumes.length - 1]).sort().should.eql(['a', 'b', 'c']);
		// back on the one solid, no shelf volumes
		feed.update(true, false);
		h.volumes[h.volumes.length - 1].should.eql({});
	});

	it('says why a shelf is not drawn by rays when one of its pieces cannot be, and the mesh stands in', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees()), h = host();
		feed.shelfFrom(function () { return Promise.resolve({ trees : { a : { unsupported : 'a sweep along a spline', feature : 'a' } }, ms : 1 }); }, h);
		feed.result({ seq : 1, ok : true, shelf : true }, function () { return shelfRecord(40); });
		feed.update(true, true);
		await settle();
		rays.part.unsupported.should.match(/the piece "a" is not drawn by rays \(a sweep along a spline\)/);
		rays.active.should.equal(true, 'the adapter says it (its fallback), the mesh draws');
	});

	it('measures a piece of two separate bodies over each of its two islands and tells their sum', async function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays, fakeTrees()), h = host();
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
