// Checks that no quality gate was loosened relative to a base revision (see AGENTS.md, "Ratchets").
//
//   node scripts/check-ratchets.mjs [base]      base defaults to $RATCHET_BASE, then origin/main
//
// Compared: the lint warning cap, the coverage thresholds, the strict compiler flags (the library's and each workspace
// package's, #319), the list of files exempt from
// the determinism rule, that the ratchets script still checks the strictness counts (audit-strictness.mjs), and the
// counts the standard tools are held to: eslint-suppressions.json and quality-baseline.json (audit-tools.mjs), and the
// files outside the drawing adapter that may import three.js (scripts/three-imports.json, #195): its `notYetMoved` part
// may only shrink, and a file added to `allowed` needs docs/packages.md to name it, in backticks; and the functions that
// still decide with a mesh (scripts/mesh-decisions/, #570), which may only shrink.
// Exits non-zero, naming each loosened gate.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import ts from "typescript";

const base = process.argv[2] ?? process.env.RATCHET_BASE ?? "origin/main";

function atBase(path) {
    try {
        return execFileSync("git", [ "show", `${base}:${path}` ], { encoding: "utf8", stdio: [ "ignore", "pipe", "ignore" ] });
    } catch {
        return null;
    }
}

// the working tree of the repository the script runs in, so that it can be tested on a repository made for the test
const top = execFileSync("git", [ "rev-parse", "--show-toplevel" ], { encoding: "utf8" }).trim();
function current(path) {
    return readFileSync(`${top}/${path}`, "utf8");
}

// a tsconfig file, read as TypeScript reads it: comments anywhere (a trailing `// keep` included) and trailing commas
function json(text) {
    const { config, error } = ts.parseConfigFileTextToJson("tsconfig.json", text);
    if (error !== undefined) throw new Error(`a tsconfig file does not parse: ${ts.flattenDiagnosticMessageText(error.messageText, " ")}`);
    return config;
}

function coverage(pkg) {
    const script = pkg.scripts?.coverage ?? "";
    const out = {};
    for (const k of [ "lines", "branches", "functions", "statements" ]) {
        const m = script.match(new RegExp(`--${k}\\s+(\\d+(?:\\.\\d+)?)`));
        if (m) out[k] = Number(m[1]);
    }
    return out;
}

