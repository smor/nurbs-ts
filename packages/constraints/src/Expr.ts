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

    /** True for a constant node equal to `c`. */
    private is( c : number ) : boolean { return this.kind === "const" && this.value === c; }

    /** `this + b`. */
    plus( b : Expr | number ) : Expr {
        const o = lift( b );
        if (this.kind === "const" && o.kind === "const") return Expr.constant( this.value + o.value );
        if (this.is( 0 )) return o;
        if (o.is( 0 )) return this;
        return new Expr( "add", 0, [this, o] );
    }

    /** `this - b`. */
    minus( b : Expr | number ) : Expr {
        const o = lift( b );
        if (this.kind === "const" && o.kind === "const") return Expr.constant( this.value - o.value );
        if (o.is( 0 )) return this;
        if (this.is( 0 )) return o.neg();
        return new Expr( "sub", 0, [this, o] );
    }

    /** `this * b`. */
    times( b : Expr | number ) : Expr {
        const o = lift( b );
        if (this.kind === "const" && o.kind === "const") return Expr.constant( this.value * o.value );
        if (this.is( 0 ) || o.is( 0 )) return ZERO;
        if (this.is( 1 )) return o;
        if (o.is( 1 )) return this;
        return new Expr( "mul", 0, [this, o] );
    }

    /** `this / b`. Division by a constant zero throws; by an expression that evaluates to zero gives an infinity. */
    div( b : Expr | number ) : Expr {
        const o = lift( b );
        if (o.is( 0 )) throw new Error( "an expression divided by the constant 0" );
        if (this.kind === "const" && o.kind === "const") return Expr.constant( this.value / o.value );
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
     * the same tree and values give the same bits on every run and engine.
     */
    evaluate( x : ArrayLike<number> ) : number {
        const a = this.args[0], b = this.args[1];
        switch (this.kind) {
            case "const": return this.value;
            case "var": {
                const v = x[this.value];
                if (v === undefined) throw new Error( `no value for variable ${String( this.value )}` );
                return v;
            }
            case "neg": return -arg( a ).evaluate( x );
            case "sqrt": return Math.sqrt( arg( a ).evaluate( x ) );
            case "add": return arg( a ).evaluate( x ) + arg( b ).evaluate( x );
            case "sub": return arg( a ).evaluate( x ) - arg( b ).evaluate( x );
            case "mul": return arg( a ).evaluate( x ) * arg( b ).evaluate( x );
            case "div": return arg( a ).evaluate( x ) / arg( b ).evaluate( x );
        }
    }

    /**
     * The exact derivative with respect to variable `index`, as a new tree (the sum, product, quotient and chain rules;
     * d sqrt(u) = du / (2 sqrt(u))). A tree that does not contain the variable gives the constant 0.
     */
    derivative( index : number ) : Expr {
        const a = this.args[0], b = this.args[1];
        switch (this.kind) {
            case "const": return ZERO;
            case "var": return this.value === index ? ONE : ZERO;
            case "neg": return arg( a ).derivative( index ).neg();
            case "sqrt": return arg( a ).derivative( index ).div( this.times( 2 ) );
            case "add": return arg( a ).derivative( index ).plus( arg( b ).derivative( index ) );
            case "sub": return arg( a ).derivative( index ).minus( arg( b ).derivative( index ) );
            case "mul": {
                const u = arg( a ), v = arg( b );
                return u.derivative( index ).times( v ).plus( u.times( v.derivative( index ) ) );
            }
            case "div": {
                // (u / v)' = u' / v - u v' / v^2
                const u = arg( a ), v = arg( b );
                return u.derivative( index ).div( v ).minus( u.times( v.derivative( index ) ).div( v.square() ) );
            }
        }
    }

    /** The indices of the variables in the tree, in increasing order. */
    variables() : number[] {
        const seen = new Set<number>();
        const walk = ( e : Expr ) : void => {
            if (e.kind === "var") seen.add( e.value );
            for (const c of e.args) walk( c );
        };
        walk( this );
        return [...seen].sort( ( p, q ) => p - q );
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
