// The sketch document (#322): what a program, a test or an agent writes, in TypeScript or as JSON. A draft format until
// milestone 2 closes (#229): it may still change, each change with a conversion script. Its words are those the owner
// accepted on 2026-12-12 (decision D7 on #197, docs/research/sketches-proposal.md §3.10): English ids, French labels.
//
// A sketch lives on a plane, in two coordinates (u, v) in millimetres: the project's rule "build flat on a plane, then
// move the plane". Everything has a stable id, chosen by the writer (`a`, `top-edge`), never an index. A constraint or a
// dimension without an id gets one made from its words (`horizontal(a)`, `distance(A,B)`), which is just as stable.
//
//     {
//       "sketch": 1,
//       "params": { "w": 40, "h": 20 },
//       "entities": [
//         { "id": "A", "kind": "point", "at": [0, 0] },
//         { "id": "B", "kind": "point", "at": [41, 1] },
//         { "id": "a", "kind": "segment", "from": "A", "to": "B" }
//       ],
//       "constraints": [
//         { "kind": "fixed", "of": ["A"] },
//         { "kind": "horizontal", "of": ["a"] },
//         { "kind": "length", "of": ["a"], "value": "w" }
//       ]
//     }

/** The version of the sketch format. */
export const SKETCH_FORMAT = 1;

/** A position in the sketch's plane, (u, v) in millimetres. */
export type Uv = readonly [number, number];

/** A point, at its recorded position: where the drawing (or the last saved solution) put it. */
export interface PointEntity {
    readonly id : string;
    readonly kind : "point";
    /** The recorded position: the solve starts from it, and the recorded orientations are read from it (D1). */
    readonly at : Uv;
    /** Helper geometry (auxiliaire): solved like the rest, but not part of the profile. */
    readonly auxiliary? : boolean;
}

/** A straight segment between two points. */
export interface SegmentEntity {
    readonly id : string;
    readonly kind : "segment";
    readonly from : string;
    readonly to : string;
    readonly auxiliary? : boolean;
}

/** A whole circle: a centre point and a radius, which is an unknown starting at its recorded value. */
export interface CircleEntity {
    readonly id : string;
    readonly kind : "circle";
    readonly centre : string;
    /** The recorded radius (mm). */
    readonly radius : number;
    readonly auxiliary? : boolean;
}

/**
 * A circular arc: a centre and two end points, counter-clockwise from `from` to `to`, plus the equation "both ends at
 * the same distance from the centre" (as in SolveSpace), so that joining an arc's end to a segment's end is a plain
 * merge of points.
 */
export interface ArcEntity {
    readonly id : string;
    readonly kind : "arc";
    readonly centre : string;
    readonly from : string;
    readonly to : string;
    readonly auxiliary? : boolean;
}

/**
 * A spline (#415): one smooth curve, a cubic B-spline in the kernel. It is one entity with a drawing mode (the owner's
 * decision of 2026-12-14, on #372): `through`, the only mode built yet, passes exactly through the sketch's points
 * `through`, in order, from the first to the last; `pen` (anchors and handles) and `control` (control points) come with
 * #372. Its points are ordinary points of the sketch: fixed, dimensioned or driven by parameters like any other. A
 * `tangent` between one of its ends and a segment or an arc that ends there sets the direction it leaves or arrives
 * along; otherwise its ends are free (natural). Its curve is `Fit.throughPoints` of the kernel, which the curve node
 * of the same name uses too.
 */
export interface SplineEntity {
    readonly id : string;
    readonly kind : "spline";
    /** How it is drawn: `through` (the default). */
    readonly mode? : "through";
    /** The points it passes through, in order: two or more, the first and the last its ends. */
    readonly through : readonly string[];
    readonly auxiliary? : boolean;
}

/** Anything drawn in a sketch. */
export type Entity = PointEntity | SegmentEntity | CircleEntity | ArcEntity | SplineEntity;

/** The constraints of the word table (D7), which take no value. */
export type ConstraintKind = "coincident" | "on" | "horizontal" | "vertical" | "parallel" | "perpendicular" | "tangent" | "equal"
    | "symmetric" | "midpoint" | "concentric" | "fixed";

/** The dimensions of the word table (D7), which take a value. */
export type DimensionKind = "distance" | "angle" | "radius" | "diameter" | "length";

/**
 * A constraint (no value). What `of` names, by kind:
 * * `coincident` [point, point]: the same place (two merges, eliminated exactly);
 * * `on` [point, curve]: the point lies on the segment's line, the circle or the arc's circle;
 * * `horizontal`, `vertical` [segment] or [point, point] (one merge);
 * * `parallel`, `perpendicular` [segment, segment];
 * * `tangent` [segment, circle or arc] or [circle or arc, circle or arc]: which side, or touching inside or outside, is
 *   the one drawn (D1); or [spline, segment or arc] (either order) sharing an end: the spline leaves or arrives there
 *   along the other curve, with no corner. That one holds by construction (it sets the spline's end direction) and adds
 *   no equation;
 * * `equal` [segment, segment] (lengths) or [circle or arc, circle or arc] (radii; two circles' radii are merged);
 * * `symmetric` [point, point] about `about` (a segment's line, or a point);
 * * `midpoint` [point, segment];
 * * `concentric` [circle or arc, circle or arc] (their centres merged);
 * * `fixed` [point], at `at` or else where it is recorded.
 */
