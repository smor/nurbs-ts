import { BrepOrigin, BrepSolid } from "../Brep.js";
import { Point } from "../../core/Data.js";
import { Make } from "../../eval/Make.js";
import { Nodes } from "./Nodes.js";
import { Generatrix, PrismOptions, Primitives } from "./Primitives.js";
import { Profile } from "./Profile.js";
import { PolyhedronData } from "./Polyhedra.js";
import { Polyhedra } from "./Polyhedra.js";
import { Profiles } from "./Profiles.js";
import { Fdlibm } from "../../core/Fdlibm.js";

// One parameter of a catalogued primitive: its name, default, and range (for sliders and checks).
export interface CatalogParameter {
    name : string;
    value : number;
    min : number;
    max : number;
    // a whole number (sides, points)
    integer? : boolean;
    // an angle, in degrees
    degrees? : boolean;
}

// A primitive by name, with its parameters and its builder: what the model's `primitive` feature and the playground
// list. Families and parameters follow docs/primitives.md.
export interface CatalogEntry {
    name : string;
    family : string;
    parameters : Array<CatalogParameter>;
    build : (v : { [name : string] : number }) => BrepSolid;
    /**
     * How the primitive is made, with no face built (`Catalog.describe`): from the same declaration as `build`, so the
     * two cannot drift apart. Left out for a primitive made otherwise (a transformed spheroid, a loft, a pipe).
     */
    describe? : (v : { [name : string] : number }) => BrepOrigin | null;
}

/** The values a catalogue entry is built from, by parameter name (`Catalog.values`). */
type Values = { [name : string] : number };
/** A value by its parameter's name: an entry's declaration reads its values through this, which refuses a name it lacks. */
type Get = (name : string) => number;
/** What a catalogue entry is made by, from its values: `build` and `describe` both come from it. */
type Made = { build : (v : Values) => BrepSolid, describe? : (v : Values) => BrepOrigin | null };

// the reader of a set of values: a name the entry does not declare is a fault of its declaration, and is said
const need = (x : number | undefined, name : string) : number => {
    if (x === undefined) throw new Error( `Catalog: no value named "${name}"` );
    return x;
};
const reader = (v : Values) : Get => name => need( v[name], name );

// the declarations a catalogue entry is made by: a prism of a profile, a pyramid, a solid of revolution of a generatrix,
// a polyhedron of vertices and faces, a box, or a solid made otherwise (no closed form: no `describe`)
const prism = (f : (g : Get) => [Profile, number, PrismOptions?]) : Made =>
    ({ build : v => Primitives.prism( ...f( reader( v ) ) ), describe : v => Primitives.prismOrigin( ...f( reader( v ) ) ) });
const pyramid = (f : (g : Get) => [Profile, Point]) : Made =>
    ({ build : v => Primitives.pyramid( ...f( reader( v ) ) ), describe : v => Primitives.pyramidOrigin( ...f( reader( v ) ) ) });
const turned = (f : (g : Get) => Generatrix) : Made =>
    ({ build : v => Primitives.revolution( f( reader( v ) ) ), describe : v => Primitives.revolutionOrigin( f( reader( v ) ) ) });
const flat = (f : (g : Get) => PolyhedronData) : Made =>
    ({ build : v => Primitives.polyhedron( f( reader( v ) ) ), describe : v => Primitives.polyhedronOrigin( f( reader( v ) ) ) });
const boxed = (f : (g : Get) => [number, number, number]) : Made =>
    ({ build : v => Primitives.box( ...f( reader( v ) ) ), describe : v => Primitives.boxOrigin( ...f( reader( v ) ) ) });
const made = (f : (g : Get) => BrepSolid) : Made => ({ build : v => f( reader( v ) ) });

const P = (name : string, value : number, min : number, max : number, extra : { integer? : boolean, degrees? : boolean } = {}) : CatalogParameter =>
    ({ name : name, value : value, min : min, max : max, ...extra });
const RAD = Math.PI / 180;

// The Catalan solids, by the Archimedean solid each is the dual of.
const CATALAN : { [name : string] : string } = {
    triakisTetrahedron : "truncatedTetrahedron", rhombicDodecahedron : "cuboctahedron", triakisOctahedron : "truncatedCube",
    tetrakisHexahedron : "truncatedOctahedron", deltoidalIcositetrahedron : "rhombicuboctahedron", disdyakisDodecahedron : "truncatedCuboctahedron",
    pentagonalIcositetrahedron : "snubCube", rhombicTriacontahedron : "icosidodecahedron", triakisIcosahedron : "truncatedDodecahedron",
    pentakisDodecahedron : "truncatedIcosahedron", deltoidalHexecontahedron : "rhombicosidodecahedron", disdyakisTriacontahedron : "truncatedIcosidodecahedron",
};

