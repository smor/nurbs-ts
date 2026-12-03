import { Point } from "./Data.js";

/**
 * A search aid over the segments of a polyline: which segments may come within a distance of a point. It answers with
 * every segment whose bounding box, grown by that distance, holds the point (a superset of the segments within the
 * distance), in increasing order, so that a caller who measures the candidates itself finds the same nearest segment,
 * ties included, as a loop over all of them would. It measures nothing itself and changes no geometry.
 *
 * A bounding-box tree over the segments, split at the median of their centres along the longest side of each node's
 * box (no surface-area heuristic: the boxes are those of short chords of a curve, alike in size).
 */
export class SegmentIndex {

    private readonly lo : Float64Array;
    private readonly hi : Float64Array;
    // the tree: per node, its box (in nodeLo, nodeHi), and either two children or a range of `order`
    private readonly nodeLo : Array<Point> = [];
    private readonly nodeHi : Array<Point> = [];
    private readonly left : Array<number> = [];
    private readonly right : Array<number> = [];
    private readonly start : Array<number> = [];
    private readonly end : Array<number> = [];
    private readonly order : Array<number>;

    /** The number of segments: one less than the points. */
    public readonly size : number;

    /** The index of the segments between consecutive `points` (segment i runs from points[i] to points[i + 1]). */
    public constructor( points : Array<Point> ) {
        const n = Math.max( 0, points.length - 1 );
        this.size = n;
        this.lo = new Float64Array( 3 * n );
        this.hi = new Float64Array( 3 * n );
        for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
            this.lo[3 * i + a] = Math.min( points[i][a], points[i + 1][a] );
            this.hi[3 * i + a] = Math.max( points[i][a], points[i + 1][a] );
        }
        this.order = Array.from( { length : n }, (_, i) => i );
        if (n > 0) this.build( 0, n );
    }

    /**
     * The segments whose box, grown by `r` on every side (touching counts), holds `p`, in increasing order. Every
     * segment that comes within `r` of `p` is among them.
     */
    public near( p : Point, r : number ) : Array<number> {
        const out : Array<number> = [];
        if (this.size == 0) return out;
        const stack = [0];
        while (stack.length > 0) {
            const k = stack.pop()!;
            const lo = this.nodeLo[k], hi = this.nodeHi[k];
            if (p[0] < lo[0] - r || p[0] > hi[0] + r || p[1] < lo[1] - r || p[1] > hi[1] + r || p[2] < lo[2] - r || p[2] > hi[2] + r) continue;
            if (this.left[k] < 0) {
                for (let j = this.start[k]; j < this.end[k]; j++) {
                    const i = this.order[j];
                    let inside = true;
                    for (let a = 0; a < 3 && inside; a++) inside = p[a] >= this.lo[3 * i + a] - r && p[a] <= this.hi[3 * i + a] + r;
                    if (inside) out.push( i );
                }
            } else stack.push( this.left[k], this.right[k] );
        }
        return out.sort( (a, b) => a - b );
    }

    // builds the node over order[s..e) and returns its index
    private build( s : number, e : number ) : number {
        const k = this.nodeLo.length;
        const lo : Point = [Infinity, Infinity, Infinity], hi : Point = [-Infinity, -Infinity, -Infinity];
        for (let j = s; j < e; j++) {
            const i = this.order[j];
            for (let a = 0; a < 3; a++) { lo[a] = Math.min( lo[a], this.lo[3 * i + a] ); hi[a] = Math.max( hi[a], this.hi[3 * i + a] ); }
        }
        this.nodeLo.push( lo ); this.nodeHi.push( hi );
        this.left.push( -1 ); this.right.push( -1 ); this.start.push( s ); this.end.push( e );
        // a leaf holds a few segments
        if (e - s <= 4) return k;
        let axis = 0;
        for (let a = 1; a < 3; a++) if (hi[a] - lo[a] > hi[axis] - lo[axis]) axis = a;
        const centre = (i : number) => this.lo[3 * i + axis] + this.hi[3 * i + axis];
        // sorted by centre, ties by index, so the tree is the same on every engine
        const part = this.order.slice( s, e ).sort( (x, y) => centre( x ) - centre( y ) || x - y );
        for (let j = s; j < e; j++) this.order[j] = part[j - s];
        const m = (s + e) >> 1;
        const l = this.build( s, m ), r = this.build( m, e );
        this.left[k] = l; this.right[k] = r;
        return k;
    }
}
