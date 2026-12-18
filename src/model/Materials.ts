// A starter kit of materials (#196): plastics, metals, clay and wood a part can take in one gesture, as the five values of
// the editor's Material node (`look/material`): glTF 2.0's metallic-roughness (a base colour, roughness, metalness),
// plus a clear coat for a glaze and a coarse clay's grain. Plain data, usable from code; the Material node offers the
// same entries in its "material" menu. Only looks: nothing about densities or weights (#599).
//
// The metals' base colours are their reflectance at normal incidence (F0), linear RGB turned into sRGB: aluminium and
// iron (for steel) from N. Hoffman, "Physics and Math of Shading", SIGGRAPH 2015 course "Physically Based Shading in
// Theory and Practice"; brass from S. Lagarde, "Feeding a physically based shading model", 2011. The dielectrics'
// colours and the roughnesses are chosen by eye, as the editor draws them.

import type { ModelValue } from "./Model.js";

/** The five values of the Material node (`look/material`): glTF's metallic-roughness, a glaze and a clay's grain. */
export interface MaterialValues {
    /** base colour, "#rrggbb" (sRGB) */
    color : string;
    /** 0 polished to 1 matt */
    roughness : number;
    /** 0 a dielectric (plastic, clay, wood) to 1 a metal */
    metalness : number;
    /** a clear glossy coat over the base (a glaze), 0 to 1 */
    clearcoat : number;
    /** the speckle of a coarse clay, in colour and roughness, 0 to 1 */
    grain : number;
}

/** An entry of the kit: its name, as the Material node's menu shows it, its values, and what it cannot show yet. */
export interface MaterialEntry {
    /** the name the Material node's menu shows, and that a document gives as its "material" */
    name : string;
    values : Readonly<MaterialValues>;
    /** a limit of the look today, in plain words */
    note? : string;
}

/** The name the Material node's menu gives to values set by hand (and to documents saved before the menu). */
export const CUSTOM_MATERIAL = "custom";

/**
 * The starter kit, in the order the Material node's menu lists it. The same entries are the ones the material node of
 * #518 will reuse.
 */
export const MATERIAL_KIT : ReadonlyArray<MaterialEntry> = Object.freeze( [
    { name : "white PLA", values : { color : "#f2f0ea", roughness : 0.45, metalness : 0, clearcoat : 0, grain : 0 } },
    { name : "translucent PETG", values : { color : "#d6e6e8", roughness : 0.12, metalness : 0, clearcoat : 0.6, grain : 0 },
        note : "drawn opaque, as a pale glossy plastic: the 3D view draws no transmission yet (glTF's KHR_materials_transmission)" },
    { name : "brushed steel", values : { color : "#c6c6c8", roughness : 0.38, metalness : 1, clearcoat : 0, grain : 0 },
        note : "the brushing is in the roughness only: no anisotropy yet (KHR_materials_anisotropy)" },
    { name : "aluminium", values : { color : "#f5f6f6", roughness : 0.3, metalness : 1, clearcoat : 0, grain : 0 } },
    { name : "brass", values : { color : "#f5e4ae", roughness : 0.25, metalness : 1, clearcoat : 0, grain : 0 } },
    { name : "terracotta", values : { color : "#b5653a", roughness : 0.88, metalness : 0, clearcoat : 0, grain : 0.35 } },
    { name : "glazed stoneware", values : { color : "#cdc6b4", roughness : 0.3, metalness : 0, clearcoat : 0.85, grain : 0.1 } },
    { name : "light wood", values : { color : "#d2ab7c", roughness : 0.65, metalness : 0, clearcoat : 0, grain : 0.15 },
        note : "a plain colour: no wood grain texture yet" },
].map( e => Object.freeze( { ...e, values : Object.freeze( e.values ) } ) ) );

/** The kit's entry of this name, or null (for "custom" and any other name). */
function named( name : string ) : MaterialEntry | null {
    return MATERIAL_KIT.find( e => e.name == name ) ?? null;
}

/**
 * A Material node's inputs as it wears them: each of the five values the node does not set is its entry's, when it names
 * one (a document written by code may give `{ material : "brass" }` only), as the evaluator reads them (`Graph`). The
 * editor shows these. Inputs naming no entry, or "custom", are returned as they are. A field left null or undefined is
 * unset, as the evaluator reads it, and left out.
 */
function filled( inputs : Readonly<{ [k : string] : ModelValue | null | undefined }> | undefined ) : { [k : string] : ModelValue } {
    // a field left null or undefined (an untyped caller, a document the schema refuses) is unset for the evaluator, so
    // it is left out: the entry's value shows there, and "custom" writes that value down
    const given = Object.fromEntries( Object.entries( inputs ?? {} ).filter( ( e ) : e is [string, ModelValue] => e[1] != null ) );
    const e = typeof given["material"] == "string" ? named( given["material"] ) : null;
    return e == null ? given : { ...e.values, ...given };
}

/**
 * A Material node's inputs once `name` is chosen in its menu: the entry's five values written over the node's own, and
 * the name kept, so each value can still be changed afterwards (a red PLA is white PLA given another colour). "custom"
 * keeps the values as they are. Refuses a name that is neither "custom" nor in the kit.
 */
function choose( inputs : Readonly<{ [k : string] : ModelValue }> | undefined, name : string ) : { [k : string] : ModelValue } {
    // "custom" writes down what the node wore, the values a named entry gave included, so the look stays as it was
    if (name == CUSTOM_MATERIAL) return { ...filled( inputs ), material : name };
    const e = named( name );
    if (e == null) throw new Error( `Materials.choose: "${name}" is not "${CUSTOM_MATERIAL}" or one of ${MATERIAL_KIT.map( k => k.name ).join( ", " )}` );
    return { ...inputs, material : name, ...e.values };
}

/**
 * The starter kit of materials: finding an entry by name (`named`), choosing one on a Material node (`choose`), and the
 * values a node wears (`filled`).
 */
export const Materials = Object.freeze( { named, choose, filled } );
