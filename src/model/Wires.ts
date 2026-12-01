// What can travel on a wire, and which wire fits which port (#175). One table: the compiler (`Graph`) and the editor both
// ask `Wires.accepts`, so the editor cannot allow a wire the compiler refuses. The table is part of graph format
// version 2 (docs/formats.md): once released, a type or a conversion is kept, or the format is versioned.

/**
 * The 13 types of wire, in the order the editor lists them. Function, line, arc, circle and NURBS curves are all a
 * `curve` on a wire (`CurveKind` says which); curves, surfaces, solids and meshes are geometry.
 */
export type WireType = "point" | "vector" | "plane" | "domain" | "curve" | "surface" | "solid" | "mesh" | "number" | "integer" | "boolean" | "text" | "colour";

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

/** The verdict on a wire: it fits as it is, it fits through a lossless conversion, or it is refused. */
export type WireAccept =
    | { verdict : "exact" }
    | { verdict : "converted", conversion : WireConversion }
    | { verdict : "refused", why : "none" | "lossy", conversion? : WireConversion };

/** Where a wire was refused: the node and port it goes into, and the node and output it comes from. */
export interface WireWhere {
    node : string;
    port : string;
    from : string;
    out : string;
}

/** The table of wire types and conversions. */
export class Wires {
    /** The 13 types of wire. */
    public static readonly TYPES : ReadonlyArray<WireType> = Object.freeze( ["point", "vector", "plane", "domain", "curve", "surface", "solid", "mesh",
        "number", "integer", "boolean", "text", "colour"] as Array<WireType> );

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
     * nothing does).
     */
    public static accepts( want : WireType, have : WireType ) : WireAccept {
        if (want == have) return { verdict : "exact" };
        const conversion = Wires.CONVERSIONS.entries.find( c => c.from == have && c.to == want );
        if (conversion == null) return { verdict : "refused", why : "none" };
        return conversion.lossless ? { verdict : "converted", conversion : conversion } : { verdict : "refused", why : "lossy", conversion : conversion };
    }

    /** "an" before `integer`, "a" before every other type's name. */
    public static article( type : WireType ) : "a" | "an" {
        return type == "integer" ? "an" : "a";
    }

    /**
     * The message of a refused wire: the node and port, both types, and what to do next (D-04: a failure names the node,
     * the port and both types). It keeps the opening of the first released message, `"id.port" takes a number, but
     * "src.out" is a solid`, and adds the next step.
     */
    public static refusal( where : WireWhere, want : WireType, have : WireType, accept : WireAccept ) : string {
        const a = ( t : WireType ) => `${Wires.article( t )} ${t}`;
        const head = `Graph: "${where.node}.${where.port}" takes ${a( want )}, but "${where.from}.${where.out}" is ${a( have )}`;
        if (accept.verdict == "refused" && accept.why == "lossy" && accept.conversion?.converter != null)
            return `${head}; turning one into the other loses information, use a "${accept.conversion.converter}" node`;
        return `${head}, and ${a( have )} cannot become ${a( want )}; connect ${a( want )} output instead`;
    }
}
