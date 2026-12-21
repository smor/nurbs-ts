// Motifs drawn from SVG (#650, slice 5; from the exact view spike #614): a frieze's motif can be any SVG, given whole
// ("<svg ...>") or as one path's data ("M 10 90 C ..."), stretched over one repeat of the band. Each SVG is drawn once by
// the browser into a cell of an atlas, a canvas of cells in rows; a shader reads the cell's alpha as the share of the
// repeat the motif covers and paints it in the layer's colour. An SVG is drawn as an image, which runs none of its scripts.
// Each renderer has its own atlas (a texture belongs to one WebGL context), and an atlas has no cap: it grows by rows as
// SVGs come, and halves its cells' side when the next row would pass the device's largest texture (XV-18; the spike's
// global atlas of 8 cells drew nothing for a ninth SVG, silently).
import * as THREE from "three";

/** The side of a cell, in pixels, while the atlas fits the device's largest texture at that side. */
const CELL = 256;
/**
 * The motif number of the atlas's first SVG: an SVG motif is SVG_BASE + its index (the built-in motifs are below it, and
 * `MOTIF_NONE` of `Looks`, which covers nothing, just below).
 */
export const SVG_BASE = 100;

/** Where an atlas's cells lie: the side of a cell in pixels, and how many columns and rows of cells. */
export interface SvgLayout { cell : number; columns : number; rows : number }

/**
 * The layout of an atlas of n cells within a texture of at most `max` pixels a side: cells of `CELL` pixels, as many in a
 * row as fit, and as many rows as needed; while the rows would pass `max`, the cells' side is halved. A cell is never
 * smaller than one pixel, and every cell fits (n up to max² cells).
 *
 * @param n how many cells (at least 1 is laid out)
 * @param max the device's largest texture side (MAX_TEXTURE_SIZE)
 */
export function svgLayout( n : number, max : number ) : SvgLayout {
    const count = Math.max( 1, Math.floor( n ) );
    let cell = CELL;
    for (;;) {
        const columns = Math.max( 1, Math.min( count, Math.floor( max / cell ) ) ), rows = Math.ceil( count / columns );
        if (rows * cell <= max || cell <= 1) return { cell, columns, rows };
        cell /= 2;
    }
}

/** An atlas of SVG motifs for one renderer: `createSvgAtlas`. */
export interface SvgAtlas {
    /**
     * The motif number of an SVG: its cell (drawn once the browser has read it: `changed` is called then), or
     * `SVG_BASE - 1` (`MOTIF_NONE`: nothing) for an empty text, one the browser could not read, or no browser (Node).
     */
    motif( svg : string ) : number;
    /** The uniforms `SVG_GLSL` reads (`uSvgMotifs`, the texture; `uSvgGrid`, the layout), the same objects for the atlas's life. */
    uniforms : { uSvgMotifs : { value : THREE.Texture }, uSvgGrid : { value : THREE.Vector4 } };
    /** Resolves once every SVG asked for so far is drawn in its cell, or known unreadable. */
    ready() : Promise<void>;
    dispose() : void;
}

