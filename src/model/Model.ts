import { NurbsCurveData, NurbsSurfaceData, Point } from "../core/Data.js";
import { Vec } from "../core/Vec.js";
import { PIECE_TIE } from "../core/Constants.js";
import { Analyze } from "../eval/Analyze.js";
import { Divide } from "../eval/Divide.js";
import { Make } from "../eval/Make.js";
import { Sweep } from "../eval/Sweep.js";
import { BrepFace, BrepSolid } from "../solid/Brep.js";
import { BooleanOptions, BooleanResult, BrepBoolean } from "../solid/BrepBoolean.js";
import { BrepEdges } from "../solid/BrepEdges.js";
import { BrepShell, ShellBuilder } from "../solid/BrepShell.js";
import { Extrusion, ProfilePoint, ProfileSegmentSpec, ProfileSpec } from "../solid/Extrusion.js";
import { Lathe } from "../solid/Lathe.js";
import { ProfileSweep, ProfileSweepOptions, SweepFrame } from "../solid/ProfileSweep.js";
import { Catalog } from "../solid/primitives/Catalog.js";
import { FilletShape } from "../solid/Fillet.js";
import { Implicit, LatticePattern } from "../solid/Implicit.js";
import { Machine, Makeable, MakeableReport } from "../solid/Makeable.js";
import { TriMesh } from "../solid/TriMesh.js";
import { Expr } from "../core/Expr.js";
import { ProfileOffset } from "../solid/ProfileOffset.js";
import { Wall } from "./Wall.js";
import { Degrees } from "../core/Degrees.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Canonical, type Affine, type CanonicalForm, type CanonicalShape } from "./Canonical.js";
import { Sketches, type ModelMeasure, type ModelSketch, type ModelSketchProfile, type ModelSketchReport, type SolvedSketch, type SketchDiagnosis } from "./Sketches.js";

// |cos| of the angle between a plane's two axes above which they are not at right angles (Model.skewed): 1e-9 is an
// angle about 6e-8 degrees off 90, far above the rounding of axes computed with sin and cos (about 1e-16) or written
// with 9 digits, far below any skew drawn on purpose
const SQUARE = 1e-9;

// A number in a model document: a literal, or an expression over the document's parameters (see `Expr`).
export type ModelValue = number | string;
export type ModelPoint = [ModelValue, ModelValue, ModelValue];

// The features a model is built from. Each has an id (its key in `ModelDocument.features`), which names it in
// other features' inputs and in the persistent names of the faces and edges it makes.
export type ModelFeature =
    // primitives: closed solids with named faces
    | { type : "box", min : ModelPoint, max : ModelPoint, divs? : ModelValue }
    | { type : "cylinder", from : ModelPoint, to : ModelPoint, radius : ModelValue, divs? : [ModelValue, ModelValue] }
    | { type : "pipe", through : Array<ModelPoint>, radius : ModelValue, divs? : [ModelValue, ModelValue] }
    | { type : "revolve", profile : Array<[ModelValue, ModelValue]>, divs? : [ModelValue, ModelValue] }
    // a straight prism over an outline in the plane z = 0, from z = 0 to `height`: points [x, y] or [x, y, r] (r rounds
    // that corner by a tangent arc), in either orientation; its values may be expressions. Built as an exact extrusion
    // (lines and arcs, `Extrusion`), its caps planes trimmed by the outline, so any simple polygon will do (#99).
    // Faces: bottom, top, and outer.k (one per side and rounded corner). (`center`, where its caps once fanned from,
    // is accepted and not read.)
    | { type : "prism", outline : Array<Array<ModelValue>>, height : ModelValue, center? : [ModelValue, ModelValue] }
    // a planar profile (lines, three-point arcs, circles and cubic Béziers, with holes) extruded from z up by height,
    // exact (`Extrusion`): faces bottom, top, outer.k and hole{i}.k. The profile may be a sketch's (`{ sketch }`, #323):
    // its closed region, its side faces named by the sketch and its curves, "sk.a". Built flat, then placed on `plane`
    // (x along its x, y along its y less its part along x, z along x × y, the origin at its origin) when there is one:
    // a sketch's plane is its extrusion's
    | { type : "extrude", profile : ProfileSpec | ModelSketchProfile, height : ModelValue, z? : ModelValue, twist? : ModelValue, scaleTop? : ModelValue,
        plane? : { origin : ModelPoint, x : ModelPoint, y : ModelPoint } }
    // the same profile drawn in the (r, z) half-plane (x the radius) and turned about the z axis (#87); faces outer.k
    | { type : "lathe", profile : ProfileSpec | ModelSketchProfile, degrees? : ModelValue }
    // the same profile, drawn in the section's (u, v) plane, swept along a rail through points at t = i / n (the cubic
    // spline through them, #134): the section normal to the rail, its v axis held radial from the axis through
    // `origin` along `axis` ("radial", default the z axis), along `axis` ("up"), or rotation-minimizing from `axis` at
    // the start ("rmf"). A closed rail (its first point not repeated) makes a ring; an open one is capped flat, its
    // ends' derivatives d/dt `tangents` when given (`ProfileSweep`). Faces outer.k, hole{i}.k, start and end
    // With `rail2`, the section rides on two rails (Sweep2, #159): drawn with the first rail at u = 0 and the second
    // at the rails' distance at the start, stretched along u to their distance, its v scaled the same (`height`
    // "scale") or kept ("keep"); `tangents2` the second rail's end derivatives; `frame`, `axis` and `origin` unused
    | { type : "sweep", profile : ProfileSpec | ModelSketchProfile, rail : Array<ModelPoint>, closed? : boolean, frame? : SweepFrame, axis? : ModelPoint, origin? : ModelPoint,
        tangents? : [ModelPoint, ModelPoint], rail2? : Array<ModelPoint>, height? : "scale" | "keep", tangents2? : [ModelPoint, ModelPoint] }
    // a primitive from the catalogue (`Catalog`, docs/primitives.md) by name, with its parameters by name (missing
    // ones take their defaults; angles in degrees)
    | { type : "primitive", shape : string, values? : { [name : string] : ModelValue } }
    // rigid or scaling placement of a feature (all of its solids): scale about the origin, then rotate about an axis
    // through `about` (degrees, right-handed), then translate; then place in a frame: x along `frame.x`, y along
    // `frame.y` (less its part along x), z along x × y, the origin at `frame.origin` (a part at a sweep's end, #134)
    | { type : "transform", of : string, scale? : ModelValue | ModelPoint, rotate? : { axis : ModelPoint, degrees : ModelValue, about? : ModelPoint }, translate? : ModelPoint,
        frame? : { origin : ModelPoint, x : ModelPoint, y : ModelPoint } }
    // a switch: `then` where `when` is not 0, `else` where it is; either may be left out, for nothing. Resolved before
    // anything is built (`Model.choose`): nothing drops out of a union and out of a difference's cutters, and what is
    // made from nothing alone (a transform, a round, a difference from it, an intersection with it) is nothing
    | { type : "choose", when : ModelValue, then? : string, else? : string }
    // constructive solid geometry
    | { type : "union", of : Array<string> }
    | { type : "intersection", of : Array<string> }
    | { type : "difference", from : string, minus : Array<string> }
    // rounding, on a solid or a Boolean: rules in order, the first whose pattern matches an edge's name gives its
    // radius (0: leave it sharp); see `ModelEdgeRule`
    | { type : "round", of : string, rules : Array<ModelEdgeRule>, shape? : FilletShape, corner? : "auto" | "ball" }
    // hollowing: the solid less its inside, `thickness` in from every face but the `open` ones (patterns over the face
    // names of `of`, as for edges), which the inside goes through; see `Model` on how the inside is built
    | { type : "shell", of : string, thickness : ModelValue, open? : Array<string> }
    // the solid grown by `distance` (shrunk when it is negative), every face moved along its normal (`Model.expandOffsets`)
    | { type : "offset", of : string, distance : ModelValue }
    // lightweighting: the solid's inside as a lattice (a TPMS sheet or struts, `wall` thick, in cubic cells of side
    // `cell`) within a skin `skin` thick (0: none), fused to it with a smooth joint of radius `blend`; the wall may be
    // graded, linearly along an axis of the solid's bounding box to `grade.to`. Meshed on a grid of side `size`
    // (default: an eighth of the cell, two thirds of the skin or a third of the thinnest wall). The skin leaves out the `open` faces
    // (patterns over the solid's face names), where the lattice runs out to the surface: a printer's resin or powder
    // drains from the voids there. The last feature, like a round
    | { type : "lattice", of : string, pattern : LatticePattern, cell : ModelValue, wall : ModelValue, skin? : ModelValue,
        blend? : ModelValue, size? : ModelValue, grade? : { axis : "x" | "y" | "z", to : ModelValue }, open? : Array<string> };

// Edges are named by the two faces they join (`Model` explains face names): "a.+z|b.tube", the two names in sorted
// order. A pattern matches a name when it does with `*` standing for any run of characters; "a.*|b.*" matches
// every edge between a's faces and b's. Edges between two operands of a Boolean are its new edges; edges between two
// faces of one primitive are its own edges.
export interface ModelEdgeRule { edges : string, radius : ModelValue }

export interface ModelDocument {
    // the version of this format (1)
    version : 1;
    // named numbers, which features use in expressions; a parameter's own expression may use other parameters. A
    // parameter may be measured on a sketch of the document (`ModelMeasure`, #323)
    parameters? : { [name : string] : ModelValue | ModelMeasure };
    // the sketches the features' profiles and the measured parameters come from, by id (#323): solved at the
    // parameters' values, their regions the profiles (docs/model.md, "Sketches")
    sketches? : { [id : string] : ModelSketch };
    features : { [id : string] : ModelFeature };
    // the feature whose solid the model is
    output : string;
    // a machine to check the model against (`Makeable.MACHINES` key, or a machine), for the verdict
    machine? : string | Machine;
    // prove every intersection of the Booleans complete (no branch or small loop missed); the verdict notes the pairs
    // of faces it cannot prove (`IntersectionCertificate`; default false)
    certify? : boolean;
}

/**
 * A leaf of a preview tree: the feature's name behind its transforms ("T/box"), its shape in its own frame, and the map
 * from that frame to the model's. `meshless`, on a leaf the GPU preview of #497 cannot draw (its display meshes know a
 * box, a cylinder, a cone and a prism; the rays draw the rest, #650): the words and the feature the tree refused it with
 * before the rays drew it, which that preview still gives.
 */
export interface ModelPreviewLeaf { name : string, shape : CanonicalShape, matrix : Affine, meshless? : { unsupported : string, feature : string } }

/**
 * A feature's solid as what a preview draws without computing it (#497): its operands, and the Boolean expression over
 * them as a structure. Or, when a preview cannot be drawn by formula, why, and the feature at fault.
 */
export type ModelPreview =
    | { leaves : Array<ModelPreviewLeaf>, form : CanonicalForm, parameters : { [name : string] : number }, unsupported? : undefined }
    | { unsupported : string, feature : string };

// What a model regenerates to: the solid, its faces' persistent names, the verdict, and what was rebuilt.
export interface ModelResult {
    result : BooleanResult;
    // for each face of `result.faces`, its persistent name
    faceNames : Array<string>;
    // for each persistent name, the face it names (in `result.faces`; no two faces share a name)
    faceIndex : { [name : string] : number };
    verdict : ModelVerdict;
    // each feature's content hash, and whether this evaluation built it (false: it came from the cache)
    features : { [id : string] : { hash : string, built : boolean } };
    parameters : { [name : string] : number };
    // for each shell in the output, its wall as asked and as measured (`Model.wall`)
    walls : Array<ModelWall>;
    // for a lattice output: its mesh (the solid it fills is `result`), and its volume against the solid's
    lattice? : ModelLattice;
    // for each switch (`choose`) the output reached: whether it chose `then`
    chosen? : { [id : string] : boolean };
    // the result's exact shell, when the result is one solid made from a shell, as it is (an extrusion, a turned
    // profile): its faces are `result.faces`, in order (#117)
    shell? : BrepShell;
    // for each sketch of the document, how it solved (#323): a partial sketch builds, and this says what it lacks
    sketches? : { [id : string] : ModelSketchReport };
}

// A lattice output: the mesh, the pattern, and how much of the solid it keeps.
// (`bodies`: the separate pieces; `voids`: the sealed cavities inside them, where resin or powder would be trapped;
// `size`: the meshing grid's step)
export interface ModelLattice { mesh : TriMesh, pattern : LatticePattern, cell : number, wall : [number, number], skin : number, volume : number, fraction : number,
                                bodies : number, voids : number, size : number }

// A shell's wall: the thickness asked, and the thinnest found on the result, between the inside faces and the
// outside faces (open ones left out), fillets counted with the faces they join.
export interface ModelWall { shell : string, thickness : number, thinnest : number }

// What the rounds of a model's rounded operands left undone, summed (see `ModelVerdict`'s fillets check).
export interface Fillets {
    failed : number, skipped : number, reduced : number,
    // the round rules that selected no edge, as `"round": "pattern"` (#79)
    unmatched? : Array<string>,
}

// A shell within a tree: the leaves of its solid and of its inside, and its open faces' names.
interface Shelled { id : string, thickness : number, outside : [number, number], inside : [number, number], open : Array<string> }

/**
 * A defect of a model's operand that makes the model visual, for a program to read (#134): which feature, what,
 * where. `fold`: a sweep whose section reaches further towards the centre of a bend of its rail than the bend's
 * radius, so that the swept shape passes through itself (`SweepFold`); `at` is in the model's coordinates (moved
 * by the transforms the sweep went through), `radius` and `reach` in the sweep's own (a transform that scales does
 * not change them). `proven` is false where the sweep is within rounding of folding: not proven free of folds.
 */
export interface ModelDefect { kind : "fold", feature : string, at : Point, radius : number, reach : number, proven : boolean }

// The sweeps in a model, and their defects (`ModelDefect`).
// (`touching`: the sweeps not proven free of passing through themselves, `ProfileSweep.build`'s `separate`)
export interface Sweeps { ids : Array<string>, defects : Array<ModelDefect>, touching? : Array<string> }

// A check of a verdict: passed or not, why, and whether its passing is proven (false: it passed as far as it was
// checked, but that is not a proof, `ModelVerdict`).
export interface ModelCheck { name : string, passed : boolean, detail : string, proven? : boolean }

// Whether a model is a buildable solid, an unproven one or a visual model, decided the same way every time from
// checks on the result, each with a plain reason. A buildable solid is a closed, outward-facing 2-manifold with
// positive volume, every requested fillet in place, and (when the document names a machine) makeable on that machine,
// each of these proven as far as the kernel can check it: its Booleans' intersections proven complete, its sweeps
// proven free of folds and of passing through themselves. A model that passes every check but one or more of them is
// not proven is `unproven`, with what is not proven as its reasons (`unproven`); a failed check makes it `visual`.
export interface ModelVerdict {
    kind : "buildable" | "unproven" | "visual";
    reasons : Array<string>;
    // the checks, each passed or not, and proven or not
    checks : Array<ModelCheck>;
    // the checks that passed without a proof, by their details (what keeps an unproven model from being buildable)
    unproven : Array<string>;
    // what makes the model visual, for a program to read (each with a failed check too): folds of sweeps
    defects : Array<ModelDefect>;
    // what is worth knowing but does not make the model visual (supports needed, the build direction, ...)
    notes : Array<string>;
    // the machine check behind the "makeable" check, when the document names a machine and the result is closed:
    // its measured wall, size, orientation and mould release, for display
    makeable? : MakeableReport;
}

