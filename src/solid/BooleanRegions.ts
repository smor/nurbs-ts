import { FaceTessellation } from "./Brep.js";

/** A region of a face of an operand: triangles of the face's tessellation connected without crossing a cut. */
export interface RegionNode {
    solid : number;
    face : number;
    // indices of triangles in the face's tessellation
    triangles : Array<number>;
}

/**
 * Two regions of one solid that share edges of the welded mesh, and what those edges are:
 * - "own": an edge of the solid itself (between two of its faces), along which no seam with another solid runs. The
 *   two regions lie on the same side of every other solid.
 * - "seam": a seam with solid `other`, inside one face. The two regions lie on opposite sides of `other`, and on the
 *   same side of every other solid.
 * - "mixed": both at once (a seam with another solid running along an own edge, or a cut whose solid is not known,
 *   such as a blend's runout): no rule is drawn from it.
 */
export interface RegionLink {
    a : number;
    b : number;
    kind : "own" | "seam" | "mixed";
    // the solid across the seam (kind "seam"), -1 otherwise
    other : number;
    // how many welded mesh edges the two regions share
    edges : number;
}

/** A face's tessellation and its regions, with what each cut tag of the face stands for. */
export interface RegionFace {
    solid : number;
    face : number;
    /** The face's tessellation, with its cuts. */
    t : FaceTessellation;
    /** Its edges, as `BrepBoolean.regions` read them. */
    edges : LocalEdges;
    /** Its regions, as `BrepBoolean.regions` gave them: lists of triangles of `t`. */
    regions : Array<Array<number>>;
}

/** A rule a classification breaks: across `link`, the two regions' sides of `solid` disagree with its kind. */
export interface RegionConflict {
    link : number;
    solid : number;
}

// the failure of item(), apart so that item() stays small enough to be inlined where it is read
function missing( i : number, n : number ) : never {
    throw new RangeError( `RegionGraph: no element ${ String( i ) } in ${ String( n ) }` );
}

/** a[i], which the caller knows is there (an index the tessellation or the graph gave): a named failure if it is not. */
function item<T>( a : readonly T[], i : number ) : T {
    const v = a[i];
    return v === undefined ? missing( i, a.length ) : v;
}

// the same, for the Int32Arrays of localEdges and RegionGraph.build: a reader of its own, so that each read sees one
// kind of array (item's reads, shared by every kind, were megamorphic and made the graph cost 50% more)
function i32<T>( a : ArrayLike<T>, i : number ) : T {
    const v = a[i];
    return v === undefined ? missing( i, a.length ) : v;
}

/**
 * The local edges of a face's triangles (local points i < j), each with the triangles on it in increasing order. Built
 * once per face by a counting sort of the triangles' edges by their lower point (O(triangles), no map: a point's
 * bucket holds a handful of edges), and read by both `BrepBoolean.regions` and `RegionGraph.build`.
 */
export class LocalEdges {

    // per point i, its edges' slots [first[i], first[i + 1]), sorted by upper point, triangles in increasing order
    private readonly first : Int32Array;
    private readonly upper : Int32Array;
    private readonly triOf : Int32Array;

    /** The edges of `triangles`, whose points are below `n`. */
    public constructor( triangles : Array<Array<number>>, n : number ) {
        const E = 3 * triangles.length, first = new Int32Array( n + 1 ), upper = new Int32Array( E ), triOf = new Int32Array( E );
        for (const tri of triangles) for (let e = 0; e < 3; e++) {
            const lo = Math.min( item( tri, e ), item( tri, (e + 1) % 3 ) ) + 1;
            first[lo] = i32( first, lo ) + 1;
        }
        for (let v = 0; v < n; v++) first[v + 1] = i32( first, v + 1 ) + i32( first, v );
        const fill = first.slice( 0, n );
        triangles.forEach( (tri, k) => { for (let e = 0; e < 3; e++) {
            const i = item( tri, e ), j = item( tri, (e + 1) % 3 ), lo = Math.min( i, j ), slot = i32( fill, lo );
            upper[slot] = Math.max( i, j ); triOf[slot] = k; fill[lo] = slot + 1;
        } } );
        // within a bucket, entries are in triangle order: a stable insertion sort by upper point keeps it per edge
        for (let i = 0; i < n; i++) {
            const start = i32( first, i ), end = i32( first, i + 1 );
            for (let x = start + 1; x < end; x++) {
                const u = i32( upper, x ), t = i32( triOf, x );
                let y = x - 1;
                for (; y >= start && i32( upper, y ) > u; y--) { upper[y + 1] = i32( upper, y ); triOf[y + 1] = i32( triOf, y ); }
                upper[y + 1] = u; triOf[y + 1] = t;
            }
        }
        this.first = first; this.upper = upper; this.triOf = triOf;
    }

