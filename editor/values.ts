// What the editor shows of a value on its node (#175): the readouts of the types that have no place in space (D-10), the
// Preview toggles of the types that have, the document's `view.preview` the toggles are kept in, and the card a drawn value
// gets under the pointer. The words are the UI spec's (04-UI-SPEC.md). Pure (no DOM, no React, no three.js), so the tests run
// it in Node, as they run editor/meshes.ts.
import type { GraphDocument, GraphValue, WireType } from "../src/index.js";

/** The longest a text readout is, in code points; a longer text is cut and ends in "…" (its title holds the whole text). */
export const READOUT_CODE_POINTS = 24;

/** What a value reads as on its output row (`.out-value`). */
export interface Readout {
    /** The text shown. */
    text : string;
    /** The whole value, for a `title` (the text and the colour are never cut here). */
    title : string;
    /** `on` or `off`: the existing status pill's class (a boolean); the text is drawn in it. */
    pill? : "on" | "off";
    /** `#rrggbb`: the colour of a non-interactive swatch drawn before the text. Set only when the value matches `#rrggbb`. */
    swatch? : string;
}

// the one form a colour may be used as a CSS colour in: the library checked it, and the editor checks again before use (T-04-11)
const HEX = /^#[0-9a-fA-F]{6}$/;

// the text cut at READOUT_CODE_POINTS code points (Array.from walks code points, so a surrogate pair is never split)
const cut = ( s : string ) : string => {
    const points = Array.from( s );
    return points.length > READOUT_CODE_POINTS ? points.slice( 0, READOUT_CODE_POINTS ).join( "" ) + "…" : s;
};
/** The key a value is looked up by, from its node and port (a NUL joins them, which neither may hold, so no two pairs share a key). */
export const valueKey = ( node : string, port : string ) : string => node + "\u0000" + port;
const finite = ( x : unknown ) : x is number => typeof x == "number" && isFinite( x );

/**
 * What a value reads as on its node's output row, or null when the row shows nothing: a domain `0 → 12.5` (title `domain from 0
 * to 12.5`), an integer its digits, a boolean the pill `true` (on) or `false` (off), a text its first 24 code points then `…`
 * (title: the whole text), a colour its hex with a swatch. Nothing (null) for a value not yet evaluated, for one that failed
 * (`error`: the node's status says why), for a value of the wrong shape for its type, and for every type that is drawn or that
 * has its own control. The text is plain text for the page to render as text; the swatch is set only for `#rrggbb`, so a colour
 * is never used as CSS unless it is one (T-04-11).
 */
export function readout( v : Pick<GraphValue, "type" | "value" | "error"> | null | undefined ) : Readout | null {
    if (v == null || v.error != null || v.value === undefined) return null;
    const x = v.value;
    switch (v.type) {
        case "domain": {
            if (!Array.isArray( x ) || x.length != 2 || !finite( x[0] ) || !finite( x[1] )) return null;
            return { text : `${x[0]} → ${x[1]}`, title : `domain from ${x[0]} to ${x[1]}` };
        }
        case "integer": {
            if (typeof x != "number" || !Number.isInteger( x )) return null;
            return { text : String( x ), title : String( x ) };
        }
        case "boolean": {
            if (typeof x != "boolean") return null;
            return { text : String( x ), title : String( x ), pill : x ? "on" : "off" };
        }
        case "text": {
            if (typeof x != "string") return null;
            return { text : cut( x ), title : x };
        }
        case "colour": {
            if (typeof x != "string") return null;
            return HEX.test( x ) ? { text : x, title : x, swatch : x } : { text : cut( x ), title : x };
        }
        default: return null;
    }
}

/**
 * The note an output row shows when the library changed what its node wrote (`GraphValue.warning`: a plane made unit and
 * square, the owner's decision of 2026-12-01 on #175), or null: `text` is the short word on the row, `title` the whole reason.
 * A value that failed shows its error instead, so it has no note.
 */
export function warningOf( v : Pick<GraphValue, "warning" | "error"> | null | undefined ) : { text : string, title : string } | null {
    if (v == null || v.error != null || v.warning == null || v.warning == "") return null;
    return { text : "adjusted", title : v.warning };
}

// ---------------------------------------------------------------- previews
/**
 * The types a Preview toggle is drawn for: the ones that have a place in space and whose value is not a solid (a solid has Show).
 * Spec order. A domain, an integer, a boolean, a text and a colour have none: they read out on the node instead (`readout`).
 */
