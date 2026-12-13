// The diagnosis of a solved system (#321, docs/research/sketches-proposal.md §3.3, step 4): what is still free, which
// constraints depend on one another, whether they agree, and which parts are rigid. It is what makes a model feel
// solved: the report says it, and never chooses for the user.
//
// The full Jacobian. Every constraint is one row, in document order, at the given point (the solved one):
// * an equation, its gradient (Expr.derivative, exact);
// * a merge of a and b, the row e_a − e_b; a fix of v, the row e_v.
// Merges and fixes are the constraints the solver eliminates before solving (Elimination.ts). Here they are put back as
// the linear rows they are, so a dependent group can mix an eliminated horizontal and a dimension. Each row is scaled
// to unit length (a row's scale is its equation's unit, and the rank must not depend on it); a zero row stays zero.
//
// What the report gives:
// * **the rank** by SVD (Svd.ts), with the named relative threshold RANK_TOLERANCE, and the **freedom** n − rank;
// * the **free directions**: a basis of the kernel of the Jacobian, split, after Foufou and Michelucci ("Interrogating
//   witnesses for geometric constraint solving", Information and Computation 216, 2012, §3 and §4.5), into
//   **displacements** (the whole system moves as one, as the client's `motions` say: a sketch slides or turns on its
//   plane) and **flexions** (the shape changes). The flexions are written with the displacements held still: the
//   variables that pin the displacements (the pivots of their echelon form) do not move in them, so each flexion reads
//   as one motion of the shape with the rest of the system standing where it is;
// * the **dependent groups**: the rows are read in document order, and a row is independent when it lies outside the
//   span of the independent rows before it (a greedy basis, the lexicographically first one). Each other row is a
//   unique combination of the independent rows; the rows that combination uses, with the row itself, are its
//   **fundamental circuit** with respect to that basis, which is a minimal dependent group (Oxley, "Matroid theory",
//   2nd ed., 2011, Corollary 1.2.6). It depends only on document order, never on the order in which the constraints
//   were added. A group is **redundant** when each of its constraints holds at the point, **in conflict** otherwise. It
//   is returned whole: which one becomes a measured dimension is the user's choice (FreeCAD's `System::diagnose` picks
//   one by popularity instead; this solver never does);
// * **rigidity**: `fixedRelative` answers "are these two elements fixed relative to each other?" and `rigidParts` gives
//   the maximal rigid parts (Foufou and Michelucci 2012, propositions 5 and 6, §5.1 and §5.2).
//
// The package knows no geometry: the displacements come from the client (the sketch knows its points and lines), as
// `motions`, the velocity of every variable under each infinitesimal motion of the whole (in 2D: two translations and
// a rotation). Without motions, every free direction is a flexion and rigid means not moving at all.

import { leastSquares } from "./Dense.js";
import { echelon, rank, rankOfVectors, svd } from "./Svd.js";
import type { System, Variable } from "./System.js";
import { RANK_TOLERANCE, RESIDUAL_TOLERANCE } from "./Tolerances.js";

/** An infinitesimal motion of the whole system, given by the client: the velocity of each variable, by index. */
export interface Motion {
    /** Its name, for the report ("slide along x", "turn about the origin"). */
    readonly name : string;
    /** The velocity of each variable at the point, by index (one entry per variable of the system). */
    readonly velocity : ArrayLike<number>;
}

/** Options of a diagnosis. */
export interface DiagnoseOptions {
    /**
     * The infinitesimal motions of the whole that the constraints cannot see (a sketch on its plane: two translations
     * and a rotation), as velocities at the point. Without them every free direction counts as a flexion.
     */
    readonly motions? : readonly Motion[];
}

/** One variable's rate in a free direction. */
export interface Rate {
    /** The variable's name. */
    readonly variable : string;
    /** Its rate: how much it moves when the direction's leading variable moves by 1. */
    readonly rate : number;
}

/** A free direction of the system: a vector of the kernel of the full Jacobian. */
export interface Direction {
    /** The variable that leads it, whose rate is exactly 1; it is 0 in every other direction of the same list. */
    readonly lead : string;
    /** The variables that move, with their rates, in declaration order (the others do not move). */
    readonly moves : readonly Rate[];
    /** The whole vector, by variable index. */
    readonly vector : Float64Array;
}

