// Parameter expressions: arithmetic over named parameters, evaluated without `eval`, the same way on every machine.
//
//     width / 2 + wall          max(r1, r2) * 1.5          sqrt(a^2 + b^2)          -pi / 4
//
// Grammar (precedence low to high): sum := product (("+" | "-") product)*; product := unary (("*" | "/" | "%")
// unary)*; unary := "-" unary | power; power := atom ("^" unary)?; atom := number | name | name "(" args ")" |
// "(" sum ")". `^` is right-associative and binds tighter than unary minus on its left (-2^2 is -4), as in
// mathematics. Names are parameters, or the constants pi and e. Functions: sin, cos, tan (radians), sind, cosd, tand
// (degrees, exact at quarter turns), asin, acos,
// atan, atan2, sqrt, abs, min, max, pow, floor, ceil, round, exp, log, sign, clamp(x, lo, hi), lerp(a, b, t),
// rad(degrees), deg(radians).
//
// Only finite numbers come out: a division by zero or a square root of a negative is an error naming the
// expression, never a NaN that surfaces three features later.

import { Degrees } from "./Degrees.js";
import { Fdlibm } from "./Fdlibm.js";

type Token = { kind : "num", value : number, at : number } | { kind : "name", value : string, at : number } | { kind : "op", value : string, at : number };

interface Fn { readonly arity : readonly [number, number]; readonly f : (...x : Array<number>) => number }

const FUNCTIONS : { readonly [name : string] : Fn | undefined } = {
    sin : { arity : [1, 1], f : (x) => Fdlibm.sin( x ) }, cos : { arity : [1, 1], f : (x) => Fdlibm.cos( x ) }, tan : { arity : [1, 1], f : (x) => Fdlibm.tan( x ) },
    // in degrees, exact at quarter turns (#231): sind(180) is 0, where sin(rad(180)) is 1.2e-16
    sind : { arity : [1, 1], f : (x) => Degrees.sin( x ) }, cosd : { arity : [1, 1], f : (x) => Degrees.cos( x ) }, tand : { arity : [1, 1], f : (x) => Degrees.tan( x ) },
    asin : { arity : [1, 1], f : (x) => Fdlibm.asin( x ) }, acos : { arity : [1, 1], f : (x) => Fdlibm.acos( x ) }, atan : { arity : [1, 1], f : (x) => Fdlibm.atan( x ) },
    atan2 : { arity : [2, 2], f : (y, x) => Fdlibm.atan2( y, x ) }, sqrt : { arity : [1, 1], f : Math.sqrt }, abs : { arity : [1, 1], f : Math.abs },
    min : { arity : [1, Infinity], f : Math.min }, max : { arity : [1, Infinity], f : Math.max }, pow : { arity : [2, 2], f : (x, y) => Fdlibm.pow( x, y ) },
    floor : { arity : [1, 1], f : Math.floor }, ceil : { arity : [1, 1], f : Math.ceil }, round : { arity : [1, 1], f : Math.round },
    exp : { arity : [1, 1], f : (x) => Fdlibm.exp( x ) }, log : { arity : [1, 1], f : (x) => Fdlibm.log( x ) }, sign : { arity : [1, 1], f : Math.sign },
    clamp : { arity : [3, 3], f : (x, lo, hi) => Math.max( lo, Math.min( hi, x ) ) },
    lerp : { arity : [3, 3], f : (a, b, t) => a + (b - a) * t },
    rad : { arity : [1, 1], f : (d) => d * Math.PI / 180 }, deg : { arity : [1, 1], f : (r) => r * 180 / Math.PI },
};
const CONSTANTS : { readonly [name : string] : number | undefined } = { pi : Math.PI, e : Math.E };

function has( table : object, name : string ) : boolean { return Object.prototype.hasOwnProperty.call( table, name ); }

function tokens( text : string ) : Array<Token> {
    const out : Array<Token> = [];
    let i = 0;
    while (i < text.length) {
        const c = text.charAt( i );
        if (/\s/.test( c )) { i++; continue; }
        const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec( text.slice( i ) );
        if (num != null) { out.push( { kind : "num", value : parseFloat( num[0] ), at : i } ); i += num[0].length; continue; }
        const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec( text.slice( i ) );
        if (name != null) { out.push( { kind : "name", value : name[0], at : i } ); i += name[0].length; continue; }
        if ("+-*/%^(),".includes( c )) { out.push( { kind : "op", value : c, at : i } ); i++; continue; }
        throw new Error( `Expression "${text}": unexpected character "${c}" (at character ${String( i + 1 )})` );
    }
    return out;
}

