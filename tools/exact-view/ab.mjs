// node tools/exact-view/ab.mjs [--pairs 8] [--wait 4] [--base HEAD] [--build "<command>"] --file <path> [--file ...] -- <command ...>
// Before and after, measured in alternation: the files as committed at --base ("A") and as in the working copy ("B")
// take turns, and the command runs once per turn. Every "median X" (and "p25", "min") the command prints is gathered;
// the end gives each variant's median and the paired differences B - A, pair by pair, so a drift of the machine during
// the run (its load, its heat) weighs on both alike. One run of each is not enough: on a loaded machine two runs of the
// same code differed by half.
// The working copy is saved first and written back at the end, also on an error or Ctrl-C: never swap with
// `git checkout`, which loses what is not committed. --wait is the live-reload server's time to rebuild (seconds);
// with the built page (EDITOR_URL=file://…), give --build, run after each swap.
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import url from "node:url";

const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), "..", "..");
const argv = process.argv.slice(2), cut = argv.indexOf("--");
if (cut < 0) { console.error("usage: ab.mjs [--pairs 8] [--wait 4] [--base HEAD] [--build cmd] --file <path> -- <command ...>"); process.exit(2); }
const opts = { pairs : 8, wait : 4, base : "HEAD", build : null, files : [] };
for (let i = 0; i < cut; i++) {
    const k = argv[i];
    if (k == "--file") opts.files.push( argv[++i] );
    else if (k == "--pairs") opts.pairs = +argv[++i];
    else if (k == "--wait") opts.wait = +argv[++i];
    else if (k == "--base") opts.base = argv[++i];
    else if (k == "--build") opts.build = argv[++i];
    else { console.error("unknown option " + k); process.exit(2); }
}
const command = argv.slice(cut + 1).join(" ");
if (opts.files.length == 0 || command == "") { console.error("give --file and a command"); process.exit(2); }

const mine = new Map( opts.files.map( f => [f, fs.readFileSync( path.join( ROOT, f ), "utf8" )] ) );
const theirs = new Map( opts.files.map( f => [f, execSync( `git show ${opts.base}:${f}`, { cwd : ROOT, encoding : "utf8", maxBuffer : 1 << 26 } )] ) );
const restore = () => { for (const [f, s] of mine) fs.writeFileSync( path.join( ROOT, f ), s ); };
process.on( "SIGINT", () => { restore(); console.error("\nstopped; the working copy is back"); process.exit(130); } );

const use = (which) => {
    for (const f of opts.files) fs.writeFileSync( path.join( ROOT, f ), (which == "A" ? theirs : mine).get( f ) );
    if (opts.build) execSync( opts.build, { cwd : ROOT, stdio : "ignore", shell : true } );
    else execSync( `sleep ${opts.wait}` );
};
const numbers = (out) => {
    const r = {};
    for (const m of out.matchAll( /\b(median|p25|min) (-?[0-9.]+)/g )) (r[m[1]] ??= []).push( +m[2] );
    return r;
};
const runs = { A : [], B : [] };
try {
    for (let i = 0; i < opts.pairs; i++) for (const which of ["A", "B"]) {
        use( which );
        const r = spawnSync( command, { cwd : ROOT, shell : true, encoding : "utf8", maxBuffer : 1 << 26 } );
        const got = numbers( r.stdout );
        runs[which].push( got );
        console.log( `${which} ${i + 1}: ` + (r.stdout.trim().split("\n").filter( l => /median/.test( l ) ).join(" ; ") || ("no median: " + (r.stderr || r.stdout).trim().slice( -200 ))) );
    }
} finally { restore(); }

const median = (xs) => { const a = [...xs].sort( (x, y) => x - y ); return a[a.length >> 1]; };
for (const k of ["median", "p25", "min"]) {
    const width = Math.max( 0, ...runs.A.map( r => (r[k] ?? []).length ) );
    for (let j = 0; j < width; j++) {
        const a = runs.A.map( r => r[k]?.[j] ), b = runs.B.map( r => r[k]?.[j] );
        const pairs = a.map( (x, i) => [x, b[i]] ).filter( ([x, y]) => x != null && y != null );
        if (pairs.length == 0) continue;
        const d = pairs.map( ([x, y]) => y - x ).sort( (x, y) => x - y );
        const faster = d.filter( x => x < 0 ).length, slower = d.filter( x => x > 0 ).length;
        console.log( `${k}${width > 1 ? " #" + (j + 1) : ""}: A ${median( pairs.map( p => p[0] ) ).toFixed( 2 )} B ${median( pairs.map( p => p[1] ) ).toFixed( 2 )} | B - A by pair: ${d.map( x => x.toFixed( 2 ) ).join(" ")} (B lower in ${faster}, higher in ${slower} of ${d.length})` );
    }
}
