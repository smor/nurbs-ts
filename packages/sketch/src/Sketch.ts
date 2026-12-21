// Solving a sketch document (#322, docs/research/sketches-proposal.md §3.1 to §3.3): read the document, write its
// constraints as a system of @nurbs-ts/constraints, solve it, diagnose it at the solved point, then check the result.
//
// The unknowns (§3.2). A point has (u, v); a circle a centre point and a radius; an arc a centre and two end points, plus
// the equation "both ends at the same distance from the centre". Coincident, horizontal, vertical, concentric, equal
// radii of two circles and fixed are merges and fixes, eliminated exactly (no equation, no tolerance). The rest are
// equations, each written so that its residual is a length in millimetres near the solution, and so that it is a
// polynomial (or a square root of one) of the coordinates: a distance d is written (|PQ|² − d²) / (2d), which is close to
// |PQ| − d and, unlike it, has a derivative where P and Q start at the same place (docs/constraints.md, "Limits").
// Residuals that need a scale divide by a length read from the recorded drawing, a constant of the document.
//
// Orientations (decision D1 on #197). An equation such as a distance or a tangency has a mirror solution. The equations
// do not choose; the drawing does. At reading, the sketch records the orientation of the drawing: the turn at each
// corner where two curves meet, the side of an arc's chord its centre lies on, the side of a line a tangent circle's
// centre or a dimensioned point lies on, the order of three points tied by distances, and the half turn of each
// dimensioned angle (from its value). After solving, each is read again; one that is clearly the other way is a
// **flip**, and the sketch fails with that named error instead of returning the mirror figure. A sign is recorded and
// judged only when it is clear, beyond SIGN_TOLERANCE (a straight corner is neither way). The solve starts from the
// recorded positions and the result depends only on the document and its parameters, never on an earlier solve, so
// changing a dimension and changing it back gives the same bits.
//
// The checks after solving (§3.3, step 5), each reported and named, never corrected: a segment of no length or a circle
// of no radius (by elimination, when horizontal and vertical merge both ends, or measured); curves of the profile that
// cross or touch where nothing joins them (the crossings of #327); points that coincide or three that are collinear
// with no constraint to explain it ("aligned by chance", Foufou and Michelucci, "Interrogating witnesses for geometric
// constraint solving", Information and Computation 216, 2012, §4.4: the degeneracy is explained when the gradient of its
// polynomial lies in the span of the constraints' gradients, that is, has no part in the kernel of the Jacobian).
//
// Partial sketches are accepted (D5). The report lists the free directions by entity and, for the flexions, one set of
// missing dimensions that would fix them: candidates (segment lengths, radii, angles at corners, distances between
// points, in document order) are taken greedily when their gradient removes a free direction, the rank form of "free
// completion" (Fudos, Hoffmann and Joan-Arinyo, Handbook of Geometric Constraint Systems Principles, 2018, ch. 6).

import { diagnose, Expr as Eq, solve, System, type Diagnosis, type Motion, type SolveResult, type Variable } from "@nurbs-ts/constraints";
import { Degrees } from "../../../dist/core/Degrees.js";
import { Expr as ParamExpr } from "../../../dist/core/Expr.js";
import { Fdlibm } from "../../../dist/core/Fdlibm.js";
import { Crossings, type Crossing, type CrossingCurve } from "../../../dist/eval/Crossings.js";
import { checkConstraint, checkEntity, constraintId, isDimension, isUv, SKETCH_FORMAT, SketchError, type ConstraintSpec, type DimensionSpec,
    type Entity, type SketchDocument, type Uv } from "./Document.js";
import { endDirection, pointOn, simplePieces, splineCurve, type SplineShape } from "./Spline.js";
import { ALIGNED_TOLERANCE, CONTACT_TOLERANCE, EXPLAINED_TOLERANCE, SIGN_TOLERANCE, ZERO_LENGTH } from "./Tolerances.js";

// ---- the result ----------------------------------------------------------------------------------------------------

/** How one constraint or dimension of the document holds. */
export interface ConstraintReport {
    /** Its id (its own or the one made from its words). */
    readonly id : string;
    readonly kind : string;
    /**
     * Held; redundant or in conflict (one too many, see `groups`); not held (a residual above the solver's tolerance);
     * measured (a dimension that reads its value instead of imposing it).
     */
    readonly status : "held" | "redundant" | "conflict" | "not-held" | "measured";
    /** By elimination (exact) or by residual; null for a measured dimension. */
    readonly by : "elimination" | "residual" | null;
    /** The largest absolute residual of its equations (mm), 0 when held by elimination. */
    readonly residual : number;
    /** A dimension's value (mm or degrees), as the document gives it evaluated; null for a constraint. */
    readonly value : number | null;
    /** A dimension's value measured on the solved sketch; null for a constraint. */
    readonly measured : number | null;
}

/** A group of constraints tied together (a fundamental circuit, @nurbs-ts/constraints `diagnose`), by document ids. */
export interface GroupReport {
    readonly kind : "redundant" | "conflict";
    /** The latest of the group in document order: the one too many. */
    readonly constraint : string;
    /** Every constraint of the group, in document order. */
    readonly group : readonly string[];
}

/** How an entity moves in a free direction. */
export type EntityMove =
    | { readonly entity : string; readonly du : number; readonly dv : number; readonly along : string | null }
    | { readonly entity : string; readonly dr : number };

/** A free direction of the sketch, by entity: the shape can change this way without breaking a constraint. */
export interface FreeDirection {
    /** The entity whose coordinate leads the direction (it moves by exactly 1 in that coordinate). */
    readonly lead : string;
    /** The entities that move, with their rates. A point that lies on a curve by an `on` constraint and slides along it names it. */
    readonly moves : readonly EntityMove[];
}

/** An orientation recorded from the drawing (D1), and what it is at the solution. */
export interface SignReport {
    /**
     * What it is: the turn at a corner, the side of an arc's chord its centre is on, a side of a line, two arcs touching
     * outside (+1) or inside (−1) at a shared end, three points' order, an angle's half turn.
     */
    readonly kind : "corner" | "arc" | "side" | "touch" | "triangle" | "angle";
    /** A name for it, by the entities it reads: `corner(a|b)`, `arc(b)`, `side(c|d)`, `triangle(A|B|C)`, `angle(a,b)`. */
    readonly name : string;
    /** The constraints and entities that it concerns, by id. */
    readonly of : readonly string[];
    /** +1 or −1, as drawn (or, for an angle, as its value says). */
    readonly recorded : number;
    /** Its relative value at the solution (a sine or a cosine): same sign as `recorded` when kept. */
    readonly value : number;
    /** Kept, flipped (clearly the other way), or degenerate (too close to zero to say). */
    readonly state : "kept" | "flipped" | "degenerate";
}

/** A check after solving that found something (never corrected, only named). */
export type Check =
    | { readonly kind : "zero-length"; readonly entity : string; readonly by : "elimination" | "measure"; readonly constraints : readonly string[]; readonly length : number }
    | { readonly kind : "zero-radius" | "negative-radius"; readonly entity : string; readonly radius : number }
    | { readonly kind : "crossing"; readonly curves : readonly [string, string]; readonly contact : "cross" | "touch" | "end" | "overlap"; readonly at : Uv }
    | { readonly kind : "not-checked"; readonly entity : string; readonly size : number }
    | { readonly kind : "coincident-by-chance"; readonly points : readonly [string, string] }
    | { readonly kind : "aligned-by-chance"; readonly points : readonly [string, string, string] };

/** A dimension that would remove one free direction, ready to add to the document (with the value measured now). */
export interface MissingDimension {
    readonly kind : "length" | "radius" | "angle" | "distance";
    readonly of : readonly string[];
    /** Its value on the solved sketch. */
    readonly value : number;
    /**
     * An id to give it, only when the id it would get by default (`length(a)`) is taken already, for example by a
     * measured dimension of the same thing: then `length_a`, `length_a_2`, … , the first one free.
     */
    readonly id? : string;
}

/** The overall state, in the words of D7: free (n degrees), fully constrained, redundant, in conflict. */
export type SketchState = "free" | "full" | "redundant" | "conflict";

/** The result of solving a sketch. */
export interface SketchResult {
    /**
     * Solved; flipped (a recorded orientation is the other way: the named error of D1, see `flips`); not fully
     * constrained (the document requires it, D5); conflict or not converged (as the solver says).
     */
    readonly status : "solved" | "flipped" | "not-fully-constrained" | "conflict" | "not-converged";
    /** The state, by precedence: conflict, then redundant, then free, then full. */
    readonly state : SketchState;
    /** The free directions left: displacements (the sketch slides or turns on its plane) and flexions (it changes shape). */
    readonly freedom : number;
    /** The displacements, each as the combination of the plane's motions ("slide along u", "slide along v", "turn about the origin"). */
    readonly displacements : readonly (readonly { readonly motion : string; readonly weight : number }[])[];
    /** The flexions: how the shape can still change, by entity. */
    readonly flexions : readonly FreeDirection[];
    /** Each point's solved position, by id. */
    readonly points : Readonly<Record<string, Uv>>;
    /** Each circle's and arc's solved radius, by id. */
    readonly radii : Readonly<Record<string, number>>;
    /** Each spline's solved points and end directions, by id (#415): `splineCurve` makes its exact curve. */
    readonly splines : Readonly<Record<string, SplineShape>>;
    /** Each constraint and dimension of the document, in document order (the arcs' own equations first, as `arc(id)`). */
    readonly constraints : readonly ConstraintReport[];
    /** The dependent groups, by document ids. */
    readonly groups : readonly GroupReport[];
    /** Every orientation recorded from the drawing, with its value at the solution. */
    readonly signs : readonly SignReport[];
    /** The recorded orientations that flipped: when not empty, `status` is "flipped". */
    readonly flips : readonly SignReport[];
    /** What the checks after solving found. */
    readonly checks : readonly Check[];
    /** For a partial sketch, one set of dimensions that would fix its flexions (as many as there are flexions). */
    readonly missing : readonly MissingDimension[];
    /**
     * False when the candidates (lengths, radii, corner angles, distances between points apart) cannot take away
     * every free direction, so that `missing` is short of what would make the sketch full (two free points drawn at
     * one place, for example: their only distance is zero, which no dimension can drive).
     */
    readonly missingComplete : boolean;
    /** The largest absolute residual of an equation (mm). */
    readonly maxResidual : number;
    /** The system the sketch was written as, its solve and its diagnosis, for tools that want the details. */
    readonly system : System;
    readonly solve : SolveResult;
    readonly diagnosis : Diagnosis;
}

