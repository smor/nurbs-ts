import { Catalog } from "../solid/primitives/Catalog.js";
import { Expr } from "../core/Expr.js";
import { Model, ModelError } from "./Model.js";
import { ShellBuilder } from "../solid/BrepShell.js";
import { ShellMesher } from "../solid/ShellMesher.js";
import type { BrepShell } from "../solid/BrepShell.js";
import { MassPropertiesOf } from "../solid/MassProperties.js";
import type { MassProperties } from "../solid/MassProperties.js";
import { Clearance } from "../solid/Clearance.js";
import type { ClearanceBody } from "../solid/Clearance.js";
import { Vec } from "../core/Vec.js";
import { Eval } from "../eval/Eval.js";
import type { ClearanceMotion, ClearanceResult, ClosestApproach } from "../solid/Clearance.js";
import type { Point } from "../core/Data.js";
import type { BooleanResult } from "../solid/BrepBoolean.js";
import type { Machine } from "../solid/Makeable.js";
import type { MeshTolerance } from "../solid/ShellMesher.js";
import type { TriMesh } from "../solid/TriMesh.js";
import type { ProfileSegmentSpec, ProfileSpec } from "../solid/Extrusion.js";
import type { SweepFrame } from "../solid/ProfileSweep.js";
import type { ModelDocument, ModelFeature, ModelPoint, ModelPreview, ModelPreviewLeaf, ModelPreviewLook, ModelResult, ModelValue, ModelVerdict } from "./Model.js";
import { Wires } from "./Wires.js";
import { WireValues } from "./WireValues.js";
import type { WireCurve, WirePlaneDefinition, WireSurface } from "./WireValues.js";
import type { CurveKind, WireAccept, WireKinds, WireType, WireWhere } from "./Wires.js";
import { NurbsCurveData } from "../core/Data.js";
import { Modify } from "../eval/Modify.js";
import { Degrees } from "../core/Degrees.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Sketches } from "./Sketches.js";
import { CUSTOM_MATERIAL, MATERIAL_KIT, Materials } from "./Materials.js";
import type { ModelMeasure, ModelSketch, ModelSketchProfile, SolvedSketch } from "./Sketches.js";
import type { SketchDocument } from "nurbs-ts/sketch";

// Node graphs for visual programming (docs/visual-programming.md). A graph document is plain JSON: nodes keyed by
// id, each with a type from `Graph.REGISTRY` and its input values under `in`. An input is a literal, an expression
// over the graph's number nodes, or a reference to another node's output, written `"@id"` or `"@id.port"`. The graph
// compiles into a `Model` document (number nodes become parameters, solid nodes become features, both keeping their
// ids), so it is evaluated with the model's content-hash cache: an edit rebuilds only the nodes downstream of it, and
// faces keep their persistent names. Version 1 model documents are accepted as they are.

/**
 * What travels on a wire (`Wires.TYPES`). The name `GraphWire` is the one it had when it was a number or a solid.
 * "geometry" is only ever the kind of an output: a transform's "geometry" output gives what its "geometry" input was given
 * (a curve, a surface or a mesh), so its type is known from the document (`Graph.resolvedType`), not from the registry.
 */
export type GraphWire = WireType | "geometry";

/** One input of a node type. */
export type GraphPort =
    // a number: a literal, an expression over number nodes, or a wire from a number output
    | { kind : "number", label : string, value : number, min : number, max : number, step : number, unit? : string, integer? : boolean }
    // a solid: always a wire; an optional one may be left unconnected, for nothing (a switch's sides)
    | { kind : "solid", label : string, optional? : boolean }
    // a curve: a wire, or (the curve node's own port) a NURBS literal; an optional one may be left unconnected, and
    // `replaces` lists the ports it stands in for (a pipe's `path` replaces x, y and z): giving both is refused,
    // nothing is silently ignored
    | { kind : "curve", label : string, optional? : boolean, replaces? : Array<string>, value? : GraphCurveData }
    // the other wire types (#175): each is a wire or the type's JSON form (`Wires.literalSchema`), `value` the default
    // one; without a `value` the port needs a wire unless it is optional. A whole number (a string is an expression
    // over number nodes; the compiler and `evaluate` check that it is whole), a switch, a colour "#rrggbb", ...
    | { kind : "integer", label : string, value : number | string, min : number, max : number, step : number, optional? : boolean }
    | { kind : "boolean", label : string, value : boolean, optional? : boolean }
    | { kind : "colour", label : string, value : string, optional? : boolean }
    | { kind : "domain", label : string, value? : [ModelValue, ModelValue], optional? : boolean }
    | { kind : "point", label : string, value? : [ModelValue, ModelValue, ModelValue], optional? : boolean }
    | { kind : "vector", label : string, value? : [ModelValue, ModelValue, ModelValue], optional? : boolean }
    | { kind : "plane", label : string, value? : GraphPlane, optional? : boolean }
    | { kind : "surface", label : string, value? : GraphSurfaceData, optional? : boolean }
    | { kind : "mesh", label : string, optional? : boolean }
    // geometry: a wire of one of `kinds` (a transform's: a curve, a surface or a mesh), an output of the node's of the same
    // name giving the same type back. Optional, and `replaces` lists the ports it stands in for: giving both is refused
    | { kind : "geometry", label : string, kinds : Array<WireType>, optional? : boolean, replaces? : Array<string> }
    // a word chosen from a list (a fillet's shape, an axis)
    | { kind : "choice", label : string, value : string, options : Array<string> }
    // free text that is not an expression (an edge or face name pattern)
    | { kind : "text", label : string, value : string }
    // an expression over number nodes and one variable (`t`, running from 0 to 1), sampled by the node: a curve's
    // coordinates, a profile's radius. Within it, the variable hides a number node of the same id
    | { kind : "function", label : string, value : string, variable : string }
    // a closed outline in a plane as points "x, y; x, y, r; ..." where each coordinate is a number or an expression
    // over number nodes, and an optional third value rounds that corner
    | { kind : "points", label : string, value : string }
    // a planar region as JSON: `{ outer, holes }`, each a path of lines, three-point arcs and cubic Béziers or a
    // circle (`ProfileSpec`, docs/formats.md, "Profiles"), in millimetres
    | { kind : "outline", label : string, value : ProfileSpec }
    // the closed regions of a sketch (#323): always a wire from a sketch node's "regions"; optional, and `replaces` lists
    // the ports it stands in for (the profile written out): giving both is refused
    | { kind : "region", label : string, optional? : boolean, replaces? : Array<string> };

/** A plane as a document writes it: a point and two axes at right angles, of any length (the consumer makes them unit, and refuses axes not at right angles). */
export interface GraphPlane { origin : [ModelValue, ModelValue, ModelValue], x : [ModelValue, ModelValue, ModelValue], y : [ModelValue, ModelValue, ModelValue] }

/** A NURBS curve as a document writes it: degree, knots (clamped), control points and optional positive weights. */
export interface GraphCurveData { degree : number, knots : Array<number>, points : Array<[ModelValue, ModelValue, ModelValue]>, weights? : Array<number> }

/** A NURBS surface as a document writes it: `points[i][j]` along u and v, the knots clamped, optional positive weights. */
export interface GraphSurfaceData {
    degreeU : number, degreeV : number, knotsU : Array<number>, knotsV : Array<number>,
    points : Array<Array<[ModelValue, ModelValue, ModelValue]>>, weights? : Array<Array<number>>;
}

/** A node type: its ports, and how it compiles into model parameters or features. */
export interface GraphNodeType {
    title : string;
    category : "parameter" | "math" | "value" | "point" | "primitive" | "freeform" | "curve" | "sketch" | "surface" | "transform" | "boolean" | "finish" | "logic" | "look" | "mesh" | "component";
    help : string;
    inputs : { [port : string] : GraphPort };
    outputs : { [port : string] : GraphWire };
}

/** A node of a graph document. */
export interface GraphNode {
    // a type of `Graph.REGISTRY`, or "component": an instance of another document (docs/formats.md, "Components")
    type : string;
    // for a component: the document it is an instance of, as the caller's `resolve` understands it (a path)
    use? : string;
    // for a component: the content hash the document must have (`Graph.hash`), so a changed component is noticed
    hash? : string;
    in? : { [port : string] : ModelValue | ProfileSpec };
    // shown on the canvas; never used in names, so renaming a node keeps its faces' names
    label? : string;
    // for a sketch node (#323): its document, written in code (packages/sketch, docs/sketch.md). Its parameters are the
    // node's inputs, by name, and what it publishes its outputs
    sketch? : SketchDocument;
}

/**
 * A graph document, version 2 (the format is specified in docs/formats.md). Lengths are in millimetres and angles in
 * degrees. `view` and `meta` never change what is built.
 */
export interface GraphDocument {
    version : 2;
    nodes : { [id : string] : GraphNode };
    // the solids the graph exports, by name: `{ wheel : "@wheel", shaft : "@shaft" }`. The first is the default
    outputs : { [name : string] : string };
    // the editor's layout, and anything else an editor keeps (`show`: the node it displays)
    view? : { nodes? : { [id : string] : { x : number, y : number } }, show? : string, [key : string] : unknown };
    // about the document: a name, a description, an author; free-form
    meta? : { name? : string, description? : string, [key : string] : unknown };
    // the machine the solids are checked against for the verdict (`Makeable.MACHINES` key, or a machine), as in a model
    machine? : string | Machine;
    // every sketch of the document must be fully constrained (decision D5 of #197: partial sketches are accepted unless
    // the document asks; 507's models ask), so that a changed dimension never moves a forgotten degree of freedom
    requireFull? : boolean;
    // the document's own components, by name: a component node with `use: "#name"` is an instance of one. Kept in the
    // document, so a file, a link or a browser's copy carries them; a component in it has no library of its own, and
    // its own "#name" instances are of the same library
    components? : { [name : string] : GraphDocument };
}

/** How to evaluate a graph: which output, and number nodes set from outside (a part's parameters in an assembly). */
export interface GraphOptions {
    // an output's name, or a reference to any solid node (`"@cut"`, to preview it); default: the first output
    output? : string;
    // values for `number` nodes, by id, replacing their own
    set? : { [id : string] : ModelValue };
    // finds the document a component node uses: `use` as written, and the `use` of the document it is written in
    // (null at the top), so that relative paths can be resolved
    resolve? : ( use : string, from : string | null ) => GraphDocument;
    // an export mesh besides the result (`GraphResult.export`): "print" (within 0.02 mm), "view" (0.1 mm, normals
    // within 20 degrees), a tolerance of one's own, or "analysis" (the Boolean's own mesh, as it is)
    mesh? : "print" | "view" | "analysis" | MeshTolerance;
}

/** An export mesh: tessellated from the result's exact shell within a tolerance, with a face name per triangle. */
export interface GraphMesh {
    mesh : TriMesh;
    // for each triangle, the persistent name of the face it stands for
    faceNames : Array<string>;
    // for each triangle, the index of that face in the result (`ModelResult.result.faces`), which `Inspect.brep` draws
    // on (none for a lattice, which has no faces)
    faceOf? : Array<number>;
    // the tolerance asked ("analysis": none), and the largest deviation from the exact faces measured (null: not measured)
    tolerance : MeshTolerance | null;
    deviation : number | null;
}

// A document compiled whole: every parameter and feature, the feature each output names, and the node type of each
// feature (an instance's features under their prefixed ids).
interface Compiled { parameters : { [name : string] : ModelValue | ModelMeasure }, sketches : { [id : string] : ModelSketch }, features : { [id : string] : ModelFeature }, outputs : { [name : string] : string },
                     types : { [feature : string] : string }, looks : Array<GraphLook>, via : { [look : string] : string }, values : Array<GraphCompiledValue>,
                     // a component's planes whose axes are expressions, left for the instance to check at its own values
                     skews? : Array<Skew> }

// A plane whose axes are expressions, checked for right angles once the parameters are known: its axes, the node and port
// to name, and the error's text for a reason (Model.skewed).
interface Skew { x : Array<ModelValue>, y : Array<ModelValue>, at : Where, say : ( reason : string ) => string }

/** How a solid looks, set by a `look/*` node: it changes nothing that is built (docs/visual-programming.md, "Looks"). */
export interface GraphLook {
    // the node (a path through instances: "plate/glaze"), its kind, and the feature whose faces it covers
    id : string;
    kind : "material" | "band" | "motif";
    of : string;
    // how many looks it is applied over on the same wire (a band over a material: 1), so it comes after them
    depth : number;
    // its inputs: numbers or expressions over the parameters, colours as "#rrggbb", a motif's name
    values : { [k : string] : ModelValue };
}
/** A look as evaluated: its values as numbers (colours and names as they are), and the faces of the result it covers. */
export interface GraphLookResult {
    id : string;
    kind : GraphLook["kind"];
    values : { [k : string] : number | string };
    faces : Array<number>;
}

// Where a graph failed: the node (a path of ids through component instances: "crank1/disc"), its type and the port, or
// the output, when the failure is theirs.
interface Where { node? : string, type? : string, port? : string, output? : string }

// a sketch's plane input: the plane z = 0 when left alone
const SKETCH_PLANE : GraphPort = { kind : "plane", label : "plane", value : { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0] }, optional : true };
// a sketch (#323): a drawing on a plane, held by constraints and dimensions, written in code (packages/sketch). Its
// node type is made from its document (`Graph.sketchType`): this is the type with no parameter and nothing published
const SKETCH_TYPE : GraphNodeType = { title : "Sketch", category : "sketch",
    help : "A flat drawing on a plane (points, segments, circles, arcs), held by constraints and dimensions and solved; its document is written in code (docs/sketch.md). "
        + "Inputs: the plane, then each parameter of the document by its name (wired, it sets the parameter; left alone, it keeps the document's value). "
        + "Outputs: its closed regions (wire them into Extrude, Revolve or Sweep profile: the side faces are named by the curves, boss.sk.a), the solved sketch, its report, "
        + "and what the document publishes: a dimension's measured value, a point, a segment, a circle or an arc",
    inputs : { plane : SKETCH_PLANE },
    outputs : { regions : "region", sketch : "sketch", report : "text" } };

// node types removed while the formats are a draft (#229), with the way to convert a document that still has one: the
// unknown-type error says it, so an old file or an editor autosave says how to come back
const REMOVED_TYPES = new Map<string, string>( [
    ["freeform/vessel", "it was removed by #416: convert the document with `node scripts/convert-vessels.mjs <file.json>`"],
] );

/**
 * Why a graph could not be evaluated, and where, for a caller to report (#68 A6):
 * * `stage`: "document" (the document as a whole: its version, a top-level key, an output, a `set`), "node" (a node's
 *   own definition: its type, a port, a wire, an expression) or "build" (building the solid failed);
 * * `node`: the node at fault, as a path of ids from the top document through component instances (`crank1/disc` is
 *   the node `disc` of the instance `crank1`); `type`: its node type; `port`: the port at fault;
 * * `output`: the output at fault, for a document's failure about one.
 * The message is the same as before, naming them too. A failure from inside the kernel keeps its error as `cause`.
 */
export class GraphError extends Error {
    public readonly stage : "document" | "node" | "build";
    public readonly node? : string;
    public readonly type? : string;
    public readonly port? : string;
    public readonly output? : string;
    constructor( message : string, stage : "document" | "node" | "build", where : Where = {}, cause? : unknown ) {
        super( message );
        this.name = "GraphError";
        this.stage = stage;
        if (where.node != null) this.node = where.node;
        if (where.type != null) this.type = where.type;
        if (where.port != null) this.port = where.port;
        if (where.output != null) this.output = where.output;
        if (cause !== undefined) (this as { cause? : unknown }).cause = cause;
    }
}

/** A graph evaluated: the model's result, the model document it compiled into, and each node's state. */
/**
 * A solid's pose: turned about an axis (through `about`, the origin by default) by `degrees`, then moved by
 * `translate`. The same transform as a model's "transform" feature, without its scale.
 */
export interface GraphPose {
    rotate? : { axis : [number, number, number], degrees : number, about? : [number, number, number] };
    translate? : [number, number, number];
}

/** What `Graph.clearance` measures between two posed solids of a graph document. */
export interface GraphClearanceOptions {
    poseA? : GraphPose;
    poseB? : GraphPose;
    // the search meshes' chordal tolerance (`ClearanceOptions.chordal`)
    chordal? : number;
}

/**
 * The clearance between two posed solids (`ClearanceResult`) and, when they overlap, their interference: its volume
 * (on its exact shell), its box and its deepest point, the centre of the largest ball inside it, with that ball's
 * radius (`depth`, measured on its print mesh).
 */
export interface GraphClearance extends ClearanceResult {
    interference : { volume : number, box : { min : Point, max : Point }, deepest : Point | null, depth : number } | null;
}

/**
 * A solid's motion over time: turned about an axis (through `about`, the origin by default) by `degrees(t)`, then
 * moved by `at(t)`. Each part gives a bound on its rate (`rate` ≥ |d degrees / dt| in degrees per unit of time, and
 * ≥ |d at / dt| in length per unit of time), on which the closest approach's guarantee rests: for a turn at a steady
 * speed or a move along a line, the rate is the speed itself.
 */
export interface GraphMotion {
    rotate? : { axis : [number, number, number], about? : [number, number, number], degrees : (t : number) => number, rate : number };
    translate? : { at : (t : number) => [number, number, number], rate : number };
}

/** What `Graph.closestApproach` measures: two solids' motions over [from, to], to within `tol`. */
export interface GraphApproachOptions {
    motionA? : GraphMotion;
    motionB? : GraphMotion;
    from : number;
    to : number;
    // how close the bound must come to the least distance found (default 1e-3)
    tol? : number;
    // the most clearances measured (default 400)
    evaluations? : number;
    chordal? : number;
}

export interface GraphResult extends ModelResult {
    model : ModelDocument;
    // the output evaluated: its name, or the reference asked for
    output : string;
    // "built": computed by this evaluation; "cached": taken from an earlier one; "parameter": a number node;
    // "unused": not upstream of the output; "on" and "off": a switch the output reached, and the side it chose
    nodes : { [id : string] : "built" | "cached" | "parameter" | "unused" | "on" | "off" };
    // the export mesh, when `mesh` was asked for
    export? : GraphMesh;
    // the looks reaching the output, innermost first (a later one covers an earlier one's faces): a material per
    // face, and paint over it (docs/visual-programming.md, "Looks")
    looks? : Array<GraphLookResult>;
}

// A curve as a node defines it: its kind and, for a function, the expression of each coordinate in its variable (a number
// as written, or the text with references made names). Consumers sample it at their own samples.
type Pt = [ModelValue, ModelValue, ModelValue];
// a plane as a consumer uses it: a point and two unit axes at right angles (numbers where the document's values are numbers)
interface Frame { origin : Pt, x : Pt, y : Pt }
// ... and, for the other kinds, what they are made of: a line its end points, an arc or circle its plane, radius and the
// angles it runs between in degrees (a circle from 0 to 360), a NURBS curve its degree, numeric knots and weights, and
// control points that may be expressions
type CurveDefinition =
    | { kind : "function", variable : string, x : ModelValue, y : ModelValue, z : ModelValue }
    | { kind : "line", from : Pt, to : Pt }
    | { kind : "arc" | "circle", plane : Frame, radius : ModelValue, from : ModelValue, to : ModelValue }
    | { kind : "nurbs", degree : number, knots : Array<number>, points : Array<Pt>, weights : Array<number> | null };
// ... and every compiled curve holds its persistent name (WIRE-03), set where it is made
type CompiledCurve = CurveDefinition & { name : string };
// what a mesh node compiles to (no feature, no parameter): the solid it meshes and the tolerance, the name it holds, and the
// rows [a b c t] of the 3 by 4 affine map of each transform it went through, in order, applied when the mesh is evaluated
interface CompiledMesh { kind : "from-solid", of : string, tolerance : ModelValue, name : string, maps : Array<Array<Array<ModelValue>>> }
/**
 * A value of a graph as the compiler holds it, with what names it for ever (WIRE-03). `value` is the compiled definition: a
 * curve as its kind and expressions, a surface as its degrees, knots and control points, a mesh as the solid it meshes and
 * the maps applied to it. Expressions are over the parameters of the compiled model.
 */
export interface GraphCompiledValue {
    // the node and the output port that give it
    node : string;
    port : string;
    type : WireType;
    // the kind of a curve
    kind? : CurveKind;
    // the persistent name: the node's id, prefixed "{id}/" by each transform the value went through ("m2/m1/c"), never an index
    name : string;
    value : unknown;
}
/**
 * A value of a graph evaluated (`Graph.values`): the node and output that give it, its type, the kind of a curve, the persistent name
 * it holds (the one its compiled value carries, WIRE-03) and its value in the JSON form a document writes it in, numbers resolved:
 * a point or a vector `[x, y, z]`; a plane `{ origin, x, y, z }` with unit axes at right angles; a domain `[from, to]`; an integer,
 * a boolean, a text and a colour as themselves; a curve as its exact NURBS `{ degree, knots, points, weights }` (a line, an arc, a
 * circle or a NURBS curve) or its expressions `{ variable, x, y, z }` (a function); a surface as its NURBS; a mesh as
 * `{ triangles }`. A value that cannot be evaluated has `error` and no `value`; a value asked for in `preview` has the data to draw it.
 */
export interface GraphValue {
    node : string;
    port : string;
    type : WireType;
    kind? : CurveKind;
    name : string;
    value? : unknown;
    error? : string;
    preview? : WirePreview;
}

/**
 * What to draw of a value, for display only: never read by a node, a feature or the model. A curve: its vertices as x, y, z
 * and the largest distance measured between it and the curve (mm). A surface or a mesh: positions and triangle corners; a surface
 * also its boundary as polylines and the largest distance measured from the surface at its cells' centres.
 */
export type WirePreview =
    | { polyline : Float32Array, deviation : number }
    | { pos : Float32Array, idx : Uint32Array, loops? : Array<Float32Array>, deviation? : number };

/** The values of a document (`Graph.values`), and, when the document did not compile whole, why not (same fields as a failed evaluation's `failure`). */
export interface GraphValues {
    values : Array<GraphValue>;
    error? : string;
    failure? : { stage : "document" | "node" | "build", node? : string, type? : string, port? : string, output? : string };
}

/** What `Graph.values` takes: number nodes set from outside, how to find components, the nodes to preview (default `view.preview`) and the drawing tolerance (mm, default 0.1). */
export interface GraphValuesOptions {
    set? : { [id : string] : ModelValue };
    resolve? : GraphOptions["resolve"];
    preview? : Array<string>;
    tolerance? : number;
}

/** What `Graph.resolvedType` says of an output, from the document alone: its type, the kind of a curve, its persistent name. */
export interface GraphResolved { type : WireType, kind? : CurveKind, name : string }
// a compiled value held with its type and name
interface Held { type : WireType, kind? : CurveKind, name : string, data : unknown }

// Arithmetic on values that are numbers or expressions: a step whose inputs are all numbers is a number, any other is the
// expression in parentheses, and a term that cannot matter (adding 0, multiplying by 1 or 0) is left out (PD-7)
const lit = ( v : ModelValue ) : string => typeof v == "number" && v < 0 ? `(${v})` : String( v );
const plus = ( a : ModelValue, b : ModelValue ) : ModelValue => a === 0 ? b : b === 0 ? a : typeof a == "number" && typeof b == "number" ? a + b : `(${a} + ${lit( b )})`;
const minus = ( a : ModelValue, b : ModelValue ) : ModelValue => b === 0 ? a : typeof a == "number" && typeof b == "number" ? a - b : `(${a} - ${lit( b )})`;
const times = ( a : ModelValue, b : ModelValue ) : ModelValue => a === 0 || b === 0 ? 0 : a === 1 ? b : b === 1 ? a : typeof a == "number" && typeof b == "number" ? a * b : `(${lit( a )} * ${lit( b )})`;
const over = ( a : ModelValue, b : ModelValue ) : ModelValue => b === 1 ? a : typeof a == "number" && typeof b == "number" ? a / b : `(${lit( a )} / ${lit( b )})`;
const root = ( a : ModelValue ) : ModelValue => typeof a == "number" ? Math.sqrt( a ) : `sqrt(${a})`;
// the node types that give a value kept by the compiler (no model parameter, no feature)
const VALUES = ["text", "boolean", "colour", "domain", "point", "vector", "plane", "surface", "curve/function", "curve/line", "curve/arc", "curve/circle", "curve", "mesh/from-solid"];
// the sine of the angle below which two axes of a plane are taken to lie along each other (the plane has no second direction)
const PARALLEL = 1e-9;

