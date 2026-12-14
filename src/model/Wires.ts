// What can travel on a wire, and which wire fits which port (#175). One table: the compiler (`Graph`) and the editor both
// ask `Wires.accepts`, so the editor cannot allow a wire the compiler refuses. The table is part of graph format
// version 2 (docs/formats.md): once released, a type or a conversion is kept, or the format is versioned.

/**
 * The 15 types of wire, in the order the editor lists them. Function, line, arc, circle and NURBS curves are all a
 * `curve` on a wire (`CurveKind` says which); curves, surfaces, solids and meshes are geometry. A `sketch` is a solved
 * sketch on its plane and a `region` the closed regions of one (#323): what a sketch node gives, and what an extrusion,
 * a revolve or a sweep takes in place of a profile written out.
 */
export type WireType = "point" | "vector" | "plane" | "domain" | "curve" | "surface" | "solid" | "mesh" | "number" | "integer" | "boolean" | "text" | "colour"
    | "sketch" | "region";

/** What a curve is, as it is defined (the kind of the node that makes it). Pipes and sweeps sample any of them. */
export type CurveKind = "function" | "line" | "arc" | "circle" | "nurbs";

/** One conversion between two wire types. */
export interface WireConversion {
    from : WireType;
    to : WireType;
    // true: the value keeps all it was (applied implicitly); false: something is lost, so only a node of its own converts
    lossless : boolean;
    // what the conversion does, in words
    note : string;
    // for a lossy conversion: the node type that does it, explicitly
    converter? : string;
}

/**
 * A port that takes any one of several types (a transform's geometry port: a curve, a surface or a mesh), as `Wires.accepts`
 * is asked about it. A type is accepted when it is listed, and nothing converts into a listed one: the list is the whole rule.
 */
export interface WireKinds {
    geometry : ReadonlyArray<WireType>;
}

/**
 * The verdict on a wire: it fits as it is, it fits through a lossless conversion, or it is refused: `"none"` (no conversion
 * exists), `"lossy"` (a node of its own converts it) or `"kind"` (the port takes a list of types and this is not one of them).
 */
export type WireAccept =
    | { verdict : "exact" }
    | { verdict : "converted", conversion : WireConversion }
    | { verdict : "refused", why : "none" | "lossy" | "kind", conversion? : WireConversion };

/**
 * Where a wire was refused: the node and port it goes into, and the node and output it comes from. `instead`, for a port
 * that stands in for a released one (a transform's geometry port, for "of"), is that port: a source of the type the
 * released port takes is sent there.
 */
export interface WireWhere {
    node : string;
    port : string;
    from : string;
    out : string;
    instead? : string;
}

/** The table of wire types and conversions. */
export class Wires {
    /** The most a curve or a surface of a document may be: the degree (the kernel's evaluators allocate by it), ... */
    public static readonly MAX_DEGREE = 11;
    /** ... the control points of a curve (a document is untrusted input; the sampling cost grows with them), ... */
    public static readonly MAX_CURVE_POINTS = 10000;
    /** ... and the control points along one side of a surface's grid (100 by 100). */
    public static readonly MAX_SURFACE_SIDE = 100;

    /**
     * The four kinds of geometry, the list the editor's one geometry port shows (D-08: a mesh is a kind under geometry).
     * A transform's own port takes the three that are not a solid, because a solid goes to its released port "of".
     */
    public static readonly GEOMETRY : ReadonlyArray<WireType> = Object.freeze( ["curve", "surface", "solid", "mesh"] as Array<WireType> );

    /** The 15 types of wire. */
    public static readonly TYPES : ReadonlyArray<WireType> = Object.freeze( ["point", "vector", "plane", "domain", "curve", "surface", "solid", "mesh",
        "number", "integer", "boolean", "text", "colour", "sketch", "region"] as Array<WireType> );

    /**
     * The conversions of version 1, in this order: three lossless and applied implicitly, one lossy and explicit only
     * (through the node `mesh/from-solid`). Nothing else converts. A new entry needs a new version.
     */
    public static readonly CONVERSIONS : { readonly version : 1, readonly entries : ReadonlyArray<WireConversion> } = Object.freeze( {
        version : 1 as const,
        entries : Object.freeze( [
            Object.freeze( { from : "point" as const, to : "vector" as const, lossless : true, note : "the vector from the origin to the point" } ),
            Object.freeze( { from : "number" as const, to : "domain" as const, lossless : true, note : "the domain from 0 to the number" } ),
            Object.freeze( { from : "integer" as const, to : "number" as const, lossless : true, note : "the same value, as a number" } ),
            Object.freeze( { from : "solid" as const, to : "mesh" as const, lossless : false, converter : "mesh/from-solid",
                note : "the solid's faces meshed within a tolerance; the exact faces are lost" } ),
        ] ),
    } );

