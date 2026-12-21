// Exact surfaces on the screen (#256): each face's NURBS surface cut into rational Bézier patches, packed for the GPU,
// which evaluates the patch under each pixel (ExactSurface.ts). No three.js here, so a Node test can check the packing
// against the kernel.
//
// Reference: L. Piegl and W. Tiller, "The NURBS Book", Springer, 1997, algorithm A5.6 (decomposition of a curve into
// Bézier segments: every inner knot raised to multiplicity p in one pass), here on each row of the net, then on each column.

import { EXACT_POLE_RATIO2, EXACT_POLE_SINE2 } from "./Tolerances.js";

/** A face's surface as the scene gives it (`SceneSurface`): `countU` rows of `countV` points, x, y, z each, not weighted. */
export interface PatchSurface {
    degreeU : number; degreeV : number; countU : number; countV : number;
    knotsU : ArrayLike<number>; knotsV : ArrayLike<number>; points : ArrayLike<number>; weights : ArrayLike<number>;
}

/** The highest degree the GPU evaluates in each direction (the shader's fixed arrays); a face of a higher degree is shaded by its mesh normals, as before. */
export const PATCH_MAX_DEGREE = 7;

/**
 * A part's faces packed for the GPU. `points`: the patches' homogeneous control points (x w, y w, z w, w) about
 * `origin`, one RGBA texel each, a patch's (p + 1)(q + 1) points row by row (u first), the patches of a face row by
 * row. `faces`: two texels per face, (first point texel, patches in u, patches in v, first break texel) and (degree in
 * u, degree in v, 1 when the face is packed, 0 when it is shaded by its mesh normals). `breaks`: per face, its distinct
 * knots in u then in v, one per texel (in x).
 */
export interface PatchPack { origin : [number, number, number]; points : Float32Array; faces : Float32Array; breaks : Float32Array; packed : number }

const num = ( a : ArrayLike<number>, i : number ) : number => a[i] ?? NaN;

// The distinct knots, after checking that the knots do not decrease and the ends are clamped (repeated p + 1 times).
function distinctOf( knots : ArrayLike<number>, p : number ) : Array<number> | null {
    const k = Array.from( knots ), n = k.length;
    if (n < 2 * (p + 1)) return null;
    for (let i = 0; i < n; i++) if (!Number.isFinite( num( k, i ) ) || (i > 0 && num( k, i ) < num( k, i - 1 ))) return null;
    for (let i = 0; i <= p; i++) if (num( k, i ) != num( k, 0 ) || num( k, n - 1 - i ) != num( k, n - 1 )) return null;
    if (!(num( k, n - 1 ) > num( k, 0 ))) return null;
    return k.filter( ( u, i ) => i == 0 || u != num( k, i - 1 ) );
}

// Bézier decomposition of a list of curves at once (each `stride` numbers per control point, `lines` curves side by side in
// `h`: point i of curve c at (i * lines + c) * stride): every inner knot raised to multiplicity p, in one pass over the
// knots, each segment's points made from the last segment's and the input's (Piegl and Tiller, "The NURBS Book", 2nd ed.,
// Springer 1997, algorithm A5.6 DecomposeCurve). Inserting one knot at a time over the whole net cost time growing with
// the square of the knots: 0.4 s for the art nouveau vase's faces. Returns the new control points (count * p + 1 per
// curve, same layout, a segment's last point shared with the next's first), or null when the knots do not fit.
function decompose( h : Array<number>, lines : number, stride : number, knotsIn : ArrayLike<number>, p : number ) : Array<number> | null {
    const U = Array.from( knotsIn ), distinct = distinctOf( U, p );
    if (distinct == null) return null;
    const w = lines * stride, n = h.length / w - 1, m = n + p + 1;
    if (!Number.isInteger( n ) || U.length != m + 1) return null;
    const segments = distinct.length - 1, out = new Array<number>( w * (segments * p + 1) ).fill( NaN );
    // the segment being made (p + 1 points of w numbers), and the next one's points carried over
    let Q = new Float64Array( w * (p + 1) ), N = new Float64Array( w * (p + 1) );
    const alphas = new Float64Array( p );
    for (let i = 0; i <= p; i++) for (let x = 0; x < w; x++) Q[i * w + x] = num( h, i * w + x );
    let a = p, b = p + 1, nb = 0;
    while (b < m) {
        const i0 = b;
        while (b < m && num( U, b + 1 ) == num( U, b )) b++;
        const mult = b - i0 + 1;
        // (an inner knot repeated more than p times; the last knot is repeated p + 1 times, clamped)
        if (b < m && mult > p) return null;
        if (mult < p) {
            const numer = num( U, b ) - num( U, a );
            for (let j = p; j > mult; j--) alphas[j - mult - 1] = numer / (num( U, a + j ) - num( U, a ));
            const r = p - mult;
            for (let j = 1; j <= r; j++) {
                const save = r - j, s = mult + j;
                for (let k = p; k >= s; k--) {
                    const al = alphas[k - s] ?? NaN;
                    for (let x = 0; x < w; x++) Q[k * w + x] = al * (Q[k * w + x] ?? NaN) + (1 - al) * (Q[(k - 1) * w + x] ?? NaN);
                }
                for (let x = 0; x < w; x++) N[save * w + x] = Q[p * w + x] ?? NaN;
            }
        }
        // the finished segment, at points nb p .. nb p + p of the output
        if (nb >= segments) return null;
        for (let k = 0; k <= p; k++) for (let x = 0; x < w; x++) out[(nb * p + k) * w + x] = Q[k * w + x] ?? NaN;
        nb++;
        if (b < m) {
            for (let i = p - mult; i <= p; i++) for (let x = 0; x < w; x++) N[i * w + x] = num( h, (b - p + i) * w + x );
            [Q, N] = [N, Q];
            a = b; b++;
        }
    }
    return nb == segments ? out : null;
}