export const PREVIEWABLE : ReadonlyArray<WireType> = Object.freeze<Array<WireType>>( ["point", "vector", "plane", "curve", "surface", "mesh"] );

/** Whether an output of this type gets a Preview toggle. */
export const isPreviewable = ( type : string ) : boolean => (PREVIEWABLE as ReadonlyArray<string>).includes( type );

/** What a Preview toggle reads and says (`.show` look, `aria-pressed`). */
export interface PreviewToggle {
    /** The one visible word: `Preview`, or `Previewing` when on (the state is in the text, not only the fill). */
    text : string;
    /** The accessible name, which carries the noun: `Preview curve (curve)`, `Previewing curve (curve)`. */
    label : string;
    /** What it does, or why it does nothing on the shelf. */
    title : string;
    /** `aria-pressed`. */
    pressed : boolean;
    /** True on the shelf, where previews are not drawn. */
    disabled : boolean;
}

/**
 * The toggle of an output row: `portLabel` is the output's label as the row shows it and `type` its type. `on` is whether
 * the node is in the document's `view.preview`. On the shelf (`onShelf`) the toggle keeps its state and is disabled.
 */
export function previewToggle( portLabel : string, type : string, on : boolean, onShelf : boolean = false ) : PreviewToggle {
    const word = on ? "Previewing" : "Preview";
    return { text : word, label : `${word} ${portLabel} (${type})`, pressed : on, disabled : onShelf,
        title : onShelf ? "Previews are not drawn on the shelf" : `Draw this ${type} in the 3D view, with the shown solid` };
}

// the ids a document previews (a hand-written `preview` that is not a list previews nothing)
const previewed = ( doc : Pick<GraphDocument, "view"> ) : Array<unknown> => {
    const p = doc.view?.preview;
    return Array.isArray( p ) ? p : [];
};

/** Whether the node is in the document's `view.preview`. */
export const previewing = ( doc : Pick<GraphDocument, "view">, id : string ) : boolean => previewed( doc ).includes( id );

/**
 * Turns a node's preview on or off in the document's `view.preview` (a list of node ids, in the order they were turned on, each
 * once), creating `view` and `preview` when missing. It changes nothing else: the state of a preview lives in the document's
 * free-form `view` and never in anything that is built (docs/formats.md, "Stability"). Returns whether the preview is now on.
 */
export function togglePreview( doc : GraphDocument, id : string ) : boolean {
    const list = previewed( doc ), on = !list.includes( id );
    doc.view = doc.view ?? {};
    doc.view.preview = on ? [...list, id] : list.filter( x => x !== id );
    return on;
}

/** What the card under the pointer says of a drawn value: the kind word, the persistent name and a detail, and all of it as one line. */
export interface HoverCard {
    /** `point`, `curve`, `surface`, `mesh`, `vector`, `plane`: the kind word. */
    kind : string;
    /** The value's persistent name, for the kinds that show it (a point and a curve). */
    name? : string;
    /** `12 triangles` for a mesh, `1, 2, 3` for a vector. */
    detail? : string;
    /** The card as one line: `point tip`, `mesh · 12 triangles`, `vector 1, 2, 3`. */
    text : string;
}

/**
 * The card of a drawn value (the spec's "Hover and pick"): `point` and `curve` with the persistent name, `surface`, `plane`,
 * `mesh · 12 triangles`, `vector` with its components. Without a name only the kind word, without a count or components (a
 * value that has none, or the wrong shape) no detail.
 */
export function hoverCard( v : Pick<GraphValue, "type" | "value"> & { name? : string } ) : HoverCard {
    const kind : string = v.type, name = typeof v.name == "string" && v.name != "" ? v.name : undefined;
    const x = v.value;
    if (kind == "point" || kind == "curve") return { kind : kind, ...(name != null ? { name : name } : {}), text : name != null ? `${kind} ${name}` : kind };
    if (kind == "mesh") {
        const n = typeof x == "object" && x != null ? (x as { triangles? : unknown }).triangles : undefined;
        if (typeof n != "number" || !Number.isInteger( n ) || n < 0) return { kind : kind, text : kind };
        const detail = `${n} ${n == 1 ? "triangle" : "triangles"}`;
        return { kind : kind, detail : detail, text : `${kind} \u00b7 ${detail}` };
    }
    if (kind == "vector") {
        if (!Array.isArray( x ) || x.length != 3 || !x.every( finite )) return { kind : kind, text : kind };
        const detail = x.join( ", " );
        return { kind : kind, detail : detail, text : `${kind} ${detail}` };
    }
    return { kind : kind, text : kind };
}