    /**
     * Whether a wire of type `have` fits a port that takes `want`: as it is (the same type), through a lossless
     * conversion (applied implicitly), or not (refused: `"lossy"` when a node of its own converts it, `"none"` when
     * nothing does). A port that takes a list of types (`WireKinds`) accepts exactly the types listed, else it is refused with
     * `why` `"kind"`.
     */
    public static accepts( want : WireType | WireKinds, have : WireType ) : WireAccept {
        if (typeof want != "string") return want.geometry.includes( have ) ? { verdict : "exact" } : { verdict : "refused", why : "kind" };
        if (want == have) return { verdict : "exact" };
        const conversion = Wires.CONVERSIONS.entries.find( c => c.from == have && c.to == want );
        if (conversion == null) return { verdict : "refused", why : "none" };
        return conversion.lossless ? { verdict : "converted", conversion : conversion } : { verdict : "refused", why : "lossy", conversion : conversion };
    }

    /** A list of types in words, "or" before the last and no comma before it: "a curve, a surface or a mesh". */
    public static kinds( list : ReadonlyArray<WireType> ) : string {
        const a = list.map( t => `${Wires.article( t )} ${t}` );
        return a.length < 2 ? a.join( "" ) : `${a.slice( 0, -1 ).join( ", " )} or ${a[a.length - 1]}`;
    }

    /** "an" before `integer`, "a" before every other type's name. */
    public static article( type : WireType ) : "a" | "an" {
        return type == "integer" ? "an" : "a";
    }

    /**
     * The JSON form of a type's value written in a document, as a JSON Schema (draft 2020-12): what a port of that type
     * holds when it is not wired. null for the types that have none on a wire port: a solid, a mesh, a sketch and a region
     * are wired, never written, and text is written inline as a string by the node that gives it (no port takes a text wire, D-16).
     * A number in a value may also be an expression over the document's number nodes, written as a string.
     */
    public static literalSchema( type : WireType ) : object | null {
        const item = { type : ["number", "string"] };
        const triple = { type : "array", items : item, minItems : 3, maxItems : 3 };
        switch (type) {
            case "integer": return { type : ["integer", "string"] };
            case "boolean": return { type : "boolean" };
            case "colour": return { type : "string", pattern : "^#[0-9a-fA-F]{6}$" };
            case "domain": return { type : "array", items : item, minItems : 2, maxItems : 2 };
            case "point": case "vector": return triple;
            case "plane": return { type : "object", required : ["origin", "x", "y"], additionalProperties : false, properties : { origin : triple, x : triple, y : triple } };
            case "curve": return { type : "object", required : ["degree", "knots", "points"], additionalProperties : false, properties : {
                degree : { type : "integer", minimum : 1, maximum : Wires.MAX_DEGREE }, knots : { type : "array", items : { type : "number" } },
                points : { type : "array", items : triple, maxItems : Wires.MAX_CURVE_POINTS },
                weights : { type : "array", items : { type : "number", exclusiveMinimum : 0 } } } };
            case "surface": return { type : "object", required : ["degreeU", "degreeV", "knotsU", "knotsV", "points"], additionalProperties : false, properties : {
                degreeU : { type : "integer", minimum : 1, maximum : Wires.MAX_DEGREE }, degreeV : { type : "integer", minimum : 1, maximum : Wires.MAX_DEGREE },
                knotsU : { type : "array", items : { type : "number" } }, knotsV : { type : "array", items : { type : "number" } },
                points : { type : "array", items : { type : "array", items : triple, maxItems : Wires.MAX_SURFACE_SIDE }, maxItems : Wires.MAX_SURFACE_SIDE },
                weights : { type : "array", items : { type : "array", items : { type : "number", exclusiveMinimum : 0 } } } } };
            default: return null;
        }
    }