/** Options of {@link solveSketch}. */
export interface SolveSketchOptions {
    /** Values of the parameters, over the document's defaults. */
    readonly params? : Readonly<Record<string, number>>;
    /**
     * The diagnosis of an earlier solve of the same drawing (the same entities and constraints; other values of its
     * parameters), used as it is instead of diagnosing the system again at the solved point. For a preview while one value
     * moves (#650): the diagnosis, an SVD of the system's Jacobian, is most of a solve's time, and it does not change while
     * the drawing keeps its shape. What the result reads from the diagnosis then comes from the earlier one: the state, the
     * dependent groups and the constraints they name redundant or in conflict, the free directions (the earlier vectors,
     * drawn at the new point), the missing dimensions, the chance checks and a "not-fully-constrained" status. The points,
     * radii, residuals, orientations, length and crossing checks are computed as without it. A caller solves again without
     * it once the value stops (the full solve diagnoses afresh). Left out, the sketch is diagnosed as always. A diagnosis
     * whose number of variables is not this drawing's is refused (`SketchError`, "bad-value").
     */
    readonly diagnosis? : Diagnosis;
}

// ---- reading the document -------------------------------------------------------------------------------------------

interface PointVars { readonly id : string; readonly u : Variable; readonly v : Variable; readonly at : Uv }

/** A place on the drawing: the points made one by `coincident` (and `concentric`) constraints. */
class Places {
    private readonly parent = new Map<string, string>();
    add( id : string ) : void { this.parent.set( id, id ); }
    find( id : string ) : string {
        let r = id;
        for (let p = this.parent.get( r ); p !== undefined && p !== r; p = this.parent.get( r )) r = p;
        return r;
    }
    join( a : string, b : string ) : void {
        const ra = this.find( a ), rb = this.find( b );
        if (ra !== rb) this.parent.set( rb, ra );
    }
}

// what the sketch keeps of a recorded orientation: how to read it at given values
interface SignRule { readonly kind : SignReport["kind"]; readonly name : string; readonly of : readonly string[]; readonly recorded : number; readonly read : ( x : ArrayLike<number> ) => number }

interface Reader {
    readonly doc : SketchDocument;
    readonly system : System;
    readonly entities : ReadonlyMap<string, Entity>;
    readonly points : ReadonlyMap<string, PointVars>;
    readonly radius : ReadonlyMap<string, Variable>;
    readonly places : Places;
    /** The document id of each constraint of the system. */
    readonly docOf : Map<string, string>;
    /** The document's constraints and dimensions, with their ids, in order (arcs' equations first). */
    readonly order : { id : string; kind : string; value : number | null; drives : boolean; measure : (( x : ArrayLike<number> ) => number) | null }[];
    readonly signs : SignRule[];
    readonly tangents : Set<string>;
    readonly onPairs : Set<string>;
    /** The joins the constraints mean, a place and a curve (`on`, `midpoint`): an end there lying on that curve is no crossing. */
    readonly meant : Set<string>;
    /** The pairs of segments that a driving angle ties. */
    readonly angled : Set<string>;
    /** Every id the document uses, given or generated. */
    readonly ids : ReadonlySet<string>;
    /** For each spline end tied by `tangent`, the curve it follows there and that curve's end point at the place (#415). */
    readonly splineEnds : Map<string, { start : SplineTie | null; end : SplineTie | null }>;
}

/** The curve a spline's end follows (`tangent`), and the point of that curve at the shared place. */
interface SplineTie { readonly curve : string; readonly joint : string; readonly constraint : string }

function fail( reason : SketchError["reason"], at : string | null, message : string ) : never {
    throw new SketchError( reason, at, message );
}


// the recorded drawing as a plain function of the variables' start values
function startValues( system : System ) : Float64Array {
    return Float64Array.from( system.variables, v => v.start );
}

/**
 * Solves a sketch document: reads it (throwing a {@link SketchError} for a document that cannot be read), solves it from
 * its recorded positions, diagnoses it at the solved point, and checks the result. The document is left as it was.
 *
 * @param doc the sketch document
 * @param options parameter values over the document's defaults
 * @returns the positions, how each constraint holds, the state, the free directions, the recorded orientations, the
 *   checks and, for a partial sketch, its missing dimensions
 */
export function solveSketch( doc : SketchDocument, options : SolveSketchOptions = {} ) : SketchResult {
    if (typeof doc !== "object" || (doc as unknown) === null || Array.isArray( doc )) fail( "format", null, "a sketch document is an object" );
    const r = read( doc, { ...params( doc.params, "the document's params" ), ...params( options.params, "the params given" ) } );
    const sol = solve( r.system );
    const x = sol.values;
    // a diagnosis of another drawing (its system has another number of variables) is refused, never read
    if (options.diagnosis != null && options.diagnosis.variables !== r.system.variables.length) fail( "bad-value", null, `the diagnosis given is of a system of ${String( options.diagnosis.variables )} variables, this drawing's has ${String( r.system.variables.length )}` );
    const diag = options.diagnosis ?? diagnose( r.system, x, { motions : motions( r, x ) } );

    // how each document constraint holds
    const bySystem = new Map( sol.constraints.map( c => [c.name, c] ) );
    const parts = new Map<string, string[]>();
    for (const c of r.system.constraints) {
        const id = r.docOf.get( c.name );
        if (id === undefined) continue;
        const list = parts.get( id ) ?? [];
        list.push( c.name );
        parts.set( id, list );
    }
    const rank = { held : 0, redundant : 1, "not-held" : 2, conflict : 3 } as const;
    const constraints : ConstraintReport[] = r.order.map( o => {
        const measured = o.measure === null ? null : o.measure( x );
        if (!o.drives) return { id : o.id, kind : o.kind, status : "measured", by : null, residual : 0, value : o.value, measured };
        let status : "held" | "redundant" | "conflict" | "not-held" = "held", elim = true, residual = 0;
        for (const name of parts.get( o.id ) ?? []) {
            const c = bySystem.get( name );
            if (c === undefined) continue;
            if (rank[c.status] > rank[status]) status = c.status;
            if (c.by !== "elimination") elim = false;
            residual = Math.max( residual, Math.abs( c.residual ) );
        }
        return { id : o.id, kind : o.kind, status, by : elim ? "elimination" : "residual", residual, value : o.value, measured };
    } );

    // a spline's tangent whose other curve has no direction at the solution (collapsed to a point) sets no direction:
    // its end is free in the result, and the tangent is reported not held rather than held by an equation it never had
    for (const ends of r.splineEnds.values()) for (const t of [ends.start, ends.end]) {
        if (t === null || unit( leaving( r, x, t.curve, t.joint ) ) !== null) continue;
        const i = constraints.findIndex( c => c.id === t.constraint );
        const c = constraints[i];
        if (c !== undefined) constraints[i] = { ...c, status : "not-held", by : "residual" };
    }

    // dependent groups, by document ids
    const groups : GroupReport[] = diag.groups.map( g => ( {
        kind : g.kind,
        constraint : r.docOf.get( g.constraint ) ?? g.constraint,
        group : unique( g.group.map( n => r.docOf.get( n ) ?? n ) ),
    } ) );
    // the group's verdict lands on the constraint the group names, when the solve judged it held
    for (const g of groups) {
        const i = constraints.findIndex( c => c.id === g.constraint );
        const c = constraints[i];
        // a conflict wins over a redundancy (two groups can name one constraint, one per equation)
        if (c !== undefined && (c.status === "held" || (c.status === "redundant" && g.kind === "conflict"))) constraints[i] = { ...c, status : g.kind };
    }

    // orientations
    const signs : SignReport[] = r.signs.map( s => {
        const value = s.read( x );
        const state = !Number.isFinite( value ) || Math.abs( value ) <= SIGN_TOLERANCE ? "degenerate" : value * s.recorded > 0 ? "kept" : "flipped";
        return { kind : s.kind, name : s.name, of : s.of, recorded : s.recorded, value, state };
    } );
    const flips = signs.filter( s => s.state === "flipped" );

    const m = merges( r, new Set( sol.register.map( e => e.constraint ) ) );
    const checks = [...lengthChecks( r, x, m ), ...crossingChecks( r, x ), ...chanceChecks( r, x, diag, m )];
    const flexions = diag.flexions.map( f => freeDirection( r, x, f.lead, f.vector ) );
    const missing = missingDimensions( r, x, diag, diag.flexions.length );

    const conflict = sol.status !== "solved" || diag.groups.some( g => g.kind === "conflict" );
    const state : SketchState = conflict ? "conflict" : diag.groups.length > 0 ? "redundant" : diag.freedom > 0 ? "free" : "full";
    const status = sol.status === "conflict" || sol.status === "not-converged" ? sol.status
        : flips.length > 0 ? "flipped"
        : doc.requireFull === true && diag.freedom > 0 ? "not-fully-constrained" : "solved";

    // without a prototype, so that any id is a plain key (`__proto__` included)
    const points = Object.create( null ) as Record<string, Uv>;
    for (const p of r.points.values()) points[p.id] = [at( x, p.u ), at( x, p.v )];
    const radii = Object.create( null ) as Record<string, number>;
    for (const e of r.entities.values()) {
        if (e.kind === "circle") radii[e.id] = at( x, need( r.radius.get( e.id ) ) );
        else if (e.kind === "arc") radii[e.id] = Math.sqrt( dist2( pos( r, x, e.centre ), pos( r, x, e.from ) ) );
    }
    const splines = Object.create( null ) as Record<string, SplineShape>;
    for (const e of r.entities.values()) if (e.kind === "spline") splines[e.id] = splineAt( r, x, e.id );

    return {
        status, state, freedom : diag.freedom,
        displacements : diag.displacements.map( d => d.of ),
        flexions, points, radii, splines, constraints, groups, signs, flips, checks, missing,
        missingComplete : missing.length === diag.flexions.length,
        maxResidual : sol.maxResidual, system : r.system, solve : sol, diagnosis : diag,
    };
}

