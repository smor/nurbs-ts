var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var hash = require('./support/engineHash.cjs');

// Quality profiles per task (#476, src/engine/Quality.ts): what a build makes for each task, configurable per engine, per
// view and per request. The profile decides which meshes are sent, never the exact result: every task gives the volume,
// faces and verdict that test/fixtures/engine-meshes.json recorded, and every mesh it does send has the recorded digest
// (test/support/engineHash.cjs), unless its tolerance was changed on purpose. Closedness and genus are read from the
// print mesh of the same document, evaluated by a Graph of its own.

var baseline = require('./fixtures/engine-meshes.json');
var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')); };
var kindsOf = function (replies) { return replies.map(function (r) { return r.kind; }); };

var WALL = 'test/fixtures/samples/wall-bracket.graph.json', WALL_OUTPUT = 'bracket';
var RINGS = 'test/fixtures/export-open/N-stacked-rings.graph.json', RINGS_OUTPUT = 'solid';
var CRANK = 'test/fixtures/formats/crank.graph.json';
var BATTEN = 'test/fixtures/check-pages/411/batten-bracket.graph.json';

// what each task sends, from its default profile: a result (with the analysis scene or not), a refine or not
var expected = function (task) {
	var p = lib.Quality.PROFILES[task];
	return { analysis : p.meshes.analysis, kinds : p.meshes.view == null ? ["result", "done"] : ["result", "refine", "done"] };
};

// the print mesh of a document's output, from a Graph of its own: closed 2-manifold and its genus
var printMesh = function (file, output) {
	var g = new lib.Graph(), r = g.evaluate(doc(file), { output : output });
	return g.exportMesh(r, "print").mesh.checkClosedManifold();
};

// the editor's rule as it was written in editor/main.tsx before #476 moved it into the engine (noteTime and typicalMs),
// kept here as the reference the Pacing class is held to
var editorRule = function () {
	var times = [], liveMode = true;
	return {
		note : function (ms) {
			times.push(ms);
			if (times.length > 3) times.shift();
			var m = times.slice().sort(function (a, b) { return a - b; })[Math.floor(times.length / 2)];
			if (liveMode && m > 250) liveMode = false; else if (!liveMode && m < 120) liveMode = true;
		},
		live : function () { return liveMode; },
		typical : function () { return times.length ? times.slice().sort(function (a, b) { return a - b; })[Math.floor(times.length / 2)] : 0; },
	};
};