// An affine map of a transform, applied to the definition of a curve, a surface or a mesh (PD-9): `L` the linear part (its
// rows), `T` the translation; `k` by which a radius grows (the absolute value of the scale) and `U` the linear part made
// unit (the scale replaced by its sign), which maps the axes of a plane to the axes of the image. Numbers are folded.
interface Affine { L : Array<Array<ModelValue>>, T : Pt, k : ModelValue, U : Array<Array<ModelValue>> }
const dot3 = ( row : Array<ModelValue>, p : Pt ) : ModelValue => plus( plus( times( row[0], p[0] ), times( row[1], p[1] ) ), times( row[2], p[2] ) );
// the image of a point: L p + T
const mapPoint = ( A : Affine, p : Pt ) : Pt => [0, 1, 2].map( i => plus( dot3( A.L[i], p ), A.T[i] ) ) as Pt;
// the image of a direction (the axis of a plane): M v
const mapVector = ( M : Array<Array<ModelValue>>, v : Pt ) : Pt => M.map( row => dot3( row, v ) ) as Pt;
// a text expression in parentheses, a number as it is
const wrapped = ( v : ModelValue ) : ModelValue => typeof v == "number" ? v : `(${v})`;
// the exact image of a curve's definition (a function's three expressions, a line's end points, an arc's plane and radius, a
// NURBS curve's control points): the kind and the name are kept as given
const mapCurve = ( c : CompiledCurve, A : Affine, name : string, fail : ( why : string ) => never ) : CompiledCurve => {
    switch (c.kind) {
        case "function": {
            // the variable of a function stands for `t` inside it: a map that names a number node `t` would be read as the variable
            for (const e of [...A.L.flat(), ...A.T]) if (typeof e == "string" && Expr.names( e ).includes( c.variable ))
                fail( `a number node named "${c.variable}" is hidden inside a function curve by its variable; give the number node another id` );
            const q = mapPoint( A, [wrapped( c.x ), wrapped( c.y ), wrapped( c.z )] );
            return { kind : "function", variable : c.variable, x : q[0], y : q[1], z : q[2], name : name };
        }
        case "line": return { kind : "line", from : mapPoint( A, c.from ), to : mapPoint( A, c.to ), name : name };
        case "arc": case "circle": return { kind : c.kind, plane : { origin : mapPoint( A, c.plane.origin ), x : mapVector( A.U, c.plane.x ), y : mapVector( A.U, c.plane.y ) },
            radius : times( A.k, c.radius ), from : c.from, to : c.to, name : name };
        case "nurbs": return { kind : "nurbs", degree : c.degree, knots : c.knots, points : c.points.map( q => mapPoint( A, q ) ), weights : c.weights, name : name };
    }
};
const DRAWN = "an outline is drawn exactly only from a circle or a closed polynomial NURBS curve of degree 1 to 3, written in numbers in the plane z = 0";

// the top-level keys of a graph document
const TOP = ["version", "nodes", "outputs", "view", "meta", "machine", "components", "requireFull"];
// the library a document's "#name" instances are of, passed down to the components compiled within it
type Library = { [name : string] : GraphDocument };
const ID = /^[A-Za-z_][A-Za-z0-9_]*$/;
// a record's own entry, or undefined for a key it does not have ("constructor" included); its type says so, which an
// index (typed as always there) does not
const own = <T,>( rec : { readonly [key : string] : T }, key : string ) : T | undefined => Object.prototype.hasOwnProperty.call( rec, key ) ? rec[key] : undefined;
// an array's item, or undefined past its end; its type says so, as `own`'s
const item = <T,>( a : ReadonlyArray<T>, i : number ) : T | undefined => a[i];
// an object read from JSON that is a record (not null, not an array)
const isRecord = ( v : unknown ) : v is Record<string, unknown> => typeof v == "object" && v != null && !Array.isArray( v );
// an output's name: an id that may also hold "-" (a part's name, "axle-washer"); never used in expressions
const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const REF = /^@([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_ -]*))?$/;
// a name inside an expression (not part of a number like 1e5, nor after a ".")
const WORD = /(?<![A-Za-z0-9_.])[A-Za-z_][A-Za-z0-9_]*/g;
// a number written in decimal: an optional sign, digits with an optional point (or a point and digits), an optional exponent;
// not "Infinity", "NaN" or "0x10", which `+text` would also read as numbers
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const num = ( label : string, value : number, min : number, max : number, step = 1, unit? : string ) : GraphPort =>
    ({ kind : "number", label : label, value : value, min : min, max : max, step : step, unit : unit });
const solid = ( label : string ) : GraphPort => ({ kind : "solid", label : label });
const value = num( "value", 0, -100, 100 );

// The math nodes, after the operations of glTF's KHR_interactivity (Khronos, 2025): each is an expression over its
// inputs, so it compiles into a model parameter.
const MATH : { [type : string] : { title : string, inputs : Array<string>, expr : (x : Array<string>) => string, help : string } } = {
    "math/add" : { title : "Add", inputs : ["a", "b"], expr : x => `${x[0]} + ${x[1]}`, help : "a + b" },
    "math/sub" : { title : "Subtract", inputs : ["a", "b"], expr : x => `${x[0]} - ${x[1]}`, help : "a - b" },
    "math/mul" : { title : "Multiply", inputs : ["a", "b"], expr : x => `${x[0]} * ${x[1]}`, help : "a × b" },
    "math/div" : { title : "Divide", inputs : ["a", "b"], expr : x => `${x[0]} / ${x[1]}`, help : "a / b; dividing by zero is an error" },
    "math/min" : { title : "Minimum", inputs : ["a", "b"], expr : x => `min(${x[0]}, ${x[1]})`, help : "the smaller of a and b" },
    "math/max" : { title : "Maximum", inputs : ["a", "b"], expr : x => `max(${x[0]}, ${x[1]})`, help : "the larger of a and b" },
    "math/pow" : { title : "Power", inputs : ["a", "b"], expr : x => `pow(${x[0]}, ${x[1]})`, help : "a to the power b" },
    "math/sqrt" : { title : "Square root", inputs : ["a"], expr : x => `sqrt(${x[0]})`, help : "√a" },
    "math/abs" : { title : "Absolute value", inputs : ["a"], expr : x => `abs(${x[0]})`, help : "|a|" },
    "math/sin" : { title : "Sine", inputs : ["a"], expr : x => `sin(${x[0]})`, help : "sin a, a in radians" },
    "math/cos" : { title : "Cosine", inputs : ["a"], expr : x => `cos(${x[0]})`, help : "cos a, a in radians" },
    "math/rad" : { title : "Degrees to radians", inputs : ["a"], expr : x => `rad(${x[0]})`, help : "a × π / 180" },
    "math/mix" : { title : "Mix", inputs : ["a", "b", "t"], expr : x => `lerp(${x[0]}, ${x[1]}, ${x[2]})`, help : "a + (b - a) t" },
    "math/clamp" : { title : "Clamp", inputs : ["a", "min", "max"], expr : x => `clamp(${x[0]}, ${x[1]}, ${x[2]})`, help : "a held between min and max" },
};

// the sweep's frame choices, as `ProfileSweep` names them
const FRAMES : { [choice : string] : SweepFrame } = { "radial" : "radial", "up" : "up", "rotation-minimizing" : "rmf" };

// "box", "rounded rectangle prism", "truncatedCube" -> "box", "rounded-rectangle-prism", "truncated-cube"
const slug = ( name : string ) => name.replace( /([a-z])([A-Z])/g, "$1-$2" ).toLowerCase().replace( /[^a-z0-9]+/g, "-" ).replace( /^-|-$/g, "" );

/** The node graph: its registry of node types, its compiler into model documents, and its evaluator. */
export class Graph {

    /** Every node type, by type name. Primitives come from `Catalog.ENTRIES`, one node per catalogued shape. */
    public static REGISTRY : { [type : string] : GraphNodeType } = Graph.registry();

    private model = new Model();
    // the exact shells of results already meshed (a shell is slow to build), and their meshes by tolerance
    private shells = new WeakMap<BooleanResult, { shell : BrepShell, meshes : Map<string, GraphMesh> }>();
    // whether a result's own mesh is closed (TriMesh.checkClosedManifold), with the counts it was checked at: a result
    // from the cache is asked again on every edit (exportMesh), and the check sorts every edge of a mesh that can have
    // millions of triangles (1.5 s of each edit of the pottery shelf, in Node, 02-08 on #194). The check reads only the
    // triangles' corners, which a result's mesh keeps once the result is made.
    private closed = new WeakMap<BooleanResult, { vertices : number, triangles : number, closed : boolean }>();

    /**
     * Evaluates a graph document (or a version 1 model document, as it is). The graph keeps what it built, so
     * evaluating an edited document rebuilds only what the edit changed.
     */
    public evaluate( doc : GraphDocument | ModelDocument, options : GraphOptions = {} ) : GraphResult {
        if (doc.version === 1) {
            const r = Graph.build( () => this.model.evaluate( doc ), Object.fromEntries( Object.entries( doc.features ).map( ([id, f]) => [id, f.type] ) ) );
            const nodes : GraphResult["nodes"] = {};
            for (const [id, f] of Object.entries( r.features )) nodes[id] = f.built ? "built" : "cached";
            return this.withMesh( { ...r, model : doc, output : doc.output, nodes : nodes }, options );
        }
        const { model, types, looks } = Graph.compileTyped( doc, options );
        const r = Graph.build( () => this.model.evaluate( model ), types );
        const nodes : GraphResult["nodes"] = {};
        for (const id of Object.keys( doc.nodes )) {
            const t = Graph.REGISTRY[doc.nodes[id].type];
            const f = r.features[id];
            if (doc.nodes[id].type == "component") {
                // an instance: built if any of its features was, unused if none is upstream of the output
                const mine = Object.keys( r.features ).filter( k => k.startsWith( id + "/" ) );
                nodes[id] = mine.length == 0 ? "unused" : mine.some( k => r.features[k].built ) ? "built" : "cached";
                continue;
            }
            // a switch the output reached: the side it chose
            if (doc.nodes[id].type == "logic/switch" && r.chosen?.[id] != null) { nodes[id] = r.chosen[id] ? "on" : "off"; continue; }
            // a node that gives a value and builds no feature (a number, a point, a curve) is a parameter of the graph, not "unused"
            const valued = f == null && t != null && Graph.REGISTRY[doc.nodes[id].type] != null
                && (!Object.values( t.outputs ).includes( "solid" ) || (Graph.isTransform( doc.nodes[id].type ) && Graph.wired( doc.nodes[id].in?.geometry )));
            nodes[id] = Graph.isNumber( t ) || valued ? "parameter" : f == null ? "unused" : f.built ? "built" : "cached";
        }
        // an integer node's value is whole (an expression may give a number that is not): checked once the parameters are known
        Graph.wholeIntegers( doc, r.parameters );
        const reached = Graph.looksReached( doc, looks, options.output, r.parameters );
        const looked = reached.length == 0 ? {} : { looks : Graph.looksOf( reached, model, r.faceNames, r.parameters ) };
        return this.withMesh( { ...r, model : model, output : options.output ?? Object.keys( doc.outputs )[0], nodes : nodes, ...looked }, options );
    }

    /**
     * The preview tree of a graph document's output (`Model.previewTree`, #497): its operands and the Boolean expression
     * over them, or why a preview cannot be drawn by formula. Nothing is built and no Boolean is run.
     */
    public previewTree( doc : GraphDocument | ModelDocument, options : GraphOptions = {} ) : ModelPreview {
        if (doc.version === 1) return this.model.previewTree( doc );
        const { model, looks } = Graph.compileTyped( doc, options );
        const tree = this.model.previewTree( model );
        // an integer node's value is whole, as `evaluate` checks it: a preview is never drawn at values the exact part refuses
        if (tree.unsupported == null) {
            Graph.wholeIntegers( doc, tree.parameters );
            Graph.lookLeaves( tree.leaves, Graph.looksReached( doc, looks, options.output, tree.parameters ), model, tree.parameters );
        }
        return tree;
    }

    // Gives each leaf of a preview its look: a look covers the features upstream of the solid it is applied to, and, as in
    // `looksOf` and the exact view's `dress`, they apply innermost first: the last material over a leaf is its material,
    // and every paint over it is a layer, in that order.
    private static lookLeaves( leaves : Array<ModelPreviewLeaf>, looks : Array<GraphLook>, model : ModelDocument, params : { [name : string] : number } ) : void {
        const upstream = Graph.upstreamIn( model, params ), reach = upstream( model.output );
        const ordered = looks.filter( l => reach.has( l.of ) ).map( l => ({ l, up : upstream( l.of ) }) ).sort( (a, b) => a.up.size - b.up.size || a.l.depth - b.l.depth );
        const num = ( v : ModelValue | undefined, d : number ) : number => { if (v == null) return d; const x = typeof v == "number" ? v : Expr.evaluate( v, params ); return Number.isFinite( x ) ? x : d; };
        const colour = ( v : ModelValue | undefined, d : string ) : string => typeof v == "string" && /^#[0-9a-fA-F]{6}$/.test( v ) ? v.toLowerCase() : d;
        // (a leaf's name is its path through the features that move it, "handle2/handle": matched as `looksOf` matches a face's)
        for (const leaf of leaves) {
            let look : ModelPreviewLook | null = null;
            for (const { l, up } of ordered) {
                if (![...up].some( u => leaf.name == u || leaf.name.endsWith( "/" + u ) )) continue;
                look = look ?? { material : null, paint : [] };
                const v = l.values;
                if (l.kind == "material")
                    look.material = { color : colour( v.color, "#8fa7bf" ), roughness : num( v.roughness, 0.45 ), metalness : num( v.metalness, 0 ), clearcoat : num( v.clearcoat, 0 ), grain : num( v.grain, 0 ) };
                else
                    look.paint.push( { kind : l.kind, color : colour( v.color, "#000000" ), from : num( v.from, 0 ), to : num( v.to, 0 ), count : Math.max( 1, Math.round( num( v.count, 1 ) ) ), motif : typeof v.motif == "string" ? v.motif : "band",
                        ...(typeof v.svg == "string" && v.svg.trim() != "" ? { svg : v.svg } : {}) } );
            }
            if (look != null) leaf.look = look;
        }
    }

    /**
     * The preview trees of every output of a graph document at once (the shelf's, #194 and #497), the graph compiled
     * once: each output's tree as `previewTree` gives it, or why it has none.
     */
    public previewTrees( doc : GraphDocument ) : { [output : string] : ModelPreview } {
        const out : { [output : string] : ModelPreview } = {};
        const c = Graph.compileAll( doc, {}, [], doc.components ?? {} );
        const names = Object.keys( doc.outputs ).filter( n => { const f = own( c.outputs, n ); return f != null && own( c.features, f ) != null; } );
        for (const n of Object.keys( doc.outputs )) if (!names.includes( n )) out[n] = { unsupported : `the output "${n}" is not a solid`, feature : n };
        const first = item( names, 0 );
        if (first == null) return out;
        const model : ModelDocument = { version : 1, parameters : c.parameters, ...(Object.keys( c.sketches ).length > 0 ? { sketches : c.sketches } : {}), features : c.features, output : own( c.outputs, first ) ?? "" };
        const trees = this.model.previewTrees( model, names.map( n => own( c.outputs, n ) ?? "" ) );
        names.forEach( ( name, i ) => {
            const tree = item( trees, i );
            if (tree == null) return;
            if (tree.unsupported == null) {
                Graph.wholeIntegers( doc, tree.parameters );
                Graph.lookLeaves( tree.leaves, Graph.looksReached( doc, c.looks, name, tree.parameters ), { ...model, output : own( c.outputs, name ) ?? "" }, tree.parameters );
            }
            out[name] = tree;
        } );
        return out;
    }

    // The looks on the wires the output really follows. A look passes its solid through, so the compiled model cannot tell
    // which wire a look is on: a switch whose two sides wear two looks of one solid would wear both. The graph's own wires
    // are walked from the output instead, through the side each switch chooses at the parameters' values (both sides when
    // its value cannot be read from them).
    private static looksReached( doc : GraphDocument, looks : Array<GraphLook>, output : string | undefined, params : { [name : string] : number } ) : Array<GraphLook> {
        if (looks.length == 0) return looks;
        const refs = ( v : unknown ) : Array<string> => typeof v == "string" ? [...v.matchAll( /@([A-Za-z_][A-Za-z0-9_]*)/g )].map( m => item( m, 1 ) ?? "" ) : [];
        const key = output ?? item( Object.keys( doc.outputs ), 0 );
        const to = key == null ? undefined : own( doc.outputs, key );
        const start = to ?? output ?? "";
        const seen = new Set<string>(), todo = refs( start.startsWith( "@" ) ? start : "@" + start );
        for (let id = todo.pop(); id != null; id = todo.pop()) {
            const n = own( doc.nodes, id );
            if (n == null || seen.has( id )) continue;
            seen.add( id );
            const inputs = n.in ?? {};
            if (n.type == "logic/switch") {
                const on = inputs.on;
                let value : number | undefined;
                // (read only when every name it uses has a value: the expression itself compiled with the graph, and Model.choose
                // has evaluated it the same way)
                const text = typeof on == "string" ? on.replace( /@/g, "" ) : null;
                if (typeof on == "number") value = on;
                else if (text != null && Expr.names( text ).every( k => k in params )) value = Expr.evaluate( text, params );
                if (value != null && !Number.isFinite( value )) value = undefined;
                if (value == null) todo.push( ...refs( inputs.on_solid ), ...refs( inputs.off_solid ) );
                else todo.push( ...refs( value != 0 ? inputs.on_solid : inputs.off_solid ) );
                todo.push( ...refs( on ) );
                continue;
            }
            for (const v of Object.values( inputs )) todo.push( ...refs( v ) );
        }
        // (a look inside an instance, "plate/glaze", is reached when its instance is)
        return looks.filter( l => seen.has( l.id.split( "/" )[0] ?? l.id ) );
    }

    // The features upstream of a feature of a model, itself included (memoized per model). A switch leads only to the side
    // it chooses at the parameters' values: the looks of the side not chosen reach nothing built.
    private static upstreamIn( model : ModelDocument, params : { [name : string] : number } ) : ( id : string ) => Set<string> {
        const inputs = ( f : ModelFeature ) : Array<string> => {
            if (f.type == "choose") {
                const on = typeof f.when == "number" ? f.when : Expr.evaluate( f.when, params );
                const side = on != 0 ? f.then : f.else;
                return side == null ? [] : [side];
            }
            const x = f as { of? : string | Array<string>, from? : string, minus? : Array<string> };
            return ([] as Array<string | undefined>).concat( x.of ?? [], x.from ?? [], x.minus ?? [] ).filter( (v) : v is string => typeof v == "string" );
        };
        const memo = new Map<string, Set<string>>();
        const upstream = ( id : string ) : Set<string> => {
            const known = memo.get( id );
            if (known != null) return known;
            const out = new Set<string>( [id] );
            memo.set( id, out );
            const f = own( model.features, id );
            if (f != null) for (const i of inputs( f )) for (const u of upstream( i )) out.add( u );
            return out;
        };
        return upstream;
    }

    // Refuses an integer node whose value, once the parameters are known, is not whole (an expression may give one).
    private static wholeIntegers( doc : GraphDocument, parameters : { [name : string] : number } ) : void {
        for (const [id, n] of Object.entries( doc.nodes )) {
            const v = parameters[id];
            if (n.type == "integer" && !Number.isSafeInteger( v ))
                throw new GraphError( `Graph: "${id}.value" takes an integer, but it is ${String( v )}; give a whole number`, "node", { node : id, type : "integer", port : "value" } );
        }
    }

    /**
     * The export mesh of a result (`GraphOptions.mesh`). It is a separate output: the result's own mesh is the one the
     * Booleans work on, and stays as it is. The exact shell is built once per result, and each tolerance meshed once.
     */
    public exportMesh( r : ModelResult, given : "print" | "view" | "analysis" | MeshTolerance ) : GraphMesh {
        // a lattice is a mesh already (of the field, at its own grid step), with no exact shell behind it: that mesh is
        // what it exports, whatever the tolerance
        if (r.lattice != null) {
            const m = r.lattice.mesh;
            return { mesh : m, faceNames : m.triangles.map( () => "lattice" ), tolerance : null, deviation : null };
        }
        // an open result (its Booleans' mesh has open edges, as a folded sweep cut leaves) has no exact shell: its own
        // mesh is what it exports, as it is, and the "export mesh" check says it is open (#162)
        if (given == "analysis" || (r.shell == null && !this.isClosed( r.result ))) {
            return { mesh : r.result.mesh, faceNames : r.result.faceOf.map( f => r.faceNames[f] ), faceOf : r.result.faceOf, tolerance : null, deviation : null };
        }
        const T = ShellMesher.tolerance( given );
        const known = this.known( r );
        const key = JSON.stringify( [T.chordal, T.angle ?? null, T.maxEdge ?? null] );
        let m = known.meshes.get( key );
        if (m == null) {
            const shell = known.shell, sm = ShellMesher.mesh( shell, T );
            m = { mesh : sm.mesh, faceNames : sm.faceOf.map( k => r.faceNames[shell.faces[k].source] ), faceOf : sm.faceOf.map( k => shell.faces[k].source ),
                  tolerance : T, deviation : sm.deviation };
            known.meshes.set( key, m );
        }
        return m;
    }

    /** The exact B-rep shell of a result (built once per result, and shared with its export meshes). */
    public shellOf( r : ModelResult ) : BrepShell {
        if (r.lattice != null) throw new Error( "Graph: a lattice has no exact shell" );
        return this.known( r ).shell;
    }

    /**
     * The mass properties of a result, integrated on its exact shell (`MassPropertiesOf.shell`): volume, mass at
     * `density` (mass per unit volume, 1 by default), centre of mass and inertia tensor about it.
     */
    public massProperties( r : ModelResult, density : number = 1 ) : MassProperties {
        return MassPropertiesOf.shell( this.shellOf( r ), density );
    }

    /**
     * The clearance between two solids of a graph document, each under its pose (#150, ask 1). `a` and `b` name an
     * output of the document or one of its nodes (with or without "@"). The distance and its witnesses are measured
     * on the solids' exact shells (`Clearance.between`); when the solids overlap, their intersection is built and
     * measured.
     */
    public clearance( doc : GraphDocument, a : string, b : string, options : GraphClearanceOptions = {} ) : GraphClearance {
        const run = this.posedPair( doc, a, b, options.poseA, options.poseB );
        const ra = run( "clearance:a" ), rb = run( "clearance:b" );
        const c = Clearance.between( this.shellOf( ra ), this.shellOf( rb ), options.chordal != null ? { chordal : options.chordal } : {} );
        if (!c.overlap) return { ...c, interference : null };
        const ri = run( "clearance:both" );
        const shell = this.shellOf( ri ), mesh = this.exportMesh( ri, "print" ).mesh;
        const box = ShellMesher.box( shell, mesh );
        const deep = Clearance.deepest( mesh );
        return { ...c, interference : { volume : shell.volume ?? MassPropertiesOf.shell( shell ).volume, box : box,
            deepest : deep?.point ?? null, depth : deep?.depth ?? 0 } };
    }

    /**
     * The closest approach of two solids of a graph document over an interval of time, each moving as given (#150,
     * ask 1): the least distance and the time it happens, with a lower bound on the distance at every time of the
     * interval (`Clearance.along`). The bound rests on the motions' rates: each solid's points move no faster than its
     * turn's rate times their farthest distance from the axis, plus its move's rate.
     */
    public closestApproach( doc : GraphDocument, a : string, b : string, options : GraphApproachOptions ) : ClosestApproach {
        const run = this.posedPair( doc, a, b, undefined, undefined );
        const chordal = options.chordal != null ? { chordal : options.chordal } : {};
        const A = Clearance.body( this.shellOf( run( "clearance:a" ) ), chordal ), B = Clearance.body( this.shellOf( run( "clearance:b" ) ), chordal );
        const motion = (X : ClearanceBody, m : GraphMotion | undefined) : ClearanceMotion => {
            if (m == null) return { at : () => null, speed : 0 };
            let speed = m.translate != null ? m.translate.rate : 0;
            if (m.rotate != null) {
                // the farthest point from the axis: the mesh's vertices lie on the faces, and no face strays from the
                // mesh by more than its deviation
                const o = m.rotate.about ?? [0, 0, 0], u = Vec.normalized( m.rotate.axis );
                let R = 0;
                for (const p of X.mesh.mesh.vertices) { const w = Vec.sub( p, o ); R = Math.max( R, Vec.norm( Vec.sub( w, Vec.mul( Vec.dot( w, u ), u ) ) ) ); }
                speed += Math.abs( m.rotate.rate ) * Math.PI / 180 * (R + X.mesh.deviation);
            }
            return { at : (t : number) => Graph.poseMatrix( {
                ...(m.rotate != null ? { rotate : { axis : m.rotate.axis, degrees : m.rotate.degrees( t ), ...(m.rotate.about != null ? { about : m.rotate.about } : {}) } } : {}),
                ...(m.translate != null ? { translate : m.translate.at( t ) } : {}) } ), speed : speed };
        };
        return Clearance.along( A, motion( A, options.motionA ), B, motion( B, options.motionB ), options.from, options.to, options.tol ?? 1e-3, options.evaluations ?? 400 );
    }