// A model: a document of parameters and features, regenerated deterministically into a solid with persistent names.
//
// Design (after the history-based parametric modellers, and the naming schemes of J. Kripac, "A mechanism for
// persistently naming topological entities in history-based parametric solid models", CAD 29(2), 1997, and
// V. Capoyleas, X. Chen, C. M. Hoffmann, "Generic naming in generative, constraint-based design", CAD 28(1), 1996):
//
// * The document is plain JSON: parameters, features keyed by id, an output. Values are numbers or expressions
//   over the parameters. Nothing else goes in, so the same document always gives the same model.
// * Every feature has a content hash: its type, its values (resolved), and its inputs' hashes. A feature whose hash
//   is in the cache is not built again: change one parameter and only the features that depend on it rebuild.
// * The Booleans of a tree compile into one N-ary Boolean over its primitives (`BrepBoolean.evaluate`), whose
//   expression is the tree's, so a tree of any depth is cut once, with one set of seams.
// * Faces have persistent names, from their history rather than their position in a list: a primitive's face is
//   "<feature>.<face>" ("lid.+z", "peg.tube"), behind any transforms "<transform>/<feature>.<face>"; a fillet is
//   "round(<face>|<face>)", after the two faces it joins; a corner "corner(<face>|<face>|<face>)" (with ".<k>" for
//   each part of a setback corner). Where one face is split into pieces, they are told apart by "#1", "#2", ...
//   in an order read first from the faces' adjacency, then from area and centroid (`names`, #554). Rules select
//   edges by these names, so they keep selecting the same edges when the parameters change.
// * The verdict says whether the result is buildable or only visual, and why (`ModelVerdict`).
//
// * A shell is the solid less its inside, in the same N-ary Boolean: X && !inside(X). The inside is the CSG tree
//   offset inward (J. R. Rossignac, A. A. G. Requicha, "Offsetting operations in solid modelling", CAGD 3(2), 1986):
//   primitives offset (mitred when grown), Booleans of the offsets, each no larger than the exact erosion, so walls
//   are never thinner than asked. The result's walls are then measured for the verdict (docs/model.md, "Shells").
//
// * A round that is an operand of a further feature is a stage of its own (route A, step A4 of
//   docs/exact-booleans.md): it is evaluated first (one Boolean of its tree, rounded), its result made an exact shell
//   (`ShellBuilder.fromResult`) and the shell an operand of the next Boolean (`ShellBuilder.solid`), with its faces
//   named as the round named them ("round(box.+x|box.+y)", behind any transforms "T/round(box.+x|box.+y)"). Each
//   stage is cached by its hash like any feature, so moving a hole through a rounded part rebuilds the hole and the
//   cut, not the round.
//
// Limits: a round over a rounded operand is refused (rounding the edges a Boolean makes on a shell is step A5), and
// so is a shell of one (its offset is not built). A round as the output, moved by transforms, is still rewritten as
// the round of the moved part (`Model.liftRound`), so its single Boolean builds it.
// a record's own entry, or undefined for a key it does not have ("constructor" included); its type says so, which an
// index (typed as always there) does not
const own = <T,>( rec : { readonly [key : string] : T }, key : string ) : T | undefined => Object.prototype.hasOwnProperty.call( rec, key ) ? rec[key] : undefined;

/**
 * Why a model could not be built, and where: the feature at fault (its id, `crank1/disc` inside a component instance)
 * and its type, when the failure is a feature's. A failure from inside the kernel keeps the kernel's error as `cause`.
 */
export class ModelError extends Error {
    public readonly feature? : string;
    public readonly type? : string;
    constructor( message : string, where : { feature? : string, type? : string } = {}, cause? : unknown ) {
        super( message );
        this.name = "ModelError";
        if (where.feature != null) this.feature = where.feature;
        if (where.type != null) this.type = where.type;
        if (cause !== undefined) (this as { cause? : unknown }).cause = cause;
    }
}

/** How many documents' failed unions of outputs a model keeps (`Model.previewTrees`): a shelf or two being edited. */
const UNION_FAILURES_KEPT = 4;
// how many sketches were solved, not found in a cache (`Model.sketchSolves`)
let solves = 0;

export class Model {
    /**
     * The most operands a preview tree takes (`previewTree`): past it the tree is refused as it is walked. A GPU
     * preview needs at least four uniform vectors an operand, and WebGL 2 promises 224 (`PreviewPlans`), so a tree
     * past this bound could not be drawn anyway.
     */
    public static readonly PREVIEW_LEAVES = 64;

    private cache = new Map<string, unknown>();
    // the features of the documents whose outputs' union could not be prepared (their text with the outputs asked), the
    // last UNION_FAILURES_KEPT of them: their outputs are prepared alone at once, the union not tried again
    private unionFailures : Array<string> = [];

    // A document made ready to build: its parameters' values, its switches resolved, its sketches' profiles and its
    // offsets written out, a round as the output lifted over its transforms; and how a value and a point are read.
    // `reuse`: a preview's sketches reuse their drawing's last diagnosis (`solveSketch`), never an evaluation's.
    // `afresh`: the sketch of the most entities and constraints is solved again, as a value that changed it would be
    // (`Model.afreshOf`, Auto's trial: `previewTrees`)
    private prepared( given : ModelDocument, reuse = false, afresh = false ) {
        if (given.version !== 1) throw new Error( "Model: unknown document version " + String( given.version ) );
        if (given.features?.[given.output] == null) throw new Error( `Model: the output "${given.output}" is not a feature` );
        const solved = new Map<string, SolvedSketch>(), again = afresh ? Model.afreshOf( given.sketches ?? {} ) : null;
        const params = Model.parameters( given.parameters ?? {}, given.sketches ?? {}, solved, this.cache, reuse, again );
        const chosen : { [id : string] : boolean } = {};
        // switches first, so a branch left out is not built from its sketch (every sketch is still solved and reported)
        const sketched = Model.sketched( Model.choose( given, params, chosen ), params, solved, this.cache, reuse, again );
        const doc = Model.liftRound( Model.expandOffsets( sketched, params ) );
        const num = (v : ModelValue, what : string) : number => {
            if (typeof v == "number") { if (!isFinite( v )) throw new Error( `Model: ${what} is not finite` ); return v; }
            if (typeof v == "string") return Expr.evaluate( v, params );
            throw new Error( `Model: ${what} must be a number or an expression` );
        };
        const point = (p : ModelPoint, what : string) : Point => {
            if (!Array.isArray( p ) || p.length != 3) throw new Error( `Model: ${what} must be a point [x, y, z]` );
            return [num( p[0], what + "[0]" ), num( p[1], what + "[1]" ), num( p[2], what + "[2]" )];
        };
        if (doc.features[doc.output] == null) throw new Error( `Model: the output "${doc.output}" is not a feature` );
        return { doc, params, chosen, solved, num, point };
    }

    /**
     * The document's solid as a preview tree, without building anything (#497): the leaves in the order of the Boolean
     * that `evaluate` runs (a union's and an intersection's operands in order, a difference's `from` then its
     * cutters), each with its canonical shape and its placement (the transforms it went through, composed), and the
     * expression over them as a structure. No solid is built, no Boolean is run and no entry of the cache changes its
     * result (a sketch solved on the way is kept, as `evaluate` would keep it), so the exact result is the same with
     * and without a preview.
     *
     * A tree a GPU preview cannot decide by formula gives `unsupported`, with the reason in plain words and the
     * feature: a leaf that is not a box, a cylinder, a prism or the catalogue's cone; a round, a shell or a lattice.
     * A document that cannot be read (an unknown feature, an expression that fails) throws, as `evaluate` does.
     */
    public previewTree( given : ModelDocument, afresh = false ) : ModelPreview {
        return this.previewTrees( given, [given.output], afresh )[0] ?? { unsupported : "the document gave no preview tree", feature : given.output };
    }

    /**
     * The preview trees of several features of one document (the shelf's outputs, #650 slice 6), the document read once:
     * each as `previewTree` gives it with that feature as the output. With more than one, the document is prepared once
     * for a union of them all (every sketch solved once, every feature they reach kept), and each output is resolved
     * through its own switches (`choose` from that output); an output the preparation renamed is prepared on its own. Of
     * several outputs, one that cannot be read is said for that output alone (`unsupported`, the feature its name); with
     * one, it throws, as `previewTree` always has. When the union cannot be prepared although every output can, each
     * output is prepared alone and its tree given (each as `previewTree` gives it); the union's failure is said once in the
     * console and kept for these features, so that later requests prepare the outputs alone without trying it again.
     *
     * With `afresh` (Auto's trial, #650 slice 7e: the same document asked again and again, timed as a value that changes
     * one piece), the document's sketch of the most entities and constraints is solved again, its cache's solve not
     * looked up, as a value that changed it would solve it (with its drawing's last diagnosis); the cache is left as it
     * was, and the trees are the same.
     */
    public previewTrees( given : ModelDocument, outputs : ReadonlyArray<string>, afresh = false ) : Array<ModelPreview> {
        // (its sketches reuse the diagnosis of their drawing's last solve: a preview while a value moves, #650; the
        // evaluation of the same values diagnoses afresh)
        let union = "outputs";
        while (own( given.features, union ) != null) union += "_";
        let merged : ReturnType<Model["prepared"]> | null = null;
        // (the key is the features' text, built only once a union has failed: on the pottery it takes about 2 ms, #371)
        const failureKey = outputs.length > 1 && this.unionFailures.length > 0 ? JSON.stringify( [given.features, outputs] ) : null;
        const aloneEach = () : Array<ModelPreview> => outputs.map( o => {
            try { return this.previewTrees( given, [o], afresh )[0] ?? { unsupported : "the document gave no preview tree", feature : o }; }
            catch (e) { return { unsupported : e instanceof Error ? e.message : String( e ), feature : o }; }
        } );
        if (failureKey != null && this.unionFailures.includes( failureKey )) return aloneEach();
        if (outputs.length > 1) {
            try {
                merged = this.prepared( { ...given, features : { ...given.features, [union] : { type : "union", of : [...outputs] } }, output : union }, true, afresh );
            } catch (err) {
                // (one output that cannot be prepared spoils the union: each is then prepared alone, and the one that
                // fails is said for itself; when every output is prepared alone, their trees are right and are given,
                // and the union's own failure is said once in the console, not hidden, and kept for these features)
                const alone = aloneEach();
                if (alone.every( t => t.unsupported == null )) {
                    console.warn( `previewTrees: the outputs' union could not be prepared (${err instanceof Error ? err.message : String( err )}); each output is prepared alone` );
                    this.unionFailures = [...this.unionFailures, failureKey ?? JSON.stringify( [given.features, outputs] )].slice( -UNION_FAILURES_KEPT );
                }
                return alone;
            }
        }
        let { doc, params, num, point } = merged ?? this.prepared( { ...given, output : outputs[0] ?? given.output }, true, afresh );
        let features = doc.features;
        // the feature an output stands for once its switches are resolved, read in the merged preparation when it holds it
        const resolved = ( asked : string ) : string => {
            if (merged == null) return doc.output;
            const to = Model.choose( { ...given, output : asked }, merged.params ).output;
            if (own( merged.doc.features, to ) != null) { ({ doc, params, num, point } = merged); features = doc.features; return to; }
            ({ doc, params, num, point } = this.prepared( { ...given, output : asked }, true, afresh ));
            features = doc.features;
            return doc.output;
        };
        let leaves : Array<ModelPreviewLeaf> = [], names = new Set<string>();
        class Unsupported extends Error { constructor( public reason : string, public feature : string ) { super( reason ); } }
        const positive = (x : number, what : string) => { if (!(x > 0)) throw new Error( `Model: ${what} must be positive` ); return x; };
        // a feature's form; what refuses it is reported as `evaluate` reports it (`Model.failure`)
        const walk = (id : string, matrix : Affine, seen : Array<string>) : CanonicalForm => {
            const f = own( features, id );
            if (f == null) throw new Error( `Model: unknown feature "${id}"` );
            if (seen.includes( id )) throw new Error( `Model: feature "${id}" depends on itself` );
            try {
                return form( id, f, matrix, seen );
            } catch (e) {
                if (e instanceof Unsupported) throw e;
                throw Model.failure( e, { feature : id, type : f.type } );
            }
        };
        const form = (id : string, f : ModelFeature, matrix : Affine, seen : Array<string>) : CanonicalForm => {
            // (each leaf gets its own copy of the placement, so that a caller who changes one changes no other leaf and no
            // later preview; and the operands are counted as they come, so that a graph that reuses a subgraph many
            // times is refused before its expansion grows, not after)
            // (a leaf of a kind the GPU preview of #497 has no display mesh for keeps the words it was refused with before the
            // rays drew it, `meshless`; `placed` is its own frame's map when it is not the feature's: an extrusion on its plane)
            const leaf = (shape : CanonicalShape, meshless? : string, placed : Affine = matrix) : number => {
                if (leaves.length >= Model.PREVIEW_LEAVES) throw new Unsupported( `the part has more than ${String( Model.PREVIEW_LEAVES )} operands, too many for a preview on the GPU`, id );
                return leaves.push( { name : id, shape : shape, matrix : Canonical.affine( placed ), ...(meshless != null ? { meshless : { unsupported : meshless, feature : id } } : {}) } ) - 1;
            };
            // a solid of revolution from its generatrix's pieces in the (r, z) half-plane; a curve of degree above 3 has
            // no formula
            const revolution = (pieces : Array<{ curve : NurbsCurveData, name : string }>, meshless : string) : number => {
                if (pieces.some( q => q.curve.degree > 3 )) throw new Unsupported( meshless, id );
                return leaf( { kind : "revolution", pieces : pieces.map( q => ({ curve : q.curve, name : q.name }) ) }, meshless );
            };
            switch (f.type) {
                case "box": {
                    const a = Canonical.triple( point( f.min, "min" ) ), b = Canonical.triple( point( f.max, "max" ) );
                    if (!(b[0] > a[0] && b[1] > a[1] && b[2] > a[2])) throw new Error( "Model: a box's max must exceed its min on every axis" );
                    // (its divisions are read as `evaluate` reads them, so an expression that fails refuses the preview too)
                    if (f.divs != null) num( f.divs, "divs" );
                    return leaf( { kind : "box", min : a, max : b } );
                }
                case "cylinder": {
                    const a = Canonical.triple( point( f.from, "from" ) ), b = Canonical.triple( point( f.to, "to" ) );
                    if (Vec.dist( a, b ) == 0) throw new Error( "Model: a cylinder's ends must differ" );
                    if (f.divs != null) { num( f.divs[0], "divs" ); num( f.divs[1], "divs" ); }
                    return leaf( { kind : "cylinder", from : a, to : b, radius : positive( num( f.radius, "radius" ), "a cylinder's radius" ) } );
                }
                case "prism": {
                    // the outline as `evaluate` reads it, and refused as `evaluate` refuses it, by the same functions
                    // (`Model.prism`, then the extrusion's own reading of the profile): corners too flat or too sharp
                    // to round, rounded corners that overlap along a side, an outline that encloses no area. A
                    // formula is never given numbers the exact part would not be built from.
                    const prism = Model.prism( f, num );
                    Extrusion.loops( prism.profile );
                    return leaf( { kind : "prism", outline : prism.outline, height : prism.height } );
                }
                case "primitive": {
                    if (f.shape != "cone") {
                        // any other primitive by how the catalogue declares it is made (#650, slice 3): a prism of a
                        // profile, a polyhedron, a box, read with no face built (`Catalog.describe`, which reads and refuses
                        // the values as `build` does); a primitive made otherwise has no formula
                        const words = `the primitive "${f.shape}" has no formula for a preview yet`;
                        const o = Catalog.describe( f.shape, Model.primitiveValues( f.values, num ) );
                        if (o == null) throw new Unsupported( words, id );
                        if (o.kind == "revolve") return revolution( o.pieces, words );
                        if (o.kind == "prism") return leaf( { kind : "extrusion", pieces : o.pieces, z0 : 0, z1 : o.height, caps : o.caps }, words );
                        if (o.kind == "polyhedron") return leaf( { kind : "polyhedron", faces : o.polygons.map( q => ({ points : q.points.map( Canonical.triple ), name : q.name }) ) }, words );
                        return leaf( { kind : "box", min : Canonical.triple( o.min ), max : Canonical.triple( o.max ) }, words );
                    }
                    // the cone's values as the catalogue reads them: a value left out takes its default, one out of range is refused
                    const v = Catalog.values( "cone", Model.primitiveValues( f.values, num ) );
                    const value = (name : string) : number => {
                        const x = own( v, name );
                        if (x == null) throw new Error( `Catalog: "cone" has no parameter "${name}"` );
                        return x;
                    };
                    return leaf( { kind : "cone", radius : value( "radius" ), top : value( "top radius" ), height : value( "height" ) } );
                }
                case "transform": {
                    const M = Canonical.affine( Model.matrix( f, num, point ) );
                    // (leaves are named as `evaluate` names them: the outermost transform first)
                    const before = leaves.length, inner = walk( f.of, Canonical.compose( matrix, M ), seen.concat( id ) );
                    leaves.forEach( (l, k) => { if (k >= before) l.name = id + "/" + l.name; } );
                    return inner;
                }
                case "union": case "intersection": case "difference": {
                    const ids = f.type == "difference" ? [f.from].concat( f.minus ) : f.of;
                    if (ids.length == 0) throw new Error( `Model: "${id}" has no operands` );
                    return { op : f.type, of : ids.map( k => walk( k, matrix, seen.concat( id ) ) ) };
                }
                case "extrude": {
                    // the profile's region (its outer path and holes, read and refused as `Extrusion.solid` reads them), swept
                    // straight between its two heights and placed on its plane (#650, slice 3); a twist or a tapered top
                    // has no formula
                    const words = `a ${f.type} has no formula for a preview yet`;
                    const h = num( f.height, "height" ), z = f.z == null ? 0 : num( f.z, "z" );
                    if ((f.twist != null && num( f.twist, "twist" ) != 0) || (f.scaleTop != null && num( f.scaleTop, "scaleTop" ) != 1)) throw new Unsupported( words, id );
                    if (!(h > 0) || !isFinite( h )) throw new Error( "Extrusion: the height is a positive number" );
                    if (!isFinite( z )) throw new Error( "Extrusion: z is a number" );
                    const pieces = Extrusion.loops( Model.spec( f.profile ) ).flatMap( l => l.pieces.map( q => ({ curve : q.curve, name : q.name }) ) );
                    if (pieces.some( q => q.curve.degree > 3 )) throw new Unsupported( words, id );
                    const placed = f.plane == null ? matrix : Canonical.compose( matrix, Canonical.affine( Model.matrix( { type : "transform", of : "", frame : f.plane }, num, point ) ) );
                    return leaf( { kind : "extrusion", pieces : pieces, z0 : z, z1 : z + h }, words, placed );
                }
                case "lathe": {
                    // the profile's generatrix as `Lathe.solid` turns it, read and refused by the same function (#650,
                    // slice 3); a part turn has no formula
                    const degrees = f.degrees == null ? 360 : num( f.degrees, "degrees" );
                    if (degrees != 360) throw new Unsupported( "a part turn has no formula for a preview yet", id );
                    const o = Model.originOf( Model.spec( f.profile ), degrees );
                    if (o.kind != "revolve") throw new Error( "Model: a lathe's origin is a revolution" );
                    return revolution( o.pieces, `a ${f.type} has no formula for a preview yet` );
                }
                case "revolve":
                    // the loft of circles is a surface of revolution: its meridian, between its caps' radii (#650, slice 3)
                    return revolution( Model.revolvePieces( f, num ), `a ${f.type} has no formula for a preview yet` );
                case "pipe": {
                    // the rail `evaluate` sweeps its circle along, read and refused as `evaluate` reads it, and the radius: the
                    // ideal pipe (the disks square to the rail), which the built pipe's swept surface fits (#650, slice 3)
                    if (f.through.length < 2) throw new Error( "Model: a pipe runs through two points or more" );
                    const pts = f.through.map( (p, k) => point( p, "through[" + String( k ) + "]" ) );
                    const r = positive( num( f.radius, "radius" ), "a pipe's radius" );
                    if (f.divs != null) { num( f.divs[0], "divs" ); num( f.divs[1], "divs" ); }
                    return leaf( { kind : "tube", rail : Model.rail( pts ), radius : r }, `a ${f.type} has no formula for a preview yet` );
                }
                case "round": case "shell": case "lattice":
                    throw new Unsupported( `a ${f.type} is not drawn by a preview: it waits for the exact part`, id );
                default:
                    throw new Unsupported( `a ${f.type} has no formula for a preview yet`, id );
            }
        };
        return outputs.map( ( asked ) : ModelPreview => {
            leaves = []; names = new Set<string>();
            try {
                const output = resolved( asked );
                const whole = walk( output, Canonical.IDENTITY, [] );
                for (const l of leaves) {
                    if (names.has( l.name )) throw new Error( `Model: "${l.name}" is used twice in "${output}"; place a copy with a transform` );
                    names.add( l.name );
                }
                return { leaves : leaves, form : whole, parameters : { ...params } };
            } catch (e) {
                if (e instanceof Unsupported) return { unsupported : e.reason, feature : e.feature };
                // (of several outputs, one that cannot be read is said for that output alone)
                if (outputs.length > 1) return { unsupported : e instanceof Error ? e.message : String( e ), feature : asked };
                throw e;
            }
        } );
    }

