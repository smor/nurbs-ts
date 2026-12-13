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
//   2nd ed., 2011, Corollary 1.2.6). It depends only on the order of the system's constraints, which the client makes
//   the document's (stable), not the order of edits in an editor; with a single dependency the group is the same in
//   any order. A group is **redundant** when its constraints can all hold (each holds at the point, or the group alone,
//   solved from the point, holds every one), **in conflict** otherwise. It
//   is returned whole: which one becomes a measured dimension is the user's choice (FreeCAD's `System::diagnose` picks
//   one by popularity instead; this solver never does);
// * **rigidity**: `fixedRelative` answers "are these two elements fixed relative to each other?" and `rigidParts` gives
//   the maximal rigid parts (Foufou and Michelucci 2012, propositions 5 and 6, §5.1 and §5.2).
//
// The package knows no geometry: the displacements come from the client (the sketch knows its points and lines), as
// `motions`, the velocity of every variable under each infinitesimal motion of the whole (in 2D: two translations and
// a rotation). Without motions, every free direction is a flexion and rigid means not moving at all.

import { echelon, rank, rankOfVectors, svd } from "./Svd.js";
import { solve } from "./Solve.js";
import { System, type Variable } from "./System.js";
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

/**
 * One variable's rate in a free direction. Directions are given by variables: the client (the sketch, #322) groups them
 * into its entities ("p3 slides along a").
 */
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
    /**
     * Redundant: the constraints of the group can all hold (each holds at the point, or the group solved alone from the
     * point holds every one). Conflict: they cannot.
     */
    readonly kind : "redundant" | "conflict";
    /** The constraint whose row depends on the earlier ones: the latest of the group in document order. */
    readonly constraint : string;
    /** Every constraint of the group, by name, in document order (the one above included). */
    readonly group : readonly string[];
}

/**
 * The diagnosis of a system at a point. `fixedRelative` and `rigidParts` accept only the very object `diagnose`
 * returned: they read private copies kept for it, so a copy of its fields, however exact, is refused.
 */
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
     * and the report says so rather than hide it (by a positive or a negative number). The SVD rank is the authority.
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
 * conflict. Throws when the point does not give one finite value per variable, and when two motions differ in size by
 * more than a double's range, so that a displacement's weight in the client's motions cannot be written.
 */