/**
 * Packs a part's faces for the GPU. A face whose surface cannot be cut exactly (a degree over `PATCH_MAX_DEGREE`,
 * counts that do not agree, knots that decrease or ends that are not clamped, a weight that is not positive, a number
 * that is not finite) keeps its two face texels with 0 in the third slot of the second: the GPU then shades it by its
 * mesh normals.
 *
 * @param surfaces each face's surface, in the B-rep's order
 */
export function packPatches( surfaces : ReadonlyArray<PatchSurface> ) : PatchPack {
    // the origin: the centre of every control point's box, so single precision works on small numbers
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const s of surfaces) for (let i = 0; i < s.points.length; i++) { const x = num( s.points, i ); if (Number.isFinite( x )) { lo[i % 3] = Math.min( num( lo, i % 3 ), x ); hi[i % 3] = Math.max( num( hi, i % 3 ), x ); } }
    const origin = [0, 1, 2].map( j => Number.isFinite( num( lo, j ) ) ? (num( lo, j ) + num( hi, j )) / 2 : 0 ) as [number, number, number];
    const points : Array<number> = [], faces : Array<number> = [], breaks : Array<number> = [];
    let packed = 0;
    for (const s of surfaces) {
        const cut = patchesOf( s, origin );
        if (cut == null) { faces.push( 0, 0, 0, 0, 0, 0, 0, 0 ); continue; }
        faces.push( points.length / 4, cut.us.length - 1, cut.vs.length - 1, breaks.length, s.degreeU, s.degreeV, 1, 0 );
        // appended one by one: a large face (degree 7, 24 spans each way: 147,456 numbers) passed as arguments would
        // pass the engine's limit on a call's arguments
        for (const x of cut.points) points.push( x );
        for (const x of cut.us) breaks.push( x );
        for (const x of cut.vs) breaks.push( x );
        packed++;
    }
    return { origin, points : Float32Array.from( points ), faces : Float32Array.from( faces ), breaks : Float32Array.from( breaks ), packed };
}

