// What the editor shows of a value on its node (#175): the readouts of the types that have no place in space (D-10), the
// Preview toggles of the types that have, the document's `view.preview` the toggles are kept in, and the card a drawn value
// gets under the pointer. The words are the UI spec's (04-UI-SPEC.md). Pure (no DOM, no React, no three.js), so the tests run
// it in Node, as they run editor/meshes.ts.
import type { GraphValue } from "../src/index.js";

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