export interface ConstraintSpec {
    readonly id? : string;
    readonly kind : ConstraintKind;
    readonly of : readonly string[];
    /** `symmetric` only: the segment or point of symmetry. */
    readonly about? : string;
    /** `fixed` only: where the point is held (by default its recorded position). */
    readonly at? : Uv;
}

/**
 * A dimension: a value, a number or an expression over the sketch's parameters (`"w / 2 + 5"`, the grammar of
 * docs/formats.md, evaluated by `core/Expr`). Lengths in millimetres, angles in degrees. What `of` names, by kind:
 * * `distance` [point, point], or [point, segment] (to the segment's line, on the side drawn);
 * * `length` [segment];
 * * `radius`, `diameter` [circle or arc];
 * * `angle` [segment, segment]: the angle turned counter-clockwise from the first segment's direction (from → to) to the
 *   second's, in degrees.
 */
export interface DimensionSpec {
    readonly id? : string;
    readonly kind : DimensionKind;
    readonly of : readonly string[];
    readonly value : number | string;
    /** A driving dimension (cote pilote, the default) imposes its value; a measured one (cote mesurée) reads it. */
    readonly drives? : boolean;
}

/** A sketch document. */
export interface SketchDocument {
    /** The format version, {@link SKETCH_FORMAT}. */
    readonly sketch : number;
    /** Default values of the parameters that dimensions name; a solve may override them. */
    readonly params? : Readonly<Record<string, number>>;
    readonly entities : readonly Entity[];
    readonly constraints : readonly (ConstraintSpec | DimensionSpec)[];
    /**
     * When true, the sketch must be fully constrained (D5: partial sketches are accepted unless the document asks
     * otherwise; 507's models ask): a sketch with a free direction left fails with `not-fully-constrained`.
     */
    readonly requireFull? : boolean;
    /**
     * What the sketch gives besides its regions and its report, as outputs of the sketch node (#323): ids of dimensions
     * (their measured value) and of points, segments, circles and arcs. Only what is listed here becomes an output.
     */
    readonly publish? : readonly string[];
}

/** Why a document was refused before solving. */
export type SketchErrorReason = "format" | "bad-id" | "duplicate-id" | "unknown-entity" | "wrong-kind" | "expression" | "bad-value"
    | "degenerate-drawing";

/** The named failure of reading a sketch document: what is wrong, and where. */
export class SketchError extends Error {
    /** What kind of mistake. */
    readonly reason : SketchErrorReason;
    /** The id of the entity or constraint at fault, or null for the document as a whole. */
    readonly at : string | null;
    constructor( reason : SketchErrorReason, at : string | null, message : string ) {
        super( message );
        this.name = "SketchError";
        this.reason = reason;
        this.at = at;
    }
}

/** An id: a letter or `_`, then letters, digits, `_` or `-`; the characters of names such as `a[b,c]` stay free. */
export const ID_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

const CONSTRAINT_KINDS : ReadonlySet<string> = new Set( ["coincident", "on", "horizontal", "vertical", "parallel", "perpendicular", "tangent",
    "equal", "symmetric", "midpoint", "concentric", "fixed"] );
const DIMENSION_KINDS : ReadonlySet<string> = new Set( ["distance", "angle", "radius", "diameter", "length"] );

/** True when the spec is a dimension (it carries a value). */
export function isDimension( c : ConstraintSpec | DimensionSpec ) : c is DimensionSpec {
    return DIMENSION_KINDS.has( c.kind );
}

/** True for a kind of constraint or dimension of the word table. */
function knownKind( kind : string ) : boolean {
    return CONSTRAINT_KINDS.has( kind ) || DIMENSION_KINDS.has( kind );
}

/** The id of a constraint or dimension: its own, or one made from its words, `kind(of,…)`. */
export function constraintId( c : ConstraintSpec | DimensionSpec ) : string {
    return c.id ?? `${c.kind}(${c.of.join( "," )})`;
}

// ---- reading untyped input (JSON) -------------------------------------------------------------------------------------

type Raw = Readonly<Record<string, unknown>>;

function isRaw( v : unknown ) : v is Raw { return typeof v === "object" && v !== null && !Array.isArray( v ); }

function badId( id : string ) : never {
    throw new SketchError( "bad-id", id, `the id "${id}" must start with a letter or _ and hold only letters, digits, _ and -` );
}

function text( o : Raw, key : string, id : string ) : string {
    const v = o[key];
    if (typeof v !== "string") throw new SketchError( "format", id, `"${id}" needs "${key}": the id of a point` );
    return v;
}

function auxiliary( o : Raw, id : string ) : { auxiliary? : boolean } {
    if (o.auxiliary !== undefined && typeof o.auxiliary !== "boolean")
        throw new SketchError( "format", id, `"${id}" has "auxiliary": true or false` );
    return o.auxiliary === true ? { auxiliary : true } : {};
}

