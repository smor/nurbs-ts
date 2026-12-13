// Counts the signs of hidden failures and silent adjustments in the kernel's sources (#297, step 1 of #296).
//
//   node scripts/audit-strictness.mjs [--base <ref>] [--json] [--check]
//
// Every `src/**/*.ts` file, and every `packages/*/src/**/*.ts` file of the workspace packages (#319), is parsed with the TypeScript compiler, so a number in a comment or a string is not counted.
// The signs:
//   - tolerance literals: a numeric literal v with 0 < v ≤ 1e-3, outside src/core/Constants.ts, where named tolerances
//     live, and outside a workspace package's src/Tolerances.ts, its own file of named tolerances (a package that
//     imports nothing, such as packages/constraints, cannot reach Constants.ts; #320). AGENTS.md: "No new magic
//     epsilons; when a constant is needed, name it and say what it measures".
//   - silent catches: a `catch` whose block has no `throw` and never names the error it caught (or catches none), such
//     as `catch (e) { return null; }`: the failure and its reason are dropped.
//   - reported only, because many are legitimate and need sorting by hand: `return null` statements, and calls to a
//     function whose name starts with `clamp` (a parameter moved back into a domain may hide a solver that left it).
//
// The base is `--base <ref>`, then $RATCHET_BASE, then origin/main; the counts are compared with the merge base of HEAD
// and that ref, so a change is judged on what it adds. With --check the exit code is 1 when a ratcheted count is higher
// than on the base, naming the sign and both counts. The current counts read the working tree, untracked files
// included. --json prints { base, signs: { <sign>: { ratchet, now, base, files: { <file>: n } } } } instead of the table.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/** Where named tolerances live: literals there are names, not magic numbers. */
export const NAMED_TOLERANCES = "src/core/Constants.ts";

/** A workspace package's own file of named tolerances (#320): `packages/<name>/src/Tolerances.ts`, and nothing else. */
export const PACKAGE_TOLERANCES = /^packages\/[^/]+\/src\/Tolerances\.ts$/;

/** The largest literal counted as a tolerance. */
export const TOLERANCE_CEILING = 1e-3;

/** The signs, in the order printed. `ratchet`: the count may not rise. */
export const SIGNS = [
    { key: "tolerance-literals", label: "tolerance literals (0 < v ≤ 1e-3)", ratchet: true },
    { key: "silent-catches", label: "silent catches", ratchet: true },
    { key: "return-null", label: "return null", ratchet: false },
    { key: "clamp-calls", label: "clamp…() calls", ratchet: false },
];

