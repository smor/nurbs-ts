// gate:fast draws: src/model/RayPlans.ts src/model/CanonicalSupport.ts src/model/CanonicalRevolution.ts src/model/PreviewPlans.ts src/model/RayRoots.ts src/model/CanonicalRegion.ts src/model/Canonical.ts src/scene/Shelf.ts test/support/shelf.cjs test/support/rayDraw.cjs packages/draw-three/src/RayView.ts packages/draw-three/test/rays.ts
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');
var shelfSupport = require('./support/shelf.cjs');
var draw = require('./support/rayDraw.cjs');

// The shelf by rays in the browser (#650, slice 6; XV-20, XV-22): the pottery's pots as one tree, in islands, drawn by one
// program on SwiftShader (the gate's device) beside each pot's built view mesh, and measured island by island. The
// comparison and its thresholds are testRayDraw.cjs's (test/support/rayDraw.cjs).

var W = draw.W, H = draw.H, LIMIT = draw.LIMIT, OWN = draw.OWN;
var rawOf = draw.rawOf, docOf = draw.docOf, exactOf = draw.exactOf, cameraFor = draw.cameraFor, compare = draw.compare;
// the volume's grid and its bound (testRayDraw's part volumes': 480 x 480 rays, 0.2 %)
var VOLUME_N = 480, VOLUME_LIMIT = 0.002;
var dir, browser, page, vectors, device, image;

