var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var validator = require('gltf-validator');

// The exact data of a part in the scene (#254): its B-rep as the draft glTF extension KHR_brep writes it (the owner's
// decision of 2026-12-16 on #293: follow it as it stands), every number a double, beside the mesh; each triangle
// corner's (u, v) on its face's surface, and each triangle's face of the B-rep. The round trip is the issue's test:
// the scene's surfaces, evaluated in float64 at random (u, v), give the kernel's points to 1e-9 of the part's size;
// so do their rational Bézier patches and each edge's Bézier spans; each corner's (u, v) gives its vertex within the
// view mesh's measured deviation from the faces (the vertices are where the mesher put them, within that of the
// faces), and no triangle's (u, v) straddles a seam or a pole.

var ROOT = path.join(__dirname, '..');
var doc = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var dist = function (a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
// a repeatable stream in [0, 1) (Park and Miller's minimal standard generator)
var stream = function (seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; };
// every editor sample and check-page fixture that has an exact shell: the issue's "every fixture"
var FIXTURES = [].concat(
	fs.readdirSync(path.join(ROOT, 'test/fixtures/samples')).filter(function (f) { return f.endsWith('.graph.json'); }).map(function (f) { return 'test/fixtures/samples/' + f; }),
	['test/fixtures/samples/ceramics/italy-by-period.graph.json', 'test/fixtures/check-pages/411/batten-bracket.graph.json', 'test/fixtures/check-pages/configurator.graph.json']);

var REL = 1e-9;

// the extent of a list of homogeneous points
var sizeOf = function (pts) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	pts.forEach(function (p) { for (var c = 0; c < 3; c++) { var x = p[c] / p[3]; if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; } });
	return Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
};
var flat = function (s) { return [].concat.apply([], s.controlPoints); };

// A part's scene with its exact data, written as .glb and read back; and what the kernel had.
var build = function (file) {
	var d = doc(file), g = new lib.Graph(), out = Object.keys(d.outputs)[0];
	var r = g.evaluate(d, { output : out }), shell = g.shellOf(r), view = lib.Meshes.view(g, r, { uv : true });
	if (view == null) throw new Error(file + ": no view mesh");
	var scene = lib.Parts.of(out, r, view, lib.Parts.lines(r), { shell : shell }).scene, glb = lib.Scenes.toGlb(scene);
	var part = lib.Scenes.parts(lib.Scenes.fromGlb(glb))[0];
	return { file : file, r : r, shell : shell, view : view, scene : scene, glb : glb, part : part };
};

