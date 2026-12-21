// Sketches in a model document (#323): a sketch (packages/sketch, #322) solved at the model's parameters, its closed
// regions made the profiles of extrusions, revolves and sweeps, and its measured values made parameters.
//
// The project's rule is "build flat on a plane, then move the plane": a sketch is drawn in its own (u, v) and knows
// nothing of where it is; its `plane` places what is built from it. Its side faces are named by its curves (decision
// D4 of #197): the face of curve `a` of the sketch `sk`, extruded by the feature `boss`, is `boss.sk.a`, and inserting
// a curve renames no other face.
//
// Nothing is hidden (the node catalogue's decision 7): a sketch that does not solve, whose recorded orientation
// flipped, that the document requires fully constrained and is not, whose curves cross or leave an end open, fails
// with its reason named; a partial sketch (decision D5) builds, and its report says how many degrees of freedom are
// left and which dimensions would fix them.

import { publishedOf, sketchRegions, solveSketch, SketchError, arcMiddle, type Check, type Loop, type MissingDimension, type SketchDocument,
    type SketchRegions, type SketchResult } from "nurbs-ts/sketch";
import { Fdlibm } from "../core/Fdlibm.js";
import { ProfilePath, ProfileSegmentSpec, ProfileSpec } from "../solid/Extrusion.js";
// the model's ModelValue and ModelPoint (Model.ts), written out here so that this file does not import Model.ts, which
// imports it (an import cycle, counted by audit:tools)
type ModelValue = number | string;
type ModelPoint = [ModelValue, ModelValue, ModelValue];

/**
 * A sketch of a model document: the sketch document (written in code, #322), values for its parameters (numbers or
 * expressions over the model's parameters; a parameter left out keeps the document's value), the plane it is placed on
 * (origin and two axes at right angles; by default the plane z = 0, u along x and v along y), and whether it must be
 * fully constrained (the document flag of decision D5, which 507's models set).
 */
export interface ModelSketch {
    document : SketchDocument;
    params? : { [name : string] : ModelValue };
    plane? : { origin : ModelPoint, x : ModelPoint, y : ModelPoint };
    requireFull? : boolean;
}

/** A profile taken from a sketch of the document (`ModelDocument.sketches`), in place of a profile written out. */
export interface ModelSketchProfile { sketch : string }

/**
 * A parameter measured on a solved sketch (#323, a published output): a dimension's measured value by its id
 * (`"width"`), a point's coordinate (`"P.u"`, `"P.v"`), a circle's or an arc's radius (`"c.r"`), or the angle of an
 * arc's start or end about its centre, in degrees from the u axis (`"b.start"`, `"b.end"`).
 */
export interface ModelMeasure { sketch : string, measure : string }

/** A sketch solved at the model's parameters: the values it was solved at, the solve, and its closed regions. */
export interface SolvedSketch {
    id : string;
    document : SketchDocument;
    values : { [name : string] : number };
    result : SketchResult;
    regions : SketchRegions;
}

/**
 * How a sketch of the model solved, in brief, for the editor and the report: its status and state, the degrees of
 * freedom left, the dimensions that would fix them, the orientations that flipped, what the checks found, the curves
 * in no closed loop, how many regions it has, and all that in a sentence.
 */
export interface ModelSketchReport {
    status : SketchResult["status"];
    state : SketchResult["state"];
    freedom : number;
    missing : ReadonlyArray<MissingDimension>;
    flips : Array<string>;
    checks : ReadonlyArray<Check>;
    loose : SketchRegions["loose"];
    regions : number;
    message : string;
}


/** A sketch's diagnosis (@nurbs-ts/sketch's `SketchResult.diagnosis`): its redundant and conflicting constraints, its free directions. */
export type SketchDiagnosis = SketchResult["diagnosis"];

/**
 * Solves a sketch of the document at the values given (`value` evaluates a number or an expression over the model's
 * parameters). Throws for a document that cannot be read, a value for a parameter the sketch does not have, or a
 * plane given in a document. `diagnosis`, for a preview while a value moves (#650): an earlier solve's diagnosis of the
 * same drawing, reused as it is (`SolveSketchOptions.diagnosis` of @nurbs-ts/sketch).
 */
function solve( id : string, s : ModelSketch, value : (v : ModelValue, what : string) => number, diagnosis? : SketchDiagnosis ) : SolvedSketch {
    // a document read from JSON is checked, though its type says it is there
    const given : unknown = s, inner : unknown = typeof given == "object" && given != null ? (given as { document? : unknown }).document : undefined;
    if (typeof inner != "object" || inner == null)
        throw new Error( `Model: the sketch "${id}" has no document` );
    const own = s.document.params ?? {};
    const values : { [name : string] : number } = Object.create( null ) as { [name : string] : number };
    for (const [k, v] of Object.entries( own )) values[k] = v;
    for (const [k, v] of Object.entries( s.params ?? {} )) {
        if (!Object.prototype.hasOwnProperty.call( own, k ))
            throw new Error( `Model: the sketch "${id}" is given "${k}", which is not one of its parameters (${Object.keys( own ).join( ", " ) || "none"})` );
        values[k] = value( v, `the sketch "${id}"'s parameter "${k}"` );
    }
    const doc = s.requireFull === true ? { ...s.document, requireFull : true } : s.document;
    let result : SketchResult, regions : SketchRegions;
    try {
        result = solveSketch( doc, diagnosis != null ? { params : values, diagnosis : diagnosis } : { params : values } );
        regions = sketchRegions( doc, result );
    } catch (e) {
        if (e instanceof SketchError || (e instanceof Error && e.name == "SketchError"))
            throw withCause( `Model: the sketch "${id}" cannot be read: ${e.message}`, e );
        throw e;
    }
    return { id : id, document : doc, values : { ...values }, result : result, regions : regions };
}

