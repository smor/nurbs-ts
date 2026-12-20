// The pixel rule of the GPU preview band (#497): a preview's data pictures (depth and outward normal per pixel) against
// the exact part's view mesh drawn by the same pass from the same camera. Shared by test/testPreviewDraw.cjs (the batten
// bracket fixture at 5 settings) and test/testPreviewSliders.cjs (#557: every slider of the samples with a preview).
var lib = require('../../dist/index.js');

// A pixel differs when one picture covers it and the other does not, when its depths are more than DEPTH apart, or its
// normals more than ANGLE apart. DEPTH, 0.1 mm: both sides are display meshes within 0.01 mm of the surfaces (the view
// mesh of the exact part, the operands' meshes at the same tolerance), seen at up to 84 degrees from the normal
// (0.01 / cos 84 = 0.1); the part's depth spans about 100 mm, so 0.1 is a thousandth of it. ANGLE, 10 degrees: the two
// meshes' normals are interpolated over different triangles, a few degrees apart on the bores and the rounded corners.
var DEPTH = 0.1, ANGLE = 10;
// The share of the part's pixels that may differ: the issue's 0.5 %.
var LIMIT = 0.005;
// An edge of the exact picture: a pixel one of whose 8 neighbours is not covered as it is (the outline), or faces more
// than CREASE degrees another way (an edge between two faces).
var CREASE = 20;

/** A camera that frames the positions from a fixed direction, its near and far planes just round them. */
var cameraFor = function (positions) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	for (var i = 0; i < positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], positions[i]); hi[i % 3] = Math.max(hi[i % 3], positions[i]); }
	var c = [0, 1, 2].map(function (k) { return (lo[k] + hi[k]) / 2; }), R = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
	var d = lib.Vec.normalized([-0.55, -0.6, 0.58]), dist = 3.6 * R;
	return { position : [0, 1, 2].map(function (k) { return c[k] + dist * d[k]; }), target : c, near : dist - 1.05 * R, far : dist + 1.05 * R };
};

/**
 * Two views' data pictures (`{ depth, normal }`, each `{ width, height, data }`) compared pixel by pixel, `b` the exact
 * part's: how many pixels the exact part covers, how many differ (and why: `cover`, `deep`, `turned`), how many of those
 * lie further than 2 px from an edge of the exact picture (`offEdge`), and a mark per pixel (1 near an edge, 2 off it).
 * With `options.jump` (mm), a pixel of the exact picture whose neighbour's depth differs by more than that is an edge
 * too: a face that hides a parallel one, which changes neither the coverage nor the normal (#557). The band
 * (test/testPreviewDraw.cjs) gives none.
 */
var compare = function (cam, a, b, options) {
	var jump = options && options.jump != null ? options.jump : Infinity;
	var W = b.depth.width, H = b.depth.height, n = W * H, range = cam.far - cam.near;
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
	var P = read(a), E = read(b);
	// the exact picture's edges: where coverage changes, or the normal turns by more than CREASE between neighbours
	var edge = new Uint8Array(n);
	for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
		var i = y * W + x;
		for (var dy = -1; dy <= 1 && !edge[i]; dy++) for (var dx = -1; dx <= 1; dx++) {
			var X = x + dx, Y = y + dy;
			if ((dx == 0 && dy == 0) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
			var j = Y * W + X;
			if (E.covered[i] != E.covered[j] || (E.covered[i] && (angle(E.normal, i, E.normal, j) > CREASE || Math.abs(E.depth[i] - E.depth[j]) > jump))) { edge[i] = 1; break; }
		}
	}
	var part = 0, differing = 0, offEdge = 0, cover = 0, deep = 0, turned = 0, mark = new Uint8Array(n);
	for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
		i = y * W + x;
		if (E.covered[i]) part++;
		if (!E.covered[i] && !P.covered[i]) continue;
		var why = E.covered[i] != P.covered[i] ? 'cover' : Math.abs(E.depth[i] - P.depth[i]) > DEPTH ? 'deep' : angle(E.normal, i, P.normal, i) > ANGLE ? 'turned' : null;
		if (why == null) continue;
		differing++;
		if (why == 'cover') cover++; else if (why == 'deep') deep++; else turned++;
		var near = false;
		for (dy = -2; dy <= 2 && !near; dy++) for (dx = -2; dx <= 2; dx++) {
			X = x + dx; Y = y + dy;
			if (X >= 0 && Y >= 0 && X < W && Y < H && edge[Y * W + X]) { near = true; break; }
		}
		mark[i] = near ? 1 : 2;
		if (!near) offEdge++;
	}
	return { part : part, differing : differing, offEdge : offEdge, cover : cover, deep : deep, turned : turned, mark : mark };
};

module.exports = { DEPTH : DEPTH, ANGLE : ANGLE, LIMIT : LIMIT, CREASE : CREASE, cameraFor : cameraFor, compare : compare };
