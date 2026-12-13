// The dense linear algebra of the diagnosis (#321): a singular value decomposition, the rank it gives, and the reduced
// row echelon form that turns a basis into directions a person can read. Sketches rarely pass a few hundred unknowns
// (docs/research/sketches-proposal.md §3.3), so dense storage is enough.

import { MAX_SWEEPS } from "./Tolerances.js";

/** The singular values and right singular vectors of a matrix. */
export interface Svd {
    /** The singular values, one per column of the matrix, in decreasing order. */
    readonly values : Float64Array;
    /** The right singular vectors, `vectors[k]` for `values[k]`: an orthonormal basis of the space of the columns. */
    readonly vectors : readonly Float64Array[];
}

/**
 * The singular values and right singular vectors of an `rows` × `cols` matrix given by its rows, by the one-sided Jacobi
 * method of Hestenes ("Inversion of matrices by biorthogonalization and related results", J. SIAM 6(1), 1958): plane
 * rotations of pairs of columns, applied until every pair is orthogonal to the working precision; the column norms are
 * then the singular values and the accumulated rotations the right singular vectors. It is chosen for its accuracy:
 * each singular value, even a tiny one, comes with a small relative error when the matrix is well scaled by rows
 * (Demmel and Veselić, "Jacobi's method is more accurate than QR", SIAM J. Matrix Anal. Appl. 13(4), 1992), and the
 * diagnosis scales every row to unit length. The rotation is Rutishauser's stable form (the smaller root of
 * t² + 2ζt − 1 = 0). Every loop runs in a fixed order with + − × ÷ and sqrt only, so the same matrix gives the same
 * bits. Throws when MAX_SWEEPS sweeps do not converge.
 */
export function svd( matrix : readonly ArrayLike<number>[], cols : number ) : Svd {
    const rows = matrix.length;
    // the columns of the matrix, rotated in place, and the accumulated rotations
    const u = Array.from( { length : cols }, ( _, j ) => Float64Array.from( matrix, r => at( r, j ) ) );
    const v = Array.from( { length : cols }, ( _, j ) => { const e = new Float64Array( cols ); e[j] = 1; return e; } );
    // a column whose squared norm is at most (ε ‖A‖_F)² is zero to the working precision: rotating two such columns only
    // stirs rounding errors, whose inner products never test orthogonal, so such pairs are left alone (the kernel
    // needs some orthonormal basis of their span, not a particular one)
    let frob = 0;
    for (const col of u) for (const x of col) frob += x * x;
    const negligible = Number.EPSILON * Number.EPSILON * frob;
    let sweeps = 0;
    for (let rotated = true; rotated;) {
        if (sweeps++ >= MAX_SWEEPS) throw new Error( `svd: no convergence in ${String( MAX_SWEEPS )} sweeps` );
        rotated = false;
        for (let p = 0; p < cols - 1; p++) {
            for (let q = p + 1; q < cols; q++) {
                const up = el( u, p ), uq = el( u, q );
                let alpha = 0, beta = 0, gamma = 0;
                for (let i = 0; i < rows; i++) {
                    const a = at( up, i ), b = at( uq, i );
                    alpha += a * a; beta += b * b; gamma += a * b;
                }
                // already orthogonal to the working precision: no rotation (this is the convergence test)
                if (gamma === 0 || alpha <= negligible || beta <= negligible || Math.abs( gamma ) <= Number.EPSILON * Math.sqrt( alpha * beta )) continue;
                const zeta = ( beta - alpha ) / ( 2 * gamma );
                const t = ( zeta >= 0 ? 1 : -1 ) / ( Math.abs( zeta ) + Math.sqrt( 1 + zeta * zeta ) );
                if (t === 0) continue; // ζ so large that its square overflows: the pair is orthogonal to the precision
                const c = 1 / Math.sqrt( 1 + t * t ), s = c * t;
                rotate( up, uq, c, s );
                rotate( el( v, p ), el( v, q ), c, s );
                rotated = true;
            }
        }
    }
    const norms = u.map( col => { let s = 0; for (const x of col) s += x * x; return Math.sqrt( s ); } );
    // decreasing values; equal values keep their column order, so the order is deterministic
    const order = norms.map( ( _, j ) => j ).sort( ( p, q ) => at( norms, q ) - at( norms, p ) || p - q );
    return { values : Float64Array.from( order, j => at( norms, j ) ), vectors : order.map( j => el( v, j ) ) };
}