    /**
     * Whether `value` is a valid JSON form of `type` (`literalSchema`, and what a schema cannot see: the knot count of
     * a curve, clamped ends, one weight per point). null when it is, else the reason in plain words. Only the keys of
     * each form are read, by name: a parsed object is never spread into another, so a "__proto__" key is refused as an
     * unknown key and changes nothing.
     */
    public static check( type : WireType, value : unknown ) : string | null {
        const isItem = ( x : unknown ) => typeof x == "string" || (typeof x == "number" && Number.isFinite( x ));
        const triple = ( x : unknown ) => Array.isArray( x ) && x.length == 3 && x.every( isItem );
        const keys = ( o : object, allowed : Array<string>, need : Array<string> ) : string | null => {
            for (const k of Object.keys( o )) if (!allowed.includes( k )) return `"${k}" is not a key of ${Wires.article( type )} ${type} (${allowed.join( ", " )})`;
            for (const k of need) if (!Object.prototype.hasOwnProperty.call( o, k )) return `${Wires.article( type )} ${type} needs "${k}"`;
            return null;
        };
        const record = ( x : unknown ) : x is { [k : string] : unknown } => x != null && typeof x == "object" && !Array.isArray( x );
        const knots = ( ks : unknown, degree : number, count : number, what : string ) : string | null => {
            if (!Array.isArray( ks ) || !ks.every( k => typeof k == "number" && Number.isFinite( k ) )) return `${what} must be a list of numbers`;
            if (ks.length != count + degree + 1) return `${what} must number points + degree + 1 = ${count + degree + 1}, not ${ks.length}`;
            for (let i = 1; i < ks.length; i++) if (ks[i] < ks[i - 1]) return `${what} must never decrease`;
            for (let i = 1; i <= degree; i++) if (ks[i] != ks[0] || ks[ks.length - 1 - i] != ks[ks.length - 1]) return `the first and last degree + 1 knots of ${what} must be equal`;
            if (!(ks[0] < ks[ks.length - 1])) return `${what} must start below where it ends`;
            return null;
        };
        const degree = ( d : unknown ) => typeof d == "number" && Number.isInteger( d ) && d >= 1 && d <= Wires.MAX_DEGREE;
        switch (type) {
            case "integer":
                if (typeof value == "string") return null;
                return typeof value == "number" && Number.isSafeInteger( value ) ? null : "an integer is a whole number from -9007199254740991 to 9007199254740991, or an expression";
            case "boolean": return typeof value == "boolean" ? null : "a boolean is true or false";
            case "colour": return typeof value == "string" && /^#[0-9a-fA-F]{6}$/.test( value ) ? null : "a colour is written #rrggbb";
            case "domain": return Array.isArray( value ) && value.length == 2 && value.every( isItem ) ? null : "a domain has 2 values, from and to";
            case "point": return triple( value ) ? null : "a point has 3 coordinates";
            case "vector": return triple( value ) ? null : "a vector has 3 components";
            case "plane": {
                if (!record( value )) return "a plane is { origin, x, y }";
                const bad = keys( value, ["origin", "x", "y"], ["origin", "x", "y"] );
                if (bad != null) return bad;
                for (const k of ["origin", "x", "y"]) if (!triple( value[k] )) return `the ${k} of a plane has 3 values`;
                return null;
            }
            case "curve": {
                if (!record( value )) return "a curve is { degree, knots, points, weights }";
                const bad = keys( value, ["degree", "knots", "points", "weights"], ["degree", "knots", "points"] );
                if (bad != null) return bad;
                if (!degree( value.degree )) return `the degree of a curve is a whole number from 1 to ${Wires.MAX_DEGREE}`;
                const ps = value.points, p = value.degree as number;
                if (!Array.isArray( ps ) || ps.length > Wires.MAX_CURVE_POINTS || !ps.every( triple )) return `points must be a list of up to ${Wires.MAX_CURVE_POINTS} points of 3 values`;
                if (ps.length < p + 1) return `a curve of degree ${p} needs at least ${p + 1} points`;
                const k = knots( value.knots, p, ps.length, "knots" );
                if (k != null) return k;
                const w = value.weights;
                if (w !== undefined && (!Array.isArray( w ) || w.length != ps.length || !w.every( x => typeof x == "number" && Number.isFinite( x ) && x > 0 ))) return "weights must be positive, one per point";
                return null;
            }
            case "surface": {
                if (!record( value )) return "a surface is { degreeU, degreeV, knotsU, knotsV, points, weights }";
                const bad = keys( value, ["degreeU", "degreeV", "knotsU", "knotsV", "points", "weights"], ["degreeU", "degreeV", "knotsU", "knotsV", "points"] );
                if (bad != null) return bad;
                if (!degree( value.degreeU ) || !degree( value.degreeV )) return `the degrees of a surface are whole numbers from 1 to ${Wires.MAX_DEGREE}`;
                const ps = value.points, pu = value.degreeU as number, pv = value.degreeV as number;
                if (!Array.isArray( ps ) || ps.length > Wires.MAX_SURFACE_SIDE || ps.length < pu + 1) return `points must be a grid of ${pu + 1} to ${Wires.MAX_SURFACE_SIDE} rows`;
                const nv = Array.isArray( ps[0] ) ? ps[0].length : 0;
                if (nv < pv + 1 || nv > Wires.MAX_SURFACE_SIDE || !ps.every( row => Array.isArray( row ) && row.length == nv && row.every( triple ) ))
                    return `every row of points must hold the same ${pv + 1} to ${Wires.MAX_SURFACE_SIDE} points of 3 values`;
                const ku = knots( value.knotsU, pu, ps.length, "knotsU" );
                if (ku != null) return ku;
                const kv = knots( value.knotsV, pv, nv, "knotsV" );
                if (kv != null) return kv;
                const w = value.weights;
                if (w !== undefined && (!Array.isArray( w ) || w.length != ps.length || !w.every( row => Array.isArray( row ) && row.length == nv && row.every( x => typeof x == "number" && Number.isFinite( x ) && x > 0 ) )))
                    return "weights must be positive, one per point";
                return null;
            }
            default: return null;
        }
    }