// One surface's patches about `origin`: the homogeneous points patch by patch, and the distinct knots in u and in v.
function patchesOf( s : PatchSurface, origin : [number, number, number] ) : { points : Array<number>, us : Array<number>, vs : Array<number> } | null {
    const p = s.degreeU, q = s.degreeV, nu = s.countU, nv = s.countV;
    if (!Number.isInteger( p ) || !Number.isInteger( q ) || p < 1 || q < 1 || p > PATCH_MAX_DEGREE || q > PATCH_MAX_DEGREE) return null;
    if (nu < p + 1 || nv < q + 1 || s.points.length != 3 * nu * nv || s.weights.length != nu * nv) return null;
    if (s.knotsU.length != nu + p + 1 || s.knotsV.length != nv + q + 1) return null;
    const us = distinctOf( s.knotsU, p ), vs = distinctOf( s.knotsV, q );
    if (us == null || vs == null) return null;
    // the breaks go to the GPU in single precision: each must stay finite, and so must each span's width there (the shader
    // divides by it), above 0: two knots that round to one would make a span of no length
    const apart = ( k : Array<number> ) => k.every( ( x, i ) => {
        if (!Number.isFinite( Math.fround( x ) )) return false;
        if (i == 0) return true;
        const width = Math.fround( Math.fround( x ) - Math.fround( num( k, i - 1 ) ) );
        return Number.isFinite( width ) && width > 0;
    } );
    if (!apart( us ) || !apart( vs )) return null;
    // the net, homogeneous, about the origin: point (i, j) at (i * nv + j) * 4 (rows in u, as the scene lists them)
    // The weights are scaled by their largest (the surface does not change when every weight is scaled alike), so that
    // tiny weights do not round to 0 in single precision
    let wMax = 0;
    for (let k = 0; k < nu * nv; k++) { const w = num( s.weights, k ); if (!(w > 0) || !Number.isFinite( w )) return null; wMax = Math.max( wMax, w ); }
    const h : Array<number> = [];
    for (let k = 0; k < nu * nv; k++) {
        const w = num( s.weights, k ) / wMax;
        for (let j = 0; j < 3; j++) {
            const x = num( s.points, 3 * k + j );
            if (!Number.isFinite( x )) return null;
            h.push( (x - num( origin, j )) * w );
        }
        h.push( w );
    }
    // in u: the rows are the curves' points, nv curves side by side; then in v: each new row is one curve
    const inU = decompose( h, nv, 4, s.knotsU, p );
    if (inU == null) return null;
    const NU = inU.length / (4 * nv);
    // transpose to v-major (point (i, j) at (j * NU + i) * 4) so each column in v is a curve over j
    const t : Array<number> = new Array<number>( inU.length );
    for (let i = 0; i < NU; i++) for (let j = 0; j < nv; j++) for (let c = 0; c < 4; c++) t[(j * NU + i) * 4 + c] = num( inU, (i * nv + j) * 4 + c );
    const inV = decompose( t, NU, 4, s.knotsV, q );
    if (inV == null) return null;
    const NV = inV.length / (4 * NU);
    const at = ( i : number, j : number, c : number ) => num( inV, (j * NU + i) * 4 + c );
    const out : Array<number> = [];
    for (let a = 0; a + 1 < us.length; a++) for (let b = 0; b + 1 < vs.length; b++)
        for (let i = 0; i <= p; i++) for (let j = 0; j <= q; j++) for (let c = 0; c < 4; c++) out.push( at( a * p + i, b * q + j, c ) );
    if (NU != (us.length - 1) * p + 1 || NV != (vs.length - 1) * q + 1) return null;
    // what the GPU will read, in single precision: finite coordinates, and weights still above 0
    for (let i = 0; i < out.length; i++) { const x = Math.fround( num( out, i ) ); if (!Number.isFinite( x ) || (i % 4 == 3 && !(x > 0))) return null; }
    return { points : out, us, vs };
}

