// Solving a system (#320, docs/research/sketches-proposal.md §3.3, step 3): exact elimination, then one numerical method,
// Levenberg–Marquardt with minimum-norm steps from the recorded start, then a result that names every constraint.
//
// The method. After elimination (Elimination.ts) the unknowns are the classes with no fixed value, and the equations are
// split into independent components (two equations are in one component when they share an unknown). Each component is
// solved from the start values by damped Newton steps of minimum weighted norm:
//
//     Δz = D^½ s,   s minimises ‖J D^½ s + r‖² + λ ‖s‖²,
//
// with r the residuals, J their exact Jacobian (Expr.derivative, summed over the variables of each class) and D the
// inverse weights of the unknowns (1, or 1 / DRAG_WEIGHT for a dragged one). As λ goes to 0 it is the step SolveSpace
// takes (`System::SolveLeastSquares`, its "minimum-norm" solve): of all the steps that solve the linearised equations,
// the shortest, so an under-constrained sketch moves as little as it can from where it was drawn. The step is computed
// by Householder QR of [J D^½; √λ I] (Dense.ts), never by the normal equations, which would square the condition
// number of a nearly flexible system (AGENTS.md, "Numerics"). λ is the damping of Levenberg (1944) and Marquardt
// (1963), kept relative to the largest squared column norm of J D^½ at each step (so it scales with the equations),
// and updated after each step by the gain ratio as Nielsen proposes (Madsen, Nielsen and Tingleff, "Methods for
// non-linear least squares problems", DTU, 2004, §3.2): a step is accepted when it lowers ‖r‖², and the damping grows
// faster after each refusal. Once every residual is within RESIDUAL_TOLERANCE, the solve keeps taking steps while they
// lower ‖r‖², and stops at the first that does not: the result lies at the floating-point floor.
// It is the only method: there is no fallback to another, and a solve that does not converge says so with each residual.
//
// Determinism: every loop runs in a fixed order and only +, -, *, / and sqrt are used, so the same system gives the same
// bits on every run and engine. Nothing is random and nothing depends on an earlier solve.

import { leastSquares } from "./Dense.js";
import { eliminate, type RegisterEntry } from "./Elimination.js";
import type { Expr } from "./Expr.js";
import type { System, Variable } from "./System.js";
import { DRAG_WEIGHT, INITIAL_DAMPING, MAX_DAMPING, MAX_STEPS, MIN_DAMPING, RESIDUAL_TOLERANCE } from "./Tolerances.js";

/** A target for one variable while dragging: the soft constraint of a drag, never stored in the system. */
export interface Drag {
    /** The dragged variable (a coordinate of the dragged point). */
    readonly variable : Variable;
    /** Where the mouse puts it. */
    readonly to : number;
}

/** Options of a solve. */
export interface SolveOptions {
    /**
     * The soft constraint of dragging. Each dragged variable starts at its target instead of its recorded value, and
     * weighs DRAG_WEIGHT times more than another unknown in the minimum-norm step, so the solve keeps it near the target
     * and moves the rest of the system instead: to first order, the solution nearest the target in that weighted norm.
     * The hard constraints win: a dragged point that a constraint holds ends where the constraint puts it. A target
     * where an equation has no finite value (sqrt of a negative number, a division by zero, at any node of its tree, see
     * `Expr.residual`) starts the solve there, and the solve reports that equation not held, with no retry from the
     * recorded values (one method, no cascade); the caller drops the preview. So does a target where the whole
     * Jacobian of a component with an unsatisfied equation is zero (x² - 1 = 0 alone, dragged to x = 0): no step moves
     * the start, and that component stops at once, "not-converged". A zero row alone does not stop it: the component's
     * other equations can still move the shared unknowns. The drag is not part of the system: the next solve without it starts from the recorded values
     * again.
     */
    readonly drag? : readonly Drag[];
}

/** How a constraint holds in a result. */
export interface ConstraintResult {
    /** The constraint's name. */
    readonly name : string;
    /** Its kind. */
    readonly kind : "equation" | "merge" | "fix";
    /**
     * By elimination (merges and fixes: exact, no tolerance), or by its residual (equations, held when its absolute value
     * is at most RESIDUAL_TOLERANCE).
     */
    readonly by : "elimination" | "residual";
    /**
     * Held; redundant or in conflict (a merge or fix that is one too many, see the register); not held (an equation whose
     * residual is above the tolerance).
     */
    readonly status : "held" | "redundant" | "conflict" | "not-held";
    /** The residual at the solution: the equation's value, or the difference of the merged or fixed values (0 when held). */
    readonly residual : number;
}