    // Regenerates a document. The model keeps what it built, so evaluating an edited document rebuilds only what
    // the edit changed.
    public evaluate( given : ModelDocument ) : ModelResult {
        const { doc, params, chosen, solved, num, point } = this.prepared( given );
        const features = doc.features;

        // hashes, depth first, with cycles caught
        const hashes = new Map<string, string>(), visiting = new Set<string>();
        const hashOf = (id : string) : string => {
            const known = hashes.get( id );
            if (known != null) return known;
            const f = features[id];
            if (f == null) throw new Error( `Model: unknown feature "${id}"` );
            if (visiting.has( id )) throw new Error( `Model: feature "${id}" depends on itself` );
            visiting.add( id );
            let resolved : unknown, inputs : Array<string>;
            try {
                resolved = Model.resolve( f, num, point );
                inputs = Model.inputs( f ).map( hashOf );
            } catch (e) {
                // a feature's own values or inputs at fault: the error names it (an input's own error names the input)
                if (e instanceof ModelError && e.feature != null) throw e;
                throw new ModelError( e instanceof Error ? e.message : String( e ), { feature : id, type : f.type }, e instanceof Error ? (e as { cause? : unknown }).cause : undefined );
            }
            visiting.delete( id );
            const h = Model.hash( Model.canonical( { type : f.type, values : resolved, inputs : inputs } ) );
            hashes.set( id, h );
            return h;
        };
        hashOf( doc.output );

        const built = new Set<string>();
        // A failure is cached too (the same content fails the same way), and one from inside the kernel is reported
        // as the failure of the feature being built, with the kernel's error as its cause.
        const cached = <T>( stage : string, id : string, make : () => T ) : T => {
            const key = stage + ":" + id + ":" + (hashes.get( id ) as string);
            if (this.cache.has( key )) {
                const v = this.cache.get( key );
                if (v instanceof ModelFailure) throw v.error;
                return v as T;
            }
            let v : T;
            try {
                v = make();
            } catch (e) {
                const error = Model.failure( e, { feature : id, type : features[id]?.type } );
                this.cache.set( key, new ModelFailure( error ) );
                built.add( id );
                throw error;
            }
            this.cache.set( key, v );
            built.add( id );
            return v;
        };

        // a feature's solids: its primitives (each with its path of transforms) and the Boolean expression over them
        // (`shells`: each shell in it, by the leaves of its outside and of its inside, for the wall check)
        // (a leaf with a `path` is a rounded operand made a shell: its faces carry their persistent names, which the
        // path of transforms it went through goes before; `fillets`: what the rounds inside the tree left undone)
        type Leaf = { name : string, solid : BrepSolid, path? : string };
        type Tree = { leaves : Array<Leaf>, expr : (inside : Array<boolean>) => boolean, shells : Array<Shelled>, fillets? : Fillets, sweeps? : Sweeps };
        const nameOf = (l : Leaf, fi : number) => (l.path != null ? l.path : l.name + ".") + Model.faceName( l.solid.faces[fi], fi );
        const combine = (id : string, type : "union" | "intersection" | "difference", parts : Array<Tree>) : Tree => {
            const leaves = ([] as Tree["leaves"]).concat( ...parts.map( p => p.leaves ) );
            const offsets : Array<number> = [];
            let n = 0;
            for (const p of parts) { offsets.push( n ); n += p.leaves.length; }
            const sub = (k : number, x : Array<boolean>) => parts[k].expr( x.slice( offsets[k], offsets[k] + parts[k].leaves.length ) );
            const expr = type == "union" ? (x : Array<boolean>) => parts.some( (_, k) => sub( k, x ) )
                : type == "intersection" ? (x : Array<boolean>) => parts.every( (_, k) => sub( k, x ) )
                : (x : Array<boolean>) => sub( 0, x ) && !parts.slice( 1 ).some( (_, k) => sub( k + 1, x ) );
            const names = new Set<string>();
            for (const l of leaves) {
                if (names.has( l.name )) throw new Error( `Model: "${l.name}" is used twice in "${id}"; place a copy with a transform` );
                names.add( l.name );
            }
            const shells = ([] as Array<Shelled>).concat( ...parts.map( (p, k) => p.shells.map( s => Model.shift( s, offsets[k] ) ) ) );
            return { leaves : leaves, expr : expr, shells : shells, fillets : Model.addFillets( parts.map( p => p.fillets ) ), sweeps : Model.addSweeps( parts.map( p => p.sweeps ) ) };
        };
        const EMPTY : Tree = { leaves : [], expr : () => false, shells : [] };

        // A feature's solids offset by d (d > 0: in, an erosion; d < 0: out, a dilation), the faces whose names
        // (`path` + leaf + face) match `open` the other way. Erosions come out no larger than the exact ones, and
        // dilations no smaller, so an inside built from them leaves walls at least d thick (see `Model`).
        const offset = (id : string, d : number, path : string, open : Array<RegExp>) : Tree => {
            const f = features[id];
            switch (f.type) {
                case "primitive": throw new Error( `Model: a shell cannot yet offset the primitive "${id}"` );
                case "extrude": case "prism": throw new Error( `Model: a shell cannot yet offset the extrusion "${id}"` );
                case "lathe": throw new Error( `Model: a shell cannot yet offset the revolved profile "${id}"` );
                case "sweep": throw new Error( `Model: a shell cannot yet offset the swept profile "${id}"` );
                case "box": case "cylinder": case "pipe": case "revolve": {
                    const leaf = path + id;
                    const by = (face : string) => open.some( re => re.test( leaf + "." + face ) ) ? -d : d;
                    const s = Model.offsetPrimitive( f, by, num, point, id );
                    return s == null ? EMPTY : { leaves : [{ name : id, solid : s }], expr : (x : Array<boolean>) => x[0], shells : [] };
                }
                case "transform": {
                    const M = Model.matrix( f, num, point );
                    const s = Model.similarity( M );
                    if (s == null) throw new Error( `Model: a shell can only go through a rigid or uniformly scaled transform, not "${id}"` );
                    const t = offset( f.of, d / s, path + id + "/", open );
                    return { leaves : t.leaves.map( l => ({ name : id + "/" + l.name, solid : Model.transform( l.solid, M ) }) ), expr : t.expr, shells : [] };
                }
                case "union": {
                    // a dilation of a union is the union of the dilations; an erosion contains the union of the
                    // erosions (equal away from the seams, larger at concave seams), which is taken
                    const parts = f.of.map( k => offset( k, d, path, open ) ).filter( p => p.leaves.length > 0 );
                    return parts.length == 0 ? EMPTY : combine( id, "union", parts );
                }
                case "intersection": {
                    // the other way about: erosions exact, the dilation within the intersection of the dilations
                    const parts = f.of.map( k => offset( k, d, path, open ) );
                    return parts.some( p => p.leaves.length == 0 ) ? EMPTY : combine( id, "intersection", parts );
                }
                case "difference": {
                    // A - B offset in is (A in) - (B out); offset out, it lies within (A out) - (B in)
                    const from = offset( f.from, d, path, open );
                    if (from.leaves.length == 0) return EMPTY;
                    const minus = f.minus.map( k => offset( k, -d, path, open ) ).filter( p => p.leaves.length > 0 );
                    return combine( id, "difference", [from].concat( minus ) );
                }
                case "shell": throw new Error( `Model: a shell cannot be shelled again ("${id}")` );
                case "round": throw new Error( `Model: a shell cannot yet offset the rounded "${id}"` );
                case "lattice": throw new Error( `Model: the lattice "${id}" can only be the last feature (an operand of nothing)` );
            }
            throw new Error( `Model: unknown feature type "${(f as { type : string }).type}" in "${id}"` );
        };
        const tree = (id : string) : Tree => cached( "tree", id, () => {
            const f = features[id];
            switch (f.type) {
                case "sweep": {
                    // a sweep that folds is built as it is, and said (the model is then visual)
                    const o = Model.sweepOptions( f, num, point ), b = ProfileSweep.build( Model.spec( f.profile ), o.rail, o.options );
                    const defects = b.folds.map( x => ({ kind : "fold" as const, feature : id, at : x.at, radius : x.radius, reach : x.reach, proven : x.proven }) );
                    return { leaves : [{ name : id, solid : b.solid }], expr : (x : Array<boolean>) => x[0], shells : [], sweeps : { ids : [id], defects : defects, touching : b.separate ? [] : [id] } };
                }
                case "box": case "cylinder": case "pipe": case "revolve": case "primitive": case "extrude": case "lathe": case "prism":
                    return { leaves : [{ name : id, solid : Model.primitive( f, num, point ) }], expr : (x : Array<boolean>) => x[0], shells : [] };
                case "transform": {
                    const t = tree( f.of );
                    const M = Model.matrix( f, num, point );
                    return { leaves : t.leaves.map( l => ({ name : id + "/" + l.name, solid : Model.transform( l.solid, M ), path : l.path != null ? id + "/" + l.path : undefined }) ),
                             expr : t.expr, shells : t.shells.map( s => ({ ...s, open : s.open.map( n => id + "/" + n ) }) ), fillets : t.fillets,
                             sweeps : t.sweeps == null ? undefined : { ids : t.sweeps.ids, touching : t.sweeps.touching, defects : t.sweeps.defects.map( d => ({ ...d, at : [0, 1, 2].map( i => M[i][0] * d.at[0] + M[i][1] * d.at[1] + M[i][2] * d.at[2] + M[i][3] ) }) ) } };
                }
                case "union": case "intersection": case "difference": {
                    const ids = f.type == "difference" ? [f.from].concat( f.minus ) : f.of;
                    if (ids.length == 0) throw new Error( `Model: "${id}" has no operands` );
                    return combine( id, f.type, ids.map( tree ) );
                }
                case "shell": {
                    // the solid less its inside, in the one Boolean: X && !inside(X)
                    const t = tree( f.of );
                    const th = num( f.thickness, `"${id}" thickness` );
                    if (!(th > 0)) throw new Error( `Model: the shell "${id}" needs a positive thickness` );
                    const open = (f.open ?? []).map( Model.pattern );
                    const faces = t.leaves.flatMap( l => l.solid.faces.map( (_, k) => nameOf( l, k ) ) );
                    (f.open ?? []).forEach( (g, k) => {
                        if (!faces.some( n => open[k].test( n ) )) throw new Error( `Model: the shell "${id}" opens "${g}", which names no face of "${f.of}"` );
                    } );
                    const inside = offset( f.of, th, "", open );
                    const n = t.leaves.length;
                    const leaves = t.leaves.concat( inside.leaves.map( l => ({ name : id + "~" + l.name, solid : l.solid }) ) );
                    return {
                        leaves : leaves,
                        expr : (x : Array<boolean>) => t.expr( x.slice( 0, n ) ) && !inside.expr( x.slice( n ) ),
                        shells : t.shells.concat( [{ id : id, thickness : th, outside : [0, n], inside : [n, leaves.length], open : faces.filter( nm => open.some( re => re.test( nm ) ) ) }] ),
                        fillets : t.fillets, sweeps : t.sweeps,
                    };
                }
                case "round": {
                    // a rounded operand is evaluated first, as a stage of its own (cached like any), and its exact shell
                    // is the operand: its faces trimmed by their loops, named as the round named them
                    const b = build( id );
                    const shell = ShellBuilder.fromResult( b.result );
                    const s = ShellBuilder.solid( shell, b.result.mesh );
                    s.faces.forEach( (fc, k) => { fc.name = b.names[shell.faces[k].source]; } );
                    const rep = b.result.report;
                    const own : Fillets = { failed : rep.filletsFailed, skipped : rep.filletsSkipped, reduced : rep.filletsReduced ?? 0 };
                    return { leaves : [{ name : id, solid : s, path : "" }], expr : (x : Array<boolean>) => x[0], shells : [], fillets : Model.addFillets( [b.fillets, own] ), sweeps : b.sweeps };
                }
                case "lattice": throw new Error( `Model: the lattice "${id}" can only be the last feature (an operand of nothing)` );
            }
            throw new Error( `Model: unknown feature type "${(f as { type : string }).type}" in "${id}"` );
        } );

        // a feature's solid: one Boolean of its tree, rounded if it is a round
        const build = (solidId : string) : { result : BooleanResult, names : Array<string>, walls : Array<ModelWall>, fillets? : Fillets, sweeps? : Sweeps, shell? : BrepShell, operands : number } =>
            cached( doc.certify === true ? "solid+certify" : "solid", solidId, () => {
            const out = features[solidId];
            const round = out.type == "round" ? out : null;
            const t = tree( round != null ? round.of : solidId );
            const leafName = (si : number, fi : number) => nameOf( t.leaves[si], fi );

            let options : BooleanOptions = { certify : doc.certify === true };
            const rules : Array<{ edges : string, re : RegExp, radius : number, hits : number }> = [];
            if (round != null) {
                rules.push( ...round.rules.map( r => ({ edges : r.edges, re : Model.pattern( r.edges ), radius : num( r.radius, `"${solidId}" radius` ), hits : 0 }) ) );
                // an edge "a|b" (its faces' names sorted) matches a pattern either way round: "b.*x|b.*y" is an x face
                // and a y face, whichever sorts first (#79); every rule that matches counts the edge, the first rounds it
                const radius = (name : string) => {
                    const bar = name.indexOf( "|" ), other = bar < 0 ? name : name.slice( bar + 1 ) + "|" + name.slice( 0, bar );
                    let r : (typeof rules)[number] | undefined;
                    for (const x of rules) if (x.re.test( name ) || x.re.test( other )) { x.hits++; r ??= x; }
                    return r != null ? r.radius : 0;
                };
                // (rounding the edges of a rounded operand, or the new edges on it, is step A5 of docs/exact-booleans.md)
                if (t.leaves.some( l => l.solid.edges != null )) throw new Error( `Model: the round "${solidId}" is over a rounded operand, which cannot be rounded again yet` );
                const edges : Array<{ solid : number, faces : [number, number], radius : number }> = [];
                t.leaves.forEach( (l, si) => BrepEdges.all( l.solid ).forEach( e => {
                    const r = radius( Model.edgeName( leafName( si, e.faces[0] ), leafName( si, e.faces[1] ) ) );
                    if (r > 0) edges.push( { solid : si, faces : e.faces, radius : r } );
                } ) );
                options = { ...options,
                    fillet : (c : { solids : [number, number], faces : [number, number] }) => radius( Model.edgeName( leafName( c.solids[0], c.faces[0] ), leafName( c.solids[1], c.faces[1] ) ) ),
                    edges : edges, filletShape : round.shape, filletCorner : round.corner,
                };
            }
            let r = BrepBoolean.evaluate( t.leaves.map( l => l.solid ), t.expr, options );
            // one solid made from a shell, as it is (no other operand, nothing rounded, each face whole): the shell is
            // the result's exact boundary, so its volume is the exact one (on the faces, not the mesh's chords) and it
            // meshes for export as it is, without fitting a shell back to the result (#117)
            let shell : BrepShell | undefined;
            const source = t.leaves.length == 1 && round == null ? ShellBuilder.sourceOf( t.leaves[0].solid ) : undefined;
            if (source != null && r.faces.length == source.faces.length && r.faces.every( (f, k) => f.solid == 0 && f.face == k )
                && source.faces.every( (f, k) => f.source == k )) {
                shell = source;
                r = { ...r, report : { ...r.report, volume : source.volume ?? ShellBuilder.volume( source ) } };
            }
            // a rule that selected no edge, of the operands or new, is said (a pattern written the wrong way round, or
            // naming a face that is not there, would otherwise round nothing in silence)
            const unmatched = round == null ? [] : rules.filter( x => x.hits == 0 ).map( x => `"${solidId}": "${x.edges}"` );
            const fillets = unmatched.length == 0 ? t.fillets : Model.addFillets( [t.fillets, { failed : 0, skipped : 0, reduced : 0, unmatched : unmatched }] );
            return { result : r, names : Model.names( r, leafName, (si, fi) => t.leaves[si].solid.faces[fi].half === true ), walls : t.shells.map( s => Model.wall( r, s, leafName ) ), fillets : fillets, sweeps : t.sweeps, shell : shell, operands : t.leaves.length };
        } );

        // the output: a Boolean of its tree, rounded if it is a round
        const lat = features[doc.output].type == "lattice" ? features[doc.output] as Extract<ModelFeature, { type : "lattice" }> : null;
        const solidId = lat != null ? lat.of : doc.output;
        const out = features[solidId];
        if (out.type == "lattice") throw new Error( `Model: the lattice "${doc.output}" fills "${solidId}", another lattice` );
        const solid = build( solidId );

        const lattice = lat == null ? undefined : cached( "lattice", doc.output, () => Model.lattice( doc.output, lat, solid.result, solid.names, num ) );
        const verdict = Model.verdict( solid.result, doc.machine, solid.walls, lattice, solid.fillets, solid.sweeps, solid.operands );
        const faceIndex : { [name : string] : number } = {};
        solid.names.forEach( (n, k) => { faceIndex[n] = k; } );
        const report : ModelResult["features"] = {};
        for (const [id, h] of hashes) report[id] = { hash : h, built : built.has( id ) };
        // built from entries, so an id such as "__proto__" stays an entry of its own
        const sketches : { [id : string] : ModelSketchReport } = Object.fromEntries( [...solved].map( ([id, sk]) => [id, Sketches.report( sk )] ) );
        return { result : solid.result, faceNames : solid.names, faceIndex : faceIndex, verdict : verdict, features : report, parameters : params, walls : solid.walls, lattice : lattice, shell : solid.shell,
            ...(Object.keys( chosen ).length ? { chosen : chosen } : {}), ...(solved.size > 0 ? { sketches : sketches } : {}) };
    }