/** Why a solved sketch cannot be built from, in words, or null when it solved. */
function failure( s : SolvedSketch ) : string | null {
    const r = s.result;
    switch (r.status) {
        case "solved": return null;
        case "flipped": return `the sketch "${s.id}" solved the other way round at ${r.flips.map( f => f.name ).join( ", " )}: a dimension asks for the mirror figure; change the dimension or redraw that part`;
        case "not-fully-constrained": return `the sketch "${s.id}" must be fully constrained and has ${String( r.freedom )} degree${r.freedom == 1 ? "" : "s"} of freedom left${missingText( r )}`;
        case "conflict": return `the sketch "${s.id}" has constraints in conflict${groupsText( r, "conflict" )}`;
        case "not-converged": return `the sketch "${s.id}" did not solve (no solution was found from its drawing); check its dimensions`;
    }
}

/**
 * The profiles of a solved sketch, one per closed region, its paths named `name` (the sketch's own id, so that a side
 * face is `{feature}.{name}.{curve}`) and each segment by its curve's id. Throws, naming them, when its curves cross,
 * when a curve is in no closed loop, or when it has no closed region.
 */
function profiles( s : SolvedSketch, name : string ) : Array<ProfileSpec> {
    const fail = failure( s );
    if (fail != null) throw new Error( `Model: ${fail}` );
    const crossings = s.result.checks.filter( c => c.kind == "crossing" );
    for (const c of crossings.slice( 0, 1 )) {
        throw new Error( `Model: the sketch "${s.id}" has curves that ${c.contact == "overlap" ? "overlap" : c.contact == "touch" ? "touch" : "cross"}: ${c.curves[0]} and ${c.curves[1]} at (${String( c.at[0] )}, ${String( c.at[1] )})`
            + `${crossings.length > 1 ? ` (and ${String( crossings.length - 1 )} more)` : ""}; a profile must not cross itself` );
    }
    if (s.regions.loose.length > 0) {
        const open = s.regions.loose.filter( l => l.why == "open" ).map( l => l.curve ), branch = s.regions.loose.filter( l => l.why == "branch" ).map( l => l.curve );
        const parts = [open.length > 0 ? `${open.join( ", " )} ${open.length == 1 ? "does" : "do"} not close (an end where no curve goes on)` : "",
            branch.length > 0 ? `${branch.join( ", " )} meet three or more at one point` : ""].filter( x => x != "" );
        throw new Error( `Model: the sketch "${s.id}" has curves in no closed loop: ${parts.join( "; " )}; close the loop, or make them auxiliary` );
    }
    if (s.regions.regions.length == 0) throw new Error( `Model: the sketch "${s.id}" has no closed region to build from` );
    return s.regions.regions.map( r => ({ outer : path( r.outer, name ), ...(r.holes.length > 0 ? { holes : r.holes.map( h => path( h, name ) ) } : {}) }) );
}

/** A value measured on a solved sketch (`ModelMeasure`). Throws for a measure the sketch does not have, or a sketch that failed. */
function measure( s : SolvedSketch, what : string ) : number {
    const fail = failure( s );
    if (fail != null) throw new Error( `Model: "${s.id}.${what}" cannot be measured: ${fail}` );
    const r = s.result;
    const dim = r.constraints.find( c => c.id == what && c.measured != null );
    if (dim != null) return dim.measured as number;
    const dot = what.lastIndexOf( "." );
    const id = dot < 0 ? what : what.slice( 0, dot ), part = dot < 0 ? "" : what.slice( dot + 1 );
    const p = Object.prototype.hasOwnProperty.call( r.points, id ) ? r.points[id] : undefined;
    if (p != null && (part == "u" || part == "v")) return part == "u" ? p[0] : p[1];
    const radius = Object.prototype.hasOwnProperty.call( r.radii, id ) ? r.radii[id] : undefined;
    if (radius != null && part == "r") return radius;
    const e = s.document.entities.find( x => x.id == id );
    if (e != null && e.kind == "arc" && (part == "start" || part == "end")) {
        const c = own( r.points, e.centre ), q = own( r.points, part == "start" ? e.from : e.to );
        if (c !== undefined && q !== undefined) return Fdlibm.atan2( q[1] - c[1], q[0] - c[0] ) * 180 / Math.PI;
    }
    throw new Error( `Model: the sketch "${s.id}" has nothing to measure called "${what}" (a dimension's id, P.u, P.v, c.r, b.start or b.end)` );
}