    /**
     * Calls `visit(i, j, on)` for each edge that may border a region: one not shared by exactly two triangles, or one
     * in `cut` (local edges i < j as i·n + j, n the number of points). An edge two triangles share and no cut runs along
     * joins them into one region, and in a closed welded mesh no other triangle has it: it borders nothing.
     */
    public forEachBorder( cut : Set<number>, visit : (i : number, j : number, on : Array<number>) => void ) : void {
        const on : Array<number> = [], n = this.first.length - 1;
        for (let i = 0; i < n; i++) {
            const end = i32( this.first, i + 1 );
            for (let x = i32( this.first, i ); x < end;) {
                const j = i32( this.upper, x );
                let y = x + 1;
                while (y < end && i32( this.upper, y ) == j) y++;
                if (y - x != 2 || (cut.size > 0 && cut.has( i * n + j ))) {
                    on.length = 0;
                    for (let z = x; z < y; z++) on.push( i32( this.triOf, z ) );
                    visit( i, j, on );
                }
                x = y;
            }
        }
    }

    /** Calls `visit(i, j, on)` for each edge, with its triangles in `on`, an array reused for the next edge. */
    public forEach( visit : (i : number, j : number, on : Array<number>) => void ) : void {
        const on : Array<number> = [], n = this.first.length - 1;
        for (let i = 0; i < n; i++) {
            const end = i32( this.first, i + 1 );
            for (let x = i32( this.first, i ); x < end;) {
                const j = i32( this.upper, x );
                on.length = 0;
                for (; x < end && i32( this.upper, x ) == j; x++) on.push( i32( this.triOf, x ) );
                visit( i, j, on );
            }
        }
    }
}

/**
 * The graph of the regions of all faces of all operands of a Boolean, and the rule that ties their sides together
 * (#250, stage 3 of the rebuild).
 *
 * The side of a region with respect to another solid is not an independent fact: two regions of a solid that meet at
 * an own edge of it lie on the same side of every other solid, and two that meet at a seam with solid j lie on
 * opposite sides of j and on the same side of the others. Boundary evaluation (Requicha and Voelcker, "Boolean
 * operations in solid modeling: boundary evaluation and merging algorithms", Proc. IEEE 73(1), 1985) classifies
 * regions; the rule is what lets a classification decided exactly at a seam be carried to the regions with no seam
 * (Hoffmann, "Geometric and Solid Modeling: An Introduction", Morgan Kaufmann, 1989, chapter 4, neighbourhood
 * classification). Links are drawn only where the welded mesh shares an edge, so the graph follows the mesh's own
 * connectivity, and a link the tessellation got wrong shows as a conflict rather than as a silent flip.
 */
export class RegionGraph {

    /** The regions, face by face in the order `build` was given them, each face's in the order of its `regions`. */
    public nodes : Array<RegionNode> = [];
    /** The links between regions, at most one per pair of regions and kind. */
    public links : Array<RegionLink> = [];

