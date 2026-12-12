// What the standard tools find, held to a committed baseline (#299, step 2 of #296).
//
//   node scripts/audit-tools.mjs [--update] [--json]
//
// - The compiler flags that tsconfig.json does not turn on yet (FLAGS): `tsc --noEmit` on the library with the flag
//   on, its errors counted per file. When a flag's count reaches 0 the script asks for it to be turned on in
//   tsconfig.json, where check-ratchets then keeps it on, and stops counting it.
// - Import cycles in src/ and in the workspace packages' packages/*/src/ (#319), from dependency-cruiser (.dependency-cruiser.cjs), type-only imports included.
// - knip (knip.jsonc): unused files, exports, types and dependencies. It must find none; there is no baseline.
//
// The baseline is quality-baseline.json. A count above it fails, naming the file; a count below it fails too and
// asks for `--update`, which rewrites the baseline, so that it stays tight and an improvement is recorded where the
// next change can't lose it. check-ratchets refuses a baseline with a higher count than on origin/main. The typed
// lint rules are held the same way by ESLint's own eslint-suppressions.json (`npm run lint`).
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = name => path.join(root, "node_modules", ".bin", name);

/** The strict compiler flags counted until tsconfig.json turns them on. */
export const FLAGS = [ "noUncheckedIndexedAccess", "exactOptionalPropertyTypes", "strictPropertyInitialization" ];

export const BASELINE = "quality-baseline.json";

// a tool that finds something exits non-zero: its output is still the answer
async function output(cmd, args, cwd) {
    try {
        return (await run(cmd, args, { cwd, maxBuffer: 1 << 28 })).stdout;
    } catch (e) {
        if (typeof e.stdout === "string" && e.stdout.length > 0) return e.stdout;
        throw e;
    }
}

/** `tsc` errors per file with one flag on: { <file>: n }, files relative to cwd. */
export function parseTsc(text) {
    const out = {};
    for (const m of text.matchAll(/^(.+?)\(\d+,\d+\): error TS\d+:/gm)) {
        const f = m[1].replace(/\\/g, "/");
        out[f] = (out[f] ?? 0) + 1;
    }
    return out;
}

function tsconfigOn(cwd) {
    const text = readFileSync(path.join(cwd, "tsconfig.json"), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const opts = JSON.parse(text).compilerOptions ?? {};
    return new Set(Object.entries(opts).filter(([ , v ]) => v === true).map(([ k ]) => k));
}

/** The workspace packages' source folders, relative to cwd: packages/<name>/src. */
function packageSources(cwd) {
    const dir = path.join(cwd, "packages");
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && existsSync(path.join(dir, e.name, "src")))
        .map(e => `packages/${e.name}/src`).sort();
}

/** Measures everything: { tsc: { <flag>: { <file>: n } }, cycles: [ "a > b > a", … ], knip: [ "<kind> <file> <name>", … ] }. */
export async function measure(cwd = process.cwd()) {
    const on = tsconfigOn(cwd);
    const flags = FLAGS.filter(f => !on.has(f));
    const [ tscOut, dc, kn ] = await Promise.all([
        Promise.all(flags.map(f => output(bin("tsc"), [ "--noEmit", "-p", ".", "--pretty", "false", `--${f}`, "true" ], cwd))),
        output(bin("depcruise"), [ "src", ...packageSources(cwd), "--output-type", "json" ], cwd),
        output(bin("knip"), [ "--reporter", "json", "--no-progress" ], cwd),
    ]);
    // an error tied to no file (a missing type package, a broken tsconfig) hides every per-file error: refuse it
    // rather than count zero
    flags.forEach((f, i) => {
        const global = tscOut[i].split("\n").filter(l => /^error TS\d+:/.test(l));
        if (global.length) throw new Error(`tsc --${f} failed before counting: ${global.join("; ")}`);
    });
    const tsc = Object.fromEntries(flags.map((f, i) => [ f, sorted(parseTsc(tscOut[i])) ]));
    const cycles = JSON.parse(dc).summary.violations.filter(v => v.rule.name === "no-circular")
        .map(v => [ v.from, ...v.cycle.map(c => c.name ?? c) ].join(" > ")).sort();
    const knip = [];
    for (const issue of JSON.parse(kn).issues ?? []) {
        for (const [ kind, list ] of Object.entries(issue)) {
            if (!Array.isArray(list) || kind === "owners") continue;
            for (const x of list) knip.push(`${kind} ${issue.file} ${x.name}`);
        }
    }
    return { tsc, cycles, knip: knip.sort() };
}