/** What a solved sketch says, in brief and in a sentence. */
function report( s : SolvedSketch ) : ModelSketchReport {
    const r = s.result;
    const fail = failure( s );
    // freedom decides "fully constrained", whatever the state: a sketch can be redundant and still free (the solver names
    // the redundancy first)
    const free = `${String( r.freedom )} degree${r.freedom == 1 ? "" : "s"} of freedom left${missingText( r )}`;
    const words = r.state == "conflict" ? "in conflict"
        : (r.freedom == 0 ? "fully constrained" : free) + (r.state == "redundant" ? `, with redundant constraints${groupsText( r, "redundant" )}` : "");
    const regions = s.regions.regions.length;
    const message = fail != null ? `Fails: ${fail}.` : `Solved, ${words}; ${String( regions )} closed region${regions == 1 ? "" : "s"}`
        + (s.regions.loose.length > 0 ? `; ${s.regions.loose.map( l => l.curve ).join( ", " )} in no closed loop` : "") + ".";
    return { status : r.status, state : r.state, freedom : r.freedom, missing : r.missing, flips : r.flips.map( f => f.name ), checks : r.checks,
        loose : s.regions.loose, regions : regions, message : message };
}

/** What a sketch document publishes, checked (`publishedOf`), with the reason named when it cannot be read. */
function published( id : string, doc : SketchDocument ) : ReturnType<typeof publishedOf> {
    try { return publishedOf( doc ); }
    catch (e) { throw withCause( `the sketch "${id}" cannot publish: ${e instanceof Error ? e.message : String( e )}`, e ); }
}

// a closed loop as a profile path: its pieces in order, a segment a line, an arc through its middle, a spline through
// its points, a circle a circle
function path( l : Loop, name : string ) : ProfilePath {
    // (a loop has at least one piece: `sketchRegions` makes none empty)
    for (const first of l.pieces.slice( 0, 1 )) {
        if (first.kind == "circle") return { kind : "circle", center : [first.centre[0], first.centre[1]], r : first.radius, id : first.id, name : name };
        const segments : Array<ProfileSegmentSpec> = l.pieces.map( p => {
            if (p.kind == "segment") return { type : "line", to : [p.to[0], p.to[1]], id : p.id };
            if (p.kind == "arc") { const m = arcMiddle( p ); return { type : "arc", via : [m[0], m[1]], to : [p.to[0], p.to[1]], id : p.id }; }
            // a spline as the same points and end directions, so the profile builds the very curve the sketch checked
            // (both call Fit.throughPoints): one side face, named by the spline
            if (p.kind == "spline") {
                const t = p.shape.through;
                return { type : "spline", through : t.slice( 1, t.length - 1 ).map( q => [q[0], q[1]] as [number, number] ), to : [p.to[0], p.to[1]], id : p.id,
                    ...(p.shape.start != null ? { start : [p.shape.start[0], p.shape.start[1]] as [number, number] } : {}),
                    ...(p.shape.end != null ? { end : [p.shape.end[0], p.shape.end[1]] as [number, number] } : {}) };
            }
            throw new Error( `Model: a circle is a loop of its own, not a piece of "${name}"` );
        } );
        return { kind : "path", start : [first.from[0], first.from[1]], segments : segments, name : name };
    }
    throw new Error( `Model: an empty loop in "${name}"` );
}

function missingText( r : SketchResult ) : string {
    if (r.missing.length == 0) return "";
    return `; to fix ${r.missing.length == 1 ? "it" : "them"}, add ${r.missing.map( m => `${m.kind}(${m.of.join( "," )}) = ${short( m.value )}` ).join( ", " )}`;
}

function groupsText( r : SketchResult, kind : "redundant" | "conflict" ) : string {
    const g = r.groups.filter( x => x.kind == kind );
    return g.length == 0 ? "" : ` (${g.map( x => `${x.constraint} with ${x.group.filter( y => y != x.constraint ).join( ", " )}` ).join( "; " )})`;
}

// an error that keeps the one it explains as its cause (the library targets ES2020, whose Error takes no options; as
// ModelError does)
function withCause( message : string, cause : unknown ) : Error {
    const e = new Error( message );
    (e as { cause? : unknown }).cause = cause;
    return e;
}

// a record's own entry, or undefined for a key it does not have
function own<T>( rec : { readonly [key : string] : T }, key : string ) : T | undefined {
    return Object.prototype.hasOwnProperty.call( rec, key ) ? rec[key] : undefined;
}

// a value to 6 significant digits, for a sentence (the report keeps the full value)
function short( v : number ) : string {
    return String( Number( v.toPrecision( 6 ) ) );
}

/** Solving the sketches of a model document, and taking profiles, measures and reports from them. */
export const Sketches = Object.freeze( { solve, failure, profiles, measure, report, published } );