    /**
     * A document with its switches (`choose` features) resolved at the parameters' values: each reference to a switch
     * becomes the feature it chooses, and nothing (a switch with no feature on the side chosen) drops out of a union
     * and out of a difference's cutters; a union left with one solid, and a difference left with no cutter, are that
     * solid. A transform, round, shell or lattice of nothing, a difference from nothing and an intersection with
     * nothing are nothing; an output that is nothing is refused ("switched off"). `chosen` gets each switch reached:
     * true for `then`. A document without switches is returned as it is.
     */
    public static choose( doc : ModelDocument, params : { [name : string] : number }, chosen : { [id : string] : boolean } = {} ) : ModelDocument {
        const features = doc.features;
        if (!Object.values( features ).some( f => f.type == "choose" )) return doc;
        const out : { [id : string] : ModelFeature } = {};
        // the feature an id stands for once switches are resolved (itself, another, or null: nothing)
        const memo = new Map<string, string | null>(), visiting = new Set<string>();
        const at = ( id : string ) : string | null => {
            if (memo.has( id )) return memo.get( id )!;
            const f = features[id];
            if (f == null) throw new Error( `Model: unknown feature "${id}"` );
            if (visiting.has( id )) throw new Error( `Model: feature "${id}" depends on itself` );
            visiting.add( id );
            let r : string | null = id;
            switch (f.type) {
                case "choose": {
                    let on : boolean;
                    try {
                        on = (typeof f.when == "number" ? f.when : Expr.evaluate( f.when, params )) != 0;
                    } catch (e) { throw new ModelError( e instanceof Error ? e.message : String( e ), { feature : id, type : f.type } ); }
                    chosen[id] = on;
                    const next = on ? f.then : f.else;
                    r = next == null ? null : at( next );
                    break;
                }
                case "transform": case "round": case "shell": case "lattice": case "offset": {
                    const of = at( f.of );
                    if (of == null) r = null; else out[id] = { ...f, of : of };
                    break;
                }
                case "union": {
                    const of = f.of.map( at ).filter( (x) : x is string => x != null );
                    if (of.length == 0) r = null; else if (of.length == 1) r = of[0]; else out[id] = { ...f, of : of };
                    break;
                }
                case "intersection": {
                    const of = f.of.map( at );
                    if (of.some( x => x == null )) r = null; else out[id] = { ...f, of : of as Array<string> };
                    break;
                }
                case "difference": {
                    const from = at( f.from ), minus = f.minus.map( at ).filter( (x) : x is string => x != null );
                    if (from == null) r = null; else if (minus.length == 0) r = from; else out[id] = { ...f, from : from, minus : minus };
                    break;
                }
                default: out[id] = f;
            }
            visiting.delete( id );
            memo.set( id, r );
            return r;
        };
        const output = at( doc.output );
        if (output == null) throw new ModelError( `Model: the output "${doc.output}" is switched off: nothing is left of it`, { feature : doc.output, type : features[doc.output].type } );
        return { ...doc, features : out, output : output };
    }

    /**
     * A document with each "offset" feature written out as the features that build it (#150, ask 3): the solid grown by
     * d (shrunk when d is negative), every face moved d along its outward normal, after Rossignac and Requicha
     * ("Offsetting operations in solid modelling", Computer Aided Geometric Design 3(2), 1986).
     *
     * * A box grown is the box larger by d on every side with all its edges rounded by d: its planes moved out,
     *   cylinders of radius d along its edges and spheres at its corners, the exact offset. Shrunk, the smaller box.
     * * A cylinder grown is the cylinder of radius r + d and d longer at each end, its rims rounded by d (tori), the exact
     *   offset. Shrunk, the cylinder of radius r - |d|, |d| shorter at each end.
     * * An extrusion offsets its profile in its plane (`ProfileOffset`) and its height by d at each end, its twist
     *   scaled to keep its pitch. Straight, that is the exact offset when shrunk, and when grown away from the rims of
     *   its caps, which stay sharp (the exact offset rounds them by d; the sharp rim contains it). Twisted, its sides are
     *   screw surfaces, whose offsets are screw surfaces of the same pitch: the section is the offset surface's section
     *   in the base plane (`ProfileOffset.region` with the twist rate), within 1e-4.
     * * A rigid or uniformly scaled transform carries the offset (scaled back by the scale).
     * * A union grown is the union of the parts grown (exact); shrunk, the union of the parts shrunk, which can be
     *   smaller than the exact offset where parts meet. An intersection shrunk is the intersection of the parts shrunk
     *   (exact); grown, the intersection of the parts grown, which can be larger. A difference A - B offset by d is
     *   (A offset by d) - (B offset by -d): exact when shrunk, larger than the exact offset when grown, at most where
     *   the cut meets A's faces.
     *
     * Other features (catalogue primitives, revolves, pipes, rounds, shells, lattices) are refused for now, and so is
     * an offset of an offset the other way. The new features take the offset's id followed by "~" and a number.
     */
    public static expandOffsets( doc : ModelDocument, params : { [name : string] : number } ) : ModelDocument {
        if (!Object.values( doc.features ).some( f => f.type == "offset" )) return doc;
        const features : { [id : string] : ModelFeature } = { ...doc.features };
        const num = (v : ModelValue, what : string) : number => {
            const x = typeof v == "number" ? v : typeof v == "string" ? Expr.evaluate( v, params ) : NaN;
            if (!isFinite( x )) throw new Error( `Model: ${what} must be a finite number or an expression` );
            return x;
        };
        const point = (p : ModelPoint, what : string) : Point => [num( p[0], what ), num( p[1], what ), num( p[2], what )];
        const P = (p : Point) : ModelPoint => [p[0], p[1], p[2]];
        let count = 0;
        const fresh = (owner : string) : string => { let n : string; do { n = owner + "~" + (++count); } while (features[n] != null); return n; };
        const add = (owner : string, f : ModelFeature) : string => { const n = fresh( owner ); features[n] = f; return n; };
        // the feature `id` offset by d, as the id of a new feature, or null when nothing is left of it
        const grow = (id : string, d : number, owner : string) : string | null => {
            // (an offset met again keeps its own definition, whether or not it is written out yet)
            const f = doc.features[id]?.type == "offset" ? doc.features[id] : features[id];
            if (f == null) throw new ModelError( `Model: unknown feature "${id}"`, { feature : owner, type : "offset" } );
            if (d == 0) return id;
            switch (f.type) {
                case "box": {
                    const a = point( f.min, `"${id}" min` ), b = point( f.max, `"${id}" max` );
                    const lo = a.map( x => x - d ), hi = b.map( x => x + d );
                    if ([0, 1, 2].some( k => !(hi[k] > lo[k]) )) return null;
                    const box = add( owner, { type : "box", min : P( lo ), max : P( hi ), ...(f.divs != null ? { divs : f.divs } : {}) } );
                    return d > 0 ? add( owner, { type : "round", of : box, rules : [{ edges : "*", radius : d }], corner : "ball" } ) : box;
                }
                case "cylinder": {
                    const a = point( f.from, `"${id}" from` ), b = point( f.to, `"${id}" to` ), r = num( f.radius, `"${id}" radius` ) + d;
                    const len = Vec.dist( a, b ), u = Vec.mul( 1 / len, Vec.sub( b, a ) );
                    if (!(r > 0) || !(len + 2 * d > 0)) return null;
                    const cyl = add( owner, { type : "cylinder", from : P( Vec.sub( a, Vec.mul( d, u ) ) ), to : P( Vec.add( b, Vec.mul( d, u ) ) ), radius : r, ...(f.divs != null ? { divs : f.divs } : {}) } );
                    return d > 0 ? add( owner, { type : "round", of : cyl, rules : [{ edges : "*", radius : d }] } ) : cyl;
                }
                case "extrude": {
                    if (f.scaleTop != null && num( f.scaleTop, `"${id}" scaleTop` ) != 1)
                        throw new ModelError( `Model: an offset cannot yet take the tapered extrusion "${id}"`, { feature : owner, type : "offset" } );
                    const h = num( f.height, `"${id}" height` ), z = f.z == null ? 0 : num( f.z, `"${id}" z` );
                    if (!(h + 2 * d > 0)) return null;
                    // a twisted side is a screw surface: its offset is one too, of the same pitch, whose section is the
                    // profile's offset along the sides' normals brought back down the screw (`ProfileOffset.region`); the
                    // offset starts d lower, where that section is turned back by the twist over d
                    const rate = f.twist == null ? 0 : num( f.twist, `"${id}" twist` ) * Math.PI / 180 / h;
                    let profile : ProfileSpec | null;
                    try { profile = ProfileOffset.region( Model.spec( f.profile ), d, 1e-4, rate ); if (profile != null && rate != 0) profile = ProfileOffset.rotated( profile, -rate * d ); }
                    catch (e) { throw new ModelError( `Model: the offset "${owner}" of "${id}": ${e instanceof Error ? e.message : String( e )}`, { feature : owner, type : "offset" }, e ); }
                    if (profile == null) return null;
                    const twist = f.twist == null ? null : num( f.twist, `"${id}" twist` ) * (h + 2 * d) / h;
                    // (an offset commutes with a rigid placement: the placed extrusion's offset is the offset placed)
                    return add( owner, { type : "extrude", profile : profile, height : h + 2 * d, z : z - d, ...(twist != null ? { twist : twist } : {}), ...(f.plane != null ? { plane : f.plane } : {}) } );
                }
                case "transform": {
                    const M = Model.matrix( f, num, point ), sc = Model.similarity( M );
                    if (sc == null) throw new ModelError( `Model: an offset can only go through a rigid or uniformly scaled transform, not "${id}"`, { feature : owner, type : "offset" } );
                    const inner = grow( f.of, d / sc, owner );
                    return inner == null ? null : add( owner, { ...f, of : inner } );
                }
                case "union": {
                    const parts = f.of.map( k => grow( k, d, owner ) ).filter( (x) : x is string => x != null );
                    return parts.length == 0 ? null : add( owner, { type : "union", of : parts } );
                }
                case "intersection": {
                    const parts = f.of.map( k => grow( k, d, owner ) );
                    return parts.some( x => x == null ) ? null : add( owner, { type : "intersection", of : parts as Array<string> } );
                }
                case "difference": {
                    const from = grow( f.from, d, owner );
                    if (from == null) return null;
                    const minus = f.minus.map( k => grow( k, -d, owner ) ).filter( (x) : x is string => x != null );
                    return minus.length == 0 ? from : add( owner, { type : "difference", from : from, minus : minus } );
                }
                case "offset": {
                    const e = num( f.distance, `"${id}" distance` );
                    if (e * d < 0) throw new ModelError( `Model: an offset cannot yet take the offset "${id}" the other way`, { feature : owner, type : "offset" } );
                    return grow( f.of, d + e, owner );
                }
                default: throw new ModelError( `Model: an offset cannot yet take the ${f.type} "${id}"`, { feature : owner, type : "offset" } );
            }
        };
        for (const id of Object.keys( doc.features )) {
            const f = doc.features[id];
            if (f.type != "offset") continue;
            const r = grow( f.of, num( f.distance, `"${id}" distance` ), id );
            if (r == null) throw new ModelError( `Model: the offset "${id}" leaves nothing of "${f.of}"`, { feature : id, type : "offset" } );
            features[id] = { type : "transform", of : r };
        }
        return { ...doc, features : features };
    }

    /**
     * A document whose solid is a round moved by transforms (the round of a part, then placed), rewritten as the round
     * of the moved part: rigid motions commute with rounding, and a uniform scale does once the radii are scaled with
     * it, so the solid is the same, and the round stays the last feature, as the single Boolean that builds it needs.
     * (A scale that differs along the axes does not commute: such a document is left as it is, and refused.) The round takes the id of the outermost
     * transform's round, its edge patterns gain the transforms' path ("T/" before each name, as the faces under T
     * are named), and its faces are named `round(T/a.x|T/b.y)`. Any other document is returned as it is.
     */
    public static liftRound( doc : ModelDocument ) : ModelDocument {
        const features = doc.features;
        const top = features[doc.output];
        const solidId = top.type == "lattice" ? top.of : doc.output;
        const chain : Array<string> = [];
        let id = solidId;
        while (features[id]?.type == "transform") { chain.push( id ); id = (features[id] as Extract<ModelFeature, { type : "transform" }>).of; }
        const round = features[id];
        if (chain.length == 0 || round?.type != "round") return doc;
        // the product of the chain's uniform scales, by which the radii grow (its size: a mirror rounds the same)
        const factors : Array<ModelValue> = [];
        for (const t of chain) {
            const sc = (features[t] as Extract<ModelFeature, { type : "transform" }>).scale;
            if (sc == null) continue;
            if (!Array.isArray( sc )) { factors.push( sc ); continue; }
            if (Model.canonical( sc[0] ) != Model.canonical( sc[1] ) || Model.canonical( sc[0] ) != Model.canonical( sc[2] )) return doc;
            factors.push( sc[0] );
        }
        const grow = ( r : ModelValue ) : ModelValue => factors.length == 0 ? r
            : factors.every( f => typeof f == "number" ) && typeof r == "number" ? factors.reduce( (a : number, f) => a * Math.abs( f as number ), r )
            : `(${r})` + factors.map( f => ` * abs(${f})` ).join( "" );
        const path = chain.join( "/" ) + "/";
        const prefix = ( g : string ) => g.split( "|" ).map( t => path + t ).join( "|" );
        const out : { [id : string] : ModelFeature } = { ...features };
        const last = chain[chain.length - 1];
        out[last] = { ...(features[last] as Extract<ModelFeature, { type : "transform" }>), of : round.of };
        out[id] = { ...round, of : chain[0], rules : round.rules.map( r => ({ edges : prefix( r.edges ), radius : grow( r.radius ) }) ) };
        if (top.type == "lattice") return { ...doc, features : { ...out, [doc.output] : { ...top, of : id } } };
        return { ...doc, features : out, output : id };
    }

