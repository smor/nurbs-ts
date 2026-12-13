#!/usr/bin/env node
// Gives every segment of every profile an id (#323, decision D4 of #197): the side faces of an extrusion, a revolve and
// a sweep are named `{path}.{id}`, and a segment keeps its name when another is inserted or removed. A profile written
// before #323 has no ids, and its faces are named by rank (`outer.0`, `outer.1`, ...); this script writes each rank
// out as an id ("0", "1", ...), so every face keeps the name it had, and the names stay put from then on.
//
//     node scripts/convert-profile-ids.mjs [--require-full] [--check] <file.json> ...
//
// It reads graph documents (version 2: a node's `in.profile`, the components' too) and model documents (version 1: an
// extrude's, a lathe's or a sweep's `profile`). A path whose segments already have ids is left as it is; a circle gets
// the id "0", which is the name it had. `--require-full` also sets the graph document's flag "fully constrained
// required" (`requireFull: true`, decision D5 of #197), which 507's models carry. `--check` writes nothing and exits
// with 1 when a file would change (for a gate). Files are rewritten in place, with the indentation they had.
//
// Component pins: a component node may pin what it uses by its content hash (`hash`), and the conversion changes that
// content. A pin on a component of the same file (`use: "#name"`) is written anew once the component is converted (the
// conversion keeps every face name, so the pinned part still builds the same solid); a pin on another file cannot be
// seen from here, so a converted file's new hash is printed, for the documents that pin it to be updated by hand.
// Hashes come from the built library (`npm run build` first).
//
// The formats are a draft until milestone 2 closes (#229): this is the conversion that goes with that change.

import { readFileSync, writeFileSync } from "node:fs";
import { Graph } from "../dist/index.js";

const args = process.argv.slice( 2 );
const requireFull = args.includes( "--require-full" ), check = args.includes( "--check" );
const files = args.filter( a => !a.startsWith( "--" ) );
const unknown = args.filter( a => a.startsWith( "--" ) && a != "--require-full" && a != "--check" );
if (unknown.length > 0 || files.length == 0) {
    console.error( `usage: node scripts/convert-profile-ids.mjs [--require-full] [--check] <file.json> ...${unknown.length > 0 ? ` (unknown: ${unknown.join( ", " )})` : ""}` );
    process.exit( 2 );
}

const isObject = v => v != null && typeof v == "object" && !Array.isArray( v );

// one path: the segments get their rank as id, unless one of them has an id already (then the path is left alone, and
// the kernel refuses a path that names only some of its segments); a circle gets "0"
function path( p ) {
    if (!isObject( p )) return 0;
    if (p.kind == "circle") { if (p.id == null) { p.id = "0"; return 1; } return 0; }
    if (p.kind != "path" || !Array.isArray( p.segments ) || p.segments.some( s => isObject( s ) && s.id != null )) return 0;
    let n = 0;
    p.segments.forEach( ( s, i ) => { if (isObject( s )) { s.id = String( i ); n++; } } );
    return n;
}

// a profile { outer, holes } (and not a sketch's region, { sketch })
function profile( spec ) {
    if (!isObject( spec ) || spec.sketch != null) return 0;
    return path( spec.outer ) + (Array.isArray( spec.holes ) ? spec.holes.reduce( ( n, h ) => n + path( h ), 0 ) : 0);
}

// a graph document and its components
function graph( doc ) {
    let n = 0;
    for (const node of Object.values( isObject( doc.nodes ) ? doc.nodes : {} ))
        if (isObject( node ) && isObject( node.in )) n += profile( node.in.profile );
    for (const c of Object.values( isObject( doc.components ) ? doc.components : {} )) if (isObject( c )) n += graph( c );
    return n;
}

// the component nodes of a graph document and of its components, with the library their "#name" refers to
function* componentNodes( doc, library ) {
    for (const node of Object.values( isObject( doc.nodes ) ? doc.nodes : {} ))
        if (isObject( node ) && node.type == "component") yield node;
    for (const c of Object.values( isObject( doc.components ) ? doc.components : {} )) if (isObject( c )) yield* componentNodes( c, library );
}

// the hash of each component of the file's library, before the conversion touches it
function hashes( doc ) {
    const library = isObject( doc.components ) ? doc.components : {};
    return Object.fromEntries( Object.entries( library ).filter( ( [, c] ) => isObject( c ) ).map( ( [k, c] ) => [k, Graph.hash( c )] ) );
}

// writes anew each pin on a component of the file whose content the conversion changed. Only a pin that matched its
// component before the conversion moves: a pin that was already stale says the author pinned another version, and it
// stays as it is for the build to report. Those pins are chosen once, from the snapshot, and then follow their component
// to its final version: a pinned component that pins another changes in turn, so this runs until nothing moves (at
// most once per component), whatever order the pins are visited in
function repin( doc, file, before ) {
    const library = isObject( doc.components ) ? doc.components : {};
    const following = [];
    for (const node of componentNodes( doc, library )) {
        if (typeof node.use != "string" || node.hash == null) continue;
        if (!node.use.startsWith( "#" )) { console.warn( `${file}: a component pins "${node.use}", another file; if it was converted, update this pin to the hash printed for it` ); continue; }
        const name = node.use.slice( 1 );
        if (isObject( library[name] ) && node.hash == before[name]) following.push( { node, name } );
    }
    const moved = new Set();
    for (let round = 0; round <= Object.keys( library ).length; round++) {
        let changed = 0;
        for (const { node, name } of following) {
            const h = Graph.hash( library[name] );
            if (h != node.hash) { node.hash = h; moved.add( node ); changed++; }
        }
        if (changed == 0) break;
    }
    return moved.size;
}

// a model document: the features that take a profile
function model( doc ) {
    let n = 0;
    for (const f of Object.values( isObject( doc.features ) ? doc.features : {} ))
        if (isObject( f ) && (f.type == "extrude" || f.type == "lathe" || f.type == "sweep")) n += profile( f.profile );
    return n;
}

let changed = 0;
for (const file of files) {
    const text = readFileSync( file, "utf8" );
    const doc = JSON.parse( text );
    if (!isObject( doc ) || (doc.version != 1 && doc.version != 2)) { console.error( `${file}: not a graph (version 2) or model (version 1) document` ); process.exit( 2 ); }
    const before = doc.version == 2 ? hashes( doc ) : {};
    let n = doc.version == 2 ? graph( doc ) : model( doc );
    if (doc.version == 2 && n > 0) n += repin( doc, file, before );
    if (requireFull && doc.version == 2 && doc.requireFull !== true) { doc.requireFull = true; n++; }
    if (requireFull && doc.version == 1) { console.error( `${file}: --require-full is a flag of graph documents; a model document's sketches carry their own` ); process.exit( 2 ); }
    if (n == 0) continue;
    changed++;
    const indent = /^\{\s*\n(\s+)"/.exec( text )?.[1] ?? "";
    if (check) { console.log( `${file}: ${n} change(s) to make` ); continue; }
    writeFileSync( file, JSON.stringify( doc, null, indent || undefined ) + (text.endsWith( "\n" ) ? "\n" : "") );
    console.log( `${file}: ${n} change(s)${doc.version == 2 ? `; its hash as a component is now ${Graph.hash( doc )}` : ""}` );
}
if (check && changed > 0) process.exit( 1 );
console.log( `convert-profile-ids: ${changed} of ${files.length} file(s) ${check ? "to change" : "changed"}.` );
