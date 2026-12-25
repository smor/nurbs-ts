// The shelf's ray plan, made in the preview worker (#650 slice 7e, XV-40). Until slice 7e the page planned the shelf at
// each shelf value from every output's tree the preview engine sent it: the 73 pots' trees cloned to the page, then
// their keys, boxes, layout and plan, 9 to 15 ms of the page's thread on a recent laptop GPU's machine (07e-CONTEXT).
// Now the editor's worker plans it from the trees it has just made, before its reply leaves (`shelfPlanning`), and the
// page receives the plan, its numbers transferred. The worker keeps what a value does not change: each piece's exact leaf
// boxes and its leaves' packing, by the piece's key, and the whole plan when no piece changed.
import { Canonical, Fingerprint, RayPlans, Shelf } from "../src/index.js";
import type { CanonicalPacked, EnginePort, GraphDocument, ModelPreview, ModelPreviewLeaf, RayBounds, RayPlan } from "../src/index.js";
import { DocTextStore } from "./docText.js";
import type { DocTextDelta } from "./docText.js";
import type { ShelfSpec } from "./shelf.js";

/**
 * The extension field (an engine extra, which the engine copies into its reply) of a `preview` request for every output
 * that asks the worker for the shelf's ray plan too (`ShelfPlanAsk`), and of its reply that carries it (`ShelfPlanWire`).
 */
export const RAYS_SHELF = "raysShelf";

/**
 * The field of a shelf request that carries its document as a change of its text (`DocTextDelta`, editor/docText.ts): the
 * worker's port puts the document it makes in the request's `doc` before the engine reads it, and takes the field away, so
 * that the engine neither reads it nor copies it into its reply.
 */
export const RAYS_SHELF_TEXT = "raysShelfText";

/** What the page asks the worker's planner: the device's uniform vectors, and the key of the plan whose programs it holds. */
export interface ShelfPlanAsk {
    /** How many vec4 of uniforms a plan may take (the Rays adapter's `maxVectors()`). */
    maxVectors : number;
    /** The key of the last plan the page holds with its programs (null: none): a plan of this key comes without them. */
    have : string | null;
    /**
     * Auto's trial (`RaysFeed` probes the same document again and again): the round is to cost what a value that changes
     * one piece costs, so the document's largest node is parsed again (`DocTextStore.apply`), the engine solves one
     * sketch again (the request's `afresh`), the last plan is not reused, the piece with the most leaves is boxed and
     * packed again (`planShelf`'s `asOneChange`), and its numbers are uploaded again (the plan's `reupload`).
     */
    trial? : boolean;
}

/** Where a shelf's piece's volume is measured: each island its leaves make up, with its box (`RayView.volume`). */
export type RaysPieceIslands = ReadonlyArray<{ island : number, box : RayBounds }>;

/**
 * The shelf's plan as one tree (`RayPlans.shelf`), each leaf naming its piece (`pieces`); a trial's plan names the spans
 * of its numbers to upload again (`reupload`, draw-three's `RayData.reupload`).
 */
export type ShelfRayData = RayPlan & { pieces : Array<string>, reupload? : Array<[number, number]> };

/** The shelf by rays: its plan, and what the page reads of each piece. */
export interface ShelfPlan {
    /** The plan of every piece as one tree, in islands, past the uniforms in a data texture. */
    data : ShelfRayData;
    /** The pieces, in the document's order. */
    names : Array<string>;
    /** Where the layout moves each piece (`Shelf.layout`). */
    moves : { [output : string] : [number, number, number] };
    /** Each piece's islands, where its volume is measured, or null when one of them holds another piece too. */
    islands : ReadonlyArray<RaysPieceIslands | null>;
    /** Each piece's exact box in its own frame (`RayPlans.box`). */
    boxes : { [output : string] : RayBounds };
    /**
     * Each piece's key, in `names`' order: the fingerprint of its leaves and its expression (`Fingerprint.bytes` of their
     * JSON), the same for a piece a value did not change (its volume by rays is kept by it).
     */
    keys : Array<string>;
}