/** What the GPU computes at (u, v) on a packed face, in double precision: the point (about `origin`), the unit normal of the surface's parametrisation (S_u x S_v, not turned by the face's sense), and the mean curvature with that normal; null for a face not packed, at a pole, or near a collapsed edge (as the shader, Tolerances.ts). The tests read it. */
export function patchEval( pack : PatchPack, face : number, u : number, v : number ) : { point : [number, number, number], normal : [number, number, number], mean : number, gauss : number } | null {
    const f = 8 * face;
    if (num( pack.faces, f + 6 ) != 1) return null;
    const first = num( pack.faces, f ), nU = num( pack.faces, f + 1 ), nV = num( pack.faces, f + 2 ), b0 = num( pack.faces, f + 3 );
    const p = num( pack.faces, f + 4 ), q = num( pack.faces, f + 5 );
    const span = ( x : number, start : number, n : number ) : [number, number] => {
        let i = 0;
        while (i + 1 < n && x >= num( pack.breaks, start + i + 1 )) i++;
        const a = num( pack.breaks, start + i ), b = num( pack.breaks, start + i + 1 );
        return [i, (x - a) / (b - a)];
    };
    const [iu, s] = span( u, b0, nU ), [iv, t] = span( v, b0 + nU + 1, nV );
    const base = first + (iu * nV + iv) * (p + 1) * (q + 1);
    const B = basis( p, s ), C = basis( q, t );
    // A, Au, Av, Auu, Auv, Avv, 4 numbers each
    const acc = new Float64Array( 24 );
    for (let i = 0; i <= p; i++) for (let j = 0; j <= q; j++) {
        const k = 4 * (base + i * (q + 1) + j);
        const bu = num( B.b, i ), du = num( B.d, i ), ddu = num( B.dd, i ), bv = num( C.b, j ), dv = num( C.d, j ), ddv = num( C.dd, j );
        const ws = [bu * bv, du * bv, bu * dv, ddu * bv, du * dv, bu * ddv];
        for (let m = 0; m < 6; m++) for (let c = 0; c < 4; c++) acc[4 * m + c] = num( acc, 4 * m + c ) + num( ws, m ) * num( pack.points, k + c );
    }
    const g = ( m : number, c : number ) => num( acc, 4 * m + c );
    const w = g( 0, 3 );
    const S = [0, 1, 2].map( c => g( 0, c ) / w );
    const Su = [0, 1, 2].map( c => (g( 1, c ) - g( 1, 3 ) * num( S, c )) / w );
    const Sv = [0, 1, 2].map( c => (g( 2, c ) - g( 2, 3 ) * num( S, c )) / w );
    const Suu = [0, 1, 2].map( c => (g( 3, c ) - 2 * g( 1, 3 ) * num( Su, c ) - g( 3, 3 ) * num( S, c )) / w );
    const Suv = [0, 1, 2].map( c => (g( 4, c ) - g( 1, 3 ) * num( Sv, c ) - g( 2, 3 ) * num( Su, c ) - g( 4, 3 ) * num( S, c )) / w );
    const Svv = [0, 1, 2].map( c => (g( 5, c ) - 2 * g( 2, 3 ) * num( Sv, c ) - g( 5, 3 ) * num( S, c )) / w );
    const n = [num( Su, 1 ) * num( Sv, 2 ) - num( Su, 2 ) * num( Sv, 1 ), num( Su, 2 ) * num( Sv, 0 ) - num( Su, 0 ) * num( Sv, 2 ), num( Su, 0 ) * num( Sv, 1 ) - num( Su, 1 ) * num( Sv, 0 )];
    const len = Math.sqrt( num( n, 0 ) * num( n, 0 ) + num( n, 1 ) * num( n, 1 ) + num( n, 2 ) * num( n, 2 ) );
    const dot = ( a : Array<number>, b : Array<number> ) => num( a, 0 ) * num( b, 0 ) + num( a, 1 ) * num( b, 1 ) + num( a, 2 ) * num( b, 2 );
    const E = dot( Su, Su ), F = dot( Su, Sv ), G = dot( Sv, Sv );
    // a pole or a collapsed edge, as the shader tests it (Tolerances.ts)
    if (!(len > 0) || len * len <= EXACT_POLE_SINE2 * E * G || E <= EXACT_POLE_RATIO2 * G || G <= EXACT_POLE_RATIO2 * E) return null;
    const N = n.map( x => x / len );
    // E G - F^2 is |S_u x S_v|^2, taken from the cross product: the subtraction of near-equal numbers is avoided
    const L = dot( Suu, N ), M = dot( Suv, N ), NN = dot( Svv, N ), det = len * len;
    return { point : S as [number, number, number], normal : N as [number, number, number], mean : (L * G - 2 * M * F + NN * E) / (2 * det), gauss : (L * NN - M * M) / det };
}

// The Bernstein basis of degree p at s, and its first and second derivatives (Piegl and Tiller, section 1.3: B'_{i,p} =
// p (B_{i-1,p-1} - B_{i,p-1})).
function basis( p : number, s : number ) : { b : Array<number>, d : Array<number>, dd : Array<number> } {
    const table : Array<Array<number>> = [[1]];
    for (let k = 1; k <= p; k++) {
        const prev = table[k - 1] ?? [], row : Array<number> = [];
        for (let i = 0; i <= k; i++) row.push( (1 - s) * (prev[i] ?? 0) + s * (prev[i - 1] ?? 0) );
        table.push( row );
    }
    const b = table[p] ?? [], b1 = table[p - 1] ?? [], b2 = p >= 2 ? table[p - 2] ?? [] : [];
    const d : Array<number> = [], dd : Array<number> = [];
    for (let i = 0; i <= p; i++) {
        d.push( p * ((b1[i - 1] ?? 0) - (b1[i] ?? 0)) );
        dd.push( p >= 2 ? p * (p - 1) * ((b2[i - 2] ?? 0) - 2 * (b2[i - 1] ?? 0) + (b2[i] ?? 0)) : 0 );
    }
    return { b, d, dd };
}
