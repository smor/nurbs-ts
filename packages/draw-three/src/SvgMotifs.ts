// Motifs drawn from SVG (#614, the exact view spike): a frieze's motif can be any SVG, given whole ("<svg ...>") or as
// one path's data ("M 10 90 C ..."), stretched over one repeat of the band. Each SVG is drawn once by the browser into a
// cell of an atlas (a canvas of SLOTS cells side by side); a shader reads the cell's alpha as the share of the repeat the
// motif covers, and paints it in the layer's colour. An SVG is drawn as an image, which runs none of its scripts.
import * as THREE from "three";

/** How many different SVG motifs the atlas holds; past that, an SVG motif covers nothing. */
const SVG_SLOTS = 8;
/** The side of a cell, in pixels. */
const CELL = 256;
/** The motif number of the atlas's first cell: SVG motifs are SVG_BASE + their cell (the built-in motifs are below it). */
export const SVG_BASE = 100;
/** The motif number that covers nothing: an SVG past the atlas's cells, or one the browser could not draw. */
const SVG_NONE = 99;

const slots = new Map<string, number>();
const listeners = new Set<() => void>();
let canvas : HTMLCanvasElement | null = null;

const atlas = () : HTMLCanvasElement => {
    if (canvas == null) {
        canvas = document.createElement( "canvas" );
        canvas.width = CELL * SVG_SLOTS; canvas.height = CELL;
    }
    return canvas;
};

// the SVG document of a motif: as given when it is one, else one path of that data, filled, over a 100 x 100 box
const documentOf = ( svg : string ) : string => {
    const s = svg.trim();
    if (/^<svg[\s>]/i.test( s )) return /xmlns=/.test( s ) ? s : s.replace( /^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"' );
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${s.replace( /["<>&]/g, "" )}" fill="#fff"/></svg>`;
};

/**
 * The motif number of an SVG motif: its cell in the atlas, drawn when the browser has read it (the listeners are told
 * then), or SVG_NONE when the atlas is full or the text is empty.
 */
export function svgMotif( svg : string ) : number {
    const s = svg.trim();
    // (no browser, as in a test's Node: nothing draws the SVG, and it covers nothing)
    if (s == "" || typeof Image == "undefined") return SVG_NONE;
    const known = slots.get( s );
    if (known != null) return known < 0 ? SVG_NONE : SVG_BASE + known;
    if (slots.size >= SVG_SLOTS) return SVG_NONE;
    const slot = slots.size;
    slots.set( s, slot );
    const img = new Image();
    img.onload = () => {
        const g = atlas().getContext( "2d" );
        if (g == null) return;
        g.clearRect( slot * CELL, 0, CELL, CELL );
        g.drawImage( img, slot * CELL, 0, CELL, CELL );
        for (const f of listeners) f();
    };
    img.onerror = () => { slots.set( s, -1 ); for (const f of listeners) f(); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent( documentOf( s ) );
    return SVG_BASE + slot;
}

/**
 * A texture of the atlas for one renderer, kept up to date: `changed` is called after a cell is drawn (draw again then).
 * Returns the texture and a function that stops the updates. With no browser document (a test's Node), the texture is
 * one clear texel: no SVG motif is drawn there (`svgMotif` gives SVG_NONE).
 */
export function svgAtlasTexture( changed : () => void ) : { texture : THREE.Texture, stop : () => void } {
    if (typeof document == "undefined") {
        const clear = new THREE.DataTexture( new Uint8Array( 4 ), 1, 1 );
        clear.needsUpdate = true;
        return { texture : clear, stop : () => {} };
    }
    const texture = new THREE.CanvasTexture( atlas() );
    texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = false;
    texture.colorSpace = THREE.NoColorSpace;
    const f = () => { texture.needsUpdate = true; changed(); };
    listeners.add( f );
    return { texture, stop : () => { listeners.delete( f ); } };
}

/** The GLSL that reads an SVG motif's cover: `uSvgMotifs` is the atlas's texture. */
export const SVG_GLSL = /* glsl */`
uniform sampler2D uSvgMotifs;
float lookSvg( int kind, float u, float v ) {
    return textureLod( uSvgMotifs, vec2( ( float( kind - ${String( SVG_BASE )} ) + clamp( u, 0.002, 0.998 ) ) / ${SVG_SLOTS.toFixed( 1 )}, clamp( v, 0.002, 0.998 ) ), 0.0 ).a;
}
`;
