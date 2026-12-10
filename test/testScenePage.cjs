var should = require('should');
var fs = require('fs');
var path = require('path');
var url = require('url');
var os = require('os');
var vm = require('vm');
var cp = require('child_process');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var checks = require('./support/sceneChecks.cjs');

// The check page's scene band and scene table (#194): the stand-alone glTF viewer (three.js's own loader, bundled, with no
// nurbs-ts code) reads the files the library writes and names the faces the library names; the page carries the vase's files
// byte for byte; and the table's five results are computed from the built dist, each failing when its property fails.

var root = path.join(__dirname, '..');
var VASE = 'editor/samples/art-nouveau-vase.graph.json';
var SIX = 'test/fixtures/507/D-six-windows.graph.json';
var VINE = 'editor/samples/vine-column.graph.json';
var read = function (p) { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); };
var mod = function (f) { return import(url.pathToFileURL(path.join(root, 'scripts/check-page', f)).href); };
var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
// the viewer's bundle run with the globals a loader needs and nothing else: no window, no document, no nurbs-ts
var run = function (bundle) {
	var sandbox = { AbortController : AbortController, TextDecoder : TextDecoder, TextEncoder : TextEncoder, navigator : { userAgent : 'node' }, setTimeout : setTimeout, clearTimeout : clearTimeout, console : console };
	vm.runInNewContext(bundle, sandbox, { filename : 'scene-viewer.bundle.js' });
	return sandbox.SceneViewer;
};
// the first output of a document with its packed meshes, the analysis mesh first (the engine's order)
var evaluate = function (file) {
	var d = read(file), out = Object.keys(d.outputs)[0], graph = new lib.Graph(), r = graph.evaluate(d, { output : out });
	var analysis = lib.Meshes.analysis(r), view = lib.Meshes.view(graph, r);
	return { file : file, doc : d, out : out, graph : graph, r : r, analysis : analysis, view : view };
};

