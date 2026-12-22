import { NurbsSurfaceData, Point } from "../core/Data.js";
import { Vec } from "../core/Vec.js";

// The slab that holds a surface: between the two planes of unit normal `n` at `lo` and `hi` along it.
type Slab = { n : Point, lo : number, hi : number };

const known = new WeakMap<NurbsSurfaceData, Slab | null>();

/**
 * The slab that holds a surface, along the normal of the widest triangle on the segment from its first control point to
 * the one farthest from it. A rational surface with positive weights lies in the convex hull of its control points
 * (L. Piegl, W. Tiller, "The NURBS Book", 2nd ed., Springer, 1997, P4.24), so between the outermost of them along any
 * direction. A plane's slab has no thickness but rounding, and a gently curved surface's is thin. Null when a weight is
 * not positive, or the control points lie on one line. Cached per surface.
 */
function surfaceSlab( s : NurbsSurfaceData ) : Slab | null {
    let slab = known.get( s );
    if (slab === undefined) known.set( s, slab = make( s ) );
    return slab;
}

/**
 * Whether p is farther than eps from the slab that holds a surface, so from the surface: known without projecting p
 * onto it, which searches a grid of the surface (#706). False says nothing: the point may be off the surface all the
 * same.
 */
export function offSlab( s : NurbsSurfaceData, p : Point, eps : number ) : boolean {
    const slab = surfaceSlab( s );
    if (slab == null) return false;
    const x = Vec.dot( slab.n, p );
    return x < slab.lo - eps || x > slab.hi + eps;
}

function make( s : NurbsSurfaceData ) : Slab | null {
    const pts : Array<Point> = [];
    for (const row of s.controlPoints) for (const h of row) {
        const w = h[h.length - 1] ?? 0;
        if (!(w > 0)) return null;
        pts.push( Vec.mul( 1 / w, h.slice( 0, 3 ) ) );
    }
    const first = pts[0] as Point | undefined;
    if (first === undefined) return null;
    const far = pts.reduce( (m, p) => Vec.distSquared( p, first ) > Vec.distSquared( m, first ) ? p : m, first );
    const along = Vec.sub( far, first );
    let normal : Point = [0, 0, 0], widest = 0;
    for (const p of pts) {
        const c = Vec.cross( along, Vec.sub( p, first ) ), m = Vec.norm( c );
        if (m > widest) { widest = m; normal = c; }
    }
    if (widest == 0) return null;
    const n = Vec.mul( 1 / widest, normal );
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { const x = Vec.dot( n, p ); lo = Math.min( lo, x ); hi = Math.max( hi, x ); }
    return { n, lo, hi };
}
