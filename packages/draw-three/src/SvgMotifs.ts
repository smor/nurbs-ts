// Motifs drawn from SVG (#650, slice 5; from the exact view spike #614): a frieze's motif can be any SVG, given whole
// ("<svg ...>") or as one path's data ("M 10 90 C ..."), stretched over one repeat of the band. Each SVG is drawn once by
// the browser into a cell of an atlas, a canvas of cells in rows; a shader reads the cell's alpha as the share of the
// repeat the motif covers and paints it in the layer's colour. An SVG is drawn as an image, which runs none of its scripts.
// Each renderer has its own atlas (a texture belongs to one WebGL context). An atlas holds the SVGs its view's looks wear
// now and no others (`keep`): its cells, their order and their size follow from those alone, never from what was drawn
// before. It has no cap on their number: its cells are halved only when the next row would pass the device's largest
// texture or the canvas's largest area (XV-18; the spike's global atlas of 8 cells drew nothing for a ninth SVG).
import * as THREE from "three";

/** The side of a cell, in pixels, while the atlas fits the device's largest texture and SVG_AREA at that side. */
const CELL = 256;
/**
 * The largest area of the atlas's canvas, in pixels: 4096 x 4096, the largest a 2D canvas may have on Safari for iOS (its
 * limit is 16,777,216 pixels; desktop browsers allow more). Past it a browser gives no 2D context at all.
 */
export const SVG_AREA = 4096 * 4096;
/**
 * The motif number of the atlas's first SVG: an SVG motif is SVG_BASE + its index (the built-in motifs are below it, and
 * `MOTIF_NONE` of `Looks`, which covers nothing, just below).
 */
export const SVG_BASE = 100;
/** The motif number an SVG takes when the browser gives the atlas no canvas to draw it on: a plain band (motif 0). */
const SVG_UNDRAWN = 0;

/** Where an atlas's cells lie: the side of a cell in pixels, and how many columns and rows of cells. */
export interface SvgLayout { cell : number; columns : number; rows : number }

/**
 * The layout of an atlas of n cells within a texture of at most `max` pixels a side and `area` pixels in all: cells of
 * `CELL` pixels, as many in a row as fit, and as many rows as needed; while the rows would pass `max` or the whole would
 * pass `area`, the cells' side is halved. A cell is never smaller than one pixel.
 *
 * @param n how many cells (at least 1 is laid out)
 * @param max the device's largest texture side (MAX_TEXTURE_SIZE)
 * @param area the canvas's largest area in pixels (SVG_AREA by default)
 */
export function svgLayout( n : number, max : number, area : number = SVG_AREA ) : SvgLayout {
    const count = Math.max( 1, Math.floor( n ) );
    let cell = CELL;
    for (;;) {
        const columns = Math.max( 1, Math.min( count, Math.floor( max / cell ) ) ), rows = Math.ceil( count / columns );
        if ((rows * cell <= max && columns * rows * cell * cell <= area) || cell <= 1) return { cell, columns, rows };
        cell /= 2;
    }
}

/** An atlas of SVG motifs for one renderer: `createSvgAtlas`. */
export interface SvgAtlas {
    /**
     * The motif number of an SVG: its cell (drawn once the browser has read it: `changed` is called then);
     * `SVG_BASE - 1` (`MOTIF_NONE`: nothing) for an empty text or one the browser could not read; a plain band (0) when
     * the browser gives no canvas (no browser, Node, or past its canvas limits), so that the frieze stays visible. An SVG
     * not yet kept is added after the others (`keep` lays them out afresh).
     */
    motif( svg : string ) : number;
    /** The motif number of an SVG kept now, as `motif` gives it, without adding one not kept (`MOTIF_NONE` then). */
    find( svg : string ) : number;
    /**
     * Holds exactly these SVGs (those the view's looks wear now, in their order): the others are dropped, and the cells
     * are laid out afresh from these alone (their numbers then change: `version` grows, and a material reads its motif
     * numbers again before each draw).
     */
    keep( svgs : Iterable<string> ) : void;
    /** Grows each time the SVGs' motif numbers change (`keep`, or a canvas refused). */
    version() : number;
    /** The cells in use and their side in pixels; why the atlas cannot draw, or null. */
    state() : { cells : number, cell : number, failure : string | null };
    /** The uniforms `SVG_GLSL` reads (`uSvgMotifs`, the texture; `uSvgGrid`, the layout), the same objects for the atlas's life. */
    uniforms : { uSvgMotifs : { value : THREE.Texture }, uSvgGrid : { value : THREE.Vector4 } };
    /** Resolves once every SVG kept is drawn in its cell, or known unreadable. */
    ready() : Promise<void>;
    dispose() : void;
}

