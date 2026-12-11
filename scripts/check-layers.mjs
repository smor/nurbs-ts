#!/usr/bin/env node
// Architecture check: every import in src/ must respect the layering in docs/packages.md, so the library can be split
// into packages (nurbs, mesh, brep, recipes, inspect) without untangling cycles first. Run by `npm run check` and the gates.
//
// Two kinds of rule are checked, on every module specifier of a file as TypeScript's parser reads it (a static import or
// export with `from`, a bare side-effect import, `import = require`, a dynamic import call, an import type and a require call):
//   the layer rules   a relative specifier must follow the table below (and the mesh and scene lists);
//   the package rule  a specifier that names a package must name one of the runtime `dependencies` of package.json,
//                     and a file under src/scene may name no package at all. The scene is plain glTF data that sits
//                     under the engine and the apps; frameworks (three.js, React, React Flow) stay in the apps, and
//                     phase 3's adapter will be the one place that imports three.js.
//
// To change a rule, change docs/packages.md first, then this table, in the same pull request.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";
import ts from "typescript";

const SRC = resolve( dirname( new URL( import.meta.url ).pathname ), "..", "src" );

// folder -> folders it may import from (besides itself)
const ALLOWED = {
    core : ["eval"],              // core and eval import each other (upstream verb); one package, "nurbs"
    eval : ["core"],
    geom : ["core", "eval"],
    solid : ["core", "eval"],
    recipes : ["core", "eval", "solid"],
    view : ["core", "eval", "solid", "scene"], // ViewScene turns an Inspect view into a scene (#194)
    io : ["core", "eval", "solid"],    // file formats (STEP); a package of its own, "io"
    model : ["core", "eval", "solid"], // the feature tree: documents regenerated into solids; package "model"
    scene : ["core"],             // the scene (#194): what is shown, as glTF 2.0 data; package "scene"
    engine : ["core", "eval", "solid", "model", "scene"], // the graph engine (#193): evaluates documents for pages, workers and Node scripts; package "engine"
    experimental : ["core", "eval"],   // parked work, not in the entry point or any package: imported by path (docs/packages.md)

    types : [],
};
// the mesh package: these files may only import these modules, so they can serve any mesh, not just B-reps
const MESH = ["solid/TriMesh.ts", "solid/MeshBVH.ts", "solid/Makeable.ts", "solid/Implicit.ts", "solid/Growth.ts"];
// (core/Fdlibm: the elementary functions with the same bits on every engine, #270; it imports nothing)
const MESH_ALLOWED = ["core/Data.ts", "core/Vec.ts", "core/Fdlibm.ts", ...MESH];

// the scene package (#194): a file under src/scene may only import core/Fdlibm (a material's colour needs its pow) and the scene's own files
const SCENE_ALLOWED = ["core/Fdlibm.ts"];

function files( dir ) {
    return readdirSync( dir ).flatMap( f => {
        const p = join( dir, f );
        return statSync( p ).isDirectory() ? files( p ) : p.endsWith( ".ts" ) ? [p] : [];
    } );
}

// the runtime dependencies: the only packages src/ may import (the scene imports none)
const DEPENDENCIES = Object.keys( JSON.parse( readFileSync( resolve( SRC, "..", "package.json" ), "utf8" ) ).dependencies ?? {} );

// Every module specifier of a file, with its offset, read by TypeScript's own parser (typescript is a devDependency): a
// static import or export with `from`, a bare side-effect import, `import x = require( "…" )`, a dynamic import call, an
// `import( "…" )` type and a require call. The parser knows comments, strings, template strings and regex literals, so a
// specifier named in a comment or a string is not taken for an import, and a regex literal that looks like the start of a
// comment (`/a\/*/`) hides nothing after it. (`ts.preProcessFile`, TypeScript's light scanner, was tried first: it loses
// the imports after such a regex literal and a require inside a template string, #194.)
function specifiers( src, file ) {
    const sf = ts.createSourceFile( file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS );
    const out = [];
    const add = n => { if (n != null && ts.isStringLiteralLike( n )) out.push( { spec : n.text, index : n.getStart( sf ) + 1 } ); };
    const visit = n => {
        if ((ts.isImportDeclaration( n ) || ts.isExportDeclaration( n )) && n.moduleSpecifier != null) add( n.moduleSpecifier );
        else if (ts.isImportEqualsDeclaration( n ) && ts.isExternalModuleReference( n.moduleReference )) add( n.moduleReference.expression );
        else if (ts.isCallExpression( n ) && n.arguments.length > 0
            && (n.expression.kind == ts.SyntaxKind.ImportKeyword || (ts.isIdentifier( n.expression ) && n.expression.text == "require"))) add( n.arguments[0] );
        else if (ts.isImportTypeNode( n ) && ts.isLiteralTypeNode( n.argument )) add( n.argument.literal );
        ts.forEachChild( n, visit );
    };
    visit( sf );
    return out;
}

// the package a specifier names: its first path segment, or the first two of a scoped name
function packageOf( spec ) {
    const parts = spec.split( "/" );
    return spec.startsWith( "@" ) ? parts.slice( 0, 2 ).join( "/" ) : parts[0];
}

const errors = [];
for (const file of files( SRC )) {
    const rel = relative( SRC, file ).split( "\\" ).join( "/" );
    const layer = rel.split( "/" )[0];
    const src = readFileSync( file, "utf8" );
    for (const { spec, index } of specifiers( src, file )) {
        const line = src.slice( 0, index ).split( "\n" ).length;
        if (!spec.startsWith( "." )) {
            const pkg = packageOf( spec );
            if (layer == "scene")
                errors.push( `${rel}:${line} imports the package "${pkg}": the scene imports no package (package rule, docs/packages.md)` );
            else if (!DEPENDENCIES.includes( pkg ))
                errors.push( `${rel}:${line} imports the package "${pkg}", which is not a runtime dependency in package.json (package rule, docs/packages.md)` );
            continue;
        }
        if (rel == "index.ts") continue; // the entry point re-exports everything
        const target = relative( SRC, resolve( dirname( file ), spec ) ).split( "\\" ).join( "/" ).replace( /\.js$/, ".ts" );
        const to = target.split( "/" )[0];
        if (to != layer && !(ALLOWED[layer] ?? []).includes( to ))
            errors.push( `${rel}:${line} imports ${target}: "${layer}" may not depend on "${to}" (docs/packages.md)` );
        if (MESH.includes( rel ) && !MESH_ALLOWED.includes( target ))
            errors.push( `${rel}:${line} imports ${target}: the mesh modules may only use ${MESH_ALLOWED.join( ", " )}` );
        if (layer == "scene" && to != "scene" && !SCENE_ALLOWED.includes( target ))
            errors.push( `${rel}:${line} imports ${target}: the scene may only use ${SCENE_ALLOWED.join( ", " )} and its own files` );
    }
}
if (errors.length > 0) {
    console.error( errors.join( "\n" ) );
    console.error( `\n${errors.length} layering violation(s).` );
    process.exit( 1 );
}
console.log( "Layering: every import in src/ follows docs/packages.md." );