function sorted(o) {
    return Object.fromEntries(Object.entries(o).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

const total = o => Object.values(o).reduce((s, n) => s + n, 0);

/** Compares a measure with a baseline: a list of { kind: "above" | "below" | "on" | "knip", text }. */
export function compare(now, base) {
    const out = [];
    for (const [ flag, files ] of Object.entries(now.tsc)) {
        const was = base.tsc?.[flag] ?? {};
        for (const f of new Set([ ...Object.keys(files), ...Object.keys(was) ])) {
            const n = files[f] ?? 0, b = was[f] ?? 0;
            if (n > b) out.push({ kind: "above", text: `${flag}: ${f} has ${n} errors, the baseline ${b}` });
            else if (n < b) out.push({ kind: "below", text: `${flag}: ${f} has ${n} errors, the baseline ${b}` });
        }
        if (total(files) === 0) out.push({ kind: "on", text: `${flag}: no error left: turn it on in tsconfig.json` });
    }
    for (const flag of Object.keys(base.tsc ?? {})) {
        if (!(flag in now.tsc)) out.push({ kind: "below", text: `${flag} is on in tsconfig.json: drop it from the baseline` });
    }
    const was = base.cycles ?? 0;
    if (now.cycles.length > was) out.push({ kind: "above", text: `import cycles: ${now.cycles.length}, the baseline ${was}` });
    else if (now.cycles.length < was) out.push({ kind: "below", text: `import cycles: ${now.cycles.length}, the baseline ${was}` });
    for (const k of now.knip) out.push({ kind: "knip", text: `knip: ${k}` });
    return out;
}

/** The baseline a measure gives: the counts, without the knip findings, which have none. */
export function baselineOf(now) {
    return { tsc: now.tsc, cycles: now.cycles.length };
}

async function main(argv) {
    const cwd = process.cwd();
    const file = path.join(cwd, BASELINE);
    const now = await measure(cwd);
    if (argv.includes("--json")) {
        console.log(JSON.stringify(now, null, 2));
        return 0;
    }
    for (const [ flag, files ] of Object.entries(now.tsc)) console.log(`audit-tools: tsc --${flag}: ${total(files)} errors in ${Object.keys(files).length} files`);
    console.log(`audit-tools: import cycles: ${now.cycles.length}`);
    console.log(`audit-tools: knip: ${now.knip.length} findings`);
    if (argv.includes("--update")) {
        if (now.knip.length) {
            console.error("audit-tools: knip must find nothing; the baseline holds no knip findings:\n" + now.knip.map(k => `  - ${k}`).join("\n"));
            return 1;
        }
        writeFileSync(file, JSON.stringify(baselineOf(now), null, 2) + "\n");
        console.log(`audit-tools: ${BASELINE} written`);
        return 0;
    }
    const base = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { tsc: {}, cycles: 0 };
    const found = compare(now, base);
    if (found.length === 0) {
        console.log(`audit-tools: matches ${BASELINE}`);
        return 0;
    }
    const by = kind => found.filter(x => x.kind === kind).map(x => `  - ${x.text}`);
    if (by("above").length) console.error("audit-tools: above the baseline (fix the new ones):\n" + by("above").join("\n"));
    if (by("knip").length) console.error("audit-tools: knip findings (remove what is unused, or make it private):\n" + by("knip").join("\n"));
    if (by("below").length) console.error(`audit-tools: below the baseline (well done: record it with \`npm run audit:tools -- --update\`):\n` + by("below").join("\n"));
    if (by("on").length) console.error("audit-tools: flags ready:\n" + by("on").join("\n"));
    return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main(process.argv.slice(2)));