// The issue's round trip, on one built part; returns the worst numbers and the counts.
var roundTrip = function (x) {
	var b = x.part.brep, shell = x.shell, next = stream(254), file = x.file;
	if (b == null) throw new Error(file + ": the part has no B-rep");
	b.faces.length.should.equal(shell.faces.length, file + ": faces");
	b.edges.length.should.equal(shell.edges.length, file + ": edges");
	(b.vertices.length / 3).should.equal(shell.vertices.length, file + ": vertices");
	var worst = { surface : 0, patch : 0, edge : 0, span : 0, uv : 0, straddle : 0, pcurve : 0 }, patches = 0, spans = 0;
	b.faces.forEach(function (f, i) {
		var K = shell.faces[i].surface, S = lib.Parts.toSurface(f.surface), size = sizeOf(flat(K));
		f.sameSense.should.equal(shell.faces[i].sameSense, file + ": face " + i + " sense");
		f.name.should.equal(x.r.faceNames[shell.faces[i].source], file + ": face " + i + " name");
		var ku = S.knotsU, kv = S.knotsV;
		for (var n = 0; n < 40; n++) {
			var u = ku[0] + next() * (ku[ku.length - 1] - ku[0]), v = kv[0] + next() * (kv[kv.length - 1] - kv[0]);
			worst.surface = Math.max(worst.surface, dist(lib.Eval.rationalSurfacePoint(S, u, v), lib.Eval.rationalSurfacePoint(K, u, v)) / size);
		}
		// the rational Bézier patches the drawing will take (#255): each the surface over its knot span
		lib.Modify.decomposeSurfaceIntoBeziers(S).forEach(function (row) { row.forEach(function (p) {
			patches++;
			p.knotsU.length.should.equal(2 * (p.degreeU + 1)); p.knotsV.length.should.equal(2 * (p.degreeV + 1));
			for (var n = 0; n < 3; n++) {
				var u = p.knotsU[0] + next() * (p.knotsU[p.knotsU.length - 1] - p.knotsU[0]), v = p.knotsV[0] + next() * (p.knotsV[p.knotsV.length - 1] - p.knotsV[0]);
				worst.patch = Math.max(worst.patch, dist(lib.Eval.rationalSurfacePoint(p, u, v), lib.Eval.rationalSurfacePoint(K, u, v)) / size);
			}
		}); });
		// the loops: the shell's edges, each use with the p-curve of this face on its side
		var mine = shell.faces[i].loops.slice().sort(function (a, c) { return Number(c.outer) - Number(a.outer); });
		f.loops.length.should.equal(mine.length);
		f.loops.forEach(function (l, j) { l.map(function (u) { return [u.edge, u.forward]; }).should.eql(mine[j].edges, file + ": face " + i + " loop " + j); });
		// each use's (u, v) curve, on this face's surface, runs along its edge's curve within the edge's tolerance, over
		// the edge curve's own parameter; and the uses of a loop meet head to tail in (u, v), except across a pole or by
		// a whole period of a closed surface (the same point either way)
		var closed = [lib.Analyze.isRationalSurfaceClosed(S, true), lib.Analyze.isRationalSurfaceClosed(S, false)];
		var collapsed = function (uv) { var d = lib.Eval.rationalSurfaceDerivatives(S, uv[0], uv[1], 1), a = Math.hypot.apply(null, d[1][0]), c = Math.hypot.apply(null, d[0][1]); return Math.min(a, c) <= 1e-9 * Math.max(a, c); };
		f.loops.forEach(function (l, j) {
			var ends = l.map(function (u) {
				var P = lib.Parts.toCurve(u.uv, 2), E = lib.Parts.toCurve(b.edges[u.edge].curve, 3), k = E.knots, tol = b.edges[u.edge].tolerance;
				P.knots[0].should.equal(k[0]); P.knots[P.knots.length - 1].should.equal(k[k.length - 1]);
				for (var n = 0; n <= 8; n++) {
					var t = k[0] + n / 8 * (k[k.length - 1] - k[0]), uv = lib.Eval.rationalCurvePoint(P, t);
					worst.pcurve = Math.max(worst.pcurve, dist(lib.Eval.rationalSurfacePoint(S, uv[0], uv[1]), lib.Eval.rationalCurvePoint(E, t)) - tol);
				}
				var a = lib.Eval.rationalCurvePoint(P, k[0]), z = lib.Eval.rationalCurvePoint(P, k[k.length - 1]);
				return u.forward ? [a, z] : [z, a];
			});
			ends.forEach(function (e, n) {
				var to = ends[(n + 1) % ends.length][0], from = e[1], du = Math.abs(to[0] - from[0]), dv = Math.abs(to[1] - from[1]);
				var pu = ku[ku.length - 1] - ku[0], pv = kv[kv.length - 1] - kv[0], small = 1e-6;
				var meets = (du <= small * pu || (closed[0] && Math.abs(du - pu) <= small * pu)) && (dv <= small * pv || (closed[1] && Math.abs(dv - pv) <= small * pv));
				if (!meets && !collapsed(from) && !collapsed(to)) throw new Error(file + ": face " + i + " loop " + j + ": use " + n + " ends at (" + from + ") and the next starts at (" + to + ")");
			});
		});
	});
	b.edges.forEach(function (e, i) {
		var K = shell.edges[i].curve, C = lib.Parts.toCurve(e.curve, 3), k = C.knots, size = Math.max(sizeOf(K.controlPoints), 1e-9);
		e.start.should.equal(shell.edges[i].start); e.end.should.equal(shell.edges[i].end);
		e.tolerance.should.equal(shell.edges[i].tolerance);
		for (var n = 0; n < 10; n++) {
			var t = k[0] + next() * (k[k.length - 1] - k[0]);
			worst.edge = Math.max(worst.edge, dist(lib.Eval.rationalCurvePoint(C, t), lib.Eval.rationalCurvePoint(K, t)) / size);
		}
		lib.Modify.decomposeCurveIntoBeziers(C).forEach(function (z) {
			var a = z.knots[0], w = z.knots[z.knots.length - 1];
			if (!(w > a)) return;
			spans++;
			for (var n = 0; n < 3; n++) { var t = a + next() * (w - a); worst.span = Math.max(worst.span, dist(lib.Eval.rationalCurvePoint(z, t), lib.Eval.rationalCurvePoint(K, t)) / size); }
		});
		// the edge's ends are its vertices
		var v = b.vertices;
		dist(lib.Eval.rationalCurvePoint(C, k[0]), [v[3 * e.start], v[3 * e.start + 1], v[3 * e.start + 2]]).should.not.be.above(b.tolerance + REL * size);
		dist(lib.Eval.rationalCurvePoint(C, k[k.length - 1]), [v[3 * e.end], v[3 * e.end + 1], v[3 * e.end + 2]]).should.not.be.above(b.tolerance + REL * size);
	});
	// each corner's (u, v) on its triangle's face of the B-rep
	var part = x.part, pos = part.vertices.position, idx = part.index, cuv = part.cornerUV, bf = part.brepFace, dev = x.view.deviation;
	should(cuv).not.be.null(); should(bf).not.be.null();
	var surfaces = b.faces.map(function (f) { return lib.Parts.toSurface(f.surface); });
	for (var t = 0; t < idx.length / 3; t++) {
		bf[t].should.be.below(b.faces.length, file + ": triangle " + t + " has no face of the B-rep");
		var S = surfaces[bf[t]], cs = [0, 1, 2].map(function (k) { var i = 3 * idx[3 * t + k]; return [pos[i], pos[i + 1], pos[i + 2]]; });
		for (var k = 0; k < 3; k++) {
			var u = cuv[6 * t + 2 * k], v = cuv[6 * t + 2 * k + 1];
			if (!(Number.isFinite(u) && Number.isFinite(v))) throw new Error(file + ": triangle " + t + " corner " + k + " has no (u, v)");
			worst.uv = Math.max(worst.uv, dist(lib.Eval.rationalSurfacePoint(S, u, v), cs[k]));
		}
		// the triangle's (u, v) cover the piece of surface it stands for: their centroid's point is within the triangle's
		// longest side of its centroid, beyond the mesh's deviation (across a seam or round a pole it is across the part)
		var cu = (cuv[6 * t] + cuv[6 * t + 2] + cuv[6 * t + 4]) / 3, cv = (cuv[6 * t + 1] + cuv[6 * t + 3] + cuv[6 * t + 5]) / 3;
		var c = [0, 1, 2].map(function (j) { return (cs[0][j] + cs[1][j] + cs[2][j]) / 3; });
		var L = Math.max(dist(cs[0], cs[1]), dist(cs[1], cs[2]), dist(cs[2], cs[0]));
		worst.straddle = Math.max(worst.straddle, (dist(lib.Eval.rationalSurfacePoint(S, cu, cv), c) - dev) / L);
	}
	// a source that its seam cut into several shell faces: each of its triangles names the face whose trim holds its
	// centre's (u, v), not the source's first face
	var bySource = {};
	shell.faces.forEach(function (f, i) { (bySource[f.source] = bySource[f.source] || []).push(i); });
	var trims = {}, split = 0;
	for (var t2 = 0; t2 < idx.length / 3; t2++) {
		var mine2 = bySource[shell.faces[bf[t2]].source];
		if (mine2.length < 2) continue;
		var F = trims[bf[t2]] = trims[bf[t2]] || lib.PointInFace.build(shell, bf[t2], 1e-9);
		var S2 = shell.faces[bf[t2]].surface, ku2 = S2.knotsU, kv2 = S2.knotsV;
		var wrap = function (x, k) { var lo = k[0], p = k[k.length - 1] - lo; return x < lo || x > lo + p ? x - p * Math.floor((x - lo) / p) : x; };
		var u2 = wrap((cuv[6 * t2] + cuv[6 * t2 + 2] + cuv[6 * t2 + 4]) / 3, ku2), v2 = wrap((cuv[6 * t2 + 1] + cuv[6 * t2 + 3] + cuv[6 * t2 + 5]) / 3, kv2);
		if (!lib.PointInFace.inside(F, u2, v2, 1e-9)) throw new Error(file + ": triangle " + t2 + " names face " + bf[t2] + ", whose trim does not hold its centre");
		split++;
	}
	worst.surface.should.be.below(REL, file + ": a surface");
	worst.patch.should.be.below(REL, file + ": a Bézier patch");
	worst.edge.should.be.below(REL, file + ": an edge");
	worst.span.should.be.below(REL, file + ": an edge's Bézier span");
	worst.uv.should.not.be.above(dev, file + ": a corner's (u, v)");
	worst.straddle.should.be.below(1, file + ": a triangle's (u, v) straddle a seam or a pole");
	worst.pcurve.should.not.be.above(1e-9, file + ": a use's (u, v) curve leaves its edge by more than the edge's tolerance");
	return { worst : worst, patches : patches, spans : spans, split : split };
};