// a table of parameter values, checked: a plain object of finite numbers (or nothing)
function params( p : unknown, what : string ) : Record<string, number> {
    if (p === undefined) return {};
    if (typeof p !== "object" || p === null || Array.isArray( p )) fail( "format", null, `${what} are an object of numbers by name` );
    // without a prototype, so that a parameter named `__proto__` is kept as a plain key
    const out = Object.create( null ) as Record<string, number>;
    for (const [name, value] of Object.entries( p as Record<string, unknown> )) {
        if (typeof value !== "number" || !Number.isFinite( value )) fail( "bad-value", null, `the parameter "${name}" is ${String( value )}, not a finite number` );
        out[name] = value;
    }
    return out;
}

function unique( list : readonly string[] ) : string[] {
    return list.filter( ( s, i ) => list.indexOf( s ) === i );
}

function need<T>( v : T | undefined ) : T {
    if (v === undefined) throw new Error( "sketch: an internal lookup failed" );
    return v;
}

function at( x : ArrayLike<number>, v : Variable ) : number { return need( x[v.index] ); }

function pos( r : Reader, x : ArrayLike<number>, id : string ) : Uv {
    const p = need( r.points.get( id ) );
    return [at( x, p.u ), at( x, p.v )];
}

function dist2( a : Uv, b : Uv ) : number { const du = b[0] - a[0], dv = b[1] - a[1]; return du * du + dv * dv; }
function cross( a : Uv, b : Uv ) : number { return a[0] * b[1] - a[1] * b[0]; }
function dot( a : Uv, b : Uv ) : number { return a[0] * b[0] + a[1] * b[1]; }
function sub( a : Uv, b : Uv ) : Uv { return [a[0] - b[0], a[1] - b[1]]; }
function norm( a : Uv ) : number { return Math.sqrt( dot( a, a ) ); }

/** Reads a document into a system, recording its orientations. Throws a SketchError naming what is wrong. */
function read( doc : SketchDocument, params : Readonly<Record<string, number>> ) : Reader {
    if (doc.sketch !== SKETCH_FORMAT) fail( "format", null, `a sketch document has "sketch": ${String( SKETCH_FORMAT )}, not ${String( doc.sketch )}` );
    if (!Array.isArray( doc.entities ) || !Array.isArray( doc.constraints )) fail( "format", null, "a sketch document has the lists \"entities\" and \"constraints\"" );
    if (doc.requireFull !== undefined && typeof doc.requireFull !== "boolean") fail( "format", null, "\"requireFull\" is true or false" );

    const system = new System();
    const entities = new Map<string, Entity>();
    const points = new Map<string, PointVars>();
    const radius = new Map<string, Variable>();
    const places = new Places();
    const ids = new Set<string>();
    const claim = ( id : string ) : void => {
        if (ids.has( id )) fail( "duplicate-id", id, `the id "${id}" is used twice; give one of them another id` );
        ids.add( id );
    };

    // entities
    for (const raw of doc.entities as readonly unknown[]) {
        const e = checkEntity( raw );
        claim( e.id );
        if (e.kind === "point") {
            points.set( e.id, { id : e.id, u : system.variable( `${e.id}.u`, e.at[0] ), v : system.variable( `${e.id}.v`, e.at[1] ), at : e.at } );
            places.add( e.id );
        }
        entities.set( e.id, e );
    }
    const point = ( id : string, by : string ) : PointVars => {
        const p = points.get( id );
        if (p === undefined) fail( entities.has( id ) ? "wrong-kind" : "unknown-entity", by, `"${by}" names "${id}", which is not a point of the sketch` );
        return p;
    };
    for (const e of entities.values()) {
        if (e.kind === "segment") {
            point( e.from, e.id ); point( e.to, e.id );
            if (e.from === e.to) fail( "bad-value", e.id, `the segment "${e.id}" goes from "${e.from}" to itself` );
        } else if (e.kind === "arc") {
            point( e.centre, e.id ); point( e.from, e.id ); point( e.to, e.id );
            if (e.from === e.to || e.centre === e.from || e.centre === e.to) fail( "bad-value", e.id, `the arc "${e.id}" needs three different points` );
        } else if (e.kind === "circle") {
            point( e.centre, e.id );
            radius.set( e.id, system.variable( `${e.id}.r`, e.radius ) );
        } else if (e.kind === "spline") {
            e.through.forEach( ( q, k ) => {
                point( q, e.id );
                if (k > 0 && q === e.through[k - 1]) fail( "bad-value", e.id, `the spline "${e.id}" goes through "${q}" twice in a row` );
            } );
            if (e.through[0] === e.through[e.through.length - 1]) fail( "bad-value", e.id, `the spline "${e.id}" ends where it starts; a closed spline is not built yet (draw it as two splines)` );
        }
    }

    const r : Reader = { doc, system, entities, points, radius, places, docOf : new Map(), order : [], signs : [], tangents : new Set(), onPairs : new Set(), meant : new Set(), angled : new Set(), ids,
        splineEnds : new Map() };
    const x0 = startValues( system );

    // each arc's own equation, |OP|² − |OQ|² = 0, scaled by its recorded radius
    for (const e of entities.values()) {
        if (e.kind !== "arc") continue;
        const id = `arc(${e.id})`;
        const O = point( e.centre, e.id ), P = point( e.from, e.id ), Q = point( e.to, e.id );
        const r0 = recorded( Math.sqrt( dist2( O.at, P.at ) ), e.id, "its recorded radius" );
        equation( r, id, id, d2( O, P ).minus( d2( O, Q ) ).div( 2 * r0 ) );
        r.order.push( { id, kind : "arc", value : null, drives : true, measure : null } );
    }

    // constraints and dimensions, in document order
    // Array.from visits every slot, so a hole reaches checkConstraint (map would skip it)
    const specs = Array.from( doc.constraints as readonly unknown[], raw => {
        const c = checkConstraint( raw );
        const id = constraintId( c );
        claim( id );
        return { c, id };
    } );
    // the places of the drawing first (coincident and concentric join points), so corners see them
    for (const { c } of specs) {
        if (c.kind === "coincident" && c.of.length === 2) places.join( need( c.of[0] ), need( c.of[1] ) );
        if (c.kind === "concentric" && c.of.length === 2) {
            const a = entities.get( need( c.of[0] ) ), b = entities.get( need( c.of[1] ) );
            if (a !== undefined && b !== undefined && (a.kind === "circle" || a.kind === "arc") && (b.kind === "circle" || b.kind === "arc")) places.join( a.centre, b.centre );
        }
    }
    for (const e of entities.values())
        if (e.kind === "spline" && places.find( need( e.through[0] ) ) === places.find( need( e.through[e.through.length - 1] ) ))
            fail( "bad-value", e.id, `the spline "${e.id}" ends where it starts; a closed spline is not built yet (draw it as two splines)` );
    for (const { c, id } of specs) {
        if (isDimension( c )) dimension( r, x0, c, id, params );
        else constraint( r, x0, c, id );
    }
    cornerSigns( r, x0 );
    return r;
}

// a recorded length used as a residual's scale: it must not be zero
function recorded( length : number, id : string, what : string ) : number {
    if (!(length > ZERO_LENGTH)) fail( "degenerate-drawing", id, `"${id}" is drawn with ${what} zero; draw it with some size, the solve moves it` );
    return length;
}

function equation( r : Reader, name : string, id : string, e : Eq ) : void {
    r.system.equation( name, e );
    r.docOf.set( name, id );
}

function merge( r : Reader, name : string, id : string, a : Variable, b : Variable ) : void {
    r.system.merge( name, a, b );
    r.docOf.set( name, id );
}

function fixed( r : Reader, name : string, id : string, v : Variable, value : number ) : void {
    r.system.fix( name, v, value );
    r.docOf.set( name, id );
}

// expressions of points: differences, squared distances, cross and dot products
function du( a : PointVars, b : PointVars ) : Eq { return b.u.expr.minus( a.u.expr ); }
function dv( a : PointVars, b : PointVars ) : Eq { return b.v.expr.minus( a.v.expr ); }
function d2( a : PointVars, b : PointVars ) : Eq { return du( a, b ).square().plus( dv( a, b ).square() ); }
/** cross(B − A, Q − P). */
function crossE( A : PointVars, B : PointVars, P : PointVars, Q : PointVars ) : Eq { return du( A, B ).times( dv( P, Q ) ).minus( dv( A, B ).times( du( P, Q ) ) ); }
/** dot(B − A, Q − P). */
function dotE( A : PointVars, B : PointVars, P : PointVars, Q : PointVars ) : Eq { return du( A, B ).times( du( P, Q ) ).plus( dv( A, B ).times( dv( P, Q ) ) ); }

function kindError( id : string, wanted : string ) : never {
    fail( "wrong-kind", id, `"${id}" takes ${wanted}` );
}

function arity( c : { of : readonly string[] }, id : string, n : number, wanted : string ) : void {
    if (c.of.length !== n) kindError( id, wanted );
}

function entity( r : Reader, id : string, by : string ) : Entity {
    const e = r.entities.get( id );
    if (e === undefined) fail( "unknown-entity", by, `"${by}" names "${id}", which the sketch does not have` );
    return e;
}

interface Line { readonly A : PointVars; readonly B : PointVars; readonly id : string; readonly L0 : number }
interface Round { readonly id : string; readonly O : PointVars; readonly kind : "circle" | "arc"; readonly P : PointVars | null; readonly rVar : Variable | null; readonly r0 : number }

function line( r : Reader, id : string, by : string, wanted : string ) : Line {
    const e = entity( r, id, by );
    if (e.kind !== "segment") kindError( by, wanted );
    const A = need( r.points.get( e.from ) ), B = need( r.points.get( e.to ) );
    return { A, B, id, L0 : recorded( Math.sqrt( dist2( A.at, B.at ) ), id, "no length" ) };
}

