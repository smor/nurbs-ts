#!/usr/bin/env node
// "Exact geometry first" (AGENTS.md, Code conventions), held by a list that only shrinks (#570).
//
// A mesh is an output (display, printing, an analysis that needs one) or a search aid (seeds, bounding volumes, ray
// tests), never what decides the model. This check finds every function in src/ that uses a mesh (it names `TriMesh` or
// `MeshBVH`, or calls or names a tessellation) and asks that each one is either
//   - listed in scripts/mesh-decisions/, one file per function, `<source path>/<function>.txt`, holding one line: what the
//     function decides with the mesh, and the exact way to decide it instead; or
//   - exempt below (EXEMPT), by file or by function, each with its reason: the mesh is an output or a search aid there.
// It fails on a function that uses a mesh and is neither, and on a listed file whose function no longer uses a mesh (or no
// longer exists). The list only shrinks: a fix removes a file, and nobody adds one (AGENTS.md, Ratchets). The idea and the
// one-file-per-function layout come from tangency-labs/solidcraft, `xtask/mesh-decisions/README.md` (2026).
//
// A function is named as the source reads it: `name` for a function declaration or a `const name = (…) => …`, and
// `Class.method` for a method, getter or constructor (`Class.constructor`). A use inside a nested function or arrow that
// has no name of its own belongs to the named function around it. What counts as a use is read by TypeScript's parser
// (identifiers and type names, never comments or strings): the names `TriMesh` and `MeshBVH`, and any identifier that
// contains "tessellat" (tessellate, tessellation, FaceTessellation, …).
//
//   node scripts/check-mesh-decisions.mjs              check src/ against scripts/mesh-decisions/
//   node scripts/check-mesh-decisions.mjs --list       print every function that uses a mesh, and how it is accounted for
//   node scripts/check-mesh-decisions.mjs --root <dir> the same on another tree (the spec's scratch copy)

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname, resolve, sep } from "node:path";
import ts from "typescript";

const args = process.argv.slice( 2 );
const rootAt = args.indexOf( "--root" );
const ROOT = rootAt >= 0 ? resolve( args[rootAt + 1] ) : resolve( dirname( new URL( import.meta.url ).pathname ), ".." );
const LIST = args.includes( "--list" );
const DECISIONS = join( ROOT, "scripts", "mesh-decisions" );

// Where a mesh is an output or a search aid, not a decision. A key is a source path (the whole file) or
// `<source path>#<function>`; the value is the reason, shown by --list. Narrow an entry rather than widen it.
export const EXEMPT = {
    // the mesh files themselves stay independent of NURBS (AGENTS.md, Layers): they are the mesh, not a use of one
    "src/solid/TriMesh.ts": "the mesh type itself",
    "src/solid/MeshBVH.ts": "the mesh's bounding volume hierarchy itself (a search aid)",
    "src/solid/Makeable.ts": "checks that an output mesh can be printed (closed, manifold, walls): an analysis that needs a mesh",
    // making the output mesh from the exact geometry
    "src/geom/NurbsCurve.ts": "makes a polyline of a curve for display",
    "src/geom/NurbsSurface.ts": "makes the output mesh of a surface",
    "src/solid/ShellMesher.ts": "makes the output mesh of a shell",
    "src/solid/BrepShell.ts": "makes the output mesh of a B-rep shell",
    "src/solid/Brep.ts#BrepSolid.tessellate": "makes the solid's output mesh",
    "src/solid/Brep.ts#BrepSolid.tessellation": "makes the solid's output mesh",
    "src/solid/Brep.ts#FaceMesher.mesh": "makes a face's output mesh",
    "src/solid/Extrusion.ts": "builds an extrusion's output mesh",
    "src/solid/ProfileSweep.ts": "builds a sweep's output mesh",
    "src/solid/Shell.ts": "builds a shell's output mesh",
    "src/solid/Growth.ts": "builds a grown solid's output mesh",
    "src/solid/Implicit.ts": "meshes an implicit solid, and fills a print mesh with infill from its distance field: outputs for printing",
    "src/recipes/Appliance.ts": "builds the recipe's output mesh",
    "src/recipes/SweptObjects.ts": "builds the recipe's output mesh",
    // the engine, the model and the views: meshes drawn, exported or shown as values
    "src/engine/Meshes.ts": "packs output meshes for the drawing and writes STL",
    "src/model/Graph.ts": "hands output meshes to the view and the export",
    "src/model/Model.ts#Model.transform": "moves an output mesh with its part",
    "src/model/WireValues.ts": "a wire's value can be an output mesh, shown as it is",
    "src/view/Inspect.ts": "draws, picks and measures the display mesh for the inspector (an analysis that needs a mesh)",
    // search aids inside exact algorithms
    "src/solid/BrepBoolean.ts#BrepBoolean.seamSides": "the side of a seam is decided on the exact faces; the region's triangles only pick where to step from",
    "src/solid/Clearance.ts#Clearance.tree": "a box tree over the mesh: a search aid for the exact closest points",
    "src/solid/Clearance.ts#BoxTree.constructor": "a box tree over the mesh: a search aid for the exact closest points",
    "src/solid/Clearance.ts#Clearance.moved": "moves a mesh used as a search aid with its part",
};

const isUse = name => name === "TriMesh" || name === "MeshBVH" || /tessellat/i.test( name );

function sources( dir ) {
    const out = [];
    if (!existsSync( dir )) return out;
    for (const e of readdirSync( dir )) {
        const p = join( dir, e );
        if (statSync( p ).isDirectory()) out.push( ...sources( p ) );
        else if (/\.tsx?$/.test( e ) && !/\.d\.ts$/.test( e )) out.push( p );
    }
    return out;
}