    /**
     * The message of a value that is not what its port takes: the node and port, the type, and what to do next (D-04).
     */
    public static invalid( node : string, port : string, type : WireType, reason : string ) : string {
        return `Graph: "${node}.${port}" takes ${Wires.article( type )} ${type}, but the value is not one: ${reason}; correct the value at "${node}.${port}"`;
    }

    /**
     * The message of a conversion that failed on the value it was given (the UI spec's third template): the node and
     * port, the type it takes, the node and output it comes from and that type, why it failed, and what to do next.
     */
    public static failed( where : WireWhere, want : WireType, have : WireType, reason : string ) : string {
        return `Graph: "${where.node}.${where.port}" takes ${Wires.article( want )} ${want}; converting "${where.from}.${where.out}" from ${Wires.article( have )} ${have} failed: ${reason}; `
            + `change the value at "${where.from}.${where.out}" or connect another ${want} output`;
    }

    /**
     * The message of a refused wire: the node and port, both types, and what to do next (D-04: a failure names the node,
     * the port and both types). It keeps the opening of the first released message, `"id.port" takes a number, but
     * "src.out" is a solid`, and adds the next step.
     */
    public static refusal( where : WireWhere, want : WireType | WireKinds, have : WireType, accept : WireAccept ) : string {
        const a = ( t : WireType ) => `${Wires.article( t )} ${t}`;
        if (typeof want != "string") {
            const list = Wires.kinds( want.geometry );
            const head = `Graph: "${where.node}.${where.port}" takes ${list}, but "${where.from}.${where.out}" is ${a( have )}`;
            return where.instead != null ? `${head}; wire it into "${where.node}.${where.instead}" instead` : `${head}; connect ${list} output instead`;
        }
        const head = `Graph: "${where.node}.${where.port}" takes ${a( want )}, but "${where.from}.${where.out}" is ${a( have )}`;
        if (accept.verdict == "refused" && accept.why == "lossy" && accept.conversion?.converter != null)
            return `${head}; turning one into the other loses information, use a "${accept.conversion.converter}" node`;
        return `${head}, and ${a( have )} cannot become ${a( want )}; connect ${a( want )} output instead`;
    }

    /**
     * The message of a wire from an output that gives nothing, because the input it takes its value from is not wired (a
     * transform's "geometry" output when only "of" is wired, and the other way round): the node and port it goes into, the
     * output it comes from, the input that is empty (`input`, as "node.port": it may be upstream, in a chain of transforms),
     * and what to do next.
     */
    public static empty( where : WireWhere, want : WireType | WireKinds, input : string ) : string {
        const list = typeof want == "string" ? `${Wires.article( want )} ${want}` : Wires.kinds( want.geometry );
        const other = typeof want == "string" ? `${want} output` : `output that gives ${list}`;
        return `Graph: "${where.node}.${where.port}" takes ${list}, but "${where.from}.${where.out}" gives nothing: "${input}" is not wired; `
            + `wire "${input}" or connect another ${other}`;
    }
}