describe('the check page: the scene viewer (#194)', function () {
	this.timeout(budget(600000));
	var B, bundle;

	before(async function () {
		B = await mod('build.mjs');
		bundle = await B.sceneViewerBundle();
	});

	it('the viewer stands alone: its bundle holds three.js and itself, and a viewer that imports dist/ is refused', async function () {
		bundle.text.length.should.be.above(1000);
		bundle.inputs.forEach(function (i) {
			(i == 'scripts/check-page/scene-viewer.mjs' || i.indexOf('node_modules/three/') == 0).should.be.true(i + ' is neither the viewer nor three.js');
		});
		bundle.inputs.filter(function (i) { return i.indexOf('GLTFLoader') >= 0; }).length.should.equal(1);
		bundle.text.should.not.containEql('Scenes.toGlb');
		// a copy of the viewer in a temporary tree that also imports the library's build
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-viewer-'));
		try {
			fs.mkdirSync(path.join(dir, 'scripts/check-page'), { recursive : true });
			fs.mkdirSync(path.join(dir, 'dist'));
			fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
			fs.writeFileSync(path.join(dir, 'dist/index.js'), 'export const x = 1;\n');
			var viewer = fs.readFileSync(path.join(root, 'scripts/check-page/scene-viewer.mjs'), 'utf8');
			fs.writeFileSync(path.join(dir, 'scripts/check-page/scene-viewer.mjs'), "import { x } from '../../dist/index.js';\n" + viewer + '\nexport const leak = x;\n');
			var message = null;
			try { await B.bundleSceneViewer(path.join(dir, 'scripts/check-page/scene-viewer.mjs'), dir); } catch (e) { message = e.message; }
			should(message).not.be.null();
			message.should.match(/dist\/index\.js/);
			message.should.match(/must stand alone/);
		} finally {
			fs.rmSync(dir, { recursive : true, force : true });
		}
	});

	it('the viewer reads the library\'s files: the same arrays and the same face names, from a .glb and from a .gltf plus .bin @slow', async function () {
		var V = run(bundle.text);
		for (var f of [ VASE, SIX ]) {
			var e = evaluate(f), scene = lib.Parts.of(e.out, e.r, e.view).scene, part = lib.Scenes.parts(scene)[0];
			var glb = lib.Scenes.toGlb(scene), gl = lib.Scenes.toGltf(scene, 'part.bin');
			var loadeds = [ [ '.glb', await V.load({ glb : glb }) ], [ '.gltf', await V.load({ gltf : gl.json, bin : gl.bin, binName : 'part.bin' }) ] ];
			loadeds.forEach(function (l) {
				var label = f + ' ' + l[0], loaded = l[1];
				loaded.parts.length.should.equal(1, label);
				loaded.parts[0].name.should.equal(e.out, label);
				JSON.stringify(loaded.parts[0].names).should.equal(JSON.stringify(part.names), label + ': the face names');
				loaded.parts[0].objects.length.should.be.above(0, label);
				loaded.parts[0].objects.forEach(function (o) {
					Buffer.compare(bytes(o.geometry.attributes.position.array), bytes(part.vertices.position)).should.equal(0, label + ': POSITION');
					Buffer.compare(bytes(o.geometry.attributes.normal.array), bytes(part.vertices.normal)).should.equal(0, label + ': NORMAL');
					Buffer.compare(bytes(o.geometry.attributes._feature_id_0.array), bytes(part.vertices.face)).should.equal(0, label + ': _FEATURE_ID_0');
					(loaded.names.get(o) === loaded.parts[0].names).should.be.true(label);
				});
			});
		}
		// a .gltf whose buffer is not the .bin that was picked is refused before parsing, and so is a data URI
		var d = evaluate(VASE), s = lib.Parts.of(d.out, d.r, d.view).scene, g = lib.Scenes.toGltf(s, 'vase.bin'), refused = null;
		try { await V.load({ gltf : g.json, bin : g.bin, binName : 'other.bin' }); } catch (x) { refused = x.message; }
		should(refused).match(/names the buffer "vase\.bin" but the file given is "other\.bin"/);
		refused = null;
		try { await V.load({ gltf : g.json.replace('"vase.bin"', '"data:application/octet-stream;base64,AAAA"'), bin : g.bin }); } catch (x) { refused = x.message; }
		should(refused).match(/must name a \.bin file next to it/);
	});

	it('the viewer names the face under a ray, as the library names that triangle: rays onto every 7th triangle of the vase\'s view part @slow', async function () {
		var V = run(bundle.text), e = evaluate(VASE), scene = lib.Parts.of(e.out, e.r, e.view).scene, part = lib.Scenes.parts(scene)[0];
		var loaded = await V.load({ glb : lib.Scenes.toGlb(scene) });
		var m = lib.MODEL_FRAME, at = function (p) { return [ m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] ]; };
		var dir = function (p) { return [ m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] ]; };
		var P = part.vertices.position, rays = 0, wrong = [];
		for (var t = 0; t < part.index.length / 3; t += 7) {
			var a = part.index[3 * t], b = part.index[3 * t + 1], c = part.index[3 * t + 2], A = [], B = [], C = [];
			for (var k = 0; k < 3; k++) { A.push(P[3 * a + k]); B.push(P[3 * b + k]); C.push(P[3 * c + k]); }
			var u = [ B[0] - A[0], B[1] - A[1], B[2] - A[2] ], w = [ C[0] - A[0], C[1] - A[1], C[2] - A[2] ];
			var n = [ u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0] ], len = Math.hypot(n[0], n[1], n[2]);
			if (!(len > 0)) continue;
			n = [ n[0] / len, n[1] / len, n[2] / len ];
			// from 1 micrometre above the centroid, along the triangle's normal by its winding, pointing back at it (mm in the model frame)
			var from = [ 0, 1, 2 ].map(function (k) { return (A[k] + B[k] + C[k]) / 3 + 1e-3 * n[k]; });
			var hit = V.nameAt(loaded, at(from), dir([ -n[0], -n[1], -n[2] ]));
			rays++;
			var want = part.names[part.vertices.face[a]];
			if (hit === null || hit.name !== want) wrong.push(t + ': ' + (hit === null ? 'no hit' : hit.name) + ' instead of ' + want);
		}
		console.log('      ' + rays + ' rays cast onto the vase\'s view part (' + part.index.length / 3 + ' triangles), ' + wrong.length + ' wrong');
		rays.should.be.above(100);
		wrong.slice(0, 5).should.eql([]);
		should(V.nameAt(loaded, [ 100, 100, 100 ], [ 1, 1, 1 ])).be.null();
	});
});

