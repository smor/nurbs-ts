// What the editor gives the Rays adapter (#650, slice 2): the part on display as the ray caster draws it, planned on the
// page from the preview tree of the document the exact result was built from (`RayPlans.plan`: no solid is built and no
// Boolean is run), or why the rays cannot draw it, in words, while the mesh stands in. The tree comes from the preview
// engine (editor/previewTrees.ts, slice 4): the page's thread solves no sketch. While a value is dragged, the rays draw each
// value's tree as it comes (slice 4), and the exact result takes over once it is built.
import { RayPlans, Shelf } from "../src/index.js";
import type { GraphDocument, ModelPreview, RayBounds } from "../src/index.js";
import type { DrawLook, FrameTime, RayBox, RayData } from "@nurbs-ts/draw-three";
import type { ShelfAnswer, ShelfSource, TreeAnswer, TreeSource } from "./previewTrees.js";
import type { ShelfSpec } from "./shelf.js";
import { pageHidden, pageHides, pageQuiet, pageShown, AUTO_COMPILE_WAIT_MS, AUTO_LIVE_WINDOW_MS, AUTO_NO_ANSWER_MS, AUTO_REST_MARGIN_MS, AUTO_PROBES, AUTO_WARM_TRIES, AutoChooser } from "./auto.js";
// a shelf piece's key: its leaves and its expression, the parts of its tree that make its boxes and its volume
const shelfKey = ( t : ModelPreview ) : string => t.unsupported != null ? `unsupported ${t.unsupported}` : JSON.stringify( [t.leaves, t.form] );
/** The words a piece's card gives when its box meets another's and its volume by rays cannot be told apart. */
export const RAYS_SHARED_ISLAND = "its box meets another piece's: its volume by rays is not told apart";
/** Under Auto, why a part with previewed values beside it is drawn as the mesh (only the mesh drawing draws previews). */
export const AUTO_PREVIEWS = "the previewed values beside the part are drawn with the mesh";
/** The way of drawing the View menu has chosen: by rays, Auto (rays where they are quick enough here), or the mesh. */
export type RaysView = "rays" | "auto" | "mesh";
// the words the Rays adapter gives for the shelf when the editor gives it no source of the shelf's trees
const RAYS_NO_SHELF = "the rays are given no shelf to draw";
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
    /**
     * The looks the part wears and the built part's box (`RayView.looks`); kept for a dragged value's part. On the shelf,
     * every piece's looks, and each leaf's own box (its piece's built box, moved where the shelf puts it).
     */
    looks?( looks : ReadonlyArray<DrawLook> | null, box : RayBox | null, leafBoxes? : ReadonlyArray<RayBox | null> ) : void;
    activate( on : boolean ) : void;
    maxVectors() : number | null;
    moving( on : boolean ) : void;
    /** The volume by n x n rays of the part, or with `box` of what lies in that box (a shelf's piece, its island's box). */
    volume( n : number, box? : RayBox, island? : number ) : Promise<{ volume : number } | null>;
    /** Auto's measures (#650, slice 7; `RaysAdapter`): the part's frame at the drag's ratio, in ms, or why there is none. */
    frameTime?() : Promise<FrameTime>;
    /** When the GPU finished the commands sent so far (`performance.now()`), or null. */
    finished?() : Promise<number | null>;
    /** How many times the GPU dropped the rays' drawing context. */
    losses?() : number;
    /** Why the part's shader did not compile, or null. */
    failure?() : string | null;
    /** Whether the rays are on screen now. */
    drawing?() : boolean;
    /**
     * Whether the rays on screen are drawn by the program kept for the part (`RaysAdapter.keeping`): false while a part's
     * first program draws and its faster one compiles (#650 slice 7b); a drag's values are timed only once it is true.
     */
    keeping?() : boolean;
}

/** What the shelf by rays reads of the editor (#650 slice 6): each piece's looks and built box, as its mesh is dressed. */
export interface RaysShelfHost {
    /** A piece's dress (its scene part's looks, its view mesh's box in its own frame), or null before it is built. */
    dress( output : string ) : RaysDress | null;
    /**
     * Told each piece's volume by rays (mm³, by its output's name) as they are measured, or why a piece has none (its box
     * meets another's, `RAYS_SHARED_ISLAND`); {} when none is drawn by rays.
     */
    onVolumes( volumes : { readonly [output : string] : number | string } ) : void;
    /** Told how long the preview engine took for the shelf's trees, in ms (the bar of XV-23), as each shelf is planned. */
    onTrees?( ms : number ) : void;
}