    // The two solids of a clearance, each under its pose, and their intersection: a function that builds one of
    // "clearance:a", "clearance:b" and "clearance:both".
    private posedPair( doc : GraphDocument, a : string, b : string, poseA : GraphPose | undefined, poseB : GraphPose | undefined ) : (output : string) => ModelResult {
        const { model, types } = Graph.compileTyped( doc, {} );
        const ref = (x : string) => {
            const out = doc.outputs[x];
            const id = (out != null ? out : x).replace( /^@/, "" );
            if (model.features[id] == null) throw new GraphError( `Graph: "${x}" is neither an output nor a node of the document`, "document", {} );
            return id;
        };
        const pose = (of : string, p : GraphPose | undefined) : ModelFeature => ({ type : "transform", of : of,
            ...(p?.rotate != null ? { rotate : { axis : p.rotate.axis, degrees : p.rotate.degrees, ...(p.rotate.about != null ? { about : p.rotate.about } : {}) } } : {}),
            ...(p?.translate != null ? { translate : p.translate } : {}) });
        const features = { ...model.features, "clearance:a" : pose( ref( a ), poseA ), "clearance:b" : pose( ref( b ), poseB ),
            "clearance:both" : { type : "intersection", of : ["clearance:a", "clearance:b"] } as ModelFeature };
        return (output : string) => Graph.build( () => this.model.evaluate( { ...model, features : features, output : output } ), types );
    }

    // A pose's rigid transform, 3 by 4: the turn about its axis through its point, then the move (as a model's
    // transform feature makes it).
    private static poseMatrix( p : GraphPose ) : Array<Array<number>> {
        let M = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
        if (p.rotate != null) {
            const len = Vec.norm( p.rotate.axis );
            if (len == 0) throw new GraphError( "Graph: a rotation's axis must not be zero", "document", {} );
            // exact at quarter turns, and about a coordinate axis that coordinate kept exactly (#231)
            const R = Degrees.rotation( p.rotate.axis, p.rotate.degrees ), o = p.rotate.about ?? [0, 0, 0];
            M = R.map( (row, i) => [row[0], row[1], row[2], o[i] - (row[0] * o[0] + row[1] * o[1] + row[2] * o[2])] );
        }
        if (p.translate != null) for (let i = 0; i < 3; i++) M[i][3] += p.translate[i];
        return M;
    }

    // whether a result's own mesh is a closed 2-manifold, checked once per result (`closed`)
    private isClosed( R : BooleanResult ) : boolean {
        const m = R.mesh, c = this.closed.get( R );
        if (c != null && c.vertices == m.vertices.length && c.triangles == m.triangles.length) return c.closed;
        const closed = m.checkClosedManifold().closedManifold;
        this.closed.set( R, { vertices : m.vertices.length, triangles : m.triangles.length, closed } );
        return closed;
    }

    private known( r : ModelResult ) : { shell : BrepShell, meshes : Map<string, GraphMesh> } {
        let known = this.shells.get( r.result );
        if (known == null) {
            // (a result that is one solid's exact shell as it is meshes that shell, #117)
            known = { shell : r.shell ?? ShellBuilder.fromResult( r.result ), meshes : new Map() };
            this.shells.set( r.result, known );
        }
        return known;
    }

    // The result with its export mesh. A B-rep result whose export mesh is not closed (its faces meshed apart, #116)
    // is judged visual: the "export mesh" check says how many edges are open.
    private withMesh( r : GraphResult, options : GraphOptions ) : GraphResult {
        if (options.mesh == null) return r;
        const ex = this.exportMesh( r, options.mesh );
        if (r.lattice != null || options.mesh == "analysis") return { ...r, export : ex };
        const m = ex.mesh.checkClosedManifold();
        const check = { name : "export mesh", passed : m.closedManifold,
            detail : m.closedManifold ? "the export mesh is closed" : `the export mesh is not closed (${m.boundaryEdges} open and ${m.badEdges} non-manifold edges)` };
        const verdict : ModelVerdict = { ...r.verdict, ...Model.judge( r.verdict.checks.concat( [check] ), r.verdict.reasons ) };
        return { ...r, verdict : verdict, export : ex };
    }

    /**
     * Compiles a graph document into a model document. Number nodes become parameters and solid nodes features, under
     * their own ids. Refuses, with a message naming the node and the port: an unknown type or port, an id that is not
     * a name (or a number node named like a function or constant of `Expr`), a reference to a missing node or port,
     * a wire between a number and a solid, a solid input left unconnected, and an expression naming something other
     * than a number node, an output that is not a solid node, a top-level key the format does not have, and a `set`
     * for something other than a `number` node. Every output is checked, whichever one is compiled.
     */
    public static compile( doc : GraphDocument, options : GraphOptions = {} ) : ModelDocument {
        return Graph.compileTyped( doc, options ).model;
    }

    // Builds a model, reporting a failure as a `GraphError` at the node of the feature at fault (`types`: each
    // feature's node type).
    private static build( make : () => ModelResult, types : { [feature : string] : string } ) : ModelResult {
        try {
            return make();
        } catch (e) {
            if (e instanceof GraphError) throw e;
            const message = e instanceof Error ? e.message : String( e );
            const feature = e instanceof ModelError ? e.feature : undefined;
            const cause = e instanceof Error && (e as { cause? : unknown }).cause !== undefined ? (e as { cause? : unknown }).cause : e;
            throw new GraphError( message, "build", feature == null ? {} : { node : feature, type : types[feature] ?? (e as ModelError).type }, cause );
        }
    }

    // `compile`, with each feature's node type.
    private static compileTyped( doc : GraphDocument, options : GraphOptions ) : { model : ModelDocument, types : { [feature : string] : string }, looks : Array<GraphLook> } {
        const c = Graph.compileAll( doc, options, [], doc.components ?? {} );
        const names = Object.keys( doc.outputs );
        const want = options.output ?? names[0];
        let output : string;
        if (want.startsWith( "@" )) {
            const m = REF.exec( want.trim() );
            const f = m == null ? null : m[2] == null ? c.via[m[1]] ?? m[1] : c.features[m[1] + "/" + (c.outputs[`${m[1]}.${m[2]}`] ?? "")] != null ? m[1] + "/" + c.outputs[`${m[1]}.${m[2]}`] : null;
            if (f == null || c.features[f] == null) throw new GraphError( `Graph: the output "${want}" is ${JSON.stringify( want )}, not a reference to a solid node`, "document", { output : want } );
            output = f;
        } else {
            if (c.outputs[want] == null) throw new GraphError( `Graph: the document has no output "${want}" (${names.join( ", " )})`, "document", { output : want } );
            output = c.outputs[want];
        }
        const model : ModelDocument = { version : 1, parameters : c.parameters, ...(Object.keys( c.sketches ).length > 0 ? { sketches : c.sketches } : {}), features : c.features, output : output };
        if (doc.machine != null) model.machine = doc.machine;
        return { model : model, types : c.types, looks : c.looks };
    }