/** A displacement: a free direction that moves the whole system as one. */
export interface Displacement {
    /**
     * The direction as a combination of the client's motions: its leading motion with weight exactly 1, absent from the
     * other displacements, then the later motions it needs (a turn about a fixed point that is not the origin is
     * "turn about the origin" plus two slides).
     */
    readonly of : readonly { readonly motion : string; readonly weight : number }[];
    /** The variables that move, with their rates, in declaration order. */
    readonly moves : readonly Rate[];
    /** The whole vector, by variable index. */
    readonly vector : Float64Array;
}

/** A group of constraints tied together: a fundamental circuit of the rows of the full Jacobian. */
export interface DependentGroup {
    /** Redundant: every constraint of the group holds at the point. Conflict: one of them does not. */
    readonly kind : "redundant" | "conflict";
    /** The constraint whose row depends on the earlier ones: the latest of the group in document order. */
    readonly constraint : string;
    /** Every constraint of the group, by name, in document order (the one above included). */
    readonly group : readonly string[];
}

/** The diagnosis of a system at a point. */
export interface Diagnosis {
    /** The number of variables (the columns of the full Jacobian). */
    readonly variables : number;
    /** The rank of the full Jacobian. */
    readonly rank : number;
    /** The number of free directions: variables − rank, displacements and flexions together. */
    readonly freedom : number;
    /** The free directions that move the whole system as one, in the order of the client's motions. */
    readonly displacements : readonly Displacement[];
    /** The free directions that change the shape, with the displacements held still. */
    readonly flexions : readonly Direction[];
    /** The dependent groups, in the document order of their `constraint`. */
    readonly groups : readonly DependentGroup[];
    /** The independent constraints, in document order: as many as the rank, unless `rankGap` says otherwise. */
    readonly independent : readonly string[];
    /**
     * The rank minus the number of independent constraints, 0 when they agree. The two use the same relative threshold
     * but not the same test (singular values against distances to a span); on a nearly singular system they can differ,
     * and the report says so rather than hide it. The SVD rank is the authority.
     */
    readonly rankGap : number;
    /** The equations whose gradient is not finite at the point (a distance between coincident points): left out. */
    readonly notFinite : readonly string[];
    /** The singular values of the full Jacobian, its rows of unit length, in decreasing order. */
    readonly singularValues : Float64Array;
    /** An orthonormal basis of the kernel of the full Jacobian, by variable index: `freedom` vectors. */
    readonly kernel : readonly Float64Array[];
    /** The client's motions, as given. */
    readonly motions : readonly Motion[];
    /** The system's variables, for naming. */
    readonly names : readonly string[];
}

/**
 * Diagnoses a system at a point, usually the values of a solve (`solve(system).values`): the rank and freedom of its full
 * Jacobian, its free directions split into displacements and flexions, and its dependent groups, redundant or in
 * conflict. Throws when the point does not give one finite value per variable.
 */
