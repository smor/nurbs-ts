var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// Building a result's view mesh leaves the result as it was (#220). The view mesh builds the result's exact shell
// (ShellBuilder.fromResult), which writes each edge's ends into its curve; an operand's own edge takes its curve from a
// row of its face's surface, so until #220 that wrote into the result's own surfaces, and the analysis mesh (which takes
// its normals from them) packed to other bytes once any view had been built. The shell now works on copies of the
// surfaces. Digests are test/support/engineHash.cjs's, compared with test/fixtures/engine-meshes.json.

var baseline = require('./fixtures/engine-meshes.json');
var ROOT = path.join(__dirname, '..');
var split = function (key) { var at = key.indexOf('#'); return { file : key.slice(0, at), output : key.slice(at + 1) }; };

// the analysis mesh's digest on the same result before and after its view mesh is built, and the view mesh's
var around = function (key) {
	var k = split(key), g = new lib.Graph(), r = g.evaluate(JSON.parse(fs.readFileSync(path.join(ROOT, k.file), 'utf8')), { output : k.output });
	var faces = r.result.faces.map(function (f) { return JSON.stringify(f.surface); });
	var mesh = JSON.stringify([r.result.mesh.vertices, r.result.mesh.triangles, r.result.faceOf, r.result.cornerUV]);
	var before = hash.meshDigest(lib, k.output, r, lib.Meshes.analysis(r));
	var v = lib.Meshes.view(g, r);
	var view = v == null ? null : hash.meshDigest(lib, k.output, r, v);
	var after = hash.meshDigest(lib, k.output, r, lib.Meshes.analysis(r));
	return { g : g, r : r, before : before, view : view, after : after, faces : faces, mesh : mesh };
};

// the three keys of #220, whose analysis mesh changed when the view was built first
var ISSUE = ['test/fixtures/samples/wall-bracket.graph.json#bracket', 'test/fixtures/export-open/N-stacked-rings.graph.json#solid',
	'test/fixtures/export-open/O-flush-walls.graph.json#solid'];

describe("a view mesh leaves its result as it was (#220)", function () {
	this.timeout(budget(60000));

	// the key that took 3 s or more in the cloud on 2026-12-20 runs every night; the other two, every gate (#657)
	var SLOW = ['test/fixtures/export-open/N-stacked-rings.graph.json#solid'];
	ISSUE.forEach(function (key) {
		it("the analysis mesh of " + key.split('/').pop() + " is the baseline's, before the view mesh and after it, and the view mesh is the baseline's" + (SLOW.indexOf(key) >= 0 ? " @slow" : ""), function () {
			var a = around(key);
			a.before.should.equal(baseline[key].analysis, 'before the view');
			a.after.should.equal(baseline[key].analysis, 'after the view');
			a.view.should.equal(baseline[key].view, 'the view mesh');
			// the result's surfaces bit for bit, and its mesh, corner parameters and faces as they were
			a.r.result.faces.map(function (f) { return JSON.stringify(f.surface); }).should.eql(a.faces, 'the surfaces');
			JSON.stringify([a.r.result.mesh.vertices, a.r.result.mesh.triangles, a.r.result.faceOf, a.r.result.cornerUV]).should.equal(a.mesh, 'the mesh');
		});
	});

	it("the exact shell of wall-bracket is on copies of the result's surfaces, one per surface, each control point within 1e-9 mm of the result's @slow", function () {
		var a = around(ISSUE[0]), shell = a.g.shellOf(a.r), R = a.r.result, moved = 0, worst = 0;
		shell.faces.forEach(function (F) {
			var s = R.faces[F.source].surface;
			(F.surface === s).should.equal(false, 'face ' + F.source + ' is on a copy');
			F.surface.knotsU.should.eql(s.knotsU); F.surface.knotsV.should.eql(s.knotsV);
			F.surface.controlPoints.forEach(function (row, i) { row.forEach(function (p, j) {
				var q = s.controlPoints[i][j], w = p[3], u = q[3];
				var d = Math.hypot(p[0] / w - q[0] / u, p[1] / w - q[1] / u, p[2] / w - q[2] / u);
				if (d > 0) moved++;
				worst = Math.max(worst, d);
			}); });
		});
		// the shell writes its edges' ends into some rows (the shell's vertices, on the faces to the Booleans' accuracy)
		moved.should.be.above(0, 'some control points of the shell moved to its vertices');
		worst.should.be.below(1e-9);
		// faces that share a surface in the result share its copy in the shell
		var bySurface = new Map();
		shell.faces.forEach(function (F) {
			var s = R.faces[F.source].surface;
			if (bySurface.has(s)) (bySurface.get(s) === F.surface).should.equal(true, 'one copy per surface');
			else bySurface.set(s, F.surface);
		});
		bySurface.size.should.be.below(shell.faces.length, 'wall-bracket has faces that share a surface');
	});

	it("for every key of the engine's mesh baseline, the analysis mesh is the same before and after the view mesh, on the same result, and both are the baseline's @slow", function () {
		this.timeout(budget(300000));
		var keys = Object.keys(baseline).filter(function (k) { return baseline[k].error == null; }), differ = [];
		// 33 since the batten bracket sample joined the baseline (#285, merged 2026-12-19; the night of 2026-12-20 was red on 32, #652)
		keys.length.should.equal(33);
		keys.forEach(function (key) {
			var a = around(key);
			a.before.should.equal(baseline[key].analysis, key + ': before the view');
			if (a.after !== a.before) differ.push(key);
			should(a.view).equal(baseline[key].view, key + ': the view mesh');
		});
		differ.should.eql([], 'keys whose analysis mesh changed when the view was built');
	});
});