    /**
     * Why a plane's or a frame's two axes are refused, or null when they are at right angles. A plane may face any direction,
     * and its axes may have any length (only their directions count), but its y axis must be at right angles to its x axis:
     * squaring a skewed y would move whatever is placed along it (the owner's decision of 2026-12-10 on #175). "At right
     * angles" is |cos| of the angle between them at most `SQUARE`. Axes of no length, or along each other, are refused by
     * the caller before this.
     */
    public static skewed( x : ArrayLike<number>, y : ArrayLike<number> ) : string | null {
        const lx = Fdlibm.hypot( x[0], x[1], x[2] ), ly = Fdlibm.hypot( y[0], y[1], y[2] );
        if (!(lx > 0) || !(ly > 0)) return null;
        const cos = (x[0] * y[0] + x[1] * y[1] + x[2] * y[2]) / (lx * ly);
        if (!(Math.abs( cos ) > SQUARE)) return null;
        // degrees to 6 digits, or every digit when 6 would round to 90 (the angle is never 90 here)
        const deg = Fdlibm.acos( Math.max( -1, Math.min( 1, cos ) ) ) * 180 / Math.PI, six = String( Number( deg.toPrecision( 6 ) ) );
        return `its y axis is at ${six == "90" ? String( deg ) : six}° to its x axis, not at right angles`;
    }

    // ---------- parameters and values ----------

    /**
     * The parameters' values, each expression evaluated after the parameters it uses. A measured parameter
     * (`ModelMeasure`) solves its sketch first, at the values of the parameters the sketch's own values use (a sketch
     * whose values use, through other parameters, what is measured on it depends on itself, and is refused). Each sketch
     * solved goes into `solved`, by id; `memo`, when given, keeps solves across calls, by the document and its values.
     * With `reuse` (a preview's), a sketch is solved with the diagnosis of its drawing's last solve kept in `memo`
     * (`solveSketch`).
     */
    public static parameters( defs : { [name : string] : ModelValue | ModelMeasure }, sketches : { [id : string] : ModelSketch } = {},
                              solved : Map<string, SolvedSketch> = new Map(), memo? : Map<string, unknown>, reuse = false, afresh : string | null = null ) : { [name : string] : number } {
        const out : { [name : string] : number } = {}, visiting = new Set<string>();
        const expression = (d : ModelValue, what : string) : number => {
            if (typeof d == "number") return d;
            if (typeof d != "string") throw new Error( `Model: ${what} must be a number or an expression` );
            const scope : { [name : string] : number } = {};
            for (const n of Expr.names( d )) {
                if (!Object.prototype.hasOwnProperty.call( defs, n )) throw new Error( `Model: ${what} uses "${n}", which is not a parameter` );
                scope[n] = value( n );
            }
            return Expr.evaluate( d, scope );
        };
        const value = (name : string) : number => {
            if (Object.prototype.hasOwnProperty.call( out, name )) return out[name];
            const d = own( defs, name );
            if (d === undefined) throw new Error( `Model: "${name}" is not a parameter` );
            if (visiting.has( name )) throw new Error( `Model: parameter "${name}" depends on itself` );
            visiting.add( name );
            let v : number;
            if (typeof d == "object") {
                const m = d;
                if (typeof m.sketch != "string" || typeof m.measure != "string") throw new Error( `Model: parameter "${name}" is a number, an expression or a measure { sketch, measure }` );
                v = Sketches.measure( Model.solveSketch( m.sketch, sketches, solved, memo, expression, `parameter "${name}"`, reuse, afresh === m.sketch ), m.measure );
            } else v = expression( d, `parameter "${name}"` );
            if (!isFinite( v )) throw new Error( `Model: parameter "${name}" is not finite` );
            visiting.delete( name );
            out[name] = v;
            return v;
        };
        for (const name of Object.keys( defs ).sort()) value( name );
        return out;
    }

    // a sketch of the document solved once (in `solved`), at its values evaluated by `expression`; across evaluations
    // through `memo`, keyed by the hash of its document and values (the solve depends on nothing else).
    // With `reuse` (a preview's, #650), a sketch not yet solved at these values is solved with the diagnosis of its
    // drawing's last solve (`SolveSketchOptions.diagnosis` of @nurbs-ts/sketch: the diagnosis is most of a solve's time
    // and does not change while one value moves), kept in `memo` by the drawing's shape (its document but for its parameters'
    // values, and whether it must be fully constrained). Such a solve is never kept under the full solve's key, so an evaluation of the
    // same values solves and diagnoses afresh; a drawing changed in shape (a constraint added) has another key, and is
    // diagnosed afresh too. The first solve of a drawing, with nothing to reuse, is a full one.
    // With `afresh` (a trial's, `previewTrees`), the sketch is solved as at values not seen yet: its solve in `memo` is not
    // looked up (by its text or by its key, both still computed, as for any value), and nothing new is kept.
    private static solveSketch( id : string, sketches : { [id : string] : ModelSketch }, solved : Map<string, SolvedSketch>, memo : Map<string, unknown> | undefined,
                                expression : (d : ModelValue, what : string) => number, by : string, reuse = false, afresh = false ) : SolvedSketch {
        const known = solved.get( id );
        if (known != null) return known;
        const s = own( sketches, id );
        if (s === undefined) throw new Error( `Model: ${by} measures the sketch "${id}", which is not a sketch of the document` );
        // no prototype, so a parameter named "__proto__" is a value like the others
        const values : { [name : string] : number } = Object.create( null ) as { [name : string] : number };
        for (const [k, v] of Object.entries( s.params ?? {} )) {
            // checked here, whichever way the value was reached (a measured parameter or a profile), so both refuse alike
            const x = expression( v, `the sketch "${id}"'s parameter "${k}"` );
            if (!isFinite( x )) throw new Error( `Model: the sketch "${id}"'s parameter "${k}" is not finite` );
            values[k] = x;
        }
        // a sketch met again as the same text (the same document sent again, as every edit of a shelf sends its 73 sketches,
        // #650 slice 6) is found by that text first, which V8 hashes natively: its canonical form, keys sorted, took a third
        // of the pottery shelf's preview trees after an edit. Equal texts have equal canonical forms, so the result is the same
        const text = memo == null ? null : "sketch-text:" + JSON.stringify( [s.document, values, s.requireFull === true] );
        const seen = text == null ? undefined : memo?.get( text ) as SolvedSketch | undefined;
        if (!afresh && seen != null && seen.id == id) { solved.set( id, seen ); return seen; }
        const key = "sketch:" + Model.hash( Model.canonical( { document : s.document, values : values, requireFull : s.requireFull === true } ) );
        let r = afresh ? undefined : memo?.get( key ) as SolvedSketch | undefined;
        if (r == null || r.id != id) {
            // (the shape leaves out the values of the document's own parameters, which a graph's sketch node changes as a
            // value; it is hashed only for a sketch solved now, not for each one found in the cache)
            const shape = memo == null ? null : "sketch-diagnosis:" + Model.hash( Model.canonical( { document : { ...s.document, params : Object.keys( s.document.params ?? {} ).sort() },
                requireFull : s.requireFull === true } ) );
            const earlier = reuse && shape != null ? memo?.get( shape ) as SketchDiagnosis | undefined : undefined;
            r = Sketches.solve( id, { ...s, params : values }, (v : ModelValue) => typeof v == "number" ? v : NaN, earlier );
            solves++;
            if (earlier == null && !afresh) { memo?.set( key, r ); if (shape != null) memo?.set( shape, r.result.diagnosis ); }
        }
        // (only a fully diagnosed solve is found by its text, as by its key: a reused diagnosis is a preview's alone)
        if (text != null && memo?.get( key ) === r) memo.set( text, r );
        solved.set( id, r );
        return r;
    }

    /**
     * A document with each profile taken from a sketch (`{ sketch }`) written out (#323): the sketch's closed region as a
     * profile, its paths named by the sketch's own id (the part after the last "/", so an instance's faces are named as
     * the component's) and its segments by the curves' ids; an extrusion of a sketch on a plane is placed on it. Every
     * sketch of the document is solved, used or not, so the result reports on each. A sketch that cannot be built from
     * fails the feature that uses it, its reason named; one with several closed regions is refused for now (choosing
     * regions by name is #328). A revolve or a sweep takes its sketch drawn on no plane: they place the profile themselves.
     */
    public static sketched( doc : ModelDocument, params : { [name : string] : number }, solved : Map<string, SolvedSketch>, memo? : Map<string, unknown>, reuse = false, afresh : string | null = null ) : ModelDocument {
        const sketches = doc.sketches ?? {};
        const expression = (v : ModelValue, what : string) : number => {
            const x = typeof v == "number" ? v : typeof v == "string" ? Expr.evaluate( v, params ) : NaN;
            if (!isFinite( x )) throw new Error( `Model: ${what} must be a finite number or an expression` );
            return x;
        };
        Model.solveSketches( sketches, params, solved, memo, reuse, afresh );
        if (!Object.values( doc.features ).some( f => (f.type == "extrude" || f.type == "lathe" || f.type == "sweep") && Model.fromSketch( f.profile ) != null )) return doc;
        const features : { [id : string] : ModelFeature } = {};
        for (const [id, f] of Object.entries( doc.features )) {
            if ((f.type != "extrude" && f.type != "lathe" && f.type != "sweep") || Model.fromSketch( f.profile ) == null) { features[id] = f; continue; }
            const key = (f.profile as ModelSketchProfile).sketch;
            try {
                if (!Object.prototype.hasOwnProperty.call( sketches, key )) throw new Error( `Model: "${id}" takes its profile from the sketch "${key}", which is not a sketch of the document` );
                const name = key.slice( key.lastIndexOf( "/" ) + 1 );
                const profiles = Model.profilesOf( Model.solveSketch( key, sketches, solved, memo, expression, `"${id}"`, reuse, afresh === key ), name );
                if (profiles.length > 1) throw new Error( `Model: the sketch "${key}" has ${String( profiles.length )} closed regions, and "${id}" takes one for now (choosing regions by name comes with #328); draw one region, or one sketch per region` );
                const plane = own( sketches, key )?.plane;
                if (plane != null && f.type != "extrude")
                    throw new Error( `Model: the sketch "${key}" is placed on a plane, and the ${f.type == "lathe" ? "revolve" : "sweep"} "${id}" places its profile itself; give its sketch no plane` );
                const profile = profiles.shift();
                if (profile === undefined) throw new Error( `Model: the sketch "${key}" has no closed region to build from` );
                features[id] = f.type == "extrude" ? { ...f, profile : profile, ...(plane != null ? { plane : plane } : {}) } : { ...f, profile : profile };
            } catch (e) {
                throw new ModelError( e instanceof Error ? e.message : String( e ), { feature : id, type : f.type }, e );
            }
        }
        return { ...doc, features : features };
    }

    /**
     * The parameters' values and every sketch solved, as `evaluate` reads them, through this model's cache: a sketch whose
     * document and values have not changed since an earlier call or evaluation is not solved again (#416: a document of
     * 73 sketches re-solved them all for each list of values the editor asked). The solves returned are the cache's own,
     * shared with later calls: read them, never change them (copy what is handed on).
     */
    public solveAll( parameters : { [name : string] : ModelValue | ModelMeasure }, sketches : { [id : string] : ModelSketch } ) : { params : { [name : string] : number }, solved : Map<string, SolvedSketch> } {
        const solved = new Map<string, SolvedSketch>();
        const params = Model.parameters( parameters, sketches, solved, this.cache );
        Model.solveSketches( sketches, params, solved, this.cache );
        return { params : params, solved : solved };
    }

    /**
     * Solves every sketch of a document not solved yet (into `solved`), at the parameters' values; with `reuse` (a
     * preview's), from their drawings' last diagnoses (`solveSketch`).
     */
    public static solveSketches( sketches : { [id : string] : ModelSketch }, params : { [name : string] : number }, solved : Map<string, SolvedSketch>, memo? : Map<string, unknown>, reuse = false, afresh : string | null = null ) : void {
        const expression = (v : ModelValue, what : string) : number => {
            const x = typeof v == "number" ? v : typeof v == "string" ? Expr.evaluate( v, params ) : NaN;
            if (!isFinite( x )) throw new Error( `Model: ${what} must be a finite number or an expression` );
            return x;
        };
        for (const [id, sk] of Object.entries( sketches )) {
            const r = Model.solveSketch( id, sketches, solved, memo, expression, "the document", reuse, afresh === id );
            // a sketch required fully constrained (decision D5), by the model or by its own document, is refused even when
            // nothing uses it yet; the solve says "not-fully-constrained" for either
            const fail = sk.requireFull === true || sk.document.requireFull === true || r.result.status == "not-fully-constrained" ? Sketches.failure( r ) : null;
            if (fail != null) throw new Error( `Model: ${fail}` );
        }
    }

    /**
     * The sketch a trial solves again (`previewTrees`' `afresh`): the one of the most entities and constraints, the first
     * in the document's order among equals; null for none.
     */
    public static afreshOf( sketches : { [id : string] : ModelSketch } ) : string | null {
        let most : string | null = null, size = -1;
        for (const [id, s] of Object.entries( sketches )) {
            const n = s.document.entities.length + s.document.constraints.length;
            if (n > size) { size = n; most = id; }
        }
        return most;
    }

    /** How many sketches every model has solved since the module was loaded (a solve found in a cache is not counted). */
    public static get sketchSolves() : number { return solves; }

    // the sketch a profile is taken from, or null for a profile written out
    private static fromSketch( p : ProfileSpec | ModelSketchProfile ) : string | null {
        const given : unknown = p; // read from JSON: a profile may be anything there
        return typeof given == "object" && given != null && "sketch" in given && typeof given.sketch == "string" ? given.sketch : null;
    }

    // a profile written out: after `Model.sketched`, every profile is one
    // A solved sketch's profiles by the name of their paths, kept with the solve (a solve found in the cache gives the same
    // profile objects again, so what is read from a profile can be kept with it too: `originOf`). Read them, never change
    // them; the list is the caller's own.
    private static readonly profiles = new WeakMap<SolvedSketch, Map<string, Array<ProfileSpec>>>();
    private static profilesOf( s : SolvedSketch, name : string ) : Array<ProfileSpec> {
        let byName = Model.profiles.get( s );
        if (byName == null) { byName = new Map(); Model.profiles.set( s, byName ); }
        let list = byName.get( name );
        // (each profile is shared by every later read of the same solve: frozen, so that no reader changes another's)
        if (list == null) { list = Sketches.profiles( s, name ); for (const p of list) Object.freeze( p ); byName.set( name, list ); }
        return list.slice();
    }

    // A lathe's generatrix (`Lathe.origin`), kept with its profile object: the shelf's preview trees after an edit read the
    // 73 pots' generatrices again, though only one sketch changed (#650 slice 6: a fifth of their time).
    private static readonly origins = new WeakMap<ProfileSpec, Map<number, ReturnType<typeof Lathe.origin>>>();
    private static originOf( profile : ProfileSpec, degrees : number ) : ReturnType<typeof Lathe.origin> {
        let byTurn = Model.origins.get( profile );
        if (byTurn == null) { byTurn = new Map(); Model.origins.set( profile, byTurn ); }
        let o = byTurn.get( degrees );
        if (o == null) { o = Lathe.origin( profile, degrees ); byTurn.set( degrees, o ); }
        return o;
    }

    private static spec( p : ProfileSpec | ModelSketchProfile ) : ProfileSpec {
        if (Model.fromSketch( p ) != null) throw new Error( `Model: the profile of the sketch "${(p as ModelSketchProfile).sketch}" was not written out` );
        return p as ProfileSpec;
    }