/**
 * Parameter expressions (#322 moved them from `model` to `core`, so that the sketch package, which may read only `core`
 * and `eval`, evaluates its dimensions with the same grammar as the graph's number inputs).
 */
export const Expr = {

    /** Whether a name is one of the functions or constants of expressions, so it cannot name a parameter. */
    reserved( name : string ) : boolean {
        return has( FUNCTIONS, name ) || has( CONSTANTS, name );
    },

    /** The value of an expression, with the parameters' values. Throws an Error naming the expression and the place. */
    evaluate( text : string, scope : { readonly [name : string] : number } ) : number {
        const toks = tokens( text );
        let i = 0;
        const fail = (msg : string, at? : number) : never => {
            throw new Error( `Expression "${text}": ${msg}` + (at != null ? ` (at character ${String( at + 1 )})` : "") );
        };
        const peek = () : Token | undefined => toks[i];
        const isOp = (v : string) : boolean => { const t = peek(); return t != null && t.kind == "op" && t.value == v; };
        const here = () : number => { const t = peek(); return t != null ? t.at : text.length; };
        const expect = (v : string) : void => { if (!isOp( v )) fail( `expected "${v}"`, here() ); i++; };
        const finite = (x : number, what : string, at : number) : number => { if (!isFinite( x )) fail( what + " is not a finite number", at ); return x; };
        // the token at i, known to exist (an operator just matched by isOp)
        const take = () : Token => { const t = peek(); if (t == null) return fail( "unexpected end" ); i++; return t; };

        const sum = () : number => {
            let x = product();
            while (isOp( "+" ) || isOp( "-" )) {
                const op = take().value, y = product();
                x = op == "+" ? x + y : x - y;
            }
            return x;
        };
        const product = () : number => {
            let x = unary();
            while (isOp( "*" ) || isOp( "/" ) || isOp( "%" )) {
                const t = take(), y = unary();
                if (t.value != "*" && y == 0) fail( "division by zero", t.at );
                x = t.value == "*" ? x * y : t.value == "/" ? x / y : x % y;
            }
            return x;
        };
        const unary = () : number => {
            if (isOp( "-" )) { i++; return -unary(); }
            if (isOp( "+" )) { i++; return unary(); }
            return power();
        };
        const power = () : number => {
            const at = here();
            const x = atom();
            if (isOp( "^" )) { i++; return finite( Fdlibm.pow( x, unary() ), "the power", at ); }
            return x;
        };
        const atom = () : number => {
            const t = peek();
            if (t == null) return fail( "unexpected end" );
            if (t.kind == "num") { i++; return t.value; }
            if (isOp( "(" )) { i++; const x = sum(); expect( ")" ); return x; }
            if (t.kind == "name") {
                i++;
                if (isOp( "(" )) {
                    const fn = FUNCTIONS[t.value];
                    if (fn == null || !has( FUNCTIONS, t.value )) return fail( `unknown function "${t.value}"`, t.at );
                    i++;
                    const args : Array<number> = [];
                    if (!isOp( ")" )) { args.push( sum() ); while (isOp( "," )) { i++; args.push( sum() ); } }
                    expect( ")" );
                    if (args.length < fn.arity[0] || args.length > fn.arity[1])
                        fail( `${t.value} takes ${fn.arity[0] == fn.arity[1] ? String( fn.arity[0] ) : String( fn.arity[0] ) + " or more"} argument(s)`, t.at );
                    return finite( fn.f( ...args ), t.value + "(...)", t.at );
                }
                const v = has( scope, t.value ) ? scope[t.value] : has( CONSTANTS, t.value ) ? CONSTANTS[t.value] : undefined;
                if (v === undefined) return fail( `unknown name "${t.value}"`, t.at );
                return v;
            }
            return fail( `unexpected "${t.value}"`, t.at );
        };
        const x = sum();
        const extra = peek();
        if (extra != null) fail( `unexpected "${String( extra.value )}"`, extra.at );
        return finite( x, "the result", 0 );
    },

    /** The parameter names an expression uses (not functions or constants), in order of first use. */
    names( text : string ) : Array<string> {
        const toks = tokens( text ), out : Array<string> = [];
        toks.forEach( (t, k) => {
            const next = k + 1 < toks.length ? toks[k + 1] : undefined;
            const call = next != null && next.kind == "op" && next.value == "(";
            if (t.kind == "name" && !call && !has( CONSTANTS, t.value ) && !out.includes( t.value )) out.push( t.value );
        } );
        return out;
    },
};