/** What happened to one independent component of equations. */
export interface ComponentResult {
    /** Its equations, by name, in document order. */
    readonly equations : readonly string[];
    /** Its unknowns, each named by the first variable of its class. */
    readonly unknowns : readonly string[];
    /** The trial steps taken, accepted or refused. */
    readonly steps : number;
    /** True when every equation of the component is held. */
    readonly converged : boolean;
}

/** Where a drag left its variable. */
export interface DragResult {
    /** The dragged variable's name. */
    readonly variable : string;
    /** The target. */
    readonly to : number;
    /** The value at the solution. */
    readonly value : number;
    /** False when a fix holds the variable: then the drag does nothing. */
    readonly free : boolean;
}

/** The result of a solve. The system is left as it was. */
export interface SolveResult {
    /**
     * Solved: every constraint holds or is redundant. Conflict: the register holds a conflict (the rest is solved as far
     * as it can be). Not converged: an equation is not held.
     */
    readonly status : "solved" | "conflict" | "not-converged";
    /** The value of each variable at the solution, by index. */
    readonly values : Float64Array;
    /** Every constraint, in document order, and how it holds. */
    readonly constraints : readonly ConstraintResult[];
    /** The merges and fixes that are one too many, with their groups (Elimination.ts). */
    readonly register : readonly RegisterEntry[];
    /** The independent components of equations, in the order of their first equation. */
    readonly components : readonly ComponentResult[];
    /** The drags, in the order given. */
    readonly drags : readonly DragResult[];
    /** The largest absolute residual of an equation (0 when there is none). */
    readonly maxResidual : number;
    /** The value of the variable of that name. Throws on a name the system does not declare. */
    value( name : string ) : number;
}

// the exact partial derivatives of each equation, computed once per tree
const derivativesOf = new WeakMap<Expr, readonly { readonly variable : number; readonly d : Expr }[]>();
function derivatives( e : Expr ) : readonly { readonly variable : number; readonly d : Expr }[] {
    let ds = derivativesOf.get( e );
    if (ds === undefined) {
        ds = e.variables().map( v => ( { variable : v, d : e.derivative( v ) } ) );
        derivativesOf.set( e, ds );
    }
    return ds;
}

