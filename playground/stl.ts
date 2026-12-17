// The playground's STL export (#195; moved out of playground/main.ts, which drew with three.js): a binary STL of the
// model's triangles, each facet's normal computed with plain numbers in the order three.js's Vector3 did it before
// (subVectors, cross, normalize), so the bytes are the same.

/**
 * A binary STL: an 80-byte header of zeros, the triangle count, then per triangle its unit normal and its three corners as
 * little-endian float32, and a zero attribute count.
 *
 * @param pos the vertices, x, y, z in a row, in mm
 * @param idx the triangles' vertex indices, three per triangle
 */
export function binarySTL( pos : Float32Array, idx : Uint32Array ) : Uint8Array {
    const n = idx.length / 3;
    const buf = new ArrayBuffer( 84 + n * 50 );
    const dv = new DataView( buf );
    dv.setUint32( 80, n, true );
    let o = 84;
    const put = ( x : number, y : number, z : number ) => { dv.setFloat32( o, x, true ); dv.setFloat32( o + 4, y, true ); dv.setFloat32( o + 8, z, true ); o += 12; };
    for (let i = 0; i < n; i++) {
        const ia = idx[3 * i] * 3, ib = idx[3 * i + 1] * 3, ic = idx[3 * i + 2] * 3;
        const ax = pos[ia], ay = pos[ia + 1], az = pos[ia + 2];
        const bx = pos[ib], by = pos[ib + 1], bz = pos[ib + 2];
        const cx = pos[ic], cy = pos[ic + 1], cz = pos[ic + 2];
        // (b - a) × (c - a), as Vector3.crossVectors computes it
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        // Vector3.normalize: divideScalar( length() || 1 ), which multiplies by 1 / length
        const k = 1 / (Math.sqrt( nx * nx + ny * ny + nz * nz ) || 1);
        put( nx * k, ny * k, nz * k ); put( ax, ay, az ); put( bx, by, bz ); put( cx, cy, cz );
        o += 2;
    }
    return new Uint8Array( buf );
}