/** Counts the signs in one file's text: { <sign>: n }. */
export function countFile(file, text) {
    const out = Object.fromEntries(SIGNS.map(s => [ s.key, 0 ]));
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const named = file === NAMED_TOLERANCES || PACKAGE_TOLERANCES.test(file);
    const visit = node => {
        if (ts.isNumericLiteral(node) && !named) {
            const v = Number(node.text.replace(/_/g, ""));
            if (v > 0 && v <= TOLERANCE_CEILING) out["tolerance-literals"]++;
        } else if (ts.isCatchClause(node)) {
            if (silent(node)) out["silent-catches"]++;
        } else if (ts.isReturnStatement(node) && node.expression?.kind === ts.SyntaxKind.NullKeyword) {
            out["return-null"]++;
        } else if (ts.isCallExpression(node) && /^clamp/i.test(calleeName(node.expression) ?? "")) {
            out["clamp-calls"]++;
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

function calleeName(e) {
    if (ts.isIdentifier(e)) return e.text;
    if (ts.isPropertyAccessExpression(e)) return e.name.text;
    return null;
}

// No `throw` in the block, and the caught binding (if any) is never read. A throw inside a nested function doesn't
// speak for the catch (it runs later, if ever); a property name (`o.e`, `{ e: 1 }`) is not a read, and neither is a
// name inside a nested function that binds the same name again (`xs.map(e => e)`).
function silent(clause) {
    const decl = clause.variableDeclaration;
    const names = new Set();
    if (decl) collectNames(decl.name, names);
    let speaks = false;
    const visit = (n, inner, bound) => {
        if (speaks) return;
        if (ts.isThrowStatement(n) && !inner) { speaks = true; return; }
        if (ts.isIdentifier(n) && bound.has(n.text) && !isPropertyName(n)) { speaks = true; return; }
        if (ts.isFunctionLike(n)) {
            const rebound = new Set();
            for (const p of n.parameters ?? []) collectNames(p.name, rebound);
            if (n.name && ts.isIdentifier(n.name)) rebound.add(n.name.text);
            const still = new Set([ ...bound ].filter(x => !rebound.has(x)));
            ts.forEachChild(n, c => { if (!(n.parameters ?? []).includes(c)) visit(c, true, still); });
            return;
        }
        ts.forEachChild(n, c => visit(c, inner, bound));
    };
    visit(clause.block, false, names);
    return !speaks;
}

function isPropertyName(id) {
    const p = id.parent;
    return (ts.isPropertyAccessExpression(p) && p.name === id) || (ts.isPropertyAssignment(p) && p.name === id) ||
        (ts.isMethodDeclaration(p) && p.name === id) || (ts.isPropertyDeclaration(p) && p.name === id);
}

function collectNames(name, into) {
    if (ts.isIdentifier(name)) into.add(name.text);
    else for (const el of name.elements) if (!ts.isOmittedExpression(el)) collectNames(el.name, into);
}

/** Sums `countFile` over files: { <sign>: { total, files: { <file>: n } } }. */
export function countAll(entries) {
    const out = Object.fromEntries(SIGNS.map(s => [ s.key, { total: 0, files: {} } ]));
    for (const [ file, text ] of entries) {
        const c = countFile(file, text);
        for (const s of SIGNS) {
            if (c[s.key] === 0) continue;
            out[s.key].total += c[s.key];
            out[s.key].files[file] = c[s.key];
        }
    }
    return out;
}

const isSource = f => /^(?:packages\/[^/]+\/)?src\/.*\.ts$/.test(f) && !f.endsWith(".d.ts");

// the library's src/, then each package's src/
function* sources() {
    yield* working("src");
    if (!existsSync("packages")) return;
    for (const e of readdirSync("packages", { withFileTypes: true })) if (e.isDirectory()) yield* working(path.posix.join("packages", e.name, "src"));
}

function* working(dir) {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.posix.join(dir, e.name);
        if (e.isDirectory()) yield* working(p);
        else if (isSource(p)) yield [ p, readFileSync(p, "utf8") ];
    }
}

function* atRevision(rev) {
    const files = execFileSync("git", [ "ls-tree", "-r", "--name-only", rev, "--", "src", "packages" ], { encoding: "utf8" })
        .split("\n").filter(isSource);
    for (const f of files) yield [ f, execFileSync("git", [ "show", `${rev}:${f}` ], { encoding: "utf8", maxBuffer: 1 << 26 }) ];
}

function mergeBase(ref) {
    try {
        execFileSync("git", [ "rev-parse", "--verify", "--quiet", `${ref}^{commit}` ], { stdio: "ignore" });
    } catch {
        return null; // the ref is unknown: nothing to compare with
    }
    try {
        return execFileSync("git", [ "merge-base", "HEAD", ref ], { encoding: "utf8", stdio: [ "ignore", "pipe", "ignore" ] }).trim();
    } catch {
        return ref; // unrelated histories, or no HEAD yet: compare with the ref itself
    }
}

function main(argv) {
    const at = argv.indexOf("--base");
    const ref = at >= 0 ? argv[at + 1] : process.env.RATCHET_BASE ?? "origin/main";
    const json = argv.includes("--json"), check = argv.includes("--check");
    const root = execFileSync("git", [ "rev-parse", "--show-toplevel" ], { encoding: "utf8" }).trim();
    process.chdir(root);

    const now = countAll(sources());
    const rev = mergeBase(ref);
    const was = rev === null ? null : countAll(atRevision(rev));

    if (json) {
        const signs = Object.fromEntries(SIGNS.map(s => [ s.key, {
            ratchet: s.ratchet, now: now[s.key].total, base: was === null ? null : was[s.key].total, files: now[s.key].files,
        } ]));
        console.log(JSON.stringify({ base: rev === null ? null : { ref, commit: rev }, signs }, null, 2));
    } else if (!check) {
        console.log(`strictness: src/ and packages/*/src/ against ${rev === null ? `nothing (${ref} not found)` : `${ref} (merge base ${rev.slice(0, 7)})`}`);
        for (const s of SIGNS) {
            const n = now[s.key].total, b = was?.[s.key].total;
            const delta = b === undefined ? "" : n === b ? "  (same)" : `  (${n > b ? "+" : ""}${n - b})`;
            console.log(`\n  ${s.label}: ${n}${b === undefined ? "" : ` now, ${b} on the base`}${delta}${s.ratchet ? "" : "  [reported only]"}`);
            const top = Object.entries(now[s.key].files).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 8);
            for (const [ f, c ] of top) console.log(`    ${String(c).padStart(4)}  ${f}`);
        }
    }

    if (!check) return 0;
    if (was === null) {
        console.log(`strictness: ${ref} not found, nothing to compare`);
        return 0;
    }
    const rose = SIGNS.filter(s => s.ratchet && now[s.key].total > was[s.key].total);
    if (rose.length) {
        console.error(`strictness: counts rose relative to ${ref} (merge base ${rev.slice(0, 7)}):\n` +
            rose.map(s => `  - ${s.label}: ${was[s.key].total} on ${ref}, ${now[s.key].total} now`).join("\n"));
        console.error("Name a new tolerance in src/core/Constants.ts (a workspace package: in its src/Tolerances.ts) and say what it measures; let a caught error be rethrown or reported. " +
            "`npm run audit:strictness` lists the files (AGENTS.md, \"Tolerances\").");
        return 1;
    }
    console.log(`strictness: no count rose relative to ${ref} (` +
        SIGNS.filter(s => s.ratchet).map(s => `${s.key} ${now[s.key].total}`).join(", ") + ")");
    return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
