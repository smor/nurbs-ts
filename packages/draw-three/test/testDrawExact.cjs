// gate:fast draws: packages/draw-three/ editor/fit.ts scripts/check-page/png.mjs test/support/chrome.cjs src/scene/ src/engine/Parts.ts
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var chrome = require('../../../test/support/chrome.cjs');
var budget = require('../../../test/support/budget.cjs');
var pages = require('./support/pages.cjs');

// Exact shading (#256): a part with its exact data (#254) drawn by `createDrawing` as the editor draws its solid, in
// headless Chrome (WebGL 2), at 1x and 50x: the tulip lamp and a box whose edges are rounded by curvature-continuous
// (G2) fillets. The test reads data pictures, drawn without antialiasing: each covered pixel's B-rep face, its (u, v)
// within the face (16 bits each) and its normal (octahedral, 16 bits a coordinate). At every pixel inside a face (its 8
// neighbours on the same face), the drawn normal must lie within 0.1 degree of the kernel's exact normal at the same
// (u, v) (Eval.rationalSurfaceDerivatives on the scene's surface). The zebra picture must match, pixel for pixel, the
// stripes computed from the kernel's normals at those (u, v) and the camera, except within 1 px of a stripe's edge. The
// curvature picture must lean red where the kernel's mean curvature says the part bulges, blue where it is hollow, and
// neither way where it is flat. The zebra and curvature pictures it judges are drawn without antialiasing too (an
// antialiased pixel can mix in a crack of the display mesh narrower than a pixel); the saved pictures are antialiased.
// The normals and zebra drawn before #256 (the mesh's, interpolated) are measured the same way and printed.
var ROOT = path.join(__dirname, '..', '..', '..');
var W = 640, H = 480, FOV = 35, STRIPES = 12;
var LIMIT_DEG = 0.1;
// the lit check: a pixel is off when a channel differs by more than LIT_LEVELS of 255; at most LIT_SHARE of them may be
var LIT_LEVELS = 8, LIT_SHARE = 0.01;

var lib, png, dir, browser, page;

var docOf = function (file, g2) {
	var d = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
	if (g2) Object.keys(d.nodes).forEach(function (k) { if (d.nodes[k].type == 'finish/round') d.nodes[k].in.shape = 'curvature'; });
	return d;
};
// a part's scene with its exact data, as the engine writes it, read back; and its drawing data as JSON
var build = function (file, g2, tolerance) {
	var d = docOf(file, g2), g = new lib.Graph(), out = Object.keys(d.outputs)[0];
	var r = g.evaluate(d, { output : out }), shell = g.shellOf(r), view = lib.Meshes.view(g, r, { uv : true }, tolerance);
	var part = lib.Scenes.parts(lib.Scenes.fromGlb(lib.Scenes.toGlb(lib.Parts.of(out, r, view, lib.Parts.lines(r), { shell : shell }).scene)))[0];
	var arr = function (a) { return Array.from(a); };
	var raw = { names : part.names, position : arr(part.vertices.position), normal : arr(part.vertices.normal), face : arr(part.vertices.face), index : arr(part.index),
		exact : { cornerUV : arr(part.cornerUV), brepFace : arr(part.brepFace), faces : part.brep.faces.map(function (f) { var s = f.surface;
			return { surface : { degreeU : s.degreeU, degreeV : s.degreeV, countU : s.countU, countV : s.countV, knotsU : arr(s.knotsU), knotsV : arr(s.knotsV), points : arr(s.points), weights : arr(s.weights) } }; }) } };
	return { part : part, raw : raw, surfaces : part.brep.faces.map(function (f) { return lib.Parts.toSurface(f.surface); }) };
};