export function diagnose( system : System, values : ArrayLike<number>, options : DiagnoseOptions = {} ) : Diagnosis {
    const vars = system.variables;
    const n = vars.length;
    if (values.length !== n) throw new Error( `diagnose: ${String( values.length )} values for ${String( n )} variables` );
    for (let i = 0; i < n; i++)
        if (!Number.isFinite( at( values, i ) )) throw new Error( `diagnose: the value of "${el( vars, i ).name}" is not finite` );
    const motions = options.motions ?? [];
    for (const m of motions) {
        if (m.velocity.length !== n) throw new Error( `diagnose: the motion "${m.name}" gives ${String( m.velocity.length )} velocities for ${String( n )} variables` );
        for (let i = 0; i < n; i++)
            if (!Number.isFinite( at( m.velocity, i ) )) throw new Error( `diagnose: the motion "${m.name}" moves "${el( vars, i ).name}" at a rate that is not finite` );
    }

    // the rows of the full Jacobian, unit length, in document order; and each constraint's residual at the point
    const rows : { name : string; row : Float64Array; held : boolean }[] = [];
    const notFinite : string[] = [];
    for (const c of system.constraints) {
        const row = new Float64Array( n );
        let residual : number;
        if (c.kind === "equation") {
            for (const v of c.expr.variables()) row[v] = c.expr.derivative( v ).evaluate( values );
            residual = c.expr.residual( values );
        } else if (c.kind === "merge") {
            row[c.a] = 1;
            row[c.b] = -1;
            residual = at( values, c.a ) - at( values, c.b );
        } else {
            row[c.variable] = 1;
            residual = at( values, c.variable ) - c.value;
        }
        if (!row.every( Number.isFinite )) { notFinite.push( c.name ); continue; }
        let s = 0;
        for (const x of row) s += x * x;
        const norm = Math.sqrt( s );
        if (norm > 0) for (let i = 0; i < n; i++) row[i] = at( row, i ) / norm;
        rows.push( { name : c.name, row, held : Math.abs( residual ) <= RESIDUAL_TOLERANCE } );
    }

    // rank and kernel by SVD (a system with no constraint has every direction free)
    const s = svd( rows.map( r => r.row ), n );
    const r = rows.length === 0 ? 0 : rank( s, RANK_TOLERANCE );
    const kernel = s.vectors.slice( r );

    // displacements: the combinations of the motions that lie in the kernel. A combination M c is in the kernel when its
    // part outside the kernel, (I − K Kᵀ) M c, vanishes; those c are the kernel of the projected motions, read in the
    // motion order by echelon form so that each displacement is led by one motion.
    const outside = motions.map( m => {
        const p = Float64Array.from( m.velocity );
        for (const k of kernel) { const d = dot( k, p ); for (let i = 0; i < n; i++) p[i] = at( p, i ) - d * at( k, i ); }
        return p;
    } );
    const mk = motions.length;
    let weights : Float64Array[] = [];
    if (mk > 0) {
        const ps = svd( Array.from( { length : n }, ( _, i ) => Float64Array.from( outside, p => at( p, i ) ) ), mk );
        // the projected motions as the columns of an n × mk matrix; its kernel: right singular vectors of zero value
        // (relative to the largest motion, so that a motion wholly inside the kernel, with nothing outside, counts)
        const scale = Math.max( 0, ...motions.map( m => norm2( m.velocity ) ) );
        weights = ps.vectors.filter( ( _, k ) => !( at( ps.values, k ) > RANK_TOLERANCE * scale ) );
    }
    // each displacement as a vector over the variables with its weights over the motions appended, in echelon form over
    // the motions: each is led by one motion (weight exactly 1), absent from the others ("slide along x", "turn")
    const augmented = weights.map( w => {
        const v = new Float64Array( n + mk );
        motions.forEach( ( m, j ) => { const c = at( w, j ); for (let i = 0; i < n; i++) v[i] = at( v, i ) + c * at( m.velocity, i ); } );
        v.set( w, n );
        return v;
    } );
    const dRows = echelon( augmented, motions.map( ( _, j ) => n + j ), RANK_TOLERANCE ).rows;
    // the variables that pin the displacements: the pivots of their echelon form over the variables
    const pins = echelon( dRows.map( row => row.slice( 0, n ) ), vars.map( v => v.index ), RANK_TOLERANCE ).pivots;
    // the kernel in echelon form, the pins first: rows led by a pin span, with the flexions, the displacements; the
    // other rows are zero on every pin, so they are the flexions with the displacements held still
    const pinned = new Set( pins );
    const kEchelon = echelon( kernel, [...pins, ...vars.map( v => v.index ).filter( i => !pinned.has( i ) )], RANK_TOLERANCE );
    const names = vars.map( v => v.name );
    const direction = ( v : Float64Array, lead : number ) : Direction => ( {
        lead : el( names, lead ),
        moves : names.flatMap( ( name, i ) => at( v, i ) === 0 ? [] : [{ variable : name, rate : at( v, i ) }] ),
        vector : v,
    } );
    const displacements = dRows.map( ( row ) : Displacement => {
        // the vector recomputed from the cleaned weights, so that a displacement that is one motion is that motion exactly
        const v = new Float64Array( n );
        motions.forEach( ( m, j ) => { const c = at( row, n + j ); if (c !== 0) for (let i = 0; i < n; i++) v[i] = at( v, i ) + c * at( m.velocity, i ); } );
        // a variable the displacement leaves still (a fixed point under the turn about it) moves by rounding only
        const big = maxAbs( v );
        for (let i = 0; i < n; i++) if (Math.abs( at( v, i ) ) <= RANK_TOLERANCE * big) v[i] = 0;
        return {
            of : motions.flatMap( ( m, j ) => at( row, n + j ) === 0 ? [] : [{ motion : m.name, weight : at( row, n + j ) }] ),
            moves : names.flatMap( ( name, i ) => at( v, i ) === 0 ? [] : [{ variable : name, rate : at( v, i ) }] ),
            vector : v,
        };
    } );
    const flexions = kEchelon.rows.flatMap( ( v, k ) => pinned.has( at( kEchelon.pivots, k ) ) ? [] : [direction( v, at( kEchelon.pivots, k ) )] );

    // dependent groups: a greedy basis of the rows in document order (modified Gram–Schmidt, twice: "twice is enough",
    // Giraud, Langou and Rozložník, Computers and Mathematics with Applications 50, 2005), then each dependent row's
    // unique combination of the independent rows before it, by least squares (Householder QR, Dense.ts)
    const basis : Float64Array[] = [];
    const chosen : number[] = [];
    const groups : DependentGroup[] = [];
    rows.forEach( ( row, i ) => {
        const w = Float64Array.from( row.row );
        for (let pass = 0; pass < 2; pass++)
            for (const q of basis) { const d = dot( q, w ); for (let k = 0; k < n; k++) w[k] = at( w, k ) - d * at( q, k ); }
        const dist = norm2( w );
        // a row of unit length at a distance above the threshold from the span: independent (a zero row never is)
        if (dist > RANK_TOLERANCE) {
            basis.push( w.map( x => x / dist ) );
            chosen.push( i );
            return;
        }
        const members = combination( rows, chosen, row.row, n );
        const group = [...members.map( j => el( rows, j ) ), row];
        groups.push( {
            kind : group.every( g => g.held ) ? "redundant" : "conflict",
            constraint : row.name,
            group : group.map( g => g.name ),
        } );
    } );

    return {
        variables : n, rank : r, freedom : n - r, displacements, flexions, groups,
        independent : chosen.map( i => el( rows, i ).name ), rankGap : r - chosen.length, notFinite,
        singularValues : s.values, kernel, motions, names,
    };
}