// The catalogue of primitives that take only numbers: every family of docs/primitives.md that is built, by name.
export class Catalog {

    public static ENTRIES : Array<CatalogEntry> = Catalog.entries();

    public static entry( name : string ) : CatalogEntry {
        const e = Catalog.ENTRIES.find( x => x.name == name );
        if (e == null) throw new Error( `Catalog: no primitive named "${name}"` );
        return e;
    }

    // The primitive `name` with the given values (missing ones take their defaults; integers are rounded, angles are
    // in degrees). Values outside a parameter's range are refused.
    public static build( name : string, values : { [name : string] : number } = {} ) : BrepSolid {
        return Catalog.entry( name ).build( Catalog.values( name, values ) );
    }

    /**
     * How the primitive `name` with these values is made (`BrepOrigin`), read from its entry's declaration with no face
     * built, for a drawing that needs its closed form (the exact view by rays, #650): a prism's profile, a solid of
     * revolution's generatrix, a polyhedron's faces, a box. Null for a primitive made otherwise (a twisted prism, a
     * pyramid of a curved profile, the ellipsoid, the nodes' loft and pipe). Values are read and refused as `build` reads
     * them, and the builder's own checks run. Holds no state: two descriptions at once are each their own.
     */
    public static describe( name : string, values : { [name : string] : number } = {} ) : BrepOrigin | null {
        const e = Catalog.entry( name );
        return e.describe == null ? null : e.describe( Catalog.values( name, values ) );
    }

    /**
     * The values the primitive `name` is built from, as `build` reads them: every parameter by name, a missing one at
     * its default, an integer rounded, an angle turned from degrees to radians. Refuses a name the primitive does not
     * take and a value outside its parameter's range. For a caller that needs the numbers and not the solid (a
     * preview's formula, `Model.previewTree`).
     */
    public static values( name : string, values : { [name : string] : number } = {} ) : { [name : string] : number } {
        const e = Catalog.entry( name );
        for (const k of Object.keys( values )) if (!e.parameters.some( p => p.name == k )) throw new Error( `Catalog: "${name}" has no parameter "${k}"` );
        const v : { [name : string] : number } = {};
        for (const p of e.parameters) {
            let x = values[p.name] != null ? values[p.name] : p.value;
            if (p.integer) x = Math.round( x );
            if (!(x >= p.min && x <= p.max)) throw new Error( `Catalog: "${name}" takes ${p.name} from ${p.min} to ${p.max}, not ${x}` );
            v[p.name] = p.degrees ? x * RAD : x;
        }
        return v;
    }