var sub = function (a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; };
var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
var cross = function (a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };
var unit = function (a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

// a camera that frames the part from a fixed direction (1x), or `zoom` times closer to a point of its largest curved face
var cameraFor = function (b, zoom) {
	var p = b.part.vertices.position, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	for (var i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
	var c = [0, 1, 2].map(function (k) { return (lo[k] + hi[k]) / 2; }), R = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
	var d = unit([-0.55, -0.6, 0.58]), target = c;
	if (zoom > 1) {
		// the corner nearest the view's centre among those that face the camera: a point the zoom keeps on the screen
		var best = Infinity, idx = b.part.index, nrm = b.part.vertices.normal;
		for (var t = 0; t < idx.length; t++) {
			var v = idx[t], q = [p[3 * v], p[3 * v + 1], p[3 * v + 2]], n = [nrm[3 * v], nrm[3 * v + 1], nrm[3 * v + 2]];
			if (dot(n, d) < 0.5) continue;
			var off = sub(q, c), along = dot(off, d), side = Math.hypot.apply(null, sub(off, [d[0] * along, d[1] * along, d[2] * along]));
			if (side < best) { best = side; target = q; }
		}
	}
	var dist = 3.2 * R / zoom;
	return { position : [0, 1, 2].map(function (k) { return target[k] + dist * d[k]; }), target : target, near : dist / 50, far : dist + 4 * R };
};
// the camera's frame (three's look-at with z up): right, up, forward, and the focal length in pixels
var frameOf = function (cam) {
	var f = unit(sub(cam.target, cam.position)), r = unit(cross(f, [0, 0, 1])), u = cross(r, f);
	return { r : r, u : u, f : f, k : (H / 2) / Math.tan(FOV / 2 * Math.PI / 180) };
};

var bytes = function (r) { return new Uint8Array(Buffer.from(r.data, 'base64')); };
var u16 = function (a, b) { return (a * 256 + b) / 65535; };
var octDecode = function (x, y) {
	var n = [x, y, 1 - Math.abs(x) - Math.abs(y)];
	if (n[2] < 0) { var ox = n[0], oy = n[1]; n[0] = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1); n[1] = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1); }
	return unit(n);
};
// the kernel's unit normal (S_u x S_v) and point at (u, v) of a surface
var kernelAt = function (S, u, v) {
	var D = lib.Eval.rationalSurfaceDerivatives(S, u, v, 2), c = cross(D[1][0], D[0][1]), l = Math.sqrt(dot(c, c));
	if (!(l > 0)) return null;
	// the mean curvature with this normal, from the first and second fundamental forms (do Carmo, "Differential Geometry
	// of Curves and Surfaces", 1976, 3-3)
	var n = [c[0] / l, c[1] / l, c[2] / l], E = dot(D[1][0], D[1][0]), F = dot(D[1][0], D[0][1]), G = dot(D[0][1], D[0][1]);
	var L = dot(D[2][0], n), M = dot(D[1][1], n), N = dot(D[0][2], n);
	return { n : n, p : D[0][0], H : (L * G - 2 * M * F + N * E) / (2 * (E * G - F * F)) };
};