/**
 * Whether the variables `a` and `b` (two elements: a point's coordinates, a line's parameters) are fixed relative to
 * each other in a diagnosed system: whether their union is a rigid part. A part Y is rigid when every free direction,
 * restricted to Y, is the restriction of a motion of the whole (Foufou and Michelucci 2012, propositions 5 and 6): the
 * free directions add nothing to the motions there. Without motions, rigid means that no free direction moves Y.
 */
export function fixedRelative( d : Diagnosis, a : readonly Variable[], b : readonly Variable[] ) : boolean {
    return rigid( d, [...a, ...b].map( v => v.index ) );
}

/** A named element of a system: a point, a line, a circle, by the variables that describe it. */
export interface Element {
    readonly name : string;
    readonly variables : readonly Variable[];
}

/** A maximal rigid part: elements fixed relative to one another, to which no other element can be added. */
export interface RigidPart {
    /** The elements of the part, by name, in the order given. */
    readonly elements : readonly string[];
}

/**
 * The maximal rigid parts of a diagnosed system, over the elements given (Foufou and Michelucci 2012, §5.1 and §5.2).
 * Each part grows from an **anchor**: one element, or two, rigid together and with every motion of the whole visible
 * on them (in 2D, two points at a fixed distance, or a line and a point off it; one point alone is not one, since it
 * does not see the rotation about itself). From an anchor, each other element is added, in the order given, when the
 * part stays rigid; the part an anchor grows into is unique, so the order changes nothing. Anchors are tried in the
 * order given, skipping those already inside a part. Parts can share elements (two bars hinged at a point). Cost:
 * O(e²) rigidity tests of small matrices for e elements, enough for a sketch.
 */
