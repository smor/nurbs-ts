#!/usr/bin/env node
// Puts the workspace packages into the library's own build (#323; decided on #323, 2026-12-12, docs/packages.md): a
// developer installs one package, `nurbs-ts`, and imports `nurbs-ts/sketch` and `nurbs-ts/constraints`, with their
// types, and the published `nurbs-ts` never depends on an unpublished `@nurbs-ts/*` package. `src/model` imports the
// sketch through that same self-reference, `nurbs-ts/sketch`.
//
// Each package's compiled modules (`packages/<name>/dist`, from `tsc -b`) are copied twice, their module specifiers
// rewritten (in the .js files, the .d.ts files and the source maps, whose sources then point at packages/<name>/src):
//
// * to `dist/<name>/`, what is published and what Node loads for `nurbs-ts/<name>` (the package's exports):
//     ../../../dist/core/…, ../../../dist/eval/…  ->  ../core/…, ../eval/…   (the kernel stays one copy: the library's own)
//     @nurbs-ts/constraints                      ->  ../constraints/index.js
// * to `build/lib/<name>/`, what the library's own sources see for `nurbs-ts/<name>` while they are compiled or bundled
//   (`paths` in tsconfig.json and editor/tsconfig.json, which esbuild reads too, name the folder, whose package.json
//   gives the entry: tsc then reads index.d.ts and esbuild index.js): the kernel taken from `src/`
//   (../../../src/core/…), so that `tsc -p .` reads no declaration in the dist/ it writes (TS5055), and the apps'
//   bundles hold one copy of the kernel, from its sources.
//
// Copying the compiled modules rather than bundling them into one file keeps their declarations and maps as tsc wrote
// them; the kernel's modules are left out either way, as the decision asks.
//
// Run by `npm run build` and `npm run typecheck`, after `tsc -b packages/…` and before `tsc -p .`.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve( dirname( fileURLToPath( import.meta.url ) ), ".." );
// the packages, in the order they are copied, and the names they may import of each other
const PACKAGES = ["constraints", "sketch"];
const NAMES = Object.fromEntries( PACKAGES.map( p => [`@nurbs-ts/${p}`, `../${p}/index.js`] ) );

// a module specifier as it is seen from the copy: the kernel at `kernel` (dist/'s "../" or build/lib's "../../../src/")
function rewrite( spec, kernel ) {
    const k = /^\.\.\/\.\.\/\.\.\/dist\/(core|eval)\/(.*)$/.exec( spec );
    if (k != null) return `${kernel}${k[1]}/${k[2]}`;
    return NAMES[spec] ?? spec;
}

// every specifier of a module or a declaration file: `from "…"`, `import "…"`, `import( "…" )`, `require( "…" )`
function rewriteCode( text, kernel ) {
    return text
        .replace( /(\bfrom\s*|\bimport\s*)(["'])([^"']+)\2/g, ( _all, head, q, spec ) => `${head}${q}${rewrite( spec, kernel )}${q}` )
        .replace( /(\b(?:import|require)\s*\(\s*)(["'])([^"']+)\2/g, ( _all, head, q, spec ) => `${head}${q}${rewrite( spec, kernel )}${q}` );
}

let files = 0;
for (const [into, kernel] of [["dist", "../"], [join( "build", "lib" ), "../../../src/"]])
for (const name of PACKAGES) {
    const from = join( ROOT, "packages", name, "dist" ), to = join( ROOT, into, name );
    if (!existsSync( from )) throw new Error( `bundle-packages: packages/${name}/dist is missing; run tsc -b packages/${name} first` );
    rmSync( to, { recursive : true, force : true } );
    mkdirSync( to, { recursive : true } );
    for (const f of readdirSync( from )) {
        const src = join( from, f );
        if (f.endsWith( ".js" ) || f.endsWith( ".d.ts" )) writeFileSync( join( to, f ), rewriteCode( readFileSync( src, "utf8" ), kernel ) );
        else if (f.endsWith( ".js.map" )) {
            const map = JSON.parse( readFileSync( src, "utf8" ) );
            map.sources = map.sources.map( s => relative( to, resolve( from, s ) ).split( "\\" ).join( "/" ) );
            writeFileSync( join( to, f ), JSON.stringify( map ) );
        } else continue;
        files++;
    }
    // build/lib's copy is reached as a folder (tsconfig paths): its manifest names the entry for tsc and esbuild alike
    if (into != "dist") writeFileSync( join( to, "package.json" ), JSON.stringify( { type : "module", types : "./index.d.ts", main : "./index.js" } ) );
}
console.log( `bundle-packages: ${PACKAGES.map( p => `packages/${p}` ).join( " and " )} copied into dist/ and build/lib/ (${files} files).` );
