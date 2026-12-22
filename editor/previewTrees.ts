// The preview trees of the editor (#650, slice 4): an output's operands and their Boolean expression (`Graph.previewTree`),
// asked of an engine of their own in a worker, never computed on the page's thread. The tree is where a document's
// sketches are solved, and solving them took the page's thread while a value moved (88 ms a step on the pottery's krater);
// in the preview engine they reuse their drawings' last diagnoses (`Model.previewTree`), and a tree never waits behind a
// build, which runs in the editor's other engine. The GPU preview (#497, editor/gpuPreview.ts) and the rays
// (editor/rays.ts) both take their trees from here.
import type { EngineReply, Extras, GraphDocument, ModelPreview, PreviewReply, RefusedReply } from "../src/index.js";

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
    preview( request : { doc : GraphDocument, output? : string, outputs? : "all" } ) : Promise<( PreviewReply | RefusedReply ) & Extras>;
}

/** Every output's tree (the shelf's, #650 slice 6), and how long the engine took; or why there are none. */
export type ShelfAnswer = { trees : { [output : string] : ModelPreview }, ms : number } | { error : string };

/**
 * Gives every output's tree of a document; resolves with null when a later call took its place before it was asked (as
 * `TreeSource`).
 */
export type ShelfSource = ( doc : GraphDocument ) => Promise<ShelfAnswer | null>;

// a reply as a tree answer
const answerOf = ( r : ( PreviewReply | RefusedReply | EngineReply ) & Extras ) : TreeAnswer => {
    if (r.kind == "preview") return r.ok ? { tree : r.tree } : { error : r.error };
    if (r.kind == "refused") return { error : r.error };
    return { error : `the preview engine answered ${r.kind}` };
};

/**
 * A source of the shelf's trees over an engine view (`outputs : "all"`): one request in flight at a time, the newest
 * waiting call asked next, an older waiting one resolved null.
 *
 * @param asker the preview engine's view
 */
export function shelfSource( asker : () => PreviewAsker ) : ShelfSource {
    let busy = false;
    let waiting : { doc : GraphDocument, done : ( a : ShelfAnswer | null ) => void } | null = null;
    const ask = ( doc : GraphDocument, done : ( a : ShelfAnswer | null ) => void ) : void => {
        busy = true;
        asker().preview( { doc, outputs : "all" } ).then( ( r ) : ShelfAnswer => {
            if (r.kind == "preview") return r.ok ? (r.trees != null ? { trees : r.trees, ms : r.ms } : { error : "the preview engine gave no shelf" }) : { error : r.error };
            return { error : r.error };
        }, ( e : unknown ) => ({ error : e instanceof Error ? e.message : String( e ) }) ).then( a => {
            busy = false;
            done( a );
            const next = waiting;
            waiting = null;
            if (next != null) ask( next.doc, next.done );
        } );
    };
    return doc => new Promise( done => {
        if (!busy) { ask( doc, done ); return; }
        waiting?.done( null );
        waiting = { doc, done };
    } );
}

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