export function rigidParts( d : Diagnosis, elements : readonly Element[] ) : readonly RigidPart[] {
    const full = rankOfVectors( d.motions.map( m => m.velocity ), d.variables, RANK_TOLERANCE );
    const cols = elements.map( e => e.variables.map( v => v.index ) );
    const parts : number[][] = [];
    const covered = ( ids : readonly number[] ) : boolean => parts.some( p => ids.every( i => p.includes( i ) ) );
    const sees = ( ys : readonly number[] ) : number => rankOfVectors( d.motions.map( m => restrict( m.velocity, ys ) ), ys.length, RANK_TOLERANCE );
    for (let i = 0; i < elements.length; i++) {
        for (let j = i; j < elements.length; j++) {
            const anchor = i === j ? [i] : [i, j];
            if (covered( anchor )) continue;
            const ys = anchor.flatMap( k => el( cols, k ) );
            if (!rigid( d, ys ) || sees( ys ) !== full) continue;
            const part = [...anchor];
            let grown = ys;
            for (let k = 0; k < elements.length; k++) {
                if (part.includes( k )) continue;
                const next = [...grown, ...el( cols, k )];
                if (rigid( d, next )) { part.push( k ); grown = next; }
            }
            part.sort( ( p, q ) => p - q );
            parts.push( part );
        }
    }
    return parts.map( p => ( { elements : p.map( k => el( elements, k ).name ) } ) );
}

// whether the part of variables ys is rigid: the free directions restricted to ys add no rank to the motions there
function rigid( d : Diagnosis, ys : readonly number[] ) : boolean {
    const ms = d.motions.map( m => restrict( m.velocity, ys ) );
    const ks = d.kernel.map( k => restrict( k, ys ) );
    return rankOfVectors( [...ms, ...ks], ys.length, RANK_TOLERANCE ) === rankOfVectors( ms, ys.length, RANK_TOLERANCE );
}

// the unique combination of the chosen rows that gives `row`: the indices (into rows) of the rows it uses
function combination( rows : readonly { row : Float64Array }[], chosen : readonly number[], row : Float64Array, n : number ) : number[] {
    const k = chosen.length;
    if (k === 0) return []; // a zero row: a group of its own
    // the chosen rows as the columns of an n × k matrix of full column rank (k ≤ n, they are independent)
    const a = new Float64Array( n * k );
    chosen.forEach( ( i, j ) => { a.set( el( rows, i ).row, j * n ); } );
    const c = leastSquares( a, Float64Array.from( row ), n, k );
    if (c === null) throw new Error( "diagnose: the independent rows are not of full rank" );
    const big = maxAbs( c );
    return chosen.filter( ( _, j ) => Math.abs( at( c, j ) ) > RANK_TOLERANCE * big );
}

function restrict( v : ArrayLike<number>, ys : readonly number[] ) : Float64Array { return Float64Array.from( ys, i => at( v, i ) ); }
function dot( a : ArrayLike<number>, b : ArrayLike<number> ) : number { let s = 0; for (let i = 0; i < a.length; i++) s += at( a, i ) * at( b, i ); return s; }
function norm2( a : ArrayLike<number> ) : number { return Math.sqrt( dot( a, a ) ); }
function maxAbs( a : ArrayLike<number> ) : number { let m = 0; for (let i = 0; i < a.length; i++) { const x = Math.abs( at( a, i ) ); if (x > m) m = x; } return m; }

function at( a : ArrayLike<number>, i : number ) : number {
    const x = a[i];
    if (x === undefined) throw new Error( `diagnose: index ${String( i )} out of range` );
    return x;
}

function el<T>( a : readonly T[], i : number ) : T {
    const x = a[i];
    if (x === undefined) throw new Error( `diagnose: index ${String( i )} out of range` );
    return x;
}