/** True when every slot of the list holds a string; unlike `every`, a hole counts as not a string. */
function allText( list : unknown[] ) : list is string[] {
    for (let i = 0; i < list.length; i++) if (typeof list[i] !== "string") return false;
    return true;
}

/** True for [u, v], two finite numbers. */
export function isUv( p : unknown ) : p is Uv {
    return Array.isArray( p ) && p.length === 2 && typeof p[0] === "number" && typeof p[1] === "number" && Number.isFinite( p[0] ) && Number.isFinite( p[1] );
}

/**
 * Checks one entity of a document read from JSON (or written by a program that the type checker did not see), and
 * returns it typed. Throws a SketchError naming the entity and what is wrong.
 */
export function checkEntity( raw : unknown ) : Entity {
    if (!isRaw( raw ) || typeof raw.id !== "string") throw new SketchError( "format", null, "every entity is an object with a string id" );
    const id = raw.id;
    if (!ID_PATTERN.test( id )) badId( id );
    switch (raw.kind) {
        case "point":
            if (!isUv( raw.at )) throw new SketchError( "format", id, `the point "${id}" needs "at": [u, v], two finite numbers` );
            return { id, kind : "point", at : raw.at, ...auxiliary( raw, id ) };
        case "segment":
            return { id, kind : "segment", from : text( raw, "from", id ), to : text( raw, "to", id ), ...auxiliary( raw, id ) };
        case "arc":
            return { id, kind : "arc", centre : text( raw, "centre", id ), from : text( raw, "from", id ), to : text( raw, "to", id ), ...auxiliary( raw, id ) };
        case "circle": {
            const radius = raw.radius;
            if (typeof radius !== "number" || !(radius > 0) || !Number.isFinite( radius ))
                throw new SketchError( "bad-value", id, `the circle "${id}" needs a positive recorded radius` );
            return { id, kind : "circle", centre : text( raw, "centre", id ), radius, ...auxiliary( raw, id ) };
        }
        case "spline": {
            if (raw.mode !== undefined && raw.mode !== "through")
                throw new SketchError( "format", id, raw.mode === "pen" || raw.mode === "control" ? `the spline "${id}" is drawn "${raw.mode}", which comes with #372; the mode built yet is "through"`
                    : `the spline "${id}" has the mode ${JSON.stringify( raw.mode )}; the modes are through, pen and control (pen and control come with #372)` );
            const through = raw.through;
            if (!Array.isArray( through ) || !allText( through ) || through.length < 2)
                throw new SketchError( "format", id, `the spline "${id}" needs "through": the ids of two points or more, in order` );
            return { id, kind : "spline", ...(raw.mode === "through" ? { mode : "through" as const } : {}), through : through.slice(), ...auxiliary( raw, id ) };
        }
        default:
            throw new SketchError( "format", id, `the entity "${id}" has the kind "${String( raw.kind )}"; the kinds are point, segment, circle, arc and spline` );
    }
}

/** Checks one constraint or dimension of a document read from JSON, and returns it typed. Throws a SketchError. */
export function checkConstraint( raw : unknown ) : ConstraintSpec | DimensionSpec {
    if (!isRaw( raw ) || typeof raw.kind !== "string" || !knownKind( raw.kind ))
        throw new SketchError( "format", null, `a constraint has the kind "${isRaw( raw ) ? String( raw.kind ) : "?"}"; the kinds are those of the word table (docs/sketch.md)` );
    const kind = raw.kind;
    const of = raw.of;
    if (!Array.isArray( of ) || !allText( of ))
        throw new SketchError( "format", typeof raw.id === "string" ? raw.id : null, `a constraint "${kind}" names its entities in "of", a list of ids` );
    if (raw.id !== undefined && (typeof raw.id !== "string" || !ID_PATTERN.test( raw.id ))) badId( typeof raw.id === "string" ? raw.id : JSON.stringify( raw.id ) );
    const named = typeof raw.id === "string" ? { id : raw.id } : {};
    if (DIMENSION_KINDS.has( kind )) {
        const value = raw.value;
        const label = constraintId( { kind : kind as DimensionKind, of, value : 0, ...named } );
        if (typeof value !== "number" && typeof value !== "string") throw new SketchError( "format", label, `"${label}" has a "value": a number or an expression` );
        if (raw.drives !== undefined && typeof raw.drives !== "boolean") throw new SketchError( "format", label, `"${label}" has "drives": true or false` );
        return { kind : kind as DimensionKind, of, value, ...named, ...(raw.drives === false ? { drives : false } : {}) };
    }
    const label = constraintId( { kind : kind as ConstraintKind, of, ...named } );
    if (raw.about !== undefined && typeof raw.about !== "string") throw new SketchError( "format", label, `"${label}" has "about": the id of a segment or a point` );
    if (raw.at !== undefined && !isUv( raw.at )) throw new SketchError( "format", label, `"${label}" has "at": [u, v], two finite numbers` );
    return { kind : kind as ConstraintKind, of, ...named, ...(typeof raw.about === "string" ? { about : raw.about } : {}), ...(isUv( raw.at ) ? { at : raw.at } : {}) };
}