describe("the exact data in the scene (KHR_brep, #254)", function () {
	this.timeout(budget(60000));

	it("writes the sketched plate's B-rep as KHR_brep with doubles, reads it back, and its surfaces, patches, edges and corners' (u, v) match the kernel's", function () {
		var x = build('test/fixtures/samples/sketched-plate.graph.json'), g = x.scene.gltf;
		g.extensionsUsed.should.containDeep(['KHR_brep', 'KHR_brep_surface_nurbs', 'KHR_brep_curve_nurbs', 'KHR_accessor_float64']);
		should(g.extensionsRequired).be.undefined(); // the mesh stays the fallback
		var arrays = g.extensions.KHR_brep.brepArrays;
		arrays.length.should.equal(1);
		g.nodes[1].extensions.KHR_brep.brepArray.should.equal(0);
		var o = arrays[0], acc = function (k) { return g.accessors[k]; };
		// the geometry's numbers are doubles; counts and indices UNSIGNED_INT; enumerations UNSIGNED_BYTE
		acc(o.vertexPointPosition).componentType.should.equal(5130);
		acc(o.extensions.KHR_brep_surface_nurbs.surfaceNurbsControlVertices).componentType.should.equal(5130);
		acc(o.extensions.KHR_brep_curve_nurbs.uvCurveNurbsKnots).componentType.should.equal(5130);
		acc(o.edgeuseEdgeIndex).componentType.should.equal(5125);
		acc(o.faceuseOrientation).componentType.should.equal(5121);
		// the counts agree, as KHR_brep defines them: face-uses, loops, edge-uses, one UV curve per edge-use
		var arr = function (k) { return lib.Scenes.array(x.scene, k); }, sum = function (a) { return Array.from(a).reduce(function (s, y) { return s + y; }, 0); };
		Array.from(arr(o.regionShellCount)).should.eql([1, 1]);
		Array.from(arr(o.vertexPointType)).every(function (t) { return t === 1; }).should.be.true();
		arr(o.vertexPointType).length.should.equal(x.part.brep.vertices.length / 3);
		var nFace = arr(o.shellFaceuseCount)[0], nLoop = sum(arr(o.faceLoopCount)), nUse = sum(arr(o.loopEdgeuseCount));
		arr(o.faceuseFaceIndex).length.should.equal(2 * nFace);
		arr(o.loopEdgeuseCount).length.should.equal(nLoop);
		arr(o.edgeuseEdgeIndex).length.should.equal(nUse);
		arr(o.extensions.KHR_brep_curve_nurbs.uvCurveNurbsVertexCount).length.should.equal(nUse);
		// each use's next radial use is the edge's other use, and back
		var next = arr(o.edgeuseNextRadialEdgeuseIndex), edge = arr(o.edgeuseEdgeIndex);
		for (var u = 0; u < nUse; u++) { next[u].should.not.equal(u); edge[next[u]].should.equal(edge[u]); next[next[u]].should.equal(u); }
		// the extent holds every vertex
		var ext = arr(o.brepExtent), v = arr(o.vertexPointPosition);
		for (var i = 0; i < v.length; i++) v[i].should.be.within(ext[i % 3], ext[3 + i % 3]);
		var got = roundTrip(x);
		got.patches.should.be.above(0); got.spans.should.be.above(0);
	});

	it("writes each face-use's orientation and each edge-use's radial entry as the geometry has them: the mesh's outward triangles and the side a turn round the edge enters from", function () {
		var x = build('test/fixtures/samples/sketched-plate.graph.json'), o = x.scene.gltf.extensions.KHR_brep.brepArrays[0], b = x.part.brep;
		var arr = function (k) { return lib.Scenes.array(x.scene, k); };
		var orient = arr(o.faceuseOrientation), entry = arr(o.edgeuseRadialEntryType), n = b.faces.length;
		var part = x.part, pos = part.vertices.position, idx = part.index, bf = part.brepFace, cuv = part.cornerUV;
		var surfaces = b.faces.map(function (f) { return lib.Parts.toSurface(f.surface); });
		var corner = function (t, k) { var i = 3 * idx[3 * t + k]; return [pos[i], pos[i + 1], pos[i + 2]]; };
		var sub = function (a, c) { return [a[0] - c[0], a[1] - c[1], a[2] - c[2]]; }, dot = function (a, c) { return a[0] * c[0] + a[1] * c[1] + a[2] * c[2]; };
		var cross = function (a, c) { return [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]]; };
		// the truth from the mesh, which Makeable proves outward: each face's surface normal against its triangles' normals
		var outward = b.faces.map(function () { return 0; });
		for (var t = 0; t < idx.length / 3; t++) {
			var tn = cross(sub(corner(t, 1), corner(t, 0)), sub(corner(t, 2), corner(t, 0)));
			var u = (cuv[6 * t] + cuv[6 * t + 2] + cuv[6 * t + 4]) / 3, v = (cuv[6 * t + 1] + cuv[6 * t + 3] + cuv[6 * t + 5]) / 3;
			outward[bf[t]] += Math.sign(dot(tn, lib.Eval.rationalSurfaceNormal(surfaces[bf[t]], u, v)));
		}
		for (var f = 0; f < n; f++) {
			outward[f].should.not.equal(0);
			// in the solid's shell (face-uses n .. 2n - 1) SAME means the normal points into the solid; the void's are opposite
			orient[n + f].should.equal(outward[f] > 0 ? 1 : 0, "face " + f + " in the solid's shell");
			orient[f].should.equal(outward[f] > 0 ? 0 : 1, "face " + f + " in the void's shell");
		}
		// each edge-use: turning round the edge's curve by the right-hand rule, the use's face is entered from the side
		// opposite t x d (d: from the edge into the face, read from the face's own triangles); TOP is its normal's side
		var use = 0, checked = 0;
		b.faces.forEach(function (face, fi) { face.loops.forEach(function (l) { l.forEach(function (eu) {
			var E = lib.Parts.toCurve(b.edges[eu.edge].curve, 3), k = E.knots, tm = (k[0] + k[k.length - 1]) / 2;
			var der = lib.Eval.rationalCurveDerivatives(E, tm, 1), P = der[0], tan = der[1];
			var uv = lib.Eval.rationalCurvePoint(lib.Parts.toCurve(eu.uv, 2), tm), N = lib.Eval.rationalSurfaceNormal(surfaces[fi], uv[0], uv[1]);
			// the nearest centroid of this face's triangles: a point inside the face beside the edge
			var best = null, bd = Infinity;
			for (var t = 0; t < idx.length / 3; t++) if (bf[t] == fi) {
				var c = [0, 1, 2].map(function (j) { return (corner(t, 0)[j] + corner(t, 1)[j] + corner(t, 2)[j]) / 3; }), dd = dist(c, P);
				if (dd < bd) { bd = dd; best = c; }
			}
			var d = sub(best, P), along = dot(d, tan) / dot(tan, tan);
			d = sub(d, [tan[0] * along, tan[1] * along, tan[2] * along]);
			var side = dot(N, cross(tan, d));
			if (Math.abs(side) > 1e-9) { entry[use].should.equal(side < 0 ? 0 : 1, "edge-use " + use); checked++; }
			use++;
		}); }); });
		checked.should.be.above(use * 0.9);
	});

	it("passes the Khronos glTF Validator with no error: only KHR_accessor_float64's DOUBLE, which it does not know, is warned about", function () {
		var x = build('test/fixtures/check-pages/configurator.graph.json');
		return validator.validateBytes(new Uint8Array(x.glb)).then(function (report) {
			report.issues.numErrors.should.equal(0);
			report.issues.messages.filter(function (m) { return m.severity == 1; }).forEach(function (m) {
				m.code.should.equal('VALUE_NOT_IN_LIST'); m.message.should.startWith('Invalid value 5130.');
			});
		});
	});

	it("keeps each part's B-rep, (u, v) and B-rep faces through Scenes.merge, every accessor index offset", function () {
		var a = build('test/fixtures/samples/sketched-plate.graph.json'), c = build('test/fixtures/check-pages/configurator.graph.json');
		var parts = lib.Scenes.parts(lib.Scenes.fromGlb(lib.Scenes.toGlb(lib.Scenes.merge([a.scene, c.scene]))));
		parts.length.should.equal(2);
		[a, c].forEach(function (x, i) {
			var p = parts[i];
			should(p.brep).eql(x.part.brep);
			Buffer.compare(Buffer.from(p.cornerUV.buffer, p.cornerUV.byteOffset, p.cornerUV.byteLength), Buffer.from(x.part.cornerUV.buffer, x.part.cornerUV.byteOffset, x.part.cornerUV.byteLength)).should.equal(0);
			Array.from(p.brepFace).should.eql(Array.from(x.part.brepFace));
		});
	});

	it("leaves a scene made without exact data as it was: no KHR_brep, no (u, v)", function () {
		var d = doc('test/fixtures/samples/sketched-plate.graph.json'), g = new lib.Graph(), out = Object.keys(d.outputs)[0];
		var r = g.evaluate(d, { output : out }), view = lib.Meshes.view(g, r);
		should(view.uv).be.undefined(); should(view.source).be.undefined();
		var scene = lib.Parts.of(out, r, view).scene, part = lib.Scenes.parts(scene)[0];
		should(scene.gltf.extensions.KHR_brep).be.undefined();
		(scene.gltf.extensionsUsed.indexOf('KHR_brep')).should.equal(-1);
		should(part.brep).be.null(); should(part.uv).be.null(); should(part.cornerUV).be.null(); should(part.brepFace).be.null();
	});

	it("refuses a B-rep that is not a closed shell, rather than writing it", function () {
		var x = build('test/fixtures/samples/sketched-plate.graph.json'), brep = lib.Parts.brep(x.shell, x.r.faceNames);
		brep.faces[0].loops[0].pop();
		(function () { lib.Scenes.part({ id : 'p', mesh : x.view, edges : { pos : new Float32Array(0), idx : new Uint32Array(0) }, seams : { pos : new Float32Array(0), idx : new Uint32Array(0) }, looks : [], brep : brep }); })
			.should.throw(/a closed shell uses it once each way/);
	});

	it("splits a surface into its rational Bézier patches, one per knot span, each the surface over its span", function () {
		// a degree (2, 3) surface with an interior knot of multiplicity 1 in u and two in v, and weights
		var pts = [];
		for (var i = 0; i < 4; i++) { var row = []; for (var j = 0; j < 6; j++) { var w = 1 + 0.25 * ((i + j) % 3); row.push([i * w, j * w, Math.sin(i + j) * w, w]); } pts.push(row); }
		var s = new lib.NurbsSurfaceData(2, 3, [0, 0, 0, 0.4, 1, 1, 1], [0, 0, 0, 0, 0.3, 0.7, 1, 1, 1, 1], pts);
		var P = lib.Modify.decomposeSurfaceIntoBeziers(s), next = stream(7);
		P.length.should.equal(2); P[0].length.should.equal(3);
		P.forEach(function (row) { row.forEach(function (p) {
			p.controlPoints.length.should.equal(3); p.controlPoints[0].length.should.equal(4);
			for (var n = 0; n < 20; n++) {
				var u = p.knotsU[0] + next() * (p.knotsU[5] - p.knotsU[0]), v = p.knotsV[0] + next() * (p.knotsV[7] - p.knotsV[0]);
				dist(lib.Eval.rationalSurfacePoint(p, u, v), lib.Eval.rationalSurfacePoint(s, u, v)).should.be.below(1e-12);
			}
		}); });
		(function () { lib.Modify.decomposeSurfaceIntoBeziers(new lib.NurbsSurfaceData(1, 1, [0, 0.5, 1, 1.5], [0, 0, 1, 1], [[[0, 0, 0, 1], [0, 1, 0, 1]], [[1, 0, 0, 1], [1, 1, 0, 1]]])); }).should.throw(/not clamped/);
	});

	it("splits near-coincident interior knots into patches of their own, each the surface over its span, however short", function () {
		// degree 2 in u, knots 0.5 and 0.50000000001 apart by 1e-11 (counted as one knot of two by a tolerance), linear in v
		var pts = [0, 1, 2, 3, 4].map(function (x) { return [[x, 0, 0, 1], [x, 1, 0, 1]]; });
		var s = new lib.NurbsSurfaceData(2, 1, [0, 0, 0, 0.5, 0.50000000001, 1, 1, 1], [0, 0, 1, 1], pts);
		var P = lib.Modify.decomposeSurfaceIntoBeziers(s);
		P.length.should.equal(3);
		P.forEach(function (row) { var p = row[0]; [0, 0.5, 1].forEach(function (f) {
			var u = p.knotsU[0] + f * (p.knotsU[5] - p.knotsU[0]);
			dist(lib.Eval.rationalSurfacePoint(p, u, 0.5), lib.Eval.rationalSurfacePoint(s, u, 0.5)).should.be.below(1e-9);
		}); });
	});

	it("splits clustered interior knots, two spans 1e-11 long side by side, into patches that are the surface", function () {
		var pts = [0, 1, 2, 3, 4, 5].map(function (x) { return [[x, 0, 0, 1], [x, 1, 0, 1]]; });
		var s = new lib.NurbsSurfaceData(2, 1, [0, 0, 0, 0.5, 0.50000000001, 0.50000000002, 1, 1, 1], [0, 0, 1, 1], pts);
		var P = lib.Modify.decomposeSurfaceIntoBeziers(s);
		P.length.should.equal(4);
		P.forEach(function (row) { var p = row[0]; [0, 0.25, 0.5, 0.75, 1].forEach(function (f) {
			var u = p.knotsU[0] + f * (p.knotsU[5] - p.knotsU[0]);
			dist(lib.Eval.rationalSurfacePoint(p, u, 0.5), lib.Eval.rationalSurfacePoint(s, u, 0.5)).should.be.below(1e-6);
		}); });
	});

	it("refuses face-uses that are not two per face", function () {
		var x = build('test/fixtures/samples/sketched-plate.graph.json'), scene = lib.Scenes.fromGlb(x.glb);
		var o = scene.gltf.extensions.KHR_brep.brepArrays[0];
		scene.gltf.accessors[o.faceuseOrientation].count = x.shell.faces.length;
		(function () { lib.Scenes.parts(scene); }).should.throw(/not two per face/);
	});

	it("refuses a triangle naming a B-rep face the part does not have, and a merge input naming an accessor it does not hold", function () {
		var x = build('test/fixtures/samples/sketched-plate.graph.json'), c = build('test/fixtures/check-pages/configurator.graph.json');
		var scene = lib.Scenes.fromGlb(x.glb), m = scene.gltf.meshes.find(function (q) { return q.extras && q.extras['nurbs-ts'] && q.extras['nurbs-ts'].brepFaces != null; });
		lib.Scenes.array(scene, m.extras['nurbs-ts'].brepFaces)[0] = x.shell.faces.length;
		(function () { lib.Scenes.parts(scene); }).should.throw(/names B-rep face/);
		var bad = lib.Scenes.fromGlb(x.glb), mb = bad.gltf.meshes.find(function (q) { return q.extras && q.extras['nurbs-ts'] && q.extras['nurbs-ts'].brepFaces != null; });
		mb.extras['nurbs-ts'].brepFaces = bad.gltf.accessors.length;
		(function () { lib.Scenes.merge([bad, c.scene]); }).should.throw(/brepFaces names accessor/);
	});

	it("reads each triangle's B-rep face back with or without (u, v)", function () {
		var x = build('test/fixtures/samples/sketched-plate.graph.json'), mesh = Object.assign({}, x.view);
		delete mesh.uv;
		var s = lib.Parts.of('plate', x.r, mesh, lib.Parts.lines(x.r), { shell : x.shell }).scene, p = lib.Scenes.parts(lib.Scenes.fromGlb(lib.Scenes.toGlb(s)))[0];
		should(p.uv).be.null();
		Array.from(p.brepFace).should.eql(Array.from(x.part.brepFace));
	});

	it("refuses a B-rep whose counts do not add up to its arrays, before building anything from them", function () {
		var x = build('test/fixtures/samples/sketched-plate.graph.json'), scene = lib.Scenes.fromGlb(x.glb);
		var o = scene.gltf.extensions.KHR_brep.brepArrays[0], counts = lib.Scenes.array(scene, o.faceLoopCount);
		counts[0] = 4294967295;
		(function () { lib.Scenes.parts(scene); }).should.throw(/loop counts do not add up/);
	});

	it("refuses to merge a scene whose node names a B-rep it does not hold", function () {
		var a = build('test/fixtures/samples/sketched-plate.graph.json'), c = build('test/fixtures/check-pages/configurator.graph.json');
		var bad = lib.Scenes.fromGlb(a.glb);
		bad.gltf.nodes.forEach(function (n) { if (n.extensions && n.extensions.KHR_brep) n.extensions.KHR_brep.brepArray = 1; });
		(function () { lib.Scenes.merge([bad, c.scene]); }).should.throw(/names brepArray 1, which it does not hold/);
	});

	it("round-trips every editor sample and check-page fixture: surfaces, patches, edges and spans to 1e-9, every corner's (u, v) on its face @slow", function () {
		this.timeout(budget(600000));
		var rows = FIXTURES.map(function (file) { var t = Date.now(), got = roundTrip(build(file)); return file + ': ' + got.patches + ' patches, ' + got.spans + ' spans, ' + (Date.now() - t) + ' ms'; });
		rows.length.should.equal(FIXTURES.length);
	});
});