describe("quality profiles per task (src/engine/Quality.ts, #476)", function () {
	this.timeout(budget(180000));

	describe("Quality", function () {

		it("has the five tasks; editing and viewing make today's view mesh, export today's print mesh, read from the mesher's presets", function () {
			lib.Quality.TASKS.should.eql(["moving", "editing", "viewing", "export", "analysis"]);
			var view = lib.ShellMesher.tolerance("view"), print = lib.ShellMesher.tolerance("print");
			lib.Quality.PROFILES.editing.meshes.view.should.eql(view);
			lib.Quality.PROFILES.viewing.meshes.view.should.eql(view);
			lib.Quality.TASKS.forEach(function (t) { lib.Quality.PROFILES[t].meshes.print.should.eql(print); lib.Quality.PROFILES[t].task.should.equal(t); });
			// editing is today's behaviour: the analysis mesh first, then the view mesh
			lib.Quality.PROFILES.editing.meshes.analysis.should.equal(true);
			// moving makes no view mesh; viewing sends no analysis mesh
			should(lib.Quality.PROFILES.moving.meshes.view).be.null();
			lib.Quality.PROFILES.viewing.meshes.analysis.should.equal(false);
		});

		it("resolve applies the overrides in order, the last winning, and gives a copy that shares nothing", function () {
			var p = lib.Quality.resolve("editing", { meshes : { view : { chordal : 0.05 } }, pacing : { liveBelow : 50 } }, { meshes : { view : { chordal : 0.02, angle : 10 } } }, null, undefined);
			p.meshes.view.should.eql({ chordal : 0.02, angle : 10 });
			p.pacing.should.eql({ liveBelow : 50, releaseAbove : 250, window : 3 });
			p.meshes.analysis.should.equal(true);
			p.meshes.view.chordal = 9;
			p.pacing.window = 7;
			lib.Quality.PROFILES.editing.meshes.view.chordal.should.equal(lib.ShellMesher.tolerance("view").chordal);
			lib.Quality.PROFILES.editing.pacing.window.should.equal(3);
			// the defaults are frozen to their leaves: a page cannot change every engine's profile
			Object.isFrozen(lib.Quality.PROFILES).should.equal(true);
			Object.isFrozen(lib.Quality.PROFILES.editing.meshes.view).should.equal(true);
			Object.isFrozen(lib.Quality.PROFILES.moving.pacing).should.equal(true);
			// merging leaves out fields given as undefined, as resolve does
			lib.Quality.resolve("editing", lib.Quality.merge({ meshes : { view : { chordal : 0.05 } } }, { meshes : { view : undefined } })).meshes.view.should.eql({ chordal : 0.05 });
			// a view mesh switched off
			should(lib.Quality.resolve("editing", { meshes : { view : null } }).meshes.view).be.null();
		});

		it("refuses an unknown task, an unknown field and a value out of range, naming it", function () {
			(function () { lib.Quality.resolve("fast"); }).should.throw(/unknown task "fast"/);
			(function () { lib.Quality.resolve("editing", { mesh : {} }); }).should.throw(/no field "mesh"/);
			// a profile holds no preview: the page draws it on the GPU (#497)
			(function () { lib.Quality.resolve("editing", { preview : null }); }).should.throw(/no field "preview"/);
			Object.keys(lib.Quality.PROFILES.moving).should.not.containEql("preview");
			(function () { lib.Quality.resolve("editing", { meshes : { view : { chordal : 0 } } }); }).should.throw(/positive chordal/);
			(function () { lib.Quality.resolve("editing", { meshes : { view : { chordal : 0.1, angle : -5 } } }); }).should.throw(/angle must be positive/);
			(function () { lib.Quality.resolve("editing", { pacing : { liveBelow : 300 } }); }).should.throw(/liveBelow is above/);
			(function () { lib.Quality.resolve("editing", { pacing : { window : 2.5 } }); }).should.throw(/window/);
			(function () { lib.Quality.resolve("editing", { exact : "sometimes" }); }).should.throw(/always, when-live or never/);
			(function () { lib.Quality.pick({ fast : {} }, "editing"); }).should.throw(/unknown task "fast"/);
			(function () { lib.Quality.resolve("editing", { meshes : { view : { chordal : 0.1, angel : 10 } } }); }).should.throw(/no field "angel"/);
			(function () { lib.Quality.resolve("editing", JSON.parse('{"__proto__":{"exact":"never"}}')); }).should.throw(/no field "__proto__"/);
			(function () { lib.Quality.resolve("editing", { pacing : { liveBelow : NaN } }); }).should.throw(/positive/);
			(function () { lib.Quality.resolve("editing", { meshes : { view : { chordal : Infinity } } }); }).should.throw(/positive chordal/);
		});
	});

	describe("Pacing", function () {

		it("gives the editor's sequence on recorded build times: live, on release past 250 ms, live again under 120 ms", function () {
			var p = new lib.Pacing(), ref = editorRule();
			var times = [40, 60, 80, 90, 300, 260, 900, 1200, 400, 200, 130, 125, 110, 100, 90, 2000, 50, 40, 250, 251, 252, 119, 119];
			var live = [];
			times.forEach(function (ms) {
				p.note(ms); ref.note(ms);
				p.live.should.equal(ref.live(), "after " + ms + " ms");
				p.typical().should.equal(ref.typical());
				live.push(p.live);
			});
			// it did go to on release, and came back to live
			live.should.containEql(false);
			live[live.length - 1].should.equal(true);
			live.indexOf(false).should.equal(5);
		});

		it("takes a profile's thresholds", function () {
			var p = new lib.Pacing(lib.Quality.resolve("editing", { pacing : { liveBelow : 10, releaseAbove : 20, window : 1 } }).pacing);
			p.note(25); p.live.should.equal(false);
			p.note(15); p.live.should.equal(false);
			p.note(5); p.live.should.equal(true);
			new lib.Pacing().typical().should.equal(0);
		});
	});

	describe("engine", function () {

		var closers;
		beforeEach(function () { closers = []; });
		afterEach(function () { closers.forEach(function (c) { c(); }); });
		var own = function (client) { closers.push(function () { client.close(); }); return client; };

		it("a request without a task is today's: result then refine, the recorded digests, and no field added to any reply @slow", async function () {
			var key = WALL + '#' + WALL_OUTPUT, b = baseline[key];
			var replies = await own(lib.EngineClient.local()).view("v").run({ doc : doc(WALL), output : WALL_OUTPUT });
			kindsOf(replies).should.eql(["result", "refine", "done"]);
			hash.digest(replies[0]).should.equal(b.analysis);
			hash.digest(replies[1]).should.equal(b.view);
			replies.forEach(function (r) { should(r.task).be.undefined(); });
			// the same request naming its task: the same bytes, and every reply says editing
			var named = await own(lib.EngineClient.local()).view("v").run({ doc : doc(WALL), output : WALL_OUTPUT, task : "editing" });
			hash.digest(named[0]).should.equal(b.analysis);
			hash.digest(named[1]).should.equal(b.view);
			named.forEach(function (r) { r.task.should.equal("editing"); });
		});

		[[WALL, WALL_OUTPUT], [RINGS, RINGS_OUTPUT]].forEach(function (c) {
			var key = c[0] + '#' + c[1];
			it("the exact result does not depend on the task: " + key + " under each of the five tasks @slow", async function () {
				var b = baseline[key], client = own(lib.EngineClient.local()), view = client.view("v");
				var check = printMesh(c[0], c[1]);
				for (var i = 0; i < lib.Quality.TASKS.length; i++) {
					var task = lib.Quality.TASKS[i], e = expected(task);
					var replies = await view.run({ doc : doc(c[0]), output : c[1], task : task });
					var what = key + " " + task;
					kindsOf(replies).should.eql(b.view == null ? ["result", "done"] : e.kinds, what);
					replies.forEach(function (r) { r.task.should.equal(task, what); });
					var r = replies[0];
					r.ok.should.equal(true, what);
					r.volume.should.equal(b.volume, what);
					r.verdict.kind.should.equal(b.verdict, what);
					// the analysis mesh when the task sends it, with the recorded bytes; none when it does not
					if (e.analysis) hash.digest(r).should.equal(b.analysis, what); else { should(r.scene).be.undefined(); should(r.sceneError).be.undefined(); }
					if (replies[1].kind == "refine") hash.digest(replies[1]).should.equal(b.view, what);
				}
				// the same solid's print mesh is a closed 2-manifold, and its genus is the one every task's result has
				check.closedManifold.should.equal(true);
				Number.isInteger(check.genus).should.equal(true);
			});
		});

		it("an export follows its profile's print tolerance: the recorded STL at 0.02 mm, a coarser file when a request asks for 0.2 mm", async function () {
			var key = WALL + '#' + WALL_OUTPUT, b = baseline[key], client = own(lib.EngineClient.local());
			var fine = await client.export({ id : WALL_OUTPUT + '#1', doc : doc(WALL), output : WALL_OUTPUT, format : "stl" });
			fine.ok.should.equal(true);
			should(fine.task).be.undefined();
			hash.fileDigest(fine.data).should.equal(b.stl);
			fine.deviation.should.be.belowOrEqual(lib.Quality.PROFILES.export.meshes.print.chordal);
			var coarse = await client.export({ id : WALL_OUTPUT + '#1', doc : doc(WALL), output : WALL_OUTPUT, format : "stl", task : "export", quality : { meshes : { print : { chordal : 0.2 } } } });
			coarse.ok.should.equal(true);
			coarse.task.should.equal("export");
			coarse.deviation.should.be.belowOrEqual(0.2);
			coarse.triangles.should.be.below(fine.triangles);
		});

		it("overrides merge in order: a view's finer view mesh stays its own, the engine's applies to every view, a request's wins", async function () {
			var key = WALL + '#' + WALL_OUTPUT, b = baseline[key];
			var engine = new lib.Engine({ quality : { analysis : { meshes : { view : { chordal : 0.5, angle : 30 } } } } });
			var client = own(lib.EngineClient.local(engine));
			var fine = client.view("fine", { quality : { editing : { meshes : { view : { chordal : 0.02, angle : 20 } } } } }), plain = client.view("plain");
			var f = await fine.run({ doc : doc(WALL), output : WALL_OUTPUT });
			var p = await plain.run({ doc : doc(WALL), output : WALL_OUTPUT });
			kindsOf(f).should.eql(["result", "refine", "done"]);
			f[1].deviation.should.be.belowOrEqual(0.02);
			hash.digest(f[1]).should.not.equal(b.view);
			// the other view of the same engine keeps the display tolerance, and its recorded bytes
			hash.digest(p[1]).should.equal(b.view);
			p[1].deviation.should.be.belowOrEqual(lib.Quality.PROFILES.editing.meshes.view.chordal);
			// the analysis mesh is the same for both: a profile never reaches the model
			hash.digest(f[0]).should.equal(b.analysis);
			// the engine's own change, for the analysis task: a view mesh at 0.5 mm, which the analysis task does not make by default
			var a = await plain.run({ doc : doc(WALL), output : WALL_OUTPUT, task : "analysis" });
			kindsOf(a).should.eql(["result", "refine", "done"]);
			a[1].deviation.should.be.belowOrEqual(0.5);
			// a request's own change comes after the view's: back to the display tolerance on the fine view
			var back = await fine.run({ doc : doc(WALL), output : WALL_OUTPUT, quality : { meshes : { view : lib.ShellMesher.tolerance("view") } } });
			hash.digest(back[1]).should.equal(b.view);
			// and the fine view's kept scene is not taken for a request at another tolerance, either way
			var again = await fine.run({ doc : doc(WALL), output : WALL_OUTPUT });
			hash.digest(again[1]).should.equal(hash.digest(f[1]));
		});

		it("a profile and the scenes a page holds (#315) together, under viewing: no analysis scene, the page's view scene kept, and a finer view mesh sent rather than the held one", async function () {
			var key = WALL + '#' + WALL_OUTPUT, b = baseline[key];
			var client = own(lib.EngineClient.local()), v = client.view("v");
			var first = await v.run({ doc : doc(WALL), output : WALL_OUTPUT, task : "viewing", have : {} });
			kindsOf(first).should.eql(["result", "refine", "done"]);
			should(first[0].scene).be.undefined();
			should(first[0].fingerprint).be.undefined();
			hash.digest(first[1]).should.equal(b.view);
			var held = first[1].fingerprint;
			held.should.be.a.String();
			// the same request from a page that holds that view scene: nothing is sent again, and both replies name it
			var have = {}; have[WALL_OUTPUT] = held;
			var again = await v.run({ doc : doc(WALL), output : WALL_OUTPUT, task : "viewing", have : have });
			kindsOf(again).should.eql(["result", "refine", "done"]);
			again.forEach(function (r) { should(r.scene).be.undefined(); });
			again[0].fingerprint.should.equal(held);
			again[1].fingerprint.should.equal(held);
			again[0].volume.should.equal(first[0].volume);
			// a finer view mesh asked by the same page: its scene is sent, the one held at the display tolerance does not stand for it
			var fine = await v.run({ doc : doc(WALL), output : WALL_OUTPUT, task : "viewing", have : have, quality : { meshes : { view : { chordal : 0.02, angle : 20 } } } });
			kindsOf(fine).should.eql(["result", "refine", "done"]);
			should(fine[0].scene).be.undefined();
			should(fine[1].scene).not.be.undefined();
			fine[1].fingerprint.should.not.equal(held);
			fine[1].deviation.should.be.belowOrEqual(0.02);
		});

		it("a shelf follows the profile: moving sends every output's analysis mesh and the summary, and no view mesh @slow", async function () {
			var fixture = hash.FIXTURES.find(function (f) { return f.file == CRANK; });
			var replies = await own(lib.EngineClient.local()).view("s").run({ doc : doc(CRANK), shelf : true, task : "moving" });
			kindsOf(replies).should.eql(fixture.outputs.map(function () { return "part"; }).concat(["shelf", "done"]));
			replies.slice(0, fixture.outputs.length).forEach(function (r, i) {
				hash.digest(r).should.equal(baseline[CRANK + '#' + fixture.outputs[i]].analysis);
				r.task.should.equal("moving");
			});
			replies[fixture.outputs.length].ok.should.equal(true);
			// viewing: no analysis scene on the parts, then the view mesh parts as recorded
			var v = await own(lib.EngineClient.local()).view("s").run({ doc : doc(CRANK), shelf : true, task : "viewing" });
			var n = fixture.outputs.length;
			kindsOf(v).should.eql(fixture.outputs.map(function () { return "part"; }).concat(["shelf"], fixture.outputs.map(function () { return "part"; }), ["done"]));
			v.slice(0, n).forEach(function (r) { should(r.scene).be.undefined(); });
			v.slice(n + 1, 2 * n + 1).forEach(function (r, i) { hash.digest(r).should.equal(baseline[CRANK + '#' + fixture.outputs[i]].view); });
		});

		it("meshes.brep puts the exact part in the view scene of one output (#256): its B-rep, each triangle's face and each corner's (u, v) on its surface; never in the analysis scene or on a shelf @slow", async function () {
			var key = WALL + '#' + WALL_OUTPUT, b = baseline[key];
			// off by default: the view scene has no exact part (the recorded bytes, checked above)
			lib.Quality.TASKS.forEach(function (t) { lib.Quality.PROFILES[t].meshes.brep.should.equal(false, t); });
			var client = own(lib.EngineClient.local()), v = client.view("v", { quality : { editing : { meshes : { brep : true } } } });
			var replies = await v.run({ doc : doc(WALL), output : WALL_OUTPUT, have : {} });
			kindsOf(replies).should.eql(["result", "refine", "done"]);
			// the analysis scene is the recorded one, with no exact part
			hash.digest(replies[0]).should.equal(b.analysis);
			should(lib.Scenes.parts(replies[0].scene)[0].brep).be.null();
			// the view scene carries it, its faces the result's exact shell's
			var part = lib.Scenes.parts(replies[1].scene)[0], g = new lib.Graph(), r = g.evaluate(doc(WALL), { output : WALL_OUTPUT }), shell = g.shellOf(r);
			part.brep.faces.length.should.equal(shell.faces.length);
			var nTri = part.index.length / 3;
			part.brepFace.length.should.equal(nTri);
			part.cornerUV.length.should.equal(2 * part.index.length);
			// every triangle's corners, evaluated on its face's surface at their (u, v), land on the corner's vertex (float32 positions
			// and parameters: within ON_SURFACE mm)
			var ON_SURFACE = 1e-3, surfaces = part.brep.faces.map(function (f) { return lib.Parts.toSurface(f.surface); }), worst = 0, onFace = 0;
			for (var t = 0; t < nTri; t++) {
				var f = part.brepFace[t];
				if (f === 0xFFFFFFFF) continue;
				f.should.be.below(surfaces.length);
				onFace++;
				for (var k = 0; k < 3; k++) {
					var c = 3 * t + k, vi = part.index[c], P = lib.Eval.rationalSurfacePoint(surfaces[f], part.cornerUV[2 * c], part.cornerUV[2 * c + 1]);
					var dx = P[0] - part.vertices.position[3 * vi], dy = P[1] - part.vertices.position[3 * vi + 1], dz = P[2] - part.vertices.position[3 * vi + 2];
					worst = Math.max(worst, Math.sqrt(dx * dx + dy * dy + dz * dz));
				}
			}
			onFace.should.equal(nTri, 'every triangle lies on a face of the B-rep');
			worst.should.be.below(ON_SURFACE);
			// taken again when the page holds it; a request without it gets a scene without it, never the kept one
			var again = await v.run({ doc : doc(WALL), output : WALL_OUTPUT, have : { [WALL_OUTPUT] : replies[1].fingerprint } });
			again[1].fingerprint.should.equal(replies[1].fingerprint);
			should(again[1].scene).be.undefined();
			var plain = await v.run({ doc : doc(WALL), output : WALL_OUTPUT, have : { [WALL_OUTPUT] : replies[1].fingerprint }, quality : { meshes : { brep : false } } });
			hash.digest(plain[1]).should.equal(b.view);
			should(lib.Scenes.parts(plain[1].scene)[0].brep).be.null();
			// a shelf's parts never carry it
			var shelf = await v.run({ doc : doc(WALL), shelf : true });
			shelf.filter(function (x) { return x.kind == "part" && x.scene != null; }).forEach(function (x) { should(lib.Scenes.parts(x.scene)[0].brep).be.null(); });
			// and the shelf does not throw the one solid's view scene away: back on the solid, the page's scene still stands,
			// and nothing is built or sent again (#315)
			var back = await v.run({ doc : doc(WALL), output : WALL_OUTPUT, have : { [WALL_OUTPUT] : replies[1].fingerprint } });
			kindsOf(back).should.eql(["result", "refine", "done"]);
			should(back[0].scene).be.undefined();
			back[1].fingerprint.should.equal(replies[1].fingerprint);
			should(back[1].scene).be.undefined();
			// and a profile change that is not true or false is refused
			(function () { lib.Quality.resolve("editing", { meshes : { brep : 1 } }); }).should.throw(/meshes.brep is true or false/);
		});

		it("refuses a task it does not know and a profile change it cannot read, before any work", async function () {
			var view = own(lib.EngineClient.local()).view("v"), d = doc(WALL);
			var bad = async function (extra, pattern) {
				var replies = await view.run(Object.assign({ doc : d, output : WALL_OUTPUT }, extra));
				kindsOf(replies).should.eql(["refused"]);
				replies[0].error.should.match(pattern);
			};
			await bad({ task : "fast" }, /task "fast" is not one of moving, editing, viewing, export, analysis/);
			await bad({ quality : [] }, /quality is not an object/);
			await bad({ quality : { meshes : { view : { chordal : -1 } } } }, /positive chordal/);
			await bad({ quality : { colour : "red" } }, /no field "colour"/);
			(function () { return new lib.Engine({ quality : { fast : {} } }); }).should.throw(/unknown task "fast"/);
			(function () { own(lib.EngineClient.local()).view("w", { quality : { editing : { meshes : { print : null } } } }); }).should.throw(/positive chordal/);
		});
	});

	it("the batten bracket's exact part is the same under every task: volume, faces and verdict, closed and of genus 6 @slow", async function () {
		this.timeout(budget(600000));
		var client = lib.EngineClient.local(), view = client.view("v"), first = null, analysis = null;
		try {
			for (var i = 0; i < lib.Quality.TASKS.length; i++) {
				var task = lib.Quality.TASKS[i];
				var r = (await view.run({ doc : doc(BATTEN), task : task }))[0];
				r.ok.should.equal(true, task);
				if (first == null) first = r;
				r.volume.should.equal(first.volume, task);
				r.faces.should.equal(first.faces, task);
				r.verdict.kind.should.equal(first.verdict.kind, task);
				// the tasks that send the analysis mesh send the same bytes
				if (lib.Quality.PROFILES[task].meshes.analysis) { var d = hash.digest(r); if (analysis == null) analysis = d; d.should.equal(analysis, task); }
				else should(r.scene).be.undefined();
			}
		} finally { client.close(); }
		var check = printMesh(BATTEN);
		check.closedManifold.should.equal(true);
		check.genus.should.equal(6);
	});
});
