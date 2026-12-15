// The data of one drawing spec, sent to the page as JSON (typed arrays as plain arrays) and made typed again here.
import type { DrawLook, DrawMaterial, DrawPart, DrawTokens, DrawValue } from "../src/index.js";

export interface Spec {
    part : { names : Array<string>, position : Array<number>, normal : Array<number>, face : Array<number>, index : Array<number> };
    looks : Array<DrawLook>;
    plain : DrawMaterial;
    tokens : DrawTokens;
    values : Array<{ name : string, type : string, value? : unknown, preview? : { polyline? : Array<number>, pos? : Array<number>, idx? : Array<number>, loops? : Array<Array<number>> } }>;
}

/** A shelf as the specs send it: the pieces (each an output's part, in the order they are put) and the layout of them. */
export interface ShelfData {
    pieces : Array<{ name : string, part : Spec["part"], looks : Array<DrawLook> }>;
    plain : DrawMaterial;
    layout : { move : { [name : string] : [number, number, number] }, rows : Array<{ label : string, note? : string, z : number, height : number }>,
        columns : Array<{ label : string, x : number, width : number }>, size : [number, number] };
}

const partOf = ( p : Spec["part"] ) : DrawPart => ({ names : p.names, vertices : { position : new Float32Array( p.position ), normal : new Float32Array( p.normal ),
    face : new Float32Array( p.face ) }, index : new Uint32Array( p.index ) });

export function reviveShelf( s : ShelfData ) : { pieces : Array<{ name : string, part : DrawPart, looks : Array<DrawLook> }>, plain : DrawMaterial, layout : ShelfData["layout"] } {
    return { pieces : s.pieces.map( p => ({ name : p.name, part : partOf( p.part ), looks : p.looks }) ), plain : s.plain, layout : s.layout };
}

export function revive( s : Spec ) : { part : DrawPart, looks : Array<DrawLook>, plain : DrawMaterial, tokens : DrawTokens, values : Array<DrawValue> } {
    const part = partOf( s.part );
    const values : Array<DrawValue> = s.values.map( v => {
        const p = v.preview;
        if (p == null) return v;
        const preview : { [k : string] : unknown } = {};
        if (p.polyline != null) preview.polyline = new Float32Array( p.polyline );
        if (p.pos != null) preview.pos = new Float32Array( p.pos );
        if (p.idx != null) preview.idx = new Uint32Array( p.idx );
        if (p.loops != null) preview.loops = p.loops.map( l => new Float32Array( l ) );
        return { ...v, preview };
    } );
    return { part, looks : s.looks, plain : s.plain, tokens : s.tokens, values };
}
