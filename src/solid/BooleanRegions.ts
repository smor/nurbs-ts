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
    t : FaceTessellation;
    regions : Array<Array<number>>;
}

/** A rule a classification breaks: across `link`, the two regions' sides of `solid` disagree with its kind. */
export interface RegionConflict {
    link : number;
    solid : number;
}

/** a[i], which the caller knows is there (an index the tessellation or the graph gave): a named failure if it is not. */
function item<T>( a : readonly T[], i : number ) : T {
    const v = a[i];
    if (v === undefined) throw new RangeError( `RegionGraph: no element ${ String( i ) } in ${ String( a.length ) }` );
    return v;
}

// The graph of the regions of all faces of all operands of a Boolean, and the rule that ties their sides together
// (#250, stage 3 of the rebuild).
//
// The side of a region with respect to another solid is not an independent fact: two regions of a solid that meet at
// an own edge of it lie on the same side of every other solid, and two that meet at a seam with solid j lie on
// opposite sides of j and on the same side of the others. Boundary evaluation (Requicha and Voelcker, "Boolean
// operations in solid modeling: boundary evaluation and merging algorithms", Proc. IEEE 73(1), 1985) classifies
// regions; the rule is what lets a classification decided exactly at a seam be carried to the regions with no seam
// (Hoffmann, "Geometric and Solid Modeling: An Introduction", Morgan Kaufmann, 1989, section 4.2, neighbourhood
// classification). Links are drawn only where the welded mesh shares an edge, so the graph follows the mesh's own
// connectivity, and a link the tessellation got wrong shows as a conflict rather than as a silent flip.
export class RegionGraph {

    public nodes : Array<RegionNode> = [];
    public links : Array<RegionLink> = [];

    /**
     * The graph of the regions of `faces`. `seamOther(solid, tag)` gives, for a cut edge of a face of `solid` with
     * that tag, the solid on the other side of the seam, or -1 when the cut is not a seam with one other solid (an
     * own edge rounded, a blend's runout, an untagged cut along a side).
     */
    public static build( faces : Array<RegionFace>, seamOther : (solid : number, tag : number) => number ) : RegionGraph {
        const g = new RegionGraph();
        // each welded edge (a < b): the regions that have a triangle on it, with what the edge is in their face
        const at = new Map<string, Array<{ node : number, cut : number | null }>>();
        const key = (a : number, b : number) => a < b ? `${ String( a ) },${ String( b ) }` : `${ String( b ) },${ String( a ) }`;
        for (const F of faces) {
            const t = F.t;
            // the face's cut edges by welded ids, with their tags
            const cutTag = new Map<string, number>();
            t.cutEdges.forEach( (e, k) => cutTag.set( key( item( t.ids, e[0] ), item( t.ids, e[1] ) ), item( t.cutTags, k ) ) );
            for (const reg of F.regions) {
                const node = g.nodes.length;
                g.nodes.push( { solid : F.solid, face : F.face, triangles : reg } );
                const seen = new Set<string>();
                for (const k of reg) {
                    const tri = item( t.triangles, k );
                    for (let e = 0; e < 3; e++) {
                        const a = item( t.ids, item( tri, e ) ), b = item( t.ids, item( tri, (e + 1) % 3 ) );
                        if (a == b) continue;
                        const kk = key( a, b );
                        if (seen.has( kk )) continue;
                        seen.add( kk );
                        const tag = cutTag.get( kk );
                        let list = at.get( kk );
                        if (list == null) { list = []; at.set( kk, list ); }
                        list.push( { node : node, cut : tag ?? null } );
                    }
                }
            }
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
