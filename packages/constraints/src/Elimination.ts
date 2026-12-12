// Exact elimination (#320, docs/research/sketches-proposal.md §3.3, step 1): merges and fixes become a partition of the
// variables into unknowns, with no equation and no tolerance.
//
// Merges are joined with a union-find. Each class of variables is one unknown, or a known value when a fix reaches it.
// The constraints are read in document order, and a merge or fix that adds nothing is **one too many**: it is not
// applied, and the register names it with the group it closes, every constraint of the group by its name:
// * a merge whose two variables are already one unknown closes a **cycle of merges**: redundant;
// * a fix of an unknown that already has a value, or a merge of two unknowns that both have one, is **fixed twice**:
//   redundant when the two values are the same number (compared exactly, ===), a conflict otherwise.
// The group is the constraint too many and the path of merges that links it to the others (the path is unique, since
// the applied merges form a forest), listed in document order. The result depends on document order, which is stable,
// never on the order constraints were added to an editor.

import type { System } from "./System.js";

/** Why the register names a group. */
export type RegisterReason = "cycle-of-merges" | "fixed-twice";

/** A group of merges and fixes in which one is too many. */
export interface RegisterEntry {
    /** Redundant: the constraint too many agrees with the others. Conflict: it contradicts them. */
    readonly kind : "redundant" | "conflict";
    /** What the group is. */
    readonly reason : RegisterReason;
    /** The constraint too many: the latest of the group in document order. It is not applied. */
    readonly constraint : string;
    /** Every constraint of the group, by name, in document order (the one too many included). */
    readonly group : readonly string[];
}

/** One unknown after elimination: the variables it stands for, and its value if a fix gives one. */
export interface EliminatedClass {
    /** The variables of the class, by index, increasing. */
    readonly members : readonly number[];
    /** The fixed value, or null for an unknown left to the solver. */
    readonly value : number | null;
    /** The fix that gives the value, or null. */
    readonly fixedBy : string | null;
}

/** The partition of a system's variables, and its register. */
export interface Elimination {
    /** For each variable, by index, the index of its class. Classes are numbered by their smallest member. */
    readonly classOf : readonly number[];
    /** The classes. */
    readonly classes : readonly EliminatedClass[];
    /** The groups with one constraint too many, in the order their constraint too many appears in the document. */
    readonly register : readonly RegisterEntry[];
    /** The merges and fixes that are one too many, by name, with their kind. The others are applied. */
    readonly notApplied : ReadonlyMap<string, "redundant" | "conflict">;
}

interface Edge { readonly to : number; readonly name : string }

/** Eliminates the merges and fixes of a system, in document order. */
export function eliminate( system : System ) : Elimination {
    const n = system.variables.length;
    const parent = Array.from( { length : n }, ( _, i ) => i );
    const find = ( i : number ) : number => {
        let r = i;
        while (at( parent, r ) !== r) r = at( parent, r );
        while (at( parent, i ) !== r) { const next = at( parent, i ); parent[i] = r; i = next; }
        return r;
    };
    // the applied merges, as a forest: the path between two variables of one class is unique
    const edges : Edge[][] = Array.from( { length : n }, () => [] );
    // the fix of each root: its variable, value and name
    const fixOf = new Map<number, { variable : number; value : number; name : string }>();
    const order = new Map( system.constraints.map( ( c, i ) => [c.name, i] ) );
    const register : RegisterEntry[] = [];
    const notApplied = new Map<string, "redundant" | "conflict">();

    const path = ( from : number, to : number ) : string[] => {
        // breadth-first over the forest, edges in the order they were applied
        const via = new Map<number, Edge & { from : number }>();
        const queue = [from];
        const seen = new Set( queue );
        for (let k = 0; k < queue.length; k++) {
            const u = at( queue, k );
            if (u === to) break;
            for (const e of at( edges, u )) {
                if (seen.has( e.to )) continue;
                seen.add( e.to );
                via.set( e.to, { ...e, from : u } );
                queue.push( e.to );
            }
        }
        const names : string[] = [];
        for (let v = to; v !== from;) {
            const e = via.get( v );
            if (e === undefined) throw new Error( "elimination: no path between two variables of one class" );
            names.push( e.name );
            v = e.from;
        }
        return names;
    };
    const record = ( kind : "redundant" | "conflict", reason : RegisterReason, constraint : string, group : string[] ) : void => {
        const sorted = [...new Set( group )].sort( ( p, q ) => ( order.get( p ) ?? 0 ) - ( order.get( q ) ?? 0 ) );
        register.push( { kind, reason, constraint, group : sorted } );
        notApplied.set( constraint, kind );
    };

    for (const c of system.constraints) {
        if (c.kind === "merge") {
            const ra = find( c.a ), rb = find( c.b );
            if (ra === rb) {
                record( "redundant", "cycle-of-merges", c.name, [...path( c.a, c.b ), c.name] );
                continue;
            }
            const fa = fixOf.get( ra ), fb = fixOf.get( rb );
            if (fa !== undefined && fb !== undefined) {
                record( fa.value === fb.value ? "redundant" : "conflict", "fixed-twice", c.name,
                    [fa.name, ...path( fa.variable, c.a ), c.name, ...path( c.b, fb.variable ), fb.name] );
                continue;
            }
            parent[rb] = ra;
            at( edges, c.a ).push( { to : c.b, name : c.name } );
            at( edges, c.b ).push( { to : c.a, name : c.name } );
            const f = fa ?? fb;
            fixOf.delete( rb );
            if (f !== undefined) fixOf.set( ra, f );
        } else if (c.kind === "fix") {
            const r = find( c.variable );
            const f = fixOf.get( r );
            if (f !== undefined) {
                record( f.value === c.value ? "redundant" : "conflict", "fixed-twice", c.name,
                    [f.name, ...path( f.variable, c.variable ), c.name] );
                continue;
            }
            fixOf.set( r, { variable : c.variable, value : c.value, name : c.name } );
        }
    }

    // number the classes by their smallest member
    const classOf : number[] = new Array<number>( n ).fill( -1 );
    const byRoot = new Map<number, number>();
    const members : number[][] = [];
    for (let i = 0; i < n; i++) {
        const r = find( i );
        let k = byRoot.get( r );
        if (k === undefined) { k = members.length; byRoot.set( r, k ); members.push( [] ); }
        classOf[i] = k;
        at( members, k ).push( i );
    }
    const classes = members.map( ( m ) : EliminatedClass => {
        const f = fixOf.get( find( at( m, 0 ) ) );
        return { members : m, value : f?.value ?? null, fixedBy : f?.name ?? null };
    } );
    return { classOf, classes, register, notApplied };
}

function at<T>( a : readonly T[], i : number ) : T {
    const v = a[i];
    if (v === undefined) throw new Error( `elimination: index ${String( i )} out of range` );
    return v;
}
