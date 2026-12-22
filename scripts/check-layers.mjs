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
// The workspace packages (packages/<name>/src, #319) have rules of their own, in PACKAGES below: which packages each may
// import by name, and which folders of the library's src/ it may import by path. It reads those from the library's
// build (`../../../dist/core/…`), the path that also works from the package's own dist/ at run time. Which folders of
// the library may import a workspace package is PACKAGE_USERS; no file of the library reaches into packages/ by path.
// Since #323 the packages are bundled into the library's dist/ and published under its own name (`nurbs-ts/sketch`, an
// entry of package.json's exports): src/ imports a workspace package through that self-reference, which counts as the
// package for PACKAGE_USERS and is not a dependency; its bare scoped name would not resolve once the library is installed.
//
// The third walk (#195): only the drawing adapter imports three.js. It reads every source file of the apps (editor/,
// viewer/, playground/), the tools (scripts/), the tests (test/) and every package's tests (packages/<name>/test), .js,
// .jsx, .mjs and .cjs files too, and refuses a three.js import (any sub-path) outside packages/draw-three/ unless the file is
// named in scripts/three-imports.json: under `allowed`, with its reason, or under `notYetMoved`, an app file that a later
// pull request moves onto the adapter. A named file that is missing, or imports no three.js any more, is refused by
// name, so the list cannot rot into a wider rule; `npm run ratchets` holds `notYetMoved` to shrinking only.
//
// The fourth walk (#650): the editor's overlay layer (editor/overlay/) imports its own files, react and the drawing
// package's types alone (below, "OVERLAY").
//
// To change a rule, change docs/packages.md first, then this table, in the same pull request.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, dirname, resolve, isAbsolute } from "node:path";
import ts from "typescript";

const ROOT = resolve( dirname( new URL( import.meta.url ).pathname ), ".." );
// A path with its links resolved, as ROOT's is (import.meta.url names the real file): an import written through a link
// (on macOS, /var is a link to /private/var) must be found under ROOT like any other. The part of the path that does
// not exist (an import written with .js for a .ts file) is kept as written, after its nearest existing folder.
const canonical = p => {
    let head = p, tail = "";
    while (!existsSync( head ) && dirname( head ) !== head) { tail = join( head.slice( dirname( head ).length + 1 ), tail ); head = dirname( head ); }
    return existsSync( head ) ? join( realpathSync( head ), tail ) : p;
};
const SRC = resolve( ROOT, "src" );
const PACKAGES_DIR = resolve( ROOT, "packages" );