const posix = p => p.split( sep ).join( "/" );

// the named function a node sits in, as `name` or `Class.method`, or null at the top level of a file
function named( node ) {
    const nameOf = n => n && (ts.isIdentifier( n ) || ts.isStringLiteral( n ) || ts.isPrivateIdentifier( n )) ? n.text : null;
    for (let n = node.parent; n; n = n.parent) {
        if (ts.isFunctionDeclaration( n ) && n.name) return n.name.text;
        if (ts.isMethodDeclaration( n ) || ts.isGetAccessor( n ) || ts.isSetAccessor( n ) || ts.isConstructorDeclaration( n ) || ts.isPropertyDeclaration( n )) {
            const cls = n.parent && (ts.isClassDeclaration( n.parent ) || ts.isClassExpression( n.parent )) && n.parent.name ? n.parent.name.text : null;
            const m = ts.isConstructorDeclaration( n ) ? "constructor" : nameOf( n.name );
            if (m === null) continue;
            if (ts.isPropertyDeclaration( n ) && !(n.initializer && (ts.isArrowFunction( n.initializer ) || ts.isFunctionExpression( n.initializer )))) continue;
            return cls ? cls + "." + m : m;
        }
        if (ts.isVariableDeclaration( n ) && ts.isIdentifier( n.name ) && n.initializer && (ts.isArrowFunction( n.initializer ) || ts.isFunctionExpression( n.initializer ))) {
            // a named arrow nested in another named function belongs to the outer one, which a reader looks for
            const outer = named( n );
            return outer ?? n.name.text;
        }
    }
    return null;
}

/** Every function of the tree that uses a mesh: a map from `<source path>/<function>` to its source path and name. */
export function meshUses( root = ROOT ) {
    const uses = new Map();
    for (const file of sources( join( root, "src" ) )) {
        const path = posix( relative( root, file ) );
        const sf = ts.createSourceFile( file, readFileSync( file, "utf8" ), ts.ScriptTarget.Latest, true, file.endsWith( ".tsx" ) ? ts.ScriptKind.TSX : ts.ScriptKind.TS );
        const visit = node => {
            if (ts.isIdentifier( node ) && isUse( node.text )) {
                const fn = named( node );
                // a use outside any function (an import, a type alias, a top-level constant) decides nothing by itself
                if (fn !== null) uses.set( path + "/" + fn, { path, fn } );
            }
            ts.forEachChild( node, visit );
        };
        visit( sf );
    }
    return uses;
}

/** The functions listed in scripts/mesh-decisions/: a map from `<source path>/<function>` to the file's one line. */
export function listed( root = ROOT ) {
    const out = new Map(), dir = join( root, "scripts", "mesh-decisions" );
    const walk = d => {
        if (!existsSync( d )) return;
        for (const e of readdirSync( d )) {
            const p = join( d, e );
            if (statSync( p ).isDirectory()) walk( p );
            else if (e.endsWith( ".txt" )) out.set( posix( relative( dir, p ) ).replace( /\.txt$/, "" ), readFileSync( p, "utf8" ).trim() );
        }
    };
    walk( dir );
    return out;
}

const exemptReason = ( path, fn ) => EXEMPT[path + "#" + fn] ?? EXEMPT[path] ?? null;

/** The check: what fails, as lines naming the function or the stale file. Empty when the tree holds the rule. */
export function check( root = ROOT ) {
    const uses = meshUses( root ), list = listed( root ), errors = [];
    for (const [ key, { path, fn } ] of uses) {
        if (list.has( key ) || exemptReason( path, fn ) !== null) continue;
        errors.push( `${path}: ${fn} uses a mesh and is not listed: it decides with a mesh? Decide on the exact geometry instead. ` +
            `If the mesh is only an output or a search aid there, exempt it in scripts/check-mesh-decisions.mjs with its reason. ` +
            `Never add a file to scripts/mesh-decisions/.` );
    }
    for (const [ key, line ] of list) {
        if (!uses.has( key )) errors.push( `scripts/mesh-decisions/${key}.txt is stale: ${key.replace( /\/([^/]+)$/, ": $1" )} no longer uses a mesh (or no longer exists). Delete the file: the list only shrinks.` );
        else if (line === "" || line.includes( "\n" )) errors.push( `scripts/mesh-decisions/${key}.txt must hold one line: what the function decides with the mesh, and the exact way instead.` );
    }
    for (const key of Object.keys( EXEMPT )) {
        const [ path, fn ] = key.split( "#" );
        const live = fn === undefined ? [ ...uses.values() ].some( u => u.path === path ) : uses.has( path + "/" + fn );
        if (!live) errors.push( `scripts/check-mesh-decisions.mjs: the exemption "${key}" names nothing that uses a mesh any more. Remove it.` );
    }
    return errors;
}

if (resolve( process.argv[1] ?? "" ) === resolve( new URL( import.meta.url ).pathname )) {
    if (LIST) {
        const uses = meshUses(), list = listed();
        for (const [ key, { path, fn } ] of [ ...uses ].sort( ( a, b ) => a[0] < b[0] ? -1 : 1 ))
            console.log( `${list.has( key ) ? "DECIDES" : exemptReason( path, fn ) !== null ? "exempt " : "UNKNOWN"}  ${key}${list.has( key ) ? "  " + list.get( key ) : ""}` );
    }
    const errors = check();
    if (errors.length) {
        for (const e of errors) console.error( "mesh-decisions: " + e );
        process.exit( 1 );
    }
    console.log( `mesh-decisions: ${listed().size} functions still decide with a mesh (scripts/mesh-decisions/); the list only shrinks` );
}