describe('the check page: the scene band and the scene table (#194)', function () {
	this.timeout(budget(1500000));
	var D, B, bundle, repo;

	// a temporary repository holding the given documents, with a build that re-exports this checkout's dist/, so that the
	// script (which refuses a dirty tree and a stale build) runs on a committed tree whatever state the checkout is in
	var makeRepo = function (files) {
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-page-'));
		var git = function () { return cp.execFileSync('git', Array.prototype.slice.call(arguments), { cwd : dir, encoding : 'utf8', env : D.gitEnv() }).trim(); };
		fs.mkdirSync(path.join(dir, 'src'));
		fs.mkdirSync(path.join(dir, 'dist'));
		fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n');
		fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{}\n');
		fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}\n');
		fs.writeFileSync(path.join(dir, '.gitignore'), 'dist/\n');
		files.forEach(function (f) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive : true }); fs.copyFileSync(path.join(root, f), path.join(dir, f)); });
		git('init', '-q');
		git('add', '-A');
		git('-c', 'user.name=check-page test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Fixture for the scene page test (#194)');
		var t = Date.now() / 1000;
		fs.utimesSync(path.join(dir, 'src', 'a.ts'), t - 100, t - 100);
		fs.utimesSync(path.join(dir, 'tsconfig.json'), t - 100, t - 100);
		fs.writeFileSync(path.join(dir, 'dist', 'index.js'), 'export * from ' + JSON.stringify(url.pathToFileURL(path.join(root, 'dist', 'index.js')).href) + ';\n');
		return dir;
	};

	before(async function () {
		D = await mod('data.mjs');
		B = await mod('build.mjs');
		bundle = await B.bundleSceneViewer();
		repo = makeRepo([ VASE, SIX, VINE ]);
	});

	after(function () {
		if (repo) fs.rmSync(repo, { recursive : true, force : true });
	});

	it('the page carries the vase\'s files, the bytes Scenes.toGlb and Scenes.toGltf give, and the viewer as one data URL @slow', async function () {
		var out = await D.run([ '--root', repo, '--scene-file', VASE, VASE ]);
		var data = out.data;
		should(data.scenes).be.undefined();
		data.sceneFile.name.should.equal('art-nouveau-vase');
		// what the library gives for the same document: the view part of every output, merged
		var d = read(VASE), graph = new lib.Graph(), scenes = [];
		Object.keys(d.outputs).forEach(function (o) {
			var r = graph.evaluate(d, { output : o });
			lib.Meshes.analysis(r);
			var v = lib.Meshes.view(graph, r);
			if (v !== null) scenes.push(lib.Parts.of(o, r, v).scene);
		});
		var scene = lib.Scenes.merge(scenes), gl = lib.Scenes.toGltf(scene, 'art-nouveau-vase.bin');
		Buffer.compare(Buffer.from(data.sceneFile.glb, 'base64'), Buffer.from(lib.Scenes.toGlb(scene))).should.equal(0);
		Buffer.compare(Buffer.from(data.sceneFile.bin, 'base64'), Buffer.from(gl.bin)).should.equal(0);
		data.sceneFile.gltf.should.equal(gl.json);
		JSON.parse(data.sceneFile.gltf).buffers[0].uri.should.equal('art-nouveau-vase.bin');
		// the page: the data, one viewer tag, the band's markup, and nothing from the network in the band
		var html = B.page(data, { title : 'The scene' }, undefined, bundle);
		html.split('src="data:text/javascript;base64,').length.should.equal(2);
		html.should.containEql(Buffer.from(bundle, 'utf8').toString('base64').slice(0, 200));
		html.should.containEql('id="scene-band"');
		html.should.not.containEql('id="scenes-band"');
		var open = '<script type="application/json" id="data">', start = html.indexOf(open) + open.length;
		var inPage = JSON.parse(html.slice(start, html.indexOf('</script>', start)));
		inPage.data.sceneFile.glb.should.equal(data.sceneFile.glb);
		var band = html.slice(html.indexOf('<section class="band" id="scene-band">'), html.indexOf('</section>', html.indexOf('id="scene-band"')));
		band.should.not.match(/https?:/);
		html.should.not.match(/innerHTML/);
		(function () { B.page(data, { title : 'x' }); }).should.throw(/bundled viewer/);
	});

	it('a page built without --scenes and --scene-file is the page main\'s scripts build from the same data @slow', async function () {
		// main as it was when this branch was made: its build.mjs, data.mjs and page.html in a temporary folder
		var base = '8f7c34a', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-page-main-'));
		try {
			['build.mjs', 'data.mjs', 'page.html'].forEach(function (f) {
				fs.writeFileSync(path.join(dir, f), cp.execFileSync('git', [ 'show', base + ':scripts/check-page/' + f ], { cwd : root, env : D.gitEnv(), maxBuffer : 1 << 26 }));
			});
			fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
			fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}\n');
			var Main = await import(url.pathToFileURL(path.join(dir, 'build.mjs')).href);
			var fixture = 'test/fixtures/wires/curve-shared.graph.json';
			var data = D.collect(await D.load(root), [ { file : fixture, doc : read(fixture) } ]);
			var texts = { title : 'A title', finding : 'Nothing changes.', labels : { tube : 'Tube' } };
			var mine = B.page({ docs : data, commit : { short : 'abc1234', branch : 'b', date : '2026-12-10T00:00:00Z' } }, texts);
			mine.should.equal(Main.page({ docs : data, commit : { short : 'abc1234', branch : 'b', date : '2026-12-10T00:00:00Z' } }, texts));
			mine.should.not.containEql('scene-band');
			mine.should.not.containEql('scenes-band');
			mine.should.not.containEql('<!--');
		} finally {
			fs.rmSync(dir, { recursive : true, force : true });
		}
	});
});