    /**
     * The graph of the regions of `faces`. `seamOther(solid, tag)` gives, for a cut edge of a face of `solid` with
     * that tag, the solid on the other side of the seam, or -1 when the cut is not a seam with one other solid (an
     * own edge rounded, a blend's runout, an untagged cut along a side).
     */
    public static build( faces : Array<RegionFace>, seamOther : (solid : number, tag : number) => number ) : RegionGraph {
        const g = new RegionGraph();
        // edges as numbers: a < b, a·m + b, with m above every id (exact while m² stays below 2^53)
        let m = 1;
        for (const F of faces) for (const id of F.t.ids) m = Math.max( m, id + 1 );
        const key = (a : number, b : number, n : number) => a < b ? a * n + b : b * n + a;
        // each welded edge: the regions that have a triangle on it, with what the edge is in their face
        const at = new Map<number, Array<{ node : number, cut : number | null }>>();
        for (const F of faces) {
            const t = F.t, T = t.triangles.length;
            // the face's cut edges by welded ids, with their tags
            const cutTag = new Map<number, number>();
            t.cutEdges.forEach( (e, k) => cutTag.set( key( item( t.ids, e[0] ), item( t.ids, e[1] ), m ), item( t.cutTags, k ) ) );
            const regionOf = new Int32Array( T ).fill( -1 );
            for (const reg of F.regions) {
                const node = g.nodes.length;
                g.nodes.push( { solid : F.solid, face : F.face, triangles : reg } );
                for (const k of reg) regionOf[k] = node;
            }
            const cutLocal = new Set<number>();
            for (const e of t.cutEdges) cutLocal.add( key( e[0], e[1], t.uv.length ) );
            F.edges.forEachBorder( cutLocal, (i, j, on) => {
                const a = item( t.ids, i ), b = item( t.ids, j );
                const kk = key( a, b, m ), tag = cutTag.size > 0 ? cutTag.get( kk ) : undefined;
                // (only the face's boundary, its sides and the edges it shares with other faces, and its cuts can link
                // two regions; forEachBorder skips the rest)
                if (a == b) return;
                let list = at.get( kk );
                if (list == null) { list = []; at.set( kk, list ); }
                for (const k of on) {
                    const node = i32( regionOf, k );
                    if (node >= 0 && !list.some( v => v.node == node )) list.push( { node : node, cut : tag ?? null } );
                }
            } );
        }
        // the links, one per pair of regions of one solid, summed over their shared edges
        const linkOf = new Map<string, number>();
        for (const list of at.values()) {
            for (const [x, u] of list.entries()) for (const v of list.slice( x + 1 )) {
                const A = item( g.nodes, u.node ), B = item( g.nodes, v.node );
                if (u.node == v.node || A.solid != B.solid) continue;
                let kind : RegionLink["kind"], other = -1;
                if (A.face == B.face) {
                    // two regions of one face meet only across a cut of it
                    const o = u.cut != null ? seamOther( A.solid, u.cut ) : -1;
                    if (o >= 0 && o != A.solid) { kind = "seam"; other = o; } else kind = "mixed";
                } else kind = u.cut == null && v.cut == null ? "own" : "mixed";
                const lk = `${ String( Math.min( u.node, v.node ) ) }:${ String( Math.max( u.node, v.node ) ) }:${ kind }:${ String( other ) }`;
                const l = linkOf.get( lk );
                if (l != null) { item( g.links, l ).edges++; continue; }
                linkOf.set( lk, g.links.length );
                g.links.push( { a : Math.min( u.node, v.node ), b : Math.max( u.node, v.node ), kind : kind, other : other, edges : 1 } );
            }
        }
        return g;
    }

    /**
     * The links whose rule a classification breaks. `inside(node)` gives a region's side of each solid (true: inside),
     * or null where the region was not classified (it is checked against nothing). Mixed links carry no rule.
     */
    public conflicts( inside : (node : number) => Array<boolean> | null, solids : number ) : Array<RegionConflict> {
        const out : Array<RegionConflict> = [];
        this.links.forEach( (l, k) => {
            if (l.kind == "mixed") return;
            const a = inside( l.a ), b = inside( l.b );
            if (a == null || b == null) return;
            const own = item( this.nodes, l.a ).solid;
            for (let j = 0; j < solids; j++) {
                if (j == own) continue;
                const flips = l.kind == "seam" && l.other == j;
                if ((a[j] != b[j]) != flips) out.push( { link : k, solid : j } );
            }
        } );
        return out;
    }
}