export function diagnose( system : System, values : ArrayLike<number>, options : DiagnoseOptions = {} ) : Diagnosis {
    const vars = system.variables;
    const n = vars.length;
    if (values.length !== n) throw new Error( `diagnose: ${String( values.length )} values for ${String( n )} variables` );
    for (let i = 0; i < n; i++)
        if (!Number.isFinite( at( values, i ) )) throw new Error( `diagnose: the value of "${el( vars, i ).name}" is not finite` );
    // a copy of the motions: the report and the rigidity queries on it never see a later change to the caller's arrays
    // (read by index, as the type says, never through an iterator)
    const motions : Motion[] = ( options.motions ?? [] ).map( m => ( { name : m.name, velocity : copy( m.velocity ) } ) );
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
            // added, so that a merge of a variable with itself is the zero row it is
            row[c.a] = at( row, c.a ) + 1;
            row[c.b] = at( row, c.b ) - 1;
            residual = at( values, c.a ) - at( values, c.b );
        } else {
            row[c.variable] = 1;
            residual = at( values, c.variable ) - c.value;
        }
        if (!row.every( Number.isFinite )) { notFinite.push( c.name ); continue; }
        normalize( row );
        // a merge or a fix holds exactly or not at all, as in the elimination (===); an equation within the tolerance
        const held = c.kind === "equation" ? Math.abs( residual ) <= RESIDUAL_TOLERANCE : residual === 0;
        rows.push( { name : c.name, row, held } );
    }

    // rank and kernel by SVD (a system with no constraint has every direction free)
    const s = svd( rows.map( r => r.row ), n );
    const r = rows.length === 0 ? 0 : rank( s, RANK_TOLERANCE );
    const kernel = s.vectors.slice( r );

    // displacements: the combinations of the motions that lie in the kernel. The motions are first scaled to unit
    // length (a slide moves every point by 1, a turn by its distance to the origin, which has the coordinates' unit), so
    // that every threshold below is absolute and does not depend on the unit. A combination M c is in the kernel when
    // its part outside the kernel, (I − K Kᵀ) M c, vanishes; those c are the kernel of the projected motions, read in
    // the motion order by echelon form so that each displacement is led by one motion.
    const mk = motions.length;
    const sizes = motions.map( m => scaled( m.velocity ) );
    const units = unitsOf( motions );
    const outside = units.map( u => {
        const p = Float64Array.from( u );
        for (const k of kernel) { const d = dot( k, p ); for (let i = 0; i < n; i++) p[i] = at( p, i ) - d * at( k, i ); }
        return p;
    } );
    let weights : Float64Array[] = [];
    if (mk > 0) {
        // the projected motions as the columns of an n × mk matrix (each of length at most 1); its kernel: the right
        // singular vectors of zero value, absolutely
        const ps = svd( Array.from( { length : n }, ( _, i ) => Float64Array.from( outside, p => at( p, i ) ) ), mk );
        weights = ps.vectors.filter( ( _, k ) => !( at( ps.values, k ) > RANK_TOLERANCE ) );
    }
    // each displacement as a vector over the variables with its weights over the unit motions appended, in echelon form
    // over the motions: each is led by one motion, absent from the others ("slide along x", "turn")
    const augmented = weights.map( w => {
        const v = new Float64Array( n + mk );
        units.forEach( ( u, j ) => { const c = at( w, j ); for (let i = 0; i < n; i++) v[i] = at( v, i ) + c * at( u, i ); } );
        v.set( w, n );
        return v;
    } );
    // A combination that moves nothing (the turn of a point at the origin, the two slides of parallel lines, which
    // both move only their offsets, a fixed point's turn about itself written with the slides) is in that kernel too,
    // but it is no direction. Each row's vector is recomputed from its cleaned weights, and kept only when it lies
    // farther than RANK_TOLERANCE × Σ |c_j| from the span of those kept before: Σ |c_j| is the size of the terms before
    // they cancel (each unit motion has length 1), so rounding left by a cancellation is never taken for a direction.
    // The kept ones are a basis of the displacements. They are reported in the client's motions: the weights divided
    // by the motions' lengths, then scaled so that the leading motion has weight exactly 1.
    const names = vars.map( v => v.name );
    const displacements : Displacement[] = [];
    const spanned : Float64Array[] = [];
    for (const row of echelon( augmented, motions.map( ( _, j ) => n + j ), RANK_TOLERANCE ).rows) {
        const v = new Float64Array( n );
        let size = 0;
        units.forEach( ( u, j ) => { const c = at( row, n + j ); size += Math.abs( c ); if (c !== 0) for (let i = 0; i < n; i++) v[i] = at( v, i ) + c * at( u, i ); } );
        const w = Float64Array.from( v );
        for (let pass = 0; pass < 2; pass++)
            for (const q of spanned) { const d = dot( q, w ); for (let k = 0; k < n; k++) w[k] = at( w, k ) - d * at( q, k ); }
        const dist = norm2( w );
        if (!( dist > RANK_TOLERANCE * size )) continue;
        spanned.push( w.map( x => x / dist ) );
        // in the client's motions: weight c_j / |m_j|, the leading one (the first nonzero) made 1
        // Formed as the ratio to the leading motion, (c_j · root_l · largest_l) / (c_l · root_j · largest_j), with
        // mantissas and exponents kept apart (ratio), so that no intermediate overflows or underflows (motions of size
        // 1e-310 give c_j / |m_j| = ±Infinity, and their quotient NaN). A weight that a double cannot hold, too large
        // or too small but not zero (motions whose sizes differ by more than its range), is refused.
        const used = ( j : number ) : boolean => at( row, n + j ) !== 0 && el( sizes, j ).largest > 0;
        const l = motions.findIndex( ( _, j ) => used( j ) );
        const weight = motions.map( ( m, j ) => {
            if (j === l) return 1;
            if (!used( j )) return 0;
            const sj = el( sizes, j ), sl = el( sizes, l );
            const w = ratio( [ at( row, n + j ), sl.root, sl.largest ], [ at( row, n + l ), sj.root, sj.largest ] );
            if (!Number.isFinite( w ) || w === 0)
                throw new Error( `diagnose: the motions "${el( motions, l ).name}" and "${m.name}" differ in size beyond what a double holds` );
            return w;
        } );
        const of = motions.flatMap( ( m, j ) => at( weight, j ) === 0 ? [] : [{ motion : m.name, weight : at( weight, j ) }] );
        const vec = new Float64Array( n );
        motions.forEach( ( m, j ) => { const c = at( weight, j ); if (c !== 0) for (let i = 0; i < n; i++) vec[i] = at( vec, i ) + c * at( m.velocity, i ); } );
        // a variable the displacement leaves still (a fixed point under the turn about it) moves by rounding only
        const big = maxAbs( vec );
        for (let i = 0; i < n; i++) if (Math.abs( at( vec, i ) ) <= RANK_TOLERANCE * big) vec[i] = 0;
        displacements.push( { of, moves : names.flatMap( ( name, i ) => at( vec, i ) === 0 ? [] : [{ variable : name, rate : at( vec, i ) }] ), vector : vec } );
    }
    // the variables that pin the displacements: the pivots of their echelon form over the variables, computed on the
    // orthonormal basis of the same span (a turn's vector can be a million times longer than a slide's)
    const pins = echelon( spanned, vars.map( v => v.index ), RANK_TOLERANCE ).pivots;
    // the kernel in echelon form, the pins first: rows led by a pin span, with the flexions, the displacements; the
    // other rows are zero on every pin, so they are the flexions with the displacements held still
    const pinned = new Set( pins );
    const kEchelon = echelon( kernel, [...pins, ...vars.map( v => v.index ).filter( i => !pinned.has( i ) )], RANK_TOLERANCE );
    const direction = ( v : Float64Array, lead : number ) : Direction => ( {
        lead : el( names, lead ),
        moves : names.flatMap( ( name, i ) => at( v, i ) === 0 ? [] : [{ variable : name, rate : at( v, i ) }] ),
        vector : v,
    } );
    const flexions = kEchelon.rows.flatMap( ( v, k ) => pinned.has( at( kEchelon.pivots, k ) ) ? [] : [direction( v, at( kEchelon.pivots, k ) )] );

    // dependent groups: a greedy basis of the rows in document order (modified Gram–Schmidt, twice: "twice is enough",
    // Giraud, Langou and Rozložník, Computers and Mathematics with Applications 50, 2005), then each dependent row's
    // unique combination of the independent rows before it, by least squares (Householder QR, Dense.ts)
    // Each basis vector q_k is kept with its expression as a combination of the chosen rows (`coef[k]`, over the rows
    // chosen up to it), so a dependent row's combination comes from the projections already computed, with no new
    // factorisation: O(k²) per row for k chosen rows.
    const basis : Float64Array[] = [];
    const coef : Float64Array[] = [];
    const chosen : number[] = [];
    const groups : DependentGroup[] = [];
    rows.forEach( ( row, i ) => {
        const w = Float64Array.from( row.row );
        const proj = new Float64Array( basis.length );
        for (let pass = 0; pass < 2; pass++)
            basis.forEach( ( q, k ) => { const d = dot( q, w ); proj[k] = at( proj, k ) + d; for (let j = 0; j < n; j++) w[j] = at( w, j ) - d * at( q, j ); } );
        const dist = norm2( w );
        // the row as a combination of the chosen rows, up to w: Σ_k proj_k q_k = Σ_k proj_k Σ_j coef[k]_j row_j
        const c = new Float64Array( chosen.length );
        coef.forEach( ( e, k ) => { const p = at( proj, k ); for (let j = 0; j < e.length; j++) c[j] = at( c, j ) + p * at( e, j ); } );
        // a row of unit length at a distance above the threshold from the span: independent (a zero row never is)
        if (dist > RANK_TOLERANCE) {
            const e = new Float64Array( chosen.length + 1 );
            for (let j = 0; j < chosen.length; j++) e[j] = -at( c, j ) / dist;
            e[chosen.length] = 1 / dist;
            basis.push( w.map( x => x / dist ) );
            coef.push( e );
            chosen.push( i );
            return;
        }
        const members = support( rows, chosen, row.row, c );
        const group = [...members.map( m => el( rows, m ) ), row];
        // A group is consistent when its constraints can all hold. Where each of them holds at the point, they do. Where
        // one does not, the point says nothing (a least-squares point spreads another conflict's error onto shared
        // constraints, and curvature defeats any first-order test), so the group alone is solved from the point, with the
        // solver's one method: redundant when that solve holds every constraint, a conflict otherwise.
        const holds = group.every( g => g.held ) || alone( system, values, group.map( g => g.name ) );
        groups.push( {
            kind : holds ? "redundant" : "conflict",
            constraint : row.name,
            group : group.map( g => g.name ),
        } );
    } );

    const report : Diagnosis = {
        variables : n, rank : r, freedom : n - r, displacements, flexions, groups,
        independent : chosen.map( i => el( rows, i ).name ), rankGap : r - chosen.length, notFinite,
        singularValues : s.values, kernel : kernel.map( copy ), motions : motions.map( m => ( { name : m.name, velocity : copy( m.velocity ) } ) ), names,
    };
    // the rigidity queries read their own copies, so a caller that edits the report's arrays changes no later answer, and
    // the system's own variables, which they compare by identity
    queries.set( report, { kernel : kernel.map( copy ), units : unitsOf( motions ), variables : [...vars] } );
    return report;
}