// folder -> folders it may import from (besides itself)
const ALLOWED = {
    core : ["eval"],              // core and eval import each other (upstream verb); one package, "nurbs"
    eval : ["core"],
    geom : ["core", "eval"],
    solid : ["core", "eval"],
    recipes : ["core", "eval", "solid"],
    view : ["core", "eval", "solid", "scene"], // ViewScene turns an Inspect view into a scene (#194)
    io : ["core", "eval", "solid"],    // file formats (STEP); a package of its own, "io"
    laser : ["core", "eval", "solid"], // laser cutting on exact profiles (#690); a package once "brep" is one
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

// the workspace packages (#319), by folder under packages/: the package's name, the packages it may import by name, and
// the folders of the library's src/ it may import by path (through dist/). A folder under packages/ that is not listed
// here is refused, so a new package comes with its rules.
const PACKAGES = {
    constraints : { name : "@nurbs-ts/constraints", packages : [], library : [] }, // the solver's numeric core: imports nothing
    sketch : { name : "@nurbs-ts/sketch", packages : ["@nurbs-ts/constraints"], library : ["core", "eval"] },
    // the drawing adapter (#195): the only module that imports three.js; it draws plain data and reads no library file
    "draw-three" : { name : "@nurbs-ts/draw-three", packages : ["three"], library : [] },
};
// the folders of the library's src/ that may import a workspace package by name
const PACKAGE_USERS = {
    "@nurbs-ts/constraints" : [],
    "@nurbs-ts/sketch" : ["model"], // the sketch node (#323)
    "@nurbs-ts/draw-three" : [], // the library never draws: only the apps import the adapter
};
const WORKSPACE = Object.values( PACKAGES ).map( p => p.name );
const slash = p => p.split( "\\" ).join( "/" );
const either = list => list.length == 0 ? "none" : list.join( ", " );

function files( dir ) {
    return readdirSync( dir ).flatMap( f => {
        const p = join( dir, f );
        // every source extension the compiler reads (.mts and .cts too, and .tsx), declaration files included as before
        return statSync( p ).isDirectory() ? files( p ) : /\.(ts|tsx|mts|cts)$/.test( p ) ? [p] : [];
    } );
}

// the runtime dependencies: the only packages src/ may import (the scene imports none)
const MANIFEST = JSON.parse( readFileSync( resolve( SRC, "..", "package.json" ), "utf8" ) );
const DEPENDENCIES = Object.keys( MANIFEST.dependencies ?? {} );

// the library's self-references to its bundled workspace packages (#323): `<name>/<folder>` -> the package of that folder,
// for a folder of PACKAGES that package.json exports as `./<folder>`
const SELF = Object.fromEntries( Object.entries( PACKAGES )
    .filter( ( [folder] ) => MANIFEST.exports?.[`./${folder}`] != null )
    .map( ( [folder, p] ) => [`${MANIFEST.name}/${folder}`, p.name] ) );

// the script kind TypeScript's parser reads a file as, from its extension: TSX for .tsx, JavaScript for .js, .mjs and
// .cjs, JSX for .jsx (so that a require call, a dynamic import and an export from are all found there), TypeScript otherwise
const kindOf = file => file.endsWith( ".tsx" ) ? ts.ScriptKind.TSX : file.endsWith( ".jsx" ) ? ts.ScriptKind.JSX
    : /\.(m|c)?js$/.test( file ) ? ts.ScriptKind.JS : ts.ScriptKind.TS;

// Every module specifier of a file, with its offset, read by TypeScript's own parser (typescript is a devDependency): a
// static import or export with `from`, a bare side-effect import, `import x = require( "…" )`, a dynamic import call, an
// `import( "…" )` type and a require call. The parser knows comments, strings, template strings and regex literals, so a
// specifier named in a comment or a string is not taken for an import, and a regex literal that looks like the start of a
// comment (`/a\/*/`) hides nothing after it. (`ts.preProcessFile`, TypeScript's light scanner, was tried first: it loses
// the imports after such a regex literal and a require inside a template string, #194.)
function specifiers( src, file ) {
    // a .tsx file is parsed as TSX, so an import inside JSX (`<p>{import( "three" )}</p>`) is read too
    const sf = ts.createSourceFile( file, src, ts.ScriptTarget.Latest, true, kindOf( file ) );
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
    // a `/// <reference path="…" />` directive pulls a file in as surely as an import: read as a relative specifier
    for (const r of sf.referencedFiles) {
        const spec = isAbsolute( r.fileName ) ? relative( dirname( file ), r.fileName ) || "." : r.fileName;
        out.push( { spec : spec.startsWith( "." ) ? spec : `./${spec}`, index : r.pos } );
    }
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
            if (pkg == MANIFEST.name) {
                const own = SELF[spec];
                if (own == null)
                    errors.push( `${rel}:${line} imports "${spec}": the library names itself only to import a bundled workspace package (${either( Object.keys( SELF ) )}, docs/packages.md)` );
                else if (!PACKAGE_USERS[own].includes( layer ))
                    errors.push( `${rel}:${line} imports the workspace package "${own}" (as "${spec}"): the folders of src/ that may import it: ${either( PACKAGE_USERS[own] )} (docs/packages.md)` );
                continue;
            }
            if (WORKSPACE.includes( pkg ) && spec != pkg)
                errors.push( `${rel}:${line} imports "${spec}": a workspace package is imported by its bare name, which its exports define (docs/packages.md)` );
            else if (WORKSPACE.includes( pkg ) && !PACKAGE_USERS[pkg].includes( layer ))
                errors.push( `${rel}:${line} imports the workspace package "${pkg}": the folders of src/ that may import it: ${either( PACKAGE_USERS[pkg] )} (docs/packages.md)` );
            if (layer == "scene")
                errors.push( `${rel}:${line} imports the package "${pkg}": the scene imports no package (package rule, docs/packages.md)` );
            else if (!DEPENDENCIES.includes( pkg ))
                errors.push( `${rel}:${line} imports the package "${pkg}", which is not a runtime dependency in package.json (package rule, docs/packages.md)` );
            continue;
        }
        const target = relative( SRC, canonical( resolve( dirname( file ), spec ) ) ).split( "\\" ).join( "/" ).replace( /\.(m|c)?js$/, ".$1ts" );
        const to = target.split( "/" )[0];
        if (to == "..") { // the entry point too
            errors.push( `${rel}:${line} imports ${slash( relative( ROOT, canonical( resolve( dirname( file ), spec ) ) ) )}: a file of src/ imports nothing outside src/ by path; a workspace package by its name (docs/packages.md)` );
            continue;
        }
        if (rel == "index.ts") continue; // the entry point re-exports every layer
        if (to != layer && !(ALLOWED[layer] ?? []).includes( to ))
            errors.push( `${rel}:${line} imports ${target}: "${layer}" may not depend on "${to}" (docs/packages.md)` );
        if (MESH.includes( rel ) && !MESH_ALLOWED.includes( target ))
            errors.push( `${rel}:${line} imports ${target}: the mesh modules may only use ${MESH_ALLOWED.join( ", " )}` );
        if (layer == "scene" && to != "scene" && !SCENE_ALLOWED.includes( target ))
            errors.push( `${rel}:${line} imports ${target}: the scene may only use ${SCENE_ALLOWED.join( ", " )} and its own files` );
    }
}
// the workspace packages
const packageDirs = existsSync( PACKAGES_DIR ) ? readdirSync( PACKAGES_DIR ).filter( d => statSync( join( PACKAGES_DIR, d ) ).isDirectory() ) : [];
for (const dir of packageDirs) {
    const rules = PACKAGES[dir];
    if (rules == null) {
        errors.push( `packages/${dir}: a workspace package with no rules in scripts/check-layers.mjs (docs/packages.md)` );
        continue;
    }
    const own = join( PACKAGES_DIR, dir, "src" );
    if (!existsSync( own )) continue;
    for (const file of files( own )) {
        const rel = slash( relative( ROOT, file ) );
        const src = readFileSync( file, "utf8" );
        for (const { spec, index } of specifiers( src, file )) {
            const line = src.slice( 0, index ).split( "\n" ).length;
            if (!spec.startsWith( "." )) {
                const pkg = packageOf( spec );
                if (!rules.packages.includes( pkg ))
                    errors.push( `${rel}:${line} imports the package "${pkg}": the packages ${rules.name} may import: ${either( rules.packages )} (docs/packages.md)` );
                // a workspace package by its bare name; a package from outside the workspace (three) by any of its paths
                else if (WORKSPACE.includes( pkg ) && spec != pkg)
                    errors.push( `${rel}:${line} imports "${spec}": a workspace package is imported by its bare name, which its exports define (docs/packages.md)` );
                continue;
            }
            const target = canonical( resolve( dirname( file ), spec ) );
            if (!relative( own, target ).startsWith( ".." )) continue; // its own files
            const path = slash( relative( ROOT, target ) );
            const [ top, folder ] = path.split( "/" );
            const library = rules.library.map( f => `src/${f}` );
            if (top == "dist" && rules.library.includes( folder )) continue;
            if (top == "src" && rules.library.includes( folder ))
                errors.push( `${rel}:${line} imports ${path}: a package reads the library from its build, ../../../dist/${folder}/…, which is there at run time (docs/packages.md)` );
            else if (top == "dist" || top == "src")
                errors.push( `${rel}:${line} imports ${path}: the folders of the library ${rules.name} may import: ${either( library )} (docs/packages.md)` );
            else
                errors.push( `${rel}:${line} imports ${path}: a package imports only its own files by path, another package by its name and the library through dist/ (docs/packages.md)` );
        }
    }
}