/** Solves a system: elimination, then Levenberg–Marquardt per component, then the named result. */
export function solve( system : System, options : SolveOptions = {} ) : SolveResult {
    const vars = system.variables;
    const elim = eliminate( system );
    const classOf = elim.classOf;
    const nc = elim.classes.length;

    // the value and weight of each class
    const value = new Float64Array( nc );
    const weight = new Float64Array( nc ).fill( 1 );
    elim.classes.forEach( ( c, k ) => { value[k] = c.value ?? get( vars, get( c.members, 0 ) ).start; } );
    const dragged = new Map<number, number>();
    const drags = options.drag ?? [];
    for (const d of drags) {
        if (vars[d.variable.index] !== d.variable) throw new Error( `the drag of "${d.variable.name}" names a variable of another system` );
        if (!Number.isFinite( d.to )) throw new Error( `the drag of "${d.variable.name}" goes to ${String( d.to )}, not a finite number` );
        const k = get( classOf, d.variable.index );
        if (get( elim.classes, k ).value !== null) continue;
        const before = dragged.get( k );
        if (before !== undefined && before !== d.to) throw new Error( `two drags pull the unknown of "${d.variable.name}" to different values` );
        dragged.set( k, d.to );
        value[k] = d.to;
        weight[k] = DRAG_WEIGHT;
    }

    // the equations, and their components over the unknown classes
    const equations = system.constraints.flatMap( c => c.kind === "equation" ? [c] : [] );
    const parent = Array.from( { length : nc }, ( _, i ) => i );
    const find = ( i : number ) : number => { while (get( parent, i ) !== i) i = get( parent, i ); return i; };
    const unknownsOf = equations.map( e => [...new Set( e.expr.variables().map( v => get( classOf, v ) ) )]
        .filter( k => get( elim.classes, k ).value === null ).sort( ( p, q ) => p - q ) );
    for (const ks of unknownsOf) {
        const k0 = ks[0];
        if (k0 === undefined) continue;
        for (const k of ks) { const a = find( k0 ), b = find( k ); if (a !== b) parent[Math.max( a, b )] = Math.min( a, b ); }
    }
    const groups = new Map<number, number[]>();
    unknownsOf.forEach( ( ks, i ) => {
        const k0 = ks[0];
        if (k0 === undefined) return;
        const r = find( k0 );
        const g = groups.get( r );
        if (g === undefined) groups.set( r, [i] ); else g.push( i );
    } );

    const x = new Float64Array( vars.length );
    const writeValues = () : void => { for (let i = 0; i < vars.length; i++) x[i] = get( value, get( classOf, i ) ); };

    const components : ComponentResult[] = [];
    for (const eqs of groups.values()) {
        const ks = [...new Set( eqs.flatMap( i => get( unknownsOf, i ) ) )].sort( ( p, q ) => p - q );
        const col = new Map( ks.map( ( k, j ) => [k, j] ) );
        const exprs = eqs.map( i => get( equations, i ).expr );
        const r = solveComponent( exprs, ks, col, value, weight, classOf, x, writeValues );
        components.push( {
            equations : eqs.map( i => get( equations, i ).name ),
            unknowns : ks.map( k => get( vars, get( get( elim.classes, k ).members, 0 ) ).name ),
            steps : r.steps,
            converged : r.maxAbs <= RESIDUAL_TOLERANCE,
        } );
    }
    writeValues();

    // the named result
    let maxResidual = 0;
    const constraints = system.constraints.map( ( c ) : ConstraintResult => {
        if (c.kind === "equation") {
            const residual = c.expr.residual( x );
            const a = Math.abs( residual );
            if (!( a <= maxResidual )) maxResidual = Number.isNaN( a ) ? Infinity : a; // a NaN residual is the largest
            return { name : c.name, kind : c.kind, by : "residual", residual, status : a <= RESIDUAL_TOLERANCE ? "held" : "not-held" };
        }
        const residual = c.kind === "merge" ? get( x, c.a ) - get( x, c.b ) : get( x, c.variable ) - c.value;
        return { name : c.name, kind : c.kind, by : "elimination", residual, status : elim.notApplied.get( c.name ) ?? "held" };
    } );
    const status = elim.register.some( e => e.kind === "conflict" ) ? "conflict"
        : constraints.some( c => c.status === "not-held" ) ? "not-converged" : "solved";
    const values = x;
    return {
        status, values, constraints, register : elim.register, components, maxResidual,
        drags : drags.map( d => ( {
            variable : d.variable.name, to : d.to, value : get( values, d.variable.index ),
            free : get( elim.classes, get( classOf, d.variable.index ) ).value === null,
        } ) ),
        value( name : string ) : number {
            const v = system.find( name );
            if (v === null) throw new Error( `the system declares no variable "${name}"` );
            return get( values, v.index );
        },
    };
}