    /**
     * The looks that reach a model's output, with their values at the parameters' values and the faces they cover: a
     * face is a look's when it comes from a feature upstream of the look's solid (its name's path ends at one: "b.tube",
     * "bm/b.tube", "inst/b.side"). Innermost first: a look over fewer features comes before one over more, so a look
     * applied later in the graph covers an earlier one.
     */
    private static looksOf( looks : Array<GraphLook>, model : ModelDocument, faceNames : Array<string>, params : { [name : string] : number } ) : Array<GraphLookResult> {
        const upstream = Graph.upstreamIn( model, params );
        const reach = upstream( model.output );
        // each face's path: the feature ids before its name's first "." (inside "round(" and the like, the first name)
        const paths = faceNames.map( n => { const m = /[A-Za-z_][A-Za-z0-9_]*(?:\/[A-Za-z_][A-Za-z0-9_]*)*(?=\.)/.exec( n ); return m ? m[0] : ""; } );
        const num = ( v : ModelValue ) => typeof v == "number" ? v : Expr.evaluate( v, params );
        return looks.filter( l => reach.has( l.of ) ).map( l => ({ l, up : upstream( l.of ) }) ).sort( (a, b) => a.up.size - b.up.size || a.l.depth - b.l.depth ).map( ({ l, up }) => {
            const faces : Array<number> = [];
            paths.forEach( ( p, i ) => { for (const u of up) if (p == u || p.endsWith( "/" + u )) { faces.push( i ); return; } } );
            const values : { [k : string] : number | string } = {};
            // (a motif's SVG is text, kept as it is)
            for (const [k, v] of Object.entries( l.values )) values[k] = typeof v == "string" && (/^#/.test( v ) || /^[a-z]+$/.test( v ) && l.kind == "motif" && k == "motif" || k == "svg") ? v : num( v );
            return { id : l.id, kind : l.kind, values : values, faces : faces };
        } );
    }

    /**
     * The content hash of a graph document: what a component node's `hash` pins. `meta` and `view` are left out, so
     * moving a node or renaming the document does not change it.
     */
    public static hash( doc : GraphDocument ) : string {
        const lib = doc.components == null ? undefined : Object.fromEntries( Object.entries( doc.components ).map( ([k, d]) => [k, Graph.hash( d )] ) );
        return Model.hash( Model.canonical( { version : doc.version, nodes : doc.nodes, outputs : doc.outputs, machine : doc.machine, components : lib, requireFull : doc.requireFull } ) );
    }

    // Compiles a whole document: every parameter, every feature, and the feature of each output (plus, for each
    // instance's output, "instance.output" to the feature inside it, without the instance's prefix). `stack`: the
    // components being compiled, outermost first, to refuse a component that uses itself.
    // `inner`: a component's document, compiled for an instance, whose planes are checked by the instance (`Compiled.skews`)
    private static compileAll( doc : GraphDocument, options : GraphOptions, stack : Array<string>, library : Library, needOutputs : boolean = true, inner : boolean = false ) : Compiled {
        const where : Where = {};
        try {
            return Graph.compileIn( doc, options, stack, where, library, needOutputs, inner );
        } catch (e) {
            if (e instanceof GraphError) throw e;
            throw new GraphError( e instanceof Error ? e.message : String( e ), where.node != null ? "node" : "document", where );
        }
    }

    // `compileAll`'s work, keeping in `where` the node, port or output it is at, for the error if it fails.
    private static compileIn( doc : GraphDocument, options : GraphOptions, stack : Array<string>, where : Where, library : Library, needOutputs : boolean = true, forInstance : boolean = false ) : Compiled {
        const here = ( w : Where ) => { delete where.node; delete where.type; delete where.port; delete where.output; Object.assign( where, w ); };
        if (doc.version !== 2) throw new Error( `Graph: unknown document version ${String( ( doc as { version? : unknown } ).version )}` );
        for (const k of Object.keys( doc )) if (!TOP.includes( k )) throw new Error( `Graph: "${k}" is not a key of a graph document (${TOP.join( ", " )})` );
        if (stack.length > 0 && doc.components != null) throw new Error( `Graph: the component "${stack[stack.length - 1]}" has a library of its own; components are kept in the top document's "components"` );
        let nodes = doc.nodes ?? {};
        if (options.set != null) {
            nodes = { ...nodes };
            for (const [id, v] of Object.entries( options.set )) {
                if (nodes[id]?.type != "number") throw new Error( `Graph: cannot set "${id}", which is not a number node` );
                nodes[id] = { ...nodes[id], in : { ...nodes[id].in, value : v } };
            }
        }
        const numbers = new Set<string>();
        // each node's type; a component's is made from the document it uses
        const types : { [id : string] : GraphNodeType } = {};
        const inner : { [id : string] : { doc : GraphDocument, compiled : Compiled } } = {};
        const from = stack.length == 0 ? null : stack[stack.length - 1];
        for (const [id, n] of Object.entries( nodes )) {
            here( { node : id, type : n.type } );
            if (!ID.test( id )) throw new Error( `Graph: "${id}" is not a valid node id (letters, digits and _, not starting with a digit)` );
            // the graph's records are keyed by node id, and "__proto__" cannot be an entry of them: refused, not dropped
            if (id == "__proto__") throw new Error( `Graph: "__proto__" cannot be a node id; give the node another id` );
            if (n.type == "component") {
                if (typeof n.use != "string" || n.use == "") throw new Error( `Graph: component "${id}" has no "use"` );
                const own = n.use.startsWith( "#" );
                if (own && library[n.use.slice( 1 )] == null)
                    throw new Error( `Graph: component "${id}" uses "${n.use}", which is not in the document's components (${Object.keys( library ).join( ", " ) || "none"})` );
                if (!own && options.resolve == null) throw new Error( `Graph: component "${id}" uses "${n.use}", but nothing was given to resolve components` );
                if (stack.includes( n.use )) throw new Error( `Graph: component "${id}" uses "${n.use}", which uses itself (${[...stack, n.use].join( " → " )})` );
                const used = own ? library[n.use.slice( 1 )] : options.resolve!( n.use, from );
                if (n.hash != null && Graph.hash( used ) != n.hash)
                    throw new Error( `Graph: component "${id}" pins "${n.use}" at ${n.hash}, but it is now ${Graph.hash( used )}` );
                let compiled : Compiled;
                try {
                    compiled = Graph.compileAll( used, { resolve : options.resolve }, [...stack, n.use], library, true, true );
                } catch (e) {
                    // inside the instance: its path goes through the instance (the component's own document at fault
                    // is the instance node)
                    if (!(e instanceof GraphError)) throw e;
                    throw new GraphError( e.message, "node", e.node != null ? { node : id + "/" + e.node, type : e.type, port : e.port }
                        : { node : id, type : "component", output : e.output }, (e as { cause? : unknown }).cause );
                }
                inner[id] = { doc : used, compiled : compiled };
                types[id] = Graph.componentType( n.use, used );
            } else if (n.use != null || n.hash != null) throw new Error( `Graph: node "${id}" has "use" or "hash", which only a component has` );
            // a sketch's type is made from its document: its parameters are inputs, what it publishes outputs
            if (n.type == "sketch") types[id] = Graph.sketchType( n, id );
            else if (n.sketch != null) throw new Error( `Graph: node "${id}" has "sketch", which only a sketch node has` );
            const t = types[id] ?? (Object.prototype.hasOwnProperty.call( Graph.REGISTRY, n.type ) ? Graph.REGISTRY[n.type] : undefined);
            const removed = REMOVED_TYPES.get( n.type );
            if (t == null) throw new Error( `Graph: node "${id}" has an unknown type "${n.type}"` + (removed != null ? "; " + removed : "") );
            types[id] = t;
            for (const k of Object.keys( n.in ?? {} )) if (t.inputs[k] == null) { here( { node : id, type : n.type, port : k } ); throw new Error( `Graph: node "${id}" (${n.type}) has no input "${k}"` ); }
            if (Graph.isParam( t )) {
                // a number node (or an integer node) is a parameter, named by its id in expressions
                if (Expr.reserved( id )) throw new Error( `Graph: "${id}" is a function or constant of expressions; give the number node another id` );
                numbers.add( id );
            }
        }
        // the number outputs of nodes that also give a solid (a sweep's ends, #134): parameters named id_port
        const outputsOf : { [name : string] : string } = {};
        for (const [id, n] of Object.entries( nodes )) {
            const t = types[id];
            if (Graph.isNumber( t )) continue;
            for (const [port, w] of Object.entries( t.outputs )) {
                if (w != "number" || !Graph.offers( n, port )) continue;
                const name = `${id}_${port}`;
                here( { node : id, type : n.type } );
                if (nodes[name] != null) throw new Error( `Graph: the node "${name}" has the name of "${id}"'s output ${port} in expressions; give it another id` );
                const other = own( outputsOf, name );
                if (other !== undefined && other != id)
                    throw new Error( `Graph: "${id}"'s output ${port} and an output of "${other}" would both be "${name}" in expressions; give one of them another id` );
                numbers.add( name );
                outputsOf[name] = id;
            }
        }
        // "@id" or "@id.value" in an expression is the number node id; "@id.port" a number output of a node that
        // gives a solid too, id_port. A sketch may publish a dimension called "value": its "@sk.value" is sk_value, as its wire is
        const deref = ( text : string ) => text.replace( /@([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_]*))?/g,
            ( _all : string, id : string, port? : string ) => port == null || (port == "value" && own( nodes, id )?.type != "sketch") ? id : `${id}_${port}` );
        // the looks wired through, while one wire is followed (a cycle of looks is refused)
        const seen = new Set<string>();
        // "@id" or "@id.port", checked against the node's outputs and the wire's type: the node and output it comes from, the
        // type, and the verdict (exact, or a lossless conversion); a refused wire throws, naming the node, the port and both types
        const source = ( id : string, k : string, v : string, want : WireType | WireKinds ) => {
            here( { node : id, type : nodes[id].type, port : k } );
            const m = REF.exec( v.trim() );
            if (m == null) throw new Error( `Graph: "${id}.${k}" must be a reference like "@node", not "${v}"` );
            const src = nodes[m[1]];
            if (src == null) throw new Error( `Graph: "${id}.${k}" refers to "${m[1]}", which is not a node` );
            const outs = types[m[1]].outputs;
            const port = m[2] ?? Object.keys( outs )[0];
            if (outs[port] == null) throw new Error( `Graph: "${id}.${k}" refers to "${m[1]}.${port}", which is not an output` );
            const wh : WireWhere = { node : id, port : k, from : m[1], out : port };
            // what the output gives: a transform's outputs give what their paired inputs were given, so a transform with that
            // input unwired gives nothing, and its "geometry" output has the type of what is wired (the document says, `resolve`)
            let have : WireType;
            if (Graph.isTransform( src.type )) {
                const r = Graph.resolve( nodes, m[1], port, library );
                if (r == null) throw new Error( `Graph: "${id}.${k}" refers to "${m[1]}.${port}", whose type cannot be told; check the wire into "${m[1]}"` );
                if ("input" in r) throw new Error( Wires.empty( wh, want, `${r.node}.${r.input}` ) );
                have = r.type;
            } else have = outs[port] as WireType;
            // one table decides, the editor's too (`Wires.accepts`)
            const verdict = Wires.accepts( want, have );
            if (verdict.verdict == "refused") {
                // a port that stands in for a released one (a transform's "geometry" for "of") sends a source the released port takes there
                const p = types[id].inputs[k];
                const instead = p.kind == "geometry" ? (p.replaces ?? []).find( q => Graph.accepts( types[id].inputs[q], have ).verdict != "refused" ) : undefined;
                throw new Error( Wires.refusal( instead == null ? wh : { ...wh, instead : instead }, want, have, verdict ) );
            }
            return { id : m[1], port : port, node : src, have : have, verdict : verdict };
        };
        // the node a wire comes from, as the model names it (a number node's parameter, a solid's feature)
        const wire = ( id : string, k : string, v : string, want : WireType | WireKinds ) : string => {
            const s = source( id, k, v, want );
            if (want == "number" && !Graph.isParam( types[s.id] )) {
                if (!numbers.has( `${s.id}_${s.port}` )) throw new Error( `Graph: "${id}.${k}" refers to "${s.id}.${s.port}", which ${Graph.why( s.node, s.port )}` );
                return `${s.id}_${s.port}`;
            }
            // a sketch's output is the sketch's node and the output's name: "sk.regions", "sk.P" (no node id holds a ".")
            if (s.node.type == "sketch") return `${s.id}.${s.port}`;
            // a look passes its solid through
            if (s.node.type.startsWith( "look/" )) {
                const of = s.node.in?.of;
                if (typeof of != "string" || of.trim() == "") throw new Error( `Graph: "${id}.${k}" goes through "${s.id}", which is given no solid` );
                if (seen.has( s.id )) throw new Error( `Graph: "${s.id}" goes through itself` );
                seen.add( s.id );
                try { return wire( s.id, "of", of, want ); } finally { seen.delete( s.id ); }
            }
            // an instance's output is a feature inside it
            return inner[s.id] != null ? s.id + "/" + inner[s.id].compiled.outputs[s.port] : s.id;
        };
        // a number input: literal, expression over number nodes ("@h" may stand for "h"), or a wire
        const number = ( id : string, k : string ) : ModelValue => {
            here( { node : id, type : nodes[id].type, port : k } );
            const p = types[id].inputs[k] as Extract<GraphPort, { kind : "number" }>;
            const v = own( nodes[id].in ?? {}, k ) ?? p.value;
            if (typeof v == "number") return v;
            if (typeof v != "string") throw new Error( `Graph: "${id}.${k}" must be a number or an expression` );
            if (REF.test( v.trim() )) return wire( id, k, v, "number" );
            const text = deref( v );
            for (const name of Expr.names( text ))
                if (!numbers.has( name )) throw new Error( `Graph: "${id}.${k}" uses "${name}", which is not a number node` );
            return `(${text})`;
        };
        const input = ( id : string, k : string ) : ModelValue => {
            here( { node : id, type : nodes[id].type, port : k } );
            const p = types[id].inputs[k];
            const v = nodes[id].in?.[k];
            switch (p.kind) {
                case "number": return number( id, k );
                case "solid":
                    if (typeof v != "string" || v.trim() == "") throw new Error( `Graph: "${id}.${k}" (${p.label}) needs a solid` );
                    return wire( id, k, v, "solid" );
                case "choice": {
                    const c = v ?? p.value;
                    if (typeof c != "string" || !p.options.includes( c )) throw new Error( `Graph: "${id}.${k}" must be one of ${p.options.join( ", " )}` );
                    return c;
                }
                case "text": case "function": case "points":
                    if (v != null && typeof v != "string") throw new Error( `Graph: "${id}.${k}" must be text` );
                    return v ?? p.value;
                case "outline": throw new Error( `Graph: "${id}.${k}" is a profile, not a number or text` );
                case "curve": case "integer": case "boolean": case "colour": case "domain": case "point": case "vector": case "plane": case "surface": case "mesh":
                    throw new Error( `Graph: "${id}.${k}" is ${Wires.article( p.kind )} ${p.kind}, not a number or text` );
                case "geometry": throw new Error( `Graph: "${id}.${k}" is geometry, not a number or text` );
                case "region": throw new Error( `Graph: "${id}.${k}" is the regions of a sketch, not a number or text` );
            }
        };
        // an outline input: the region's JSON, its shape checked here and its geometry when it is built
        const outline = ( id : string, k : string ) : ProfileSpec => {
            here( { node : id, type : nodes[id].type, port : k } );
            const p = types[id].inputs[k] as Extract<GraphPort, { kind : "outline" }>;
            const v = own( nodes[id].in ?? {}, k ) ?? p.value;
            const path = ( q : unknown, what : string ) => {
                const o = q as { kind? : unknown, segments? : unknown, center? : unknown, r? : unknown, start? : unknown };
                if (o == null || typeof o != "object") throw new Error( `Graph: "${id}.${k}" ${what} must be a path or a circle` );
                if (o.kind == "circle") { if (!Array.isArray( o.center ) || typeof o.r != "number") throw new Error( `Graph: "${id}.${k}" ${what} is a circle with a center [x, y] and a radius r` ); return; }
                if (o.kind != "path" || !Array.isArray( o.start ) || !Array.isArray( o.segments ) || o.segments.length == 0)
                    throw new Error( `Graph: "${id}.${k}" ${what} must be { kind: "path", start: [x, y], segments: [...] } or { kind: "circle", center: [x, y], r }` );
            };
            if (v == null || typeof v != "object" || Array.isArray( v )) throw new Error( `Graph: "${id}.${k}" must be a profile { outer, holes }` );
            const spec = v as ProfileSpec;
            path( spec.outer, "outer" );
            if (spec.holes != null && !Array.isArray( spec.holes )) throw new Error( `Graph: "${id}.${k}" holes must be a list of paths` );
            (spec.holes ?? []).forEach( ( h, i ) => path( h, `hole ${i}` ) );
            return spec;
        };
        // a function input, as the expression it is at one value of its variable: the variable becomes that number,
        // in parentheses, and the number nodes it names stay names, so the model keeps the parameters
        const sampler = ( id : string, k : string ) : ( t : number ) => ModelValue => {
            // a function a wired curve replaces is never sampled (`curvePort` refuses it given beside the wire), so an empty one is not read
            for (const [q, c] of Object.entries( types[id].inputs ))
                if (c.kind == "curve" && (c.replaces ?? []).includes( k ) && Graph.wired( nodes[id].in?.[q] ))
                    return () => { throw new Error( `Graph: "${id}.${k}" is replaced by the curve wired into "${id}.${q}"` ); };
            const p = types[id].inputs[k] as Extract<GraphPort, { kind : "function" }>;
            const def = definition( id, k );
            return ( t : number ) => substitute( def, p.variable, t );
        };
        // a function input as it is written: a number as it is, an expression with its references made names, its names
        // checked (the variable, or a number node)
        const definition = ( id : string, k : string ) : ModelValue => {
            const p = types[id].inputs[k] as Extract<GraphPort, { kind : "function" }>;
            const v = own( nodes[id].in ?? {}, k ) ?? p.value;
            if (typeof v == "number") return v;
            if (typeof v != "string" || v.trim() == "") throw new Error( `Graph: "${id}.${k}" must be an expression of ${p.variable}` );
            const text = deref( v );
            for (const name of Expr.names( text ))
                if (name != p.variable && !numbers.has( name )) throw new Error( `Graph: "${id}.${k}" uses "${name}", which is neither ${p.variable} nor a number node` );
            return text;
        };
        // a function's definition at one value of its variable: the variable becomes that number, in parentheses
        const substitute = ( def : ModelValue, variable : string, t : number ) : ModelValue =>
            typeof def == "number" ? def : `(${def.replace( WORD, w => w == variable ? `(${t})` : w )})`;
        // a number or expression of a value written in a document (a point's coordinate, a domain's end): a number as it is, an
        // expression with its references made names and its names checked
        const item = ( id : string, k : string, x : unknown ) : ModelValue => {
            const finite = ( v : number, written : string ) : number => {
                if (!Number.isFinite( v )) throw new Error( `Graph: "${id}.${k}" has "${written}", which is not a finite number; write a decimal number or an expression` );
                return v;
            };
            if (typeof x == "number") return finite( x, String( x ) );
            const text = String( x ).trim();
            if (DECIMAL.test( text )) return finite( +text, text );
            // what `+text` reads as a number but is not written in decimal ("Infinity", "0x10"); "NaN" is a name, refused below
            // unless a number node has it
            if (text != "" && !isNaN( +text )) return finite( NaN, text );
            if (text == "") throw new Error( `Graph: "${id}.${k}" has an empty value; write a number or an expression` );
            const d = deref( text );
            for (const name of Expr.names( d ))
                if (!numbers.has( name )) throw new Error( `Graph: "${id}.${k}" uses "${name}", which is not a number node` );
            return `(${d})`;
        };
        const triple = ( id : string, k : string, v : unknown ) : Pt => (v as Array<unknown>).map( x => item( id, k, x ) ) as Pt;
        // the value a node's own output gives, by node id (a value node, a mesh), kept once compiled with its type and the persistent
        // name it holds (WIRE-03): the node's id, where the value is made
        const values : { [id : string]: Held } = {};
        const busy = new Set<string>();
        const given = ( id : string, make : () => unknown ) : Held => {
            if (Object.prototype.hasOwnProperty.call( values, id )) return values[id];
            if (busy.has( id )) { here( { node : id, type : nodes[id].type } ); throw new Error( `Graph: "${id}" goes through itself` ); }
            busy.add( id );
            const was = { ...where };
            try { values[id] = { type : Object.values( types[id].outputs )[0] as WireType, name : id, data : make() }; } finally { busy.delete( id ); }
            here( was );
            return values[id];
        };
        // what a node of a value type gives, and what it is
        const valueOf = ( id : string ) : unknown => heldOf( id ).data;
        const heldOf = ( id : string ) : Held => {
            // a sketch's output, "sk.port"
            const dot = id.indexOf( "." );
            if (dot > 0) return sketchHeld( id.slice( 0, dot ), id.slice( dot + 1 ) );
            const n = nodes[id];
            switch (n.type) {
                case "sketch": return sketchHeld( id, "regions" );
                case "integer": return { type : "integer", name : id, data : id };
                case "text": return given( id, () => textOf( id ) );
                case "boolean": case "colour": case "domain": case "point": case "vector": case "plane": case "surface":
                    return given( id, () => typed( id, "value" ) );
                case "curve/function": case "curve/line": case "curve/arc": case "curve/circle": case "curve": {
                    const c = curveOf( id );
                    return { type : "curve", kind : c.kind, name : c.name, data : c };
                }
                case "mesh/from-solid": { const m = meshOf( id ); return { type : "mesh", name : m.name, data : m }; }
                case "transform/move": case "transform/rotate": case "transform/scale": case "transform/place": return moved( id );
                default: throw new Error( `Graph: node "${id}" (${n.type}) gives no value to wire` );
            }
        };
        // a typed input (anything but a number or a solid): a wire from a node of the type, or one a lossless conversion makes
        // fit, or the type's JSON form written in the document (or its default), checked as the schema and `Wires.check` say
        const typed = ( id : string, k : string ) : unknown => {
            here( { node : id, type : nodes[id].type, port : k } );
            const p = types[id].inputs[k];
            const want = Graph.portType( p ) as WireType;
            const v = nodes[id].in?.[k];
            if (typeof v == "string" && REF.test( v.trim() )) {
                const s = source( id, k, v, want );
                const key = s.node.type == "sketch" ? `${s.id}.${s.port}` : s.id;
                if (s.verdict.verdict == "converted") {
                    if (want == "domain" && s.have == "number") return [0, wire( id, k, v, "number" )];
                    if (want == "vector" && s.have == "point") return valueOf( key );
                    throw new Error( Wires.refusal( { node : id, port : k, from : s.id, out : s.port }, want, s.have, { verdict : "refused", why : "none" } ) );
                }
                return valueOf( key );
            }
            const written = v ?? ("value" in p ? p.value : undefined);
            if (written === undefined || written === null) {
                if ("optional" in p && p.optional) return undefined;
                throw new Error( `Graph: "${id}.${k}" (${p.label}) needs ${Wires.article( want )} ${want}` );
            }
            const bad = Wires.check( want, written );
            if (bad != null) throw new Error( Wires.invalid( id, k, want, bad ) );
            switch (want) {
                case "boolean": case "colour": return written;
                case "domain": return (written as Array<unknown>).map( x => item( id, k, x ) );
                case "point": case "vector": return triple( id, k, written );
                case "plane": { const w = written as GraphPlane; return { origin : triple( id, k, w.origin ), x : triple( id, k, w.x ), y : triple( id, k, w.y ) }; }
                case "surface": {
                    const w = written as GraphSurfaceData;
                    return { degreeU : w.degreeU, degreeV : w.degreeV, knotsU : w.knotsU, knotsV : w.knotsV, weights : w.weights ?? null,
                        points : w.points.map( row => row.map( q => triple( id, k, q ) ) ) };
                }
                default: throw new Error( `Graph: "${id}.${k}" takes ${Wires.article( want )} ${want}, which has no value to write; connect ${Wires.article( want )} ${want} output` );
            }
        };
        // an integer node's value: a whole number written, an expression (checked whole when evaluated), or an integer wire
        const integer = ( id : string ) : ModelValue => {
            here( { node : id, type : nodes[id].type, port : "value" } );
            const p = types[id].inputs.value as Extract<GraphPort, { kind : "integer" }>;
            const v = nodes[id].in?.value ?? p.value;
            if (typeof v == "number") {
                if (!Number.isSafeInteger( v )) throw new Error( `Graph: "${id}.value" takes an integer, but it is ${v}; give a whole number` );
                return v;
            }
            if (typeof v != "string") throw new Error( Wires.invalid( id, "value", "integer", "an integer is a whole number or an expression" ) );
            if (REF.test( v.trim() )) return wire( id, "value", v, "integer" );
            const text = deref( v );
            for (const name of Expr.names( text ))
                if (!numbers.has( name )) throw new Error( `Graph: "${id}.value" uses "${name}", which is not a number node` );
            return `(${text})`;
        };
        // a text node's value: the string as written
        const textOf = ( id : string ) : string => {
            here( { node : id, type : nodes[id].type, port : "value" } );
            const p = types[id].inputs.value as Extract<GraphPort, { kind : "text" }>;
            const v = nodes[id].in?.value ?? p.value;
            if (typeof v != "string") throw new Error( Wires.invalid( id, "value", "text", "a text is a string" ) );
            return v;
        };
        // a plane's axes made unit (x / |x|, y less its part along x, made unit), numbers folded; a plane whose x is zero or
        // whose y lies along x has no frame, and one whose y is not at right angles to x is refused (Model.skewed, the owner's
        // decision of 2026-12-10 on #175): at once when its axes are numbers, and when the parameters are known (`skews`,
        // checked before the compile returns) when they are expressions
        // planes whose axes are expressions, checked for right angles once the parameters are known (below), an instance's
        // among them, at the instance's values
        const skews : Array<Skew> = [];
        const squared = ( w : Frame, at : Where, say : ( reason : string ) => string ) : Frame => {
            const fail = ( reason : string ) : never => { here( at ); throw new Error( say( reason ) ); };
            const dot = ( a : Pt, b : Pt ) => plus( plus( times( a[0], b[0] ), times( a[1], b[1] ) ), times( a[2], b[2] ) );
            const lx = root( dot( w.x, w.x ) );
            if (lx === 0) fail( "its x axis has no length" );
            const ex = w.x.map( c => over( c, lx ) ) as Pt;
            const d = dot( w.y, ex );
            const yp = w.y.map( ( c, i ) => minus( c, times( d, ex[i] ) ) ) as Pt;
            const ly = root( dot( yp, yp ) );
            if (typeof ly == "number" && w.y.every( c => typeof c == "number" )) {
                const ny = Math.sqrt( (w.y as Array<number>).reduce( ( a, c ) => a + c * c, 0 ) );
                if (ny == 0 || ly <= PARALLEL * ny) fail( "its y axis lies along its x axis" );
            }
            // after the checks above, so an x of no length or a y along x is named as such
            if ([...w.x, ...w.y].every( c => typeof c == "number" )) {
                const skew = Model.skewed( w.x as Array<number>, w.y as Array<number> );
                if (skew != null) fail( skew );
            } else skews.push( { x : w.x, y : w.y, at : at, say : say } );
            return { origin : w.origin, x : ex, y : yp.map( c => over( c, ly ) ) as Pt };
        };
        const frameOf = ( id : string, k : string ) : Frame => {
            const w = typed( id, k ) as Frame;
            const r = REF.exec( String( nodes[id].in?.[k] ?? "" ).trim() );
            const from = r == null ? null : { node : id, port : k, from : r[1], out : r[2] ?? Object.keys( types[r[1]].outputs )[0] };
            return squared( w, { node : id, type : nodes[id].type, port : k },
                reason => from == null ? Wires.invalid( id, k, "plane", reason ) : Wires.failed( from, "plane", "plane", reason ) );
        };
        // the curves compiled so far, by node id: each kept as its definition (kind and expressions), never only as the
        // samples a consumer takes, so a consumer may follow it exactly later (#217)
        const curves : { [id : string] : CompiledCurve } = {};
        const curveOf = ( id : string ) : CompiledCurve => {
            if (curves[id] != null) return curves[id];
            // a curve a sketch publishes, "sk.a"
            const dot = id.indexOf( "." );
            if (dot > 0) return curves[id] = sketchCurve( id.slice( 0, dot ), id.slice( dot + 1 ) );
            const n = nodes[id];
            // a transformed curve: the exact image of the curve it was given
            if (Graph.isTransform( n.type )) {
                const h = moved( id );
                if (h.type != "curve") throw new Error( `Graph: "${id}.geometry" gives ${Wires.article( h.type )} ${h.type}, not a curve` );
                return h.data as CompiledCurve;
            }
            if (busy.has( id )) { here( { node : id, type : n.type } ); throw new Error( `Graph: "${id}" goes through itself` ); }
            busy.add( id );
            const was = { ...where };
            here( { node : id, type : n.type } );
            let c : CurveDefinition;
            try {
                switch (n.type) {
                    case "curve/function": c = { kind : "function", variable : "t", x : definition( id, "x" ), y : definition( id, "y" ), z : definition( id, "z" ) }; break;
                    case "curve/line": c = { kind : "line", from : typed( id, "from" ) as Pt, to : typed( id, "to" ) as Pt }; break;
                    case "curve/arc": case "curve/circle": {
                        const circle = n.type == "curve/circle";
                        const plane = frameOf( id, "plane" ), radius = number( id, "radius" );
                        const angles = circle ? [0, 360] : typed( id, "angles" ) as [ModelValue, ModelValue];
                        c = { kind : circle ? "circle" : "arc", plane : plane, radius : radius, from : angles[0], to : angles[1] };
                        break;
                    }
                    case "curve": {
                        // a curve literal, or another curve wired in
                        const v = n.in?.value;
                        if (typeof v == "string" && REF.test( v.trim() )) { const { name : _inner, ...def } = curveOf( wire( id, "value", v, "curve" ) ); c = def; break; }
                        here( { node : id, type : n.type, port : "value" } );
                        const w = (v ?? (types[id].inputs.value as Extract<GraphPort, { kind : "curve" }>).value) as GraphCurveData;
                        const bad = Wires.check( "curve", w );
                        if (bad != null) throw new Error( Wires.invalid( id, "value", "curve", bad ) );
                        c = { kind : "nurbs", degree : w.degree, knots : w.knots, points : w.points.map( q => triple( id, "value", q ) ), weights : w.weights ?? null };
                        break;
                    }
                    default: throw new Error( `Graph: node "${id}" (${n.type}) gives no curve` );
                }
            } finally { busy.delete( id ); }
            here( was );
            return curves[id] = { ...c, name : id };
        };
        // what sketches publish, measured on the solved sketch: hidden parameters `{sk}__{name}` (a measure, ModelMeasure),
        // which the expressions of the points and curves below use
        // a node and its type, by id, for the sketch's helpers below (an id they are given always names a node)
        const nodeAt = ( id : string ) : GraphNode => {
            const n = own( nodes, id );
            if (n === undefined) throw new Error( `Graph: there is no node "${id}"` );
            return n;
        };
        const typeAt = ( id : string ) : GraphNodeType => {
            const t = own( types, id );
            if (t === undefined) throw new Error( `Graph: there is no node "${id}"` );
            return t;
        };
        const measures : { [name : string] : ModelMeasure } = {};
        const measured = ( sk : string, name : string, what : string ) : string => {
            const p = `${sk}__${name}`;
            if (numbers.has( p ) || Object.prototype.hasOwnProperty.call( nodes, p )) throw new Error( `Graph: the sketch "${sk}" needs the name "${p}" for what it publishes, and a node has it; give that node another id` );
            // two published things may not claim one name for different measures (a point "a_from" and the start of a
            // segment "a"): one would silently take the other's value
            const had = own( measures, p );
            if (had !== undefined && (had.sketch != sk || had.measure != what))
                throw new Error( `Graph: the sketch "${sk}" publishes two things that need the name "${p}" (for ${had.measure} and ${what}); give one of them another id` );
            measures[p] = { sketch : sk, measure : what };
            return p;
        };
        // a sketch's plane, as a consumer uses it (unit axes); the plane z = 0 when its input is left alone
        const frames : { [sk : string] : Frame | null } = {};
        const sketchFrame = ( sk : string ) : Frame | null => {
            if (!Object.prototype.hasOwnProperty.call( frames, sk )) frames[sk] = Graph.wired( nodeAt( sk ).in?.plane ) ? frameOf( sk, "plane" ) : null;
            return frames[sk] ?? null;
        };
        // a point (u, v) of the sketch's plane in space: origin + u x + v y
        const onPlane = ( sk : string, u : string, v : string ) : Pt => {
            const f = sketchFrame( sk );
            if (f == null) return [u, v, 0];
            return [0, 1, 2].map( i => `(${String( f.origin[i] )}) + ${u} * (${String( f.x[i] )}) + ${v} * (${String( f.y[i] )})` ) as Pt;
        };
        const entityOf = ( sk : string, port : string ) => {
            const e = (nodeAt( sk ).sketch?.entities ?? []).find( x => x.id == port );
            if (e == null) throw new Error( `Graph: the sketch "${sk}" publishes "${port}", which is not one of its entities` );
            return e;
        };
        // a point of a sketch, by the name of what publishes it and its role ("P", "a_from")
        const pointOf = ( sk : string, name : string, point : string ) : Pt => onPlane( sk, measured( sk, `${name}_u`, `${point}.u` ), measured( sk, `${name}_v`, `${point}.v` ) );
        // a published curve: a segment a line, a circle or an arc on the plane through its centre parallel to the sketch's
        const sketchCurve = ( sk : string, port : string ) : CompiledCurve => {
            const e = entityOf( sk, port );
            const f = sketchFrame( sk ), x : Pt = f?.x ?? [1, 0, 0], y : Pt = f?.y ?? [0, 1, 0];
            const name = `${sk}/${port}`;
            switch (e.kind) {
                case "segment": return { kind : "line", from : pointOf( sk, `${port}_from`, e.from ), to : pointOf( sk, `${port}_to`, e.to ), name : name };
                case "circle": return { kind : "circle", plane : { origin : pointOf( sk, `${port}_centre`, e.centre ), x : x, y : y }, radius : measured( sk, `${port}_r`, `${port}.r` ), from : 0, to : 360, name : name };
                case "arc": {
                    // counter-clockwise from its start to its end: the end taken past the start, by less than a turn
                    const a = measured( sk, `${port}_start`, `${port}.start` ), b = measured( sk, `${port}_end`, `${port}.end` );
                    return { kind : "arc", plane : { origin : pointOf( sk, `${port}_centre`, e.centre ), x : x, y : y }, radius : measured( sk, `${port}_r`, `${port}.r` ),
                        from : a, to : `${a} + ((${b} - ${a}) - 360 * floor((${b} - ${a}) / 360))`, name : name };
                }
                default: throw new Error( `Graph: the sketch "${sk}" publishes "${port}", a point, not a curve` );
            }
        };
        // what a sketch's output holds: the sketch and its regions by its id (the model solves it), the report, a
        // published point or curve
        const sketchHeld = ( sk : string, port : string ) : Held => {
            const type = typeAt( sk ).outputs[port] as WireType | undefined;
            const name = port == "regions" ? sk : `${sk}/${port}`;
            switch (type) {
                case "sketch": case "region": return { type : type, name : name, data : { sketch : sk } };
                case "text": return { type : "text", name : name, data : { report : sk } };
                case "point": return { type : "point", name : name, data : pointOf( sk, port, entityOf( sk, port ).id ) };
                case "curve": { const c = curveOf( `${sk}.${port}` ); return { type : "curve", kind : c.kind, name : c.name, data : c }; }
                default: throw new Error( `Graph: "${sk}.${port}" gives no value to wire` );
            }
        };
        // a sketch node as the model takes it: its document, the values of the inputs that are given (wired or written;
        // one left alone keeps the document's value), and its plane when one is given
        const sketchOf = ( id : string ) : ModelSketch => {
            const n = nodeAt( id ), doc = n.sketch as SketchDocument;
            const params : { [name : string] : ModelValue } = Object.create( null ) as { [name : string] : ModelValue };
            for (const k of Object.keys( doc.params ?? {} )) if (own( n.in ?? {}, k ) != null) params[k] = number( id, k );
            const f = sketchFrame( id );
            return { document : doc, ...(Object.keys( params ).length > 0 ? { params : params } : {}), ...(f != null ? { plane : { origin : f.origin, x : f.x, y : f.y } } : {}),
                ...(doc.requireFull === true ? { requireFull : true } : {}) };
        };
        // a profile input: the region of a sketch wired in ("region"), or the profile written out; both is refused
        const profileOf = ( id : string ) : ProfileSpec | { sketch : string } => {
            const n = nodeAt( id ), r = n.in?.region;
            if (!Graph.wired( r )) return outline( id, "profile" );
            here( { node : id, type : n.type, port : "region" } );
            if (n.in?.profile != null) throw new Error( `Graph: "${id}.region" is wired, so "${id}.profile" would be ignored; remove profile from "${id}" or the wire` );
            if (typeof r != "string") throw new Error( `Graph: "${id}.region" must be a reference like "@node", not ${JSON.stringify( r )}` );
            // a sketch's output is "sk.regions" (no node id holds a "."): the sketch is the part before the dot
            const w = wire( id, "region", r, "region" );
            return { sketch : w.slice( 0, w.indexOf( "." ) ) };
        };
        // a mesh node: the solid it meshes (a wire, not a feature of its own) and the tolerance; it builds nothing here
        const meshOf = ( id : string ) : CompiledMesh => {
            if (Graph.isTransform( nodes[id].type )) {
                const h = moved( id );
                if (h.type != "mesh") throw new Error( `Graph: "${id}.geometry" gives ${Wires.article( h.type )} ${h.type}, not a mesh` );
                return h.data as CompiledMesh;
            }
            return given( id, () => {
                const of = nodes[id].in?.of;
                here( { node : id, type : nodes[id].type, port : "of" } );
                if (typeof of != "string" || of.trim() == "") throw new Error( `Graph: "${id}.of" (solid) needs a solid` );
                return { kind : "from-solid", of : wire( id, "of", of, "solid" ), tolerance : number( id, "tolerance" ), name : id, maps : [] };
            } ).data as CompiledMesh;
        };
        // the affine map of a transform node, from its own inputs (numbers folded): a move's translation, a rotation about x, y
        // or z by the angle in degrees, a scale by a factor (never zero), a place's frame: x along u, y along v less its part
        // along u, z along u x v, the origin at (x, y, z) (as the model's transform feature makes them)
        const mapOf = ( id : string ) : Affine => {
            const n = nodes[id];
            const I = () : Array<Array<ModelValue>> => [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
            const zero : Pt = [0, 0, 0];
            const pt = ( a : string, b : string, c : string ) : Pt => [number( id, a ), number( id, b ), number( id, c )];
            switch (n.type) {
                case "transform/move": return { L : I(), T : pt( "x", "y", "z" ), k : 1, U : I() };
                case "transform/rotate": {
                    const axis = input( id, "axis" ) as string, d = number( id, "degrees" );
                    const a : ModelValue = typeof d == "number" ? d * Math.PI / 180 : `rad(${d})`;
                    const c : ModelValue = typeof a == "number" ? Fdlibm.cos( a ) : `cos(${a})`, sn : ModelValue = typeof a == "number" ? Fdlibm.sin( a ) : `sin(${a})`;
                    const ns : ModelValue = typeof sn == "number" ? -sn : `(-${sn})`;
                    const R = axis == "x" ? [[1, 0, 0], [0, c, ns], [0, sn, c]] : axis == "y" ? [[c, 0, sn], [0, 1, 0], [ns, 0, c]] : [[c, ns, 0], [sn, c, 0], [0, 0, 1]];
                    return { L : R, T : zero, k : 1, U : R };
                }
                case "transform/scale": {
                    const f = number( id, "factor" );
                    if (f === 0) throw new Error( `Graph: "${id}.factor" must not be zero` );
                    // a negative factor mirrors: the plane's axes are turned over (their image is unit again) and a radius grows by |factor|
                    const sign : ModelValue = typeof f == "number" ? Math.sign( f ) : `(${f} / abs(${f}))`;
                    const diag = ( x : ModelValue ) : Array<Array<ModelValue>> => [[x, 0, 0], [0, x, 0], [0, 0, x]];
                    return { L : diag( f ), T : zero, k : typeof f == "number" ? Math.abs( f ) : `abs(${f})`, U : diag( sign ) };
                }
                case "transform/place": {
                    const w = squared( { origin : pt( "x", "y", "z" ), x : pt( "ux", "uy", "uz" ), y : pt( "vx", "vy", "vz" ) }, { node : id, type : n.type, port : "ux" },
                        reason => `Graph: "${id}" cannot place in a frame: ${reason}; give "ux", "uy", "uz" and "vx", "vy", "vz" two directions at right angles` );
                    const Z : Pt = [minus( times( w.x[1], w.y[2] ), times( w.x[2], w.y[1] ) ), minus( times( w.x[2], w.y[0] ), times( w.x[0], w.y[2] ) ), minus( times( w.x[0], w.y[1] ), times( w.x[1], w.y[0] ) )];
                    const L = [0, 1, 2].map( i => [w.x[i], w.y[i], Z[i]] );
                    return { L : L, T : w.origin, k : 1, U : L };
                }
                default: throw new Error( `Graph: node "${id}" (${n.type}) is not a transform` );
            }
        };
        // a transform's "geometry" output: the curve, surface or mesh wired into its "geometry" input, mapped (the exact image of a
        // curve or surface, a mesh kept with the map's rows). Its name is the transform's id before the name of what it was given
        const movedMemo : { [id : string] : Held } = {};
        const moved = ( id : string ) : Held => {
            if (movedMemo[id] != null) return movedMemo[id];
            const n = nodes[id];
            if (busy.has( id )) { here( { node : id, type : n.type } ); throw new Error( `Graph: "${id}" goes through itself` ); }
            busy.add( id );
            const was = { ...where };
            try {
                here( { node : id, type : n.type, port : "geometry" } );
                const v = n.in?.geometry;
                const port = types[id].inputs.geometry as Extract<GraphPort, { kind : "geometry" }>;
                if (!Graph.wired( v )) throw new Error( `Graph: "${id}.geometry" (geometry) needs ${Wires.kinds( port.kinds )}` );
                for (const r of port.replaces ?? [])
                    if (Graph.wired( n.in?.[r] )) throw new Error( `Graph: "${id}.geometry" is wired, so "${id}.${r}" would be ignored; remove ${r} from "${id}" or the wire` );
                if (typeof v != "string") throw new Error( `Graph: "${id}.geometry" must be a reference like "@node", not ${JSON.stringify( v )}` );
                const s = source( id, "geometry", v, { geometry : port.kinds } );
                // a sketch's output by its port (a published curve), as a typed input takes it
                const inner = heldOf( s.node.type == "sketch" ? `${s.id}.${s.port}` : s.id );
                const A = mapOf( id );
                here( { node : id, type : n.type, port : "geometry" } );
                const name = `${id}/${inner.name}`;
                let data : unknown;
                switch (inner.type) {
                    case "curve": data = mapCurve( inner.data as CompiledCurve, A, name, ( why : string ) : never => { throw new Error( `Graph: "${id}.geometry" cannot be mapped: ${why}` ); } ); break;
                    case "surface": {
                        const w = inner.data as { points : Array<Array<Pt>> };
                        data = { ...w, points : w.points.map( row => row.map( q => mapPoint( A, q ) ) ) };
                        break;
                    }
                    case "mesh": {
                        const w = inner.data as CompiledMesh;
                        data = { ...w, name : name, maps : [...w.maps, [0, 1, 2].map( i => [...A.L[i], A.T[i]] )] };
                        break;
                    }
                    default: throw new Error( `Graph: "${id}.geometry" takes ${Wires.kinds( port.kinds )}, not ${Wires.article( inner.type )} ${inner.type}` );
                }
                movedMemo[id] = { type : inner.type, ...(inner.kind != null ? { kind : inner.kind } : {}), name : name, data : data };
            } finally { busy.delete( id ); }
            here( was );
            return movedMemo[id];
        };
        // the numeric span a NURBS curve runs over, and the point at its t from 0 to 1: u = k[p] + t (k[m - p] - k[p]),
        // the weighted sum of the control points of the span with the basis functions there (computed here, from the knots and
        // weights, which are numbers), divided by the sum of weights times basis: a rational curve's point. A zero coefficient
        // leaves its control point out, so a curve of numbers gives numbers
        const nurbsAt = ( c : Extract<CompiledCurve, { kind : "nurbs" }>, t : number ) : Pt => {
            const p = c.degree, k = c.knots, m = k.length - 1;
            const u = k[p] + t * (k[m - p] - k[p]);
            const span = Eval.knotSpan( p, u, k );
            const N = Eval.basisFunctionsGivenKnotSpanIndex( span, u, p, k );
            const w = N.map( ( b, j ) => b * (c.weights?.[span - p + j] ?? 1) );
            const S = w.reduce( ( a, b ) => a + b, 0 );
            return [0, 1, 2].map( axis => w.reduce( ( acc : ModelValue, wj, j ) => wj == 0 ? acc : plus( acc, times( wj / S, c.points[span - p + j][axis] ) ), 0 ) ) as Pt;
        };
        // a curve's point at one value of its parameter (PD-8): a function's the way `sampler` gives an inline function's, the
        // same strings; a line from + t (to - from); an arc the angle a0 + t (a1 - a0), turned to radians as `rad` does
        const curveAt = ( c : CompiledCurve, t : number ) : Pt => {
            switch (c.kind) {
                case "function": return [substitute( c.x, c.variable, t ), substitute( c.y, c.variable, t ), substitute( c.z, c.variable, t )];
                case "line": return [0, 1, 2].map( i => plus( c.from[i], times( t, minus( c.to[i], c.from[i] ) ) ) ) as Pt;
                case "nurbs": return nurbsAt( c, t );
                case "arc": case "circle": {
                    const a0 = c.from, a1 = c.to;
                    const angle = typeof a0 == "number" && typeof a1 == "number" ? (a0 + t * (a1 - a0)) * Math.PI / 180 : `rad(${lit( a0 )} + ${t} * (${lit( a1 )} - ${lit( a0 )}))`;
                    const cos : ModelValue = typeof angle == "number" ? Fdlibm.cos( angle ) : `cos(${angle})`;
                    const sin : ModelValue = typeof angle == "number" ? Fdlibm.sin( angle ) : `sin(${angle})`;
                    const a = times( c.radius, cos ), b = times( c.radius, sin );
                    return [0, 1, 2].map( i => plus( plus( c.plane.origin[i], times( a, c.plane.x[i] ) ), times( b, c.plane.y[i] ) ) ) as Pt;
                }
            }
        };
        // the curve wired into a port, or null when the port is left empty; with the ports it replaces, which it refuses to share
        const curvePort = ( id : string, k : string ) : ( ( t : number ) => [ModelValue, ModelValue, ModelValue] ) | null => {
            const p = types[id].inputs[k] as Extract<GraphPort, { kind : "curve" }>;
            const v = nodes[id].in?.[k];
            if (v == null || (typeof v == "string" && v.trim() == "")) {
                if (p.optional) return null;
                here( { node : id, type : nodes[id].type, port : k } );
                throw new Error( `Graph: "${id}.${k}" (${p.label}) needs a curve` );
            }
            here( { node : id, type : nodes[id].type, port : k } );
            if (typeof v != "string") throw new Error( `Graph: "${id}.${k}" must be a reference like "@node", not ${JSON.stringify( v )}` );
            for (const r of p.replaces ?? [])
                if (Graph.wired( nodes[id].in?.[r] )) throw new Error( `Graph: "${id}.${k}" is wired, so "${id}.${r}" would be ignored; remove ${(p.replaces ?? []).join( ", " ).replace( /, ([^,]*)$/, " and $1" )} from "${id}" or the wire` );
            const c = curveOf( wire( id, k, v, "curve" ) );
            return ( t : number ) => curveAt( c, t );
        };
        // profile/extrude's "outer": a closed curve in place of the outline, drawn exactly or refused with its reason (D-03, D-13),
        // only in the plane z = 0 (the owner's decision (B) of 2026-12-01 on #175, which narrows D-20). A circle there becomes the
        // outline's own circle at its centre and radius, and a closed polynomial NURBS curve of degree 1 to 3 its own lines and
        // cubics, both written in numbers: the model's profile holds numbers only, so a radius or a centre given by an expression
        // is refused by name rather than approximated or hidden in a transform. One extrude feature under the node's id, so its
        // faces are `{id}.bottom`, `{id}.top` and `{id}.outer.k`, as for a released profile. (Extrusions built flat in their own
        // plane and then placed, with a radius that may be an expression, can come later as an addition to the model format.)
        // Returns the features it makes, under the node's id
        const extrudeCurve = ( id : string ) : { [feature : string] : ModelFeature } => {
            const n = nodes[id];
            here( { node : id, type : n.type, port : "outer" } );
            if (Graph.wired( n.in?.profile )) throw new Error( `Graph: "${id}.outer" is wired, so "${id}.profile" would be ignored; remove profile from "${id}" or the wire` );
            if (Graph.wired( nodeAt( id ).in?.region )) throw new Error( `Graph: "${id}.outer" and "${id}.region" are both wired; an extrusion takes one outline, so remove one of the wires` );
            const v = n.in!.outer;
            if (typeof v != "string") throw new Error( `Graph: "${id}.outer" must be a reference like "@node", not ${JSON.stringify( v )}` );
            const s = source( id, "outer", v, "curve" );
            const c = curveOf( s.id );
            const fail = ( reason : string ) : never => {
                here( { node : id, type : n.type, port : "outer" } );
                // (not `Wires.failed`'s "takes a curve; converting ... failed": the wire fits, the value is what cannot be drawn)
                throw new Error( `Graph: "${id}.outer" cannot draw "${s.id}.${s.port}" as an outline: ${reason}; ${DRAWN}; change the curve at "${s.id}.${s.port}" or connect another curve output` );
            };
            const height = input( id, "height" ), z = input( id, "z" ), twist = input( id, "twist" ), scaleTop = input( id, "scaleTop" );
            // a circle, or an arc written in numbers that runs once round
            if (c.kind == "circle" || (c.kind == "arc" && typeof c.from == "number" && typeof c.to == "number" && Math.abs( c.to - c.from ) == 360)) {
                // in z = 0: its centre there and both axes of its plane level (the plane's axes are unit and square, so the
                // curve is the circle of its radius about its centre), each checked exactly, as a NURBS outline's points are
                const o = c.plane.origin, level = [o[2], c.plane.x[2], c.plane.y[2]];
                if (level.every( v => typeof v == "number" ) && !level.every( v => v === 0 ))
                    return fail( "a circle outline is drawn in the plane z = 0, and this circle's plane is not that plane; draw it there, then raise it with z or move, rotate or place the extruded solid" );
                const exprs : Array<[string, ModelValue]> = [["radius", c.radius], ["centre x", o[0]], ["centre y", o[1]], ["centre z", o[2]], ["plane's x axis z", c.plane.x[2]], ["plane's y axis z", c.plane.y[2]]];
                const given = exprs.find( e => typeof e[1] != "number" );
                if (given != null)
                    return fail( `a circle outline's radius, centre and plane are numbers here (an extrusion's profile holds numbers only), and its ${given[0]} is the expression "${given[1]}"; write it as a number` );
                return { [id] : { type : "extrude", profile : { outer : { kind : "circle", center : [o[0] as number, o[1] as number], r : c.radius as number } }, height : height, z : z, twist : twist, scaleTop : scaleTop } };
            }
            if (c.kind != "nurbs") return fail( c.kind == "function" ? "a function curve cannot be drawn exactly" : c.kind == "line" ? "an outline must be closed, and a line is not"
                : "an outline must be closed, and this arc does not run once round (its angles must be numbers 360 degrees apart)" );
            if (c.degree > 3) return fail( `a NURBS outline is of degree 1 to 3, not ${c.degree}` );
            if (c.weights != null && c.weights.some( w => w != 1 )) return fail( "a rational curve other than a circle cannot be drawn exactly" );
            const P = c.points;
            if (!P.every( q => q.every( x => typeof x == "number" ) )) return fail( "a curve's points must be numbers here" );
            const N = P as Array<[number, number, number]>;
            if (!N[0].every( ( x, i ) => x === N[N.length - 1][i] )) return fail( "an outline must be closed, and this curve's first and last points differ" );
            if (!N.every( q => q[2] === 0 )) return fail( "a NURBS outline is drawn in the plane z = 0; draw it there, then raise it with z or move, rotate or place the extruded solid" );
            // its Bezier pieces: a degree 1 curve's own lines, a quadratic raised to a cubic exactly (c1 = p0 + 2/3 (p1 - p0), c2 = p2 + 2/3 (p1 - p2))
            const xy = ( q : Array<number> ) : [number, number] => [q[0], q[1]];
            const segments : Array<ProfileSegmentSpec> = [];
            if (c.degree == 1) {
                for (let i = 1; i < N.length; i++) if (N[i][0] !== N[i - 1][0] || N[i][1] !== N[i - 1][1]) segments.push( { type : "line", to : xy( N[i] ) } );
            } else {
                for (const piece of Modify.decomposeCurveIntoBeziers( new NurbsCurveData( c.degree, c.knots, Eval.homogenize1d( N, null ) ) )) {
                    const q = piece.controlPoints.map( xy );
                    if (c.degree == 3) segments.push( { type : "cubic", c1 : q[1], c2 : q[2], to : q[3] } );
                    else segments.push( { type : "cubic", c1 : [q[0][0] + 2 / 3 * (q[1][0] - q[0][0]), q[0][1] + 2 / 3 * (q[1][1] - q[0][1])],
                        c2 : [q[2][0] + 2 / 3 * (q[1][0] - q[2][0]), q[2][1] + 2 / 3 * (q[1][1] - q[2][1])], to : q[2] } );
                }
            }
            if (segments.length == 0) return fail( "a curve of one point has no outline" );
            // a Bezier piece that ends where it starts (one closed cubic, say) is a loop the outline cannot draw as one segment
            let from = xy( N[0] );
            for (let i = 0; i < segments.length; i++) {
                const to = segments[i].to;
                if (to[0] === from[0] && to[1] === from[1])
                    return fail( `its Bezier piece ${i + 1} of ${segments.length} ends where it starts, and each piece of an outline must run between two different points; add a knot inside that piece to split it in two` );
                from = to;
            }
            return { [id] : { type : "extrude", profile : { outer : { kind : "path", start : xy( N[0] ), segments : segments } }, height : height, z : z, twist : twist, scaleTop : scaleTop } };
        };
        // how many samples a freeform node takes: a whole number written in the document, since it shapes the model
        const count = ( id : string, k : string ) : number => {
            const p = types[id].inputs[k] as Extract<GraphPort, { kind : "number" }>;
            const v = own( nodes[id].in ?? {}, k ) ?? p.value;
            if (typeof v != "number" || !Number.isInteger( v ) || v < p.min || v > p.max)
                throw new Error( `Graph: "${id}.${k}" must be a whole number from ${p.min} to ${p.max}, written as a number, not ${JSON.stringify( v )}` );
            return v;
        };
        // a points input: its points, each coordinate a number or an expression over number nodes (in parentheses),
        // split at the semicolons and commas outside parentheses
        const pointsOf = ( id : string, k : string ) : Array<Array<ModelValue>> => {
            const p = types[id].inputs[k] as Extract<GraphPort, { kind : "points" }>;
            const v = own( nodes[id].in ?? {}, k ) ?? p.value;
            if (typeof v != "string" || v.trim() == "") throw new Error( `Graph: "${id}.${k}" needs points "x, y; x, y; ..."` );
            const parts = ( text : string, sep : string ) => {
                const out : Array<string> = [];
                let depth = 0, cur = "";
                for (const c of text) {
                    if (c == "(") depth++;
                    if (c == ")") depth--;
                    if (c == sep && depth == 0) { out.push( cur ); cur = ""; } else cur += c;
                }
                out.push( cur );
                return out.map( x => x.trim() ).filter( x => x != "" );
            };
            return parts( v, ";" ).map( ( pt, i ) => {
                const xy = parts( pt, "," );
                if (xy.length != 2 && xy.length != 3) throw new Error( `Graph: "${id}.${k}" point ${i + 1} is "${pt}", not "x, y" or "x, y, r"` );
                return xy.map( c => {
                    if (c != "" && !isNaN( +c )) return +c;
                    const text = deref( c );
                    for (const name of Expr.names( text ))
                        if (!numbers.has( name )) throw new Error( `Graph: "${id}.${k}" point ${i + 1} uses "${name}", which is not a number node` );
                    return `(${text})`;
                } );
            } );
        };
        // the variable's values at n samples, 0 to 1, evenly spaced
        const samples = ( n : number ) => Array.from( { length : n }, ( _, i ) => i / (n - 1) );

        const parameters : { [name : string] : ModelValue | ModelMeasure } = {};
        const sketches : { [id : string] : ModelSketch } = {};
        const features : { [id : string] : ModelFeature } = {};
        // a parameter set once only: two names that meet after flattening (an instance "a" of a part with "b__c" and an
        // instance "a__b" of one with "c"; a sketch's dimension "x_y") would silently give one the other's value
        const setParameter = ( name : string, v : ModelValue | ModelMeasure, who : string ) : void => {
            if (Object.prototype.hasOwnProperty.call( parameters, name )) throw new Error( `Graph: ${who} would be named "${name}", which another parameter already is; give one of the nodes another id` );
            parameters[name] = v;
        };
        const looks : Array<GraphLook> = [], via : { [look : string] : string } = {};
        for (const [id, n] of Object.entries( nodes )) {
            here( { node : id, type : n.type } );
            const t = types[id];
            const at = ( k : string ) => input( id, k );
            if (n.type == "component") {
                // the instance: the component's parameters and features under names prefixed with the instance's id,
                // its parameters set from the instance's inputs
                const c = inner[id].compiled;
                const own = ( name : string ) => `${id}__${name}`;
                const rename = Graph.renamer( id + "/", name => c.parameters[name] != null ? own( name ) : name );
                for (const [name, v] of Object.entries( c.parameters )) {
                    if (numbers.has( own( name ) )) throw new Error( `Graph: the parameter "${name}" of component "${id}" would be named "${own( name )}", which is already a number node` );
                    setParameter( own( name ), n.in?.[name] != null ? number( id, name )
                        : typeof v == "object" ? { sketch : id + "/" + v.sketch, measure : v.measure } : rename.value( v ), `the parameter "${name}" of component "${id}"` );
                }
                for (const [k, sk] of Object.entries( c.sketches )) sketches[id + "/" + k] = rename.sketch( sk );
                for (const [fid, f] of Object.entries( c.features )) features[id + "/" + fid] = rename.feature( f );
                // its planes whose axes are expressions, checked at this instance's values, named through the instance
                for (const k of c.skews ?? []) skews.push( { x : k.x.map( v => rename.value( v ) ), y : k.y.map( v => rename.value( v ) ),
                    at : { ...k.at, ...(k.at.node != null ? { node : id + "/" + k.at.node } : {}) }, say : k.say } );
                for (const l of c.looks) looks.push( { id : id + "/" + l.id, kind : l.kind, of : id + "/" + l.of, depth : l.depth,
                    values : Object.fromEntries( Object.entries( l.values ).map( ([k, v]) => [k, typeof v == "string" && /^#|^[a-z]+$/.test( v ) ? v : rename.value( v )] ) ) } );
                continue;
            }
            const asNum = at;
            if (n.type == "number") { parameters[id] = asNum( "value" ); continue; }
            if (n.type.startsWith( "look/" )) {
                // a look: no feature; the solid it is given passes through it (`wire`), and it covers that solid's faces
                const values : { [k : string] : ModelValue } = {};
                // a material of the kit (#196) gives each value the node does not set itself; "custom" (and a document
                // saved before the menu) gives the ports' own. The menu's name is no value of the look
                const kit = n.type == "look/material" ? Materials.named( String( at( "material" ) ) ) : null;
                const fromKit = ( k : string ) : ModelValue | undefined => kit == null || n.in?.[k] != null ? undefined : (kit.values as { [k : string] : ModelValue })[k];
                for (const [k, p] of Object.entries( t.inputs )) {
                    if (p.kind == "solid" || (n.type == "look/material" && k == "material")) continue;
                    const v = fromKit( k ) ?? at( k );
                    if (k == "color" && !/^#[0-9a-fA-F]{6}$/.test( String( v ) )) throw new Error( `Graph: "${id}.color" must be a colour "#rrggbb", not "${String( v )}"` );
                    values[k] = v;
                }
                let depth = 0;
                for (let k = REF.exec( String( n.in?.of ?? "" ).trim() ); k != null && nodes[k[1]]?.type.startsWith( "look/" ); k = REF.exec( String( nodes[k[1]].in?.of ?? "" ).trim() ))
                    if (++depth > 1000) break;
                looks.push( { id : id, kind : n.type.slice( 5 ) as GraphLook["kind"], of : at( "of" ) as string, depth : depth, values : values } );
                via[id] = at( "of" ) as string;
                continue;
            }
            // a sketch: no feature of its own; the model solves it (`ModelSketch`) and the profiles take its regions. A
            // published dimension is a number output, a parameter measured on it named id_port
            if (n.type == "sketch") {
                sketches[id] = sketchOf( id );
                for (const [port, w] of Object.entries( typeAt( id ).outputs )) if (w == "number") setParameter( `${id}_${port}`, { sketch : id, measure : port }, `the dimension "${port}" of the sketch "${id}"` );
                continue;
            }
            // a curve compiles to no parameter and no feature: a consumer takes its definition (`curveOf`)
            if (n.type == "integer") { parameters[id] = integer( id ); continue; }
            if (VALUES.includes( n.type )) { valueOf( id ); continue; }
            if (n.type == "expression") {
                const text = String( at( "expr" ) );
                for (const name of Expr.names( text ))
                    if (!numbers.has( name )) throw new Error( `Graph: "${id}.expr" uses "${name}", which is not a number node` );
                parameters[id] = text;
                continue;
            }
            const m = MATH[n.type];
            if (m != null) { parameters[id] = m.expr( m.inputs.map( k => `(${String( asNum( k ) )})` ) ); continue; }
            // boxes and cylinders are the model's own features, which shells can offset
            if (n.type == "primitive/box") {
                const half = ( v : ModelValue ) : ModelValue => typeof v == "number" ? v / 2 : `(${v}) / 2`;
                const neg = ( v : ModelValue ) : ModelValue => typeof v == "number" ? -v : `-(${v})`;
                const w = half( asNum( "width" ) ), d = half( asNum( "depth" ) );
                features[id] = { type : "box", min : [neg( w ), neg( d ), 0], max : [w, d, asNum( "height" )] };
                continue;
            }
            if (n.type == "primitive/cylinder") {
                features[id] = { type : "cylinder", from : [0, 0, 0], to : [0, 0, asNum( "height" )], radius : asNum( "radius" ) };
                continue;
            }
            if (n.type.startsWith( "primitive/" )) {
                const values : { [name : string] : ModelValue } = {};
                for (const [k, p] of Object.entries( t.inputs )) values[p.label] = asNum( k );
                features[id] = { type : "primitive", shape : Graph.shapeOf( n.type ), values : values };
                continue;
            }
            const s = ( k : string ) => at( k ) as string;
            if (n.type == "profile/extrude" && Graph.wired( n.in?.outer )) { Object.assign( features, extrudeCurve( id ) ); continue; }
            if (n.type == "profile/extrude") {
                features[id] = { type : "extrude", profile : profileOf( id ), height : asNum( "height" ), z : asNum( "z" ), twist : asNum( "twist" ), scaleTop : asNum( "scaleTop" ) };
                continue;
            }
            if (n.type == "profile/sweep") {
                const path = curvePort( id, "path" );
                const x = sampler( id, "x" ), y = sampler( id, "y" ), z = sampler( id, "z" );
                const closed = s( "rail" ) == "closed", frame = FRAMES[s( "frame" )], axis = s( "axis" );
                const e : [ModelValue, ModelValue, ModelValue] = [axis == "x" ? 1 : 0, axis == "y" ? 1 : 0, axis == "z" ? 1 : 0];
                const n = count( id, "samples" );
                const f = path ?? ( ( t : number ) => [x( t ), y( t ), z( t )] as [ModelValue, ModelValue, ModelValue] );
                const rail = Array.from( { length : closed ? n : n + 1 }, ( _, i ) => f( i / n ) );
                const ends = Graph.sweepEnds( id, f, frame, e );
                for (const [k, v] of Object.entries( ends.parameters )) setParameter( k, v, `the sweep "${id}"'s end frame value` );
                features[id] = { type : "sweep", profile : profileOf( id ), rail : rail, closed : closed, frame : frame, axis : e,
                    ...(closed ? {} : { tangents : ends.tangents }) };
                continue;
            }
            if (n.type == "profile/sweep2") {
                const path = curvePort( id, "path" ), path2 = curvePort( id, "path2" );
                const x = sampler( id, "x" ), y = sampler( id, "y" ), z = sampler( id, "z" );
                const x2 = sampler( id, "x2" ), y2 = sampler( id, "y2" ), z2 = sampler( id, "z2" );
                const closed = s( "rail" ) == "closed", height = s( "height" ) as "scale" | "keep";
                const n = count( id, "samples" );
                const f = path ?? ( ( t : number ) => [x( t ), y( t ), z( t )] as [ModelValue, ModelValue, ModelValue] );
                const g = path2 ?? ( ( t : number ) => [x2( t ), y2( t ), z2( t )] as [ModelValue, ModelValue, ModelValue] );
                const at = ( h : typeof f ) => Array.from( { length : closed ? n : n + 1 }, ( _, i ) => h( i / n ) );
                const ends = Graph.sweep2Ends( id, f, g );
                for (const [k, v] of Object.entries( ends.parameters )) setParameter( k, v, `the sweep "${id}"'s end frame value` );
                features[id] = { type : "sweep", profile : profileOf( id ), rail : at( f ), rail2 : at( g ), closed : closed, height : height,
                    ...(closed ? {} : { tangents : ends.tangents, tangents2 : ends.tangents2 }) };
                continue;
            }
            if (n.type == "profile/revolve") {
                features[id] = { type : "lathe", profile : profileOf( id ), degrees : asNum( "degrees" ) };
                continue;
            }
            // a transform given "geometry" maps what it was given, and builds no feature (a solid goes to "of", compiled below)
            if (Graph.isTransform( n.type ) && Graph.wired( n.in?.geometry )) { moved( id ); continue; }
            const pt = ( a : string, b : string, c : string ) : [ModelValue, ModelValue, ModelValue] => [asNum( a ), asNum( b ), asNum( c )];
            switch (n.type) {
                case "transform/move": features[id] = { type : "transform", of : s( "of" ), translate : pt( "x", "y", "z" ) }; break;
                case "transform/rotate": {
                    const axis = s( "axis" );
                    features[id] = { type : "transform", of : s( "of" ), rotate : { axis : [axis == "x" ? 1 : 0, axis == "y" ? 1 : 0, axis == "z" ? 1 : 0], degrees : asNum( "degrees" ) } };
                    break;
                }
                case "transform/scale": features[id] = { type : "transform", of : s( "of" ), scale : asNum( "factor" ) }; break;
                case "transform/place": features[id] = { type : "transform", of : s( "of" ), frame : { origin : pt( "x", "y", "z" ), x : pt( "ux", "uy", "uz" ), y : pt( "vx", "vy", "vz" ) } }; break;
                case "boolean/union": features[id] = { type : "union", of : [s( "a" ), s( "b" )] }; break;
                case "boolean/intersection": features[id] = { type : "intersection", of : [s( "a" ), s( "b" )] }; break;
                case "boolean/difference": features[id] = { type : "difference", from : s( "from" ), minus : [s( "minus" )] }; break;
                case "logic/switch": {
                    // either side may be left unconnected: nothing
                    const side = ( k : string ) => { const v = nodes[id].in?.[k]; return typeof v == "string" && v.trim() != "" ? { [k == "on_solid" ? "then" : "else"] : wire( id, k, v, "solid" ) } : {}; };
                    features[id] = { type : "choose", when : asNum( "on" ), ...side( "on_solid" ), ...side( "off_solid" ) };
                    break;
                }
                case "finish/round": {
                    const shape = s( "shape" ) as "circular" | "curvature" | "chamfer";
                    const rules = s( "edges" ).split( "," ).map( e => e.trim() ).filter( e => e != "" ).map( e => ({ edges : e, radius : asNum( "radius" ) }) );
                    if (rules.length == 0) throw new Error( `Graph: "${id}.edges" names no edges` );
                    features[id] = { type : "round", of : s( "of" ), rules : rules, shape : shape };
                    break;
                }
                case "freeform/revolve": {
                    const r = sampler( id, "radius" ), h = asNum( "height" );
                    const z = ( t : number ) : ModelValue => typeof h == "number" ? h * t : `(${h}) * ${t}`;
                    features[id] = { type : "revolve", profile : samples( count( id, "samples" ) ).map( t => [r( t ), z( t )] as [ModelValue, ModelValue] ) };
                    break;
                }
                case "freeform/prism": {
                    const pts = pointsOf( id, "outline" );
                    if (pts.length < 3) throw new Error( `Graph: "${id}.outline" has ${pts.length} points; an outline needs three or more` );
                    // (an exact extrusion, #99: `center`, the point its caps once fanned from, is still accepted and checked,
                    // so documents that give one keep loading, but it no longer shapes anything)
                    const c = typeof (nodes[id].in?.center ?? "") == "string" && String( nodes[id].in?.center ?? "" ).trim() != "" ? pointsOf( id, "center" ) : null;
                    if (c != null && (c.length != 1 || c[0].length != 2)) throw new Error( `Graph: "${id}.center" is one point "x, y"` );
                    features[id] = { type : "prism", outline : pts, height : asNum( "height" ) };
                    break;
                }
                case "freeform/pipe": {
                    const path = curvePort( id, "path" );
                    const x = sampler( id, "x" ), y = sampler( id, "y" ), z = sampler( id, "z" );
                    const at = path ?? ( ( t : number ) => [x( t ), y( t ), z( t )] as [ModelValue, ModelValue, ModelValue] );
                    features[id] = { type : "pipe", through : samples( count( id, "samples" ) ).map( at ),
                        radius : asNum( "radius" ) };
                    break;
                }
                case "finish/offset": features[id] = { type : "offset", of : s( "of" ), distance : asNum( "distance" ) }; break;
                case "finish/shell": {
                    const open = s( "open" ).split( "," ).map( e => e.trim() ).filter( e => e != "" );
                    features[id] = { type : "shell", of : s( "of" ), thickness : asNum( "thickness" ), open : open };
                    break;
                }
                default: throw new Error( `Graph: node type "${n.type}" has no compiler` );
            }
        }
        // every output names a solid node, or an instance's output
        const solidOf = ( name : string, ref : unknown ) : string => {
            here( { output : name } );
            const m = typeof ref == "string" ? REF.exec( ref.trim() ) : null;
            const sub = m == null ? null : inner[m[1]];
            if (m != null && m[2] == null && via[m[1]] != null) return via[m[1]];
            const f = m == null ? null : sub != null ? (m[2] != null && sub.compiled.outputs[m[2]] != null ? m[1] + "/" + sub.compiled.outputs[m[2]] : null)
                : m[2] == null || types[m[1]]?.outputs[m[2]] == "solid" ? m[1] : null;
            if (f == null || features[f] == null) throw new Error( `Graph: the output "${name}" is ${JSON.stringify( ref )}, not a reference to a solid node` );
            return f;
        };
        here( {} );
        const outputs = doc.outputs ?? {};
        const names = Object.keys( outputs );
        if (needOutputs && names.length == 0) throw new Error( `Graph: the document has no outputs` );
        const resolved : { [name : string] : string } = {};
        for (const name of names) {
            here( { output : name } );
            if (!NAME.test( name )) throw new Error( `Graph: "${name}" is not a valid output name (letters, digits, _ and -, starting with a letter or _)` );
            resolved[name] = solidOf( name, outputs[name] );
        }
        // for "@instance.output" references from `compile`
        for (const [id, sub] of Object.entries( inner ))
            for (const [name, f] of Object.entries( sub.compiled.outputs )) resolved[`${id}.${name}`] = f;
        // each feature's node type: a node's own, an instance's from inside it. A node that compiles to several
        // features names them under its id (`v/body`, ...), like an instance.
        const typeOf : { [feature : string] : string } = {};
        for (const fid of Object.keys( features )) {
            const slash = fid.indexOf( "/" ), owner = slash < 0 ? fid : fid.slice( 0, slash );
            typeOf[fid] = inner[owner] != null ? inner[owner].compiled.types[fid.slice( slash + 1 )] : nodes[owner].type;
        }
        // each value the document gives, with the persistent name it holds
        const listed : Array<GraphCompiledValue> = [];
        for (const [id, n] of Object.entries( nodes )) {
            if (n.type == "sketch") {
                // a sketch gives several values: the sketch, its report, and what it publishes but numbers and its regions
                for (const [port, w] of Object.entries( typeAt( id ).outputs )) {
                    if (w == "number" || w == "region") continue;
                    here( { node : id, type : n.type, port : port } );
                    const h = sketchHeld( id, port );
                    listed.push( { node : id, port : port, type : h.type, ...(h.kind != null ? { kind : h.kind } : {}), name : h.name, value : h.data } );
                }
                continue;
            }
            if (!Graph.gives( n )) continue;
            const h = heldOf( id );
            listed.push( { node : id, port : Graph.isTransform( n.type ) ? "geometry" : Object.keys( types[id].outputs )[0], type : h.type,
                ...(h.kind != null ? { kind : h.kind } : {}), name : h.name, value : h.data } );
        }
        here( {} );
        // a published measure's name may not be a parameter's already (an instance's "i__sk__P_u", say): one would
        // silently replace the other
        for (const [k, m] of Object.entries( measures ))
            if (Object.prototype.hasOwnProperty.call( parameters, k )) throw new Error( `Graph: the sketch "${m.sketch}" needs the name "${k}" for what it publishes, and a parameter has it; give the sketch or that node another id` );
        Object.assign( parameters, measures );
        // the document requires every sketch in it fully constrained (decision D5), its instances' too
        if (doc.requireFull === true) for (const [k, sk] of Object.entries( sketches )) sketches[k] = { ...sk, requireFull : true };
        else if (!(doc.requireFull === undefined || typeof (doc.requireFull as unknown) == "boolean")) throw new Error( `Graph: "requireFull" is true or false` );
        if (forInstance) return { parameters : parameters, sketches : sketches, features : features, outputs : resolved, types : typeOf, looks : looks, via : via, values : listed, skews : skews };
        if (skews.length > 0) {
            // at the parameters' values (a document whose parameters do not evaluate fails on them when it is built)
            let at : { [name : string] : number } | null;
            try { at = Model.parameters( parameters, sketches ); } catch { at = null; }
            if (at != null) {
                const values = at, num = ( c : ModelValue ) : number => typeof c == "number" ? c : Expr.evaluate( c, values );
                for (const k of skews) {
                    const skew = Model.skewed( k.x.map( num ), k.y.map( num ) );
                    if (skew != null) { here( k.at ); throw new Error( k.say( skew ) ); }
                }
            }
        }
        return { parameters : parameters, sketches : sketches, features : features, outputs : resolved, types : typeOf, looks : looks, via : via, values : listed };
    }

    /**
     * The node type of a sketch node (#323), made from its document: the plane it is drawn on, then one number input per
     * parameter of the document (`params`), by its name, its value the document's (a parameter added from the node is
     * added to the document's `params`); its standard outputs, the closed regions (what an extrusion, a revolve or a sweep
     * takes), the solved sketch and its report, then what the document publishes (`publish`): a dimension as a number
     * (its value measured on the solved sketch), a point as a point, a segment, a circle or an arc as a curve, on the
     * sketch's plane. Only what is published becomes an output (the owner's decision of 2026-12-13). A slider's range
     * is a guess from the value for now (from 0, or the value when below, to four times it or 50), as a component's
     * inputs are: the parameters' ranges, steps and units come with #174, and nothing is ever clamped to them.
     */
    public static sketchType( n : GraphNode, id : string = "sketch" ) : GraphNodeType {
        const base = SKETCH_TYPE;
        const doc = n.sketch;
        if (doc == null || typeof doc != "object" || Array.isArray( doc )) throw new Error( `Graph: the sketch node "${id}" has no sketch document ("sketch": { "sketch": 1, ... }, docs/sketch.md)` );
        const params : unknown = doc.params ?? {};
        if (!isRecord( params )) throw new Error( `Graph: the sketch "${id}"'s params are numbers by name` );
        // null-prototype records: a parameter or an output named "__proto__" or "constructor" is told apart from Object's
        const inputs = Object.assign( Object.create( null ) as { [port : string] : GraphPort }, { plane : SKETCH_PLANE } );
        for (const [k, v] of Object.entries( params )) {
            if (!ID.test( k ) || Expr.reserved( k )) throw new Error( `Graph: the sketch "${id}" has the parameter "${k}"; a parameter is named as in expressions (letters, digits and _, not starting with a digit, not a function or a constant)` );
            if (Object.prototype.hasOwnProperty.call( inputs, k )) throw new Error( `Graph: the sketch "${id}" has a parameter "${k}", the name of its plane input; give the parameter another name` );
            if (typeof v != "number" || !Number.isFinite( v )) throw new Error( `Graph: the sketch "${id}"'s parameter "${k}" is ${JSON.stringify( v )}, not a finite number` );
            inputs[k] = { kind : "number", label : k, value : v, min : Math.min( 0, v ), max : Math.max( 4 * v, 50 ), step : 0.5 };
        }
        const outputs = Object.assign( Object.create( null ) as { [port : string] : GraphWire }, base.outputs );
        for (const p of Sketches.published( id, doc )) {
            if (!ID.test( p.id )) throw new Error( `Graph: the sketch "${id}" publishes "${p.id}"; an output is named as in expressions (letters, digits and _, not starting with a digit)` );
            if (Object.prototype.hasOwnProperty.call( outputs, p.id )) throw new Error( `Graph: the sketch "${id}" publishes "${p.id}", the name of one of its standard outputs (${Object.keys( base.outputs ).join( ", " )}); give it another id` );
            outputs[p.id] = p.kind == "dimension" ? "number" : p.kind == "point" ? "point" : "curve";
        }
        return { ...base, inputs : inputs, outputs : outputs };
    }

    /** A sketch node's type (`Graph.sketchType`), or the reason it cannot be made, for a caller that only asks. */
    public static sketchTypeOrReason( n : GraphNode, id : string ) : GraphNodeType | string {
        try { return Graph.sketchType( n, id ); }
        catch (e) { return e instanceof Error ? e.message : String( e ); }
    }

    /**
     * The node type of a component: its `number` nodes are its inputs (with their values, when numbers, as defaults),
     * its outputs its solid outputs. `use` names it in the title when the document has no `meta.name`.
     */
    public static componentType( use : string, doc : GraphDocument ) : GraphNodeType {
        const inputs : { [port : string] : GraphPort } = {};
        for (const [id, n] of Object.entries( doc.nodes ?? {} )) {
            if (n.type != "number") continue;
            const v = n.in?.value;
            const value = typeof v == "number" ? v : Number.NaN;
            inputs[id] = { kind : "number", label : n.label ?? id, value : value, min : Math.min( 0, value || 0 ), max : Math.max( 4 * (value || 0), 50 ), step : 0.5 };
        }
        const outputs : { [port : string] : GraphWire } = {};
        for (const name of Object.keys( doc.outputs ?? {} )) outputs[name] = "solid";
        return { title : doc.meta?.name ?? use, category : "component", help : doc.meta?.description ?? `An instance of ${use}`, inputs : inputs, outputs : outputs };
    }

    // Renames what a compiled component holds into an instance of it: features get `prefix` before every feature id
    // (references, and each feature id of a face or edge pattern), parameters `param(name)` in every expression.
    private static renamer( prefix : string, param : ( name : string ) => string ) {
        const value = ( v : ModelValue ) : ModelValue => typeof v == "number" ? v : v.replace( WORD, w => param( w ) );
        const point = ( p : [ModelValue, ModelValue, ModelValue] ) : [ModelValue, ModelValue, ModelValue] => [value( p[0] ), value( p[1] ), value( p[2] )];
        const pair = ( p : [ModelValue, ModelValue] ) : [ModelValue, ModelValue] => [value( p[0] ), value( p[1] )];
        const ref = ( id : string ) => prefix + id;
        // "a/b.face|c.*" -> "p/a/p/b.face|p/c.*": every segment of a name's path is a feature id
        const pattern = ( g : string ) => g.split( "|" ).map( term => {
            const dot = term.indexOf( "." );
            const path = dot < 0 ? term : term.slice( 0, dot ), rest = dot < 0 ? "" : term.slice( dot );
            return path.split( "/" ).map( seg => prefix + seg ).join( "/" ) + rest;
        } ).join( "|" );
        // a profile taken from a sketch is the instance's sketch
        const profile = ( p : ProfileSpec | ModelSketchProfile ) : ProfileSpec | ModelSketchProfile => "sketch" in p && typeof p.sketch == "string" ? { sketch : ref( p.sketch ) } : p;
        const plane = ( q : { origin : ModelPoint, x : ModelPoint, y : ModelPoint } ) => ({ origin : point( q.origin ), x : point( q.x ), y : point( q.y ) });
        const sketch = ( k : ModelSketch ) : ModelSketch => ({ ...k, ...(k.params != null ? { params : Object.fromEntries( Object.entries( k.params ).map( ([n, v]) => [n, value( v )] ) ) } : {}),
            ...(k.plane != null ? { plane : plane( k.plane ) } : {}) });
        const feature = ( f : ModelFeature ) : ModelFeature => {
            switch (f.type) {
                case "box": return { ...f, min : point( f.min ), max : point( f.max ), ...(f.divs != null ? { divs : value( f.divs ) } : {}) };
                case "cylinder": return { ...f, from : point( f.from ), to : point( f.to ), radius : value( f.radius ), ...(f.divs != null ? { divs : pair( f.divs ) } : {}) };
                case "pipe": return { ...f, through : f.through.map( point ), radius : value( f.radius ), ...(f.divs != null ? { divs : pair( f.divs ) } : {}) };
                case "revolve": return { ...f, profile : f.profile.map( pair ), ...(f.divs != null ? { divs : pair( f.divs ) } : {}) };
                case "prism": return { ...f, outline : f.outline.map( p => p.map( value ) ), height : value( f.height ), ...(f.center != null ? { center : pair( f.center ) } : {}) };
                case "extrude": return { ...f, profile : profile( f.profile ), height : value( f.height ), ...(f.z != null ? { z : value( f.z ) } : {}),
                    ...(f.twist != null ? { twist : value( f.twist ) } : {}), ...(f.scaleTop != null ? { scaleTop : value( f.scaleTop ) } : {}),
                    ...(f.plane != null ? { plane : plane( f.plane ) } : {}) };
                case "lathe": return { ...f, profile : profile( f.profile ), ...(f.degrees != null ? { degrees : value( f.degrees ) } : {}) };
                case "sweep": return { ...f, profile : profile( f.profile ), rail : f.rail.map( point ), ...(f.axis != null ? { axis : point( f.axis ) } : {}), ...(f.origin != null ? { origin : point( f.origin ) } : {}),
                    ...(f.tangents != null ? { tangents : [point( f.tangents[0] ), point( f.tangents[1] )] as [ModelPoint, ModelPoint] } : {}),
                    ...(f.rail2 != null ? { rail2 : f.rail2.map( point ) } : {}),
                    ...(f.tangents2 != null ? { tangents2 : [point( f.tangents2[0] ), point( f.tangents2[1] )] as [ModelPoint, ModelPoint] } : {}) };
                case "primitive": return { ...f, ...(f.values != null ? { values : Object.fromEntries( Object.entries( f.values ).map( ([k, v]) => [k, value( v )] ) ) } : {}) };
                case "transform": return { ...f, of : ref( f.of ),
                    ...(f.scale != null ? { scale : Array.isArray( f.scale ) ? point( f.scale ) : value( f.scale ) } : {}),
                    ...(f.rotate != null ? { rotate : { axis : point( f.rotate.axis ), degrees : value( f.rotate.degrees ), ...(f.rotate.about != null ? { about : point( f.rotate.about ) } : {}) } } : {}),
                    ...(f.translate != null ? { translate : point( f.translate ) } : {}),
                    ...(f.frame != null ? { frame : { origin : point( f.frame.origin ), x : point( f.frame.x ), y : point( f.frame.y ) } } : {}) };
                case "union": case "intersection": return { ...f, of : f.of.map( ref ) };
                case "difference": return { ...f, from : ref( f.from ), minus : f.minus.map( ref ) };
                case "choose": return { ...f, when : value( f.when ), ...(f.then != null ? { then : ref( f.then ) } : {}), ...(f.else != null ? { else : ref( f.else ) } : {}) };
                case "round": return { ...f, of : ref( f.of ), rules : f.rules.map( r => ({ edges : pattern( r.edges ), radius : value( r.radius ) }) ) };
                case "shell": return { ...f, of : ref( f.of ), thickness : value( f.thickness ), ...(f.open != null ? { open : f.open.map( pattern ) } : {}) };
                case "offset": return { ...f, of : ref( f.of ), distance : value( f.distance ) };
                case "lattice": return { ...f, of : ref( f.of ), cell : value( f.cell ), wall : value( f.wall ),
                    ...(f.skin != null ? { skin : value( f.skin ) } : {}), ...(f.blend != null ? { blend : value( f.blend ) } : {}), ...(f.size != null ? { size : value( f.size ) } : {}),
                    ...(f.grade != null ? { grade : { axis : f.grade.axis, to : value( f.grade.to ) } } : {}), ...(f.open != null ? { open : f.open.map( pattern ) } : {}) };
            }
        };
        return { value : value, feature : feature, sketch : sketch };
    }

    /**
     * The JSON Schema (draft 2020-12) of graph documents, version 2, made from `Graph.REGISTRY`: every node type with
     * its inputs, their kinds and defaults. `schema/graph.v2.schema.json` is this, checked in; a test keeps the two
     * equal, and refuses a change to a released type, port or default (docs/formats.md, "Stability").
     * The schema checks shape only: what refers to what (wires, expressions, outputs) is checked by `compile`.
     */
    public static schema() : { [key : string] : unknown } {
        const value = { type : ["number", "string"] };
        const wire = { type : "string", pattern : REF.source };
        const defs : { [key : string] : unknown } = {};
        const types = Object.keys( Graph.REGISTRY );
        for (const type of types) {
            const t = Graph.REGISTRY[type];
            if (type == "sketch") {
                // its inputs are its plane and its document's parameters, by name; its document is written in code (docs/sketch.md)
                defs["sketch"] = { title : SKETCH_TYPE.title, description : SKETCH_TYPE.help, type : "object", required : ["type", "sketch"], additionalProperties : false,
                    properties : { type : { const : "sketch" }, label : { type : "string" },
                        sketch : { type : "object", description : "The sketch document (docs/sketch.md): { sketch: 1, params, entities, constraints, requireFull, publish }", required : ["sketch", "entities", "constraints"],
                            properties : { sketch : { const : 1 }, params : { type : "object", additionalProperties : { type : "number" } }, entities : { type : "array" }, constraints : { type : "array" },
                                requireFull : { type : "boolean" }, publish : { type : "array", items : { type : "string" } } } },
                        in : { type : "object", propertyNames : { pattern : ID.source }, properties : { plane : Graph.wireForm( SKETCH_PLANE, wire ) }, additionalProperties : value } } };
                continue;
            }
            const ports : { [port : string] : unknown } = {};
            for (const [k, p] of Object.entries( t.inputs ))
                ports[k] = p.kind == "number" ? { ...value, description : p.unit == null ? p.label : `${p.label} (${p.unit})`, default : p.value }
                    : p.kind == "solid" ? { ...wire, description : `${p.label}: a solid, "@node"` }
                    : p.kind == "curve" && p.value === undefined ? { ...wire, description : `${p.label}: a curve, "@node"` }
                    : p.kind == "geometry" ? { ...wire, description : `${p.label}: ${Wires.kinds( p.kinds )}, "@node"; a solid goes to "${p.replaces?.[0] ?? "of"}"` }
                    : p.kind == "choice" ? { enum : p.options, description : p.label, default : p.value }
                    : p.kind == "points" ? { type : "string", description : `${p.label}: points "x, y; x, y, r; ...", millimetres; each value a number or an expression over number nodes; r rounds that corner`, default : p.value }
                    : p.kind == "function" ? { type : "string", description : `${p.label}, an expression of ${p.variable} (0 to 1) and number nodes`, default : p.value }
                    : p.kind == "outline" ? { type : "object", description : `${p.label}: { outer, holes }, paths of lines, three-point arcs and cubic Béziers, or circles, in millimetres (docs/formats.md, Profiles)`,
                        required : ["outer"], properties : { outer : { type : "object" }, holes : { type : "array", items : { type : "object" } } }, default : p.value }
                    : p.kind == "text" ? { type : "string", description : p.label, default : p.value }
                    : p.kind == "region" ? { ...wire, description : `${p.label}: the closed regions of a sketch, "@sketch.regions"; in place of ${(p.replaces ?? []).join( ", " )}` }
                    : Graph.wireForm( p, wire );
            defs[type.replace( /\//g, "." )] = { title : t.title, description : t.help, type : "object", required : ["type"], additionalProperties : false,
                properties : { type : { const : type }, label : { type : "string" }, in : { type : "object", additionalProperties : false, properties : ports } } };
        }
        // an instance of another document: its inputs are that document's number nodes, so any name
        defs["component"] = { title : "Component", description : "An instance of another graph document (docs/formats.md, Components)", type : "object",
            required : ["type", "use"], additionalProperties : false,
            properties : { type : { const : "component" }, use : { type : "string", minLength : 1 }, hash : { type : "string", pattern : "^[0-9a-f]{16}$" },
                label : { type : "string" }, in : { type : "object", propertyNames : { pattern : ID.source }, additionalProperties : value } } };
        types.push( "component" );
        return {
            $schema : "https://json-schema.org/draft/2020-12/schema",
            $id : "https://github.com/smor/nurbs-ts/schema/graph.v2.schema.json",
            title : "nurbs-ts graph document, version 2",
            description : "A node graph (docs/formats.md). Lengths in millimetres, angles in degrees.",
            type : "object",
            required : ["version", "nodes", "outputs"],
            additionalProperties : false,
            properties : {
                version : { const : 2 },
                nodes : { type : "object", propertyNames : { pattern : ID.source, not : { const : "__proto__" } }, additionalProperties : { $ref : "#/$defs/node" } },
                outputs : { type : "object", minProperties : 1, propertyNames : { pattern : NAME.source }, additionalProperties : wire },
                view : { type : "object" },
                meta : { type : "object" },
                machine : { anyOf : [{ type : "string" }, { type : "object" }] },
                components : { type : "object", description : "The document's own components, by name; \"#name\" uses one", additionalProperties : { $ref : "#" } },
                requireFull : { type : "boolean", description : "Every sketch of the document must be fully constrained (decision D5)" },
            },
            $defs : {
                node : { type : "object", required : ["type"], properties : { type : { enum : types } },
                    allOf : types.map( type => ({ if : { properties : { type : { const : type } } }, then : { $ref : `#/$defs/${type.replace( /\//g, "." )}` } }) ) },
                ...defs,
            },
        };
    }

    // The schema of a port of a wire type (not number or solid): a wire "@node", or, when the port has a default, the type's
    // JSON form (`Wires.literalSchema`), written into the port itself; with its default
    private static wireForm( p : GraphPort, wire : object ) : object {
        const type = Graph.portType( p ) as WireType;
        const a = `${Wires.article( type )} ${type}`;
        const form = Wires.literalSchema( type );
        const given = "value" in p ? p.value : undefined;
        if (form == null || given === undefined) return { ...wire, description : `${p.label}: ${a}, "@node"` };
        return { anyOf : [wire, form], description : `${p.label}: ${a}, "@node" or its value written out`, default : given };
    }

    /**
     * The type of wire a port takes: a port of a wire type's kind takes that type; the others (text, choice, function,
     * profile, points, outline) take no wire, so none. Text is a wire type, but no port takes a text wire (D-16): text is
     * written inline, and the text node's value goes to a readout only. A geometry port takes a list of types: it gives
     * `{ geometry : kinds }`.
     */
    public static portType( p : GraphPort ) : WireType | WireKinds | null {
        if (p.kind == "geometry") return { geometry : p.kinds };
        return Wires.TYPES.includes( p.kind as WireType ) && p.kind != "text" ? p.kind as WireType : null;
    }

    /**
     * Whether a wire of type `have` fits a port, as `compile` decides it (the editor asks this too, so it cannot allow a
     * wire the compiler refuses): `Wires.accepts` of the port's type, refused for a port that takes no wire.
     */
    public static accepts( p : GraphPort, have : WireType ) : WireAccept {
        const want = Graph.portType( p );
        return want == null ? { verdict : "refused", why : "none" } : Wires.accepts( want, have );
    }

    /** Whether a node type is one of the four transforms, which take a solid at "of" or geometry at "geometry" and give it back. */
    private static isTransform( type : string ) : boolean {
        return type == "transform/move" || type == "transform/rotate" || type == "transform/scale" || type == "transform/place";
    }

    // Whether an input is given: not absent, not an empty string
    private static wired( v : unknown ) : boolean {
        return v != null && !(typeof v == "string" && v.trim() == "");
    }

    /**
     * What an output gives, read from the document alone, without evaluating (the editor asks it before anything is built, and the
     * compiler for the type of a source whose declared type is "geometry"): its type, the kind of a curve where known, and its
     * persistent name (WIRE-03). A value node gives its own type and its id as the name; a transform's "geometry" output the type
     * and kind of what is wired into its "geometry" input and the name "{transform id}/{that name}" (a transform of a transform of
     * a curve c, ids m1 then m2, is "m2/m1/c"); a transform's "solid" output a solid named by the transform's id; an instance's
     * output a solid named "{instance}/{output}", for values inside component instances never leave them in this phase (a
     * component's outputs are solids), so instance prefixes appear only on faces, as before. `null` when the input an output
     * depends on is not wired (the editor then shows "geometry"), or the node or output is not known. `port` is the node's first
     * output by default; `library` the document's components, to check an instance's output.
     */
    public static resolvedType( doc : GraphDocument, id : string, port? : string, library : Library = doc.components ?? {} ) : GraphResolved | null {
        const r = Graph.resolve( doc.nodes ?? {}, id, port, library );
        return r == null || "input" in r ? null : r;
    }

    // `resolvedType`, but a missing input is reported as { node, input } (the first unwired input, which may be upstream of `id`)
    private static resolve( nodes : { [id : string] : GraphNode }, id : string, port : string | undefined, library : Library, seen : Set<string> = new Set() ) : GraphResolved | { node : string, input : string } | null {
        const n = nodes[id];
        if (n == null || seen.has( id )) return null;
        if (n.type == "component") {
            const used = typeof n.use == "string" && n.use.startsWith( "#" ) ? library[n.use.slice( 1 )] : undefined;
            const out = port ?? (used == null ? undefined : Object.keys( used.outputs ?? {} )[0]);
            if (out == null || (used != null && used.outputs?.[out] == null)) return null;
            return { type : "solid", name : `${id}/${out}` };
        }
        let t : GraphNodeType | undefined = Graph.REGISTRY[n.type];
        if (n.type == "sketch") {
            // a sketch whose document cannot be read gives nothing that can be told here; compiling it says why
            const read = Graph.sketchTypeOrReason( n, id );
            if (typeof read == "string") return null;
            t = read;
        }
        if (t == null) return null;
        const outs = Object.keys( t.outputs );
        const out = port ?? outs[0];
        if (t.outputs[out] == null) return null;
        if (Graph.isTransform( n.type )) {
            const input = out == "solid" ? "of" : "geometry";
            const v = n.in?.[input];
            if (!Graph.wired( v )) return { node : id, input : input };
            if (out == "solid") return { type : "solid", name : id };
            const m = typeof v == "string" ? REF.exec( v.trim() ) : null;
            if (m == null) return null;
            const inner = Graph.resolve( nodes, m[1], m[2], library, new Set( [...seen, id] ) );
            if (inner == null || "input" in inner) return inner;
            return { type : inner.type, ...(inner.kind != null ? { kind : inner.kind } : {}), name : `${id}/${inner.name}` };
        }
        const type = t.outputs[out] as WireType;
        const name = out == outs[0] ? id : `${id}/${out}`;
        if (type != "curve") return { type : type, name : name };
        switch (n.type) {
            case "sketch": {
                // a published curve: a segment is a line, a circle a circle, an arc an arc
                const e = (n.sketch?.entities ?? []).find( x => x.id == out );
                return { type : type, kind : e?.kind == "segment" ? "line" : e?.kind == "circle" ? "circle" : "arc", name : name };
            }
            case "curve/function": return { type : type, kind : "function", name : name };
            case "curve/line": return { type : type, kind : "line", name : name };
            case "curve/arc": return { type : type, kind : "arc", name : name };
            case "curve/circle": return { type : type, kind : "circle", name : name };
            default: {
                // a curve node: the NURBS curve it holds, or the curve wired into it
                const v = n.in?.value;
                const m = typeof v == "string" ? REF.exec( v.trim() ) : null;
                if (m == null) return { type : type, kind : "nurbs", name : name };
                const inner = Graph.resolve( nodes, m[1], m[2], library, new Set( [...seen, id] ) );
                return inner == null || "input" in inner ? inner : { type : type, ...(inner.kind != null ? { kind : inner.kind } : {}), name : name };
            }
        }
    }

    /**
     * The values a document gives, as the compiler holds them: for each value node, curve, mesh and transformed geometry, its
     * node, output, type, kind and the persistent name it holds, with its compiled definition (`GraphCompiledValue`). Its name is set
     * where the value is made and prefixed by each transform it passes, never rebuilt from the document afterwards (WIRE-03); a
     * test keeps it equal to `resolvedType`'s. This is the compiler's view; `Graph.values` evaluates it.
     */
    public static compileValues( doc : GraphDocument, options : GraphOptions = {} ) : Array<GraphCompiledValue> {
        return Graph.compileAll( doc, options, [], doc.components ?? {} ).values;
    }

    // Whether a node gives a value `values` lists: a value node, an integer, a sketch, a mesh, or a transform of geometry
    private static gives( n : GraphNode ) : boolean {
        return n.type != "component" && (VALUES.includes( n.type ) || n.type == "integer" || n.type == "sketch" || (Graph.isTransform( n.type ) && Graph.wired( n.in?.geometry )));
    }

    // a GraphError as the fields a reply carries
    private static failureOf( e : GraphError ) : NonNullable<GraphValues["failure"]> {
        return { stage : e.stage, ...(e.node != null ? { node : e.node } : {}), ...(e.type != null ? { type : e.type } : {}),
            ...(e.port != null ? { port : e.port } : {}), ...(e.output != null ? { output : e.output } : {}) };
    }

    // The document cut down to a node and what it is made of: every node it refers to, by "@id" or by name in an expression (a name
    // that is only like one is kept too: a document that cannot be told apart keeps more, never less), and no outputs
    private static closure( doc : GraphDocument, id : string ) : GraphDocument {
        const nodes = doc.nodes ?? {}, keep = new Set<string>(), todo = [id];
        const strings = ( v : unknown, out : Array<string> ) : void => {
            if (typeof v == "string") out.push( v );
            else if (Array.isArray( v )) v.forEach( x => strings( x, out ) );
            else if (v != null && typeof v == "object") Object.values( v ).forEach( x => strings( x, out ) );
        };
        for (let k = todo.pop(); k != null; k = todo.pop()) {
            if (keep.has( k ) || nodes[k] == null) continue;
            keep.add( k );
            const found : Array<string> = [];
            strings( nodes[k].in, found );
            for (const text of found) {
                for (const m of text.matchAll( /@([A-Za-z_][A-Za-z0-9_]*)/g )) todo.push( m[1] );
                // "id_port" names a number output of a node that also gives a solid
                for (const w of text.match( WORD ) ?? []) { todo.push( w ); for (let i = w.indexOf( "_" ); i > 0; i = w.indexOf( "_", i + 1 )) todo.push( w.slice( 0, i ) ); }
            }
        }
        return { version : 2, nodes : Object.fromEntries( Object.entries( nodes ).filter( ([k]) => keep.has( k ) ) ), outputs : {},
            ...(doc.machine != null ? { machine : doc.machine } : {}), ...(doc.components != null ? { components : doc.components } : {}),
            // the policy goes with the nodes kept: a sketch the document requires fully constrained stays required
            ...(doc.requireFull != null ? { requireFull : doc.requireFull } : {}) };
    }

    /**
     * Every value a document gives, evaluated: for each top-level node whose output is neither a number nor a solid (a value
     * node, an integer, a mesh, or a transform's geometry), its type, the kind of a curve, the persistent name its compiled
     * value carries (taken from the compiler, never rebuilt from the document, WIRE-03) and its value as numbers (`GraphValue`).
     * A curve is given exact (its NURBS for a line, an arc, a circle or a NURBS curve), so an operation that follows a wired
     * curve exactly (#217) has its definition. The nodes in `options.preview` (default `view.preview`, node ids) also get the data
     * to draw them: a polyline for a curve, within `tolerance` of it (0.1 mm by default), triangles and a boundary for a surface,
     * the triangles of a mesh. Points, vectors and planes are drawn from their values. A document with no outputs gives its
     * values. A value that cannot be evaluated has its own `error`, and the others are still given; a document that does not
     * compile whole has `error` and `failure` for the node at fault, and the values of the nodes that do compile.
     */
    public values( doc : GraphDocument | ModelDocument, options : GraphValuesOptions = {} ) : GraphValues {
        if (doc.version === 1) return { values : [] };
        const library = doc.components ?? {}, tolerance = options.tolerance ?? 0.1;
        const asked = options.preview ?? (Array.isArray( doc.view?.preview ) ? doc.view.preview.filter( ( x : unknown ) : x is string => typeof x == "string" ) : []);
        const preview = new Set<string>( asked );
        // `only`: the document cut down to one node (its sets kept for the nodes it still has)
        const run = ( d : GraphDocument, only : string | null ) : Array<GraphValue> => {
            const set = options.set == null || only == null ? options.set : Object.fromEntries( Object.entries( options.set ).filter( ([k]) => d.nodes[k] != null ) );
            const c = Graph.compileAll( d, { ...(set != null ? { set : set } : {}), ...(options.resolve != null ? { resolve : options.resolve } : {}) }, [], library, false );
            // (through the model's cache: the sketches an evaluation of the same document solved are not solved again)
            let at : { params : { [name : string] : number }, solved : Map<string, SolvedSketch> };
            try { at = this.model.solveAll( c.parameters, c.sketches ); }
            catch (e) { throw new GraphError( e instanceof Error ? e.message : String( e ), "build" ); }
            return this.valuesOf( c, only, preview, tolerance, at.params, at.solved );
        };
        try {
            return { values : run( doc, null ) };
        } catch (e) {
            if (!(e instanceof GraphError)) throw e;
            // the document does not compile whole: each value that is made of nodes that do is still given
            const values : Array<GraphValue> = [];
            for (const [id, n] of Object.entries( doc.nodes )) {
                if (!Graph.gives( n )) continue;
                try { values.push( ...run( Graph.closure( doc, id ), id ) ); }
                catch (err) {
                    if (!(err instanceof GraphError)) throw err;
                    const port = Graph.isTransform( n.type ) ? "geometry" : n.type == "sketch" ? "sketch" : Object.keys( Graph.REGISTRY[n.type]?.outputs ?? {} )[0];
                    const r = port == null ? null : Graph.resolvedType( doc, id, port, library );
                    if (r != null) values.push( { node : id, port : port!, type : r.type, ...(r.kind != null ? { kind : r.kind } : {}), name : r.name, error : err.message } );
                }
            }
            return { values : values, error : e.message, failure : Graph.failureOf( e ) };
        }
    }

    // the values of a compiled document, evaluated at its parameters (one node's only, when `only` names it)
    private valuesOf( c : Compiled, only : string | null, preview : Set<string>, tolerance : number, params : { [name : string] : number }, solved : Map<string, SolvedSketch> ) : Array<GraphValue> {
        const out : Array<GraphValue> = [];
        const num = ( x : ModelValue ) : number => typeof x == "number" ? x : Expr.evaluate( x, params );
        // the mesh a mesh node gives: its solid built (cached), meshed within the node's tolerance from the exact shell, the maps of the transforms applied
        const meshes = new Map<string, TriMesh>();
        const mesh = ( v : GraphCompiledValue ) : TriMesh => {
            const known = meshes.get( v.node );
            if (known != null) return known;
            const m = v.value as { of : string, tolerance : ModelValue, maps : Array<Array<Array<ModelValue>>> };
            const r = Graph.build( () => this.model.evaluate( { version : 1, parameters : c.parameters, ...(Object.keys( c.sketches ).length > 0 ? { sketches : c.sketches } : {}), features : c.features, output : m.of } ), c.types );
            const made = WireValues.mapped( this.exportMesh( r, { chordal : WireValues.tolerance( num( m.tolerance ) ) } ).mesh, m.maps, params );
            meshes.set( v.node, made );
            return made;
        };
        const json = ( v : GraphCompiledValue ) : unknown => {
            const d = v.value;
            switch (v.type) {
                case "integer": {
                    const x = params[v.node];
                    if (!Number.isSafeInteger( x )) throw new Error( Wires.failed( { node : v.node, port : "value", from : v.node, out : "value" }, "integer", "number", `it is ${x}, which is not a whole number` ) );
                    return x;
                }
                case "text": {
                    // a sketch's report: what its solve says, in a sentence
                    const k = d as { report? : string };
                    if (typeof d == "object" && typeof k.report == "string") return Sketches.report( Graph.solvedOf( solved, k.report ) ).message;
                    return d;
                }
                case "sketch": {
                    // a solved sketch: its state, its points, radii and splines (#415: points in order, end directions) in its
                    // plane's (u, v), and its report
                    const r = Graph.solvedOf( solved, (d as { sketch : string }).sketch ), rep = Sketches.report( r );
                    // (copied through: the solve may be the model's cached one, which a caller must not be able to change)
                    return { status : rep.status, state : rep.state, freedom : rep.freedom, points : structuredClone( r.result.points ), radii : { ...r.result.radii },
                        splines : structuredClone( r.result.splines ), regions : rep.regions, report : rep.message };
                }
                case "boolean": case "colour": return d;
                case "domain": case "point": case "vector": return (d as Array<ModelValue>).map( num );
                case "plane":
                    try { return WireValues.plane( d as WirePlaneDefinition, params ); }
                    catch (e) { throw new GraphError( Wires.invalid( v.node, "value", "plane", e instanceof Error ? e.message : String( e ) ), "node", { node : v.node, type : "plane", port : "value" }, e ); }
                case "surface": return WireValues.surface( d as WireSurface, params );
                case "curve": { const k = d as WireCurve; return k.kind == "function" ? WireValues.functions( k, params ) : WireValues.exact( k, params ); }
                case "mesh": return { triangles : mesh( v ).triangles.length };
                default: throw new Error( `Graph: "${v.node}" gives ${Wires.article( v.type )} ${v.type}, which has no value to show` );
            }
        };
        const drawn = ( v : GraphCompiledValue ) : WirePreview | null => {
            switch (v.type) {
                case "curve": { const p = WireValues.polyline( v.value as WireCurve, params, tolerance ); return { polyline : p.points, deviation : p.deviation }; }
                case "surface": { const t = WireValues.tessellate( v.value as WireSurface, params, tolerance ); return { pos : t.pos, idx : t.idx, loops : t.loops, deviation : t.deviation }; }
                case "mesh": return WireValues.triangles( mesh( v ) );
                default: return null;
            }
        };
        const said = ( e : unknown ) : string => e instanceof Error ? e.message : String( e );
        for (const v of c.values) {
            if (only != null && v.node != only) continue;
            const entry : GraphValue = { node : v.node, port : v.port, type : v.type, ...(v.kind != null ? { kind : v.kind } : {}), name : v.name };
            try { entry.value = json( v ); }
            catch (e) { entry.error = said( e ); out.push( entry ); continue; }
            if (preview.has( v.node )) {
                try { const p = drawn( v ); if (p != null) entry.preview = p; }
                catch (e) { entry.error = said( e ); }
            }
            out.push( entry );
        }
        return out;
    }

    // a sketch solved for `values`, by its id in the compiled model
    private static solvedOf( solved : Map<string, SolvedSketch>, id : string ) : SolvedSketch {
        const r = solved.get( id );
        if (r == null) throw new Error( `Graph: the sketch "${id}" was not solved` );
        return r;
    }

    /** Whether a node type gives numbers only (and so compiles into a parameter). */
    public static isNumber( t : GraphNodeType ) : boolean {
        const w = Object.values( t.outputs );
        return w.length > 0 && w.every( x => x == "number" );
    }

    // Whether a node type is a parameter of the model: a number node, or an integer node, which expressions name by its id.
    private static isParam( t : GraphNodeType ) : boolean {
        const w = Object.values( t.outputs );
        return Graph.isNumber( t ) || (w.length > 0 && w.every( x => x == "integer" ));
    }

    // Whether a node gives this number output: a rotation-minimizing sweep's frame at its end is not an expression
    // (it is carried along the whole rail), so it has none there.
    private static offers( n : GraphNode, port : string ) : boolean {
        return !(n.type == "profile/sweep" && (n.in?.frame ?? "radial") == "rotation-minimizing" && /^end_[uv][xyz]$/.test( port ));
    }

    private static why( n : GraphNode, port : string ) : string {
        return !Graph.offers( n, port ) ? `a rotation-minimizing sweep does not give (its frame at the end is carried along the whole rail; choose "radial" or "up")` : "is not an output";
    }

    /**
     * A sweep's ends as parameters (#134): for each end (`start`, `end`), its point (`_x`, `_y`, `_z`), its unit tangent
     * (`_tx`...) and the section's u and v axes (`_ux`..., `_vx`...), named `id_end_port`, expressions over the rail's
     * functions, so that they follow the rail when it changes. The tangent is the derivative d/dt by one-sided
     * differences of fourth order with a step of 1e-3 (truncation about 1e-12 of the rail's fifth derivative, rounding
     * about 1e-13 of its size: well within 1e-9 of its direction); the open sweep is given the same derivatives, so the
     * section at an end is in the plane those outputs give. The frame is `ProfileSweep.frame`'s, written as
     * expressions: v the axis's outward direction (`radial`, the axis through the origin) or the axis (`up`, and
     * `rmf` at the start) less its part along the tangent, normalized; u = v × t.
     */
    private static sweepEnds( id : string, f : ( t : number ) => [ModelValue, ModelValue, ModelValue], frame : SweepFrame,
                              axis : [ModelValue, ModelValue, ModelValue] ) {
        const parameters : { [name : string] : ModelValue } = {};
        const tangents : Array<[ModelValue, ModelValue, ModelValue]> = [];
        const h = 1e-3, c = [-25, 48, -36, 16, -3];
        const P = ( v : ModelValue ) => `(${String( v )})`;
        for (const end of ["start", "end"]) {
            const t0 = end == "start" ? 0 : 1, sgn = end == "start" ? 1 : -1;
            const name = ( k : string ) => `${id}_${end}_${k}`, hid = ( k : string ) => `${id}__${end}_${k}`;
            const p = f( t0 ), samples = c.map( ( _, k ) => f( t0 + sgn * k * h ) );
            const xyz = ["x", "y", "z"];
            xyz.forEach( ( a, i ) => {
                parameters[name( a )] = p[i];
                parameters[hid( "d" + a )] = `(${c.map( ( w, k ) => `${w} * ${P( samples[k][i] )}` ).join( " + " )}) / ${sgn * 12 * h}`;
            } );
            tangents.push( [hid( "dx" ), hid( "dy" ), hid( "dz" )] );
            parameters[hid( "dn" )] = `sqrt(${xyz.map( a => `${hid( "d" + a )}^2` ).join( " + " )})`;
            xyz.forEach( a => { parameters[name( "t" + a )] = `${hid( "d" + a )} / ${hid( "dn" )}`; } );
            if (frame == "rmf" && end == "end") continue;
            // r: the point's outward direction from the axis, or the axis
            const r = xyz.map( ( a, i ) => frame == "radial" ? (axis[i] == 1 ? "0" : name( a )) : String( axis[i] ) );
            parameters[hid( "rt" )] = xyz.map( ( a, i ) => `${r[i]} * ${name( "t" + a )}` ).join( " + " );
            xyz.forEach( ( a, i ) => { parameters[hid( "w" + a )] = `${r[i]} - ${hid( "rt" )} * ${name( "t" + a )}`; } );
            parameters[hid( "wn" )] = `sqrt(${xyz.map( a => `${hid( "w" + a )}^2` ).join( " + " )})`;
            xyz.forEach( a => { parameters[name( "v" + a )] = `${hid( "w" + a )} / ${hid( "wn" )}`; } );
            const v = ( a : string ) => name( "v" + a ), t = ( a : string ) => name( "t" + a );
            parameters[name( "ux" )] = `${v( "y" )} * ${t( "z" )} - ${v( "z" )} * ${t( "y" )}`;
            parameters[name( "uy" )] = `${v( "z" )} * ${t( "x" )} - ${v( "x" )} * ${t( "z" )}`;
            parameters[name( "uz" )] = `${v( "x" )} * ${t( "y" )} - ${v( "y" )} * ${t( "x" )}`;
        }
        return { parameters : parameters, tangents : tangents as [[ModelValue, ModelValue, ModelValue], [ModelValue, ModelValue, ModelValue]] };
    }

    // A two-rail sweep's ends as parameters (`id_start_x` ... `id_end_vz`, and the second rail's points
    // `id_start_x2` ... `id_end_z2`), as expressions of the rails': the point on the first rail, the unit mean of the
    // rails' unit tangents, u along the line from the first rail to the second, v = t × u made unit (`ProfileSweep`);
    // and the rails' end derivatives (`tangents`, `tangents2`).
    private static sweep2Ends( id : string, f : ( t : number ) => [ModelValue, ModelValue, ModelValue], g : ( t : number ) => [ModelValue, ModelValue, ModelValue] ) {
        const parameters : { [name : string] : ModelValue } = {};
        const tangents : Array<[ModelValue, ModelValue, ModelValue]> = [], tangents2 : Array<[ModelValue, ModelValue, ModelValue]> = [];
        const h = 1e-3, c = [-25, 48, -36, 16, -3];
        const P = ( v : ModelValue ) => `(${String( v )})`;
        const xyz = ["x", "y", "z"];
        for (const end of ["start", "end"]) {
            const t0 = end == "start" ? 0 : 1, sgn = end == "start" ? 1 : -1;
            const name = ( k : string ) => `${id}_${end}_${k}`, hid = ( k : string ) => `${id}__${end}_${k}`;
            for (const [rail, tag, out] of [[f, "", tangents], [g, "2", tangents2]] as const) {
                const p = rail( t0 ), samples = c.map( ( _, k ) => rail( t0 + sgn * k * h ) );
                xyz.forEach( ( a, i ) => {
                    parameters[name( a + tag )] = p[i];
                    parameters[hid( "d" + a + tag )] = `(${c.map( ( w, k ) => `${w} * ${P( samples[k][i] )}` ).join( " + " )}) / ${sgn * 12 * h}`;
                } );
                out.push( [hid( "dx" + tag ), hid( "dy" + tag ), hid( "dz" + tag )] );
                parameters[hid( "dn" + tag )] = `sqrt(${xyz.map( a => `${hid( "d" + a + tag )}^2` ).join( " + " )})`;
            }
            // the mean of the unit tangents, made unit
            xyz.forEach( a => { parameters[hid( "m" + a )] = `${hid( "d" + a )} / ${hid( "dn" )} + ${hid( "d" + a + "2" )} / ${hid( "dn2" )}`; } );
            parameters[hid( "mn" )] = `sqrt(${xyz.map( a => `${hid( "m" + a )}^2` ).join( " + " )})`;
            xyz.forEach( a => { parameters[name( "t" + a )] = `${hid( "m" + a )} / ${hid( "mn" )}`; } );
            // u: the line from the first rail to the second
            xyz.forEach( a => { parameters[hid( "c" + a )] = `${name( a + "2" )} - ${name( a )}`; } );
            parameters[hid( "cn" )] = `sqrt(${xyz.map( a => `${hid( "c" + a )}^2` ).join( " + " )})`;
            xyz.forEach( a => { parameters[name( "u" + a )] = `${hid( "c" + a )} / ${hid( "cn" )}`; } );
            // v = t × u, made unit
            const t = ( a : string ) => name( "t" + a ), u = ( a : string ) => name( "u" + a );
            parameters[hid( "wx" )] = `${t( "y" )} * ${u( "z" )} - ${t( "z" )} * ${u( "y" )}`;
            parameters[hid( "wy" )] = `${t( "z" )} * ${u( "x" )} - ${t( "x" )} * ${u( "z" )}`;
            parameters[hid( "wz" )] = `${t( "x" )} * ${u( "y" )} - ${t( "y" )} * ${u( "x" )}`;
            parameters[hid( "wn" )] = `sqrt(${xyz.map( a => `${hid( "w" + a )}^2` ).join( " + " )})`;
            xyz.forEach( a => { parameters[name( "v" + a )] = `${hid( "w" + a )} / ${hid( "wn" )}`; } );
        }
        type P3 = [ModelValue, ModelValue, ModelValue];
        return { parameters : parameters, tangents : tangents as [P3, P3], tangents2 : tangents2 as [P3, P3] };
    }

    // the Catalog shape a primitive node type builds
    private static shapeOf( type : string ) : string {
        const e = Catalog.ENTRIES.find( x => "primitive/" + slug( x.name ) == type );
        if (e == null) throw new Error( `Graph: no catalogued shape for "${type}"` );
        return e.name;
    }

    private static registry() : { [type : string] : GraphNodeType } {
        const r : { [type : string] : GraphNodeType } = {};
        r["number"] = { title : "Number", category : "parameter", help : "A parameter: other nodes read it by a wire or by its id in an expression",
            inputs : { value : num( "value", 10, 0, 200, 0.5 ) }, outputs : { value : "number" } };
        r["expression"] = { title : "Expression", category : "math", help : "Any expression over number nodes, by their ids: h / 2 + wall",
            inputs : { expr : { kind : "text", label : "expression", value : "1" } }, outputs : { value : "number" } };
        for (const [type, m] of Object.entries( MATH ))
            r[type] = { title : m.title, category : "math", help : m.help, inputs : Object.fromEntries( m.inputs.map( k => [k, { ...value, label : k }] ) ),
                outputs : { value : "number" } };
        for (const e of Catalog.ENTRIES) {
            const type = "primitive/" + slug( e.name );
            if (r[type] != null) continue;  // a second catalogue entry of the same name cannot be built by name
            const inputs : { [port : string] : GraphPort } = {};
            for (const p of e.parameters)
                inputs[slug( p.name ).replace( /-/g, "_" )] = { kind : "number", label : p.name, value : p.value, min : p.min, max : p.max > 1000 ? Math.max( 4 * p.value, 50 ) : p.max,
                    step : p.integer ? 1 : 0.5, unit : p.degrees ? "°" : p.integer ? undefined : "mm", integer : p.integer };
            r[type] = { title : e.name[0].toUpperCase() + e.name.slice( 1 ), category : "primitive", help : `Catalogue: ${e.family}`, inputs : inputs, outputs : { solid : "solid" } };
        }
        // freeform solids: exact NURBS through points sampled from functions of t, 0 to 1
        const fn = ( label : string, v : string ) : GraphPort => ({ kind : "function", label : label, value : v, variable : "t" });
        // a curve wired in place of the functions that would give the same: optional, never together with them
        const path = ( label : string, replaces : Array<string> ) : GraphPort => ({ kind : "curve", label : label, optional : true, replaces : replaces });
        const many = ( v : number ) : GraphPort => ({ kind : "number", label : "samples", value : v, min : 2, max : 64, step : 1, integer : true });
        r["freeform/revolve"] = { title : "Revolve", category : "freeform",
            help : "A solid of revolution about z, its radius a function of t from 0 at the base to 1 at the top: circles at the samples, lofted. A vase, a column, a bulb",
            inputs : { radius : fn( "radius", "18 + 7 * sin(pi * (1.4 * t + 0.1)) - 6 * t" ), height : num( "height", 90, 1, 400, 0.5, "mm" ), samples : many( 14 ) },
            outputs : { solid : "solid" } };
        r["freeform/pipe"] = { title : "Pipe", category : "freeform",
            help : "A round tube along the smooth curve through (x, y, z) at the samples of t from 0 to 1, capped at both ends: a tendril, a stem, a whiplash",
            inputs : { x : fn( "x", "25 * cos(3 * pi * t)" ), y : fn( "y", "25 * sin(3 * pi * t)" ), z : fn( "z", "70 * t" ),
                radius : num( "radius", 3, 0.2, 50, 0.1, "mm" ), samples : many( 24 ), path : path( "path", ["x", "y", "z"] ) },
            outputs : { solid : "solid" } };
        // a curve as three functions of t, 0 to 1: made once, wired into the pipes and sweeps that follow it
        r["curve/function"] = { title : "Curve from functions", category : "curve",
            help : "A curve through (x, y, z) at t from 0 to 1, each a function of t and number nodes. Wire it into the path of a pipe or a sweep: they sample it at their own samples, so one curve serves several of them",
            inputs : { x : fn( "x", "25 * cos(3 * pi * t)" ), y : fn( "y", "25 * sin(3 * pi * t)" ), z : fn( "z", "70 * t" ) },
            outputs : { curve : "curve" } };
        // a straight prism over an outline whose coordinates may be expressions: plates, ribs, tabs
        r["freeform/prism"] = { title : "Prism", category : "freeform",
            help : "An outline in the xy plane, extruded from z = 0 to its height. Points 'x, y' or 'x, y, r' (r rounds the corner), each value a number or an expression over number nodes. Any simple polygon: it is built as an exact extrusion, its caps planes trimmed by the outline. For curves, arcs and holes, Extrude profile",
            inputs : { outline : { kind : "points", label : "outline", value : "0, 0; 40, 0, 4; 40, 20, 4; 0, 20" }, height : num( "height", 5, 0.1, 400, 0.1, "mm" ),
                center : { kind : "points", label : "cap centre (not used)", value : "" } },
            outputs : { solid : "solid" } };
        r["sketch"] = SKETCH_TYPE;
        // where a sketch's closed region goes in place of the profile written out
        const region : GraphPort = { kind : "region", label : "region", optional : true, replaces : ["profile"] };
        // a planar region extruded along z (507's profiles: lines, three-point arcs, cubic Béziers and circles, with holes)
        r["profile/extrude"] = { title : "Extrude profile", category : "primitive",
            help : "A planar profile (an outer path and holes: lines, three-point arcs, cubic Béziers, circles) extruded from z up by height, exact; the top turned by twist degrees and scaled by scaleTop about the z axis (helical and conical sides); faces bottom, top, outer.k and hole{i}.k for segment k. "
                + "outer: a closed curve in place of the profile, drawn in z = 0 and written in numbers: a circle (its radius and centre numbers) or a closed polynomial NURBS curve of degree 1 to 3 (its points numbers); the solid stands at z",
            inputs : { profile : { kind : "outline", label : "profile", value : { outer : { kind : "path", start : [0, 0], segments : [
                    { type : "line", to : [30, 0] }, { type : "arc", via : [38, 10], to : [30, 20] }, { type : "line", to : [0, 20] }, { type : "line", to : [0, 0] }] },
                    holes : [{ kind : "circle", center : [12, 10], r : 4 }] } },
                height : num( "height", 6, 0.1, 400, 0.5, "mm" ), z : num( "z", 0, -200, 200, 0.5, "mm" ),
                twist : num( "twist", 0, -3600, 3600, 1, "°" ), scaleTop : num( "scaleTop", 1, 0.05, 4, 0.01 ),
                outer : { kind : "curve", label : "outer", optional : true, replaces : ["profile"] }, region : region },
            outputs : { solid : "solid" } };
        // the same profile swept along a rail (#134): a barrel cam's groove, a slot along a path
        const ends : { [port : string] : GraphWire } = {};
        for (const e of ["start", "end"]) for (const k of ["x", "y", "z", "tx", "ty", "tz", "ux", "uy", "uz", "vx", "vy", "vz"]) ends[`${e}_${k}`] = "number";
        r["profile/sweep"] = { title : "Sweep profile", category : "primitive",
            help : "A planar profile drawn in the section's (u, v) plane (lines, three-point arcs, cubic Béziers, circles; holes) swept along the rail through (x, y, z) at the samples of t from 0 to 1, exact: the section normal to the rail, its v axis held radial from the axis (a barrel cam's groove), along the axis (up), or rotation-minimizing from it. A closed rail (t = 1 back at t = 0) makes a ring; an open one is capped flat at both ends. Outputs: the solid, and each end's point, unit tangent and u and v axes (start_x ... end_vz) to place a part there with Place. Faces outer.k, hole{i}.k, start, end",
            inputs : { profile : { kind : "outline", label : "profile", value : { outer : { kind : "path", start : [-1.5, -2], segments : [
                    { type : "line", to : [1.5, -2] }, { type : "line", to : [3, 1] }, { type : "line", to : [-3, 1] }, { type : "line", to : [-1.5, -2] }] } } },
                x : fn( "x", "20 * cos(2 * pi * t)" ), y : fn( "y", "20 * sin(2 * pi * t)" ), z : fn( "z", "30 * t" ),
                rail : { kind : "choice", label : "rail", value : "open", options : ["open", "closed"] },
                frame : { kind : "choice", label : "frame", value : "radial", options : Object.keys( FRAMES ) },
                axis : { kind : "choice", label : "axis", value : "z", options : ["z", "x", "y"] },
                samples : { kind : "number", label : "samples", value : 128, min : 4, max : 4096, step : 1, integer : true },
                path : path( "path", ["x", "y", "z"] ), region : region },
            outputs : { solid : "solid", ...ends } };
        // the same profile on two rails (#159): a lever tapering along a curved spine, a ruled surface between two edges
        const ends2 : { [port : string] : GraphWire } = { ...ends };
        for (const e of ["start", "end"]) for (const k of ["x2", "y2", "z2"]) ends2[`${e}_${k}`] = "number";
        r["profile/sweep2"] = { title : "Sweep profile on two rails", category : "primitive",
            help : "A planar profile drawn in the section's (u, v) plane, the first rail at u = 0 and the second at u = the rails' distance at the start, swept along both rails through (x, y, z) and (x2, y2, z2) at the samples of t from 0 to 1, exact: the section stretched along u to the rails' distance, its v scaled the same (height scale) or kept (keep), in the plane of the line between the rails and the direction square to it and to the rails' mean tangent. A closed rail (t = 1 back at t = 0) makes a ring; an open one is capped flat at both ends. Outputs: the solid, and each end's point on the first rail, unit tangent, u and v axes (start_x ... end_vz) and point on the second rail (start_x2 ... end_z2), to place a part there with Place. Faces outer.k, hole{i}.k, start, end",
            inputs : { profile : { kind : "outline", label : "profile", value : { outer : { kind : "path", start : [0, -2], segments : [
                    { type : "line", to : [10, -2] }, { type : "line", to : [10, 2] }, { type : "line", to : [0, 2] }, { type : "line", to : [0, -2] }] } } },
                x : fn( "x", "60 * t" ), y : fn( "y", "0" ), z : fn( "z", "10 * sin(pi * t)" ),
                x2 : fn( "x2", "60 * t" ), y2 : fn( "y2", "10 - 6 * t" ), z2 : fn( "z2", "10 * sin(pi * t)" ),
                rail : { kind : "choice", label : "rail", value : "open", options : ["open", "closed"] },
                height : { kind : "choice", label : "height", value : "scale", options : ["scale", "keep"] },
                samples : { kind : "number", label : "samples", value : 64, min : 4, max : 4096, step : 1, integer : true },
                path : path( "path", ["x", "y", "z"] ), path2 : path( "path 2", ["x2", "y2", "z2"] ), region : region },
            outputs : { solid : "solid", ...ends2 } };
        // the same profile in the (r, z) half-plane turned about z (507's pulleys, eccentrics and hand wheels)
        r["profile/revolve"] = { title : "Revolve profile", category : "primitive",
            help : "A profile drawn in the (r, z) half-plane, x the radius and y the height (lines, three-point arcs, cubic Béziers, circles), turned about the z axis, exact; a segment along the axis makes no face; faces outer.k for segment k",
            inputs : { profile : { kind : "outline", label : "profile", value : { outer : { kind : "path", start : [3, 0], segments : [
                    { type : "line", to : [20, 0] }, { type : "line", to : [20, 2] }, { type : "line", to : [16, 6] }, { type : "line", to : [20, 10] },
                    { type : "line", to : [20, 12] }, { type : "line", to : [3, 12] }, { type : "line", to : [3, 0] }] } } },
                degrees : num( "degrees", 360, 1, 360, 1, "°" ), region : region },
            outputs : { solid : "solid" } };
        // the transforms are polymorphic (D-02, D-12): a solid goes to the released "of" and comes out at "solid", unchanged; a curve, a
        // surface or a mesh goes to the optional "geometry", which stands in for "of", and comes out at "geometry" as the same type
        const of = { of : solid( "solid" ) };
        const geometry : GraphPort = { kind : "geometry", label : "geometry", kinds : ["curve", "surface", "mesh"], optional : true, replaces : ["of"] };
        const outs : { [port : string] : GraphWire } = { solid : "solid", geometry : "geometry" };
        // what a transform does to each kind, one sentence each (D-02), and where each goes
        const per = ( verb : string, what : string ) => `A solid goes to "of" and comes out at "solid". A curve, a surface or a mesh goes to "geometry" (in place of "of") and comes out at "geometry" as the same kind: `
            + `a curve is ${verb} exactly and keeps its kind (an arc stays an arc, a function curve keeps its functions); a surface has its control points ${verb}, so its image is exact${what}; `
            + `a mesh is kept as it is and ${verb} when it is evaluated. A point, or a solid at "geometry", is refused`;
        r["transform/move"] = { title : "Move", category : "transform", help : `Translate by (x, y, z). ${per( "moved", "" )}`,
            inputs : { ...of, x : num( "x", 0, -200, 200, 0.5, "mm" ), y : num( "y", 0, -200, 200, 0.5, "mm" ), z : num( "z", 0, -200, 200, 0.5, "mm" ), geometry : geometry }, outputs : outs };
        r["transform/rotate"] = { title : "Rotate", category : "transform", help : `Rotate about an axis through the origin. ${per( "rotated", "" )}`,
            inputs : { ...of, axis : { kind : "choice", label : "axis", value : "z", options : ["x", "y", "z"] }, degrees : num( "degrees", 0, -180, 180, 1, "°" ), geometry : geometry },
            outputs : outs };
        r["transform/place"] = { title : "Place", category : "transform",
            help : `Place a solid drawn about the origin in a frame: its x along u, its y along v (less its part along u), its z along u × v, the origin at (x, y, z). Wire a sweep's end outputs to put a part at the end of a rail. ${per( "placed", "" )}`,
            inputs : { ...of, x : num( "x", 0, -200, 200, 0.5, "mm" ), y : num( "y", 0, -200, 200, 0.5, "mm" ), z : num( "z", 0, -200, 200, 0.5, "mm" ),
                ux : num( "ux", 1, -1, 1, 0.01 ), uy : num( "uy", 0, -1, 1, 0.01 ), uz : num( "uz", 0, -1, 1, 0.01 ),
                vx : num( "vx", 0, -1, 1, 0.01 ), vy : num( "vy", 1, -1, 1, 0.01 ), vz : num( "vz", 0, -1, 1, 0.01 ), geometry : geometry }, outputs : outs };
        r["transform/scale"] = { title : "Scale", category : "transform", help : `Scale about the origin; negative mirrors. ${per( "scaled", "; a circle's radius grows by the absolute value of the factor" )}`,
            inputs : { ...of, factor : num( "factor", 1, -4, 4, 0.05 ), geometry : geometry }, outputs : outs };
        r["boolean/union"] = { title : "Union", category : "boolean", help : "a ∪ b", inputs : { a : solid( "a" ), b : solid( "b" ) }, outputs : { solid : "solid" } };
        r["boolean/intersection"] = { title : "Intersection", category : "boolean", help : "a ∩ b", inputs : { a : solid( "a" ), b : solid( "b" ) }, outputs : { solid : "solid" } };
        r["boolean/difference"] = { title : "Difference", category : "boolean", help : "from − minus", inputs : { from : solid( "from" ), minus : solid( "minus" ) },
            outputs : { solid : "solid" } };
        r["logic/switch"] = { title : "Switch", category : "logic",
            help : "One solid or another, or nothing, as a number is on (not 0) or off (0): a part to include or not, holes to cut or not. Nothing drops out of a union and out of a difference's cutters",
            inputs : { on : { kind : "number", label : "on", value : 1, min : 0, max : 1, step : 1, integer : true },
                on_solid : { kind : "solid", label : "when on", optional : true }, off_solid : { kind : "solid", label : "when off", optional : true } },
            outputs : { solid : "solid" } };
        // looks: what the solid is made of and how it is painted; nothing built changes (glTF's metallic-roughness)
        const frac = ( label : string, value : number ) : GraphPort => ({ kind : "number", label : label, value : value, min : 0, max : 1, step : 0.01 });
        const colour = ( value : string ) : GraphPort => ({ kind : "text", label : "colour", value : value });
        r["look/material"] = { title : "Material", category : "look",
            help : "What the solid looks made of: a material of the starter kit (white PLA, brushed steel, terracotta...) or custom, then a base colour, how rough (0 polished to 1 matt) and how metallic it is, a clear glossy coat over it (a glaze), and grain (the speckle of a coarse clay). Choosing a material sets the five values; each can still be changed (a red PLA is white PLA given another colour). Changes nothing that is built",
            inputs : { of : { kind : "solid", label : "solid" },
                material : { kind : "choice", label : "material", value : CUSTOM_MATERIAL, options : [CUSTOM_MATERIAL, ...MATERIAL_KIT.map( e => e.name )] }, color : colour( "#b5653a" ), roughness : frac( "roughness", 0.85 ), metalness : frac( "metalness", 0 ),
                clearcoat : frac( "glaze", 0 ), grain : frac( "grain", 0.3 ) }, outputs : { solid : "solid" } };
        r["look/band"] = { title : "Painted band", category : "look",
            help : "A band of paint round the solid, between two heights given as fractions of its own height (0 the foot, 1 the top)",
            inputs : { of : { kind : "solid", label : "solid" }, color : colour( "#1c1613" ), from : frac( "from", 0.45 ), to : frac( "to", 0.5 ) }, outputs : { solid : "solid" } };
        r["look/motif"] = { title : "Painted motif", category : "look",
            help : "A frieze painted round the solid between two heights (fractions of its height): a meander, waves, a zigzag, dots, rays, a chequer, or, organic, a vine, flowers, peacock feathers or whiplash scrolls; or svg, any SVG given in `svg`, whole (<svg ...>) or one path's data (M 10 90 C ..., in a 100 x 100 box), stretched over one repeat and painted in the colour; repeated `count` times round",
            inputs : { of : { kind : "solid", label : "solid" }, motif : { kind : "choice", label : "motif", value : "meander", options : ["meander", "wave", "zigzag", "dots", "rays", "checker", "vine", "flower", "feather", "spiral", "svg"] },
                svg : { kind : "text", label : "SVG", value : "" },
                color : colour( "#1c1613" ), from : frac( "from", 0.55 ), to : frac( "to", 0.65 ), count : { kind : "number", label : "repeats", value : 12, min : 1, max : 60, step : 1, integer : true } },
            outputs : { solid : "solid" } };
        r["finish/round"] = { title : "Round edges", category : "finish", help : "Fillets or chamfers on the edges named by patterns, comma separated: box.*|box.*",
            inputs : { ...of, radius : num( "radius", 2, 0.1, 20, 0.1, "mm" ), edges : { kind : "text", label : "edges", value : "*" },
                shape : { kind : "choice", label : "shape", value : "circular", options : ["circular", "curvature", "chamfer"] } }, outputs : { solid : "solid" } };
        r["finish/offset"] = { title : "Offset", category : "finish", help : "Grow the solid by a distance (shrink it when negative), every face moved along its normal: a mating part's clearance",
            inputs : { ...of, distance : num( "distance", 0.25, -20, 20, 0.05, "mm" ) }, outputs : { solid : "solid" } };
        r["finish/shell"] = { title : "Shell", category : "finish", help : "Hollow the solid; faces named by patterns are left open",
            inputs : { ...of, thickness : num( "thickness", 2, 0.2, 20, 0.1, "mm" ), open : { kind : "text", label : "open faces", value : "" } }, outputs : { solid : "solid" } };
        // wire types (#175): a node of each, with one input "value" (a literal in the type's JSON form, or a wire) and one output
        // "value", as the number node has. Text is written inline only: no port takes a text wire (D-16)
        const valueNode = ( type : WireType, category : GraphNodeType["category"], help : string, port : GraphPort ) => {
            r[type] = { title : type[0].toUpperCase() + type.slice( 1 ), category : category, help : help, inputs : { value : port }, outputs : { value : type } };
        };
        valueNode( "integer", "value", "A whole number, for a count or an index: other nodes read it by a wire or by its id in an expression. A number is not an integer: there is no wire from one to the other",
            { kind : "integer", label : "value", value : 1, min : -100, max : 100, step : 1 } );
        valueNode( "boolean", "value", "True or false", { kind : "boolean", label : "value", value : false } );
        valueNode( "text", "value", "A piece of text, to show in a readout; no port takes text on a wire yet", { kind : "text", label : "text", value : "" } );
        valueNode( "colour", "value", "A colour written #rrggbb", { kind : "colour", label : "value", value : "#b5653a" } );
        valueNode( "domain", "value", "An interval from one number to another; a number on a wire stands for the interval from 0 to it", { kind : "domain", label : "value", value : [0, 1] } );
        valueNode( "point", "point", "A point (x, y, z) in millimetres", { kind : "point", label : "value", value : [0, 0, 0] } );
        valueNode( "vector", "point", "A vector (x, y, z); a point on a wire stands for the vector from the origin to it", { kind : "vector", label : "value", value : [0, 0, 1] } );
        valueNode( "plane", "point", "A plane: an origin and two axes x and y at right angles, of any length; a plane whose axes are not at right angles is refused",
            { kind : "plane", label : "value", value : { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0] } } );
        valueNode( "curve", "curve", "A NURBS curve written out: its degree, knots, control points and weights. Wire it into the path of a pipe or a sweep",
            { kind : "curve", label : "value", value : { degree : 3, knots : [0, 0, 0, 0, 1, 1, 1, 1], points : [[0, 0, 0], [10, 20, 0], [30, -10, 0], [40, 10, 0]] } } );
        valueNode( "surface", "surface", "A NURBS surface written out: degrees, knots and a grid of control points",
            { kind : "surface", label : "value", value : { degreeU : 1, degreeV : 1, knotsU : [0, 0, 1, 1], knotsV : [0, 0, 1, 1], points : [[[0, 0, 0], [0, 20, 0]], [[20, 0, 0], [20, 20, 5]]] } } );
        // the curve kinds of the lattice (D-01): each gives a `curve`, which a pipe or a sweep samples at its own samples, t from 0 to 1
        const xy : GraphPlane = { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0] };
        r["curve/line"] = { title : "Line", category : "curve",
            help : "A straight curve from one point to another: t runs from 0 at the first to 1 at the second, evenly. Wire it into the path of a pipe or a sweep",
            inputs : { from : { kind : "point", label : "from", value : [0, 0, 0] }, to : { kind : "point", label : "to", value : [40, 0, 0] } }, outputs : { curve : "curve" } };
        r["curve/arc"] = { title : "Arc", category : "curve",
            help : "An arc of a circle in a plane, about the plane's origin, from one angle to another in degrees measured from the plane's x axis towards its y axis: t runs from the first angle to the second, evenly in the angle. Wire it into the path of a pipe or a sweep",
            inputs : { plane : { kind : "plane", label : "plane", value : xy }, radius : num( "radius", 20, 0.01, 1000, 0.5, "mm" ),
                angles : { kind : "domain", label : "angles (degrees)", value : [0, 90] } }, outputs : { curve : "curve" } };
        r["curve/circle"] = { title : "Circle", category : "curve",
            help : "A circle in a plane, about the plane's origin: t runs once round from 0 to 1, evenly in the angle, from the plane's x axis towards its y axis, and 1 is where 0 is. A closed sweep takes its samples at t = i / samples, the first not repeated",
            inputs : { plane : { kind : "plane", label : "plane", value : xy }, radius : num( "radius", 20, 0.01, 1000, 0.5, "mm" ) }, outputs : { curve : "curve" } };
        // the one conversion that loses something, so it is a node of its own and never a wire (D-03)
        r["mesh/from-solid"] = { title : "Solid to mesh", category : "mesh",
            help : "A solid as a triangle mesh. The exact faces are lost, so this is a node and not a wire: the tolerance is the largest distance the triangles may lie from the exact faces",
            inputs : { of : solid( "solid" ), tolerance : num( "tolerance", 0.1, 0.005, 5, 0.005, "mm" ) }, outputs : { mesh : "mesh" } };
        return r;
    }
}
