// The ray view's drawing specs' shared parts (#650): the data pictures' comparison and its thresholds, the camera that
// frames a part, the built part's view mesh, and a plan as the test page takes it. Used by testRayDraw.cjs (parts) and
// testRayShelfDraw.cjs (the shelf).
var fs = require('fs'), path = require('path');
var lib = require('../../dist/index.js');

var ROOT = path.join(__dirname, '..', '..');
var W = 640, H = 480;
// A pixel differs when one picture covers it and the other does not, when its depths are more than DEPTH apart, or when
// its normals are more than ANGLE apart. DEPTH, 0.1 mm: the rays meet the exact surfaces, the view mesh is within 0.01 mm
// of them, seen at up to 84 degrees from the normal (0.01 / cos 84 = 0.1). Where the built part's depth is steep (more
// than SLOPE mm a pixel: a silhouette, a face seen edge on), the rays' depth is held instead to the range of the built
// part's depths over the pixel and its 8 neighbours, widened by DEPTH: there the mesh, inscribed in the faces, moves the
// point a pixel samples by a fraction of a pixel, and with it the depth by far more than DEPTH, while both pictures show
// the same surface. A comparison pixel by pixel counted that slope sampling (1.10 % of the krater's pixels; its differing
// pixels lie where the depth changes by 4.1 mm a pixel at the 10th percentile, 8.3 at the median, and 95 % of their ray
// depths within the mesh's 3 x 3 range: #650, phase 3's review). Below SLOPE the pixel's own gap decides, so a face seen
// at an angle that is off by DEPTH is still caught (the tests of a leaf moved 0.1, 0.15 and 0.3 mm, below): with the range
// everywhere, a face at 54 degrees hid a shift of 0.15 mm in its own 3 x 3 range (the review's finding). SLOPE, 1 mm a
// pixel: a face seen at up to 78 degrees from its normal at this camera's 0.2 mm pixels, a quarter of the krater's 10th
// percentile. The slope is half the 3 x 3 range (it spans two pixels). ANGLE, 10 degrees: the view mesh's normals are
// interpolated over its triangles, a few degrees off the exact ones on the bores and the rounded corners.
var DEPTH = 0.1, ANGLE = 10, SLOPE = 1;
// The share of the part's pixels that may differ (#650's 1 %), each within 2 px of an edge of the built part's picture.
var LIMIT = 0.01;
// An edge of the built part's picture: a pixel one of whose 8 neighbours is not covered as it is (the outline), faces
// more than CREASE degrees another way (an edge between two faces), or lies more than STEP mm deeper or nearer (a face
// in front of another parallel to it: the lip's top over the bracket's base, both facing up). STEP, 3 mm: a pixel spans
// about 0.2 mm on these parts, so a face seen at up to 84 degrees from its normal moves 2 mm in depth from one pixel to
// the next; the parts' steps are 4 mm and more.
var CREASE = 20, STEP = 3;

var arr = function (a) { return Array.from(a); };
var rawOf = function (plan) { return Object.assign({ key : plan.key, glsl : plan.glsl, rows : arr(plan.rows), values : arr(plan.values), faces : plan.faces, bounds : plan.bounds }, plan.texture ? { texture : true, dataWidth : plan.dataWidth } : {}); };
// a plan as the generic program's specs give it (#650 slice 7c): its tree (`code`) and its faster program too, its key
// tagged so that a program an earlier spec compiled is not reused
var genericRawOf = function (plan, tag) { return Object.assign(rawOf(plan), { key : plan.key + ' ' + tag, code : arr(plan.code) }, plan.fast != null ? { fast : plan.fast } : {}); };
var imageOf = function (page) { return async function (which, output) {
	var r = await page.value('window.rays.image(' + JSON.stringify(which) + ',' + JSON.stringify(output) + ')');
	return { width : r.width, height : r.height, data : new Uint8Array(Buffer.from(r.data, 'base64')) };
}; };
var docOf = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
// the built part's view mesh, at FINE's chordal tolerance (0.005 mm) rather than the editor's 0.1: DEPTH below is meant
// for a mesh within 0.01 mm of the faces
var FINE = { meshes : { view : { chordal : 0.005 } } };
var partDoc = function (part) { return part.doc != null ? part.doc : docOf(part.file); };
// the built part of an output: its view mesh, as the editor draws it
var exactOf = async function (part) {
	var quality = part.chordal == null ? FINE : { meshes : { view : { chordal : part.chordal } } };
	var replies = await lib.EngineClient.local().view('v').run(part.output == null ? { doc : partDoc(part), quality : quality } : { doc : partDoc(part), output : part.output, quality : quality });
	var result = replies.find(function (r) { return r.kind == 'result'; }), refine = replies.find(function (r) { return r.kind == 'refine' && r.scene != null; });
	var p = lib.Scenes.parts((refine || result).scene)[0];
	return { name : part.name, meshKey : part.name, positions : arr(p.vertices.position), normals : arr(p.vertices.normal), indices : arr(p.index) };
};
// the ray view's own uniforms (RAY_OWN_VECTORS of @nurbs-ts/draw-three: 64 since slice 5, which lights the rays with three's material)
var OWN = 64;
// a camera that frames the positions from a fixed direction, its near and far planes just round them
var cameraFor = function (positions) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	for (var i = 0; i < positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], positions[i]); hi[i % 3] = Math.max(hi[i % 3], positions[i]); }
	var c = [0, 1, 2].map(function (k) { return (lo[k] + hi[k]) / 2; }), R = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
	var d = lib.Vec.normalized([-0.55, -0.6, 0.58]), dist = 3.6 * R;
	return { position : [0, 1, 2].map(function (k) { return c[k] + dist * d[k]; }), target : c, near : dist - 1.05 * R, far : dist + 1.05 * R };
};

