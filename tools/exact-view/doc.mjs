// node tools/exact-view/doc.mjs catalogue <out.json>          every primitive the preview describes, in a grid, one union
// node tools/exact-view/doc.mjs primitive "<name>" <out.json>  one catalogue primitive at its defaults
// A graph document for the tools (they take a .json as a document). After npm run build.
import fs from "node:fs"; import path from "node:path"; import url from "node:url";
const root = path.join( path.dirname( url.fileURLToPath( import.meta.url ) ), "..", ".." );
const { Catalog } = await import( url.pathToFileURL( path.join( root, "dist/solid/primitives/Catalog.js" ) ).href );
const slug = s => s.replace( /([a-z])([A-Z])/g, "$1-$2" ).toLowerCase().replace( /[^a-z0-9]+/g, "-" ).replace( /^-|-$/g, "" );
const [what, a, b] = process.argv.slice( 2 );
let doc;
if (what == "catalogue") {
    const names = [...new Set( Catalog.ENTRIES.map( e => e.name ) )].filter( n => Catalog.describe( n ) != null );
    const nodes = { r : { type : "number", in : { value : 20 }, label : "Sphere radius" } };
    let prev = null;
    names.forEach( (n, i) => {
        nodes["p" + i] = { type : "primitive/" + slug( n ), in : n == "sphere" ? { radius : "@r" } : {} };
        nodes["m" + i] = { type : "transform/move", in : { of : "@p" + i, x : (i % 6) * 80, y : Math.floor( i / 6 ) * 80, z : 0 } };
        if (prev == null) prev = "@m" + i; else { nodes["u" + i] = { type : "boolean/union", in : { a : prev, b : "@m" + i } }; prev = "@u" + i; }
    } );
    doc = { version : 2, meta : { name : "Catalogue", description : "every primitive the GPU preview describes" }, nodes, outputs : { out : prev } };
    fs.writeFileSync( a, JSON.stringify( doc, null, 1 ) + "\n" );
    console.log( names.length, "primitives" );
} else if (what == "primitive") {
    doc = { version : 2, meta : { name : a, description : "one primitive" }, nodes : { p : { type : "primitive/" + slug( a ), in : {} } }, outputs : { out : "@p" } };
    fs.writeFileSync( b, JSON.stringify( doc, null, 1 ) + "\n" );
} else { console.error( "usage: doc.mjs catalogue <out.json> | primitive <name> <out.json>" ); process.exit( 2 ); }
