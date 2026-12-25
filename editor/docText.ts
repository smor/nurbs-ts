// The shelf's document sent to the preview worker as a change of its text (#650 slice 7e, the owner's decision of
// 2026-12-23). Each shelf request sent the whole document, which the browser cloned into the worker: 1.2 MB and 73 sketches
// for the pottery, about 5 ms of each value's round trip. The page now sends only what changed in the document's text
// since the last text it sent (`DocTextSender`), and the worker keeps the last document and applies the change to it,
// parsing again only the nodes the change touches (`DocTextStore`).
//
// The change is found in the text, never in the document's objects: the editor changes some of its documents in place
// (`G().nodes[id] = …`), so an object that looks the same may not be. The text is the one the editor already makes of each
// request's document (`JSON.stringify`, main.tsx `sentRays`): what the worker builds is that text's document, whatever
// happened to the objects since.
import type { GraphDocument } from "../src/index.js";

/**
 * A document's text as sent to the worker: the whole text (`text`), or the change from the text sent before (`base`, its
 * number): the `cut` characters at `at` replaced by `insert`. `id` numbers the text this makes.
 */
export type DocTextDelta = { id : number, text : string } | { id : number, base : number, at : number, cut : number, insert : string };

/** The refusal the worker gives a change whose base text it does not hold (a new worker): the page sends the whole text. */
export const DOC_TEXT_BEHIND = "the preview worker does not hold the document this change applies to";

// the characters compared at a time while looking for where two texts part (native string equality, not a loop over
// characters: the pottery's 1.2 MB text is compared in about 300 steps)
const CHUNK = 4096;

/**
 * Where two texts differ: the length of their common start (`at`), the characters of `before` replaced (`cut`) and the
 * text put in their place (`insert`), so that `before.slice( 0, at ) + insert + before.slice( at + cut )` is `after`.
 *
 * @param before the text sent last
 * @param after the text to send
 */
export function textChange( before : string, after : string ) : { at : number, cut : number, insert : string } {
    const n = Math.min( before.length, after.length );
    let at = 0;
    while (at + CHUNK <= n && before.slice( at, at + CHUNK ) === after.slice( at, at + CHUNK )) at += CHUNK;
    while (at < n && before.charCodeAt( at ) === after.charCodeAt( at )) at++;
    // (the common end, not reaching back past the common start in either text)
    const room = n - at;
    let end = 0;
    while (end + CHUNK <= room && before.slice( before.length - end - CHUNK, before.length - end ) === after.slice( after.length - end - CHUNK, after.length - end )) end += CHUNK;
    while (end < room && before.charCodeAt( before.length - 1 - end ) === after.charCodeAt( after.length - 1 - end )) end++;
    return { at, cut : before.length - at - end, insert : after.slice( at, after.length - end ) };
}

/** The page's side: each text to send as the change from the text sent before, or whole the first time. */
export class DocTextSender {
    private last : { id : number, text : string } | null = null;
    private ids = 0;

    /** The delta to send for `text`, which becomes the text sent last. */
    next( text : string ) : DocTextDelta {
        const id = ++this.ids, before = this.last;
        this.last = { id, text };
        if (before == null) return { id, text };
        return { id, base : before.id, ...textChange( before.text, text ) };
    }

    /** Forgets the text sent last (the worker does not hold it): the next text goes whole. */
    reset() : void { this.last = null; }
}

// a top-level entry of a document's text, or a node's: its key and where `"key":value` lies in the text
interface Entry { key : string; start : number; end : number }

// the text of one entry, `"key":value`, as JSON.stringify writes it within an object
const entryText = ( key : string, value : unknown ) : string => `${JSON.stringify( key )}:${JSON.stringify( value )}`;

// the entries of an object's text, from `from` (the character after its opening brace), with their values' texts
const entriesOf = ( o : { [key : string] : unknown }, from : number ) : { entries : Array<Entry>, text : string } => {
    const entries : Array<Entry> = [], parts : Array<string> = [];
    let at = from;
    for (const [key, value] of Object.entries( o )) {
        if (parts.length > 0) at++;
        const t = entryText( key, value );
        entries.push( { key, start : at, end : at + t.length } );
        parts.push( t );
        at += t.length;
    }
    return { entries, text : parts.join( "," ) };
};

/**
 * The worker's side: the document of the last text it received, and where each top-level entry and each node lies in that
 * text. A change inside the nodes parses again only the nodes it touches (the others keep their objects); any other
 * change, or a text that is not laid out as `JSON.stringify` writes it, is parsed whole.
 */
export class DocTextStore {
    private id = -1;
    private text = "";
    private doc : GraphDocument | null = null;
    // where the entries lie (null when the text is not JSON.stringify's own: every change is then parsed whole)
    private top : Array<Entry> | null = null;
    private nodes : Array<Entry> = [];
    /** How many texts were parsed whole, and how many nodes were parsed again from a change (what a value cost). */
    parsedWhole = 0;
    parsedNodes = 0;

