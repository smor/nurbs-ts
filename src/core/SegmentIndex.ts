import { Point } from "./Data.js";

/** A chord of the polyline a {@link SegmentIndex} was built on: chord `index` runs from `a` to `b`. */
export interface Chord {
    readonly index : number;
    readonly a : Point;
    readonly b : Point;
}

type Box = [number, number, number];

// a chord with its bounding box
interface Boxed extends Chord { readonly lo : Box; readonly hi : Box }

// a node of the tree: its box (the exact union of its chords' boxes), and either two children or, at a leaf, its chords
interface TreeNode {
    readonly lo : Box;
    readonly hi : Box;
    readonly children : [TreeNode, TreeNode] | null;
    readonly chords : Array<Boxed>;
}

// a leaf holds a few chords
const LEAF_SIZE = 4;

// coordinate a of p; a missing one reads as NaN, which every comparison below refuses (as an undefined would)
const at = (p : Point, a : 0 | 1 | 2) : number => p[a] ?? NaN;

/**
 * A search aid over the chords of a polyline: which chords may come within a distance of a point. It answers with
 * every chord whose bounding box, grown by that distance, holds the point (a superset of the chords within the
 * distance), in increasing order, so that a caller who measures the candidates itself finds the same nearest chord,
 * ties included, as a loop over all of them would. It measures nothing itself and changes no geometry.
 *
 * A bounding-box tree over the chords, split at the median of their centres along the longest side of each node's
 * box (no surface-area heuristic: the boxes are those of short chords of a curve, alike in size).
 */
export class SegmentIndex {

    private readonly root : TreeNode | null;

    /** The number of chords: one less than the points. */
    public readonly size : number;

    /** The index of the chords between consecutive `points` (chord i runs from points[i] to points[i + 1]). */
    public constructor( points : Array<Point> ) {
        const chords : Array<Boxed> = [];
        let a : Point | null = null;
        for (const b of points) {
            if (a != null) chords.push( { index : chords.length, a : a, b : b,
                lo : [Math.min( at( a, 0 ), at( b, 0 ) ), Math.min( at( a, 1 ), at( b, 1 ) ), Math.min( at( a, 2 ), at( b, 2 ) )],
                hi : [Math.max( at( a, 0 ), at( b, 0 ) ), Math.max( at( a, 1 ), at( b, 1 ) ), Math.max( at( a, 2 ), at( b, 2 ) )] } );
            a = b;
        }
        this.size = chords.length;
        this.root = chords.length > 0 ? SegmentIndex.build( chords ) : null;
    }

    /**
     * The chords whose box, grown by `r` on every side (touching counts), holds `p`, in increasing order of their
     * index. Every chord that comes within `r` of `p` is among them.
     */
    public near( p : Point, r : number ) : Array<Chord> {
        const out : Array<Chord> = [];
        if (this.root == null) return out;
        const x = at( p, 0 ), y = at( p, 1 ), z = at( p, 2 );
        const holds = (lo : Box, hi : Box) => x >= lo[0] - r && x <= hi[0] + r && y >= lo[1] - r && y <= hi[1] + r && z >= lo[2] - r && z <= hi[2] + r;
        const stack = [this.root];
        for (let k = stack.pop(); k !== undefined; k = stack.pop()) {
            if (!holds( k.lo, k.hi )) continue;
            if (k.children != null) stack.push( ...k.children );
            else for (const c of k.chords) if (holds( c.lo, c.hi )) out.push( { index : c.index, a : c.a, b : c.b } );
        }
        return out.sort( (c, d) => c.index - d.index );
    }

    // the node over `chords`: its box is the exact union of theirs, so a node's test never drops a chord its leaf test
    // would keep (both grow the boxes by r the same way)
    private static build( chords : Array<Boxed> ) : TreeNode {
        const lo : Box = [Infinity, Infinity, Infinity], hi : Box = [-Infinity, -Infinity, -Infinity];
        for (const c of chords) for (const a of [0, 1, 2] as const) { lo[a] = Math.min( lo[a], c.lo[a] ); hi[a] = Math.max( hi[a], c.hi[a] ); }
        if (chords.length <= LEAF_SIZE) return { lo, hi, children : null, chords : chords };
        let axis : 0 | 1 | 2 = 0;
        for (const a of [1, 2] as const) if (hi[a] - lo[a] > hi[axis] - lo[axis]) axis = a;
        const centre = (c : Boxed) => c.lo[axis] + c.hi[axis];
        // sorted by centre, ties by index, so the tree is the same on every engine
        const sorted = chords.slice().sort( (c, d) => centre( c ) - centre( d ) || c.index - d.index );
        const m = sorted.length >> 1;
        return { lo, hi, children : [SegmentIndex.build( sorted.slice( 0, m ) ), SegmentIndex.build( sorted.slice( m ) )], chords : [] };
    }
}
