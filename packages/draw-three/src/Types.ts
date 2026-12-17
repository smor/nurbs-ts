import type { DrawExact } from "./ExactSurface.js";
// The adapter's interface is plain data (#195, D-30): typed arrays, numbers, strings and CSS colours cross it, never a
// three.js object, so that another adapter could draw the same values with its own code.

/** A point or a direction: x, y, z in mm in the model frame. */
export type DrawVec = [number, number, number];

/**
 * One part of a scene, as `Scenes.parts` of nurbs-ts gives it (its views are read, never copied): the face names, the
 * vertices split per face with each vertex's face index into `names`, and the triangles.
 */
export interface DrawPart {
    names : Array<string>;
    vertices : { position : Float32Array, normal : Float32Array, face : Float32Array };
    index : Uint32Array;
    /** The part's exact data (#254, #256), when its scene has it: the solid is then shaded with the exact surfaces' normals. */
    exact? : DrawExact;
}

/** A look as the engine sends it: its values, and the names of the faces it covers (glTF metallic-roughness, bands, motifs). */
export interface DrawLook { id : string; kind : "material" | "band" | "motif"; values : { [k : string] : number | string }; faces : Array<string> }

/** What a face without a look wears: a CSS colour, a roughness and a metalness, from 0 to 1. */
export interface DrawMaterial { color : string; roughness : number; metalness : number }

/** The colours of the previews, as CSS colours: placements, curves, text, the solid, ink and the panel's background. */
export interface DrawTokens { placement : string, curve : string, text : string, solid : string, ink : string, panel : string }

/**
 * A value to preview beside the solid, as the editor's graph gives it (`GraphValue`): its type (point, vector, plane,
 * curve, surface or mesh), its value and, for a curve, a surface and a mesh, the data to draw (`preview`: a polyline, or
 * positions, triangles and boundary loops). A value with an error, or without what it needs, draws nothing. A pick
 * returns the same object.
 */
export interface DrawValue { name : string; type : string; value? : unknown; error? : unknown; preview? : unknown }

/** A label drawn over the view at a point: its text, an optional note under it, its CSS class, and where its box is anchored. */
export interface DrawLabel { text : string; note? : string; className : string; at : DrawVec; anchor : "center" | "end" }

/** Where the camera is: its position, the point it turns round, and its near and far planes. */
export interface DrawCamera { position : DrawVec; target : DrawVec; near : number; far : number }

/** A sphere round what is drawn: what framing needs. */
export interface DrawSphere { center : DrawVec; radius : number }

/** What is under a pixel: a piece of the shelf (its name), a previewed value (the object given), or a face (its name). */
export type DrawPick = { kind : "piece", name : string } | { kind : "preview", value : DrawValue } | { kind : "face", name : string };

/** A picture of the view: its size in device pixels and its RGBA bytes, rows from the top. */
export interface DrawImage { width : number; height : number; data : Uint8Array }

/** How the drawing is made. Every value is the editor's at #195. */
export interface DrawingOptions {
    /** The largest pixel ratio drawn (2). */
    maxPixelRatio : number;
    /** The tone mapping's exposure (ACES filmic, 1.05). */
    exposure : number;
    /** The camera's vertical field of view, in degrees (35). */
    fov : number;
    /**
     * The tangent of half of `fov`, which keeps the previews' marks at their size on the screen. The caller computes it
     * (editor/fit.ts `TAN_HALF_FOV`), because the package calls no trigonometric function of its own (the Fdlibm rule,
     * #270); it must be the tangent of half `fov`, or the marks are drawn at the wrong size.
     */
    tanHalfFov : number;
    /** The colour of the material a part wears without looks. */
    solid : DrawMaterial;
    /** The CSS class of the labels' layer. */
    labelsClass : string;
}