// the third walk: three.js only in the drawing adapter and the files scripts/three-imports.json names (#195)
const THREE_LIST = "scripts/three-imports.json";
const ADAPTER = "packages/draw-three/";
const APP_DIRS = ["editor", "viewer", "playground", "scripts", "test", ...packageDirs.map( d => `packages/${d}/test` )]
    .filter( d => existsSync( resolve( ROOT, d ) ) );
// not read: installed and built files, and the layer check's own test inputs
const skipped = rel => /(^|\/)(node_modules|dist)(\/|$)/.test( rel ) || rel.startsWith( "test/fixtures/layers/" );
function sources( dir ) {
    return readdirSync( dir ).flatMap( f => {
        const p = join( dir, f );
        if (skipped( slash( relative( ROOT, p ) ) )) return [];
        return statSync( p ).isDirectory() ? sources( p ) : /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test( p ) ? [p] : [];
    } );
}
let threeList = null;
try {
    const parsed = JSON.parse( readFileSync( resolve( ROOT, THREE_LIST ), "utf8" ) );
    threeList = { allowed : parsed.allowed ?? {}, notYetMoved : parsed.notYetMoved ?? {} };
} catch (e) {
    errors.push( `${THREE_LIST}: missing or not JSON (${e.message.split( "\n" )[0]}); it names the files outside packages/draw-three that may import three.js (docs/packages.md)` );
}
const listed = threeList == null ? [] : [...Object.keys( threeList.allowed ), ...Object.keys( threeList.notYetMoved )];
const importsThree = new Set();
for (const file of APP_DIRS.flatMap( d => sources( resolve( ROOT, d ) ) )) {
    const rel = slash( relative( ROOT, file ) );
    const src = readFileSync( file, "utf8" );
    for (const { spec, index } of specifiers( src, file )) {
        if (spec.startsWith( "." ) || packageOf( spec ) != "three") continue;
        importsThree.add( rel );
        if (rel.startsWith( ADAPTER ) || listed.includes( rel )) continue;
        const line = src.slice( 0, index ).split( "\n" ).length;
        errors.push( `${rel}:${line} imports three.js ("${spec}"): only the drawing adapter, packages/draw-three, imports three.js; a file outside it needs a reason in ${THREE_LIST} (docs/packages.md)` );
    }
}
for (const rel of listed) {
    if (!existsSync( resolve( ROOT, rel ) )) errors.push( `${rel}: named in ${THREE_LIST} but missing` );
    else if (!importsThree.has( rel )) errors.push( `${rel}: named in ${THREE_LIST} but imports no three.js any more: take it off the list` );
}