function round( r : Reader, id : string, by : string, wanted : string ) : Round {
    const e = entity( r, id, by );
    if (e.kind === "circle") return { id, O : need( r.points.get( e.centre ) ), kind : "circle", P : null, rVar : need( r.radius.get( id ) ), r0 : e.radius };
    if (e.kind === "arc") {
        const O = need( r.points.get( e.centre ) ), P = need( r.points.get( e.from ) );
        return { id, O, kind : "arc", P, rVar : null, r0 : Math.sqrt( dist2( O.at, P.at ) ) };
    }
    kindError( by, wanted );
}

// the squared radius of a circle or an arc, as an expression
function radius2( c : Round ) : Eq {
    if (c.rVar !== null) return c.rVar.expr.square();
    return d2( c.O, need( c.P ?? undefined ) );
}
function radiusE( c : Round ) : Eq {
    if (c.rVar !== null) return c.rVar.expr;
    return radius2( c ).sqrt();
}
function radiusAt( r : Reader, c : Round, x : ArrayLike<number> ) : number {
    if (c.rVar !== null) return at( x, c.rVar );
    return Math.sqrt( dist2( pos( r, x, c.O.id ), pos( r, x, need( c.P ?? undefined ).id ) ) );
}

function pointAt( p : PointVars, x : ArrayLike<number> ) : Uv { return [at( x, p.u ), at( x, p.v )]; }

/** The side of line AB that P is on, relative: cross(B − A, P − A) / (|AB| |AP|). */
function sideOf( A : PointVars, B : PointVars, P : PointVars ) : ( x : ArrayLike<number> ) => number {
    return x => {
        const a = pointAt( A, x ), b = sub( pointAt( B, x ), a ), p = sub( pointAt( P, x ), a );
        return cross( b, p ) / (norm( b ) * norm( p ));
    };
}

function recordSign( r : Reader, x0 : ArrayLike<number>, rule : Omit<SignRule, "recorded"> ) : void {
    const v = rule.read( x0 );
    if (!Number.isFinite( v ) || Math.abs( v ) <= SIGN_TOLERANCE) return;
    if (r.signs.some( s => s.name === rule.name )) return;
    r.signs.push( { ...rule, recorded : v > 0 ? 1 : -1 } );
}

function pairKey( a : string, b : string ) : string { return a < b ? `${a}|${b}` : `${b}|${a}`; }

function constraint( r : Reader, x0 : ArrayLike<number>, c : ConstraintSpec, id : string ) : void {
    r.order.push( { id, kind : c.kind, value : null, drives : true, measure : null } );
    const of = c.of;
    const p0 = need( of[0] ?? "" );
    switch (c.kind) {
        case "coincident": {
            arity( c, id, 2, "two points" );
            const P = pointOf( r, p0, id ), Q = pointOf( r, need( of[1] ), id );
            if (P === Q) kindError( id, "two different points" );
            merge( r, `${id}.u`, id, P.u, Q.u );
            merge( r, `${id}.v`, id, P.v, Q.v );
            return;
        }
        case "horizontal": case "vertical": {
            const [P, Q] = twoPoints( r, c, id );
            if (c.kind === "horizontal") merge( r, id, id, P.v, Q.v );
            else merge( r, id, id, P.u, Q.u );
            return;
        }
        case "fixed": {
            arity( c, id, 1, "one point" );
            const P = pointOf( r, p0, id );
            const where = c.at ?? P.at;
            if (!isUv( where )) fail( "format", id, `"${id}" has "at": [u, v], two finite numbers` );
            fixed( r, `${id}.u`, id, P.u, where[0] );
            fixed( r, `${id}.v`, id, P.v, where[1] );
            return;
        }
        case "on": {
            arity( c, id, 2, "a point and a curve" );
            const P = pointOf( r, p0, id );
            const e = entity( r, need( of[1] ), id );
            r.onPairs.add( `${P.id}|${e.id}` );
            r.meant.add( `${r.places.find( P.id )}|${e.id}` );
            if (e.kind === "segment") {
                const l = line( r, e.id, id, "a point and a curve" );
                equation( r, id, id, crossE( l.A, l.B, l.A, P ).div( l.L0 ) );
            } else if (e.kind === "circle" || e.kind === "arc") {
                const k = round( r, e.id, id, "a point and a curve" );
                equation( r, id, id, d2( k.O, P ).minus( radius2( k ) ).div( 2 * recorded( k.r0, k.id, "a radius" ) ) );
            } else kindError( id, "a point and a curve (a segment, a circle or an arc)" );
            return;
        }
        case "parallel": case "perpendicular": {
            arity( c, id, 2, "two segments" );
            const a = line( r, p0, id, "two segments" ), b = line( r, need( of[1] ), id, "two segments" );
            const e = c.kind === "parallel" ? crossE( a.A, a.B, b.A, b.B ) : dotE( a.A, a.B, b.A, b.B );
            equation( r, id, id, e.div( b.L0 ) );
            return;
        }
        case "midpoint": {
            arity( c, id, 2, "a point and a segment" );
            const M = pointOf( r, p0, id ), l = line( r, need( of[1] ), id, "a point and a segment" );
            r.meant.add( `${r.places.find( M.id )}|${l.id}` );
            equation( r, `${id}.u`, id, M.u.expr.times( 2 ).minus( l.A.u.expr ).minus( l.B.u.expr ).div( 2 ) );
            equation( r, `${id}.v`, id, M.v.expr.times( 2 ).minus( l.A.v.expr ).minus( l.B.v.expr ).div( 2 ) );
            return;
        }
        case "symmetric": {
            arity( c, id, 2, "two points, and \"about\" a segment or a point" );
            const P = pointOf( r, p0, id ), Q = pointOf( r, need( of[1] ), id );
            if (c.about === undefined) kindError( id, "\"about\": a segment or a point" );
            const m = entity( r, c.about, id );
            if (m.kind === "point") {
                const M = need( r.points.get( m.id ) );
                equation( r, `${id}.u`, id, P.u.expr.plus( Q.u.expr ).minus( M.u.expr.times( 2 ) ).div( 2 ) );
                equation( r, `${id}.v`, id, P.v.expr.plus( Q.v.expr ).minus( M.v.expr.times( 2 ) ).div( 2 ) );
            } else if (m.kind === "segment") {
                const l = line( r, m.id, id, "\"about\": a segment or a point" );
                // the midpoint of PQ on the line: cross(B − A, (P + Q)/2 − A) = 0; and PQ at right angles to it
                const mid = l.B.u.expr.minus( l.A.u.expr ).times( P.v.expr.plus( Q.v.expr ).div( 2 ).minus( l.A.v.expr ) )
                    .minus( l.B.v.expr.minus( l.A.v.expr ).times( P.u.expr.plus( Q.u.expr ).div( 2 ).minus( l.A.u.expr ) ) );
                equation( r, `${id}.on`, id, mid.div( l.L0 ) );
                equation( r, `${id}.across`, id, dotE( l.A, l.B, P, Q ).div( l.L0 ) );
            } else kindError( id, "\"about\": a segment or a point" );
            return;
        }
        case "concentric": {
            arity( c, id, 2, "two circles or arcs" );
            const a = round( r, p0, id, "two circles or arcs" ), b = round( r, need( of[1] ), id, "two circles or arcs" );
            if (a.O === b.O) kindError( id, "two circles or arcs with different centre points" );
            merge( r, `${id}.u`, id, a.O.u, b.O.u );
            merge( r, `${id}.v`, id, a.O.v, b.O.v );
            return;
        }
        case "equal": {
            arity( c, id, 2, "two segments, or two circles or arcs" );
            const e0 = entity( r, p0, id ), e1 = entity( r, need( of[1] ), id );
            if (e0.kind === "segment" && e1.kind === "segment") {
                const a = line( r, e0.id, id, "" ), b = line( r, e1.id, id, "" );
                equation( r, id, id, d2( a.A, a.B ).minus( d2( b.A, b.B ) ).div( 2 * a.L0 ) );
            } else {
                const a = round( r, e0.id, id, "two segments, or two circles or arcs" ), b = round( r, e1.id, id, "two segments, or two circles or arcs" );
                if (a.rVar !== null && b.rVar !== null) merge( r, id, id, a.rVar, b.rVar );
                else equation( r, id, id, radius2( a ).minus( radius2( b ) ).div( 2 * recorded( a.r0, a.id, "a radius" ) ) );
            }
            return;
        }
        case "tangent": {
            arity( c, id, 2, "a segment and a circle or arc, or two circles or arcs" );
            const e0 = entity( r, p0, id ), e1 = entity( r, need( of[1] ), id );
            r.tangents.add( pairKey( e0.id, e1.id ) );
            if (e0.kind === "spline" || e1.kind === "spline") { splineTangent( r, id, e0, e1 ); return; }
            if (e0.kind === "segment" || e1.kind === "segment") {
                const l = line( r, e0.kind === "segment" ? e0.id : e1.id, id, "a segment and a circle or arc" );
                const k = round( r, e0.kind === "segment" ? e1.id : e0.id, id, "a segment and a circle or arc" );
                const P = sharedEnd( r, [l.A.id, l.B.id], k );
                if (P !== null) {
                    // touching at a shared end: the radius to that end is at right angles to the segment. Written as
                    // the distance from the centre to the line, the contact would be a double root, found only to the
                    // square root of the residual (an angle of 1e-6 for a residual of 1e-13); this form is a simple root
                    equation( r, id, id, dotE( l.A, l.B, k.O, P ).div( l.L0 ) );
                } else {
                    // the distance from the centre to the line is the radius: cross² = r² |AB|²
                    const cr = crossE( l.A, l.B, l.A, k.O );
                    equation( r, id, id, cr.square().minus( radius2( k ).times( d2( l.A, l.B ) ) ).div( 2 * recorded( k.r0, k.id, "a radius" ) * l.L0 * l.L0 ) );
                }
                // on the side drawn (D1)
                recordSign( r, x0, { kind : "side", name : `side(${k.id}|${l.id})`, of : [id, k.id, l.id], read : sideOf( l.A, l.B, k.O ) } );
            } else {
                const a = round( r, e0.id, id, "two circles or arcs" ), b = round( r, e1.id, id, "two circles or arcs" );
                const P = b.kind === "arc" && b.P !== null ? sharedEnd( r, arcEnds( r, b ), a ) : null;
                if (P !== null) {
                    // touching at a shared end of two arcs: the two centres and that end are on one line (a simple root,
                    // as above); touching outside or inside is the order of the three points, recorded as drawn (D1)
                    equation( r, id, id, crossE( a.O, b.O, a.O, P ).div( recorded( a.r0, a.id, "a radius" ) ) );
                    recordSign( r, x0, {
                        kind : "touch", name : `touch(${a.id}|${b.id})`, of : [id, a.id, b.id],
                        read : x => { const p = pointAt( P, x ), u = sub( pointAt( a.O, x ), p ), w = sub( pointAt( b.O, x ), p ); return -dot( u, w ) / (norm( u ) * norm( w )); },
                    } );
                } else {
                    // touching outside (|O1O2| = r1 + r2) or inside (|r1 − r2|), as drawn: whichever the drawing is nearer
                    const d0 = Math.sqrt( dist2( a.O.at, b.O.at ) );
                    const outside = Math.abs( d0 - (a.r0 + b.r0) ) <= Math.abs( d0 - Math.abs( a.r0 - b.r0 ) );
                    const sum = outside ? radiusE( a ).plus( radiusE( b ) ) : radiusE( a ).minus( radiusE( b ) );
                    const scale = recorded( outside ? a.r0 + b.r0 : Math.abs( a.r0 - b.r0 ), id, "its circles of equal radius touching inside" );
                    equation( r, id, id, d2( a.O, b.O ).minus( sum.square() ).div( 2 * scale ) );
                }
            }
            return;
        }
    }
}

