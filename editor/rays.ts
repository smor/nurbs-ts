// What the editor gives the Rays adapter (#650, slice 2): the part on display as the ray caster draws it, planned on the
// page from the preview tree of the document the exact result was built from (`RayPlans.plan`: no solid is built and no
// Boolean is run), or why the rays cannot draw it, in words, while the mesh stands in. The tree comes from the preview
// engine (editor/previewTrees.ts, slice 4): the page's thread solves no sketch. While a value is dragged, the rays draw each
// value's tree as it comes (slice 4), and the exact result takes over once it is built.
import { RayPlans } from "../src/index.js";
import type { GraphDocument } from "../src/index.js";
import type { DrawLook, RayBox, RayData } from "@nurbs-ts/draw-three";
import type { TreeAnswer, TreeSource } from "./previewTrees.js";

// the words the Rays adapter gives for the shelf, which the rays do not draw yet
const RAYS_NO_SHELF = "the rays do not draw the shelf yet";
/**
 * The volume's grids, n by n rays (`RayView.volume`): 160 while a value is dragged (25,600 rays, measured with each value
 * drawn), 480 once the exact result is drawn (230,400 rays: the wall bracket within 0.002 %, the EIA2 krater within 0.011 %
 * of its exact volume on SwiftShader, test/testRayDraw.cjs).
 */
export const VOLUME_GRID_MOVING = 160, VOLUME_GRID = 480;

/** The part's volume by rays, as `RaysFeed` reports it: in mm³, and whether it is a dragged value's (else the exact result's). */
export interface RaysMeasure { volume : number; dragging : boolean }

/**
 * The readout's line for the volume by rays, or null for none: a dragged value's, approximate, before the exact build; the
 * exact result's, with its gap to the exact volume (the kernel's, from the part's faces) in per cent.
 *
 * @param m the volume by rays (null: none measured)
 * @param exact the exact result's volume in mm³ (null: none)
 */
export function raysVolumeLine( m : RaysMeasure | null, exact : number | null ) : string | null {
    if (m == null) return null;
    const cm3 = ( v : number ) => `${(v / 1000).toFixed( 2 )} cm³`;
    if (m.dragging) return `By rays: ≈ ${cm3( m.volume )} at these values; the verdict, the exact volume and the STL follow on release.`;
    if (exact == null || !(exact > 0)) return `By rays: ${cm3( m.volume )}.`;
    const gap = (m.volume - exact) / exact * 100;
    return `By rays: ${cm3( m.volume )}, ${gap >= 0 ? "+" : "−"}${Math.abs( gap ).toFixed( 2 )} % from the exact volume.`;
}

/**
 * The part to draw by rays: the plan of a preview tree of `doc` (the document it was asked for), or why there is none.
 *
 * @param answer the preview engine's answer: the tree, or why the document could not be read
 * @param doc the document the tree is of (its nodes name the feature a refusal speaks of)
 * @param maxVectors how many vec4 of uniforms the plan may take (the Rays adapter's `maxVectors()`)
 */