/** A plan's programs, which a reply leaves out when the page already holds them (`ShelfPlanAsk.have`). */
type Programs = "glsl" | "fast";

/** The planner's answer as the worker sends it: the plan (its programs left out for the key the page holds), or why none. */
export type ShelfPlanWire = { plan : Omit<ShelfPlan, "data"> & { data : Omit<ShelfRayData, Programs> & Partial<Pick<ShelfRayData, Programs>> }, ms : number }
    | { unsupported : string, ms : number };

// a piece's key text: its leaves and its expression, the parts of its tree that make its boxes, its packing and its volume
// (not the document's parameters, which every tree carries)
const keyText = ( t : Extract<ModelPreview, { leaves : unknown }> ) : string => JSON.stringify( [t.leaves, t.form] );

/**
 * What the worker keeps between two shelf values (#650 slice 7e): each piece's exact leaf boxes (`RayPlans.leafBoxes`)
 * and its leaves' packing (`Canonical.pack`), by the piece's key text, and the last plan with what it was made from. Only
 * the pieces of the latest shelf are kept.
 */
export class ShelfPlanCache {
    private readonly boxes = new Map<string, ReadonlyArray<RayBounds | null>>();
    private readonly packs = new Map<string, Array<CanonicalPacked | undefined>>();
    private last : { made : string, plan : ShelfPlan } | null = null;
    /** How many leaves were packed (not found kept) since the cache was made: what a value planned again. */
    packed = 0;
    /** How many pieces' leaf boxes were computed (not found kept) since the cache was made. */
    boxed = 0;
    /** How many plans were composed (laid out, made one tree and planned), not given again from `reuse`. */
    planned = 0;

    /** Forgets what is kept for a piece, by its key text: its leaf boxes and its leaves' packing. */
    forget( text : string ) : void { this.boxes.delete( text ); this.packs.delete( text ); }

    /** A piece's leaves' exact boxes in its own frame, kept by its key text. */
    leafBoxes( text : string, tree : ModelPreview ) : ReadonlyArray<RayBounds | null> {
        let b = this.boxes.get( text );
        if (b === undefined) { b = RayPlans.leafBoxes( tree ); this.boxes.set( text, b ); this.boxed++; }
        return b;
    }

    /** A piece's leaf packed (`Canonical.pack` of its shape), kept by the piece's key text and the leaf's index in it. */
    pack( text : string, index : number, leaf : ModelPreviewLeaf ) : CanonicalPacked {
        let list = this.packs.get( text );
        if (list == null) { list = []; this.packs.set( text, list ); }
        let k = list[index];
        if (k == null) { k = Canonical.pack( leaf.shape ); list[index] = k; this.packed++; }
        return k;
    }

    /** The last plan, when it was made from the same pieces, layout and limit (`made`). */
    reuse( made : string ) : ShelfPlan | null {
        return this.last != null && this.last.made == made ? this.last.plan : null;
    }

    /** Keeps the plan just made, and lets go of every piece that is not in it. */
    keep( made : string, plan : ShelfPlan, texts : ReadonlySet<string> ) : void {
        this.last = { made, plan };
        for (const t of [...this.boxes.keys()]) if (!texts.has( t )) this.boxes.delete( t );
        for (const t of [...this.packs.keys()]) if (!texts.has( t )) this.packs.delete( t );
    }
}

/**
 * The shelf by rays (#650 slice 6, XV-20; made in the preview worker since slice 7e, XV-40): every output's tree laid out
 * by `Shelf.layout` on their exact boxes (`RayPlans.box` over each leaf's box) and the document's `view.shelf`, as one tree
 * (`RayPlans.shelf`), planned in islands, past the uniforms in a data texture; or why not. With a cache, a piece a value
 * did not change keeps its leaf boxes and its leaves' packing, and a shelf where no piece changed gives the last plan: the
 * same plan, number for number, as one made from nothing.
 *
 * @param trees every output's tree, in the document's order
 * @param spec where the document puts its outputs (null for a grid)
 * @param maxVectors the uniform vectors the device has for a plan
 * @param cache what the worker keeps between values (a fresh one keeps nothing)
 * @param asOneChange plan as a value that changes one piece would (Auto's trial, `ShelfPlanAsk.trial`): the last plan is
 *   not reused, and the piece with the most leaves is boxed and packed again, so that the round costs what a real value
 *   costs, never less
 */
