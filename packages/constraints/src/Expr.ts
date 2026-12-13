// Expression trees with exact derivatives (#320), after SolveSpace's `Expr` (J. Westhues, solvespace/src/expr.cpp).
//
// An equation of the solver is written as a tree of constants, variables and the operations +, -, *, / and sqrt. Its
// derivative with respect to a variable is another tree, built by the rules of calculus, so a Jacobian entry is the
// exact derivative evaluated in floating point, never a finite difference.
//
// Only those five operations: they are the ones IEEE 754 rounds correctly, so every engine gives the same bits for the
// same tree (the reason core/Fdlibm exists in the library, #270; this package imports nothing, so it has no sine). An
// angle enters an equation through its cosine and sine, computed by the caller (the sketch package has Fdlibm) and
// given as constants: perpendicular is a zero dot product, a dimensioned angle a dot and a cross product against its
// cosine and sine. The same choice keeps every equation a polynomial or a square root of one, which the exact witness
// (#333) will evaluate in a finite field.

/** The kinds of node of an expression tree. */
export type ExprKind = "const" | "var" | "neg" | "sqrt" | "add" | "sub" | "mul" | "div";

/**
 * A node of an expression tree. Trees are immutable and shared: building one never copies its operands.
 *
 * Build them with {@link num}, a variable's {@link Expr} (from `System.variable`), and the methods below. The builders
 * fold constants (`0 + e` is `e`, `1 * e` is `e`, `2 * 3` is `6`) so that derivatives stay small; folding two constants
 * computes the same floating-point operation the evaluation would. Dropping a 0 or a 1 changes no finite value, except
 * the sign of a zero (`0 - e` is `-e`), and `e * 0` is 0 even where e would evaluate to an infinity.
 */
export class Expr {
    private constructor(
        /** What this node is. */
        readonly kind : ExprKind,
        /** The constant of a `const` node, the variable's index of a `var` node, 0 otherwise. */
        readonly value : number,
        /** The operands: none for `const` and `var`, one for `neg` and `sqrt`, two for the others. */
        readonly args : readonly Expr[],
    ) {}

    /** A constant. Throws on NaN or an infinity: an equation is made of finite numbers. */
    static constant( c : number ) : Expr {
        if (!Number.isFinite( c )) throw new Error( `an expression constant must be finite, not ${String( c )}` );
        return new Expr( "const", c, [] );
    }

    /** The variable of index `index`. `System.variable` makes them; an index means nothing outside its system. */
    static variable( index : number ) : Expr {
        if (!Number.isInteger( index ) || index < 0) throw new Error( `a variable index is a whole number, not ${String( index )}` );
        return new Expr( "var", index, [] );
    }

    // the constant two constants fold to, or null when it is not finite (1 / 1e-310 overflows): the node is then kept,
    // and its value is the infinity the evaluation gives, which the solver reports as an equation not held, never a throw
    private static folded( c : number ) : Expr | null { return Number.isFinite( c ) ? new Expr( "const", c, [] ) : null; }

    /** True for a constant node equal to `c` (compared with ===). */
    is( c : number ) : boolean { return this.kind === "const" && this.value === c; }

    /** `this + b`. */
    plus( b : Expr | number ) : Expr {
        const o = lift( b );
        if (this.kind === "const" && o.kind === "const") { const f = Expr.folded( this.value + o.value ); if (f !== null) return f; return new Expr( "add", 0, [this, o] ); }
        if (this.is( 0 )) return o;
        if (o.is( 0 )) return this;
        return new Expr( "add", 0, [this, o] );
    }

    /** `this - b`. */
    minus( b : Expr | number ) : Expr {
        const o = lift( b );
        if (this.kind === "const" && o.kind === "const") { const f = Expr.folded( this.value - o.value ); if (f !== null) return f; return new Expr( "sub", 0, [this, o] ); }
        if (o.is( 0 )) return this;
        if (this.is( 0 )) return o.neg();
        return new Expr( "sub", 0, [this, o] );
    }

    /** `this * b`. */
    times( b : Expr | number ) : Expr {
        const o = lift( b );
        if (this.kind === "const" && o.kind === "const") { const f = Expr.folded( this.value * o.value ); if (f !== null) return f; return new Expr( "mul", 0, [this, o] ); }
        if (this.is( 0 ) || o.is( 0 )) return ZERO;
        if (this.is( 1 )) return o;
        if (o.is( 1 )) return this;
        return new Expr( "mul", 0, [this, o] );
    }

    /** `this / b`. Division by a constant zero throws; by an expression that evaluates to zero gives an infinity. */
    div( b : Expr | number ) : Expr {
        const o = lift( b );
        if (o.is( 0 )) throw new Error( "an expression divided by the constant 0" );
        if (this.kind === "const" && o.kind === "const") { const f = Expr.folded( this.value / o.value ); if (f !== null) return f; return new Expr( "div", 0, [this, o] ); }
        if (this.is( 0 )) return ZERO;
        if (o.is( 1 )) return this;
        return new Expr( "div", 0, [this, o] );
    }

    /** `-this`. */
    neg() : Expr {
        if (this.kind === "const") return Expr.constant( -this.value );
        const a = this.args[0];
        if (this.kind === "neg" && a !== undefined) return a;
        return new Expr( "neg", 0, [this] );
    }

    /** `this * this`. */
    square() : Expr { return this.times( this ); }

    /** The square root. A constant argument is folded (and must not be negative). */
    sqrt() : Expr {
        if (this.kind === "const") {
            if (this.value < 0) throw new Error( `the square root of the constant ${String( this.value )}` );
            return Expr.constant( Math.sqrt( this.value ) );
        }
        return new Expr( "sqrt", 0, [this] );
    }

