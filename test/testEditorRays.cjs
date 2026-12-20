var should = require('should');
var path = require('path');
var esbuild = require('esbuild');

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

// a stand-in Rays adapter: `seen` is each part put on screen (drawn while active, replayed on activation)
var fakeRays = function () {
	var f = { part : null, active : false, max : MAX, seen : [], asked : 0 };
	f.show = function (p) { f.part = p; if (f.active) f.seen.push(p); };
	f.activate = function (on) { if (on == f.active) return; f.active = on; if (on && f.part != null) f.seen.push(f.part); };
	f.maxVectors = function () { f.asked++; return f.max; };
	return f;
};

describe('the editor gives the Rays adapter the part the mesh shows (#650)', function () {
	it('after a failed edit, choosing Rays draws the last part built, not the older one it drew before', function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays);
		var A = values(R.raysPart(boxDoc(40), undefined, MAX)), B = values(R.raysPart(boxDoc(80), undefined, MAX));
		A.should.not.eql(B, 'the two boxes\' plans differ');
		// box A drawn in Rays, then Mesh chosen
		feed.result({ seq : 1, ok : true, shelf : false }, function () { return recordOf(40); });
		feed.update(true, false);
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
		rays.seen.length.should.be.above(from, 'Rays draws a part');
		rays.seen.slice(from).forEach(function (p) { values(p).should.eql(B, 'Rays draws box B, the part the mesh shows'); });
	});

	it('plans the shown result from the document it was built from, also once its request\'s record is no longer kept', function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays);
		// the editor's records by seq (it keeps the last 20), and the document as it is now (unbuilt)
		var records = new Map([ [ 7, recordOf(40) ] ]), now = recordOf(90);
		var lookup = function (seq) { return function () { return records.get(seq) || now; }; };
		feed.result({ seq : 7, ok : true, shelf : false }, lookup(7));
		feed.update(false, false);
		// more requests (on the shelf, say) push the record of the result shown out of the 20 kept
		records.delete(7);
		feed.update(true, false);
		values(rays.seen[rays.seen.length - 1]).should.eql(values(R.raysPart(boxDoc(40), undefined, MAX)), 'Rays draws the result shown (40 mm), not the document as it is now (90 mm)');
	});

	it('plans nothing while the device\'s limit is unknown (a lost context), and plans the part shown once it is known again', function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays);
		rays.max = null;
		feed.result({ seq : 4, ok : true, shelf : false }, function () { return recordOf(60); });
		feed.update(true, false);
		rays.seen.filter(function (p) { return p.unsupported == null; }).should.eql([], 'no plan is drawn while the limit is unknown');
		rays.seen.filter(function (p) { return p.unsupported != null; }).should.eql([], 'and no refusal is given for it');
		// the context is back: the adapter tells the editor, which plans the part shown
		rays.max = MAX;
		feed.retry();
		values(rays.seen[rays.seen.length - 1]).should.eql(values(R.raysPart(boxDoc(60), undefined, MAX)));
		// once planned, a retry plans nothing again
		var n = rays.seen.length;
		feed.retry();
		rays.seen.length.should.equal(n);
	});

	it('on the shelf, says the rays do not draw it; back on the one solid, draws its part again', function () {
		var rays = fakeRays(), feed = new R.RaysFeed(rays);
		feed.result({ seq : 1, ok : true, shelf : false }, function () { return recordOf(40); });
		feed.update(true, false);
		feed.update(true, true);
		should(rays.part.unsupported).match(/shelf/, 'no plan on the shelf: the reason names it');
		feed.result({ seq : 2, ok : true, shelf : true }, function () { return recordOf(55); });
		feed.update(true, true);
		feed.update(true, false);
		values(rays.part).should.eql(values(R.raysPart(boxDoc(40), undefined, MAX)), 'the solid\'s part, not the shelf\'s request');
	});
});
