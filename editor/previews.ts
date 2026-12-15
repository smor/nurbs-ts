// The colours and the accessible name of the previews of a graph's values (#175, D-10). The previews themselves (a point, a
// vector, a plane, a curve, a surface and a mesh, at the sizes and in the colours of 04-UI-SPEC.md) are drawn by the drawing
// adapter, packages/draw-three (src/Overlay.ts), since #195.
import type { DrawTokens } from "@nurbs-ts/draw-three";

/** The colours of the previews, read from the CSS tokens (`--w-placement`, `--w-curve`, `--w-text`, `--solid`, `--ink`, `--panel`). */
export type Tokens = DrawTokens;
// the light theme's values, used when a token is missing (a page that does not define them)
const FALLBACK : Tokens = { placement : "#3d24a8", curve : "#0a9275", text : "#a81f6e", solid : "#8fa7bf", ink : "#1b2430", panel : "#ffffff" };

/** Reads the preview colours from a computed style (`getComputedStyle( document.documentElement )`, or a stand-in in a test). */
export function tokens( style : { getPropertyValue( name : string ) : string } ) : Tokens {
    const read = ( name : string, fallback : string ) => style.getPropertyValue( name ).trim() || fallback;
    return { placement : read( "--w-placement", FALLBACK.placement ), curve : read( "--w-curve", FALLBACK.curve ), text : read( "--w-text", FALLBACK.text ),
        solid : read( "--solid", FALLBACK.solid ), ink : read( "--ink", FALLBACK.ink ), panel : read( "--panel", FALLBACK.panel ) };
}

/** The 3D view's accessible name: `3D view of the shown solid and 3 previews` while previews are drawn, the released name otherwise. */
export const viewLabel = ( n : number ) : string => n > 0 ? `3D view of the shown solid and ${n} ${n == 1 ? "preview" : "previews"}` : "3D view of the shown solid";