// the files of every config block that turns the determinism rule (no-restricted-properties) off
function exempt(config) {
    const blocks = config.matchAll(/files:\s*\[([^\]]*)\]\s*,\s*rules:\s*\{[^}]*["']no-restricted-properties["']\s*:\s*(?:["']off["']|0)/g);
    return [ ...blocks ].flatMap(m => [ ...m[1].matchAll(/["']([^"']+)["']/g) ].map(x => x[1]));
}

const problems = [];
const basePkgText = atBase("package.json");
if (basePkgText === null) {
    console.log(`ratchets: base ${base} not found, nothing to compare`);
    process.exit(0);
}

const [ was, now ] = [ JSON.parse(basePkgText), JSON.parse(current("package.json")) ];

// older revisions wrote the cap straight into the lint script
const cap = pkg => Number(pkg.config?.maxLintWarnings ?? pkg.scripts?.lint?.match(/--max-warnings\s+(\d+)/)?.[1]);
const capWas = cap(was), capNow = Number(now.config?.maxLintWarnings);
if (!Number.isFinite(capNow)) problems.push("package.json config.maxLintWarnings is missing");
else if (Number.isFinite(capWas) && capNow > capWas) problems.push(`lint warning cap went up: ${capWas} → ${capNow}`);

const covWas = coverage(was), covNow = coverage(now);
for (const [ k, v ] of Object.entries(covWas)) {
    if (!(k in covNow)) problems.push(`coverage threshold --${k} was removed (was ${v})`);
    else if (covNow[k] < v) problems.push(`coverage threshold --${k} went down: ${v} → ${covNow[k]}`);
}

// the strictness counts (scripts/audit-strictness.mjs, #297) are checked by the ratchets script itself
const audits = pkg => /audit-strictness\.mjs\s+--check/.test(pkg.scripts?.ratchets ?? "");
if (audits(was) && !audits(now)) problems.push("the strictness counts (audit-strictness.mjs --check) were taken out of the ratchets script");

// the typed lint problems held by ESLint's suppressions, and the counts in the tools' baseline (#299), may only fall
const suppressed = text => {
    const out = new Map();
    for (const [ file, rules ] of Object.entries(JSON.parse(text))) {
        for (const [ rule, { count } ] of Object.entries(rules)) out.set(`${file}: ${rule}`, count);
    }
    return out;
};
const supWasText = atBase("eslint-suppressions.json");
if (supWasText !== null) {
    let supNowText = null;
    try { supNowText = current("eslint-suppressions.json"); } catch { problems.push("eslint-suppressions.json was removed"); }
    if (supNowText !== null) {
        const was = suppressed(supWasText);
        for (const [ k, n ] of suppressed(supNowText)) {
            if (n > (was.get(k) ?? 0)) problems.push(`eslint-suppressions.json holds more for ${k}: ${was.get(k) ?? 0} → ${n}`);
        }
    }
}
const qualityWasText = atBase("quality-baseline.json");
if (qualityWasText !== null) {
    const qWas = JSON.parse(qualityWasText), qNow = JSON.parse(current("quality-baseline.json"));
    for (const [ flag, files ] of Object.entries(qNow.tsc ?? {})) {
        // a flag the base had already turned on is held by the compiler flag check below
        const was = qWas.tsc?.[flag];
        if (was === undefined) continue;
        for (const [ f, n ] of Object.entries(files)) {
            if (n > (was[f] ?? 0)) problems.push(`quality-baseline.json: ${flag} errors in ${f} went up: ${was[f] ?? 0} → ${n}`);
        }
    }
    // a flag leaves the baseline only by being turned on
    const tsNow = json(current("tsconfig.json")).compilerOptions ?? {};
    for (const flag of Object.keys(qWas.tsc ?? {})) {
        if (!(flag in (qNow.tsc ?? {})) && tsNow[flag] !== true) problems.push(`quality-baseline.json: ${flag} was dropped while tsconfig.json leaves it off`);
    }
    if ((qNow.cycles ?? 0) > (qWas.cycles ?? 0)) problems.push(`quality-baseline.json: import cycles went up: ${qWas.cycles} → ${qNow.cycles}`);
}
// audit:tools must still run the script, and the gates must still run it, with nothing after it that hides a failure
const runsAudit = pkg => /^node scripts\/audit-tools\.mjs$/.test(pkg.scripts?.["audit:tools"] ?? "");
// a gate is a plain chain: commands joined by `&&` only, so no `||`, `;`, `|`, `&` or line break (which the shell reads
// as `;`) can turn a failure into a pass
const chain = cmd => cmd.split("&&").map(c => c.trim());
// and no `#`, which would make the shell read the rest of the line, the audit included, as a comment (CodeRabbit on #314)
const plain = cmd => !/\|\||;|(^|[^&])&([^&]|$)|\||[\n\r]|#/.test(cmd);
// `npm run --silent audit:tools` (or `-s`) runs the same script, only quieter
const runsAuditStep = c => /^npm run (?:(?:--silent|-s) )?audit:tools$/.test(c);
// every step of a current gate is a program (npm, npx or node) followed by plain words: letters, digits and `:@./=,+-`,
// separated by single spaces. So no shell builtin (`exit 0`, `exec …`, `return`) can end the gate's shell with success
// before the audit runs, and no quote, `$( … )`, backtick, backslash, parenthesis or redirection can hide a step inside
// another one's arguments (CodeRabbit and the fresh reviewer on #314: `node -e 0 " && npm run audit:tools && "` split
// on `&&` looked like an audit step, but the shell never ran it)
const plainStep = c => /^(?:npm|npx|node)(?: [\w:@./=,+-]+)+$/.test(c);
const reachesAudit = steps => steps.every(plainStep) && steps.some(runsAuditStep);
// the base's gates are read loosely, and the current ones strictly, so that a base gate of any shape still holds its
// audit: at the base, a gate holds the audit when its text names `npm run audit:tools` (quiet or not) as a word, whatever
// surrounds it (a redirection, a variable prefix, another separator, a line break); now, the gate must be a plain chain
// of plain steps that reaches the audit
const namesAudit = cmd => /(?:^|[^\w:-])npm\s+run\s+(?:(?:--silent|-s)\s+)?audit:tools(?![\w:-])/.test(cmd);
const gatesWas = pkg => [ "gate:fast", "check" ].filter(k => namesAudit(pkg.scripts?.[k] ?? ""));
const gates = pkg => [ "gate:fast", "check" ].filter(k => plain(pkg.scripts?.[k] ?? "") && reachesAudit(chain(pkg.scripts?.[k] ?? "")));
if (runsAudit(was) && !runsAudit(now)) problems.push(`the audit:tools script no longer runs scripts/audit-tools.mjs as it did: "${now.scripts?.["audit:tools"] ?? ""}"`);
for (const k of gatesWas(was)) if (!gates(now).includes(k)) problems.push(`audit:tools was taken out of the ${k} script`);
const fullWasText = atBase("scripts/gate-full.mjs");
const fullRuns = text => /\[ 'audit:tools', npm, \[ 'run', '--silent', 'audit:tools' \] \]/.test(text);
if (fullWasText !== null && fullRuns(fullWasText) && !fullRuns(current("scripts/gate-full.mjs"))) problems.push("audit:tools was taken out of scripts/gate-full.mjs");

// the library's tsconfig.json, and each workspace package's (#319): a strict flag that was on stays on. A package's file
// extends the library's, so its flags are compared as they take effect: its own options over the library's, at the base
// and now. A package's file must extend the library's, or its inherited flags would be lost without a trace.
const LIBRARY_CONFIG = "../../tsconfig.json";
// the checks `strict` turns on, each of which a config may still turn off by name: spelled out so that `strict: true`
// with `strictNullChecks: false` counts as strictNullChecks turned off (TypeScript's documentation of `strict`)
const STRICT_FAMILY = [ "noImplicitAny", "strictNullChecks", "strictFunctionTypes", "strictBindCallApply", "strictPropertyInitialization",
    "strictBuiltinIteratorReturn", "noImplicitThis", "alwaysStrict", "useUnknownInCatchVariables" ];
// a strict flag: by its name's form, or one of the checks `strict` turns on (alwaysStrict has neither prefix)
const strictFlag = k => /^(strict|no[A-Z]|exactOptional|useUnknown|forceConsistent)/.test(k) || STRICT_FAMILY.includes(k);
const expand = opts => {
    const out = { ...opts };
    // a check left unset, or set to null (which TypeScript reads as unset), takes its value from `strict`
    if (opts.strict === true) for (const k of STRICT_FAMILY) if (opts[k] == null) out[k] = true;
    return out;
};
const effective = (text, rootText) => {
    const own = json(text);
    return expand({ ...(own.extends === LIBRARY_CONFIG && rootText !== null ? json(rootText).compilerOptions ?? {} : {}), ...(own.compilerOptions ?? {}) });
};
const packageConfigs = (() => {
    try {
        return execFileSync("git", [ "ls-tree", "--name-only", base, "packages/" ], { encoding: "utf8", stdio: [ "ignore", "pipe", "ignore" ] })
            .split("\n").filter(Boolean).map(d => `${d}/tsconfig.json`);
    } catch {
        return [];
    }
})();
const rootWasText = atBase("tsconfig.json"), rootNowText = current("tsconfig.json");
for (const file of [ "tsconfig.json", ...packageConfigs ]) {
    const wasText = atBase(file);
    if (wasText === null) continue;
    let nowText = null;
    try { nowText = current(file); } catch { problems.push(`${file} was removed`); continue; }
    const library = file === "tsconfig.json";
    if (!library && json(wasText).extends === LIBRARY_CONFIG && json(nowText).extends !== LIBRARY_CONFIG) {
        problems.push(`${file} no longer extends the library's tsconfig.json`);
    }
    const optWas = library ? expand(json(wasText).compilerOptions ?? {}) : effective(wasText, rootWasText);
    const optNow = library ? expand(json(nowText).compilerOptions ?? {}) : effective(nowText, rootNowText);
    for (const [ k, v ] of Object.entries(optWas)) {
        if (v === true && strictFlag(k) && optNow[k] !== true) {
            problems.push(library ? `compiler flag ${k} was turned off` : `compiler flag ${k} was turned off in ${file}`);
        }
    }
}

const lintWasText = atBase("eslint.config.js");
if (lintWasText !== null) {
    const before = new Set(exempt(lintWasText));
    for (const f of exempt(current("eslint.config.js"))) {
        if (!before.has(f)) problems.push(`${f} was added to the determinism exemptions`);
    }
}

// the files outside the drawing adapter that may import three.js (#195): the apps not yet moved may only shrink, and a
// file newly allowed needs its reason in docs/packages.md. A base without the list compares nothing (the first PR adds it).
const THREE_LIST = "scripts/three-imports.json";
const threeWasText = atBase(THREE_LIST);
if (threeWasText !== null) {
    let threeNowText = null;
    try { threeNowText = current(THREE_LIST); } catch { problems.push(`the list of files that may import three.js (${THREE_LIST}) was removed`); }
    if (threeNowText !== null) {
        const tWas = JSON.parse(threeWasText), tNow = JSON.parse(threeNowText);
        let docs = "";
        try { docs = current("docs/packages.md"); } catch { /* no docs: every new allowed file is refused below */ }
        for (const f of Object.keys(tNow.notYetMoved ?? {})) {
            if (!(f in (tWas.notYetMoved ?? {}))) problems.push(`${f} was added to the apps not yet moved to the drawing adapter (${THREE_LIST}): the list may only shrink`);
        }
        for (const f of Object.keys(tNow.allowed ?? {})) {
            // named as code, in backticks, so that a longer path that contains it (editor/main.tsx for editor/main.ts) is no note
            if (!(f in (tWas.allowed ?? {})) && !docs.includes(`\`${f}\``)) problems.push(`${f} was allowed to import three.js with no note in docs/packages.md`);
        }
    }
}

// the functions that still decide with a mesh (#570, scripts/check-mesh-decisions.mjs): the list may only shrink, and
// nobody adds a file to it (AGENTS.md, Ratchets). A base without the folder compares nothing (the first PR adds it).
const MESH_LIST = "scripts/mesh-decisions/";
// at the base, from git; now, from the working tree (an untracked file counts: the gate runs before a commit too)
const meshFiles = rev => {
    if (rev === null) {
        const out = [];
        const walk = d => {
            if (!existsSync(d)) return;
            for (const e of readdirSync(d, { withFileTypes: true })) {
                const p = d + "/" + e.name;
                if (e.isDirectory()) walk(p);
                else if (e.name.endsWith(".txt")) out.push(p);
            }
        };
        walk(MESH_LIST.replace(/\/$/, ""));
        return out;
    }
    try {
        return execFileSync("git", [ "ls-tree", "-r", "--name-only", rev, "--", MESH_LIST ], { encoding: "utf8", stdio: [ "ignore", "pipe", "ignore" ] })
            .split("\n").filter(f => f.endsWith(".txt"));
    } catch {
        return [];
    }
};
// the folder's README.md keeps it in git once its last entry is gone, so an empty list is still held
const meshAtBase = (() => {
    try { return execFileSync("git", [ "ls-tree", "--name-only", base, "--", MESH_LIST ], { encoding: "utf8", stdio: [ "ignore", "pipe", "ignore" ] }).trim() !== ""; }
    catch { return false; }
})();
const meshWas = new Set(meshFiles(base));
if (meshAtBase) {
    for (const f of meshFiles(null)) if (!meshWas.has(f)) problems.push(`${f} was added to the functions that decide with a mesh: the list may only shrink; decide on the exact geometry instead`);
}

if (problems.length) {
    console.error(`ratchets: gates loosened relative to ${base}:\n` + problems.map(p => `  - ${p}`).join("\n"));
    console.error("Fix the code instead, or loosen the gate in its own pull request with a reason (AGENTS.md).");
    process.exit(1);
}
console.log(`ratchets: no gate loosened relative to ${base}`);