describe('exact shading (#256)', function () {
	this.timeout(budget(600000));

	before(async function () {
		lib = require(path.join(ROOT, 'dist', 'index.js'));
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'png.mjs')).href);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-exact-'));
		var address = pages.bundle('exact.ts', dir, 'exact', { width : W, height : H, background : '#fff' });
		browser = await chrome.chrome();
		page = await chrome.page(browser, address);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : H, deviceScaleFactor : 1, mobile : false });
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	var look = async function (cam, shading, aliased) {
		var r = await page.value('window.exact.look(' + JSON.stringify(cam) + ',' + JSON.stringify(shading) + ',' + (aliased === true) + ')');
		r.width.should.equal(W); r.height.should.equal(H);
		return bytes(r);
	};
	var save = function (name, data) {
		if (!process.env.DRAW_SPEC_OUT) return;
		fs.mkdirSync(process.env.DRAW_SPEC_OUT, { recursive : true });
		fs.writeFileSync(path.join(process.env.DRAW_SPEC_OUT, name + '.png'), png.encode({ width : W, height : H, rgba : data }));
	};

	// the measures of one part at one zoom
	var measure = async function (b, name, zoom) {
		var cam = cameraFor(b, zoom), fr = frameOf(cam);
		await page.value('window.exact.part(' + JSON.stringify(b.raw) + ', false)');
		var faces = await look(cam, 'faces'), params = await look(cam, 'parameters'), normals = await look(cam, 'normals'), zebra = await look(cam, 'zebra', true), curvature = await look(cam, 'curvature', true);
		save(name + '-' + zoom + 'x-studio-exact', await look(cam, 'studio'));
		save(name + '-' + zoom + 'x-zebra-exact', await look(cam, 'zebra'));
		save(name + '-' + zoom + 'x-curvature-exact', await look(cam, 'curvature'));
		await page.value('window.exact.part(' + JSON.stringify(b.raw) + ', true)');
		var before = await look(cam, 'normals'), zebraBefore = await look(cam, 'zebra', true);
		save(name + '-' + zoom + 'x-studio-mesh', await look(cam, 'studio'));
		save(name + '-' + zoom + 'x-zebra-mesh', await look(cam, 'zebra'));
		var faceAt = function (x, y) { var o = 4 * (y * W + x); return faces[o + 3] == 255 ? faces[o] + 256 * faces[o + 1] - 1 : -1; };
		// the stripe coordinate the kernel's normal n gives at pixel (x, y), as below
		var zebraT = function (x, y, n) {
			var ray = unit([(x + 0.5 - W / 2) / fr.k, (H / 2 - y - 0.5) / fr.k, -1]), nv = [dot(n, fr.r), dot(n, fr.u), -dot(n, fr.f)], dn = dot(ray, nv);
			return Math.atan2(ray[0] - 2 * dn * nv[0], -(ray[2] - 2 * dn * nv[2])) / Math.PI * STRIPES;
		};
		var worst = 0, worstBefore = 0, inside = 0, expected = new Int8Array(W * H).fill(-1), got = new Int8Array(W * H).fill(-1), gotBefore = new Int8Array(W * H).fill(-1), tAt = new Float64Array(W * H), tOn = new Uint8Array(W * H), seenBehind = 0, curvatureWrong = 0, curvatureJudged = 0, uvOff = 0;
		for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) {
			var f = faceAt(x, y);
			if (f < 0) continue;
			var same = true;
			for (var j = -1; j <= 1 && same; j++) for (var i = -1; i <= 1; i++) if (faceAt(x + i, y + j) != f) { same = false; break; }
			var o = 4 * (y * W + x), S = b.surfaces[f], ku = S.knotsU, kv = S.knotsV;
			var u = ku[0] + u16(params[o], params[o + 1]) * (ku[ku.length - 1] - ku[0]), v = kv[0] + u16(params[o + 2], params[o + 3]) * (kv[kv.length - 1] - kv[0]);
			var K = kernelAt(S, u, v);
			if (K == null) continue;
			var drawn = octDecode(u16(normals[o], normals[o + 1]) * 2 - 1, u16(normals[o + 2], normals[o + 3]) * 2 - 1);
			var mesh = octDecode(u16(before[o], before[o + 1]) * 2 - 1, u16(before[o + 2], before[o + 3]) * 2 - 1);
			if (!same) {
				// a pixel on a face's border is not judged, but its stripes tell its neighbours how near an edge they are
				var nb = dot(K.n, mesh) < 0 ? [-K.n[0], -K.n[1], -K.n[2]] : K.n;
				tAt[y * W + x] = zebraT(x, y, nb); tOn[y * W + x] = 1;
				continue;
			}
			// the kernel's normal, turned to the mesh normal's side (outwards), not to the drawn one's: a drawing that turned
			// its normal the wrong way fails the angle, and the curvature's sign
			var n = dot(K.n, mesh) < 0 ? [-K.n[0], -K.n[1], -K.n[2]] : K.n;
			var a = Math.acos(Math.min(1, dot(n, drawn))) * 180 / Math.PI, aBefore = Math.acos(Math.min(1, Math.abs(dot(n, mesh)))) * 180 / Math.PI;
			worst = Math.max(worst, a); worstBefore = Math.max(worstBefore, aBefore); inside++;
			// where the surface point at the drawn (u, v) lands on the screen, against the pixel's centre: the (u, v) is the
			// triangle's, interpolated, not the one where the pixel's ray meets the surface
			var q = sub(K.p, cam.position), qz = dot(q, fr.f), sx = W / 2 + fr.k * dot(q, fr.r) / qz, sy = H / 2 - fr.k * dot(q, fr.u) / qz;
			uvOff = Math.max(uvOff, Math.sqrt((sx - x - 0.5) * (sx - x - 0.5) + (sy - y - 0.5) * (sy - y - 0.5)));
			// the curvature view: red where the part bulges, blue where it is hollow, white where flat (at 0.1 per mm for the
			// full colour). With the outward normal n, the kernel's mean curvature is negative where it bulges. A pixel well
			// on one side (a third of the full colour or more) must lean that way by 20 levels; a flat one (a twentieth or
			// less) must lean neither way by more than 15
			var Hn = dot(K.n, n) < 0 ? -K.H : K.H, k = -Hn / 0.1, lean = curvature[o] - curvature[o + 2];
			if (Math.abs(k) >= 1 / 3) { curvatureJudged++; if (!(k > 0 ? lean > 20 : lean < -20)) curvatureWrong++; }
			else if (Math.abs(k) <= 0.05) { curvatureJudged++; if (Math.abs(lean) > 15) curvatureWrong++; }
			// the zebra the kernel's normal gives at this pixel (Shading.ts's and ExactSurface.ts's stripes): the view ray
			// through the pixel's centre reflected about the normal, in the camera's frame (x right, y up, z back)
			var px = (x + 0.5 - W / 2) / fr.k, py = (H / 2 - y - 0.5) / fr.k, ray = unit([px, py, -1]);
			var nv = [dot(n, fr.r), dot(n, fr.u), -dot(n, fr.f)], dn = dot(ray, nv), rf = [ray[0] - 2 * dn * nv[0], ray[1] - 2 * dn * nv[1], ray[2] - 2 * dn * nv[2]];
			// where the mesh shows the exact surface from behind (its outward normal turned away from the eye, a pixel or two
			// along a silhouette), the drawing turns the normal to the eye, as the mesh shading did: the stripes there are a
			// matter of that choice, so those pixels are counted and left out
			if (dn > 0) { seenBehind++; continue; }
			var t = Math.atan2(rf[0], -rf[2]) / Math.PI * STRIPES; tAt[y * W + x] = t; tOn[y * W + x] = 1;
			expected[y * W + x] = Math.abs(t - Math.floor(t) - 0.5) * 2 > 0.5 ? 1 : 0;
			// a drawn zebra pixel is light or dark by its brightness: dark is 0.09 (23 of 255), light is at least
			// 0.97 * 0.35 + 0.03 (94 of 255) where the surface is seen edge on, so 60 splits them
			got[y * W + x] = zebra[o + 1] > 60 ? 1 : 0;
			gotBefore[y * W + x] = zebraBefore[o + 1] > 60 ? 1 : 0;
		}
		// zebra pixels that disagree with the kernel's stripes, farther than 1 px from an edge of them: a pixel is that far when
		// its distance to the nearest edge (in stripes) passes the most the stripes change to any neighbouring pixel. Where the
		// stripes change by a quarter or more from one pixel to the next, a pixel holds no single stripe and is left out.
		var wrong = function (g) {
			var n = 0;
			for (var y = 1; y < H - 1; y++) for (var x = 1; x < W - 1; x++) {
				var e = expected[y * W + x];
				if (e < 0 || g[y * W + x] == e) continue;
				var t = tAt[y * W + x], step = 0;
				for (var j = -1; j <= 1; j++) for (var i = -1; i <= 1; i++) if (tOn[(y + j) * W + x + i]) step = Math.max(step, Math.abs(tAt[(y + j) * W + x + i] - t));
				var fr = t - Math.floor(t), toEdge = Math.min(Math.abs(fr - 0.25), Math.abs(fr - 0.75));
				if (step < 0.25 && toEdge > step) n++;
			}
			return n;
		};
		var m = { name : name, zoom : zoom, inside : inside, worst : worst, worstBefore : worstBefore, zebraWrong : wrong(got), zebraWrongBefore : wrong(gotBefore), seenBehind : seenBehind, curvatureJudged : curvatureJudged, curvatureWrong : curvatureWrong, uvOff : uvOff };
		console.log('      ' + name + ' at ' + zoom + 'x: ' + inside + ' pixels inside faces; drawn normal vs exact: worst ' + worst.toFixed(4) + ' deg (mesh normals before: ' + worstBefore.toFixed(3) +
			' deg); zebra pixels off the exact stripes, past 1 px of an edge: ' + m.zebraWrong + ' (before: ' + m.zebraWrongBefore + '); seen from behind, left out: ' + seenBehind + '; curvature colour of the wrong sign: ' + curvatureWrong + ' of ' + curvatureJudged + '; surface point at the drawn (u, v) from the pixel centre: worst ' + uvOff.toFixed(3) + ' px');
		if (process.env.DRAW_SPEC_OUT) fs.writeFileSync(path.join(process.env.DRAW_SPEC_OUT, name + '-' + zoom + 'x.json'), JSON.stringify(m));
		return m;
	};

	// The lit view (the editor's studio), with and without a look painted on (a band: its paint changes the shader too),
	// against the same part meshed far finer (FINE) and drawn with its mesh normals, which tend to the exact normals as
	// the mesh is refined: at the pixels well inside a face (a 5 x 5 square on one face, away from the silhouettes the
	// two meshes draw a little apart), the exact shading of the coarse mesh must match the fine mesh where the coarse
	// mesh's own shading does not. All pictures without antialiasing; and three.js must report no error.
	var FINE = { chordal : 0.002, angle : 1 };
	var lit = async function (b, fine, name, zoom, looks) {
		var cam = cameraFor(b, zoom), part = function (raw, plain) { return page.value('window.exact.part(' + JSON.stringify(raw) + ',' + plain + ',' + JSON.stringify(looks) + ')'); };
		await part(b.raw, false);
		var faces = await look(cam, 'faces'), exact = await look(cam, 'studio', true);
		save(name + '-' + zoom + 'x-studio' + (looks ? '-band' : '') + '-exact', await look(cam, 'studio'));
		await part(b.raw, true);
		var coarse = await look(cam, 'studio', true);
		save(name + '-' + zoom + 'x-studio' + (looks ? '-band' : '') + '-mesh', await look(cam, 'studio'));
		await part(fine.raw, false);
		var fineFaces = await look(cam, 'faces');
		await part(fine.raw, true);
		var reference = await look(cam, 'studio', true);
		var faceIn = function (pic, x, y) { var o = 4 * (y * W + x); return pic[o + 3] == 255 ? pic[o] + 256 * pic[o + 1] - 1 : -1; };
		// the same face in both meshes' pictures (at 50x the two meshes draw the face's edges some pixels apart)
		var faceAt = function (x, y) { var f = faceIn(faces, x, y); return f == faceIn(fineFaces, x, y) ? f : -2; };
		var n = 0, bad = 0, badBefore = 0, worst = 0;
		for (var y = 2; y < H - 2; y++) for (var x = 2; x < W - 2; x++) {
			var f = faceAt(x, y), same = f >= 0;
			for (var j = -2; j <= 2 && same; j++) for (var i = -2; i <= 2; i++) if (faceAt(x + i, y + j) != f) { same = false; break; }
			if (!same) continue;
			var o = 4 * (y * W + x), d = 0, dBefore = 0;
			for (var k = 0; k < 3; k++) { d = Math.max(d, Math.abs(exact[o + k] - reference[o + k])); dBefore = Math.max(dBefore, Math.abs(coarse[o + k] - reference[o + k])); }
			n++; worst = Math.max(worst, d);
			if (d > LIT_LEVELS) bad++;
			if (dBefore > LIT_LEVELS) badBefore++;
		}
		var m = { n : n, bad : bad, badBefore : badBefore, worst : worst, errors : await page.value('window.exact.errors()') };
		console.log('      ' + name + (looks ? ' with a band' : '') + ' at ' + zoom + 'x, lit: ' + n + ' pixels well inside faces; off the finer mesh by more than ' + LIT_LEVELS + ' levels: ' + bad +
			' (worst ' + worst + '; the coarse mesh\'s own normals: ' + badBefore + ')');
		return m;
	};

	[ { name : 'tulip lamp', file : 'test/fixtures/samples/tulip-lamp.graph.json', g2 : false }, { name : 'G2 fillets', file : 'test/fixtures/formats/cone-cut.graph.json', g2 : true } ].forEach(function (c) {
		it('shades the ' + c.name + ' with the exact normal at every pixel, within 0.1 degree, and its zebra and curvature from it, at 1x and 50x @slow', async function () {
			var b = build(c.file, c.g2);
			b.raw.exact.faces.length.should.be.above(3);
			var slug = c.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
			for (var zoom of [1, 50]) {
				var m = await measure(b, slug, zoom);
				m.inside.should.be.above(2000, 'pixels measured at ' + zoom + 'x');
				m.worst.should.be.below(LIMIT_DEG, c.name + ' at ' + zoom + 'x');
				m.zebraWrong.should.equal(0, c.name + ' at ' + zoom + 'x: zebra');
				m.curvatureJudged.should.be.above(1000, c.name + ' at ' + zoom + 'x: curvature pixels judged');
				m.curvatureWrong.should.equal(0, c.name + ' at ' + zoom + 'x: curvature colour');
			}
		});
	});

	[ { name : 'tulip lamp', file : 'test/fixtures/samples/tulip-lamp.graph.json', g2 : false }, { name : 'G2 fillets', file : 'test/fixtures/formats/cone-cut.graph.json', g2 : true } ].forEach(function (c) {
		it('lights the ' + c.name + ' with the exact normal as a far finer mesh is lit, with and without a band painted on, at 1x and 50x @slow', async function () {
			var b = build(c.file, c.g2), fine = build(c.file, c.g2, FINE);
			fine.raw.index.length.should.be.above(4 * b.raw.index.length, 'the finer mesh');
			var slug = c.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
			var band = [ { id : 'band', kind : 'band', values : { color : '#c0392b', from : 0.3, to : 0.6, count : 1 }, faces : b.raw.names.slice() } ];
			for (var zoom of [1, 50]) for (var looks of [undefined, band]) {
				var m = await lit(b, fine, slug, zoom, looks), what = c.name + ' at ' + zoom + 'x' + (looks ? ' with a band' : '');
				m.n.should.be.above(2000, what + ': pixels measured');
				m.errors.should.eql([], what + ': errors');
				(m.bad / m.n).should.be.below(LIT_SHARE, what + ': lit pixels off the finer mesh');
				// at 1x the coarse mesh's own normals are off in many more pixels: the exact ones must be off in under a quarter
				if (zoom == 1) (4 * m.bad).should.be.below(m.badBefore, what + ': lit pixels off, against the mesh normals');
			}
		});
	});
});
