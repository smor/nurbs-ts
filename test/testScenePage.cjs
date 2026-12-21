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
var VASE = 'test/fixtures/samples/art-nouveau-vase.graph.json';
var SIX = 'test/fixtures/507/D-six-windows.graph.json';
var VINE = 'test/fixtures/samples/vine-column.graph.json';
var read = function (p) { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); };
var mod = function (f) { return import(url.pathToFileURL(path.join(root, 'scripts/check-page', f)).href); };
var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
// the viewer's bundle run with the globals a loader needs and nothing else: no window, no document, no nurbs-ts
var run = function (bundle, more) {
	var sandbox = Object.assign({ AbortController : AbortController, TextDecoder : TextDecoder, TextEncoder : TextEncoder, navigator : { userAgent : 'node' }, setTimeout : setTimeout, clearTimeout : clearTimeout, console : console }, more || {});
	vm.runInNewContext(bundle, sandbox, { filename : 'scene-viewer.bundle.js' });
	return sandbox.SceneViewer;
};
// a small part: two triangles on a 10 mm square, two named faces, one edge
var nothing = function () { return { pos : new Float32Array(0), idx : new Uint32Array(0) }; };
var tiny = function () {
	return lib.Scenes.part({ id : 'tiny', mesh : { pos : Float32Array.from([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]), idx : Uint32Array.from([0, 1, 2, 0, 2, 3]), face : Uint32Array.from([0, 1]),
		names : ['a', 'b'], normal : new Float32Array(18) }, edges : { pos : Float32Array.from([0, 0, 0, 10, 0, 0]), idx : Uint32Array.from([0, 1]) }, seams : nothing(), looks : [] });
};
// a .glb of a glTF JSON and its BIN bytes, as docs/scene.md lays it out
var glbOf = function (json, bin) {
	var j = new TextEncoder().encode(JSON.stringify(json)), jl = Math.ceil(j.length / 4) * 4, bl = Math.ceil(bin.length / 4) * 4;
	var out = new Uint8Array(28 + jl + bl), dv = new DataView(out.buffer);
	dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
	dv.setUint32(12, jl, true); dv.setUint32(16, 0x4E4F534A, true); out.fill(0x20, 20, 20 + jl); out.set(j, 20);
	dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004E4942, true); out.set(bin, 28 + jl);
	return out;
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

	it('the viewer keeps a face name that starts with U+FEFF, as Scenes.parts does (CodeRabbit on #295, finding 9)', async function () {
		var V = run(bundle.text);
		var scene = lib.Scenes.part({ id : 'bom', mesh : { pos : Float32Array.from([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]), idx : Uint32Array.from([0, 1, 2, 0, 2, 3]), face : Uint32Array.from([0, 1]),
			names : ['\uFEFFtop', 'top'], normal : new Float32Array(18) }, edges : nothing(), seams : nothing(), looks : [] });
		var loaded = await V.load({ glb : lib.Scenes.toGlb(scene) });
		JSON.stringify(loaded.parts[0].names).should.equal(JSON.stringify(['\uFEFFtop', 'top']));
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

	it('the viewer fetches nothing: a .glb naming an external buffer and a .gltf naming an external image are refused, naming the URL, before any fetch', async function () {
		var fetched = [];
		var V = run(bundle.text, { fetch : function (r) { fetched.push(String(r && r.url || r)); return Promise.reject(new Error('no network in this test')); }, Request : Request, Headers : Headers, AbortSignal : AbortSignal, self : { URL : URL } });
		var scene = tiny(), glb = lib.Scenes.toGlb(scene), jl = new DataView(glb.buffer, glb.byteOffset).getUint32(12, true);
		var json = JSON.parse(Buffer.from(glb.subarray(20, 20 + jl)).toString('utf8')), bin = glb.subarray(28 + jl);
		// the POSITION view moved to a second buffer that names an https URL
		json.buffers.push({ uri : 'https://example.invalid/far.bin', byteLength : 64 });
		json.bufferViews[json.accessors[json.meshes[0].primitives[0].attributes.POSITION].bufferView].buffer = 1;
		var refused = null;
		try { await V.load({ glb : glbOf(json, bin) }); } catch (e) { refused = e.message; }
		should(refused).match(/loads nothing from the network: the file names "https:\/\/example\.invalid\/far\.bin"/);
		// a .gltf whose material names an image by a URL relative to the page
		var gl = lib.Scenes.toGltf(scene, 'tiny.bin'), g = JSON.parse(gl.json);
		g.images = [{ uri : 'texture.png' }]; g.textures = [{ source : 0 }]; g.materials[0].pbrMetallicRoughness.baseColorTexture = { index : 0 };
		refused = null;
		try { await V.load({ gltf : JSON.stringify(g), bin : gl.bin, binName : 'tiny.bin' }); } catch (e) { refused = e.message; }
		should(refused).match(/loads nothing from the network: the file names "texture\.png"/);
		fetched.should.eql([]);
		// the file as written still loads, its two names read
		JSON.stringify((await V.load({ glb : glb })).parts[0].names).should.equal('["a","b"]');
	});

	it('the viewer releases a replaced scene: every geometry, material and texture of the old one that the new one does not share is disposed, none of the new', async function () {
		var V = run(bundle.text), glb = lib.Scenes.toGlb(tiny());
		var a = await V.load({ glb : glb }), b = await V.load({ glb : glb });
		var listen = function (root) {
			var list = [], seen = new Set();
			root.traverse(function (o) {
				[o.geometry].concat(o.material || []).forEach(function (r) {
					if (!r || seen.has(r)) return; seen.add(r);
					var item = { r : r, disposed : 0 }; r.addEventListener('dispose', function () { item.disposed++; }); list.push(item);
				});
			});
			return list;
		};
		var la = listen(a.gltf.scene), lb = listen(b.gltf.scene);
		la.length.should.be.above(2); // two primitives' geometries (faces, edges) and their materials
		V.release(a.gltf.scene, b.gltf.scene).should.equal(la.length);
		la.forEach(function (x) { x.disposed.should.equal(1); });
		lb.forEach(function (x) { x.disposed.should.equal(0); });
		// a replacement that shares the old one's geometries and materials (a clone) frees nothing; neither does showing the same scene again
		V.release(b.gltf.scene, b.gltf.scene.clone()).should.equal(0);
		V.release(b.gltf.scene, b.gltf.scene).should.equal(0);
		lb.forEach(function (x) { x.disposed.should.equal(0); });
	});

	it('the scene file names its .bin by an encoded URI and keeps the plain name for the download; the viewer opens the pair', async function () {
		var D = await mod('data.mjs'), V = run(bundle.text);
		var engine = new Map([[ 'body', { view : { scene : tiny() } } ]]);
		var f = D.sceneFileOf(lib, { outputs : { body : '@body' } }, 'samples/part%.graph.json', engine);
		f.name.should.equal('part%');
		JSON.parse(f.gltf).buffers[0].uri.should.equal('part%25.bin');
		decodeURIComponent(JSON.parse(f.gltf).buffers[0].uri).should.equal(f.name + '.bin');
		var loaded = await V.load({ gltf : f.gltf, bin : Buffer.from(f.bin, 'base64'), binName : 'part%.bin' });
		JSON.stringify(loaded.parts[0].names).should.equal('["a","b"]');
		// a plain name is written as it is
		JSON.parse(D.sceneFileOf(lib, { outputs : { body : '@body' } }, 'samples/vase.graph.json', engine).gltf).buffers[0].uri.should.equal('vase.bin');
	});

	it('the scene band draws only the latest file: an earlier one that finishes or fails late changes nothing, the embedded file included', async function () {
		var html = fs.readFileSync(path.join(root, 'scripts/check-page/page.html'), 'utf8');
		var band = html.slice(html.lastIndexOf('<!--scene-file-->'), html.lastIndexOf('<!--/scene-file-->')); // the band's script, after its markup
		var code = band.slice(band.lastIndexOf('<script>') + 8, band.lastIndexOf('</script>'));
		// a page of stubs: elements that keep their text, and a viewer whose loads finish when the test says
		var els = {}, $ = function (id) { return els[id] || (els[id] = { id : id, textContent : '', listeners : {}, append : function () {}, addEventListener : function (t, f) { this.listeners[t] = f; } }); };
		var pending = [], drawn = [];
		var SceneViewer = {
			load : function (files) { return new Promise(function (resolve, reject) { pending.push({ files : files, resolve : resolve, reject : reject }); }); },
			mount : function (cv, label, loaded) { drawn.push(loaded); return { show : function (l) { drawn.push(l); } }; }
		};
		var data = { data : { sceneFile : { name : 'x', glb : Buffer.from('glb').toString('base64'), gltf : '{}', bin : '' } } };
		els.data = { textContent : JSON.stringify(data) };
		var context = { document : { getElementById : $, createElement : function () { return { append : function () {}, addEventListener : function () {} }; }, body : { append : function () {} } },
			SceneViewer : SceneViewer, atob : function (b) { return Buffer.from(b, 'base64').toString('latin1'); }, TextEncoder : TextEncoder, Uint8Array : Uint8Array, URL : URL, Blob : Blob, setTimeout : setTimeout, console : console };
		vm.runInNewContext(code, context, { filename : 'scene-band.js' });
		var tick = function () { return new Promise(function (r) { setImmediate(r); }); };
		var file = function (name) { return { name : name, arrayBuffer : function () { return Promise.resolve(new TextEncoder().encode(name).buffer); }, text : function () { return Promise.resolve(name); } }; };
		var pick = async function (names) { $('scene-input').listeners.change({ target : { files : names.map(file) } }); await tick(); };
		await tick();
		pending.length.should.equal(1); // the embedded file is loading
		// A, then B; B finishes first, then the embedded file and A finish late: only B is drawn
		await pick(['a.glb']); await pick(['b.glb']);
		pending.length.should.equal(3);
		pending[2].resolve('B'); await tick();
		pending[0].resolve('embedded'); pending[1].resolve('A'); await tick();
		drawn.should.eql(['B']);
		// C fails late after D was picked and drawn: C's error is not shown beside D
		await pick(['c.glb']); await pick(['d.glb']);
		pending[4].resolve('D'); await tick();
		pending[3].reject(new Error('C is broken')); await tick();
		drawn.should.eql(['B', 'D']);
		$('scene-error').textContent.should.equal('');
		// the latest one's own error is shown; a wrong selection after a pending load wins over it
		await pick(['e.glb']); pending[5].reject(new Error('E is broken')); await tick();
		$('scene-error').textContent.should.match(/E is broken/);
		await pick(['f.glb']); await pick(['g.gltf']); pending[6].resolve('F'); await tick();
		drawn.should.eql(['B', 'D']);
		$('scene-error').textContent.should.match(/Pick the \.gltf together with the \.bin it names/);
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
	this.timeout(budget(600000));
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

	it('the page carries the vase\'s files, the bytes Scenes.toGlb and Scenes.toGltf give, and the viewer as one inline script @slow', async function () {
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
		// one inline viewer script holding the bundle's text (claude.ai's content security policy refuses a data: script)
		html.should.not.containEql('data:text/javascript');
		html.split('<script>' + B.inlineScript(bundle) + '</script>').length.should.equal(2);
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

	it('an inline script cannot end early: every </script in any case is escaped to a text that reads the same, and <!-- or <script is refused', async function () {
		var B2 = await mod('build.mjs');
		var out = B2.inlineScript('var a = "</SCRIPT>", b = /<\\/script>/, c = `</Script>`;');
		out.should.equal('var a = "<\\/SCRIPT>", b = /<\\/script>/, c = `<\\/Script>`;');
		out.should.not.match(/<\/script/i);
		// the escaped text means what the text meant
		var ctx = {}; vm.runInNewContext(out + ' this.r = [ a, b.source, c ];', ctx);
		JSON.parse(JSON.stringify(ctx.r)).should.eql([ '</SCRIPT>', '<\\/script>', '</Script>' ]);
		(function () { B2.inlineScript('var x = "<!--";'); }).should.throw(/refused: the script holds "<!--" at 9/);
		(function () { B2.inlineScript('var x = "<SCRIPT";'); }).should.throw(/refused: the script holds "<SCRIPT" at 9/);
	});

	it('a page built without --scenes and --scene-file is the page main\'s scripts build from the same data @slow', async function () {
		// main's check-page scripts at the last commit that changed them on purpose, in a temporary folder. The reference was
		// 8f7c34a, phase 2's base; #427 (flat face colours, the part picker) and #364 (docs-only pages) changed the page since,
		// so it moved to e179697, main after #434, and #485 (the PR number in the title, the issues below it, a contents for
		// phones) to ff6e4c6, main after #485, and #413 (the texts' links) and #296 (CodeRabbit suggested at the top) to
		// 8272a0f, main after #580. Move it again, in its own commit that names the change, whenever a pull
		// request changes the page on purpose. scripts/, test/support/, the fixtures and the samples come whole: build.mjs now imports its neighbours and reads them.
		var base = '8272a0f', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-page-main-'));
		try {
			var tar = cp.execFileSync('git', [ 'archive', '--format=tar', base, 'scripts', 'test/support', 'test/fixtures', 'editor/samples', 'package.json' ], { cwd : root, env : D.gitEnv(), maxBuffer : 1 << 28 });
			cp.execFileSync('tar', [ '-x', '-C', dir ], { input : tar });
			fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'));
			var Main = await import(url.pathToFileURL(path.join(dir, 'scripts', 'check-page', 'build.mjs')).href);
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

	it('--scenes records every result true on D-six-windows and the vase, against a build before, with 0 validator errors @slow', async function () {
		var first = function (f) { return f + ':' + Object.keys(read(f).outputs)[0]; };
		var out = await D.run([ '--root', repo, '--before', repo, '--scenes', first(SIX), first(VASE) ]);
		var rows = out.data.scenes.rows;
		out.data.scenes.compared.should.equal('before');
		rows.length.should.equal(4);
		rows.forEach(function (r) {
			var label = r.file + '#' + r.out + ' (' + r.kind + ')';
			(r.error === undefined).should.be.true(label + ': ' + r.error);
			[ 'oneNamePerTriangle', 'sameAsEditor', 'cornerNormals', 'roundTrip', 'valid' ].forEach(function (k) { r.results[k].should.eql({ ok : true, reason : null }, label + ' ' + k); });
			r.validator.errors.should.equal(0, label);
			r.triangles.should.be.above(0);
			r.vertices.should.be.aboveOrEqual(r.engineVertices);
			r.faces.should.be.above(0);
			r.glbBytes.should.be.above(1000);
			D.allFive(r).should.be.true(label);
			// the validator's codes: nothing but what the scene's extensions and unreferenced accessors explain
			Object.keys(r.validator.codes.warnings).should.eql([], label);
			Object.keys(r.validator.codes.informations).forEach(function (c) { [ 'UNSUPPORTED_EXTENSION', 'UNUSED_OBJECT' ].should.containEql(c); });
		});
		console.log('      ' + rows.map(function (r) { return r.out + ' ' + r.kind + ': ' + r.triangles + ' triangles, ' + r.engineVertices + ' -> ' + r.vertices + ' vertices, ' + r.edgeSegments + ' edge and ' + r.seamSegments + ' seam segments, ' + r.glbBytes + ' bytes'; }).join('\n      '));
	});

	it('--scenes without a build before compares with the digests recorded before the phase; the vine column\'s corners apart are information and no cross @slow', async function () {
		var out = await D.run([ '--root', repo, '--scenes', VINE + ':column' ]);
		out.data.scenes.compared.should.equal('recorded');
		var rows = out.data.scenes.rows;
		rows.length.should.equal(2);
		rows.forEach(function (r) {
			should(r.error).be.undefined();
			D.allFive(r).should.be.true(r.kind + ' ' + JSON.stringify(r.results));
		});
		var apart = rows.filter(function (r) { return r.cornersApart > 0; });
		apart.length.should.be.above(0);
		apart.forEach(function (r) { r.maxAngle.should.be.above(0); });
	});

	it('every result fails when its property fails, with the reason, and the information never makes a cross @slow', async function () {
		var e = evaluate(SIX), scene = lib.Parts.of(e.out, e.r, e.analysis).scene, part = lib.Scenes.parts(scene)[0];
		D.oneNamePerTriangle(scene, part).should.eql({ ok : true, reason : null });

		// one vertex of a triangle given another face
		var face = Float32Array.from(part.vertices.face), tri = 5, vi = part.index[3 * tri + 1];
		face[vi] = (face[vi] + 1) % part.names.length;
		var first = 0;
		while (first < part.index.length / 3 && [ 0, 1, 2 ].every(function (k) { return part.index[3 * first + k] !== vi; })) first++;
		var one = D.oneNamePerTriangle(scene, Object.assign({}, part, { vertices : Object.assign({}, part.vertices, { face : face }) }));
		one.ok.should.be.false();
		one.reason.should.match(new RegExp('^triangle ' + first + ': '));

		// the lowest bit of one corner normal flipped
		D.cornerNormals(part, e.analysis).should.eql({ ok : true, reason : null });
		var cn = Float32Array.from(part.cornerNormals), bits = new Uint32Array(cn.buffer);
		bits[9 * 3 + 3 * 1 + 2] ^= 1;
		var broken = Object.assign({}, part, { cornerNormals : cn });
		var cr = D.cornerNormals(broken, e.analysis);
		cr.ok.should.be.false();
		cr.reason.should.match(/^triangle 3 corner 1 component 2: /);
		// the information is not a result: a row with a huge count of corners apart and five ticks has five ticks
		var ok = { ok : true, reason : null };
		D.allFive({ results : { a : ok, b : ok }, cornersApart : 1e6, maxAngle : 180 }).should.be.true();
		D.allFive({ results : { a : ok, b : cr }, cornersApart : 0, maxAngle : 0 }).should.be.false();
		D.allFive({ results : { a : ok, b : { ok : null, reason : 'not compared' } } }).should.be.false();
		D.allFive({ error : 'refused' }).should.be.false();
		checks.cornerStats(broken).cornersApart.should.be.aboveOrEqual(checks.cornerStats(part).cornersApart);

		// the editor's bytes: a mesh whose first normal differs
		(await D.sameAsEditor(lib, part, e.analysis)).should.eql({ ok : true, reason : null });
		var other = Object.assign({}, e.analysis, { pos : Float32Array.from(e.analysis.pos) });
		other.pos[0] += 1;
		var ed = await D.sameAsEditor(lib, part, other);
		ed.ok.should.be.false();
		ed.reason.should.match(/^vertex \d+: position component \d is not the editor's/);

		// the round trip, on a scene that cannot be read back (a buffer view past its buffer)
		D.roundTrip(lib, scene).should.eql({ ok : true, reason : null });
		var cut = { gltf : JSON.parse(JSON.stringify(scene.gltf)), buffers : scene.buffers.map(function (b) { return b.slice(0, b.byteLength - 64); }) };
		var rt = D.roundTrip(lib, cut);
		rt.ok.should.be.false();
		rt.reason.length.should.be.above(10);

		// the validator: one NORMAL scaled by 2
		var glb = Buffer.from(lib.Scenes.toGlb(scene)), jl = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + jl).toString('utf8'));
		(await D.validGlb(glb)).should.containEql({ ok : true, errors : 0 });
		var acc = json.accessors[json.meshes[0].primitives[0].attributes.NORMAL], view = json.bufferViews[acc.bufferView];
		var at = 20 + jl + 8 + (view.byteOffset || 0) + (acc.byteOffset || 0), mutated = Buffer.from(glb);
		for (var k = 0; k < 3; k++) mutated.writeFloatLE(2 * mutated.readFloatLE(at + 4 * k), at + 4 * k);
		var v = await D.validGlb(mutated);
		v.ok.should.be.false();
		v.errors.should.be.above(0);
		v.reason.should.match(/ACCESSOR_VECTOR3_NON_UNIT/);
	});
	it('an output that cannot be checked is a row with its message, a scene file outside the repository is refused, and the scenes page is made without the scene band @slow', async function () {
		var d = read(VASE);
		var rows = await D.sceneRows(lib, null, { file : VASE, doc : d, out : 'no-such-output' });
		rows.length.should.equal(1);
		rows[0].error.should.be.a.String();
		rows[0].error.length.should.be.above(0);
		D.allFive(rows[0]).should.be.false();
		var err = null;
		try { await D.run([ '--root', repo, '--scene-file', '../elsewhere.graph.json', VASE ]); } catch (e) { err = e; }
		should(err).not.be.null();
		err.message.should.match(/outside the repository/);
		err = null;
		try { await D.run([ '--root', repo, '--scene', VASE ]); } catch (e) { err = e; }
		should(err).not.be.null();
		err.message.should.match(/unknown option --scene/);
		// the scene file leaves out an output that does not evaluate or has no view mesh, says so, and still has the others
		var two = JSON.parse(JSON.stringify(d)); two.outputs.broken = '@body'; two.outputs.nomesh = '@body';
		var noMesh = new WeakSet();
		var fake = Object.assign({}, lib, { Graph : class extends lib.Graph {
			evaluate(doc, o) { if (o.output == 'broken') throw new Error('boom'); var r = super.evaluate(doc, o); if (o.output == 'nomesh') noMesh.add(r); return r; }
			exportMesh(r, q) { if (noMesh.has(r)) throw new Error('no shell mesh'); return super.exportMesh(r, q); }
		} });
		var f = D.sceneFileOf(fake, two, VASE);
		f.skipped.should.eql([{ output : 'broken', reason : 'it does not evaluate: boom' }, { output : 'nomesh', reason : 'it has no view mesh' }]);
		D.sceneFileOf(lib, d, VASE).skipped.should.eql([]);
		(function () { D.sceneFileOf(fake, { ...two, outputs : { broken : '@body' } }, VASE); }).should.throw(/no output with a view mesh.*; broken: it does not evaluate: boom/);
		// the table's page holds the rows as measured, and its script and markup stay text
		var html = B.page({ commit : { short : 'abc', branch : 'b', date : '2026-12-10T00:00:00Z' }, docs : [], scenes : { compared : 'before', rows : rows } }, { title : 'T' });
		html.should.containEql('id="scenes-band"');
		html.should.not.containEql('id="scene-band"');
		html.should.not.containEql('data:text/javascript;base64,');
		html.should.not.match(/innerHTML/);
	});
});
