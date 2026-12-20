// What the editor gives the Rays adapter (#650, slice 2): the part on display as the ray caster draws it, planned on the
// page from the document the exact result was built from (`Graph.previewTree`, `RayPlans.plan`: no solid is built and no
// Boolean is run), or why the rays cannot draw it, in words, while the mesh stands in.
import { Graph, RayPlans } from "../src/index.js";
import type { GraphDocument } from "../src/index.js";
import type { RayData } from "@nurbs-ts/draw-three";

// the graph the plans are read with (its own cache, apart from the worker's model)
const graph = new Graph();

// the words the Rays adapter gives for the shelf, which the rays do not draw yet
const RAYS_NO_SHELF = "the rays do not draw the shelf yet";

/**
 * The part to draw by rays: the plan of the output `output` of `doc` (the document an exact result was built from), or
 * why there is none.
 *
 * @param doc the document, as it was sent to the engine
 * @param output the output drawn (undefined for the document's own)
 * @param maxVectors how many vec4 of uniforms the plan may take (the Rays adapter's `maxVectors()`)
 */
export function raysPart( doc : GraphDocument, output : string | undefined, maxVectors : number ) : RayData | { unsupported : string } {
    let tree;
    try { tree = graph.previewTree( doc, { output } ); }
    catch (e) { return { unsupported : `the part could not be read for the rays (${e instanceof Error ? e.message : String( e )})` }; }
    const plan = RayPlans.plan( tree, { maxVectors } );
    if (plan.unsupported == null) return plan;
    return { unsupported : plan.feature != null ? notDrawn( doc, plan.feature, plan.unsupported ) : plan.unsupported };
}

// the words for a kind of node or feature, by the last part of its type ("profile/extrude": "extrude")
const NOUNS : { [kind : string] : string } = { extrude : "extrusion", revolve : "revolution", sweep : "sweep", pipe : "tube", round : "rounding",
    fillet : "fillet", chamfer : "chamfer", shell : "shell", lattice : "lattice", "from-solid" : "mesh" };

// Why the rays do not draw a feature, in the words of the View menu, from the node's type in the document (the kernel's
// reason speaks of the GPU preview, #497): 'the extrusion "plate" is not drawn by rays yet'. For a feature inside a
// component (not a node of the document), its kind is read from the kernel's words ('a revolve has …', 'the primitive
// "torus" has …'); a part with too many operands keeps the kernel's count.
function notDrawn( doc : GraphDocument, feature : string, reason : string ) : string {
    const many = /more than (\d+) operands/.exec( reason );
    if (many != null) return `the part has more than ${many[1] ?? ""} operands, too many for the rays`;
    const type = Object.prototype.hasOwnProperty.call( doc.nodes, feature ) ? doc.nodes[feature]?.type : undefined;
    const kind = type != null ? type.slice( type.lastIndexOf( "/" ) + 1 ) : /^the primitive "([^"]+)"/.exec( reason )?.[1] ?? /^an? (\S+)/.exec( reason )?.[1] ?? null;
    if (kind == null) return `"${feature}" is not drawn by rays yet`;
    return `the ${NOUNS[kind] ?? kind} "${feature}" is not drawn by rays yet`;
}

/** The document an exact result was built from, as the editor sent it (its JSON text), and the output drawn. */
export interface RaysRecord { doc : string; output : string | undefined }

/** What `RaysFeed` tells: the Rays adapter's `show`, `activate` and `maxVectors`. */
export interface RaysTarget {
    show( part : RayData | { unsupported : string } ) : void;
    activate( on : boolean ) : void;
    maxVectors() : number | null;
}

/**
 * What the editor gives the Rays adapter (#650): the part the mesh shows, that is the last exact result of the one solid
 * that built, planned from the document that result was built from, whenever Rays is the view chosen; on the shelf, why
 * the rays do not draw it. The record of that result is kept when it arrives, so that Rays chosen later (after a failed
 * edit, or after the shelf sent more requests than the editor keeps records of) draws the part the mesh shows, never an
 * older plan or the document as it is now. While the device's uniform limit is unknown (a lost context) nothing is
 * planned; `retry` plans once it is known again.
 */
export class RaysFeed {
    // the last result of the one solid that built (the part the mesh shows), with the document it was built from
    private kept : { seq : number, record : RaysRecord } | null = null;
    // the seq of the result last given to the adapter (-1: none since Rays was chosen, or since the shelf)
    private planned = -1;
    private on = false;
    private shelf = false;

    /**
     * @param rays the Rays adapter
     * @param plan the planner (`raysPart`)
     */
    constructor( private readonly rays : RaysTarget, private readonly plan : typeof raysPart = raysPart ) {}

    /**
     * A result arrived (or is shown again): a result of the one solid that built is kept, with the record of its request,
     * read now (the editor keeps only the last requests' records). A failed result, or the shelf's, keeps the part before,
     * as the mesh does.
     *
     * @param result the result's seq, whether it built and whether it is the shelf's (null: none yet)
     * @param record the document its request was built from (called once, when the result is first kept)
     */
    result( result : { seq : number, ok : boolean, shelf : boolean } | null, record : () => RaysRecord ) : void {
        if (result == null || !result.ok || result.shelf || this.kept?.seq == result.seq) return;
        this.kept = { seq : result.seq, record : record() };
    }

    /**
     * The view chosen and whether the shelf is shown: the adapter is given the part to draw, then made active (so that
     * it never shows again a part it drew before the one the mesh shows).
     *
     * @param on whether Rays is the view chosen
     * @param shelf whether the shelf is shown
     */
    update( on : boolean, shelf : boolean ) : void {
        this.on = on;
        this.shelf = shelf;
        if (!on) { this.planned = -1; this.rays.activate( false ); return; }
        if (shelf) { this.planned = -1; this.rays.show( { unsupported : RAYS_NO_SHELF } ); this.rays.activate( true ); return; }
        const k = this.kept;
        if (k != null && k.seq != this.planned) {
            // (null: the rays are never drawn here, or the device's limit is unknown just now; nothing is planned)
            const max = this.rays.maxVectors();
            if (max != null) {
                this.planned = k.seq;
                this.rays.show( this.plan( JSON.parse( k.record.doc ) as GraphDocument, k.record.output, max ) );
            }
        }
        this.rays.activate( true );
    }

    /** Plans the part shown if it is not yet (the adapter's state changed: a context restored), under Rays off the shelf. */
    retry() : void {
        if (this.on && !this.shelf) this.update( true, false );
    }
}