// Levenberg–Marquardt with minimum-norm steps on one component; moves `value` in place. The Jacobian is stored by rows
// of (column, derivative) pairs, since an equation reads few unknowns (a distance reads four); the rows of each column
// fill that column of the QR matrix.
function solveComponent( exprs : readonly Expr[], ks : readonly number[], col : ReadonlyMap<number, number>,
    value : Float64Array, weight : Float64Array, classOf : readonly number[], x : Float64Array,
    writeValues : () => void ) : { steps : number; maxAbs : number } {
    const m = exprs.length, n = ks.length;
    const r = new Float64Array( m );
    const inv = Float64Array.from( ks, k => 1 / get( weight, k ) );

    // the structure of J: for each row, its partial derivatives and the column each adds to (several variables of one
    // class add to one column); for each column, the rows that read it
    const rowTerms = exprs.map( e => derivatives( e ).flatMap( ( { variable, d } ) => {
        const j = col.get( get( classOf, variable ) );
        return j === undefined ? [] : [{ j, d }];
    } ) );
    const rowCols = rowTerms.map( ts => [...new Set( ts.map( t => t.j ) )].sort( ( p, q ) => p - q ) );
    const colRows : number[][] = Array.from( { length : n }, () => [] );
    rowCols.forEach( ( cs, i ) => { for (const j of cs) get( colRows, j ).push( i ); } );
    // J, row by row, aligned with rowCols
    const jac = rowCols.map( cs => new Float64Array( cs.length ) );

    const residuals = ( out : Float64Array ) : number => {
        writeValues();
        let cost = 0;
        for (let i = 0; i < m; i++) { const v = get( exprs, i ).residual( x ); out[i] = v; cost += v * v; }
        return cost;
    };
    const jacobian = () : void => {
        for (let i = 0; i < m; i++) {
            const row = get( jac, i ), cs = get( rowCols, i );
            row.fill( 0 );
            for (const { j, d } of get( rowTerms, i )) { const p = cs.indexOf( j ); row[p] = get( row, p ) + d.evaluate( x ); }
        }
    };
    const entry = ( i : number, j : number ) : number => get( get( jac, i ), get( rowCols, i ).indexOf( j ) );
    // the largest |residual|, a NaN counted as an infinity so that it is never forgotten by a later comparison
    const maxAbs = ( v : Float64Array ) : number => {
        let a = 0;
        for (const e of v) { const b = Number.isNaN( e ) ? Infinity : Math.abs( e ); if (b > a) a = b; }
        return a;
    };

    let cost = residuals( r );
    jacobian();
    let converged = maxAbs( r ) <= RESIDUAL_TOLERANCE;
    let damping = INITIAL_DAMPING;
    let growth = 2;
    let steps = 0;
    const rows = m + n;
    const aug = new Float64Array( rows * n );
    const rhs = new Float64Array( rows );
    const trial = new Float64Array( m );
    const saved = new Float64Array( n );
    const sqrtInv = Float64Array.from( inv, Math.sqrt );
    while (steps < MAX_STEPS && cost > 0) {
        // the step solves min ‖J D^½ s + r‖² + λ ‖s‖², Δz = D^½ s, as the least-squares problem of [J D^½; √λ I] by QR;
        // its normal equations are those of the minimum-norm step above, but QR never forms them (Dense.ts)
        let diag = 0;
        for (let j = 0; j < n; j++) {
            let s = 0;
            for (const i of get( colRows, j )) { const v = entry( i, j ) * get( sqrtInv, j ); s += v * v; }
            if (s > diag) diag = s;
        }
        if (!( diag > 0 )) break; // no unknown moves any equation: nothing a step can do
        const root = Math.sqrt( damping * diag );
        aug.fill( 0 );
        for (let j = 0; j < n; j++) {
            for (const i of get( colRows, j )) aug[j * rows + i] = entry( i, j ) * get( sqrtInv, j );
            aug[j * rows + m + j] = root;
        }
        rhs.fill( 0 );
        for (let i = 0; i < m; i++) rhs[i] = -get( r, i );
        const step = leastSquares( aug, rhs, rows, n, j => m + j + 1 );
        steps++;
        if (step !== null) {
            // the reduction the linear model predicts: ‖r‖² − ‖r + J Δz‖²
            const lin = Float64Array.from( r );
            for (let j = 0; j < n; j++) {
                const k = get( ks, j ), dz = get( sqrtInv, j ) * get( step, j );
                saved[j] = get( value, k );
                value[k] = get( value, k ) + dz;
                for (const i of get( colRows, j )) lin[i] = get( lin, i ) + entry( i, j ) * dz;
            }
            let predicted = cost;
            for (const v of lin) predicted -= v * v;
            const c = residuals( trial );
            if (c < cost) {
                // accepted: Nielsen's update, damping scaled by max(1/3, 1 − (2ρ − 1)³), ρ the actual over the predicted
                // reduction (Madsen, Nielsen and Tingleff 2004, eq. 3.16)
                const rho = predicted > 0 ? ( cost - c ) / predicted : 1;
                cost = c;
                r.set( trial );
                jacobian();
                converged = maxAbs( r ) <= RESIDUAL_TOLERANCE;
                const t = 2 * rho - 1;
                damping = Math.max( damping * Math.max( 1 / 3, 1 - t * t * t ), MIN_DAMPING );
                growth = 2;
                continue;
            }
            ks.forEach( ( k, j ) => { value[k] = get( saved, j ); } );
        }
        // refused: once held, the polishing is over; otherwise damp more, faster each time, up to the limit
        if (converged) break;
        damping *= growth;
        growth *= 2;
        if (damping > MAX_DAMPING) break;
    }
    writeValues();
    return { steps, maxAbs : maxAbs( r ) };
}

function get<T>( a : ArrayLike<T>, i : number ) : T {
    const v = a[i];
    if (v === undefined) throw new Error( `solve: index ${String( i )} out of range` );
    return v;
}