    private static entries() : Array<CatalogEntry> {
        const out : Array<CatalogEntry> = [];
        const add = (name : string, family : string, parameters : Array<CatalogParameter>, m : Made) =>
            out.push( m.describe == null ? { name : name, family : family, parameters : parameters, build : m.build }
                : { name : name, family : family, parameters : parameters, build : m.build, describe : m.describe } );
        const L = 1000; // largest length, mm

        // boxes
        add( "box", "boxes", [P( "width", 40, 0.01, L ), P( "depth", 30, 0.01, L ), P( "height", 20, 0.01, L )], boxed( g => [g( "width" ), g( "depth" ), g( "height" )] ) );
        add( "cube", "boxes", [P( "edge", 30, 0.01, L )], boxed( g => [g( "edge" ), g( "edge" ), g( "edge" )] ) );
        add( "wedge", "boxes", [P( "dx", 40, 0.01, L ), P( "dy", 30, 0.01, L ), P( "dz", 20, 0.01, L ), P( "xmin", 10, -L, L ), P( "xmax", 30, -L, L )],
            flat( g => Primitives.wedgeData( g( "dx" ), g( "dy" ), g( "dz" ), g( "xmin" ), g( "xmax" ) ) ) );

        // prisms and pyramids
        const prismOpts = [P( "twist", 0, -720, 720, { degrees : true } ), P( "top scale", 1, 0, 10 )];
        add( "polygon prism", "prisms", [P( "sides", 6, 3, 64, { integer : true } ), P( "radius", 15, 0.01, L ), P( "height", 30, 0.01, L ), ...prismOpts],
            prism( g => [Profiles.regular( g( "sides" ), g( "radius" ) ), g( "height" ), { twist : g( "twist" ), scale : g( "top scale" ) }] ) );
        add( "star prism", "prisms", [P( "points", 5, 2, 64, { integer : true } ), P( "outer", 20, 0.01, L ), P( "inner", 9, 0.01, L ), P( "height", 10, 0.01, L ), ...prismOpts],
            prism( g => [Profiles.star( g( "points" ), g( "outer" ), g( "inner" ) ), g( "height" ), { twist : g( "twist" ), scale : g( "top scale" ) }] ) );
        add( "rounded rectangle prism", "prisms", [P( "width", 40, 0.01, L ), P( "depth", 25, 0.01, L ), P( "corner", 5, 0, L ), P( "height", 10, 0.01, L )],
            prism( g => [Profiles.roundedRectangle( g( "width" ), g( "depth" ), g( "corner" ) ), g( "height" )] ) );
        add( "rounded polygon prism", "prisms", [P( "sides", 6, 3, 64, { integer : true } ), P( "radius", 15, 0.01, L ), P( "corner", 3, 0.01, L ), P( "height", 10, 0.01, L )],
            prism( g => [Profiles.roundedRegular( g( "sides" ), g( "radius" ), g( "corner" ) ), g( "height" )] ) );
        add( "stadium prism", "prisms", [P( "length", 30, 0, L ), P( "radius", 8, 0.01, L ), P( "height", 10, 0.01, L )], prism( g => [Profiles.stadium( g( "length" ), g( "radius" ) ), g( "height" )] ) );
        add( "heart prism", "prisms", [P( "width", 40, 0.01, L ), P( "height", 8, 0.01, L )], prism( g => [Profiles.heart( g( "width" ) ), g( "height" )] ) );
        add( "cross prism", "prisms", [P( "size", 30, 0.01, L ), P( "arm", 10, 0.01, L ), P( "height", 8, 0.01, L )], prism( g => [Profiles.cross( g( "size" ), g( "arm" ) ), g( "height" )] ) );
        add( "arrow prism", "prisms", [P( "length", 40, 0.01, L ), P( "shaft", 6, 0.01, L ), P( "head", 16, 0.01, L ), P( "head length", 12, 0.01, L ), P( "height", 5, 0.01, L )],
            prism( g => [Profiles.arrow( g( "length" ), g( "shaft" ), g( "head" ), g( "head length" ) ), g( "height" )] ) );
        add( "Reuleaux prism", "prisms", [P( "sides", 3, 3, 31, { integer : true } ), P( "width", 30, 0.01, L ), P( "height", 8, 0.01, L )],
            prism( g => [Profiles.reuleaux( g( "sides" ), g( "width" ) ), g( "height" )] ) );
        add( "elliptic cylinder", "prisms", [P( "rx", 20, 0.01, L ), P( "ry", 10, 0.01, L ), P( "height", 20, 0.01, L )], prism( g => [Profiles.ellipse( g( "rx" ), g( "ry" ) ), g( "height" )] ) );
        add( "cylinder sector", "prisms", [P( "radius", 20, 0.01, L ), P( "angle", 270, 1, 359, { degrees : true } ), P( "height", 10, 0.01, L )],
            prism( g => [Profiles.sector( g( "radius" ), g( "angle" ) ), g( "height" )] ) );
        add( "angle section", "sections", [P( "width", 30, 0.01, L ), P( "height", 30, 0.01, L ), P( "thickness", 4, 0.01, L ), P( "length", 60, 0.01, L )],
            prism( g => [Profiles.angleSection( g( "width" ), g( "height" ), g( "thickness" ) ), g( "length" )] ) );
        add( "T section", "sections", [P( "width", 30, 0.01, L ), P( "height", 30, 0.01, L ), P( "flange", 4, 0.01, L ), P( "web", 4, 0.01, L ), P( "length", 60, 0.01, L )],
            prism( g => [Profiles.teeSection( g( "width" ), g( "height" ), g( "flange" ), g( "web" ) ), g( "length" )] ) );
        add( "I section", "sections", [P( "width", 30, 0.01, L ), P( "height", 40, 0.01, L ), P( "flange", 4, 0.01, L ), P( "web", 3, 0.01, L ), P( "length", 60, 0.01, L )],
            prism( g => [Profiles.iSection( g( "width" ), g( "height" ), g( "flange" ), g( "web" ) ), g( "length" )] ) );
        add( "U section", "sections", [P( "width", 30, 0.01, L ), P( "height", 25, 0.01, L ), P( "thickness", 3, 0.01, L ), P( "length", 60, 0.01, L )],
            prism( g => [Profiles.channelSection( g( "width" ), g( "height" ), g( "thickness" ) ), g( "length" )] ) );
        add( "pyramid", "pyramids", [P( "sides", 4, 3, 64, { integer : true } ), P( "radius", 20, 0.01, L ), P( "height", 30, 0.01, L ), P( "apex x", 0, -L, L ), P( "apex y", 0, -L, L )],
            pyramid( g => [Profiles.regular( g( "sides" ), g( "radius" ) ), [g( "apex x" ), g( "apex y" ), g( "height" )]] ) );
        add( "star pyramid", "pyramids", [P( "points", 5, 2, 64, { integer : true } ), P( "outer", 20, 0.01, L ), P( "inner", 9, 0.01, L ), P( "height", 15, 0.01, L )],
            pyramid( g => [Profiles.star( g( "points" ), g( "outer" ), g( "inner" ) ), [0, 0, g( "height" )]] ) );
        add( "frustum", "pyramids", [P( "sides", 4, 3, 64, { integer : true } ), P( "radius", 20, 0.01, L ), P( "height", 15, 0.01, L ), P( "top scale", 0.5, 0.01, 10 )],
            prism( g => [Profiles.regular( g( "sides" ), g( "radius" ) ), g( "height" ), { scale : g( "top scale" ) }] ) );
        add( "antiprism", "pyramids", [P( "sides", 5, 3, 64, { integer : true } ), P( "radius", 15, 0.01, L )], flat( g => Primitives.antiprismData( g( "sides" ), g( "radius" ) ) ) );
        add( "bipyramid", "pyramids", [P( "sides", 5, 3, 64, { integer : true } ), P( "radius", 15, 0.01, L ), P( "up", 20, 0.01, L ), P( "down", 20, 0.01, L )],
            flat( g => Primitives.bipyramidData( g( "sides" ), g( "radius" ), g( "up" ), g( "down" ) ) ) );

        // round solids
        add( "cylinder", "round", [P( "radius", 15, 0.01, L ), P( "height", 30, 0.01, L )], turned( g => Primitives.cylinderGeneratrix( g( "radius" ), g( "height" ) ) ) );
        add( "cone", "round", [P( "radius", 15, 0.01, L ), P( "height", 30, 0.01, L ), P( "top radius", 0, 0, L )], turned( g => Primitives.coneGeneratrix( g( "radius" ), g( "height" ), g( "top radius" ) ) ) );
        add( "rounded cone", "round", [P( "radius", 15, 0.01, L ), P( "height", 30, 0.01, L ), P( "tip", 3, 0.01, L )], turned( g => Primitives.roundedConeGeneratrix( g( "radius" ), g( "height" ), g( "tip" ) ) ) );
        add( "ogive", "round", [P( "radius", 10, 0.01, L ), P( "length", 30, 0.01, L )], turned( g => Primitives.ogiveGeneratrix( g( "radius" ), g( "length" ) ) ) );
        add( "sphere", "round", [P( "radius", 15, 0.01, L )], turned( g => Primitives.sphereGeneratrix( g( "radius" ) ) ) );
        add( "hemisphere", "round", [P( "radius", 15, 0.01, L )], turned( g => Primitives.hemisphereGeneratrix( g( "radius" ) ) ) );
        add( "spherical cap", "round", [P( "radius", 15, 0.01, L ), P( "height", 8, 0.01, 2 * L )], turned( g => Primitives.sphericalCapGeneratrix( g( "radius" ), g( "height" ) ) ) );
        add( "spherical zone", "round", [P( "radius", 15, 0.01, L ), P( "z0", -5, -L, L ), P( "z1", 10, -L, L )], turned( g => Primitives.sphericalZoneGeneratrix( g( "radius" ), g( "z0" ), g( "z1" ) ) ) );
        add( "spherical sector", "round", [P( "radius", 15, 0.01, L ), P( "half angle", 40, 1, 179, { degrees : true } )], turned( g => Primitives.sphericalSectorGeneratrix( g( "radius" ), g( "half angle" ) ) ) );
        add( "spheroid", "round", [P( "radius", 15, 0.01, L ), P( "height", 20, 0.01, L )], turned( g => Primitives.spheroidGeneratrix( g( "radius" ), g( "height" ) ) ) );
        add( "ellipsoid", "round", [P( "rx", 20, 0.01, L ), P( "ry", 12, 0.01, L ), P( "rz", 8, 0.01, L )], made( g => Primitives.ellipsoid( g( "rx" ), g( "ry" ), g( "rz" ) ) ) );
        add( "capsule", "round", [P( "radius", 8, 0.01, L ), P( "length", 20, 0, L )], turned( g => Primitives.capsuleGeneratrix( g( "radius" ), g( "length" ) ) ) );
        add( "paraboloid", "round", [P( "radius", 15, 0.01, L ), P( "height", 20, 0.01, L )], turned( g => Primitives.paraboloidGeneratrix( g( "radius" ), g( "height" ) ) ) );
        add( "lens", "round", [P( "r1", 25, 0.01, L ), P( "r2", 40, 0.01, L ), P( "diameter", 30, 0.01, L )], turned( g => Primitives.lensGeneratrix( g( "r1" ), g( "r2" ), g( "diameter" ) ) ) );
        add( "torus", "rings", [P( "major", 20, 0.01, L ), P( "minor", 6, 0.01, L ), P( "minor z", 6, 0.01, L )], turned( g => Primitives.torusGeneratrix( g( "major" ), g( "minor" ), g( "minor z" ) ) ) );
        add( "tube", "rings", [P( "outer", 15, 0.01, L ), P( "inner", 12, 0.01, L ), P( "height", 30, 0.01, L )], turned( g => Primitives.tubeGeneratrix( g( "outer" ), g( "inner" ), g( "height" ) ) ) );
        add( "conical tube", "rings", [P( "outer bottom", 15, 0.01, L ), P( "inner bottom", 12, 0.01, L ), P( "outer top", 9, 0.01, L ), P( "inner top", 6, 0.01, L ), P( "height", 20, 0.01, L )],
            turned( g => Primitives.conicalTubeGeneratrix( g( "outer bottom" ), g( "inner bottom" ), g( "outer top" ), g( "inner top" ), g( "height" ) ) ) );
        add( "egg", "eggs", [P( "radius", 15, 0.01, L ), P( "top", 22, 0.01, L ), P( "bottom", 15, 0.01, L )], turned( g => Primitives.eggGeneratrix( g( "radius" ), g( "top" ), g( "bottom" ) ) ) );
        add( "Moss egg", "eggs", [P( "radius", 15, 0.01, L )], turned( g => Primitives.mossEggGeneratrix( g( "radius" ) ) ) );

        // polyhedra, by circumradius
        const poly = (name : string, family : string, of : string) =>
            add( name, family, [P( "radius", 20, 0.01, L )], flat( g => Primitives.platonicData( of, g( "radius" ) ) ) );
        for (const n of Polyhedra.PLATONIC) poly( n, "Platonic", n );
        for (const n of Polyhedra.ARCHIMEDEAN) poly( n, "Archimedean", n );
        for (const n of Object.keys( CATALAN )) poly( n, "Catalan", "dual:" + CATALAN[n] );
        add( "trapezohedron", "polyhedra", [P( "sides", 5, 3, 32, { integer : true } ), P( "radius", 20, 0.01, L )], flat( g => {
            const t = Polyhedra.trapezohedron( g( "sides" ) );
            const R = Math.max( ...t.vertices.map( p => Fdlibm.hypot( p[0], p[1], p[2] ) ) );
            return { vertices : t.vertices.map( p => p.map( x => x * g( "radius" ) / R ) ), faces : t.faces };
        } ) );

        // Grasshopper-style builders (Nodes) on simple curves
        const circle = (r : number, z : number) => Make.arc( [0, 0, z], [1, 0, 0], [0, 1, 0], r, 0, 2 * Math.PI );
        add( "lofted vase", "nodes", [P( "bottom", 12, 0.01, L ), P( "waist", 6, 0.01, L ), P( "top", 10, 0.01, L ), P( "height", 30, 0.01, L )],
            made( g => Nodes.loftSolid( [circle( g( "bottom" ), 0 ), circle( g( "waist" ), g( "height" ) / 2 ), circle( g( "top" ), g( "height" ) )] ) ) );
        add( "bent pipe", "nodes", [P( "bend radius", 30, 0.01, L ), P( "radius", 5, 0.01, L ), P( "angle", 90, 1, 359, { degrees : true } ), P( "round caps", 1, 0, 1, { integer : true } )],
            made( g => Nodes.pipeSolid( Make.arc( [0, 0, 0], [1, 0, 0], [0, 0, 1], g( "bend radius" ), 0, g( "angle" ) ), g( "radius" ), g( "round caps" ) ? "round" : "flat" ) ) );
        return out;
    }
}