// the SVG document of a motif: as given when it is one, else one path of that data, filled, over a 100 x 100 box
const documentOf = ( svg : string ) : string => {
    const s = svg.trim();
    if (/^<svg[\s>]/i.test( s )) return /xmlns=/.test( s ) ? s : s.replace( /^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"' );
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${s.replace( /["<>&]/g, "" )}" fill="#fff"/></svg>`;
};

/** The SVG motifs a list of looks wears, in order, each once (their `svg` texts, trimmed). */
export function svgsOf( looks : ReadonlyArray<{ kind : string, values : { [k : string] : unknown } }> | null | undefined ) : Array<string> {
    const out : Array<string> = [];
    for (const l of looks ?? []) {
        if (l.kind == "band" || l.values.motif != "svg") continue;
        const s = typeof l.values.svg == "string" ? l.values.svg.trim() : "";
        if (s != "" && !out.includes( s )) out.push( s );
    }
    return out;
}

/**
 * Makes an atlas of SVG motifs for one renderer.
 *
 * @param maxTextureSize the renderer's largest texture side (MAX_TEXTURE_SIZE)
 * @param changed called after a cell is drawn, or the atlas changed: the view is to be drawn again
 */
export function createSvgAtlas( maxTextureSize : number, changed : () => void ) : SvgAtlas {
    const browser = typeof document != "undefined" && typeof Image != "undefined";
    // the SVGs kept, in cell order; each one's image once read (null while it loads, false when it could not be read)
    let order : Array<string> = [];
    const images = new Map<string, HTMLImageElement | null | false>();
    let layout = svgLayout( 1, maxTextureSize ), canvas : HTMLCanvasElement | null = null, pending : Array<Promise<void>> = [];
    let version = 0, failure : string | null = browser ? null : "no browser to draw SVG in";
    const grid = new THREE.Vector4( layout.columns, layout.rows, layout.cell, 0 );
    const textureOf = ( c : HTMLCanvasElement | null ) : THREE.Texture => {
        if (c == null) {
            // (no canvas: one clear texel, read by no motif)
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
        if (!browser || failure != null) return;
        const w = layout.columns * layout.cell, h = layout.rows * layout.cell;
        let fresh = false;
        if (canvas == null || canvas.width != w || canvas.height != h) {
            canvas ??= document.createElement( "canvas" );
            canvas.width = w; canvas.height = h;
            fresh = true;
        }
        const g = canvas.getContext( "2d" );
        if (g == null) {
            // (past the browser's canvas limits: the friezes are drawn as plain bands, and the reason is kept and said once)
            failure = `the browser gave no canvas of ${String( w )} x ${String( h )} pixels for the SVG motifs`;
            console.warn( "nurbs-ts: " + failure + "; they are drawn as plain bands" );
            version++;
            changed();
            return;
        }
        g.clearRect( 0, 0, w, h );
        order.forEach( ( s, i ) => {
            const im = images.get( s );
            if (im == null || im === false) return;
            g.drawImage( im, (i % layout.columns) * layout.cell, Math.floor( i / layout.columns ) * layout.cell, layout.cell, layout.cell );
        } );
        if (fresh) { uniforms.uSvgMotifs.value.dispose(); uniforms.uSvgMotifs.value = textureOf( canvas ); }
        else uniforms.uSvgMotifs.value.needsUpdate = true;
        grid.set( layout.columns, layout.rows, layout.cell, 0 );
        changed();
    };
    const load = ( s : string ) => {
        if (images.has( s )) return;
        images.set( s, null );
        const img = new Image();
        pending.push( new Promise<void>( resolve => {
            img.onload = () => { if (images.has( s )) { images.set( s, img ); paint(); } resolve(); };
            img.onerror = () => { if (images.has( s )) { images.set( s, false ); changed(); } resolve(); };
        } ) );
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent( documentOf( s ) );
    };
    const relayout = () => { layout = svgLayout( order.length, maxTextureSize ); paint(); };
    return {
        motif( svg ) {
            const s = svg.trim();
            if (s == "") return SVG_BASE - 1;
            if (failure != null) return SVG_UNDRAWN;
            let i = order.indexOf( s );
            if (i < 0) { order.push( s ); i = order.length - 1; load( s ); relayout(); }
            return images.get( s ) === false ? SVG_BASE - 1 : SVG_BASE + i;
        },
        find( svg ) {
            const s = svg.trim(), i = order.indexOf( s );
            if (s == "" || i < 0) return SVG_BASE - 1;
            if (failure != null) return SVG_UNDRAWN;
            return images.get( s ) === false ? SVG_BASE - 1 : SVG_BASE + i;
        },
        keep( svgs ) {
            const next : Array<string> = [];
            for (const x of svgs) { const s = x.trim(); if (s != "" && !next.includes( s )) next.push( s ); }
            if (next.length == order.length && next.every( ( s, i ) => order[i] == s )) return;
            order = next;
            // (a canvas refused for more cells may be given for these)
            if (browser) failure = null;
            for (const s of [...images.keys()]) if (!order.includes( s )) images.delete( s );
            if (failure == null) for (const s of order) load( s );
            version++;
            relayout();
        },
        version() { return version; },
        state() { return { cells : order.length, cell : layout.cell, failure }; },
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
