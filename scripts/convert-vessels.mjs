#!/usr/bin/env node
// Turns every `freeform/vessel` node into a sketch of the vessel's half-section wired into "Revolve profile" (#416): the
// node keeps its id (now the revolve, so what reads the vessel, its looks and the outputs, still reads it) and its
// label; the sketch is a new node `<id>_section` (scripts/vessel-sketch.mjs), with the parameters H and D at the
// vessel's real size. The section is one closed region: the cavity stops at the rim instead of running above it, and
// the hollow foot at the base, so the solid is one exact revolve with no Boolean.
//
//     node scripts/convert-vessels.mjs [--check] <file.json> ...
//
// It reads graph documents (version 2), their components' nodes too. A vessel whose points are wired instead of
// written cannot be converted and is refused by name. `--check` writes nothing and exits with 1 when a file would
// change (for a gate). Files are rewritten in place, with the indentation they had.
//
// The formats are a draft until milestone 2 closes (#229): `freeform/vessel` is removed with this conversion.

import { readFileSync, writeFileSync } from "node:fs";
import { jsonText } from "./json-text.mjs";
import { parsePoints, vesselSketch } from "./vessel-sketch.mjs";

/** The sketch node's id for a vessel's id. */
export const sectionId = ( id ) => `${id}_section`;

// one graph's nodes (and its view), converted in place; the number of vessels converted
export function convertNodes( nodes, view, where ) {
    let n = 0;
    for (const [id, node] of Object.entries( nodes )) {
        if (node?.type != "freeform/vessel") continue;
        const field = ( k ) => {
            const v = node.in?.[k];
            if (v != null && typeof v != "string") throw new Error( `${where}: the vessel "${id}" has its ${k} wired or not text; write its points to convert it` );
            if (typeof v == "string" && v.trim().startsWith( "@" )) throw new Error( `${where}: the vessel "${id}" has its ${k} wired; write its points to convert it` );
            return parsePoints( v );
        };
        const sid = sectionId( id );
        if (nodes[sid] != null) throw new Error( `${where}: "${sid}", the id the vessel "${id}"'s section would take, is used` );
        const sketch = vesselSketch( field( "outer" ), field( "cavity" ), field( "foot" ) );
        nodes[sid] = { type : "sketch", label : "section", sketch };
        nodes[id] = { type : "profile/revolve", ...(node.label != null ? { label : node.label } : {}), in : { region : `@${sid}.regions` } };
        const at = view?.nodes?.[id];
        if (at != null) view.nodes[sid] = { x : at.x - 560, y : at.y };
        n++;
    }
    return n;
}

/** A document converted in place; the number of vessels converted. */
export function convertDocument( doc, where = "document" ) {
    let n = convertNodes( doc.nodes ?? {}, doc.view, where );
    for (const [name, c] of Object.entries( doc.components ?? {} )) n += convertNodes( c.nodes ?? {}, c.view, `${where}, component "${name}"` );
    return n;
}

if (process.argv[1] && import.meta.url.endsWith( process.argv[1].split( "/" ).pop() )) {
    const args = process.argv.slice( 2 ), check = args.includes( "--check" ), files = args.filter( a => !a.startsWith( "--" ) );
    if (files.length == 0 || args.some( a => a.startsWith( "--" ) && a != "--check" )) {
        console.error( "usage: node scripts/convert-vessels.mjs [--check] <file.json> ..." );
        process.exit( 2 );
    }
    let changed = 0;
    for (const f of files) {
        const text = readFileSync( f, "utf8" ), doc = JSON.parse( text );
        const n = convertDocument( doc, f );
        if (n == 0) { console.log( `${f}: no vessel` ); continue; }
        changed++;
        if (check) { console.log( `${f}: ${n} vessel(s) to convert` ); continue; }
        // the indentation it had
        const indent = /^\{\n( +)"/.exec( text )?.[1].length ?? 1;
        writeFileSync( f, jsonText( doc, indent ) );
        console.log( `${f}: ${n} vessel(s) converted` );
    }
    if (check && changed > 0) process.exit( 1 );
}
