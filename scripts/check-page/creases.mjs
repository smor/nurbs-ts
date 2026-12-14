// Normals for the configurator band's 3D view (#427). The band draws the analysis mesh, whose vertices are shared by
// neighbouring faces and which carries no face per triangle, so normals averaged over every triangle at a vertex round
// each sharp edge. Here a corner's normal averages only the triangles around its vertex that turn from its own triangle by
// less than CREASE_DEGREES: smooth inside a curved face, crisp at an edge between faces. The parts viewer splits the
// mesh by face instead (page.html, `show`), as it has the faces.

/**
 * The angle between two neighbouring triangles, in degrees, from which their common edge is drawn sharp. The analysis
 * mesh follows a curved face within its chordal tolerance, so neighbouring triangles on one face turn by a few degrees;
 * the edges between the faces of a machined part (a box's, a bore's rim) turn by 90°. A real edge flatter than this
 * (a shallow chamfer) is drawn smooth: a known limit of a view that has no faces.
 */
export const CREASE_DEGREES = 40;

/**
 * The mesh unshared, three vertices per triangle, with each corner's normal: the sum of the area-weighted normals of
 * the triangles at its vertex within CREASE_DEGREES of its own triangle, made unit.
 * @param {Float32Array} positions three coordinates per vertex
 * @param {Uint32Array} index three vertices per triangle
 * @returns {{ positions: Float32Array, normals: Float32Array }}
 */
export function creased(positions, index, degrees = CREASE_DEGREES) {
	const nt = index.length / 3, area = new Float64Array(3 * nt), unit = new Float64Array(3 * nt), cos = Math.cos(degrees * Math.PI / 180);
	const at = new Map();
	for (let t = 0; t < nt; t++) {
		const [ a, b, c ] = [ index[3 * t], index[3 * t + 1], index[3 * t + 2] ];
		const ux = positions[3 * b] - positions[3 * a], uy = positions[3 * b + 1] - positions[3 * a + 1], uz = positions[3 * b + 2] - positions[3 * a + 2];
		const vx = positions[3 * c] - positions[3 * a], vy = positions[3 * c + 1] - positions[3 * a + 1], vz = positions[3 * c + 2] - positions[3 * a + 2];
		const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
		area[3 * t] = x; area[3 * t + 1] = y; area[3 * t + 2] = z;
		if (l > 0) { unit[3 * t] = x / l; unit[3 * t + 1] = y / l; unit[3 * t + 2] = z / l; }
		for (const v of [ a, b, c ]) { let l2 = at.get(v); if (!l2) at.set(v, l2 = []); l2.push(t); }
	}
	const P = new Float32Array(9 * nt), N = new Float32Array(9 * nt);
	for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) {
		const v = index[3 * t + j], o = 9 * t + 3 * j;
		let x = 0, y = 0, z = 0;
		for (const s of at.get(v)) {
			if (s !== t && unit[3 * s] * unit[3 * t] + unit[3 * s + 1] * unit[3 * t + 1] + unit[3 * s + 2] * unit[3 * t + 2] < cos) continue;
			x += area[3 * s]; y += area[3 * s + 1]; z += area[3 * s + 2];
		}
		const l = Math.hypot(x, y, z);
		P[o] = positions[3 * v]; P[o + 1] = positions[3 * v + 1]; P[o + 2] = positions[3 * v + 2];
		// a triangle with no area has no direction: its corners take the +z axis, and draw nothing anyway
		if (l > 0) { N[o] = x / l; N[o + 1] = y / l; N[o + 2] = z / l; } else N[o + 2] = 1;
	}
	return { positions: P, normals: N };
}