    /**
     * The value of the tree, with `x[i]` the value of variable `i`. Evaluates in a fixed order (left operand first), so
     * the same tree and values give the same bits on every run and engine. A node shared by several parents (the
     * derivatives share their operands) is evaluated once per call: the work is linear in the number of distinct nodes.
     */
    evaluate( x : ArrayLike<number> ) : number {
        return this.evalIn( x, new Map<Expr, number>(), false );
    }

    /**
     * The value of the tree as a residual: like `evaluate`, but NaN as soon as any node's value is not finite, even when
     * a later operation would bring it back (`1 / (1 / x)` at x = 0 is NaN here, 0 in `evaluate`). A residual computed
     * through an infinity or a NaN says nothing about whether its equation holds, so the solver never counts it as held.
     */
    residual( x : ArrayLike<number> ) : number {
        return this.evalIn( x, new Map<Expr, number>(), true );
    }

    private evalIn( x : ArrayLike<number>, memo : Map<Expr, number>, finite : boolean ) : number {
        if (this.kind === "const") return this.value;
        if (this.kind === "var") {
            const v = x[this.value];
            if (v === undefined) throw new Error( `no value for variable ${String( this.value )}` );
            return finite && !Number.isFinite( v ) ? NaN : v;
        }
        const known = memo.get( this );
        if (known !== undefined) return known;
        const a = arg( this.args[0] ).evalIn( x, memo, finite );
        let r : number;
        switch (this.kind) {
            case "neg": r = -a; break;
            case "sqrt": r = Math.sqrt( a ); break;
            case "add": r = a + arg( this.args[1] ).evalIn( x, memo, finite ); break;
            case "sub": r = a - arg( this.args[1] ).evalIn( x, memo, finite ); break;
            case "mul": r = a * arg( this.args[1] ).evalIn( x, memo, finite ); break;
            case "div": r = a / arg( this.args[1] ).evalIn( x, memo, finite ); break;
        }
        if (finite && !Number.isFinite( r )) r = NaN; // NaN then flows through every later operation to the root
        memo.set( this, r );
        return r;
    }

    /**
     * The exact derivative with respect to variable `index`, as a new tree (the sum, product, quotient and chain rules;
     * d sqrt(u) = du / (2 sqrt(u))). A tree that does not contain the variable gives the constant 0. A shared node is
     * differentiated once, and its derivative is shared in the result.
     */
    derivative( index : number ) : Expr {
        return this.derivIn( index, new Map<Expr, Expr>() );
    }

    private derivIn( index : number, memo : Map<Expr, Expr> ) : Expr {
        if (this.kind === "const") return ZERO;
        if (this.kind === "var") return this.value === index ? ONE : ZERO;
        const known = memo.get( this );
        if (known !== undefined) return known;
        const u = arg( this.args[0] ), du = u.derivIn( index, memo );
        let r : Expr;
        switch (this.kind) {
            case "neg": r = du.neg(); break;
            case "sqrt": r = du.div( this.times( 2 ) ); break;
            case "add": r = du.plus( arg( this.args[1] ).derivIn( index, memo ) ); break;
            case "sub": r = du.minus( arg( this.args[1] ).derivIn( index, memo ) ); break;
            case "mul": {
                const v = arg( this.args[1] );
                r = du.times( v ).plus( u.times( v.derivIn( index, memo ) ) );
                break;
            }
            case "div": {
                // (u / v)' = (u' - (u / v) v') / v: the quotient rule without v², which could overflow or underflow where
                // v and u / v cannot; with v' = 0 it is u' / v
                const v = arg( this.args[1] ), dv = v.derivIn( index, memo );
                r = dv.is( 0 ) ? du.div( v ) : du.minus( this.times( dv ) ).div( v );
                break;
            }
        }
        memo.set( this, r );
        return r;
    }

    /** The indices of the variables in the tree, in increasing order. Each distinct node is visited once. */
    variables() : number[] {
        const found = new Set<number>();
        const visited = new Set<Expr>();
        const walk = ( e : Expr ) : void => {
            if (visited.has( e )) return;
            visited.add( e );
            if (e.kind === "var") found.add( e.value );
            for (const c of e.args) walk( c );
        };
        walk( this );
        return [...found].sort( ( p, q ) => p - q );
    }

    /** The tree written out, for messages and tests: `(x0 - x2)`, `sqrt(...)`. */
    toString() : string {
        const a = this.args[0], b = this.args[1];
        switch (this.kind) {
            case "const": return String( this.value );
            case "var": return `x${String( this.value )}`;
            case "neg": return `-(${arg( a ).toString()})`;
            case "sqrt": return `sqrt(${arg( a ).toString()})`;
            case "add": return `(${arg( a ).toString()} + ${arg( b ).toString()})`;
            case "sub": return `(${arg( a ).toString()} - ${arg( b ).toString()})`;
            case "mul": return `(${arg( a ).toString()} * ${arg( b ).toString()})`;
            case "div": return `(${arg( a ).toString()} / ${arg( b ).toString()})`;
        }
    }
}

const ZERO = Expr.constant( 0 );
const ONE = Expr.constant( 1 );

function lift( e : Expr | number ) : Expr { return typeof e === "number" ? Expr.constant( e ) : e; }

// an operand that the node's kind guarantees (the constructor is private, so the shape is the builders')
function arg( e : Expr | undefined ) : Expr {
    if (e === undefined) throw new Error( "an expression node lacks an operand" );
    return e;
}

/** A constant expression: `num(3)`. */
export function num( c : number ) : Expr { return Expr.constant( c ); }