    // A feature's own values, resolved to numbers (its inputs are ids, left out).
    private static resolve( f : ModelFeature, num : (v : ModelValue, what : string) => number, point : (p : ModelPoint, what : string) => Point ) : unknown {
        const pair = (v : [ModelValue, ModelValue] | undefined, what : string) => v == null ? null : [num( v[0], what ), num( v[1], what )];
        switch (f.type) {
            case "box": return { min : point( f.min, "min" ), max : point( f.max, "max" ), divs : f.divs == null ? null : num( f.divs, "divs" ) };
            case "cylinder": return { from : point( f.from, "from" ), to : point( f.to, "to" ), radius : num( f.radius, "radius" ), divs : pair( f.divs, "divs" ) };
            case "pipe": return { through : f.through.map( (p, k) => point( p, "through[" + k + "]" ) ), radius : num( f.radius, "radius" ), divs : pair( f.divs, "divs" ) };
            case "revolve": return { profile : f.profile.map( (p, k) => [num( p[0], `profile[${k}]` ), num( p[1], `profile[${k}]` )] ), divs : pair( f.divs, "divs" ) };
            case "primitive": return { shape : f.shape, values : Model.primitiveValues( f.values, num ) };
            case "prism": return { outline : Model.outline( f, num ), height : num( f.height, "height" ) };
            case "extrude": return { profile : f.profile, height : num( f.height, "height" ), z : f.z == null ? 0 : num( f.z, "z" ),
                ...(f.twist != null ? { twist : num( f.twist, "twist" ) } : {}), ...(f.scaleTop != null ? { scaleTop : num( f.scaleTop, "scaleTop" ) } : {}),
                ...(f.plane != null ? { plane : [point( f.plane.origin, "plane.origin" ), point( f.plane.x, "plane.x" ), point( f.plane.y, "plane.y" )] } : {}) };
            case "lathe": return { profile : f.profile, degrees : f.degrees == null ? 360 : num( f.degrees, "degrees" ) };
            // (the profile too: a sweep whose section changes is built again)
            case "sweep": return { ...Model.sweepOptions( f, num, point ), profile : f.profile };
            case "transform": return Model.matrix( f, num, point );
            case "union": case "intersection": return { n : f.of.length };
            case "difference": return { n : f.minus.length };
            case "round": return { rules : f.rules.map( r => [r.edges, num( r.radius, "radius" )] ), shape : f.shape ?? "circular", corner : f.corner ?? "auto" };
            case "shell": return { thickness : num( f.thickness, "thickness" ), open : f.open ?? [] };
            case "offset": return { distance : num( f.distance, "distance" ) };
            case "lattice": return { pattern : f.pattern, cell : num( f.cell, "cell" ), wall : num( f.wall, "wall" ), skin : num( f.skin ?? 0, "skin" ),
                                     blend : num( f.blend ?? 0, "blend" ), size : f.size == null ? null : num( f.size, "size" ),
                                     grade : f.grade == null ? null : [f.grade.axis, num( f.grade.to, "grade" )], open : f.open ?? [] };
        }
        throw new Error( `Model: unknown feature type "${(f as { type : string }).type}"` );
    }

    private static inputs( f : ModelFeature ) : Array<string> {
        switch (f.type) {
            case "transform": case "round": case "shell": case "lattice": case "offset": return [f.of];
            case "union": case "intersection": return f.of;
            case "difference": return [f.from].concat( f.minus );
            default: return [];
        }
    }

    // ---------- primitives and placement ----------

    private static primitive( f : ModelFeature, num : (v : ModelValue, what : string) => number, point : (p : ModelPoint, what : string) => Point ) : BrepSolid {
        const divs = (d : [ModelValue, ModelValue] | undefined, def : [number, number]) : [number, number] =>
            d == null ? def : [Math.max( 2, Math.round( num( d[0], "divs" ) ) ), Math.max( 3, Math.round( num( d[1], "divs" ) ) )];
        const positive = (x : number, what : string) => { if (!(x > 0)) throw new Error( `Model: ${what} must be positive` ); return x; };
        switch (f.type) {
            case "primitive": return Catalog.build( f.shape, Model.primitiveValues( f.values, num ) );
            case "prism": {
                // an exact extrusion (`Extrusion`): caps that are planes trimmed by the outline, so any simple polygon
                // will do and a Boolean does not depend on where a fan's centre falls (#99). (`center`, the point the
                // caps fanned from before, is no longer read.)
                const prism = Model.prism( f, num );
                return Extrusion.solid( prism.profile, prism.height );
            }
            case "extrude": {
                const s = Extrusion.solid( Model.spec( f.profile ), num( f.height, "height" ), f.z == null ? 0 : num( f.z, "z" ),
                    { twist : f.twist == null ? 0 : num( f.twist, "twist" ), scaleTop : f.scaleTop == null ? 1 : num( f.scaleTop, "scaleTop" ) } );
                // built flat, then placed on its plane (a rigid map: the faces' names and trims are kept)
                return f.plane == null ? s : Model.transform( s, Model.matrix( { type : "transform", of : "", frame : f.plane }, num, point ) );
            }
            case "lathe": return Lathe.solid( Model.spec( f.profile ), f.degrees == null ? 360 : num( f.degrees, "degrees" ) );
            case "box": {
                const a = point( f.min, "min" ), b = point( f.max, "max" );
                for (let k = 0; k < 3; k++) if (!(b[k] > a[k])) throw new Error( "Model: a box's max must exceed its min on every axis" );
                return BrepSolid.box( a, b, f.divs == null ? 12 : Math.max( 2, Math.round( num( f.divs, "divs" ) ) ) );
            }
            case "cylinder": {
                const a = point( f.from, "from" ), b = point( f.to, "to" );
                if (Vec.dist( a, b ) == 0) throw new Error( "Model: a cylinder's ends must differ" );
                // exact: a rational circle (at `to`) moved along the axis (to `from` at u = 0), not a swept approximation,
                // so that copies of one cylinder, moved or turned, are the same surface
                const r = positive( num( f.radius, "radius" ), "a cylinder's radius" ), axis = Vec.normalized( Vec.sub( b, a ) );
                const k = [0, 1, 2].reduce( (m, i) => Math.abs( axis[i] ) < Math.abs( axis[m] ) - 1e-12 ? i : m, 0 );
                const e = [0, 0, 0]; e[k] = 1;
                const x = Vec.normalized( Vec.sub( e, Vec.mul( Vec.dot( e, axis ), axis ) ) ), y = Vec.cross( axis, x );
                const tube = Make.extrudedSurface( Vec.mul( -1, axis ), Vec.dist( a, b ), Make.arc( b, x, y, r, 0, 2 * Math.PI ) );
                return BrepSolid.cappedTube( tube, divs( f.divs, [24, 96] ) );
            }
            case "pipe": {
                if (f.through.length < 2) throw new Error( "Model: a pipe runs through two points or more" );
                const pts = f.through.map( (p, k) => point( p, "through[" + k + "]" ) );
                return BrepSolid.cappedTube( Sweep.pipe( Model.rail( pts ), positive( num( f.radius, "radius" ), "a pipe's radius" ) ).surface, divs( f.divs, [48, 64] ) );
            }
            case "revolve": {
                const wall = Model.revolveWall( f, num );
                return BrepSolid.cappedWall( wall, divs( f.divs, [Math.max( 8, 8 * (f.profile.length - 1) ), 96] ) );
            }
        }
        throw new Error( "Model: not a primitive: " + f.type );
    }