export function planShelf( trees : { readonly [output : string] : ModelPreview }, spec : ShelfSpec | null, maxVectors : number,
    cache : ShelfPlanCache = new ShelfPlanCache(), asOneChange = false ) : ShelfPlan | { unsupported : string } {
    const names = Object.keys( trees ), texts : { [output : string] : string } = {};
    for (const n of names) {
        const t = trees[n];
        if (t == null) continue;
        if (t.unsupported != null) return { unsupported : `the piece "${n}" is not drawn by rays (${t.unsupported})` };
        texts[n] = keyText( t );
    }
    const encoder = new TextEncoder(), keyOf : { [output : string] : string } = {};
    for (const n of Object.keys( texts )) keyOf[n] = Fingerprint.bytes( encoder.encode( texts[n] ) );
    const made = `${String( maxVectors )} ${JSON.stringify( spec )} ${Object.keys( texts ).map( n => `${JSON.stringify( n )}:${keyOf[n] ?? ""}` ).join( "," )}`;
    const kept = asOneChange ? null : cache.reuse( made );
    if (kept != null) return kept;
    // (the piece a trial treats as changed: the one with the most leaves)
    let changed : string | null = null;
    if (asOneChange) {
        let most : string | null = null, leaves = -1;
        for (const n of Object.keys( texts )) {
            const t = trees[n], k = t != null && t.unsupported == null ? t.leaves.length : 0;
            if (k > leaves) { leaves = k; most = texts[n] ?? null; changed = n; }
        }
        if (most != null) cache.forget( most );
    }
    cache.planned++;
    const boxes : { [output : string] : RayBounds } = {}, own : { [output : string] : ReadonlyArray<RayBounds | null> } = {};
    for (const n of Object.keys( texts )) {
        const t = trees[n];
        if (t == null) continue;
        own[n] = cache.leafBoxes( texts[n] ?? "", t );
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
    const order = pieces.map( p => p.name );
    // each shelf leaf's piece text and its index within its piece (the pieces' leaves follow one another)
    const firstLeaf : Array<number> = [];
    s.piece.forEach( ( k, j ) => { if (firstLeaf[k] == null) firstLeaf[k] = j; } );
    const pack = ( leaf : ModelPreviewLeaf, j : number ) : CanonicalPacked => {
        const k = s.piece[j] ?? -1, text = texts[order[k] ?? ""];
        return text == null ? Canonical.pack( leaf.shape ) : cache.pack( text, j - (firstLeaf[k] ?? j), leaf );
    };
    const plan = RayPlans.plan( s.tree, { maxVectors, islands : true, dataTexture : true, leafBoxes : placed, pack } );
    if (plan.unsupported != null) return { unsupported : plan.unsupported };
    // each piece's islands (a piece of separate bodies makes several), where its volume is measured, island by island;
    // null when one of them holds another piece too (their boxes meet: that island's rays cross both, so the piece's own
    // volume is not told)
    const islands = order.map( ( _n, k ) => {
        const mine = (plan.islands ?? []).map( ( g, i ) => ({ g, i }) ).filter( ( { g } ) => g.leaves.some( l => s.piece[l] == k ) );
        if (mine.length == 0 || mine.some( ( { g } ) => !g.leaves.every( l => s.piece[l] == k ) )) return null;
        return mine.map( ( { g, i } ) => ({ island : i, box : g.box }) );
    } );
    const out : ShelfPlan = { data : { ...plan, pieces : s.piece.map( k => order[k] ?? "" ) }, names : order, moves, islands, boxes, keys : order.map( n => keyOf[n] ?? "" ) };
    cache.keep( made, out, new Set( Object.values( texts ) ) );
    // (a trial's plan: the changed piece's numbers uploaded again, as a value's would be; the plan kept has none)
    const k = changed != null ? order.indexOf( changed ) : -1;
    if (k < 0 || plan.texture !== true) return out;
    return { ...out, data : { ...out.data, reupload : pieceSpans( plan, s.piece, k, islands[k] ?? null ) } };
}

/**
 * The spans of a shelf plan's numbers that hold one piece's (`RayData.reupload`, counted from the first of `rows`, `values`
 * after them): its leaves' rows, their numbers, their culling boxes, and its islands' boxes. What a value that changes
 * that piece writes, at most (#650 slice 7e: Auto's trial uploads them again).
 *
 * @param plan the shelf's plan (`RayPlans.plan` of `RayPlans.shelf`'s tree)
 * @param piece each leaf's piece, by its index in the shelf's order
 * @param k the piece's index
 * @param islands the piece's islands, or null when it shares one
 */
export function pieceSpans( plan : RayPlan, piece : ReadonlyArray<number>, k : number, islands : RaysPieceIslands | null ) : Array<[number, number]> {
    const a = piece.indexOf( k ), b = piece.lastIndexOf( k ) + 1, n = piece.length, rows = plan.rows.length;
    if (a < 0) return [];
    // (the values: each leaf's numbers, then each island's box, then each leaf's culling box at `boxAt`)
    const isles = plan.islands?.length ?? 0, culled = plan.boxAt != null, islandAt = (culled ? 4 * (plan.boxAt ?? 0) : plan.values.length) - 8 * isles;
    const end = b < n ? 4 * (plan.offsets[b] ?? 0) : islandAt, start = 4 * (plan.offsets[a] ?? 0);
    const spans : Array<[number, number]> = [[12 * a, 12 * (b - a)], [rows + start, end - start]];
    for (const g of islands ?? []) spans.push( [rows + islandAt + 8 * g.island, 8] );
    if (culled) spans.push( [rows + 4 * (plan.boxAt ?? 0) + 8 * a, 8 * (b - a)] );
    return spans;
}

/**
 * The planner's answer to send (`ShelfPlanWire`) and the buffers to transfer: the plan's numbers copied into buffers of
 * their own (the cache keeps its plan), its programs left out when the page holds the plan's key (`have`).
 *
 * @param planned the plan, or why none
 * @param have the key of the plan whose programs the page holds
 * @param ms how long the planning took, in ms
 */
function shelfWire( planned : ShelfPlan | { unsupported : string }, have : string | null, ms : number ) : { wire : ShelfPlanWire, transfer : Array<ArrayBuffer> } {
    if ("unsupported" in planned) return { wire : { unsupported : planned.unsupported, ms }, transfer : [] };
    const { glsl, fast, ...rest } = planned.data;
    const rows = rest.rows.slice(), values = rest.values.slice(), code = rest.code?.slice();
    const data = { ...rest, rows, values, ...(code != null ? { code } : {}), ...(have == rest.key ? {} : { glsl, ...(fast != null ? { fast } : {}) }) };
    return { wire : { plan : { ...planned, data }, ms }, transfer : [rows.buffer, values.buffer, ...(code != null ? [code.buffer] : [])] };
}

// whether a value is a planner's ask
const isAsk = ( a : unknown ) : a is ShelfPlanAsk => typeof a == "object" && a != null && typeof (a as ShelfPlanAsk).maxVectors == "number";

/**
 * The editor's worker's port (#650 slice 7e): the engine served as before, and a `preview` request for every output that
 * carries `RAYS_SHELF` (`ShelfPlanAsk`) answered with the shelf's ray plan in place of the trees: the engine makes the
 * trees, then the planner turns them into the plan (`planShelf`, with one cache per view) before the reply leaves, its
 * numbers transferred; `RAYS_SHELF` in the reply is the `ShelfPlanWire`. Every other message passes as it is, so the
 * engine's protocol is unchanged (the field is an engine extra, copied into the reply).
 *
 * @param port the worker's own port (`self`)
 */
export function shelfPlanning( port : EnginePort ) : EnginePort {
    const caches = new Map<string, ShelfPlanCache>(), texts = new Map<string, DocTextStore>();
    // the shelf spec of each request that asked for a plan, by its view and seq, until its reply
    const specs = new Map<string, ShelfSpec | null>();
    const id = ( view : unknown, seq : unknown ) => `${String( view )} ${String( seq )}`;
    return {
        addEventListener( type, listener ) {
            port.addEventListener( type, event => {
                let q = event.data as { kind? : unknown, view? : unknown, seq? : unknown, outputs? : unknown, doc? : GraphDocument, afresh? : true, [RAYS_SHELF]? : unknown, [RAYS_SHELF_TEXT]? : DocTextDelta } | null;
                // (a document sent as a change of its text: the document it makes, in place of the one the request carries)
                const delta = q?.[RAYS_SHELF_TEXT];
                if (q != null && delta != null) {
                    const view = String( q.view ), ask = q[RAYS_SHELF];
                    let store = texts.get( view );
                    if (store == null) { store = new DocTextStore(); texts.set( view, store ); }
                    const { [RAYS_SHELF_TEXT] : _delta, ...rest } = q;
                    try { q = { ...rest, doc : store.apply( delta, isAsk( ask ) && ask.trial === true ) }; }
                    catch (e) {
                        // (a change of a text this worker does not hold: refused, and the page sends the whole text)
                        port.postMessage( { kind : "refused", error : e instanceof Error ? e.message : String( e ), view : q.view, seq : q.seq }, [] );
                        return;
                    }
                }
                const asked = q?.[RAYS_SHELF];
                if (q != null && q.kind == "preview" && q.outputs == "all" && isAsk( asked )) {
                    specs.set( id( q.view, q.seq ), (q.doc?.view?.shelf as ShelfSpec | undefined) ?? null );
                    // (a trial's round: the engine solves one sketch again, as for a value that changed it, `afresh`)
                    if (asked.trial === true) q = { ...q, afresh : true };
                }
                listener( q === event.data ? event : { data : q } );
            } );
        },
        postMessage( message, transfer ) {
            const r = message as { kind? : unknown, ok? : unknown, view? : unknown, seq? : unknown, trees? : { [output : string] : ModelPreview }, [RAYS_SHELF]? : unknown } | null;
            const ask = r?.[RAYS_SHELF], key = id( r?.view, r?.seq );
            // (the request's spec let go at its reply, whatever it is: a refusal, a reply superseded, a failure)
            const asked = specs.has( key ), spec = specs.get( key ) ?? null;
            if (r != null && asked) specs.delete( key );
            if (r == null || r.kind != "preview" || !isAsk( ask ) || !asked) { port.postMessage( message, transfer ); return; }
            if (r.ok !== true || r.trees == null) { port.postMessage( message, transfer ); return; }
            const view = String( r.view );
            let cache = caches.get( view );
            if (cache == null) { cache = new ShelfPlanCache(); caches.set( view, cache ); }
            const t = performance.now();
            let planned : ShelfPlan | { unsupported : string };
            try { planned = planShelf( r.trees, spec, ask.maxVectors, cache, ask.trial === true ); }
            catch (e) { planned = { unsupported : `the shelf could not be planned for the rays (${e instanceof Error ? e.message : String( e )})` }; }
            const { wire, transfer : more } = shelfWire( planned, ask.have, performance.now() - t );
            const { trees : _trees, ...rest } = r;
            port.postMessage( { ...rest, [RAYS_SHELF] : wire }, [...transfer, ...more] );
        },
        ...(port.start != null ? { start : () => { port.start?.(); } } : {}),
        ...(port.close != null ? { close : () => { port.close?.(); } } : {}),
    };
}