/**
 * The number of singular values above `tol` times the largest, or above `tol` itself when `absolute` (for vectors of
 * a known scale). 0 for a zero matrix or one with no row.
 */
export function rank( s : Svd, tol : number, absolute = false ) : number {
    const top = s.values[0] ?? 0;
    if (!( top > 0 )) return 0;
    const threshold = absolute ? tol : tol * top;
    let r = 0;
    for (const x of s.values) if (x > threshold) r++;
    return r;
}

/** The rank of a set of vectors of one length, as in `rank` (0 for none). */
export function rankOfVectors( vectors : readonly ArrayLike<number>[], length : number, tol : number, absolute = false ) : number {
    if (vectors.length === 0) return 0;
    // the vectors as the rows of a matrix: its rank is theirs
    return rank( svd( vectors, length ), tol, absolute );
}

/** A reduced row echelon form: the rows, and for each the column of its pivot (where it is 1 and the others are 0). */
export interface Echelon {
    readonly rows : readonly Float64Array[];
    readonly pivots : readonly number[];
}

/**
 * The reduced row echelon form of a set of rows by Gauss–Jordan elimination, the columns visited in `order` (each
 * column index once; the columns not listed are never pivots). In each column the remaining row of largest magnitude
 * is the pivot (partial pivoting, Golub and Van Loan, "Matrix Computations", 4th ed., 2013, §3.4); a column whose
 * largest remaining entry is at most `tol` times the largest entry of the input is skipped. Once done, every entry at
 * most `tol` times that largest entry is set to exactly 0 and every pivot to exactly 1, so the directions read cleanly.
 * The rows are copied; rows left without a pivot (dependent ones) are dropped.
 */
export function echelon( input : readonly ArrayLike<number>[], order : readonly number[], tol : number ) : Echelon {
    const rows = input.map( r => Float64Array.from( r ) );
    let big = 0;
    for (const r of rows) for (const x of r) if (Math.abs( x ) > big) big = Math.abs( x );
    const small = tol * big;
    const pivots : number[] = [];
    let next = 0;
    for (const c of order) {
        if (next >= rows.length) break;
        let best = next, size = 0;
        for (let i = next; i < rows.length; i++) { const a = Math.abs( at( el( rows, i ), c ) ); if (a > size) { size = a; best = i; } }
        if (!( size > small )) continue;
        const pr = el( rows, best );
        rows[best] = el( rows, next );
        rows[next] = pr;
        const d = at( pr, c );
        for (let k = 0; k < pr.length; k++) pr[k] = at( pr, k ) / d;
        for (let i = 0; i < rows.length; i++) {
            if (i === next) continue;
            const r = el( rows, i ), f = at( r, c );
            if (f === 0) continue;
            for (let k = 0; k < r.length; k++) r[k] = at( r, k ) - f * at( pr, k );
        }
        pivots.push( c );
        next++;
    }
    const kept = rows.slice( 0, next );
    kept.forEach( ( r, i ) => {
        for (let k = 0; k < r.length; k++) if (Math.abs( at( r, k ) ) <= small) r[k] = 0;
        r[at( pivots, i )] = 1;
    } );
    return { rows : kept, pivots };
}

function rotate( a : Float64Array, b : Float64Array, c : number, s : number ) : void {
    for (let i = 0; i < a.length; i++) {
        const x = at( a, i ), y = at( b, i );
        a[i] = c * x - s * y;
        b[i] = s * x + c * y;
    }
}

function at( a : ArrayLike<number>, i : number ) : number {
    const x = a[i];
    if (x === undefined) throw new Error( `svd: index ${String( i )} out of range` );
    return x;
}

function el<T>( a : readonly T[], i : number ) : T {
    const x = a[i];
    if (x === undefined) throw new Error( `svd: index ${String( i )} out of range` );
    return x;
}