// the fourth walk (#650): the editor's overlay layer, the HTML laid over the 3D view, reads the view adapters only through
// their interface, so that any adapter's drawing (the mesh, the rays) can sit under it. A file under editor/overlay/
// imports its own folder by path, react, and @nurbs-ts/draw-three by its bare name with `import type` or `export type`
// alone (the interface's types, erased at build time); nothing else: no three.js, no value of the drawing package (which
// would bundle a renderer into the overlay), no other file of the editor.
const OVERLAY = "editor/overlay/";
const OVERLAY_PACKAGES = ["react"];
// whether a declaration brings types alone: `import type …`, `export type …`, or every named binding marked `type`
const typeOnly = n => {
    if (ts.isImportDeclaration( n )) {
        const c = n.importClause;
        if (c == null) return false; // a bare side-effect import runs the module
        if (c.isTypeOnly) return true;
        return c.name == null && c.namedBindings != null && ts.isNamedImports( c.namedBindings )
            && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every( e => e.isTypeOnly );
    }
    if (ts.isExportDeclaration( n )) return n.isTypeOnly || (n.exportClause != null && ts.isNamedExports( n.exportClause )
        && n.exportClause.elements.length > 0 && n.exportClause.elements.every( e => e.isTypeOnly ));
    return ts.isImportTypeNode( n );
};
const overlayDir = resolve( ROOT, OVERLAY );
if (existsSync( overlayDir )) {
    for (const file of sources( overlayDir )) {
        const rel = slash( relative( ROOT, file ) );
        const src = readFileSync( file, "utf8" );
        const sf = ts.createSourceFile( file, src, ts.ScriptTarget.Latest, true, kindOf( file ) );
        const where = n => `${rel}:${sf.getLineAndCharacterOfPosition( n.getStart( sf ) ).line + 1}`;
        const visit = n => {
            let spec = null, decl = n;
            if ((ts.isImportDeclaration( n ) || ts.isExportDeclaration( n )) && n.moduleSpecifier != null && ts.isStringLiteralLike( n.moduleSpecifier )) spec = n.moduleSpecifier.text;
            else if (ts.isImportEqualsDeclaration( n ) && ts.isExternalModuleReference( n.moduleReference ) && ts.isStringLiteralLike( n.moduleReference.expression )) spec = n.moduleReference.expression.text;
            else if (ts.isCallExpression( n ) && n.arguments.length > 0 && ts.isStringLiteralLike( n.arguments[0] )
                && (n.expression.kind == ts.SyntaxKind.ImportKeyword || (ts.isIdentifier( n.expression ) && n.expression.text == "require"))) spec = n.arguments[0].text;
            else if (ts.isImportTypeNode( n ) && ts.isLiteralTypeNode( n.argument ) && ts.isStringLiteralLike( n.argument.literal )) spec = n.argument.literal.text;
            if (spec != null) {
                if (spec.startsWith( "." )) {
                    const target = canonical( resolve( dirname( file ), spec ) );
                    if (relative( overlayDir, target ).startsWith( ".." ))
                        errors.push( `${where( decl )} imports ${slash( relative( ROOT, target ) )}: the overlay layer imports only its own files by path (editor/overlay/, docs/packages.md)` );
                } else {
                    const pkg = packageOf( spec );
                    if (pkg == "@nurbs-ts/draw-three") {
                        if (spec != pkg) errors.push( `${where( decl )} imports "${spec}": a workspace package is imported by its bare name, which its exports define (docs/packages.md)` );
                        else if (!typeOnly( decl )) errors.push( `${where( decl )} imports a value of "@nurbs-ts/draw-three": the overlay layer reads the view adapters through their types alone (\`import type\`, docs/packages.md)` );
                    } else if (!OVERLAY_PACKAGES.includes( pkg ))
                        errors.push( `${where( decl )} imports the package "${pkg}": the overlay layer may import ${either( OVERLAY_PACKAGES )} and the types of @nurbs-ts/draw-three (docs/packages.md)` );
                }
            }
            ts.forEachChild( n, visit );
        };
        visit( sf );
        // a `/// <reference path="…" />` directive pulls a file in as surely as an import, and the walk above does not see
        // it (TypeScript keeps it in referencedFiles, not in the tree): held to the same rule, own files only (CodeRabbit on #653)
        for (const r of sf.referencedFiles) {
            const target = canonical( isAbsolute( r.fileName ) ? r.fileName : resolve( dirname( file ), r.fileName ) );
            if (relative( overlayDir, target ).startsWith( ".." ))
                errors.push( `${rel}:${sf.getLineAndCharacterOfPosition( r.pos ).line + 1} imports ${slash( relative( ROOT, target ) )}: the overlay layer imports only its own files by path (editor/overlay/, docs/packages.md)` );
        }
    }
}

if (errors.length > 0) {
    console.error( errors.join( "\n" ) );
    console.error( `\n${errors.length} layering violation(s).` );
    process.exit( 1 );
}
console.log( "Layering: every import in src/ and packages/ follows docs/packages.md." );
console.log( `three.js: imported only by the drawing adapter and the ${listed.length} files named in ${THREE_LIST} (${Object.keys( threeList?.notYetMoved ?? {} ).length} not yet moved).` );
if (existsSync( overlayDir )) console.log( `Overlay: the ${sources( overlayDir ).length} files of ${OVERLAY} read the view adapters through their types alone.` );
