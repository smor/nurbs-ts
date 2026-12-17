// The exact shading's page (#256): one part drawn by `createDrawing` as the editor draws its solid, with or without its
// exact data, from a camera the spec gives, in a shading the spec names, for testDrawExact.cjs. Exposes `window.exact`.
import { createDrawing } from "../src/index.js";
import type { DrawCamera, DrawExact, DrawLook, DrawPart, DrawShading, Drawing } from "../src/index.js";
import { FOV, TAN_HALF_FOV } from "../../../editor/fit.js";

// what three.js reports as errors (a shader that does not compile is logged, not thrown)
const errors : Array<string> = [];
const consoleError = console.error.bind( console );
console.error = ( ...a : Array<unknown> ) => { errors.push( a.map( x => String( x ) ).join( " " ).slice( 0, 2000 ) ); consoleError( ...a ); };

const el = document.getElementById( "host" )!;
const PLAIN = { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 };
const draw : Drawing = createDrawing( el, { maxPixelRatio : 2, exposure : 1.05, fov : FOV, tanHalfFov : TAN_HALF_FOV, solid : PLAIN, labelsClass : "labels" } );

interface RawPart {
    names : Array<string>; position : Array<number>; normal : Array<number>; face : Array<number>; index : Array<number>;
    exact? : { cornerUV : Array<number>, brepFace : Array<number>, faces : DrawExact["faces"] };
}

const toBase64 = ( a : Uint8Array ) : string => {
    let s = "";
    for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode( ...a.subarray( i, i + 0x8000 ) );
    return btoa( s );
};

(window as unknown as { exact : unknown }).exact = {
    // the part, drawn as the editor's solid (with its exact data unless `plain`), in `looks` if given
    part( raw : RawPart, plain : boolean, looks? : Array<DrawLook> ) {
        const part : DrawPart = { names : raw.names, vertices : { position : Float32Array.from( raw.position ), normal : Float32Array.from( raw.normal ), face : Float32Array.from( raw.face ) },
            index : Uint32Array.from( raw.index ) };
        if (!plain && raw.exact != null) part.exact = { cornerUV : Float32Array.from( raw.exact.cornerUV ), brepFace : Uint32Array.from( raw.exact.brepFace ), faces : raw.exact.faces };
        draw.solid( part, looks, PLAIN );
    },
    // the errors logged so far
    errors() { return errors.slice(); },
    // the picture from this camera in this shading
    look( camera : DrawCamera, shading : DrawShading, aliased? : boolean ) {
        draw.shading( shading );
        draw.camera( camera );
        const image = draw.toImage( { aliased : aliased === true } );
        return { width : image.width, height : image.height, data : toBase64( image.data ) };
    },
};