// A spline's end tied to a segment or an arc that ends at the same place (#415): recorded, to set the spline's end
// direction when its curve is made. No equation: the interpolation meets the direction exactly.
function splineTangent( r : Reader, id : string, e0 : Entity, e1 : Entity ) : void {
    const wanted = "a spline and a segment or an arc that share an end";
    if (e0.kind === "spline" && e1.kind === "spline") fail( "wrong-kind", id, `"${id}" ties two splines; a spline is tangent to a segment or an arc for now (between splines comes with #372)` );
    const sp = e0.kind === "spline" ? e0 : e1, other = e0.kind === "spline" ? e1 : e0;
    if (sp.kind !== "spline" || (other.kind !== "segment" && other.kind !== "arc")) kindError( id, wanted );
    const first = r.places.find( need( sp.through[0] ) ), last = r.places.find( need( sp.through[sp.through.length - 1] ) );
    const atEnds = [other.from, other.to].filter( q => r.places.find( q ) === first || r.places.find( q ) === last );
    // a curve that joins the spline's last point back to its first meets both of its ends: which one is tangent is unsaid
    if (atEnds.length > 1) fail( "wrong-kind", id, `"${id}" is unclear: "${other.id}" meets both ends of the spline "${sp.id}"; make it tangent at one end by splitting "${other.id}"` );
    const joint = atEnds[0];
    if (joint === undefined) fail( "wrong-kind", id, `"${id}" takes ${wanted}: "${sp.id}" and "${other.id}" have no end at the same place` );
    const atStart = r.places.find( joint ) === first;
    const ends = r.splineEnds.get( sp.id ) ?? { start : null, end : null };
    const was = atStart ? ends.start : ends.end;
    if (was !== null) fail( "bad-value", id, `the ${atStart ? "start" : "end"} of the spline "${sp.id}" is already tangent to "${was.curve}"` );
    const tie = { curve : other.id, joint, constraint : id };
    r.splineEnds.set( sp.id, atStart ? { ...ends, start : tie } : { ...ends, end : tie } );
}

// the direction a segment or an arc leaves the point `joint` (one of its ends) along, at the values x
function leaving( r : Reader, x : ArrayLike<number>, curve : string, joint : string ) : Uv {
    const e = need( r.entities.get( curve ) );
    if (e.kind === "segment") return joint === e.from ? sub( pos( r, x, e.to ), pos( r, x, e.from ) ) : sub( pos( r, x, e.from ), pos( r, x, e.to ) );
    if (e.kind === "arc") {
        // counter-clockwise from `from`: leaving it along the arc is the radius turned by +90°; leaving `to` back along it, by −90°
        const d = sub( pos( r, x, joint ), pos( r, x, e.centre ) );
        return joint === e.from ? [-d[1], d[0]] : [d[1], -d[0]];
    }
    throw new Error( `sketch: "${curve}" is not a segment or an arc` );
}

function unit( d : Uv ) : Uv | null {
    const l = norm( d );
    return l > 0 && Number.isFinite( l ) ? [d[0] / l, d[1] / l] : null;
}

/**
 * A spline at the values x: its points, and at an end tied by `tangent`, the direction the other curve continues in
 * (leaving the spline's start where the other curve comes in, so that they meet with no corner, and arriving at its end
 * along the way the other curve goes on).
 */
function splineAt( r : Reader, x : ArrayLike<number>, id : string ) : SplineShape {
    const e = need( r.entities.get( id ) );
    if (e.kind !== "spline") throw new Error( `sketch: "${id}" is not a spline` );
    const ends = r.splineEnds.get( id );
    const tie = ( t : SplineTie | null | undefined, sign : number ) : Uv | null => {
        if (t === null || t === undefined) return null;
        const d = unit( leaving( r, x, t.curve, t.joint ) );
        return d === null ? null : [sign * d[0], sign * d[1]];
    };
    return { through : e.through.map( q => pos( r, x, q ) ), start : tie( ends?.start, -1 ), end : tie( ends?.end, 1 ) };
}

// the shortest step between consecutive points of a spline at the values x
function shortestStep( s : SplineShape ) : number {
    let m = Infinity;
    for (let k = 1; k < s.through.length; k++) m = Math.min( m, Math.sqrt( dist2( need( s.through[k - 1] ), need( s.through[k] ) ) ) );
    return m;
}

// the ends of an arc, by point id
function arcEnds( r : Reader, k : Round ) : string[] {
    const e = need( r.entities.get( k.id ) );
    return e.kind === "arc" ? [e.from, e.to] : [];
}

// an end of the arc `k` at the same place as one of the points `ends` (by id, through coincidences), or null
function sharedEnd( r : Reader, ends : readonly string[], k : Round ) : PointVars | null {
    for (const q of arcEnds( r, k ))
        for (const p of ends)
            if (r.places.find( p ) === r.places.find( q )) return need( r.points.get( q ) );
    return null;
}

function pointOf( r : Reader, id : string, by : string ) : PointVars {
    const p = r.points.get( id );
    if (p === undefined) fail( r.entities.has( id ) ? "wrong-kind" : "unknown-entity", by, `"${by}" names "${id}", which is not a point of the sketch` );
    return p;
}

function twoPoints( r : Reader, c : { of : readonly string[] }, id : string ) : [PointVars, PointVars] {
    if (c.of.length === 1) {
        const l = entity( r, need( c.of[0] ), id );
        if (l.kind !== "segment") kindError( id, "a segment, or two points" );
        return [need( r.points.get( l.from ) ), need( r.points.get( l.to ) )];
    }
    arity( c, id, 2, "a segment, or two points" );
    const P = pointOf( r, need( c.of[0] ), id ), Q = pointOf( r, need( c.of[1] ), id );
    if (P === Q) kindError( id, "two different points" );
    return [P, Q];
}

function dimension( r : Reader, x0 : ArrayLike<number>, c : DimensionSpec, id : string, params : Readonly<Record<string, number>> ) : void {
    let value : number;
    if (typeof c.value === "number") value = c.value;
    else if (typeof c.value === "string") {
        try { value = ParamExpr.evaluate( c.value, params ); } catch (e) { fail( "expression", id, `"${id}": ${(e as Error).message}` ); }
    } else fail( "format", id, `"${id}" has a "value": a number or an expression` );
    if (!Number.isFinite( value )) fail( "bad-value", id, `"${id}" has the value ${String( value )}, not a finite number` );
    const drives = c.drives !== false;
    const of = c.of;
    const p0 = need( of[0] ?? "" );
    const put = ( measure : ( x : ArrayLike<number> ) => number ) : void => { r.order.push( { id, kind : c.kind, value, drives, measure } ); };
    const positive = ( what : string ) : void => {
        if (drives && !(value > 0)) fail( "bad-value", id, `"${id}" needs a positive ${what}, not ${String( value )}${c.kind === "distance" && value === 0 ? " (make the points coincident instead)" : ""}` );
    };

    switch (c.kind) {
        case "distance": case "length": {
            positive( "length" );
            let A : PointVars, B : PointVars;
            if (c.kind === "length") {
                arity( c, id, 1, "one segment" );
                const l = line( r, p0, id, "one segment" );
                A = l.A; B = l.B;
            } else {
                arity( c, id, 2, "two points, or a point and a segment" );
                const P = pointOf( r, p0, id );
                const e = entity( r, need( of[1] ), id );
                if (e.kind === "segment") {
                    // to the segment's line, on the side drawn: cross² = d² |AB|²
                    const l = line( r, e.id, id, "a point and a segment" );
                    put( x => Math.abs( cross( sub( pointAt( l.B, x ), pointAt( l.A, x ) ), sub( pointAt( P, x ), pointAt( l.A, x ) ) ) ) / Math.sqrt( dist2( pointAt( l.A, x ), pointAt( l.B, x ) ) ) );
                    if (drives) {
                        equation( r, id, id, crossE( l.A, l.B, l.A, P ).square().minus( d2( l.A, l.B ).times( value * value ) ).div( 2 * value * l.L0 * l.L0 ) );
                        recordSign( r, x0, { kind : "side", name : `side(${P.id}|${l.id})`, of : [id, P.id, l.id], read : sideOf( l.A, l.B, P ) } );
                    }
                    return;
                }
                if (e.kind !== "point") kindError( id, "two points, or a point and a segment" );
                A = P; B = need( r.points.get( e.id ) );
                if (A === B) kindError( id, "two different points" );
            }
            put( x => Math.sqrt( dist2( pointAt( A, x ), pointAt( B, x ) ) ) );
            if (drives) equation( r, id, id, d2( A, B ).minus( value * value ).div( 2 * value ) );
            return;
        }
        case "radius": case "diameter": {
            arity( c, id, 1, "one circle or arc" );
            positive( c.kind );
            const k = round( r, p0, id, "one circle or arc" );
            const half = c.kind === "diameter" ? 2 : 1;
            put( x => half * radiusAt( r, k, x ) );
            if (!drives) return;
            const rv = value / half; // halving is exact in binary
            if (k.rVar !== null) fixed( r, id, id, k.rVar, rv );
            else equation( r, id, id, radius2( k ).minus( rv * rv ).div( 2 * rv ) );
            return;
        }
        case "angle": {
            arity( c, id, 2, "two segments" );
            const a = line( r, p0, id, "two segments" ), b = line( r, need( of[1] ), id, "two segments" );
            const { sin, cos } = Degrees.sinCos( value );
            put( x => {
                const da = sub( pointAt( a.B, x ), pointAt( a.A, x ) ), db = sub( pointAt( b.B, x ), pointAt( b.A, x ) );
                const deg = Fdlibm.atan2( cross( da, db ), dot( da, db ) ) * DEGREES_PER_RADIAN;
                return deg < 0 ? deg + 360 : deg;
            } );
            if (!drives) return;
            r.angled.add( pairKey( a.id, b.id ) );
            // |a||b| sin(φ − θ) = cross cos θ − dot sin θ = 0; its mirror φ = θ + 180° is the half turn checked below
            const cr = crossE( a.A, a.B, b.A, b.B ), dt = dotE( a.A, a.B, b.A, b.B );
            equation( r, id, id, cr.times( cos ).minus( dt.times( sin ) ).div( b.L0 ) );
            r.signs.push( {
                kind : "angle", name : id, of : [id, a.id, b.id], recorded : 1,
                read : x => {
                    const da = sub( pointAt( a.B, x ), pointAt( a.A, x ) ), db = sub( pointAt( b.B, x ), pointAt( b.A, x ) );
                    return (dot( da, db ) * cos + cross( da, db ) * sin) / (norm( da ) * norm( db ));
                },
            } );
            return;
        }
    }
}