    // An outline with rounded corners as an exact profile: at a corner of radius r between its neighbours, the arc of
    // that radius tangent to both sides (from the side's tangent point to the other's, through the arc's middle), and
    // lines between. Refuses radii whose arcs would overlap along a side.
    private static outlineProfile( pts : Array<[number, number, number]> ) : ProfileSpec {
        const n = pts.length;
        const corners = pts.map( (p, i) => {
            const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], r = p[2];
            if (!(r > 0)) return { in : [p[0], p[1]] as ProfilePoint, out : [p[0], p[1]] as ProfilePoint, via : null as ProfilePoint | null, d : 0 };
            const ua = Vec.normalized( [a[0] - p[0], a[1] - p[1], 0] ), ub = Vec.normalized( [b[0] - p[0], b[1] - p[1], 0] );
            const cos = Math.max( -1, Math.min( 1, Vec.dot( ua, ub ) ) ), half = Fdlibm.acos( cos ) / 2;
            if (!(half > 1e-6) || !(half < Math.PI / 2 - 1e-6)) throw new Error( `Model: outline corner ${i} is too flat or too sharp to round` );
            const d = r / Fdlibm.tan( half ), bis = Vec.normalized( Vec.add( ua, ub ) ), toC = r / Fdlibm.sin( half );
            const c = [p[0] + bis[0] * toC, p[1] + bis[1] * toC];
            return { in : [p[0] + ua[0] * d, p[1] + ua[1] * d] as ProfilePoint, out : [p[0] + ub[0] * d, p[1] + ub[1] * d] as ProfilePoint,
                     via : [c[0] - bis[0] * r, c[1] - bis[1] * r] as ProfilePoint, d };
        } );
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, len = Fdlibm.hypot( pts[j][0] - pts[i][0], pts[j][1] - pts[i][1] );
            if (corners[i].d + corners[j].d > len * (1 + 1e-9)) throw new Error( `Model: the rounded corners ${i} and ${j} overlap along their side (radii too large)` );
        }
        const segments : Array<ProfileSegmentSpec> = [];
        const same = (u : ProfilePoint, v : ProfilePoint) => Fdlibm.hypot( u[0] - v[0], u[1] - v[1] ) < 1e-12;
        let at = corners[0].out;
        for (let k = 1; k <= n; k++) {
            const c = corners[k % n];
            if (!same( at, c.in )) segments.push( { type : "line", to : c.in } );
            if (c.via != null) segments.push( { type : "arc", via : c.via, to : c.out } );
            at = c.out;
        }
        return { outer : { kind : "path", start : corners[0].out, segments } };
    }

    // A prism as it is built: its outline resolved, its height (refused unless positive) and its exact profile, with
    // the refusals of `outlineProfile`. The one reading of a prism, for the exact part (`primitive`) and for its
    // preview (`previewTree`), so that neither accepts an outline the other refuses.
    private static prism( f : Extract<ModelFeature, { type : "prism" }>, num : (v : ModelValue, what : string) => number ) : { outline : Array<[number, number, number]>, height : number, profile : ProfileSpec } {
        const outline = Model.outline( f, num ), height = num( f.height, "height" );
        if (!(height > 0)) throw new Error( "Model: a prism's height must be positive" );
        return { outline : outline, height : height, profile : Model.outlineProfile( outline ) };
    }

    // What a feature's failure is reported as, by `evaluate` and by `previewTree` alike: the error itself when it
    // names its feature already, the model's own refusal with the feature it is about, and a failure from inside the
    // kernel as the failure of building that feature, with the kernel's error as its cause.
    private static failure( e : unknown, where : { feature : string, type? : string } ) : ModelError {
        const message = e instanceof Error ? e.message : String( e );
        return e instanceof ModelError && e.feature != null ? e
            : message.startsWith( "Model:" ) ? new ModelError( message, where, e instanceof Error ? (e as { cause? : unknown }).cause : undefined )
            : new ModelError( `Model: building "${where.feature}" failed: ${message}`, where, e );
    }

    // a prism's outline, resolved: [x, y, r] per point (r 0 for a sharp corner)
    private static outline( f : Extract<ModelFeature, { type : "prism" }>, num : (v : ModelValue, what : string) => number ) : Array<[number, number, number]> {
        if (f.outline.length < 3) throw new Error( "Model: a prism's outline has three points or more" );
        return f.outline.map( (p, k) => {
            if (p.length != 2 && p.length != 3) throw new Error( `Model: outline[${k}] is [x, y] or [x, y, r]` );
            const r = p.length == 3 ? num( p[2], `outline[${k}]` ) : 0;
            if (!(r >= 0)) throw new Error( `Model: outline[${k}]'s corner radius must be 0 or more` );
            return [num( p[0], `outline[${k}]` ), num( p[1], `outline[${k}]` ), r];
        } );
    }

    // a catalogue primitive's values, resolved, by sorted name (so its hash does not depend on their order)
    private static primitiveValues( values : { [name : string] : ModelValue } | undefined, num : (v : ModelValue, what : string) => number ) : { [name : string] : number } {
        const out : { [name : string] : number } = {};
        for (const k of Object.keys( values ?? {} ).sort()) out[k] = num( (values as { [name : string] : ModelValue })[k], k );
        return out;
    }

    private static rail( pts : Array<Point> ) : NurbsCurveData {
        return pts.length == 2 ? Make.rationalBezierCurve( pts ) : Make.rationalInterpCurve( pts, Math.min( 3, pts.length - 1 ) );
    }

    // A primitive offset face by face: `by(face)` is how far its face moves in (out when negative). Boxes and
    // cylinders stay boxes and cylinders, mitred at their edges: in, that is the exact offset; out, it contains it.
    // A pipe's tube is offset exactly (radius less d, while d is under the rail's radius of curvature), and its ends
    // move along the rail. Returns null when nothing is left.
    private static offsetPrimitive( f : ModelFeature, by : (face : string) => number, num : (v : ModelValue, what : string) => number, point : (p : ModelPoint, what : string) => Point, id : string ) : BrepSolid | null {
        switch (f.type) {
            case "box": {
                const a = point( f.min, "min" ), b = point( f.max, "max" );
                const lo = [0, 1, 2].map( k => a[k] + by( "-" + "xyz"[k] ) ), hi = [0, 1, 2].map( k => b[k] - by( "+" + "xyz"[k] ) );
                if ([0, 1, 2].some( k => !(hi[k] > lo[k]) )) return null;
                return Model.primitive( { type : "box", min : lo as ModelPoint, max : hi as ModelPoint, divs : f.divs }, num, point );
            }
            case "cylinder": case "pipe": {
                const pts = f.type == "cylinder" ? [point( f.from, "from" ), point( f.to, "to" )] : f.through.map( (p, k) => point( p, "through[" + k + "]" ) );
                const r = num( f.radius, "radius" ) - by( "tube" ), s0 = by( "start cap" ), s1 = by( "end cap" );
                if (!(r > 0)) return null;
                const divs = f.divs;
                if (pts.length == 2) {
                    const u = Vec.normalized( Vec.sub( pts[1], pts[0] ) );
                    const a = Vec.add( pts[0], Vec.mul( s0, u ) ), b = Vec.sub( pts[1], Vec.mul( s1, u ) );
                    if (!(Vec.dot( Vec.sub( b, a ), u ) > 0)) return null;
                    return f.type == "cylinder" ? Model.primitive( { type : "cylinder", from : a as ModelPoint, to : b as ModelPoint, radius : r, divs : divs }, num, point )
                        : Model.primitive( { type : "pipe", through : [a as ModelPoint, b as ModelPoint], radius : r, divs : divs }, num, point );
                }
                // a curved rail: cut back by arc length (moving a curved pipe's end out is not done yet)
                if (s0 < 0 || s1 < 0) throw new Error( `Model: a shell cannot yet move the end of the curved pipe "${id}" out (an open end, or a pipe taken away)` );
                let rail = Model.rail( pts );
                const len = Analyze.rationalCurveArcLength( rail );
                if (!(s0 + s1 < len)) return null;
                const at = (l : number) => {
                    let lo = rail.knots[0], hi = rail.knots[rail.knots.length - 1];
                    for (let k = 0; k < 60; k++) { const m = 0.5 * (lo + hi); if (Analyze.rationalCurveArcLength( rail, m ) < l) lo = m; else hi = m; }
                    return 0.5 * (lo + hi);
                };
                const u1 = at( len - s1 ), u0 = at( s0 );
                if (s1 > 0) rail = Divide.curveSplit( rail, u1 )[0];
                if (s0 > 0) rail = Divide.curveSplit( rail, u0 )[1];
                const dv = divs == null ? [48, 64] : [Math.max( 2, Math.round( num( divs[0], "divs" ) ) ), Math.max( 3, Math.round( num( divs[1], "divs" ) ) )];
                return BrepSolid.cappedTube( Sweep.pipe( rail, r ).surface, dv as [number, number] );
            }
            case "revolve": throw new Error( `Model: a shell cannot yet offset the revolve "${id}"` );
        }
        throw new Error( "Model: not a primitive: " + f.type );
    }

    // The scale of an affine map that is a similarity (a rotation, mirror and uniform scale, then a translation), or
    // null when it is not one.
    private static similarity( M : Array<Array<number>> ) : number | null {
        const col = (j : number) => [M[0][j], M[1][j], M[2][j]];
        const s2 = Vec.dot( col( 0 ), col( 0 ) );
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
            if (Math.abs( Vec.dot( col( i ), col( j ) ) - (i == j ? s2 : 0) ) > 1e-9 * s2) return null;
        return Math.sqrt( s2 );
    }

    private static shift( s : Shelled, by : number ) : Shelled {
        return { ...s, outside : [s.outside[0] + by, s.outside[1] + by], inside : [s.inside[0] + by, s.inside[1] + by] };
    }

    // A sweep's rail and options, its values resolved.
    private static sweepOptions( f : Extract<ModelFeature, { type : "sweep" }>, num : (v : ModelValue, what : string) => number, point : (p : ModelPoint, what : string) => Point ) {
        const frame = f.frame ?? "rmf";
        const axis = f.axis == null ? null : point( f.axis, "axis" );
        const options : ProfileSweepOptions = { closed : f.closed === true, frame : frame };
        if (frame == "radial") options.axis = { point : f.origin == null ? [0, 0, 0] : point( f.origin, "origin" ), direction : axis ?? [0, 0, 1] };
        else if (axis != null) options.up = axis;
        if (f.tangents != null) { options.startTangent = point( f.tangents[0], "tangents[0]" ); options.endTangent = point( f.tangents[1], "tangents[1]" ); }
        if (f.rail2 != null) {
            options.rail2 = f.rail2.map( (p, k) => point( p, `rail2[${k}]` ) );
            if (f.height != null) options.height = f.height;
            if (f.tangents2 != null) { options.startTangent2 = point( f.tangents2[0], "tangents2[0]" ); options.endTangent2 = point( f.tangents2[1], "tangents2[1]" ); }
        }
        return { rail : f.rail.map( (p, k) => point( p, `rail[${k}]` ) ), options : options };
    }

    // The affine map of a transform, as rows [a b c t] of a 3x4 matrix.
    private static matrix( f : Extract<ModelFeature, { type : "transform" }>, num : (v : ModelValue, what : string) => number, point : (p : ModelPoint, what : string) => Point ) : Array<Array<number>> {
        let M = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
        const then = (A : Array<Array<number>>) => {
            // A after M
            M = A.map( row => [0, 1, 2, 3].map( j => row[0] * M[0][j] + row[1] * M[1][j] + row[2] * M[2][j] + (j == 3 ? row[3] : 0) ) );
        };
        if (f.scale != null) {
            const s = Array.isArray( f.scale ) ? point( f.scale, "scale" ) : [num( f.scale, "scale" ), num( f.scale, "scale" ), num( f.scale, "scale" )];
            if (s.some( x => x == 0 )) throw new Error( "Model: a scale must not be zero" );
            then( [[s[0], 0, 0, 0], [0, s[1], 0, 0], [0, 0, s[2], 0]] );
        }
        if (f.rotate != null) {
            const ax = point( f.rotate.axis, "rotate.axis" ), len = Vec.norm( ax );
            if (len == 0) throw new Error( "Model: a rotation's axis must not be zero" );
            // exact at quarter turns, and about a coordinate axis that coordinate kept exactly (#231)
            const R = Degrees.rotation( ax, num( f.rotate.degrees, "rotate.degrees" ) );
            const o = f.rotate.about != null ? point( f.rotate.about, "rotate.about" ) : [0, 0, 0];
            // rotate about o: p -> R (p - o) + o
            then( R.map( (row, i) => [row[0], row[1], row[2], o[i] - (row[0] * o[0] + row[1] * o[1] + row[2] * o[2])] ) );
        }
        if (f.translate != null) {
            const t = point( f.translate, "translate" );
            then( [[1, 0, 0, t[0]], [0, 1, 0, t[1]], [0, 0, 1, t[2]]] );
        }
        if (f.frame != null) {
            const o = point( f.frame.origin, "frame.origin" ), x = point( f.frame.x, "frame.x" ), y = point( f.frame.y, "frame.y" );
            if (!(Vec.norm( x ) > 0)) throw new Error( "Model: a frame's x axis must not be zero" );
            const X = Vec.normalized( x ), w = Vec.sub( y, Vec.mul( Vec.dot( y, X ), X ) );
            // (1e-9 of y's length: below that, y is along x to rounding)
            if (!(Vec.norm( w ) > 1e-9 * Vec.norm( y ))) throw new Error( "Model: a frame's y axis must not be along its x axis" );
            const skew = Model.skewed( x, y );
            if (skew != null) throw new Error( `Model: a frame is skewed: ${skew}` );
            const Y = Vec.normalized( w ), Z = Vec.cross( X, Y );
            then( [0, 1, 2].map( i => [X[i], Y[i], Z[i], o[i]] ) );
        }
        return M;
    }

    // A solid moved by an affine map: each face's control points (homogeneous: the map applies to w p, the weight
    // carries the translation), then the faces' sides found again (a mirror turns them inside out).
    private static transform( s : BrepSolid, M : Array<Array<number>> ) : BrepSolid {
        const move = (p : Array<number>) => {
            const w = p.length == 4 ? p[3] : 1;
            const q = [0, 1, 2].map( i => M[i][0] * p[0] + M[i][1] * p[1] + M[i][2] * p[2] + M[i][3] * w );
            return p.length == 4 ? [q[0], q[1], q[2], w] : q;
        };
        const faces : Array<BrepFace> = s.faces.map( f => ({
            surface : new NurbsSurfaceData( f.surface.degreeU, f.surface.degreeV, f.surface.knotsU.slice(), f.surface.knotsV.slice(), f.surface.controlPoints.map( row => row.map( move ) ) ),
            periodic : [f.periodic[0], f.periodic[1]], divs : [f.divs[0], f.divs[1]], reversed : false, name : f.name,
            // (the halves of a circle's side keep sharing its name, #122)
            ...(f.half === true ? { half : true } : {}),
        }) );
        if (s.edges == null || s.boundary == null) return new BrepSolid( faces ).orient();
        // a solid of trimmed faces (a rounded operand): its trims and its edges' parameters stay, its edges' points and
        // its boundary move, and a mirror turns every face and triangle over
        const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
        faces.forEach( (f, k) => { f.reversed = det < 0 ? !s.faces[k].reversed : s.faces[k].reversed; f.trims = s.faces[k].trims; } );
        const out = new BrepSolid( faces );
        // (edges share their end points, as one object each: they stay shared)
        const moved = new Map<Point, Point>();
        const once = (p : Point) => { let q = moved.get( p ); if (q == null) moved.set( p, q = move( p ) as Point ); return q; };
        out.edges = s.edges.map( e => ({ ...e, points : e.points.map( once ) }) );
        const mesh = new TriMesh();
        for (const v of s.boundary.vertices) mesh.addVertex( move( v ) as Point );
        for (const t of s.boundary.triangles) if (det < 0) mesh.addTriangle( t[0], t[2], t[1] ); else mesh.addTriangle( t[0], t[1], t[2] );
        out.boundary = mesh;
        return out;
    }

    // A revolve's wall: circles of the profile's radii at its heights, lofted (u around), turned so that u runs up the
    // axis and v around it, the layout `cappedWall` takes. Refuses a profile of one point, a radius that is not
    // positive, heights that do not increase.
    private static revolveWall( f : Extract<ModelFeature, { type : "revolve" }>, num : (v : ModelValue, what : string) => number ) : NurbsSurfaceData {
        if (f.profile.length < 2) throw new Error( "Model: a revolve's profile has two points or more" );
        const prof = f.profile.map( (p, k) : [number, number] => [num( p[0], `profile[${k}]` ), num( p[1], `profile[${k}]` )] );
        let below = -Infinity;
        for (const [r, z] of prof) {
            if (!(r > 0)) throw new Error( "Model: a revolve's radii must be positive" );
            if (!(z > below)) throw new Error( "Model: a revolve's heights must increase" );
            below = z;
        }
        const circles = prof.map( ([r, z]) => Make.arc( [0, 0, z], [1, 0, 0], [0, 1, 0], r, 0, 2 * Math.PI ) );
        return Model.transpose( Make.loftedSurface( circles, Math.min( 3, circles.length - 1 ) ) );
    }

    // A revolve's generatrix in the (r, z) half-plane, its pieces named as `cappedWall` names its faces: the bottom cap's
    // radius from the axis, the wall's meridian (the wall's first column: the circles start at angle 0, in the half-plane
    // y = 0, x > 0, and the loft is polynomial across them, so the column is the meridian exactly), the top cap's radius
    // back to the axis.
    private static revolvePieces( f : Extract<ModelFeature, { type : "revolve" }>, num : (v : ModelValue, what : string) => number ) : Array<{ curve : NurbsCurveData, name : string }> {
        const wall = Model.revolveWall( f, num );
        // a coordinate of a homogeneous point that must be there
        const coord = ( hp : ArrayLike<number> | undefined, i : number ) : number => {
            const v = hp?.[i];
            if (v == null) throw new Error( "Model: a revolve's wall has a missing control point" );
            return v;
        };
        // the first control point of each row, (x, z) of the half-plane y = 0 with its weight
        const column = wall.controlPoints.map( row => [coord( row[0], 0 ), coord( row[0], 2 ), 0, coord( row[0], 3 )] );
        const meridian = new NurbsCurveData( wall.degreeU, wall.knotsU.slice(), column );
        const first = column[0], last = column[column.length - 1];
        const r0 = coord( first, 0 ) / coord( first, 3 ), z0 = coord( first, 1 ) / coord( first, 3 );
        const r1 = coord( last, 0 ) / coord( last, 3 ), z1 = coord( last, 1 ) / coord( last, 3 );
        return [
            { curve : Make.rationalBezierCurve( [[0, z0, 0], [r0, z0, 0]] ), name : "bottom" },
            { curve : meridian, name : "wall" },
            { curve : Make.rationalBezierCurve( [[r1, z1, 0], [0, z1, 0]] ), name : "top" },
        ];
    }

    private static transpose( s : NurbsSurfaceData ) : NurbsSurfaceData {
        const cp = s.controlPoints[0].map( (_, j) => s.controlPoints.map( row => row[j] ) );
        return new NurbsSurfaceData( s.degreeV, s.degreeU, s.knotsV.slice(), s.knotsU.slice(), cp );
    }

    // ---------- names ----------

    // The sweeps of several trees, and their defects (null when none has a sweep).
    private static addSweeps( xs : Array<Sweeps | undefined> ) : Sweeps | undefined {
        const ys = xs.filter( (x) : x is Sweeps => x != null );
        return ys.length == 0 ? undefined : { ids : ys.flatMap( x => x.ids ), defects : ys.flatMap( x => x.defects ), touching : ys.flatMap( x => x.touching ?? x.ids ) };
    }

    // The sum of what several rounds left undone (null when none of them is a round).
    private static addFillets( xs : Array<Fillets | undefined> ) : Fillets | undefined {
        const ys = xs.filter( (x) : x is Fillets => x != null );
        if (ys.length == 0) return undefined;
        return { failed : ys.reduce( (a, x) => a + x.failed, 0 ), skipped : ys.reduce( (a, x) => a + x.skipped, 0 ), reduced : ys.reduce( (a, x) => a + x.reduced, 0 ),
                 unmatched : ys.flatMap( x => x.unmatched ?? [] ) };
    }

    private static faceName( f : BrepFace, index : number ) : string {
        return f.name != null && f.name != "" ? f.name : "face" + index;
    }

    public static edgeName( a : string, b : string ) : string {
        return a < b ? a + "|" + b : b + "|" + a;
    }

    // A glob pattern ("*" for any run of characters) as an anchored regular expression.
    public static pattern( glob : string ) : RegExp {
        return new RegExp( "^" + glob.split( "*" ).map( s => s.replace( /[.+?^${}()|[\]\\]/g, "\\$&" ) ).join( ".*" ) + "$" );
    }

    // Persistent names of a Boolean result's faces (see the class comment).
    private static names( r : BooleanResult, leafName : (solid : number, face : number) => string, half : (solid : number, face : number) => boolean = () => false ) : Array<string> {
        const n = r.faces.length;
        const base : Array<string> = new Array( n ).fill( "" );
        r.faces.forEach( (f, k) => { if (f.solid >= 0) base[k] = leafName( f.solid, f.face ); } );
        // fillets: blends are added in the order of `fillets`, after the trimmed faces
        const firstBlend = r.faces.findIndex( f => f.solid < 0 );
        r.fillets.forEach( (fl, k) => {
            const c = r.curves[fl.curve];
            base[firstBlend + k] = "round(" + Model.edgeName( leafName( c.solids[0], c.faces[0] ), leafName( c.solids[1], c.faces[1] ) ) + ")";
        } );
        // corners: after the faces their fillets join
        const adjacent = Model.adjacency( r );
        for (const c of r.corners) {
            const around = new Set<string>();
            for (const fi of c.faces) for (const g of adjacent[fi]) {
                const m = /^round\((.*)\)$/.exec( base[g] );
                if (m != null) m[1].split( "|" ).forEach( x => around.add( x ) );
            }
            const name = "corner(" + Array.from( around ).sort().join( "|" ) + ")";
            c.faces.forEach( (fi, k) => { base[fi] = c.faces.length > 1 ? name + "." + k : name; } );
        }
        r.faces.forEach( (f, k) => { if (base[k] == "") base[k] = f.name != "" ? f.name : "face" + k; } );
        // pieces of one face: by decreasing area, then by their centroids
        const area = new Array( n ).fill( 0 ), centroid = r.faces.map( () => [0, 0, 0] as Point );
        r.mesh.triangles.forEach( (t, k) => {
            const a = r.mesh.vertices[t[0]], b = r.mesh.vertices[t[1]], c = r.mesh.vertices[t[2]];
            const ar = 0.5 * Vec.norm( Vec.cross( Vec.sub( b, a ), Vec.sub( c, a ) ) ), f = r.faceOf[k];
            area[f] += ar;
            centroid[f] = Vec.add( centroid[f], Vec.mul( ar / 3, Vec.add( a, Vec.add( b, c ) ) ) );
        } );
        const groups = new Map<string, Array<number>>();
        base.forEach( (b, k) => { let g = groups.get( b ); if (g == null) groups.set( b, g = [] ); g.push( k ); } );
        const split = Array.from( groups.entries() ).filter( ([, g]) => {
            if (g.length < 2) return false;
            // the halves of one side round a circle, each whole, are that one face (#122)
            const leaves = new Set( g.map( k => r.faces[k].solid + ":" + r.faces[k].face ) );
            return !(leaves.size == g.length && g.every( k => r.faces[k].solid >= 0 && half( r.faces[k].solid, r.faces[k].face ) ));
        } );
        // The pieces are told apart first by where they sit among the other faces, then by their geometry (#554, #359),
        // as V. Capoyleas, X. Chen, C. M. Hoffmann (CAD 28(1), 1996, §3.2: the reduced topological context, then the
        // geometry) and D. Marcheix ("A persistent naming of shells", 2006, §5.2.1: the neighbours' ancestor faces) do.
        // Where they sit: colour refinement over the faces' adjacency (B. Weisfeiler, A. Leman, "The reduction of a graph
        // to canonical form and the algebra which appears therein", NTI 2(9), 1968), starting from the names before
        // "#k". Each round a face's class becomes its class with the classes of its neighbours, until the pieces of
        // every split face are told apart or the classes stop splitting. The classes come from names and adjacency
        // only, so an edit that keeps the faces and their neighbours keeps the order, where areas or positions can
        // trade places (a spoke turned a few degrees, two equal pieces whose areas differ in their last bits).
        // Classes are compared as numbers, never as text: a class's number is its place among all the classes, and
        // a face added elsewhere shifts those places without changing their order, so it does not reorder these pieces.
        const order = <T>(xs : Array<T>, less : (a : T, b : T) => number) : Map<number, number> => {
            const sorted = xs.map( (x, k) => ({ x : x, k : k }) ).sort( (a, b) => less( a.x, b.x ) );
            const out = new Map<number, number>();
            let c = -1, prev : { x : T } | null = null;
            sorted.forEach( e => { if (prev == null || less( prev.x, e.x ) != 0) c++; out.set( e.k, c ); prev = e; } );
            return out;
        };
        const byText = (a : string, b : string) : number => a < b ? -1 : a > b ? 1 : 0;
        const byNumbers = (a : Array<number>, b : Array<number>) : number => {
            for (let i = 0; i < Math.min( a.length, b.length ); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d != 0) return d; }
            return a.length - b.length;
        };
        let cls = order( base, byText );
        const classOf = (k : number) : number => cls.get( k ) ?? 0;
        const apart = () => split.every( ([, g]) => new Set( g.map( classOf ) ).size == g.length );
        for (let count = new Set( cls.values() ).size; !apart(); ) {
            // its own class first, so a round only splits classes and never reorders two it has told apart
            cls = order( adjacent.map( (around, k) => [classOf( k ), ...Array.from( around, classOf ).sort( (a, b) => a - b )] ), byNumbers );
            const next = new Set( cls.values() ).size;
            if (next == count) break;
            count = next;
        }
        // each face's area and centroid, by face
        const shape = new Map<number, Array<number>>();
        centroid.forEach( (c, k) => { const a = Number( area[k] ); shape.set( k, [-a, ...c.map( x => a > 0 ? x / a : 0 )] ); } );
        const out = base.slice();
        for (const [name, g] of split) {
            // Then, among pieces no class tells apart (mirror images), by decreasing area, then by centroid (x, y, z).
            // Areas, or centroids along an axis, that agree to PIECE_TIE are tied, so that two equal pieces (equal up to
            // the mesh and the last bits of a sum) fall to the next key; the centroid's tolerance is relative to the
            // face's size (the square root of its area).
            const key = (k : number) : Array<number> => shape.get( k ) ?? [0, 0, 0, 0];
            const size = Math.sqrt( g.reduce( (s, k) => s - (key( k )[0] ?? 0), 0 ) );
            g.sort( (p, q) => {
                if (classOf( p ) != classOf( q )) return classOf( p ) - classOf( q );
                const a = key( p ), b = key( q );
                for (let i = 0; i < 4; i++) {
                    const x = a[i] ?? 0, y = b[i] ?? 0;
                    if (Math.abs( x - y ) > PIECE_TIE * (i == 0 ? Math.max( Math.abs( x ), Math.abs( y ) ) : size)) return x - y;
                }
                return p - q;
            } );
            g.forEach( (k, j) => { out[k] = name + "#" + String( j + 1 ); } );
        }
        return out;
    }

    // to 9 significant digits, for the verdict's details
    private static round( x : number ) : number {
        return x == 0 ? 0 : Number( x.toPrecision( 9 ) );
    }

    // For each face, the faces it shares a mesh edge with.
    private static adjacency( r : BooleanResult ) : Array<Set<number>> {
        const out = r.faces.map( () => new Set<number>() );
        const owner = new Map<string, number>();
        r.mesh.triangles.forEach( (t, k) => {
            for (let x = 0; x < 3; x++) {
                const a = t[x], b = t[(x + 1) % 3], key = a < b ? a + "," + b : b + "," + a;
                const o = owner.get( key );
                if (o == null) owner.set( key, r.faceOf[k] );
                else if (o != r.faceOf[k]) { out[o].add( r.faceOf[k] ); out[r.faceOf[k]].add( o ); }
            }
        } );
        return out;
    }

    // ---------- lattices ----------

    // A solid's lattice infill (`Implicit.infill`), with the wall graded along an axis of the solid's bounding box.
    private static lattice( id : string, f : Extract<ModelFeature, { type : "lattice" }>, solid : BooleanResult, names : Array<string>, num : (v : ModelValue, what : string) => number ) : ModelLattice {
        const patterns : Array<LatticePattern> = ["gyroid", "schwarz-p", "diamond", "bcc", "octet", "cubic"];
        if (!patterns.includes( f.pattern )) throw new Error( `Model: the lattice "${id}" has an unknown pattern "${String( f.pattern )}" (${patterns.join( ", " )})` );
        const cell = num( f.cell, `"${id}" cell` ), wall = num( f.wall, `"${id}" wall` ), skin = num( f.skin ?? 0, `"${id}" skin` );
        const blend = num( f.blend ?? 0, `"${id}" blend` );
        if (!(cell > 0) || !(wall > 0) || !(wall < cell)) throw new Error( `Model: the lattice "${id}" needs 0 < wall < cell` );
        if (!(skin >= 0) || !(blend >= 0)) throw new Error( `Model: the lattice "${id}" needs a skin and a blend of 0 or more` );
        if (!solid.report.manifold.closedManifold) throw new Error( `Model: the lattice "${id}" fills "${f.of}", which is not a closed solid` );
        let to = wall, grade : number | ((p : Point) => number) = wall;
        if (f.grade != null) {
            const ax = ["x", "y", "z"].indexOf( f.grade.axis );
            if (ax < 0) throw new Error( `Model: the lattice "${id}" grades along x, y or z, not "${String( f.grade.axis )}"` );
            to = num( f.grade.to, `"${id}" grade` );
            if (!(to > 0) || !(to < cell)) throw new Error( `Model: the lattice "${id}" needs 0 < grade.to < cell` );
            const bb = solid.mesh.boundingBox(), lo = bb.min[ax], hi = bb.max[ax];
            grade = (p : Point) => wall + (to - wall) * Math.max( 0, Math.min( 1, (p[ax] - lo) / (hi - lo) ) );
        }
        const size = f.size == null ? Math.min( cell / 8, skin > 0 ? skin / 1.5 : Infinity, Math.min( wall, to ) / 3 ) : num( f.size, `"${id}" size` );
        if (!(size > 0)) throw new Error( `Model: the lattice "${id}" needs a positive size` );
        const open = (f.open ?? []).map( Model.pattern );
        (f.open ?? []).forEach( (g, k) => {
            if (!names.some( n => open[k].test( n ) )) throw new Error( `Model: the lattice "${id}" opens "${g}", which names no face of "${f.of}"` );
        } );
        const openFace = names.map( n => open.some( re => re.test( n ) ) );
        const mesh = Implicit.infill( solid.mesh, { pattern : f.pattern, cell : cell, wall : grade, skin : skin, blend : blend, size : size,
                                                    open : open.length == 0 ? undefined : solid.faceOf.map( k => openFace[k] ) } );
        const volume = mesh.signedVolume();
        const pieces = mesh.pieces();
        return { mesh : mesh, pattern : f.pattern, cell : cell, wall : [wall, to], skin : skin, volume : volume, fraction : volume / solid.report.volume,
                 bodies : pieces.filter( p => p.volume > 0 ).length, voids : pieces.filter( p => p.volume < 0 ).length, size : size };
    }

    // ---------- verdict ----------

    // A shell's thinnest wall on the result: the smallest distance from a vertex of the inside faces to the outside
    // faces, measured on the mesh up to twice the thickness.
    private static wall( r : BooleanResult, s : Shelled, leafName : (solid : number, face : number) => string ) : ModelWall {
        const within = (k : number, range : [number, number]) => k >= range[0] && k < range[1];
        const open = new Set( s.open );
        const side = r.faces.map( () => 0 );    // 1 outside, -1 inside, 0 neither
        r.faces.forEach( (f, k) => {
            if (f.solid < 0) return;
            if (within( f.solid, s.inside )) side[k] = -1;
            else if (within( f.solid, s.outside ) && !open.has( leafName( f.solid, f.face ) )) side[k] = 1;
        } );
        const firstBlend = r.faces.findIndex( f => f.solid < 0 );
        r.fillets.forEach( (fl, k) => {
            const c = r.curves[fl.curve];
            // a fillet along an open face's edge rounds the rim: it is neither side
            if ([0, 1].some( j => open.has( leafName( c.solids[j], c.faces[j] ) ) )) return;
            if (c.solids.some( x => within( x, s.inside ) )) side[firstBlend + k] = -1;
            else if (c.solids.every( x => within( x, s.outside ) )) side[firstBlend + k] = 1;
        } );
        const from : Array<number> = [], to : Array<number> = [];
        r.faceOf.forEach( (f, t) => { if (side[f] < 0) from.push( t ); else if (side[f] > 0) to.push( t ); } );
        return { shell : s.id, thickness : s.thickness, thinnest : Wall.thinnest( r.mesh, from, to, 2 * s.thickness ).distance };
    }

    // How thin a shell's measured wall may be against the thickness asked: the mesh's chords cut inside curved faces.
    public static WALL_TOLERANCE = 0.03;

    /**
     * The verdict on a result (see `ModelVerdict`): buildable, unproven or visual, with the checks and their reasons.
     * Any B-rep result can be judged, a recipe's as well as a document's; `walls` and `lattice` come from a document's
     * shells and lattice output, `sweeps` from its sweeps (a fold in any makes the model visual, #134), `operands` is
     * how many solids the result is a Boolean of (with two or more, its intersections are proven complete only by a
     * certificate, `BooleanOptions.certify`).
     */
    public static verdict( r : BooleanResult, machine? : string | Machine, walls : Array<ModelWall> = [], lattice? : ModelLattice, inner? : Fillets, sweeps? : Sweeps, operands = 1 ) : ModelVerdict {
        const v = lattice != null ? Model.latticeVerdict( lattice, machine ) : Model.solidVerdict( r, machine, walls, inner, operands );
        if (sweeps == null || sweeps.ids.length == 0) return v;
        const round = (p : Point) => "(" + p.map( x => +x.toFixed( 2 ) ).join( ", " ) + ")";
        const say = (d : ModelDefect) => d.proven
            ? `the sweep "${d.feature}" folds over near ${round( d.at )}: its rail bends with a radius of ${d.radius.toPrecision( 3 )} and its section reaches ${d.reach.toPrecision( 3 )} towards the bend's centre, so the swept shape passes through itself`
            : `the sweep "${d.feature}" is not proven free of folds near ${round( d.at )} (within rounding of folding: its rail bends with a radius of ${d.radius.toPrecision( 3 )})`;
        const ds = sweeps.defects, folds = ds.filter( d => d.proven ), ids = sweeps.ids.map( x => `"${x}"` ).join( ", " );
        // a fold proven fails the check; one only not ruled out leaves it passed, unproven
        const fold : ModelCheck = { name : "fold", passed : folds.length == 0, proven : ds.length == 0,
            detail : ds.length == 0 ? `no sweep folds (proven: ${ids})` : ds.map( say ).join( "; " ) };
        // the fold check is local: a sweep's rail coming back near itself is ruled out only where its sections lie in
        // parallel planes that the rail rises through (`ProfileSweep.build`'s `separate`)
        const touching = sweeps.touching ?? sweeps.ids, one = touching.length == 1, tids = touching.map( x => `"${x}"` ).join( ", " );
        const contact : ModelCheck = touching.length == 0
            ? { name : "self-contact", passed : true, proven : true, detail : `no sweep passes through itself (proven: ${ids}, its sections in parallel planes along the rail)` }
            : { name : "self-contact", passed : true, proven : false,
                detail : `${one ? "the sweep" : "the sweeps"} ${tids} ${one ? "is" : "are"} not proven free of passing through ${one ? "itself" : "themselves"} further along the rail (only folds in the rail's bends are proven)` };
        return { ...Model.judge( v.checks.concat( [fold, contact] ), v.reasons ), notes : v.notes, makeable : v.makeable, defects : v.defects.concat( ds ) };
    }

    /**
     * The kind and reasons of a verdict from its checks: visual with a failed one (the failed ones are the reasons),
     * else unproven with one passed without a proof (those are the reasons), else buildable (`passing`, the reasons
     * then).
     */
    public static judge( checks : Array<ModelCheck>, passing : Array<string> = ["passes every check"] ) : Pick<ModelVerdict, "kind" | "reasons" | "checks" | "unproven"> {
        const failed = checks.filter( c => !c.passed ), unproven = checks.filter( c => c.passed && c.proven === false ).map( c => c.detail );
        return { kind : failed.length > 0 ? "visual" : unproven.length > 0 ? "unproven" : "buildable",
            reasons : failed.length > 0 ? failed.map( c => c.detail ) : unproven.length > 0 ? unproven : passing, checks : checks, unproven : unproven };
    }

    // The verdict on a solid result (not a lattice), its fold checks aside.
    private static solidVerdict( r : BooleanResult, machine : string | Machine | undefined, walls : Array<ModelWall>, inner : Fillets | undefined, operands : number ) : ModelVerdict {
        const m = r.report.manifold;
        // the fillets of the rounded operands count with the result's own
        const fFailed = r.report.filletsFailed + (inner?.failed ?? 0), fSkipped = r.report.filletsSkipped + (inner?.skipped ?? 0);
        const checks : Array<ModelCheck> = [
            { name : "closed", passed : m.closedManifold, detail : m.closedManifold ? "every edge joins exactly two faces" : "the surface has open or non-manifold edges" },
            { name : "outward", passed : r.report.volume > 0, detail : r.report.volume > 0 ? "the faces face out (volume " + Model.round( r.report.volume ) + ")" : "the volume is not positive: the faces face in, or there is no solid" },
            { name : "fillets", passed : fFailed == 0 && fSkipped == 0,
              detail : fFailed + fSkipped == 0 ? "every requested fillet is in place" : `${fFailed} fillet(s) too large and ${fSkipped} left sharp at corners` },
        ];
        // a round rule that selects no edge (#79)
        const unmatched = inner?.unmatched ?? [];
        if (unmatched.length > 0) checks.push( { name : "round rules", passed : false,
            detail : `${unmatched.length == 1 ? "a round rule selects" : unmatched.length + " round rules select"} no edge: ${unmatched.join( ", " )}` } );
        for (const w of walls) {
            const ok = w.thinnest >= w.thickness * (1 - Model.WALL_TOLERANCE);
            checks.push( { name : "wall", passed : ok, detail : `the shell "${w.shell}" is ${Model.round( w.thinnest )} thick at its thinnest (${w.thickness} asked)` } );
        }
        const notes : Array<string> = [];
        // fillets made smaller to keep clear of each other are in place, so the model stays buildable; it is said
        const reduced = (r.report.filletsReduced ?? 0) + (inner?.reduced ?? 0);
        if (reduced > 0) notes.push( `${reduced} fillet(s) made smaller than asked, so that they keep clear of each other on a face they share` );
        const cert = r.report.certificate;
        if (cert != null) notes.push( cert.unproven.length == 0
            ? `every intersection is proven complete (${cert.pairs} pairs of faces)`
            : `${cert.unproven.length} of ${cert.pairs} pairs of faces are not proven free of missed intersections (near tangency, or a small loop could hide there)` );
        // a Boolean of two solids or more: its intersections are proven complete by a certificate only
        if (operands > 1) checks.push( { name : "intersections", passed : true, proven : cert != null && cert.unproven.length == 0,
            detail : cert == null ? `the intersections of the ${operands} operands are not proven complete (evaluate with certify to prove them)`
                : cert.unproven.length == 0 ? `every intersection of the ${operands} operands is proven complete (${cert.pairs} pairs of faces)`
                : `${cert.unproven.length} of ${cert.pairs} pairs of faces are not proven free of missed intersections (near tangency, or a small loop could hide there)` } );
        let makeable : MakeableReport | undefined;
        if (machine != null && checks[0].passed) {
            const mk = makeable = Makeable.check( r.mesh, machine );
            notes.push( ...mk.notes );
            checks.push( { name : "makeable", passed : mk.makeable, detail : mk.makeable ? "makeable on " + mk.machine.name : mk.issues.join( " " ) } );
        }
        return { ...Model.judge( checks ), notes : notes, makeable : makeable, defects : [] };
    }

    // A lattice is judged on its mesh: closed, outward, its thinnest wall against the machine's, and makeable. It is a
    // mesh, not a B-rep: it goes out as STL (or OBJ), not STEP.
    private static latticeVerdict( l : ModelLattice, machine? : string | Machine ) : ModelVerdict {
        const m = l.mesh.checkClosedManifold();
        const checks : Array<ModelCheck> = [
            { name : "closed", passed : m.closedManifold, detail : m.closedManifold ? `the lattice's surface is closed (genus ${m.genus})` : "the lattice's surface has open or non-manifold edges" },
            { name : "outward", passed : l.volume > 0, detail : l.volume > 0 ? `the faces face out (volume ${l.volume.toFixed( 1 )}, ${(100 * l.fraction).toFixed( 1 )}% of the solid)` : "the lattice has no volume" },
        ];
        // a wall thinner than two grid steps can fall between samples and break through
        const thinnest = Math.min( l.wall[0], l.wall[1] );
        checks.push( { name : "resolution", passed : l.size <= 0.5 * thinnest,
                       detail : `meshed on a grid of ${Model.round( l.size )}` + (l.size <= 0.5 * thinnest ? `, fine enough for walls of ${thinnest}` : `, too coarse for walls of ${thinnest}: they may break through (use ${Model.round( thinnest / 3 )} or less)`) } );
        checks.push( { name : "one piece", passed : l.bodies == 1, detail : l.bodies == 1 ? "the lattice is one piece" : `the lattice falls into ${l.bodies} pieces: the loose ones would fall out` } );
        // sealed voids trap a resin printer's resin and a powder bed's powder; a filament printer does not mind them
        const mc = machine == null ? null : typeof machine == "string" ? Makeable.MACHINES[machine] : machine;
        const drains = mc != null && mc.drains === true;
        checks.push( { name : "drains", passed : l.voids == 0 || !drains,
                       detail : l.voids == 0 ? "no sealed voids: every cavity opens to the outside" :
                                `${l.voids} sealed void(s) inside the skin` + (drains ? `: the ${mc.name}'s material would be trapped; open a face of the skin` : " (no harm on this process)") } );
        const notes : Array<string> = [];
        let makeable : MakeableReport | undefined;
        if (machine != null && m.closedManifold) {
            const mk = makeable = Makeable.check( l.mesh, machine );
            notes.push( ...mk.notes );
            const min = mk.machine.minWall;
            checks.push( { name : "lattice wall", passed : thinnest >= min, detail : `the lattice's walls are ${thinnest} at their thinnest (${mk.machine.name} needs ${min})` } );
            checks.push( { name : "makeable", passed : mk.makeable, detail : mk.makeable ? "makeable on " + mk.machine.name : mk.issues.join( " " ) } );
        }
        return { ...Model.judge( checks, ["passes every check (a mesh: export it as STL)"] ), notes : notes, makeable : makeable, defects : [] };
    }

    // ---------- hashing ----------

    // JSON with sorted keys and numbers in full precision: the same value always gives the same text.
    public static canonical( v : unknown ) : string {
        if (v === null || v === undefined) return "null";
        if (typeof v == "number") return Object.is( v, -0 ) ? "0" : JSON.stringify( v );
        if (typeof v == "string" || typeof v == "boolean") return JSON.stringify( v );
        if (Array.isArray( v )) return "[" + v.map( Model.canonical ).join( "," ) + "]";
        const o = v as { [k : string] : unknown };
        return "{" + Object.keys( o ).filter( k => o[k] !== undefined ).sort().map( k => JSON.stringify( k ) + ":" + Model.canonical( o[k] ) ).join( "," ) + "}";
    }

    // A 64-bit FNV-1a hash of a string, as 16 hex digits (two 32-bit halves with different offsets).
    public static hash( s : string ) : string {
        let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt( i );
            h1 = Math.imul( h1 ^ c, 0x01000193 ) >>> 0;
            h2 = Math.imul( h2 ^ c, 0x01000193 ^ 0x2c1b3c6d ) >>> 0;
        }
        return h1.toString( 16 ).padStart( 8, "0" ) + h2.toString( 16 ).padStart( 8, "0" );
    }
}

// a feature that failed to build, as the cache keeps it
class ModelFailure {
    constructor( public readonly error : Error ) {}
}