    /**
     * The document of the text this delta makes.
     *
     * @param d the delta the page sent
     * @param asChange parse the largest node again even when nothing changed (Auto's trial asks the same document, and is
     *   to cost what a value that changes a node costs)
     * @throws Error with `DOC_TEXT_BEHIND` when the delta applies to a text this store does not hold
     */
    apply( d : DocTextDelta, asChange = false ) : GraphDocument {
        if ("text" in d) return this.whole( d.id, d.text );
        if (d.base !== this.id || this.doc == null) throw new Error( DOC_TEXT_BEHIND );
        const text = d.cut == 0 && d.insert.length == 0 ? this.text : this.text.slice( 0, d.at ) + d.insert + this.text.slice( d.at + d.cut );
        if (this.top == null) return this.whole( d.id, text );
        let i = -1, j = -1;
        if (d.cut == 0 && d.insert.length == 0) {
            if (!asChange) { this.id = d.id; return this.doc; }
            // (the largest node, as though it had changed)
            let most = -1;
            this.nodes.forEach( ( e, k ) => { if (e.end - e.start > most) { most = e.end - e.start; i = k; j = k; } } );
        } else {
            // the nodes the change touches, a character either side so that a change at a comma takes both neighbours
            const lo = d.at - 1, hi = d.at + d.cut + 1;
            i = this.nodes.findIndex( e => e.end > lo );
            for (let k = this.nodes.length - 1; k >= 0; k--) if ((this.nodes[k]?.start ?? Infinity) < hi) { j = k; break; }
            const first = this.nodes[i], last = this.nodes[j];
            if (first == null || last == null || j < i || lo < first.start || hi > last.end) return this.whole( d.id, text );
        }
        const first = this.nodes[i], last = this.nodes[j];
        if (first == null || last == null) return this.whole( d.id, text );
        const shift = d.insert.length - d.cut, region = text.slice( first.start, last.end + shift );
        let parsed : { [id : string] : unknown };
        try { parsed = JSON.parse( `{${region}}` ) as { [id : string] : unknown }; }
        catch { return this.whole( d.id, text ); }
        const again = entriesOf( parsed, first.start );
        // (the region's text must be JSON.stringify's own, so that the offsets after it hold)
        if (again.text !== region) return this.whole( d.id, text );
        const old = this.doc.nodes as { [id : string] : unknown }, nodes : { [id : string] : unknown } = {};
        const before = this.nodes.slice( 0, i ), after = this.nodes.slice( j + 1 ).map( e => ({ key : e.key, start : e.start + shift, end : e.end + shift }) );
        for (const e of before) nodes[e.key] = old[e.key];
        for (const e of again.entries) nodes[e.key] = parsed[e.key];
        for (const e of after) nodes[e.key] = old[e.key];
        const list = [...before, ...again.entries, ...after];
        // (an object enumerates integer-like keys first: a node list whose order the object would not keep is parsed whole)
        const keys = Object.keys( nodes );
        if (keys.length != list.length || keys.some( ( k, n ) => k !== list[n]?.key )) return this.whole( d.id, text );
        const doc : { [key : string] : unknown } = {}, src = this.doc as unknown as { [key : string] : unknown };
        let past = false;
        this.top = this.top.map( e => {
            doc[e.key] = e.key == "nodes" ? nodes : src[e.key];
            const moved = past ? { key : e.key, start : e.start + shift, end : e.end + shift } : e.key == "nodes" ? { key : e.key, start : e.start, end : e.end + shift } : e;
            if (e.key == "nodes") past = true;
            return moved;
        } );
        this.nodes = list;
        this.parsedNodes += again.entries.length;
        this.id = d.id;
        this.text = text;
        this.doc = doc as unknown as GraphDocument;
        return this.doc;
    }

    // the whole text parsed, and where its entries lie when it is laid out as JSON.stringify writes it
    private whole( id : number, text : string ) : GraphDocument {
        const doc = JSON.parse( text ) as GraphDocument;
        this.parsedWhole++;
        this.id = id; this.text = text; this.doc = doc;
        this.top = null; this.nodes = [];
        const o = doc as unknown as { [key : string] : unknown }, nodes = o.nodes;
        if (typeof nodes != "object" || nodes == null || Array.isArray( nodes )) return doc;
        const top = entriesOf( o, 1 );
        if (`{${top.text}}` !== text) return doc;
        const at = top.entries.find( e => e.key == "nodes" );
        if (at == null) return doc;
        const inner = entriesOf( nodes as { [key : string] : unknown }, at.start + `${JSON.stringify( "nodes" )}:{`.length );
        this.top = top.entries;
        this.nodes = inner.entries;
        return doc;
    }
}