// the private copies the rigidity queries read, per report
interface Snapshot {
    readonly kernel : readonly Float64Array[];
    readonly units : readonly Float64Array[];
    readonly variables : readonly Variable[];
}
const queries = new WeakMap<Diagnosis, Snapshot>();
function snapshot( d : Diagnosis ) : Snapshot {
    const q = queries.get( d );
    if (q === undefined) throw new Error( "fixedRelative, rigidParts: the report was not made by diagnose" );
    return q;
}
function copy( v : ArrayLike<number> ) : Float64Array { return Float64Array.from( { length : v.length }, ( _, i ) => at( v, i ) ); }

/**
 * Whether the variables `a` and `b` (two elements: a point's coordinates, a line's parameters) are fixed relative to
 * each other in a diagnosed system: whether their union is a rigid part. A part Y is rigid when every free direction,
 * restricted to Y, is the restriction of a motion of the whole (Foufou and Michelucci 2012, propositions 5 and 6): the
 * free directions add nothing to the motions there. Without motions, rigid means that no free direction moves Y.
 * Throws on a report not made by `diagnose` or a variable of another system. Like `rigidParts`, it reads the report's
 * own private copies of the kernel and the motions, never the arrays the report exposes.
 */
export function fixedRelative( d : Diagnosis, a : readonly Variable[], b : readonly Variable[] ) : boolean {
    return rigid( d, [...a, ...b].map( v => columnOf( d, v ) ) );
}

