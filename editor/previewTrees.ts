// The preview trees of the editor (#650, slice 4): an output's operands and their Boolean expression (`Graph.previewTree`),
// asked of an engine of their own in a worker, never computed on the page's thread. The tree is where a document's
// sketches are solved, and solving them took the page's thread while a value moved (88 ms a step on the pottery's krater);
// in the preview engine they reuse their drawings' last diagnoses (`Model.previewTree`), and a tree never waits behind a
// build, which runs in the editor's other engine. The GPU preview (#497, editor/gpuPreview.ts) and the rays
// (editor/rays.ts) both take their trees from here.
import type { EngineReply, Extras, GraphDocument, ModelPreview, PreviewReply, RefusedReply } from "../src/index.js";
import { DOC_TEXT_BEHIND, DocTextSender } from "./docText.js";
import { RAYS_SHELF, RAYS_SHELF_TEXT } from "./shelfPlanning.js";
import type { ShelfPlan, ShelfPlanAsk, ShelfPlanWire } from "./shelfPlanning.js";

/** A tree, or why there is none: the words of a document that cannot be read. */
export type TreeAnswer = { tree : ModelPreview } | { error : string };

/**
 * Gives the preview tree of a document's output; resolves with null when a later call of the same source took its place
 * before it was asked (only the newest waiting call is asked once the one in flight is answered: a drag sends values
 * faster than a large document's tree comes).
 */
export type TreeSource = ( doc : GraphDocument, output : string | undefined ) => Promise<TreeAnswer | null>;

/** What a tree source asks: an engine view's `preview` (`EngineView.preview`). */
export interface PreviewAsker {
    preview( request : { doc : GraphDocument, output? : string, outputs? : "all" } & Extras ) : Promise<( PreviewReply | RefusedReply ) & Extras>;
}

/**
 * The shelf by rays (#650 slice 6; planned in the preview worker since slice 7e, editor/shelfPlanning.ts): its plan and how
 * long the engine took for every output's tree (`ms`, XV-23's bar); or why the rays cannot draw it (`unsupported`, a piece
 * they do not draw); or why the document could not be read (`error`).
 */
export type ShelfAnswer = { plan : ShelfPlan, ms : number } | { unsupported : string, ms : number } | { error : string };

/**
 * Gives the shelf's plan for a document, given as its text (`JSON.stringify`'s, the editor's record of the request), made
 * in the preview worker for a device of `maxVectors` uniform vectors (`trial`: a round of Auto's trial, `ShelfPlanAsk`);
 * resolves with null when a later call took its place before it was asked (as `TreeSource`).
 */
export type ShelfSource = ( text : string, maxVectors : number, trial? : boolean ) => Promise<ShelfAnswer | null>;

// the document a shelf request carries for the engine's checks: the worker's port puts the document of the request's text
// in its place (`RAYS_SHELF_TEXT`) before the engine reads it
const STAND_IN : GraphDocument = { version : 2, nodes : {}, outputs : {} };

/**
 * A source of the shelf's plan over an engine view (`outputs : "all"` with `RAYS_SHELF`: the worker makes every output's
 * tree, then their plan, #650 slice 7e): one request in flight at a time, the newest waiting call asked next, an older
 * waiting one resolved null. It keeps the programs of the last plan it received: the worker leaves them out of a plan of
 * that key (`ShelfPlanAsk.have`), and the source puts them back.
 *
 * @param asker the preview engine's view
 */
export function shelfSource( asker : () => PreviewAsker ) : ShelfSource {
    let busy = false;
    let waiting : { text : string, maxVectors : number, trial : boolean, done : ( a : ShelfAnswer | null ) => void } | null = null;
    let held : { key : string, glsl : string, fast : string | undefined } | null = null;
    // the document's text sent as its change from the text sent before (editor/docText.ts)
    const sender = new DocTextSender();
    const send = ( text : string, want : ShelfPlanAsk ) => asker().preview( { doc : STAND_IN, outputs : "all", [RAYS_SHELF] : want, [RAYS_SHELF_TEXT] : sender.next( text ) } );
    const ask = ( text : string, maxVectors : number, trial : boolean, done : ( a : ShelfAnswer | null ) => void ) : void => {
        busy = true;
        const want : ShelfPlanAsk = { maxVectors, have : held?.key ?? null, ...(trial ? { trial : true } : {}) };
        // (a worker that does not hold the text sent before, a new one, refuses the change: the whole text then goes)
        send( text, want ).then( r => r.kind == "refused" && r.error == DOC_TEXT_BEHIND ? (sender.reset(), send( text, want )) : r ).then( ( r ) : ShelfAnswer => {
            if (r.kind != "preview") return { error : r.error };
            if (!r.ok) return { error : r.error };
            const w = r[RAYS_SHELF] as ShelfPlanWire | undefined;
            if (w == null) return { error : "the preview engine gave no shelf plan" };
            if ("unsupported" in w) return { unsupported : w.unsupported, ms : r.ms };
            const d = w.plan.data;
            const glsl = d.glsl ?? (held?.key == d.key ? held.glsl : undefined), fast = d.glsl != null ? d.fast : held?.key == d.key ? held.fast : undefined;
            if (glsl == null) return { error : "the preview engine gave a shelf plan without its programs" };
            held = { key : d.key, glsl, fast };
            return { plan : { ...w.plan, data : { ...d, glsl, ...(fast != null ? { fast } : {}) } }, ms : r.ms };
        }, ( e : unknown ) => ({ error : e instanceof Error ? e.message : String( e ) }) ).then( a => {
            busy = false;
            done( a );
            const next = waiting;
            waiting = null;
            if (next != null) ask( next.text, next.maxVectors, next.trial, next.done );
        } );
    };
    return ( text, maxVectors, trial = false ) => new Promise( done => {
        if (!busy) { ask( text, maxVectors, trial, done ); return; }
        waiting?.done( null );
        waiting = { text, maxVectors, trial, done };
    } );
}

// a reply as a tree answer
const answerOf = ( r : ( PreviewReply | RefusedReply | EngineReply ) & Extras ) : TreeAnswer => {
    if (r.kind == "preview") return r.ok ? { tree : r.tree } : { error : r.error };
    if (r.kind == "refused") return { error : r.error };
    return { error : `the preview engine answered ${r.kind}` };
};

/**
 * A tree source over an engine view: one request in flight at a time; a call made meanwhile waits, and a later call takes
 * its place (the earlier resolves null).
 *
 * @param asker the preview engine's view (made when first asked, so that an editor that never previews makes no worker)
 */
export function treeSource( asker : () => PreviewAsker ) : TreeSource {
    let busy = false;
    let waiting : { doc : GraphDocument, output : string | undefined, done : ( a : TreeAnswer | null ) => void } | null = null;
    const ask = ( doc : GraphDocument, output : string | undefined, done : ( a : TreeAnswer | null ) => void ) : void => {
        busy = true;
        asker().preview( output == null ? { doc } : { doc, output } ).then( r => answerOf( r ), ( e : unknown ) => ({ error : e instanceof Error ? e.message : String( e ) }) ).then( a => {
            busy = false;
            done( a );
            const next = waiting;
            waiting = null;
            if (next != null) ask( next.doc, next.output, next.done );
        } );
    };
    return ( doc, output ) => new Promise( done => {
        if (!busy) { ask( doc, output, done ); return; }
        waiting?.done( null );
        waiting = { doc, output, done };
    } );
}