export function raysPart( answer : TreeAnswer, doc : GraphDocument, maxVectors : number ) : RayData | { unsupported : string } {
    if ("error" in answer) return { unsupported : `the part could not be read for the rays (${answer.error})` };
    const plan = RayPlans.plan( answer.tree, { maxVectors } );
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

/** What an exact result wears (#650, slice 5): the scene's looks and the built part's box, as the mesh view draws them. */
export interface RaysDress { looks : ReadonlyArray<DrawLook> | null; box : RayBox | null }

/** What `RaysFeed` tells: the Rays adapter's `show`, `looks`, `activate`, `maxVectors`, `moving` and `volume`. */
export interface RaysTarget {
    show( part : RayData | { unsupported : string } ) : void;
    /** The looks the part wears and the built part's box (`RayView.looks`); kept for a dragged value's part. */
    looks?( looks : ReadonlyArray<DrawLook> | null, box : RayBox | null ) : void;
    activate( on : boolean ) : void;
    maxVectors() : number | null;
    moving( on : boolean ) : void;
    volume( n : number ) : Promise<{ volume : number } | null>;
}

/**
 * What the editor gives the Rays adapter (#650): the part the mesh shows, that is the last exact result of the one solid
 * that built, planned from the document that result was built from, whenever Rays is the view chosen; on the shelf, why
 * the rays do not draw it; while a value is dragged, the part at each value. The record of an exact result is kept when it
 * arrives, so that Rays chosen later (after a failed edit, or after the shelf sent more requests than the editor keeps
 * records of) draws the part the mesh shows, never an older plan or the document as it is now. Trees come from the preview
 * engine, so a plan arrives later than its result: until it does, the adapter is kept inactive (the mesh, which shows that
 * result, stands in), never showing a part older than the mesh's. While the device's uniform limit is unknown (a lost
 * context) nothing is planned; `retry` plans once it is known again.
 */
export class RaysFeed {
    // the last result of the one solid that built (the part the mesh shows), with the document it was built from
    private kept : { seq : number, record : RaysRecord } | null = null;
    // the seq of the result last given to the adapter (-1: none since Rays was chosen, the shelf, or a drag), and of the
    // one whose tree is being asked (-1: none)
    private shown = -1;
    private asking = -1;
    private on = false;
    private shelf = false;
    // a drag: whether a gesture is on, the number of its latest value, and whether its last value waits for its exact
    // result (from the release to `settle`)
    private dragging = false;
    private dragged = 0;
    private released = false;
    // whether the adapter shows a drag's part (kept on screen while the exact result's tree is asked: the same values)
    private dragShown = false;
    // the volumes asked of the adapter (a later one makes an earlier one's answer stale)
    private measures = 0;
    // what the latest exact result wears (its looks arrive with its scene, which may come after the result), by its seq
    private dressing : { seq : number, dress : RaysDress } | null = null;

    /**
     * @param rays the Rays adapter
     * @param trees where the exact results' trees come from (the preview engine)
     * @param dragTrees where the drag's trees come from (another channel of it, so that a drag's newer values never stand
     *   in for an exact result's tree)
     * @param onVolume told the volume by rays of each part drawn (`VOLUME_GRID` for an exact result, `VOLUME_GRID_MOVING`
     *   for a dragged value), and null when no part is drawn by rays or none could be measured
     */
    constructor( private readonly rays : RaysTarget, private readonly trees : TreeSource, private readonly dragTrees : TreeSource = trees,
        private readonly onVolume : ( m : RaysMeasure | null ) => void = () => {} ) {}

    // the volume of the part just shown, told once measured unless another was asked meanwhile
    private measure( part : RayData | { unsupported : string }, dragging : boolean ) : void {
        const n = ++this.measures;
        if ("unsupported" in part) { this.onVolume( null ); return; }
        void this.rays.volume( dragging ? VOLUME_GRID_MOVING : VOLUME_GRID ).then( v => {
            if (n == this.measures) this.onVolume( v == null ? null : { volume : v.volume, dragging } );
        }, () => { if (n == this.measures) this.onVolume( null ); } );
    }
    // no volume by rays (the mesh shows, or the shelf)
    private unmeasured() : void { this.measures++; this.onVolume( null ); }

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
     * it never shows again a part it drew before the one the mesh shows). While a drag (or its wait for the exact result)
     * goes on, the drag's part stays.
     *
     * @param on whether Rays is the view chosen
     * @param shelf whether the shelf is shown
     */
    update( on : boolean, shelf : boolean ) : void {
        this.on = on;
        this.shelf = shelf;
        if (!on) { this.shown = -1; this.asking = -1; this.dragShown = false; this.rays.activate( false ); this.unmeasured(); return; }
        if (shelf) { this.shown = -1; this.asking = -1; this.dragShown = false; this.rays.show( { unsupported : RAYS_NO_SHELF } ); this.rays.activate( true ); this.unmeasured(); return; }
        if (this.dragging || this.released) { this.rays.activate( true ); return; }
        const k = this.kept;
        if (k == null || k.seq == this.shown) { this.rays.activate( true ); return; }
        if (this.asking == k.seq) return;
        // (null: the rays are never drawn here, or the device's limit is unknown just now; nothing is planned)
        if (this.rays.maxVectors() == null) { this.rays.activate( true ); return; }
        // the mesh shows this result until its plan comes (or the drag's last part, which is drawn at its values)
        if (!this.dragShown) this.rays.activate( false );
        this.asking = k.seq;
        const doc = JSON.parse( k.record.doc ) as GraphDocument, seq = k.seq;
        void this.trees( doc, k.record.output ).then( a => {
            if (this.asking != seq) return;
            this.asking = -1;
            if (a == null || !this.on || this.shelf || this.dragging || this.released || this.kept?.seq != seq) return;
            const max = this.rays.maxVectors();
            if (max == null) { this.rays.activate( true ); return; }
            this.shown = seq;
            this.dragShown = false;
            const part = raysPart( a, doc, max );
            this.rays.moving( false );
            // (its looks first: a program is compiled for the looks it draws, so the plan comes to it with them)
            const d = this.dressing?.seq == seq ? this.dressing.dress : null;
            this.rays.looks?.( d?.looks ?? null, d?.box ?? null );
            this.rays.show( part );
            this.rays.activate( true );
            this.measure( part, false );
        } );
    }

    /**
     * What a result wears, as the mesh view draws it (its scene's looks, the built part's box): given to the adapter with
     * that result's part, and at once when that part is the one drawn. A dragged value's part keeps the looks of the last
     * result drawn, its box moved with the part (`RayView.looks`).
     *
     * @param seq the result's seq
     * @param dress its looks and box
     */
    dress( seq : number, dress : RaysDress ) : void {
        this.dressing = { seq, dress };
        if (this.shown == seq) this.rays.looks?.( dress.looks, dress.box );
    }

    /** Plans the part shown if it is not yet (the adapter's state changed: a context restored), under Rays off the shelf. */
    retry() : void {
        if (this.on && !this.shelf) this.update( true, false );
    }

    /**
     * A gesture began (`on`) or ended: while it lasts, `drag` draws each value; after it, the last value's part stays until
     * the next exact result is kept.
     */
    gesture( on : boolean ) : void {
        if (on) { this.dragging = true; this.released = false; if (this.drawsDrag()) this.rays.moving( true ); return; }
        if (!this.dragging) return;
        this.dragging = false;
        this.released = true;
    }

    /** Whether the rays draw the drag now: Rays chosen, off the shelf, the device's limit known. */
    drawsDrag() : boolean {
        return this.on && !this.shelf && this.rays.maxVectors() != null;
    }

    /**
     * A value of the gesture: the document as it is now is planned from its tree and drawn, unless a later value's tree came
     * first (an older value is never drawn over a newer one).
     *
     * @param doc the document at this value
     * @param output the output drawn (undefined for the document's own)
     */
    drag( doc : GraphDocument, output : string | undefined ) : void {
        if (!this.dragging || !this.drawsDrag()) return;
        const n = ++this.dragged;
        void this.dragTrees( doc, output ).then( a => {
            if (a == null || n != this.dragged || !(this.dragging || this.released) || !this.drawsDrag()) return;
            const max = this.rays.maxVectors();
            if (max == null) return;
            this.shown = -1;
            this.asking = -1;
            this.dragShown = true;
            const part = raysPart( a, doc, max );
            this.rays.show( part );
            this.rays.activate( true );
            this.measure( part, true );
        } );
    }

    /**
     * The exact result of the released values arrived (or none will: a gesture that changed nothing): it takes over, at the
     * next `update` (the editor's, once the result is kept), or now with `now`.
     */
    settle( now = false ) : void {
        if (this.dragging) return;
        this.released = false;
        this.rays.moving( false );
        if (now && this.on) this.update( true, this.shelf );
    }
}