/** Degrees in a radian, 180 / π: applied only to a measured angle, for the report. */
const DEGREES_PER_RADIAN = 180 / Math.PI;

// the turn at each corner where two curves meet, each arc's side, and the order of three points tied by distances
function cornerSigns( r : Reader, x0 : ArrayLike<number> ) : void {
    // the curves leaving each place: segments by their other end, arcs by their tangent at the end
    interface Leg { readonly curve : string; readonly dir : ( x : ArrayLike<number> ) => Uv }
    const legs = new Map<string, Leg[]>();
    const add = ( pointId : string, leg : Leg ) : void => {
        const key = r.places.find( pointId );
        const list = legs.get( key ) ?? [];
        list.push( leg );
        legs.set( key, list );
    };
    for (const e of r.entities.values()) {
        if (e.kind === "segment") {
            const A = need( r.points.get( e.from ) ), B = need( r.points.get( e.to ) );
            add( e.from, { curve : e.id, dir : x => sub( pointAt( B, x ), pointAt( A, x ) ) } );
            add( e.to, { curve : e.id, dir : x => sub( pointAt( A, x ), pointAt( B, x ) ) } );
        } else if (e.kind === "arc") {
            const O = need( r.points.get( e.centre ) ), P = need( r.points.get( e.from ) ), Q = need( r.points.get( e.to ) );
            // counter-clockwise from P: leaving P along the arc is the radius turned by +90°; leaving Q back along it, by −90°
            add( e.from, { curve : e.id, dir : x => { const d = sub( pointAt( P, x ), pointAt( O, x ) ); return [-d[1], d[0]]; } } );
            add( e.to, { curve : e.id, dir : x => { const d = sub( pointAt( Q, x ), pointAt( O, x ) ); return [d[1], -d[0]]; } } );
            recordSign( r, x0, {
                kind : "arc", name : `arc(${e.id})`, of : [e.id],
                read : x => { const p = sub( pointAt( P, x ), pointAt( O, x ) ), q = sub( pointAt( Q, x ), pointAt( O, x ) ); return cross( p, q ) / (norm( p ) * norm( q )); },
            } );
        }
    }
    // a spline by the direction its curve leaves each end along (none where two consecutive points meet: no sign)
    for (const e of r.entities.values()) {
        if (e.kind !== "spline") continue;
        const dirAt = ( x : ArrayLike<number>, end : boolean ) : Uv => {
            const s = splineAt( r, x, e.id );
            if (!(shortestStep( s ) > ZERO_LENGTH)) return [Number.NaN, Number.NaN];
            const d = endDirection( splineCurve( s ), end );
            return end ? [-d[0], -d[1]] : d;
        };
        add( need( e.through[0] ), { curve : e.id, dir : x => dirAt( x, false ) } );
        add( need( e.through[e.through.length - 1] ), { curve : e.id, dir : x => dirAt( x, true ) } );
    }
    for (const [place, list] of legs)
        for (let i = 0; i < list.length; i++)
            for (let j = i + 1; j < list.length; j++) {
                const a = need( list[i] ), b = need( list[j] );
                // a tangent pair meets straight on purpose: its side is recorded with the tangency; a pair with a driving
                // angle turns the way its value says, which the angle's own half turn judges (a typed 350° is no flip)
                if (a.curve === b.curve || r.tangents.has( pairKey( a.curve, b.curve ) ) || r.angled.has( pairKey( a.curve, b.curve ) )) continue;
                // two curves that meet at both ends (a segment and an arc on one chord) have a corner at each: named by the place
                const plain = `corner(${a.curve}|${b.curve})`;
                const name = r.signs.some( s => s.name === plain ) ? `corner(${a.curve}|${b.curve}@${place})` : plain;
                recordSign( r, x0, {
                    kind : "corner", name, of : [a.curve, b.curve],
                    read : x => { const p = a.dir( x ), q = b.dir( x ); return cross( p, q ) / (norm( p ) * norm( q )); },
                } );
            }
    // three points pairwise tied by a segment or a driving distance: the order they were drawn in
    const tied = new Set<string>();
    for (const e of r.entities.values()) if (e.kind === "segment") tied.add( pairKey( r.places.find( e.from ), r.places.find( e.to ) ) );
    for (const o of r.doc.constraints)
        if (o.kind === "distance" && isDimension( o ) && o.drives !== false && o.of.length === 2 && r.points.has( need( o.of[1] ) ))
            tied.add( pairKey( r.places.find( need( o.of[0] ) ), r.places.find( need( o.of[1] ) ) ) );
    const ids = [...r.points.keys()].filter( id => r.places.find( id ) === id );
    for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++) {
            const a = need( ids[i] ), b = need( ids[j] );
            if (!tied.has( pairKey( a, b ) )) continue;
            for (let k = j + 1; k < ids.length; k++) {
                const c = need( ids[k] );
                if (!tied.has( pairKey( a, c ) ) || !tied.has( pairKey( b, c ) )) continue;
                const A = need( r.points.get( a ) ), B = need( r.points.get( b ) ), C = need( r.points.get( c ) );
                recordSign( r, x0, { kind : "triangle", name : `triangle(${a}|${b}|${c})`, of : [a, b, c], read : sideOf( A, B, C ) } );
            }
        }
}

// ---- the plane's motions, for the diagnosis --------------------------------------------------------------------------

function motions( r : Reader, x : ArrayLike<number> ) : Motion[] {
    const n = r.system.variables.length;
    const su = new Float64Array( n ), sv = new Float64Array( n ), turn = new Float64Array( n );
    for (const p of r.points.values()) {
        su[p.u.index] = 1; sv[p.v.index] = 1;
        turn[p.u.index] = -at( x, p.v ); turn[p.v.index] = at( x, p.u );
    }
    return [{ name : "slide along u", velocity : su }, { name : "slide along v", velocity : sv }, { name : "turn about the origin", velocity : turn }];
}

// ---- free directions, by entity --------------------------------------------------------------------------------------

function freeDirection( r : Reader, x : ArrayLike<number>, lead : string, vector : Float64Array ) : FreeDirection {
    const moves : EntityMove[] = [];
    for (const p of r.points.values()) {
        const mu = need( vector[p.u.index] ), mv = need( vector[p.v.index] );
        if (mu === 0 && mv === 0) continue;
        moves.push( { entity : p.id, du : mu, dv : mv, along : along( r, x, p, [mu, mv] ) } );
    }
    for (const [id, v] of r.radius) {
        const dr = need( vector[v.index] );
        if (dr !== 0) moves.push( { entity : id, dr } );
    }
    return { lead : lead.replace( /\.(u|v|r)$/, "" ), moves };
}

// the curve a point slides along: one it is `on` by a constraint, whose direction there its velocity follows
function along( r : Reader, x : ArrayLike<number>, p : PointVars, vel : Uv ) : string | null {
    const speed = norm( vel );
    for (const key of r.onPairs) {
        const [pid, cid] = key.split( "|" ) as [string, string];
        if (pid !== p.id) continue;
        const e = need( r.entities.get( cid ) );
        let dir : Uv;
        if (e.kind === "segment") dir = sub( pos( r, x, e.to ), pos( r, x, e.from ) );
        else if (e.kind === "circle" || e.kind === "arc") { const d = sub( pos( r, x, p.id ), pos( r, x, e.centre ) ); dir = [-d[1], d[0]]; }
        else continue;
        if (Math.abs( cross( dir, vel ) ) <= SIGN_TOLERANCE * norm( dir ) * speed) return cid;
    }
    return null;
}

// ---- checks after solving --------------------------------------------------------------------------------------------