// the column of a variable in a report; throws on a variable of another system, told by identity as System does (a
// variable of another system can have the same name and index)
function columnOf( d : Diagnosis, v : Variable ) : number {
    if (snapshot( d ).variables[v.index] !== v) throw new Error( `the variable "${v.name}" is not one of the diagnosed system's` );
    return v.index;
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
 * order given, skipping those already inside a part. Parts can share elements (two bars hinged at a point). Then the
 * rigid pairs no anchor reached (two coincident points, which do not see the turn about themselves) grow the same way,
 * in the order given (without a full anchor the part need not be unique). A lone element is in no part listed. Cost:
 * O(e²) rigidity tests of small matrices for e elements, enough for a sketch.
 */
export function rigidParts( d : Diagnosis, elements : readonly Element[] ) : readonly RigidPart[] {
    const motions = snapshot( d ).units;
    const full = rankOfVectors( motions, d.variables, RANK_TOLERANCE, true );
    const cols = elements.map( e => e.variables.map( v => columnOf( d, v ) ) );
    const parts : number[][] = [];
    const covered = ( ids : readonly number[] ) : boolean => parts.some( p => ids.every( i => p.includes( i ) ) );
    const sees = ( ys : readonly number[] ) : number => rankOfVectors( motions.map( m => restrict( m, ys ) ), ys.length, RANK_TOLERANCE, true );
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
    // Rigid parts that no anchor reaches, because they see fewer motions than the whole (two coincident points do not
    // see the turn about themselves): grown the same way from each rigid pair not yet inside a part. Without a full
    // anchor the growth is not unique in general; it follows the order given.
    for (let i = 0; i < elements.length; i++) {
        for (let j = i + 1; j < elements.length; j++) {
            if (covered( [i, j] )) continue;
            const ys = [...el( cols, i ), ...el( cols, j )];
            if (!rigid( d, ys )) continue;
            const part = [i, j];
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
// Every vector compared is of unit length over all the variables (the kernel's by construction, the motions scaled
// here), so the ranks of their restrictions are judged against an absolute RANK_TOLERANCE: rounding noise on fixed
// variables (1e-18) is then zero, and the answer does not depend on the unit of the coordinates.
function rigid( d : Diagnosis, ys : readonly number[] ) : boolean {
    const q = snapshot( d );
    const ms = q.units.map( m => restrict( m, ys ) );
    const ks = q.kernel.map( k => restrict( k, ys ) );
    return rankOfVectors( [...ms, ...ks], ys.length, RANK_TOLERANCE, true ) === rankOfVectors( ms, ys.length, RANK_TOLERANCE, true );
}

// the client's motions scaled to unit length; a motion that moves nothing stays zero
function unitsOf( motions : readonly Motion[] ) : Float64Array[] {
    return motions.map( m => normalize( Float64Array.from( m.velocity ) ) );
}

// whether the constraints named can all hold: solved alone, from the point, every one held
function alone( system : System, values : ArrayLike<number>, names : readonly string[] ) : boolean {
    const sub = new System();
    const vs = system.variables.map( ( v, i ) => sub.variable( v.name, at( values, i ) ) );
    const wanted = new Set( names );
    for (const c of system.constraints) {
        if (!wanted.has( c.name )) continue;
        if (c.kind === "equation") sub.equation( c.name, c.expr );
        else if (c.kind === "merge") sub.merge( c.name, el( vs, c.a ), el( vs, c.b ) );
        else sub.fix( c.name, el( vs, c.variable ), c.value );
    }
    return solve( sub ).status === "solved";
}

// The rows a dependent row's combination c (over the chosen rows) uses. Coefficients at most RANK_TOLERANCE times the
// largest are rounding and are dropped, but only when the rows kept still give the row as well as the whole
// combination does (a large coefficient against a nearly parallel row can dwarf a small one that matters); otherwise
// every nonzero coefficient is kept.
function support( rows : readonly { row : Float64Array }[], chosen : readonly number[], row : Float64Array, c : Float64Array ) : number[] {
    const misfit = ( keep : ( j : number ) => boolean ) : number => {
        const r = Float64Array.from( row );
        chosen.forEach( ( i, j ) => {
            if (!keep( j )) return;
            const cj = at( c, j ), ri = el( rows, i ).row;
            for (let k = 0; k < r.length; k++) r[k] = at( r, k ) - cj * at( ri, k );
        } );
        return length( r );
    };
    const big = maxAbs( c );
    const large = ( j : number ) : boolean => Math.abs( at( c, j ) ) > RANK_TOLERANCE * big;
    const nonzero = ( j : number ) : boolean => at( c, j ) !== 0;
    const keep = misfit( large ) <= misfit( nonzero ) + RANK_TOLERANCE ? large : nonzero;
    return chosen.filter( ( _, j ) => keep( j ) );
}

function restrict( v : ArrayLike<number>, ys : readonly number[] ) : Float64Array { return Float64Array.from( ys, i => at( v, i ) ); }
function dot( a : ArrayLike<number>, b : ArrayLike<number> ) : number { let s = 0; for (let i = 0; i < a.length; i++) s += at( a, i ) * at( b, i ); return s; }
function norm2( a : ArrayLike<number> ) : number { return Math.sqrt( dot( a, a ) ); }
// The Euclidean length as largest · root: the entries are first divided by the largest so that their squares neither
// overflow nor underflow, and the product is left unformed because it can overflow (a row [1.7e308, 1.7e308]).
function scaled( a : ArrayLike<number> ) : { largest : number; root : number } {
    const largest = maxAbs( a );
    if (!( largest > 0 )) return { largest : 0, root : 0 };
    let s = 0;
    for (let i = 0; i < a.length; i++) { const x = at( a, i ) / largest; s += x * x; }
    return { largest, root : Math.sqrt( s ) };
}
// the Euclidean length, for vectors whose length is finite (residual misfits of unit rows)
function length( a : ArrayLike<number> ) : number { const { largest, root } = scaled( a ); return largest * root; }
// a scaled to unit length in place, dividing by the largest entry and then by the root, never by the full length; a
// zero vector stays zero
function normalize( a : Float64Array ) : Float64Array {
    const { largest, root } = scaled( a );
    if (largest > 0) for (let i = 0; i < a.length; i++) a[i] = at( a, i ) / largest / root;
    return a;
}
// The product of `top` over the product of `bottom` (all nonzero and finite), each factor split into a mantissa in
// [1, 2) and a power of two, so that only the final result can overflow (to ±Infinity) or underflow (to 0).
function ratio( top : readonly number[], bottom : readonly number[] ) : number {
    let m = 1, e = 0;
    for (const x of top) { const f = split( x ); m *= f.mantissa; e += f.exponent; }
    for (const x of bottom) { const f = split( x ); m /= f.mantissa; e -= f.exponent; }
    return timesPowerOfTwo( m, e );
}
// x = mantissa · 2^exponent, mantissa in [1, 2) with x's sign, read from the bits (exact, the same on every engine)
function split( x : number ) : { mantissa : number; exponent : number } {
    // a subnormal (exponent bits all zero) is first made normal by 2^54, exactly
    bits.setFloat64( 0, x );
    const sub = ( ( bits.getUint32( 0 ) >>> 20 ) & 0x7ff ) === 0;
    if (sub) bits.setFloat64( 0, x * TWO_54 );
    const hi = bits.getUint32( 0 );
    const exponent = ( ( hi >>> 20 ) & 0x7ff ) - 1023 - ( sub ? 54 : 0 );
    bits.setUint32( 0, ( hi & 0x800fffff ) | ( 1023 << 20 ) );
    return { mantissa : bits.getFloat64( 0 ), exponent };
}
// x · 2^e, in steps of at most 2^±1000, each a double, so that only the result can leave the range
function timesPowerOfTwo( x : number, e : number ) : number {
    let y = x, k = e;
    while (k > 1000) { y *= powerOfTwo( 1000 ); k -= 1000; }
    while (k < -1000) { y *= powerOfTwo( -1000 ); k += 1000; }
    return y * powerOfTwo( k );
}
// 2^k for -1022 <= k <= 1023, built from its bits
function powerOfTwo( k : number ) : number {
    bits.setUint32( 0, ( k + 1023 ) << 20 );
    bits.setUint32( 4, 0 );
    return bits.getFloat64( 0 );
}
const bits = new DataView( new ArrayBuffer( 8 ) );
// 2^54, exact
const TWO_54 = 18014398509481984;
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
