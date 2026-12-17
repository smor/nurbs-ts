// The exact curves' page (#255): one curve value previewed by `createDrawing`, as the editor previews it, seen from a
// camera the spec gives, for the pixel test (testDrawCurves.cjs). Exposes `window.curves`.
import { createDrawing } from "../src/index.js";
import type { DrawCamera, Drawing, DrawValue } from "../src/index.js";
import { FOV, TAN_HALF_FOV } from "../../../editor/fit.js";

const TOKENS = { placement : "#3d24a8", curve : "#0a9275", text : "#a81f6e", solid : "#8fa7bf", ink : "#1b2430", panel : "#ffffff" };
const el = document.getElementById( "host" )!;
const draw : Drawing = createDrawing( el, { maxPixelRatio : 2, exposure : 1.05, fov : FOV, tanHalfFov : TAN_HALF_FOV,
    solid : { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 }, labelsClass : "labels" } );
draw.solid( null, undefined, { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 } );

interface Spec {
    /** the value: a curve's exact form (`value`, left out to draw only its polyline, as before #255) and its polyline */
    value? : unknown;
    polyline : Array<number>;
    camera : DrawCamera;
}

const toBase64 = ( a : Uint8Array ) : string => {
    let s = "";
    for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode( ...a.subarray( i, i + 0x8000 ) );
    return btoa( s );
};

(window as unknown as { curves : unknown }).curves = {
    draw( spec : Spec ) {
        // (without its exact form, the value is one the drawing cannot read as a NURBS curve, as a function curve is: its polyline is drawn)
        const v : DrawValue = { name : "c", type : "curve", value : spec.value ?? {}, preview : { polyline : Float32Array.from( spec.polyline ) } };
        draw.previews( [v], TOKENS );
        return this.look( spec.camera );
    },
    // the same previews from another camera, as a zoom with the wheel does: nothing is built again
    look( camera : DrawCamera ) {
        draw.camera( camera );
        const image = draw.toImage();
        return { width : image.width, height : image.height, data : toBase64( image.data ) };
    },
    // what the pointer picks at these client coordinates: "curve" for the previewed curve, else null
    pick( x : number, y : number ) : string | null {
        const p = draw.pick( x, y );
        return p != null && p.kind == "preview" ? "curve" : null;
    },
};