function lengthChecks( r : Reader, x : ArrayLike<number>, m : Merges ) : Check[] {
    const out : Check[] = [];
    for (const e of r.entities.values()) {
        if (e.kind === "segment") {
            const A = need( r.points.get( e.from ) ), B = need( r.points.get( e.to ) );
            const linkU = m.path( A.u.index, B.u.index ), linkV = m.path( A.v.index, B.v.index );
            const length = Math.sqrt( dist2( pointAt( A, x ), pointAt( B, x ) ) );
            if (linkU !== null && linkV !== null) out.push( { kind : "zero-length", entity : e.id, by : "elimination", constraints : unique( [...linkU, ...linkV] ), length } );
            else if (length <= ZERO_LENGTH) out.push( { kind : "zero-length", entity : e.id, by : "measure", constraints : [], length } );
        } else if (e.kind === "spline") {
            // two consecutive points at one place: the curve through them cannot be made
            for (let k = 1; k < e.through.length; k++) {
                const A = need( r.points.get( need( e.through[k - 1] ) ) ), B = need( r.points.get( need( e.through[k] ) ) );
                const linkU = m.path( A.u.index, B.u.index ), linkV = m.path( A.v.index, B.v.index );
                const length = Math.sqrt( dist2( pointAt( A, x ), pointAt( B, x ) ) );
                if (linkU !== null && linkV !== null) { out.push( { kind : "zero-length", entity : e.id, by : "elimination", constraints : unique( [...linkU, ...linkV] ), length } ); break; }
                if (length <= ZERO_LENGTH) { out.push( { kind : "zero-length", entity : e.id, by : "measure", constraints : [], length } ); break; }
            }
        } else if (e.kind === "circle" || e.kind === "arc") {
            const k = round( r, e.id, e.id, "" );
            const radius = radiusAt( r, k, x );
            if (radius < -ZERO_LENGTH) out.push( { kind : "negative-radius", entity : e.id, radius } );
            else if (Math.abs( radius ) <= ZERO_LENGTH) out.push( { kind : "zero-radius", entity : e.id, radius } );
        }
    }
    return out;
}

// The merges elimination applied (those of its register were refused and join nothing), built once: a class per
// variable, for "are these one unknown", and the graph, searched only when a report names the merges.
interface Merges {
    readonly classOf : (i : number) => number;
    readonly path : (from : number, to : number) => string[] | null;
}

function merges( r : Reader, refused : ReadonlySet<string> ) : Merges {
    const edges = new Map<number, { to : number; name : string }[]>();
    const parent = new Map<number, number>();
    const find = ( i : number ) : number => {
        let v = i;
        for (let p = parent.get( v ); p !== undefined && p !== v; p = parent.get( v )) v = p;
        return v;
    };
    for (const c of r.system.constraints) {
        if (c.kind !== "merge" || refused.has( c.name )) continue;
        for (const [a, b] of [[c.a, c.b], [c.b, c.a]] as const) {
            const list = edges.get( a ) ?? [];
            list.push( { to : b, name : c.name } );
            edges.set( a, list );
        }
        const ra = find( c.a ), rb = find( c.b );
        if (ra !== rb) parent.set( rb, ra );
    }
    const path = ( from : number, to : number ) : string[] | null => {
        if (from === to) return [];
        if (find( from ) !== find( to )) return null;
        const back = new Map<number, { from : number; name : string }>();
        const queue = [from];
        const seen = new Set( [from] );
        while (queue.length > 0) {
            const v = need( queue.shift() );
            if (v === to) break;
            for (const e of edges.get( v ) ?? []) {
                if (seen.has( e.to )) continue;
                seen.add( e.to );
                back.set( e.to, { from : v, name : e.name } );
                queue.push( e.to );
            }
        }
        const names : string[] = [];
        for (let v = to; v !== from;) {
            const b = need( back.get( v ) );
            names.push( r.docOf.get( b.name ) ?? b.name );
            v = b.from;
        }
        return names.reverse();
    };
    return { classOf : find, path };
}

// A curve of the profile as `Crossings` takes it; `{ small }` for one too small for the contact distance, which the
// report names as not checked; null for one of no size at all, already reported as zero-length or zero-radius. The
// sizes are computed as `Crossings` computes them, so a curve given to it is never refused as too short.
function crossingCurve( r : Reader, x : ArrayLike<number>, e : Entity ) : CrossingCurve | { readonly small : number } | null {
    if (e.kind === "segment") {
        const from = pos( r, x, e.from ), to = pos( r, x, e.to );
        const len = norm( sub( to, from ) );
        if (!(len > ZERO_LENGTH)) return null;
        return len > CONTACT_TOLERANCE ? { kind : "segment", from : [from[0], from[1]], to : [to[0], to[1]] } : { small : len };
    }
    if (e.kind === "circle") {
        const rr = at( x, need( r.radius.get( e.id ) ) );
        const c = pos( r, x, e.centre );
        if (!(rr > ZERO_LENGTH)) return null;
        return rr > CONTACT_TOLERANCE ? { kind : "circle", centre : [c[0], c[1]], radius : rr } : { small : rr };
    }
    if (e.kind === "arc") {
        const c = pos( r, x, e.centre ), p = sub( pos( r, x, e.from ), c ), q = sub( pos( r, x, e.to ), c );
        const rr = norm( p );
        if (!(rr > ZERO_LENGTH)) return null;
        const start = Fdlibm.atan2( p[1], p[0] ) * DEGREES_PER_RADIAN;
        let sweep = Fdlibm.atan2( cross( p, q ), dot( p, q ) ) * DEGREES_PER_RADIAN;
        if (sweep <= 0) sweep += 360;
        const length = sweep * rr / DEGREES_PER_RADIAN;
        if (!(rr > CONTACT_TOLERANCE) || !(length > CONTACT_TOLERANCE) || !(sweep < 360)) return { small : Math.min( rr, length ) };
        return { kind : "arc", centre : [c[0], c[1]], radius : rr, start, sweep };
    }
    if (e.kind === "spline") {
        const s = splineAt( r, x, e.id );
        if (!(shortestStep( s ) > ZERO_LENGTH)) return null;
        let size = 0;
        for (let k = 1; k < s.through.length; k++) size += Math.sqrt( dist2( need( s.through[k - 1] ), need( s.through[k] ) ) );
        return size > CONTACT_TOLERANCE ? { kind : "nurbs", curve : splineCurve( s ) } : { small : size };
    }
    return null;
}

function endPoint( e : Entity, end : "start" | "end" ) : string | null {
    if (e.kind === "segment" || e.kind === "arc") return end === "start" ? e.from : e.to;
    if (e.kind === "spline") return need( end === "start" ? e.through[0] : e.through[e.through.length - 1] );
    return null;
}

function crossingChecks( r : Reader, x : ArrayLike<number> ) : Check[] {
    const curves = [...r.entities.values()].filter( e => e.kind !== "point" && e.auxiliary !== true );
    const shapes = curves.map( e => crossingCurve( r, x, e ) );
    const out : Check[] = [];
    curves.forEach( ( e, i ) => {
        const s = shapes[i];
        if (s !== undefined && s !== null && "small" in s) out.push( { kind : "not-checked", entity : e.id, size : s.small } );
    } );
    for (let i = 0; i < curves.length; i++)
        for (let j = i + 1; j < curves.length; j++) {
            const a = need( curves[i] ), b = need( curves[j] ), A = shapes[i], B = shapes[j];
            if (A === undefined || B === undefined || A === null || B === null || "small" in A || "small" in B) continue;
            // every curve given here has a size above the contact distance and finite numbers, so `Crossings.of`
            // has nothing to refuse: an error from it is a fault, and goes up as one
            for (const k of Crossings.of( A, B, CONTACT_TOLERANCE )) {
                if (k.kind === "overlap") {
                    out.push( { kind : "crossing", curves : [a.id, b.id], contact : "overlap", at : uvOf( A, k.u0[0] ) } );
                    continue;
                }
                if (explained( r, a, b, k )) continue;
                out.push( { kind : "crossing", curves : [a.id, b.id], contact : k.contact, at : [k.point0[0] ?? 0, k.point0[1] ?? 0] } );
            }
        }
    // a spline crossing itself: its pieces that cannot cross themselves (`simplePieces`) two by two, where neighbours
    // meeting at their shared end is no contact
    curves.forEach( ( e, i ) => {
        const s = shapes[i];
        if (e.kind !== "spline" || s === undefined || s === null || "small" in s) return;
        if (s.kind !== "nurbs") throw new Error( `sketch: the spline "${e.id}" is not a NURBS curve` );
        const pieces = simplePieces( s.curve );
        for (let a = 0; a < pieces.length; a++)
            for (let b = a + 1; b < pieces.length; b++)
                for (const k of Crossings.of( { kind : "nurbs", curve : need( pieces[a] ) }, { kind : "nurbs", curve : need( pieces[b] ) }, CONTACT_TOLERANCE )) {
                    if (b === a + 1 && k.kind === "point" && k.contact === "end" && k.end0 === "end" && k.end1 === "start") continue;
                    const at = k.kind === "point" ? k.point0 : pointOn( need( pieces[a] ), need( k.u0[0] ) );
                    out.push( { kind : "crossing", curves : [e.id, e.id], contact : k.kind === "overlap" ? "overlap" : k.contact, at : [need( at[0] ), need( at[1] )] } );
                    return;
                }
    } );
    return out;
}

// where an overlap starts, for the report: the first curve's point at that parameter
function uvOf( c : CrossingCurve, u : number ) : Uv {
    if (c.kind === "segment") {
        const f0 = need( c.from[0] ), f1 = need( c.from[1] );
        return [f0 + u * (need( c.to[0] ) - f0), f1 + u * (need( c.to[1] ) - f1)];
    }
    if (c.kind === "arc" || c.kind === "circle") {
        const start = c.kind === "arc" ? c.start : 0;
        const { sin, cos } = Degrees.sinCos( start + u );
        return [need( c.centre[0] ) + c.radius * cos, need( c.centre[1] ) + c.radius * sin];
    }
    return pointOn( c.curve, u );
}

// a contact the sketch means: two ends at one place, a touch of a tangent pair, an end lying on a curve by `on` or
// `midpoint` (the end or a point coincident with it)
function explained( r : Reader, a : Entity, b : Entity, k : Crossing ) : boolean {
    if (k.kind !== "point") return false;
    // a spline's tangency explains no other contact: its tied joint is a shared end, which the joined-end test covers
    const spline = a.kind === "spline" || b.kind === "spline";
    if (k.contact === "touch") return !spline && r.tangents.has( pairKey( a.id, b.id ) );
    if (k.contact !== "end") return false;
    const pa = k.end0 === null ? null : endPoint( a, k.end0 ), pb = k.end1 === null ? null : endPoint( b, k.end1 );
    if (pa !== null && pb !== null && r.places.find( pa ) === r.places.find( pb )) return true;
    // two ends at one spot but not joined: still meant when either end is put on the other curve
    if (pa !== null && r.meant.has( `${r.places.find( pa )}|${b.id}` )) return true;
    if (pb !== null && r.meant.has( `${r.places.find( pb )}|${a.id}` )) return true;
    // an end touching a tangent curve (one end only: two unjoined ends are not what a tangency means)
    return !spline && (pa === null) !== (pb === null) && r.tangents.has( pairKey( a.id, b.id ) );
}

