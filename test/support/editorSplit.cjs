// The editor's per-face split, as main draws it, rebuilt with three.js (#194): the reference the scene's vertices and
// normals are checked against. It is the loop of editor/main.tsx `toGeometry` as it stands on main at 8f7c34a (the
// phase's base), re-typed here and sharing no code with src/: one vertex per (face name index, engine vertex), made in
// the order the triangles, in their own order, first meet it, with the engine's exact normal at the corner that made it,
// then three.js `computeVertexNormals()` over the split vertices, then the non-zero engine normals written back over
// the computed ones. When the editor draws from the scene (Plan 07 of #194) this file stays as the independent reference.

// A packed mesh ({ pos, idx, face, normal }) as the editor splits it: { position, normal, vface, index } as typed arrays.
async function split(mesh) {
	var THREE = await import('three');
	var pos = mesh.pos, idx = mesh.idx, face = mesh.face;
	var at = new Map(), p = [], vface = [], vn = [];
	var given = mesh.normal != null && mesh.normal.length == idx.length * 3 ? mesh.normal : null;
	var out = new Uint32Array(idx.length);
	for (var t = 0; t < face.length; t++) for (var k = 0; k < 3; k++) {
		var v = idx[3 * t + k], key = face[t] * pos.length + v;
		var n = at.get(key);
		if (n == null) {
			n = vface.length; at.set(key, n); p.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]); vface.push(face[t]);
			var c = 9 * t + 3 * k;
			if (given) vn.push(given[c], given[c + 1], given[c + 2]); else vn.push(0, 0, 0);
		}
		out[3 * t + k] = n;
	}
	var g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
	g.setIndex(new THREE.BufferAttribute(out, 1));
	// the exact normals the worker gives, where it could; the triangles' average elsewhere
	g.computeVertexNormals();
	var nrm = g.getAttribute('normal');
	for (var i = 0; i < vface.length; i++) if (vn[3 * i] != 0 || vn[3 * i + 1] != 0 || vn[3 * i + 2] != 0) nrm.setXYZ(i, vn[3 * i], vn[3 * i + 1], vn[3 * i + 2]);
	return { position : g.getAttribute('position').array, normal : nrm.array, vface : Uint32Array.from(vface), index : out };
}

module.exports = { split : split };