// the two views' data pictures compared, pixel by pixel
var compare = function (cam, a, b) {
	var n = W * H, range = cam.far - cam.near;
	var read = function (p) {
		var depth = new Float64Array(n), covered = new Uint8Array(n), normal = new Float64Array(3 * n);
		for (var i = 0; i < n; i++) {
			covered[i] = p.depth.data[4 * i + 3] > 0 ? 1 : 0;
			depth[i] = cam.near + range * (p.depth.data[4 * i] * 65536 + p.depth.data[4 * i + 1] * 256 + p.depth.data[4 * i + 2]) / 16777215;
			for (var k = 0; k < 3; k++) normal[3 * i + k] = p.normal.data[4 * i + k] / 127.5 - 1;
		}
		return { depth : depth, covered : covered, normal : normal };
	};
	var angle = function (u, i, v, j) {
		var dot = 0, lu = 0, lv = 0;
		for (var k = 0; k < 3; k++) { dot += u[3 * i + k] * v[3 * j + k]; lu += u[3 * i + k] * u[3 * i + k]; lv += v[3 * j + k] * v[3 * j + k]; }
		return Math.acos(Math.max(-1, Math.min(1, dot / Math.sqrt(lu * lv)))) * 180 / Math.PI;
	};
	var P = read(a), E = read(b), edge = new Uint8Array(n), x, y, i, dx, dy, X, Y;
	for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
		i = y * W + x;
		for (dy = -1; dy <= 1 && !edge[i]; dy++) for (dx = -1; dx <= 1; dx++) {
			X = x + dx; Y = y + dy;
			if ((dx == 0 && dy == 0) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
			var j = Y * W + X;
			if (E.covered[i] != E.covered[j] || (E.covered[i] && (angle(E.normal, i, E.normal, j) > CREASE || Math.abs(E.depth[i] - E.depth[j]) > STEP))) { edge[i] = 1; break; }
		}
	}
	var part = 0, differing = 0, offEdge = 0, cover = 0, deep = 0, turned = 0, off = [], pixelwise = 0;
	for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
		i = y * W + x;
		if (E.covered[i]) part++;
		if (!E.covered[i] && !P.covered[i]) continue;
		// the built part's depths over the pixel and its covered neighbours
		var lo = Infinity, hi = -Infinity;
		if (E.covered[i] && P.covered[i]) for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) {
			X = x + dx; Y = y + dy;
			if (X < 0 || Y < 0 || X >= W || Y >= H || !E.covered[Y * W + X]) continue;
			lo = Math.min(lo, E.depth[Y * W + X]); hi = Math.max(hi, E.depth[Y * W + X]);
		}
		var turns = E.covered[i] && P.covered[i] && angle(E.normal, i, P.normal, i) > ANGLE;
		// (the comparison before, pixel by pixel, counted for the record)
		if (E.covered[i] != P.covered[i] || Math.abs(E.depth[i] - P.depth[i]) > DEPTH || turns) pixelwise++;
		var steep = (hi - lo) / 2 > SLOPE;
		var isDeep = steep ? P.depth[i] < lo - DEPTH || P.depth[i] > hi + DEPTH : Math.abs(E.depth[i] - P.depth[i]) > DEPTH;
		var why = E.covered[i] != P.covered[i] ? 'cover' : isDeep ? 'deep' : turns ? 'turned' : null;
		if (why == null) continue;
		differing++;
		if (why == 'cover') cover++; else if (why == 'deep') deep++; else turned++;
		var near = false;
		for (dy = -2; dy <= 2 && !near; dy++) for (dx = -2; dx <= 2; dx++) {
			X = x + dx; Y = y + dy;
			if (X >= 0 && Y >= 0 && X < W && Y < H && edge[Y * W + X]) { near = true; break; }
		}
		if (!near) { offEdge++; if (off.length < 8) off.push([x, y, why, E.depth[i].toFixed(2), P.depth[i].toFixed(2)].join(' ')); }
	}
	return { part : part, differing : differing, offEdge : offEdge, cover : cover, deep : deep, turned : turned, off : off, pixelwise : pixelwise };
};

module.exports = { ROOT : ROOT, W : W, H : H, DEPTH : DEPTH, ANGLE : ANGLE, SLOPE : SLOPE, LIMIT : LIMIT, CREASE : CREASE, STEP : STEP, OWN : OWN, FINE : FINE,
	arr : arr, rawOf : rawOf, genericRawOf : genericRawOf, imageOf : imageOf, docOf : docOf, partDoc : partDoc, exactOf : exactOf, cameraFor : cameraFor, compare : compare };