// the part of a gradient that lies in the kernel of the Jacobian, relative to its length: 0 when the constraints explain it
function outOfSpan( kernel : readonly Float64Array[], g : Float64Array ) : number {
    let gg = 0;
    for (const v of g) gg += v * v;
    const len = Math.sqrt( gg );
    if (!(len > 0)) return 0;
    let ss = 0;
    for (const k of kernel) {
        let s = 0;
        for (let i = 0; i < g.length; i++) s += need( k[i] ) * need( g[i] );
        ss += s * s;
    }
    return Math.sqrt( ss ) / len;
}

function chanceChecks( r : Reader, x : ArrayLike<number>, d : Diagnosis, m : Merges ) : Check[] {
    const out : Check[] = [];
    const n = r.system.variables.length;
    // one point per unknown position: points merged by elimination are the same point, not a chance
    const reps : PointVars[] = [];
    const taken = new Set<string>();
    for (const p of r.points.values()) {
        const key = `${String( m.classOf( p.u.index ) )}|${String( m.classOf( p.v.index ) )}`;
        if (taken.has( key )) continue;
        taken.add( key );
        reps.push( p );
    }
    // each point's position, read once (the triples below read each point's many times), and which pairs are close
    const at2 = reps.map( p => pointAt( p, x ) ), N = reps.length;
    const near = new Uint8Array( N * N );
    for (let i = 0; i < N; i++)
        for (let j = i + 1; j < N; j++) if (dist2( need( at2[i] ), need( at2[j] ) ) <= ALIGNED_TOLERANCE * ALIGNED_TOLERANCE) { near[i * N + j] = 1; near[j * N + i] = 1; }
    for (let i = 0; i < reps.length; i++)
        for (let j = i + 1; j < reps.length; j++) {
            const p = need( reps[i] ), q = need( reps[j] );
            if (near[i * N + j] !== 1) continue;
            const gu = new Float64Array( n ), gv = new Float64Array( n );
            gu[p.u.index] = 1; gu[q.u.index] = -1; gv[p.v.index] = 1; gv[q.v.index] = -1;
            if (outOfSpan( d.kernel, gu ) > EXPLAINED_TOLERANCE || outOfSpan( d.kernel, gv ) > EXPLAINED_TOLERANCE)
                out.push( { kind : "coincident-by-chance", points : [p.id, q.id] } );
        }
    for (let i = 0; i < reps.length; i++)
        for (let j = i + 1; j < reps.length; j++)
            for (let k = j + 1; k < reps.length; k++) {
                if (near[i * N + j] === 1 || near[i * N + k] === 1 || near[j * N + k] === 1) continue;
                const p = need( reps[i] ), q = need( reps[j] ), s = need( reps[k] );
                const P = need( at2[i] ), Q = need( at2[j] ), S = need( at2[k] );
                const c = cross( sub( Q, P ), sub( S, P ) );
                const longest = Math.sqrt( Math.max( dist2( P, Q ), dist2( P, S ), dist2( Q, S ) ) );
                if (Math.abs( c ) / longest > ALIGNED_TOLERANCE) continue;
                // the gradient of cross(Q − P, S − P)
                const g = new Float64Array( n );
                g[p.u.index] = (g[p.u.index] ?? 0) + (Q[1] - S[1]); g[p.v.index] = (g[p.v.index] ?? 0) + (S[0] - Q[0]);
                g[q.u.index] = (g[q.u.index] ?? 0) + (S[1] - P[1]); g[q.v.index] = (g[q.v.index] ?? 0) + (P[0] - S[0]);
                g[s.u.index] = (g[s.u.index] ?? 0) + (P[1] - Q[1]); g[s.v.index] = (g[s.v.index] ?? 0) + (Q[0] - P[0]);
                if (outOfSpan( d.kernel, g ) > EXPLAINED_TOLERANCE) out.push( { kind : "aligned-by-chance", points : [p.id, q.id, s.id] } );
            }
    return out;
}

// ---- missing dimensions ---------------------------------------------------------------------------------------------

function missingDimensions( r : Reader, x : ArrayLike<number>, d : Diagnosis, flexions : number ) : MissingDimension[] {
    if (flexions === 0) return [];
    const n = r.system.variables.length;
    const gradient = ( e : Eq ) : Float64Array => {
        const g = new Float64Array( n );
        for (const i of e.variables()) g[i] = e.derivative( i ).evaluate( x );
        return g;
    };
    // the candidates, in document order of their entities
    const candidates : { dim : MissingDimension; g : () => Float64Array }[] = [];
    // only segments drawn with a length: a length or an angle on one drawn with none could not be read back
    // (`line` takes its residual's scale from the drawing)
    const segments = [...r.entities.values()].filter( ( e ) : e is Extract<Entity, { kind : "segment" }> => e.kind === "segment"
        && Math.sqrt( dist2( need( r.points.get( e.from ) ).at, need( r.points.get( e.to ) ).at ) ) > ZERO_LENGTH );
    for (const e of segments) {
        const A = need( r.points.get( e.from ) ), B = need( r.points.get( e.to ) );
        const value = Math.sqrt( dist2( pointAt( A, x ), pointAt( B, x ) ) );
        if (!(value > ZERO_LENGTH)) continue; // a length of zero cannot be driven
        candidates.push( { dim : { kind : "length", of : [e.id], value }, g : () => gradient( d2( A, B ) ) } );
    }
    for (const e of r.entities.values()) {
        if (e.kind !== "circle" && e.kind !== "arc") continue;
        const k = round( r, e.id, e.id, "" );
        // a radius that is not positive cannot be driven (it would be refused): no suggestion
        const value = radiusAt( r, k, x );
        if (!(value > ZERO_LENGTH)) continue;
        candidates.push( { dim : { kind : "radius", of : [e.id], value }, g : () => gradient( radius2( k ) ) } );
    }
    for (let i = 0; i < segments.length; i++)
        for (let j = i + 1; j < segments.length; j++) {
            const a = need( segments[i] ), b = need( segments[j] );
            const ends = [a.from, a.to].map( p => r.places.find( p ) );
            if (!ends.includes( r.places.find( b.from ) ) && !ends.includes( r.places.find( b.to ) )) continue;
            const A = need( r.points.get( a.from ) ), B = need( r.points.get( a.to ) ), C = need( r.points.get( b.from ) ), D = need( r.points.get( b.to ) );
            const cr = crossE( A, B, C, D ), dt = dotE( A, B, C, D );
            const da = sub( pointAt( B, x ), pointAt( A, x ) ), db = sub( pointAt( D, x ), pointAt( C, x ) );
            let deg = Fdlibm.atan2( cross( da, db ), dot( da, db ) ) * DEGREES_PER_RADIAN;
            if (deg < 0) deg += 360;
            candidates.push( {
                dim : { kind : "angle", of : [a.id, b.id], value : deg },
                // the gradient of the angle, up to a positive factor: dot ∇cross − cross ∇dot
                g : () => { const gc = gradient( cr ), gd = gradient( dt ), c = cr.evaluate( x ), t = dt.evaluate( x ); return gc.map( ( v, k ) => t * v - c * need( gd[k] ) ); },
            } );
        }
    const pts = [...r.points.values()];
    for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) {
            const P = need( pts[i] ), Q = need( pts[j] );
            const value = Math.sqrt( dist2( pointAt( P, x ), pointAt( Q, x ) ) );
            if (!(value > ZERO_LENGTH)) continue;
            candidates.push( { dim : { kind : "distance", of : [P.id, Q.id], value }, g : () => gradient( d2( P, Q ) ) } );
        }

    // greedy: take a candidate when its gradient has a part in what is still free, then remove that part
    let free : Float64Array[] = d.kernel.map( k => Float64Array.from( k ) );
    const out : MissingDimension[] = [];
    for (const c of candidates) {
        if (out.length === flexions) break;
        const g = c.g();
        const len = Math.sqrt( g.reduce( ( s, v ) => s + v * v, 0 ) );
        if (!(len > 0)) continue;
        const w = new Float64Array( n );
        for (const k of free) {
            let s = 0;
            for (let i = 0; i < n; i++) s += need( k[i] ) * need( g[i] );
            for (let i = 0; i < n; i++) w[i] = need( w[i] ) + s * need( k[i] );
        }
        const wl = Math.sqrt( w.reduce( ( s, v ) => s + v * v, 0 ) );
        if (!(wl > EXPLAINED_TOLERANCE * len)) continue;
        for (let i = 0; i < n; i++) w[i] = need( w[i] ) / wl;
        // the free space less w: Gram–Schmidt of each vector without w, keeping one fewer
        const rest : Float64Array[] = [];
        for (const k of free) {
            const v = Float64Array.from( k );
            let s = 0;
            for (let i = 0; i < n; i++) s += need( v[i] ) * need( w[i] );
            for (let i = 0; i < n; i++) v[i] = need( v[i] ) - s * need( w[i] );
            for (const q of rest) {
                let t = 0;
                for (let i = 0; i < n; i++) t += need( v[i] ) * need( q[i] );
                for (let i = 0; i < n; i++) v[i] = need( v[i] ) - t * need( q[i] );
            }
            const l = Math.sqrt( v.reduce( ( a, b ) => a + b * b, 0 ) );
            if (l > EXPLAINED_TOLERANCE) rest.push( v.map( a => a / l ) );
        }
        free = rest;
        out.push( c.dim );
    }
    // ids safe to append: the default one when it is free, else the first free plain id
    const taken = new Set( r.ids );
    return out.map( m => {
        const def = constraintId( { kind : m.kind, of : m.of, value : m.value } );
        if (!taken.has( def )) { taken.add( def ); return m; }
        const base = `${m.kind}_${m.of.join( "_" )}`;
        let id = base;
        for (let k = 2; taken.has( id ); k++) id = `${base}_${String( k )}`;
        taken.add( id );
        return { ...m, id };
    } );
}