describe('the shelf by rays draws each pot as its built part and measures it (#650, slice 6)', function () {
	this.timeout(budget(600000));

	before(async function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-shelf-'));
		var pageUrl = pages.bundle('rays.ts', dir, 'rays', { width : W, height : 2 * H, background : '#fff' }, { RAY_WORKER_SOURCE : 'rayWorker.ts' });
		// (RAYS_GPU=1: the device's own GPU, for tools/exact-view/shelf.cjs --coverage; the gate draws on SwiftShader)
		browser = await chrome.chrome(process.env.RAYS_GPU === '1' ? ['--enable-gpu'] : undefined);
		page = await chrome.page(browser, pageUrl);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : 2 * H, deviceScaleFactor : 1, mobile : false });
		// (RAYS_WORKER=1: the ray view drawn in a worker, as the editor draws it since #650 slice 7b)
		vectors = await page.value('window.rays.make(' + W + ',' + H + ',' + (process.env.RAYS_WORKER === '1') + ')');
		device = await page.value('window.rays.renderer()');
		image = draw.imageOf(page);
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	// The shelf by rays (#650, slice 6, XV-20): three pots of different shapes (a cup, a jug, an amphora: open, handled,
	// necked) laid out from their exact boxes as one tree, in islands, drawn by one program; framed on each pot in turn
	// beside that pot's built view mesh moved where the shelf puts it. Pixels where the rays show another pot (a neighbour
	// in the frame) are left out of both pictures; the rest is held to the same rule as a part (at most 1 % of the pot's
	// pixels differ, all within 2 px of an edge). The 12 and the 73 pots: tools/exact-view/shelf.cjs --coverage, on a real
	// GPU (RAYS_GPU=1 RAYS_SHELF_ALL=1 run this spec over all 73; SwiftShader took 9 minutes for 12).
	// The coverage compares two of the three (the jug, its neighbour in the frame left out, and the necked amphora):
	// each pot's built mesh at 0.001 mm is most of its 40 s.
	var POTTERY = 'editor/samples/ceramics/italy-by-period.graph.json';
	// (the uploads' specs keep their shelf of three whatever RAYS_SHELF_ALL says)
	var THREE_POTS = ['EBA_cup', 'EBA_jug', 'EBA_amphora'];
	var SHELF_POTS = process.env.RAYS_SHELF_ALL === '1' ? null : THREE_POTS;
	var shelfFew = function (options) {
		var doc = docOf(POTTERY), names = SHELF_POTS || Object.keys(doc.outputs);
		var all = new lib.Graph().previewTrees(doc), trees = {};
		names.forEach(function (n) { trees[n] = all[n]; });
		return { doc : doc, names : names, shelf : shelfSupport.shelfOf(trees, names, doc.view.shelf, options) };
	};
	it('on a shelf of ' + (SHELF_POTS ? 'three' : 'all 73') + ' pots, ' + (SHELF_POTS ? 'two of them' : 'each pot') + ' framed alone, each differs from its built part on at most 1 % of its pixels, all within 2 px of an edge @slow', async function () {
		// (on SwiftShader: the program of three pots, then about 40 s a pot compared, its built part made at 0.001 mm)
		var f = shelfFew({ maxVectors : vectors - OWN, dataTexture : true }), plan = f.shelf.plan;
		this.timeout(budget(120000 + (SHELF_POTS ? 2 : f.names.length) * 80000));
		var u = await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')');
		u.drawn.should.be.true('the shelf\'s program is compiled and drawn');
		console.log('      the shelf of ' + f.names.length + ': ' + (plan.islands || []).length + ' islands, ' + (plan.texture ? 'its numbers in a data texture' : 'its numbers in uniforms') + ', ' + plan.glsl.length + ' characters of GLSL; on the canvas '
			+ u.drawnMs.toFixed(0) + ' ms after the plan, on ' + device);
		var framed = SHELF_POTS ? ['EBA_jug', 'EBA_amphora'] : f.names;
		for (var k = 0; k < f.names.length; k++) {
			var name = f.names[k];
			if (framed.indexOf(name) < 0) continue;
			var m = f.shelf.layout.move[name], leaf = f.shelf.piece.indexOf(k);
			var exact = await exactOf({ name : name, file : POTTERY, output : name, chordal : 0.001 });
			for (var i = 0; i < exact.positions.length; i++) exact.positions[i] += m[i % 3];
			var cam = cameraFor(exact.positions);
			await page.value('window.rays.exact(' + JSON.stringify(exact) + ')');
			await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
			var rd = await image('rays', 'depth'), rn = await image('rays', 'normal'), rl = await image('rays', 'leaf'), ed = await image('exact', 'depth'), en = await image('exact', 'normal');
			// (each pot is one leaf: the leaf picture's first byte is the leaf plus one)
			var others = 0;
			for (var p = 0; p < W * H; p++) if (rl.data[4 * p + 3] > 0 && rl.data[4 * p] - 1 != leaf) { rd.data[4 * p + 3] = 0; ed.data[4 * p + 3] = 0; others++; }
			var r = compare(cam, { depth : rd, normal : rn }, { depth : ed, normal : en });
			console.log('      ' + name + ': ' + r.part + ' pixels, ' + r.differing + ' differ (' + (100 * r.differing / r.part).toFixed(3) + ' %), ' + r.offEdge + ' off the edges; ' + others + ' of other pots left out');
			r.part.should.be.above(15000, name);
			(r.differing / r.part).should.be.belowOrEqual(LIMIT, name);
			r.offEdge.should.equal(0, name + ': pixels off the edges (x, y, why, the built part\'s depth, the rays\'): ' + r.off.join('; '));
		}
	});

	// The same three pots framed whole (cameraFor over the shelf's box, 640 x 480, SwiftShader): the pots covered 8,228
	// pixels when measured (the log line prints it); SHELF_COVERED, 95 % of that, keeps the equality below read on the
	// pots and fails when a change of the camera or the layout leaves the frame mostly background.
	var SHELF_COVERED = 7800;
	// the volumes' grid for the levers' equality: each pot 160 x 160 rays (the volume's own spec reads 480 x 480)
	var LEVER_VOLUME_N = 160;
	it('the shelf\'s numbers read from a data texture give the picture they give from uniforms, pixel for pixel @slow', async function () {
		this.timeout(budget(300000));
		var a = shelfFew({ maxVectors : 1e6 }).shelf.plan, b = shelfFew({ maxVectors : 64, dataTexture : true }).shelf.plan;
		should(a.texture).not.be.true();
		b.texture.should.be.true();
		var cam = cameraFor([a.bounds.min[0], a.bounds.min[1], a.bounds.min[2], a.bounds.max[0], a.bounds.max[1], a.bounds.max[2]]);
		var shots = [];
		for (var plan of [a, b]) {
			(await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')')).drawn.should.be.true();
			await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
			shots.push(await image('rays', 'depth'));
		}
		var covered = 0, differ = 0;
		for (var i = 0; i < W * H; i++) {
			if (shots[0].data[4 * i + 3] > 0) covered++;
			for (var c = 0; c < 4; c++) if (shots[0].data[4 * i + c] != shots[1].data[4 * i + c]) { differ++; break; }
		}
		console.log('      the shelf of three from uniforms and from a texture: ' + covered + ' pixels covered, ' + differ + ' differ');
		covered.should.be.above(SHELF_COVERED);
		differ.should.equal(0);
	});

	// Only what a value changes uploaded (#650 slice 7e, XV-39): a value of the same shelf (the cup made 0.5 mm taller: its
	// own numbers and the moves of the pots after it change, the rest of the plan stays) is written into the texture each
	// program reads, in place, and only its changed texels are handed WebGL, by the part's own program and by the generic
	// program; its pictures are the bytes of the same plan drawn from a texture made anew (under another key).
	// the texels (four floats) that differ between two lists of numbers laid out one after the other, as a texture holds them
	var changedTexels = function (a, b) {
		var cat = function (l) { var n = 0; l.forEach(function (x) { n += x.length; }); var out = new Float32Array(n), at = 0; l.forEach(function (x) { out.set(x, at); at += x.length; }); return out; };
		var x = cat(a), y = cat(b), n = 0;
		for (var t = 0; 4 * t < x.length; t++) for (var c = 0; c < 4; c++) if (!Object.is(x[4 * t + c], y[4 * t + c])) { n++; break; }
		return n;
	};
	// the shelf of three before and after the cup made 0.5 mm taller, planned with these options
	var tallerPlans = function (options) {
		var taller = function (doc) { doc.nodes.EBA_cup_section.sketch.params.H += 0.5; return doc; };
		var doc = docOf(POTTERY), all0 = new lib.Graph().previewTrees(doc), all1 = new lib.Graph().previewTrees(taller(docOf(POTTERY))), t0 = {}, t1 = {};
		THREE_POTS.forEach(function (n) { t0[n] = all0[n]; t1[n] = all1[n]; });
		return [shelfSupport.shelfOf(t0, THREE_POTS, doc.view.shelf, options).plan, shelfSupport.shelfOf(t1, THREE_POTS, doc.view.shelf, options).plan];
	};
	it('a value of the same shelf uploads only the texels it changes by the part\'s own program, and draws the bytes of a texture made anew @slow', async function () {
		this.timeout(budget(600000));
		var plansOf = tallerPlans;
		var own = plansOf({ maxVectors : 64, dataTexture : true }), a = own[0], b = own[1];
		a.texture.should.be.true();
		b.key.should.equal(a.key, 'the same tree');
		var changed = changedTexels([a.rows, a.values], [b.rows, b.values]), whole = a.dataWidth * Math.ceil((a.rows.length + a.values.length) / 4 / a.dataWidth);
		changed.should.be.above(0);
		var cam = cameraFor([a.bounds.min[0], a.bounds.min[1], a.bounds.min[2], a.bounds.max[0], a.bounds.max[1], a.bounds.max[2]]);
		(await page.value('window.rays.update(' + JSON.stringify(rawOf(a)) + ')')).drawn.should.be.true();
		await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
		var u = await page.value('window.rays.updateTexels(' + JSON.stringify(rawOf(b)) + ')');
		u.drawn.should.be.true();
		// (the same value again: nothing uploaded)
		(await page.value('window.rays.updateTexels(' + JSON.stringify(rawOf(b)) + ')')).texels.should.equal(0, 'the same value again uploads nothing');
		// (a trial's plan, Auto's #650 slice 7e: the same numbers, with spans to upload again, `RayData.reupload`: three
		// whole texels of the rows, and twelve floats of the values from their third, widened to four whole texels)
		var R = a.rows.length;
		(R % 4).should.equal(0);
		var again = await page.value('window.rays.updateTexels(' + JSON.stringify(Object.assign(rawOf(b), { reupload : [[0, 12], [R + 2, 12]] })) + ')');
		again.drawn.should.be.true();
		again.texels.should.equal(3 + 4, 'the texels of the spans asked, uploaded again');
		var kept = { depth : await image('rays', 'depth'), normal : await image('rays', 'normal'), leaf : await image('rays', 'leaf') };
		var fresh = await page.value('window.rays.updateTexels(' + JSON.stringify(Object.assign(rawOf(b), { key : b.key + ' anew' })) + ')');
		fresh.drawn.should.be.true();
		var made = { depth : await image('rays', 'depth'), normal : await image('rays', 'normal'), leaf : await image('rays', 'leaf') };
		console.log('      the part\'s own program: ' + u.texels + ' texels uploaded for the value, ' + changed + ' changed, ' + whole + ' in its texture; ' + fresh.texels + ' for a texture made anew');
		u.texels.should.equal(changed, 'the changed texels alone');
		fresh.texels.should.be.aboveOrEqual(whole, 'a texture made anew is uploaded whole');
		var covered = 0;
		Object.keys(kept).forEach(function (o) {
			Buffer.compare(Buffer.from(kept[o].data), Buffer.from(made[o].data)).should.equal(0, 'the ' + o + ' picture, byte for byte');
		});
		for (var i = 0; i < W * H; i++) if (kept.depth.data[4 * i + 3] > 0) covered++;
		covered.should.be.above(SHELF_COVERED);
		// a restored context holds no texture (`refreshFloatTextures`): the next value of the same tree (the cup as before,
		// written in place) is uploaded whole, not as its changed texels alone into the new storage, and its pictures are
		// those of its texture made anew, byte for byte
		(await page.value('window.rays.loseAndRestore()')).should.be.true();
		var restored = await page.value('window.rays.updateTexels(' + JSON.stringify(Object.assign(rawOf(a), { key : b.key + ' anew' })) + ')');
		restored.drawn.should.be.true();
		console.log('      after a lost context restored: ' + restored.texels + ' texels uploaded for the next value, ' + whole + ' in its texture');
		restored.texels.should.be.aboveOrEqual(whole, 'uploaded whole after the restore');
		var back = { depth : await image('rays', 'depth'), normal : await image('rays', 'normal'), leaf : await image('rays', 'leaf') };
		(await page.value('window.rays.updateTexels(' + JSON.stringify(Object.assign(rawOf(a), { key : a.key + ' made anew' })) + ')')).drawn.should.be.true();
		var anew = { depth : await image('rays', 'depth'), normal : await image('rays', 'normal'), leaf : await image('rays', 'leaf') };
		Object.keys(anew).forEach(function (o) {
			Buffer.compare(Buffer.from(back[o].data), Buffer.from(anew[o].data)).should.equal(0, 'the ' + o + ' picture after the restore, byte for byte');
		});
	});
	it('a value of the same shelf uploads only the texels it changes by the generic program, and draws the bytes of a texture made anew, a plan of fewer numbers in the same height too @slow', async function () {
		// (on SwiftShader the generic program's compile takes about 325 s)
		this.timeout(budget(600000));
		var plansOf = tallerPlans;
		// the generic program: its texture of code, rows and values, kept at its size
		var gen = plansOf({ maxVectors : vectors - OWN, dataTexture : true, reference : true }), ga = draw.genericRawOf(gen[0], 'value'), gb = draw.genericRawOf(gen[1], 'value');
		ga.key.should.equal(gb.key);
		var g = await page.value('window.rays.makeGeneric(' + W + ',' + H + ',' + JSON.stringify(lib.RayPlans.GENERIC) + ',' + lib.RayPlans.GENERIC_WIDTH + ')');
		g.ok.should.be.true();
		(await page.value('window.rays.updateTexels(' + JSON.stringify(ga) + ', true)')).drawn.should.be.true();
		var gu = await page.value('window.rays.updateTexels(' + JSON.stringify(gb) + ', true)');
		var gchanged = changedTexels([gen[0].code, gen[0].rows, gen[0].values], [gen[1].code, gen[1].rows, gen[1].values]);
		var gwhole = lib.RayPlans.GENERIC_WIDTH * Math.ceil((gen[0].code.length + gen[0].rows.length + gen[0].values.length) / 4 / lib.RayPlans.GENERIC_WIDTH);
		console.log('      the generic program: ' + gu.texels + ' texels uploaded for the value, ' + gchanged + ' changed, ' + gwhole + ' in its texture');
		gu.drawn.should.be.true();
		gu.generic.should.be.true('drawn by the generic program');
		gu.texels.should.equal(gchanged, 'the changed texels alone');
		gchanged.should.be.below(gwhole);
		// its pictures, written in place, are those of a texture made anew: the value (the same size), and a shelf of two
		// pots after the three (fewer numbers in the same height: the rest of the texture zeroed in place); a shelf of eight,
		// taller, between them makes the texture anew
		var potsOf = function (names) {
			var doc = docOf(POTTERY), all = new lib.Graph().previewTrees(doc), t = {};
			names.forEach(function (n) { t[n] = all[n]; });
			return draw.genericRawOf(shelfSupport.shelfOf(t, names, doc.view.shelf, { maxVectors : vectors - OWN, dataTexture : true, reference : true }).plan, 'pots ' + names.length);
		};
		var two = potsOf(['EBA_jug', 'EBA_amphora']), eight = potsOf(Object.keys(docOf(POTTERY).outputs).slice(0, 8));
		var gcam = cameraFor([gen[1].bounds.min[0], gen[1].bounds.min[1], gen[1].bounds.min[2], gen[1].bounds.max[0], gen[1].bounds.max[1], gen[1].bounds.max[2]]);
		var outs = ['depth', 'normal', 'leaf'];
		var shots = async function (raw) { var r = await page.value('window.rays.genericPictures(' + JSON.stringify(raw) + ',"front",' + JSON.stringify(gcam) + ',' + JSON.stringify(outs) + ')'); r.drawn.should.be.true(); r.generic.should.be.true(); return r.pictures; };
		var g1 = await shots(gb), t1 = await shots(two);
		(await page.value('window.rays.updateTexels(' + JSON.stringify(eight) + ', true)')).texels.should.be.above(gwhole, 'the eight pots\' texture, taller, made anew');
		var g2 = await shots(gb);
		(await page.value('window.rays.updateTexels(' + JSON.stringify(eight) + ', true)')).drawn.should.be.true();
		var t2 = await shots(two);
		var coveredTwo = 0, b2 = Buffer.from(t2.depth, 'base64');
		for (var q = 0; q < W * H; q++) if (b2[4 * q + 3] > 0) coveredTwo++;
		coveredTwo.should.be.above(SHELF_COVERED / 2, 'the two pots are in the frame');
		outs.forEach(function (o) {
			Buffer.compare(Buffer.from(g1[o], 'base64'), Buffer.from(g2[o], 'base64')).should.equal(0, 'the value\'s ' + o + ' picture, in place against made anew');
			Buffer.compare(Buffer.from(t1[o], 'base64'), Buffer.from(t2[o], 'base64')).should.equal(0, 'the two pots\' ' + o + ' picture, shrunk in place against made anew');
		});
	});

	// Slice 7b's levers (#650): the shelf's islands go through the same culled leaves and the solver written for its degree.
	// Its pictures (depth, normal, leaf) and each pot's volume by rays, with the plan's first program and with its faster one
	// (`RayPlan.fast`), are the reference plan's, the same to the byte and to
	// the last digit; a volume is the sum of the same lengths, so it is equal, not near.
	it('the shelf of three with slice 7b\'s levers draws the reference plan\'s pictures, byte for byte, and measures the same volumes @slow', async function () {
		this.timeout(budget(600000));
		var fast = shelfFew({ maxVectors : vectors - OWN, dataTexture : true }).shelf.plan, ref = shelfFew({ maxVectors : vectors - OWN, dataTexture : true, reference : true }).shelf.plan;
		fast.boxAt.should.be.a.Number();
		should(ref.boxAt).equal(undefined);
		var cam = cameraFor([fast.bounds.min[0], fast.bounds.min[1], fast.bounds.min[2], fast.bounds.max[0], fast.bounds.max[1], fast.bounds.max[2]]);
		var boxes = JSON.stringify(fast.islands.map(function (g) { return g.box; })), out = [];
		// (the pots are revolutions: the plan's faster program, `fast`, writes their sextics' solver out too; drawn on its own)
		fast.fast.should.be.a.String();
		var faster = Object.assign({}, fast, { key : fast.key + ' fast', glsl : fast.fast });
		for (var plan of [ref, fast, faster]) {
			(await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')')).drawn.should.be.true();
			await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
			var shot = { depth : await image('rays', 'depth'), normal : await image('rays', 'normal'), leaf : await image('rays', 'leaf') };
			shot.volumes = (await page.value('window.rays.volumes(' + JSON.stringify(rawOf(plan)) + ',' + LEVER_VOLUME_N + ',' + boxes + ')')).volumes;
			out.push(shot);
		}
		var covered = 0;
		for (var i = 0; i < W * H; i++) if (out[0].depth.data[4 * i + 3] > 0) covered++;
		covered.should.be.above(SHELF_COVERED);
		out[0].volumes.every(function (v) { return v != null; }).should.be.true();
		[1, 2].forEach(function (o) {
			var differ = { depth : 0, normal : 0, leaf : 0 };
			for (var i = 0; i < W * H; i++) Object.keys(differ).forEach(function (k) { for (var c = 0; c < 4; c++) if (out[o][k].data[4 * i + c] != out[0][k].data[4 * i + c]) { differ[k]++; break; } });
			console.log('      the shelf of three, ' + (o == 1 ? 'first' : 'faster') + ' program against the reference: ' + covered + ' pixels covered, ' + JSON.stringify(differ) + ' differ; volumes ' + out[o].volumes.join(', ') + ' against ' + out[0].volumes.join(', '));
			differ.should.eql({ depth : 0, normal : 0, leaf : 0 });
			out[o].volumes.should.eql(out[0].volumes);
		});
	});

	// The generic program (#650 slice 7c) on the shelf of three: its tree, its islands and their boxes read from its data
	// texture, it draws the reference plan's depth, normal, leaf and shaded pictures byte for byte, with no shader handed to WebGL
	// between the plan and its first picture, and measures each pot's volume to the last bit.
	it('the generic program draws the shelf of three as its reference plan, plain and shaded, byte for byte, with no shader compiled for it, and measures the same volumes @slow', async function () {
		this.timeout(budget(600000));
		var ref = shelfFew({ maxVectors : vectors - OWN, dataTexture : true, reference : true }).shelf.plan;
		ref.code.should.be.instanceOf(Float32Array);
		var made = await page.value('window.rays.makeGeneric(' + W + ',' + H + ',' + JSON.stringify(lib.RayPlans.GENERIC) + ',' + lib.RayPlans.GENERIC_WIDTH + ')');
		console.log('      the generic program compiled and drawn once in ' + made.ms.toFixed(0) + ' ms on ' + device);
		made.ok.should.be.true('the generic program compiles and draws');
		var cam = cameraFor([ref.bounds.min[0], ref.bounds.min[1], ref.bounds.min[2], ref.bounds.max[0], ref.bounds.max[1], ref.bounds.max[2]]);
		var outputs = ['depth', 'normal', 'leaf', 'shaded'], shots = {}, volumes = {};
		for (var role of ['front', 'back']) {
			var raw = draw.genericRawOf(ref, 'shelf ' + role);
			// (the reference program in the back: the comparison is with the reference plan's own program)
			delete raw.fast;
			shots[role] = await page.value('window.rays.genericPictures(' + JSON.stringify(raw) + ',' + JSON.stringify(role) + ',' + JSON.stringify(cam) + ',' + JSON.stringify(outputs) + ')');
			shots[role].drawn.should.be.true();
			volumes[role] = [];
			for (var k = 0; k < ref.islands.length; k++) {
				var v = await page.value('window.rays.genericVolume(' + JSON.stringify(raw) + ',' + JSON.stringify(role) + ',' + LEVER_VOLUME_N + ',' + JSON.stringify(ref.islands[k].box) + ',' + k + ')');
				volumes[role].push(v.volume == null ? null : v.volume.volume);
			}
		}
		shots.front.generic.should.be.true('the first picture is the generic program\'s');
		shots.front.compiled.should.equal(0, 'no ray shader handed to WebGL between the plan and its first picture');
		shots.back.generic.should.be.false();
		var covered = 0, differ = { depth : 0, normal : 0, leaf : 0, shaded : 0 };
		outputs.forEach(function (o) {
			var a = Buffer.from(shots.front.pictures[o], 'base64'), b = Buffer.from(shots.back.pictures[o], 'base64');
			for (var i = 0; i < W * H; i++) {
				if (o == 'depth' && b[4 * i + 3] > 0) covered++;
				for (var c = 0; c < 4; c++) if (a[4 * i + c] != b[4 * i + c]) { differ[o]++; break; }
			}
		});
		console.log('      the shelf of three, generic against reference: ' + covered + ' pixels covered, ' + JSON.stringify(differ) + ' differ; volumes ' + volumes.front.join(', ') + ' against ' + volumes.back.join(', '));
		covered.should.be.above(SHELF_COVERED);
		differ.should.eql({ depth : 0, normal : 0, leaf : 0, shaded : 0 });
		volumes.back.every(function (v) { return v != null; }).should.be.true();
		volumes.front.should.eql(volumes.back);
	});

	it('each pot\'s volume by 480 x 480 rays on the GPU over its own island is within 0.2 % of Pappus\'s theorem on its meridian, on the shelf of three @slow', async function () {
		this.timeout(budget(300000));
		var f = shelfFew({ maxVectors : vectors - OWN, dataTexture : true }), plan = f.shelf.plan;
		var r = await page.value('window.rays.volumes(' + JSON.stringify(rawOf(plan)) + ',' + VOLUME_N + ',' + JSON.stringify(plan.islands.map(function (g) { return g.box; })) + ')');
		var worst = 0;
		plan.islands.forEach(function (g, i) {
			g.leaves.length.should.equal(1, 'one pot an island');
			var leaf = f.shelf.tree.leaves[g.leaves[0]], name = f.names[f.shelf.piece[g.leaves[0]]], exact = shelfSupport.pappus(leaf.shape);
			should.exist(r.volumes[i], name + ': the device measured a volume');
			var off = r.volumes[i] / exact - 1;
			worst = Math.max(worst, Math.abs(off));
			Math.abs(off).should.be.below(VOLUME_LIMIT, name + ': ' + r.volumes[i] + ' by rays, ' + exact + ' by Pappus');
		});
		console.log('      ' + plan.islands.length + ' pots: the worst volume by rays ' + (100 * worst).toFixed(4) + ' % off Pappus; all measured in ' + r.ms.toFixed(0) + ' ms (SwiftShader)');
	});
});