// the SVG document of a motif: as given when it is one, else one path of that data, filled, over a 100 x 100 box
const documentOf = ( svg : string ) : string => {
    const s = svg.trim();
    if (/^<svg[\s>]/i.test( s )) return /xmlns=/.test( s ) ? s : s.replace( /^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"' );
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${s.replace( /["<>&]/g, "" )}" fill="#fff"/></svg>`;
};

/**
 * Makes an atlas of SVG motifs for one renderer.
 *
 * @param maxTextureSize the renderer's largest texture side (MAX_TEXTURE_SIZE)
 * @param changed called after a cell is drawn, or the atlas grew: the view is to be drawn again
 */
export function createSvgAtlas( maxTextureSize : number, changed : () => void ) : SvgAtlas {
    const browser = typeof document != "undefined" && typeof Image != "undefined";
    // the SVGs by their text: their index, and their image once read (null while it loads, false when it could not be read)
    const known = new Map<string, number>(), images : Array<HTMLImageElement | null | false> = [];
    let layout = svgLayout( 1, maxTextureSize ), canvas : HTMLCanvasElement | null = null, pending : Array<Promise<void>> = [];
    const grid = new THREE.Vector4( layout.columns, layout.rows, layout.cell, 0 );
    const textureOf = ( c : HTMLCanvasElement | null ) : THREE.Texture => {
        if (c == null) {
            // (no browser: one clear texel, read by no motif)
            const clear = new THREE.DataTexture( new Uint8Array( 4 ), 1, 1 );
            clear.needsUpdate = true;
            return clear;
        }
        const t = new THREE.CanvasTexture( c );
        t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
        t.colorSpace = THREE.NoColorSpace;
        return t;
    };
    const uniforms = { uSvgMotifs : { value : textureOf( null ) }, uSvgGrid : { value : grid } };
    // draws every image read into its cell, on a canvas of the layout's size; a new texture when the size changed (a
    // texture's size is fixed once it is on the GPU)
    const paint = () => {
        if (!browser) return;
        const w = layout.columns * layout.cell, h = layout.rows * layout.cell;
        let fresh = false;
        if (canvas == null || canvas.width != w || canvas.height != h) {
            canvas ??= document.createElement( "canvas" );
            canvas.width = w; canvas.height = h;
            fresh = true;
        }
        const g = canvas.getContext( "2d" );
        if (g == null) return;
        g.clearRect( 0, 0, w, h );
        images.forEach( ( im, i ) => {
            if (im == null || im === false) return;
            g.drawImage( im, (i % layout.columns) * layout.cell, Math.floor( i / layout.columns ) * layout.cell, layout.cell, layout.cell );
        } );
        if (fresh) { uniforms.uSvgMotifs.value.dispose(); uniforms.uSvgMotifs.value = textureOf( canvas ); }
        else uniforms.uSvgMotifs.value.needsUpdate = true;
        grid.set( layout.columns, layout.rows, layout.cell, 0 );
        changed();
    };
    return {
        motif( svg ) {
            const s = svg.trim();
            if (s == "" || !browser) return SVG_BASE - 1;
            const i = known.get( s );
            if (i != null) return images[i] === false ? SVG_BASE - 1 : SVG_BASE + i;
            const index = images.length;
            known.set( s, index );
            images.push( null );
            const next = svgLayout( images.length, maxTextureSize );
            const grows = next.cell != layout.cell || next.columns != layout.columns || next.rows != layout.rows;
            layout = next;
            if (grows) paint();
            const img = new Image();
            pending.push( new Promise<void>( resolve => {
                img.onload = () => { images[index] = img; paint(); resolve(); };
                img.onerror = () => { images[index] = false; changed(); resolve(); };
            } ) );
            img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent( documentOf( s ) );
            return SVG_BASE + index;
        },
        uniforms,
        async ready() {
            while (pending.length > 0) { const p = pending; pending = []; await Promise.all( p ); }
        },
        dispose() { uniforms.uSvgMotifs.value.dispose(); },
    };
}

/**
 * The GLSL of `lookSvg`, an SVG motif's cover read from the atlas (`SvgAtlas.uniforms`): the cell of the motif's index, in
 * columns from the left and rows from the top of the canvas (the texture is flipped: rows from the bottom), (u, v) kept
 * half a texel inside the cell so that its neighbours do not bleed in.
 */
export const SVG_GLSL = /* glsl */`
uniform sampler2D uSvgMotifs;
uniform vec4 uSvgGrid;
float lookSvg( int kind, float u, float v ) {
    int i = kind - ${String( SVG_BASE )}, columns = int( uSvgGrid.x + 0.5 ), rows = int( uSvgGrid.y + 0.5 );
    if (i < 0 || i >= columns * rows) return 0.0;
    float inset = 0.5 / uSvgGrid.z;
    vec2 c = vec2( float( i % columns ), float( rows - 1 - i / columns ) );
    return textureLod( uSvgMotifs, ( c + clamp( vec2( u, v ), inset, 1.0 - inset ) ) / uSvgGrid.xy, 0.0 ).a;
}
`;
