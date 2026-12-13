// A system of unknowns and constraints (#320): what a client (a sketch, a joint, a rig) declares before solving.
//
// The system records, in document order, three kinds of constraint:
// * an **equation**, an expression that must vanish (a distance, a dot product, a sum);
// * a **merge**, two variables that are the same unknown (a coincidence of two points gives two merges, a horizontal one,
//   equal radii of two circles one);
// * a **fix**, a variable with a known value.
// Merges and fixes are never equations: the solver eliminates them exactly before solving (Elimination.ts). The
// variables keep their start values, the positions the document recorded; solving never changes them (a configurator
// never rewrites them, docs/research/sketches-proposal.md §3.1), it returns new values in its result.

import { Expr } from "./Expr.js";

/** An unknown of a system: its index, its name and its start value. */
export interface Variable {
    /** Its position in the system, from 0, in the order the variables were declared. */
    readonly index : number;
    /** Its name, unique in the system (`p3.u`, `c.r`). */
    readonly name : string;
    /** The value the solve starts from: the recorded position. */
    readonly start : number;
    /** The variable as an expression, to write equations with. */
    readonly expr : Expr;
}

/** An equation `expr = 0`, named. */
export interface Equation {
    readonly kind : "equation";
    readonly name : string;
    readonly expr : Expr;
}

/** Two variables that are one unknown, named. */
export interface Merge {
    readonly kind : "merge";
    readonly name : string;
    readonly a : number;
    readonly b : number;
}

/** A variable with a known value, named. */
export interface Fix {
    readonly kind : "fix";
    readonly name : string;
    readonly variable : number;
    readonly value : number;
}

/** A constraint of a system. */
export type Constraint = Equation | Merge | Fix;

/**
 * A system of named variables and named constraints, in document order. Names are how the result reports each
 * constraint, so they must be unique; the order is the document's, which decides which constraint of a redundant group
 * is the one too many (the later one).
 */
export class System {
    private readonly vars : Variable[] = [];
    private readonly cons : Constraint[] = [];
    private readonly varNames = new Map<string, Variable>();
    private readonly conNames = new Set<string>();

    /** Declares an unknown with its start value, and returns it. Throws on a name already used or a non-finite start. */
    variable( name : string, start : number ) : Variable {
        if (this.varNames.has( name )) throw new Error( `the variable "${name}" is declared twice` );
        if (!Number.isFinite( start )) throw new Error( `the variable "${name}" starts at ${String( start )}, not a finite number` );
        const v : Variable = { index : this.vars.length, name, start, expr : Expr.variable( this.vars.length ) };
        this.vars.push( v );
        this.varNames.set( name, v );
        return v;
    }

    /** Adds the equation `expr = 0`. Its variables must be this system's. */
    equation( name : string, expr : Expr ) : void {
        for (const i of expr.variables())
            if (i >= this.vars.length) throw new Error( `the equation "${name}" uses x${String( i )}, which this system does not declare` );
        this.add( { kind : "equation", name, expr } );
    }

    /** Adds the merge of two variables: they become one unknown. */
    merge( name : string, a : Variable, b : Variable ) : void {
        this.own( name, a );
        this.own( name, b );
        this.add( { kind : "merge", name, a : a.index, b : b.index } );
    }

    /** Adds a fixed value of a variable. Throws on a non-finite value. */
    fix( name : string, v : Variable, value : number ) : void {
        this.own( name, v );
        if (!Number.isFinite( value )) throw new Error( `the fix "${name}" gives ${String( value )}, not a finite number` );
        this.add( { kind : "fix", name, variable : v.index, value } );
    }

    /** The variables, in declaration order. */
    get variables() : readonly Variable[] { return this.vars; }

    /** The constraints, in document order. */
    get constraints() : readonly Constraint[] { return this.cons; }

    /** The variable of that name, or null. */
    find( name : string ) : Variable | null { return this.varNames.get( name ) ?? null; }

    private own( name : string, v : Variable ) : void {
        if (this.vars[v.index] !== v) throw new Error( `the constraint "${name}" uses the variable "${v.name}" of another system` );
    }

    private add( c : Constraint ) : void {
        if (this.conNames.has( c.name )) throw new Error( `the constraint "${c.name}" is declared twice` );
        this.conNames.add( c.name );
        this.cons.push( c );
    }
}