/** Where a shelf's piece's volume is measured: each island its leaves make up, with its box (`RayView.volume`). */
export type RaysPieceIslands = ReadonlyArray<{ island : number, box : RayBounds }>;

/**
 * The shelf by rays (#650 slice 6, XV-20): every output's tree (`trees`), laid out by `Shelf.layout` on their exact boxes
 * (`RayPlans.box` over each leaf's box, kept by the caller: an edit computes again only the leaves of the pieces it
 * changed) and the document's `view.shelf`, as one tree (`RayPlans.shelf`), planned in islands, past the uniforms in a
 * data texture; or why not.
 *
 * @param trees every output's tree, in the document's order
 * @param spec where the document puts its outputs (null for a grid)
 * @param maxVectors the uniform vectors the device has for a plan
 * @param leafBoxesOf a piece's leaves' exact boxes in its own frame (a cache over `RayPlans.leafBoxes`)
 */
export function raysShelf( trees : { readonly [output : string] : ModelPreview }, spec : ShelfSpec | null, maxVectors : number,
    leafBoxesOf : ( output : string, tree : ModelPreview ) => ReadonlyArray<RayBounds | null> = ( _n, t ) => RayPlans.leafBoxes( t ) )
    : { data : RayData, names : Array<string>, moves : { [output : string] : [number, number, number] }, islands : ReadonlyArray<RaysPieceIslands | null>, boxes : { [output : string] : RayBounds } } | { unsupported : string } {
    const names = Object.keys( trees ), boxes : { [output : string] : RayBounds } = {}, own : { [output : string] : ReadonlyArray<RayBounds | null> } = {};
    for (const n of names) {
        const t = trees[n];
        if (t == null) continue;
        if (t.unsupported != null) return { unsupported : `the piece "${n}" is not drawn by rays (${t.unsupported})` };
        own[n] = leafBoxesOf( n, t );
        const b = RayPlans.box( t, own[n] );
        if (b == null) return { unsupported : `the piece "${n}" has an empty box` };
        boxes[n] = b;
    }
    const L = Shelf.layout( boxes, spec ), moves : { [output : string] : [number, number, number] } = {};
    const placed : Array<RayBounds | null> = [];
    const pieces = Object.keys( boxes ).map( n => {
        const m = L.move[n] ?? [0, 0, 0];
        moves[n] = [m[0], m[1], m[2]];
        for (const b of own[n] ?? []) placed.push( b == null ? null : { min : [b.min[0] + m[0], b.min[1] + m[1], b.min[2] + m[2]], max : [b.max[0] + m[0], b.max[1] + m[1], b.max[2] + m[2]] } );
        return { name : n, tree : trees[n] ?? { unsupported : "no tree", feature : n }, move : moves[n] };
    } );
    const s = RayPlans.shelf( pieces );
    const plan = RayPlans.plan( s.tree, { maxVectors, islands : true, dataTexture : true, leafBoxes : placed } );
    if (plan.unsupported != null) return { unsupported : plan.unsupported };
    const order = pieces.map( p => p.name );
    // each piece's islands (a piece of separate bodies makes several), where its volume is measured, island by island;
    // null when one of them holds another piece too (their boxes meet: that island's rays cross both, so the piece's own
    // volume is not told)
    const islands = order.map( ( _n, k ) => {
        const mine = (plan.islands ?? []).map( ( g, i ) => ({ g, i }) ).filter( ( { g } ) => g.leaves.some( l => s.piece[l] == k ) );
        if (mine.length == 0 || mine.some( ( { g } ) => !g.leaves.every( l => s.piece[l] == k ) )) return null;
        return mine.map( ( { g, i } ) => ({ island : i, box : g.box }) );
    } );
    return { data : { ...plan, pieces : s.piece.map( k => order[k] ?? "" ) }, names : order, moves, islands, boxes };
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
    // the shelf (#650 slice 6): the last shelf result that built, with its document; the seq of the shelf shown and asked;
    // each piece's exact box and volume kept by its tree's text (an edit measures again only the pieces it changed)
    private keptShelf : { seq : number, record : RaysRecord } | null = null;
    private shelfShown = -1;
    private shelfAsking = -1;
    private readonly shelfBoxes = new Map<string, ReadonlyArray<RayBounds | null>>();
    private readonly shelfVolumes = new Map<string, number>();
    private shelfHost : RaysShelfHost | null = null;
    private shelfTrees : ShelfSource | null = null;
    // the pieces drawn now by rays: their order, moves and island boxes, and their trees' texts (to redress and remeasure)
    private shelfDrawn : { names : Array<string>, pieces : ReadonlyArray<string>, moves : { [output : string] : [number, number, number] }, islands : ReadonlyArray<RaysPieceIslands | null>, texts : Array<string>, boxes : { [output : string] : RayBounds } } | null = null;
    // Auto (#650 slice 7): the view chosen, whether previewed values are drawn beside the part, the chooser; the key of the
    // part shown (its plan's program key; the shelf's prefixed), whether it is shown as the mesh by Auto's verdict, the
    // exact box of the part shown (the looks' box when its result came with no view mesh); each output's last plan's key
    // (null: the rays do not draw it), and the shelf's; the keys being probed, the losses seen, a drag's sample in flight
    private view : RaysView = "mesh";
    private previews = false;
    // whether the previews' note is what the adapter shows (each show calls the adapter's onChange, which retries this
    // feed: shown again at each retry, the note would loop for ever)
    private previewsShown = false;
    // the part on trial whose program has compiled for longer than AUTO_COMPILE_WAIT_MS: a view mesh is asked for it
    private waited : string | null = null;
    // the parts on trial whose page was never quiet within AUTO_QUIET_WAIT_MS: not judged, the menu says so
    private readonly busy = new Set<string>();
    // each part's probe round, kept to probe it again once its page is quiet and its program drawn (B2)
    private readonly rounds = new Map<string, () => Promise<boolean>>();
    // the parts whose rays have drawn a picture: the shelf's compile wait asks no view mesh for them again
    private readonly drawnKeys = new Set<string>();
    // the last live value's input (a slider whose rebuilds are quick): its result's rays picture is timed for Auto
    private liveAt = -Infinity;
    // the number of the drag a real latency is taken in (`AutoChooser.sample`): each held gesture, and each run of live
    // values, the next after a pause of AUTO_LIVE_WINDOW_MS
    private dragNo = 0;
    private readonly chooser : AutoChooser;
    private shownKey : string | null = null;
    private shownAsMesh = false;
    private exactBox : RayBox | null = null;
    private readonly lastPlans = new Map<string, string | null>();
    private lastShelf : string | null | undefined = undefined;
    private readonly probing = new Set<string>();
    private lossesSeen = 0;
    private sampling = false;
    private judgedListener : () => void = () => {};

    /**
     * @param rays the Rays adapter
     * @param trees where the exact results' trees come from (the preview engine)
     * @param dragTrees where the drag's trees come from (another channel of it, so that a drag's newer values never stand
     *   in for an exact result's tree)
     * @param onVolume told the volume by rays of each part drawn (`VOLUME_GRID` for an exact result, `VOLUME_GRID_MOVING`
     *   for a dragged value), and null when no part is drawn by rays or none could be measured
     */
    constructor( private readonly rays : RaysTarget, private readonly trees : TreeSource, private readonly dragTrees : TreeSource = trees,
        private readonly onVolume : ( m : RaysMeasure | null ) => void = () => {}, chooser? : AutoChooser,
        private readonly quiet : ( ready : () => boolean ) => Promise<boolean> = pageQuiet ) {
        this.chooser = chooser ?? new AutoChooser();
    }

    // the part given to the adapter, unless Auto has judged its key "mesh": then why, and the mesh stands in (true: shown)
    private present( part : RayData | { unsupported : string }, key : string | null ) : boolean {
        this.shownKey = key;
        const v = this.view == "auto" && key != null ? this.chooser.verdict( key ) : null;
        this.shownAsMesh = v?.kind == "mesh";
        if (v?.kind == "mesh") { this.rays.show( { unsupported : v.reason } ); return false; }
        this.rays.show( part );
        // (the shelf's program compiles for long, the pottery's 73 pots: the analysis mesh would stand in all that time, so
        // past AUTO_COMPILE_WAIT_MS the view mesh is asked, once, while no ray picture of it was drawn; a single part
        // compiles in under a second and asks none; once the rays draw, the next requests ask none again)
        if (v != null && key != null && this.shelf && this.rays.drawing?.() === false && this.waited != key && !this.drawnKeys.has( key )) setTimeout( () => {
            if (this.view != "auto" || !this.shelf || this.shownKey != key || this.rays.drawing?.() !== false || this.drawnKeys.has( key )) return;
            this.waited = key;
            this.judgedListener();
        }, AUTO_COMPILE_WAIT_MS );
        return true;
    }

    // Auto's verdict on the part shown changed to "mesh" (a probe, a drag, a loss, a shader): the mesh stands in now
    private demoted() : void {
        const key = this.shownKey;
        if (this.view != "auto" || key == null || this.shownAsMesh) return;
        const v = this.chooser.verdict( key );
        if (v.kind != "mesh") return;
        this.shownAsMesh = true;
        this.rays.show( { unsupported : v.reason } );
        if (!this.shelf) this.unmeasured();
    }

    // a part on trial under Auto, timed as a drag draws a value, AUTO_PROBES times or until judged: `round` asks the
    // preview engine for the part's tree at the same values (on the drag's own channel, warm, as a drag asks) and plans it
    // on the page, then the GPU's frame at the drag's ratio is timed (`frameTime`); a latency is their sum. (Measured
    // 2026-12-21 on the vine column: the first exact tree's round trip after the document opened took 28 ms, the drag's
    // warm ones far less: the open's own round trip is not a drag's.) A probe with no frame while the context stays and the
    // shader compiled (the GPU did not finish within RayView's FENCE_WAIT_MS) counts as AUTO_NO_ANSWER_MS, so that a part
    // never stays on trial for ever. A gesture stops the probes: its own values are timed instead
    private async probe( key : string, round : () => Promise<boolean> ) : Promise<void> {
        const time = this.rays.frameTime;
        this.rounds.set( key, round );
        if (time == null || this.probing.has( key )) return;
        this.probing.add( key );
        try {
            // (a hidden page draws nothing worth timing: the trial waits until it is shown)
            await pageShown();
            // (once the page is quiet: probes taken while it opens measure its own work, not the part's, XV-34)
            if (!(await this.quiet( () => this.rays.drawing?.() !== false ))) {
                if (this.view == "auto" && this.shownKey == key) { this.busy.add( key ); this.judgedListener(); }
                return;
            }
            if (this.view != "auto" || this.shownKey != key || this.dragging) return;
            this.busy.delete( key );
            // (a first round, dropped: it warms the engine's channel, the plan's caches and the GPU's program)
            if (!(await round())) return;
            // (and its frame, asked again while the GPU does not answer: the program's compile for a render target)
            for (let w = 0; w < AUTO_WARM_TRIES; w++) {
                const f = await time.call( this.rays );
                if (!("missed" in f) || f.missed != "timeout") break;
            }
            let retries = 0;
            for (let i = 0; i < AUTO_PROBES && this.chooser.verdict( key ).kind == "trial"; i++) {
                const t = performance.now(), hid = pageHides();
                if (this.dragging || !(await round())) return;
                const base = performance.now() - t;
                const f = await time.call( this.rays );
                if (this.view != "auto" || this.shownKey != key || this.dragging) return;
                // (a plan superseded meanwhile is asked again, a few times; a lost context or a part not drawn ends the
                // trial, `watch` judging it; only a GPU that did not finish counts, as AUTO_NO_ANSWER_MS)
                if ("missed" in f && f.missed == "superseded" && retries++ < AUTO_PROBES) { i--; continue; }
                // (a page hidden during the probe drew nothing worth timing: the probe is dropped, and taken again once shown)
                if (pageHidden() || pageHides() != hid) { await pageShown(); if (this.view != "auto" || this.shownKey != key) return; i--; continue; }
                if ("missed" in f && f.missed != "timeout") return;
                this.chooser.sample( key, base + AUTO_REST_MARGIN_MS + ("ms" in f ? f.ms : AUTO_NO_ANSWER_MS) );
                this.judgedListener();
            }
            this.demoted();
        } finally { this.probing.delete( key ); }
    }

    /** Under Auto, a value of a live gesture (its rebuild quick, #476) was given now: its result's rays picture is timed. */
    liveValue() : void {
        const now = performance.now();
        if (now - this.liveAt > AUTO_LIVE_WINDOW_MS) this.dragNo++;
        this.liveAt = now;
    }

    // under Auto, the rays' picture of a result that answers a live value: from asking its tree (`asked`) to the GPU's end
    // of its picture, plus AUTO_REST_MARGIN_MS for the input's dispatch and the rest a drag adds, is that value's latency
    private sampleLive( key : string, asked : number ) : void {
        const finished = this.rays.finished;
        if (this.view != "auto" || finished == null || performance.now() - this.liveAt > AUTO_LIVE_WINDOW_MS || this.chooser.verdict( key ).kind == "mesh") return;
        void finished.call( this.rays ).then( at => {
            if (at == null || this.shownKey != key || this.rays.drawing?.() !== true || this.rays.keeping?.() === false) return;
            this.chooser.sample( key, at - asked + AUTO_REST_MARGIN_MS, { drag : this.dragNo, measured : false } );
            this.judgedListener();
            this.demoted();
        } );
    }

    /** Forgets Auto's verdicts (choosing Auto again in the View menu): every part is on trial again, the one shown timed anew. */
    resetAuto() : void {
        this.chooser.reset();
        this.busy.clear();
        this.waited = null;
        this.shown = -1;
        this.shelfShown = -1;
        this.shownAsMesh = false;
    }

    /**
     * Calls `listener` whenever Auto's chooser takes a latency of the part shown (its verdict or its latency may change),
     * and when a part's program has compiled past AUTO_COMPILE_WAIT_MS (`expects` turns false for it until it is drawn).
     */
    onJudged( listener : () => void ) : void { this.judgedListener = listener; }

    /** Under Auto, whether the latency of the part shown comes from live values alone (`AutoChooser.live`). */
    shownLive() : boolean {
        return this.shownKey != null && this.chooser.live( this.shownKey );
    }

    /** Under Auto, whether the part shown was started on rays past the bar, its first drags to decide (`AutoChooser.pending`). */
    shownPending() : boolean {
        return this.shownKey != null && this.chooser.pending( this.shownKey );
    }

    /** Under Auto, whether the latency of the part shown holds a drag's measured latency (`AutoChooser.measured`), not only estimates. */
    shownMeasured() : boolean {
        return this.shownKey != null && this.chooser.measured( this.shownKey );
    }

    /** Under Auto, whether the part shown is still on trial because the page never was quiet (`AUTO_QUIET_WAIT_MS`). */
    shownBusy() : boolean {
        return this.view == "auto" && this.shownKey != null && this.busy.has( this.shownKey ) && this.chooser.verdict( this.shownKey ).kind == "trial";
    }

    /** Under Auto, the median latency measured for the part shown, in ms (`AutoChooser.latency`), or null. */
    shownLatency() : number | null {
        return this.view == "auto" && this.shownKey != null ? this.chooser.latency( this.shownKey ) : null;
    }

    /**
     * Under Auto, whether the rays are expected to draw this output (or the shelf) when its result arrives: a GPU whose
     * context is there, no previewed value beside a single part, and its last plan drawn by rays and not judged "mesh" (an
     * output not planned yet is expected to be: it is on trial). False under Rays and Mesh. The editor asks no view mesh
     * where it is true (#640).
     *
     * @param shelf whether the shelf is asked
     * @param output the output drawn (undefined for the document's own)
     */
    expects( shelf : boolean, output? : string ) : boolean {
        if (this.view != "auto" || this.rays.maxVectors() == null) return false;
        if (!shelf && this.previews) return false;
        const key = shelf ? this.lastShelf : this.lastPlans.get( output ?? "" );
        if (key === undefined) return true;
        if (key != null && key == this.waited && this.rays.drawing?.() === false) return false;
        return key != null && this.chooser.verdict( key ).kind != "mesh";
    }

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
     * Where the shelf's trees come from (the preview engine, `outputs : "all"`) and what it reads of the editor: with them,
     * the shelf is drawn by rays under Rays (#650 slice 6); without, the mesh stands in for it.
     */
    shelfFrom( trees : ShelfSource, host : RaysShelfHost ) : void {
        this.shelfTrees = trees;
        this.shelfHost = host;
    }

    // a piece's leaves' exact boxes, kept by its key (`shelfKey`)
    private leafBoxesOf( key : string, tree : ModelPreview ) : ReadonlyArray<RayBounds | null> {
        let b = this.shelfBoxes.get( key );
        if (b === undefined) { b = RayPlans.leafBoxes( tree ); this.shelfBoxes.set( key, b ); }
        return b;
    }

    // each piece's looks, and each leaf's box for its paint (its piece's built box moved by the layout's move)
    private dressShelf() : void {
        const d = this.shelfDrawn, host = this.shelfHost;
        if (d == null || host == null) return;
        const looks : Array<DrawLook> = [], boxes = new Map<string, RayBox | null>();
        for (const n of d.names) {
            const dress = host.dress( n ), m = d.moves[n] ?? [0, 0, 0];
            if (dress?.looks != null) looks.push( ...dress.looks );
            // (a piece with no view mesh, under Auto: its exact box, D-08)
            const b = dress?.box ?? d.boxes[n] ?? null;
            boxes.set( n, b == null ? null : { min : [b.min[0] + m[0], b.min[1] + m[1], b.min[2] + m[2]], max : [b.max[0] + m[0], b.max[1] + m[1], b.max[2] + m[2]] } );
        }
        this.rays.looks?.( looks, null, d.pieces.map( n => boxes.get( n ) ?? null ) );
    }

    // each piece's volume by rays: those kept by tree text at once, the others measured one by one over their island's box
    private measureShelf( texts : ReadonlyArray<string>, seq : number ) : void {
        const d = this.shelfDrawn, host = this.shelfHost;
        if (d == null || host == null) return;
        const n = ++this.measures, out : { [output : string] : number | string } = {};
        const todo : Array<number> = [];
        d.names.forEach( ( name, i ) => {
            const v = this.shelfVolumes.get( texts[i] ?? "" );
            if (d.islands[i] == null) out[name] = RAYS_SHARED_ISLAND;
            else if (v != null) out[name] = v;
            else todo.push( i );
        } );
        host.onVolumes( { ...out } );
        // a piece's islands measured one by one, their volumes summed
        const piece = async ( list : RaysPieceIslands ) : Promise<number | null> => {
            let sum = 0;
            for (const g of list) {
                const v = await this.rays.volume( VOLUME_GRID, g.box, g.island );
                if (v == null || n != this.measures) return null;
                sum += v.volume;
            }
            return sum;
        };
        const next = () : void => {
            const i = todo.shift();
            if (i == null || n != this.measures || this.shelfShown != seq) return;
            const name = d.names[i] ?? "", list = d.islands[i];
            if (list == null) { next(); return; }
            piece( list ).then( v => {
                if (n != this.measures || this.shelfShown != seq) return;
                if (v != null) { out[name] = v; this.shelfVolumes.set( texts[i] ?? "", v ); host.onVolumes( { ...out } ); }
                next();
            }, () => { next(); } );
        };
        next();
    }

    // the shelf under Rays: the last shelf result's trees, planned and shown; the mesh stands in until its plan is drawn
    private updateShelf() : void {
        const k = this.keptShelf, source = this.shelfTrees;
        if (source == null || this.shelfHost == null) { this.shelfHost?.onVolumes( {} ); this.rays.show( { unsupported : RAYS_NO_SHELF } ); this.rays.activate( true ); return; }
        if (k == null || k.seq == this.shelfShown) { this.rays.activate( true ); return; }
        if (this.shelfAsking == k.seq) return;
        if (this.rays.maxVectors() == null) { this.rays.activate( true ); return; }
        this.rays.activate( false );
        this.shelfAsking = k.seq;
        const doc = JSON.parse( k.record.doc ) as GraphDocument, seq = k.seq, asked = performance.now();
        void source( doc ).then( ( a : ShelfAnswer | null ) => {
            if (this.shelfAsking != seq) return;
            this.shelfAsking = -1;
            if (a == null || !this.on || !this.shelf || this.keptShelf?.seq != seq) return;
            const max = this.rays.maxVectors();
            if (max == null) { this.rays.activate( true ); return; }
            this.shelfShown = seq;
            if ("error" in a) { this.lastShelf = null; this.shownKey = null; this.shelfDrawn = null; this.shelfHost?.onVolumes( {} ); this.rays.show( { unsupported : `the shelf could not be read for the rays (${a.error})` } ); this.rays.activate( true ); return; }
            this.shelfHost?.onTrees?.( a.ms );
            // each piece's key, once: its leaves and expression (not the document's parameters, which every tree carries)
            const texts : { [output : string] : string } = {};
            for (const [n, t] of Object.entries( a.trees )) texts[n] = shelfKey( t );
            let s : ReturnType<typeof raysShelf>;
            try { s = raysShelf( a.trees, (doc.view?.shelf as ShelfSpec | undefined) ?? null, max, ( n, t ) => this.leafBoxesOf( texts[n] ?? shelfKey( t ), t ) ); }
            catch (e) { s = { unsupported : `the shelf could not be planned for the rays (${e instanceof Error ? e.message : String( e )})` }; }
            this.rays.moving( false );
            if ("unsupported" in s) { this.lastShelf = null; this.shownKey = null; this.shelfDrawn = null; this.shelfHost?.onVolumes( {} ); this.rays.show( s ); this.rays.activate( true ); return; }
            const key = `shelf ${s.data.key}`;
            this.lastShelf = key;
            const pieceTexts = s.names.map( n => texts[n] ?? "" );
            // (only the pieces shown now are kept: an edit's old pieces are let go)
            const live = new Set( pieceTexts );
            for (const key of [...this.shelfBoxes.keys()]) if (!live.has( key )) this.shelfBoxes.delete( key );
            for (const key of [...this.shelfVolumes.keys()]) if (!live.has( key )) this.shelfVolumes.delete( key );
            this.shelfDrawn = { names : s.names, pieces : s.data.pieces ?? [], moves : s.moves, islands : s.islands, texts : pieceTexts, boxes : s.boxes };
            const drawn = this.present( s.data, key );
            this.dressShelf();
            this.rays.activate( true );
            if (!drawn) { this.shelfHost?.onVolumes( {} ); return; }
            this.measureShelf( pieceTexts, seq );
            this.sampleLive( key, asked );
            if (this.view == "auto" && this.chooser.verdict( key ).kind == "trial") void this.probe( key, async () => {
                const b = await source( doc );
                if (b == null || "error" in b) return false;
                return !("unsupported" in raysShelf( b.trees, (doc.view?.shelf as ShelfSpec | undefined) ?? null, max, ( n, t ) => this.leafBoxesOf( shelfKey( t ), t ) ));
            } );
        } );
    }

    /** The shelf's pieces were built or dressed anew (their scenes arrived): the shelf by rays wears their looks again. */
    redressShelf() : void {
        if (this.on && this.shelf) this.dressShelf();
    }

    /**
     * A result arrived (or is shown again): a result of the one solid that built is kept, with the record of its request,
     * read now (the editor keeps only the last requests' records). A failed result, or the shelf's, keeps the part before,
     * as the mesh does.
     *
     * @param result the result's seq, whether it built and whether it is the shelf's (null: none yet)
     * @param record the document its request was built from (called once, when the result is first kept)
     */
    result( result : { seq : number, ok : boolean, shelf : boolean } | null, record : () => RaysRecord ) : void {
        if (result == null || !result.ok) return;
        // (a shelf's result: its document, which the shelf by rays is planned from)
        if (result.shelf) { if (this.keptShelf?.seq != result.seq) this.keptShelf = { seq : result.seq, record : record() }; return; }
        if (this.kept?.seq == result.seq) return;
        this.kept = { seq : result.seq, record : record() };
    }

    /**
     * The view chosen and whether the shelf is shown: the adapter is given the part to draw, then made active (so that
     * it never shows again a part it drew before the one the mesh shows). While a drag (or its wait for the exact result)
     * goes on, the drag's part stays.
     *
     * Under Auto (#650 slice 7), the part is planned as under Rays, and drawn by rays unless the chooser has judged its key
     * "mesh" (then the adapter is told why, and the mesh stands in); a part on trial is timed once its program is drawn; a
     * single part with previewed values beside it is drawn as the mesh (`AUTO_PREVIEWS`).
     *
     * @param view the view chosen (true: Rays, false: Mesh)
     * @param shelf whether the shelf is shown
     * @param previews whether previewed values are drawn beside the one solid
     */
    update( view : RaysView | boolean, shelf : boolean, previews = false ) : void {
        const v : RaysView = view === true ? "rays" : view === false ? "mesh" : view, on = v != "mesh";
        this.view = v;
        this.previews = previews;
        this.on = on;
        this.shelf = shelf;
        if (!(on && !shelf && v == "auto" && previews && !this.dragging && !this.released)) this.previewsShown = false;
        if (!on || !shelf) { this.shelfShown = -1; this.shelfAsking = -1; this.shelfDrawn = null; this.shelfHost?.onVolumes( {} ); }
        if (!on) { this.shown = -1; this.asking = -1; this.dragShown = false; this.rays.activate( false ); this.unmeasured(); return; }
        if (shelf) { this.shown = -1; this.asking = -1; this.dragShown = false; this.unmeasured(); this.updateShelf(); return; }
        // (Auto, previewed values beside the part: the mesh, which draws them; planned again once they are gone)
        if (v == "auto" && previews && !this.dragging && !this.released) {
            this.shown = -1; this.asking = -1; this.dragShown = false; this.shownKey = null; this.shownAsMesh = false;
            if (!this.previewsShown) { this.previewsShown = true; this.rays.show( { unsupported : AUTO_PREVIEWS } ); this.unmeasured(); }
            this.rays.activate( true );
            return;
        }
        if (this.dragging || this.released) { this.rays.activate( true ); return; }
        const k = this.kept;
        if (k == null || k.seq == this.shown) {
            // (the part shown again: drawn by rays, or why not, as Auto judges its key now; Rays draws it whatever)
            if (k != null && this.shownKey != null && this.shownAsMesh != (v == "auto" && this.chooser.verdict( this.shownKey ).kind == "mesh")) {
                this.shown = -1;
                this.update( v, shelf, previews );
                return;
            }
            this.rays.activate( true );
            return;
        }
        if (this.asking == k.seq) return;
        // (null: the rays are never drawn here, or the device's limit is unknown just now; nothing is planned)
        if (this.rays.maxVectors() == null) { this.rays.activate( true ); return; }
        // the mesh shows this result until its plan comes (or the drag's last part, which is drawn at its values)
        if (!this.dragShown) this.rays.activate( false );
        this.asking = k.seq;
        const doc = JSON.parse( k.record.doc ) as GraphDocument, seq = k.seq, asked = performance.now();
        void this.trees( doc, k.record.output ).then( a => {
            if (this.asking != seq) return;
            this.asking = -1;
            if (a == null || !this.on || this.shelf || this.dragging || this.released || this.kept?.seq != seq) return;
            const max = this.rays.maxVectors();
            if (max == null) { this.rays.activate( true ); return; }
            this.shown = seq;
            this.dragShown = false;
            const part = raysPart( a, doc, max );
            const key = "unsupported" in part ? null : part.key;
            this.lastPlans.set( k.record.output ?? "", key );
            // the looks' box: the dress's (its view mesh's), or the part's exact box when its result came with none (D-08)
            this.exactBox = "tree" in a ? RayPlans.box( a.tree ) : null;
            this.rays.moving( false );
            // (its looks first: a program is compiled for the looks it draws, so the plan comes to it with them)
            const d = this.dressing?.seq == seq ? this.dressing.dress : null;
            this.rays.looks?.( d?.looks ?? null, d?.box ?? this.exactBox );
            const drawn = this.present( part, key );
            this.rays.activate( true );
            if (drawn) this.measure( part, false ); else this.unmeasured();
            if (drawn && key != null) this.sampleLive( key, asked );
            if (drawn && key != null && this.view == "auto" && this.chooser.verdict( key ).kind == "trial") void this.probe( key, async () => {
                const b = await this.dragTrees( doc, k.record.output );
                return b != null && !("error" in b) && !("unsupported" in raysPart( b, doc, max ));
            } );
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
        if (this.shown == seq) this.rays.looks?.( dress.looks, dress.box ?? this.exactBox );
    }

    /** Plans the part shown if it is not yet (the adapter's state changed: a context restored), under Rays off the shelf. */
    retry() : void {
        if (this.view == "auto") this.watch();
        if (this.on) this.update( this.view, this.shelf, this.previews );
    }

    // under Auto, what the adapter's state says of the part shown: a context dropped since (`AutoChooser.lost`), its shader
    // failed (`failed`); the mesh stands in once its key is judged "mesh"
    private watch() : void {
        const n = this.rays.losses?.() ?? 0, key = this.shownKey;
        if (key != null && this.rays.drawing?.() === true) {
            this.drawnKeys.add( key );
            // (a part left untimed because its page was busy, its program compiling: timed now that it is drawn)
            const round = this.rounds.get( key );
            if (this.busy.has( key ) && this.chooser.verdict( key ).kind == "trial" && round != null) { this.busy.delete( key ); void this.probe( key, round ); }
        }
        if (n > this.lossesSeen) { this.lossesSeen = n; if (key != null) this.chooser.lost( key ); }
        const broken = key != null && !this.shownAsMesh ? this.rays.failure?.() ?? null : null;
        if (key != null && broken != null) this.chooser.failed( key, broken.split( "\n" )[0] ?? "" );
        this.demoted();
    }

    /**
     * A gesture began (`on`) or ended: while it lasts, `drag` draws each value; after it, the last value's part stays until
     * the next exact result is kept.
     */
    gesture( on : boolean ) : void {
        if (on) { this.dragging = true; this.released = false; this.dragNo++; if (this.drawsDrag()) this.rays.moving( true ); return; }
        if (!this.dragging) return;
        this.dragging = false;
        this.released = true;
    }

    /** Whether the rays draw the drag now: Rays chosen, off the shelf, the device's limit known. */
    drawsDrag() : boolean {
        if (this.view == "auto" && (this.previews || this.shownAsMesh)) return false;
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
        const n = ++this.dragged, input = performance.now();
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
            // under Auto, this value's latency, from its input to the GPU's end of its picture: one in flight at a time
            const finished = this.rays.finished;
            // (a value drawn by a part's first program while its faster one compiles is not timed: Auto judges the program kept)
            if (this.view != "auto" || "unsupported" in part || this.sampling || finished == null || this.rays.drawing?.() !== true || this.rays.keeping?.() === false) return;
            const key = part.key, drag = this.dragNo;
            this.sampling = true;
            void finished.call( this.rays ).then( at => {
                this.sampling = false;
                if (at == null || this.rays.keeping?.() === false) return;
                this.chooser.sample( key, at - input, { drag, measured : true } );
                this.judgedListener();
                this.demoted();
            }, () => { this.sampling = false; } );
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
