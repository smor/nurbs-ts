// The small dense linear algebra the solver needs (#320): a least-squares solve by Householder QR. Sketches rarely pass
// a few hundred unknowns (docs/research/sketches-proposal.md §3.3), so dense storage is enough.

/**
 * Solves the least-squares problem min ‖A x − b‖ for an `rows` × `cols` matrix A of full column rank (rows ≥ cols),
 * stored by columns (`a[j * rows + i]` is A[i][j]), by Householder QR (Golub and Van Loan, "Matrix Computations", 4th
 * ed., 2013, §5.2.2 and §5.3.3). QR works on A itself, so the error of the solution grows with cond(A), where the normal
 * equations AᵀA x = Aᵀb would square it: the reason the solver uses it (a nearly flexible sketch has cond(A) of 1e5 or
 * more, which the normal equations would turn into 1e10). Returns null when a diagonal entry of R is zero (A is not of
 * full column rank). `a` and `b` are overwritten. Every loop runs in a fixed order, so the same input gives the same bits.
 *
 * `last(j)`, when given, bounds (exclusive) the rows that can be nonzero, once columns 0 to j − 1 are reduced, in column j
 * and in the part of each later column that the reflection of column j touches: that reflection then works on rows j to
 * last(j) only. The solver's
 * matrix [J; √λ I] gives m + j + 1: the row m + k of the identity block is zero in column j until the reflection of
 * column k reaches it.
 */
export function leastSquares( a : Float64Array, b : Float64Array, rows : number, cols : number,
    last : ( j : number ) => number = () => rows ) : Float64Array | null {
    const diag = new Float64Array( cols );
    for (let j = 0; j < cols; j++) {
        const o = j * rows;
        const end = last( j );
        // the norm of the column below the diagonal, scaled by its largest entry against overflow and underflow
        let scale = 0;
        for (let i = j; i < end; i++) { const v = Math.abs( get( a, o + i ) ); if (v > scale) scale = v; }
        if (!( scale > 0 )) return null;
        // the column divided by its largest entry, in place: the reflection H = I - 2 v vᵀ / vᵀv does not change when v is
        // scaled, so v is built from the scaled column and vᵀv neither overflows nor underflows (its entries are at most 2)
        let ss = 0;
        for (let i = j; i < end; i++) { const v = get( a, o + i ) / scale; a[o + i] = v; ss += v * v; }
        const top = get( a, o + j );
        const alpha = ( top > 0 ? -1 : 1 ) * Math.sqrt( ss ); // opposite sign to the top entry: no cancellation
        diag[j] = alpha * scale;
        // v = scaled column - alpha e_j, kept in place of the column
        a[o + j] = top - alpha;
        let vv = 0;
        for (let i = j; i < end; i++) { const v = get( a, o + i ); vv += v * v; }
        if (!( vv > 0 )) continue;
        for (let k = j + 1; k < cols; k++) {
            const ok = k * rows;
            let s = 0;
            for (let i = j; i < end; i++) s += get( a, o + i ) * get( a, ok + i );
            const f = 2 * s / vv;
            for (let i = j; i < end; i++) a[ok + i] = get( a, ok + i ) - f * get( a, o + i );
        }
        let s = 0;
        for (let i = j; i < end; i++) s += get( a, o + i ) * get( b, i );
        const f = 2 * s / vv;
        for (let i = j; i < end; i++) b[i] = get( b, i ) - f * get( a, o + i );
    }
    // back substitution in R x = (Qᵀ b)[0, cols)
    const x = new Float64Array( cols );
    for (let i = cols - 1; i >= 0; i--) {
        let s = get( b, i );
        for (let k = i + 1; k < cols; k++) s -= get( a, k * rows + i ) * get( x, k );
        const d = get( diag, i );
        if (d === 0) return null;
        x[i] = s / d;
    }
    return x;
}

function get( a : Float64Array, i : number ) : number {
    const v = a[i];
    if (v === undefined) throw new Error( `dense: index ${String( i )} out of range` );
    return v;
}
