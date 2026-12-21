// Which spec files a change under src/ or editor/ can reach (#567), for the everyday gate (scripts/gate-fast.mjs).
//
// src/: the library's specs load `dist/index.js` and use its exported names. So a changed module src/**/X.ts reaches a
// spec when the spec (or a helper file it requires) writes, as a word, a name that X or one of the modules importing X,
// directly or through others, declares or re-exports. The import graph is read from the sources with TypeScript's own
// parser (`ts.preProcessFile` for the imports, the syntax tree for the exported names), so nothing is retyped by hand.
// A spec that loads `dist/<path>.js` reaches src/<path>.ts the same way.
//
// The safe side: a spec whose reach cannot be decided reaches every module, so it runs for any change under src/. That
// is a spec (or a helper it requires) that
//   - requires or imports a path that is not a literal, or loads code another way (child_process, worker_threads, vm,
//     esbuild): its code is not all on the page;
//   - names the package itself ("nurbs-ts", "@nurbs-ts/…": the packages' kernel is src/), or writes 'src', 'dist' or
//     'build' as a path or a path segment;
//   - uses the library object other than by `lib.Name`: `lib[…]`, `lib.ns[…]`, `Object.keys(lib)`, or passes `lib`
//     itself along, where a name could be built at run time.
// Text is searched, not code: a name in a comment selects a spec. That runs a spec too many, never one too few.
//
// editor/: a spec reaches an editor file when it bundles it. The specs that name editor files as entry points
// ('editor/x.ts' or path.join(…, 'editor', 'x.ts')) are bundled here with esbuild's metafile, which lists every input of
// a bundle; a spec then reaches every input of its entries. A spec that names the editor (the word `editor` in a
// string) without a file found this way reaches every editor file. A changed editor file in no spec's bundle (for
// example editor/dev.mjs) is not decided here: the gate runs every spec for it.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { builtinModules, createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
// TypeScript's parser (9 MB of code to load) is taken only by the question that needs it, the import graph of src/ (#668)
let typescript = null;

const posix = p => p.split(path.sep).join('/');

// Each file is read once per process, and the files the gate surely reads are read first, many at a time (#668). The
// gate reads each spec, each helper it requires and each module of src/ for several questions (the specs' text, the
// packages src/ names, the import graph, each spec's reach), and a helper such as test/support/*.cjs is visited again for
// every spec that requires it. On a machine whose virus scanner checks a file when it is opened, each open waits on the
// scanner: 5 ms on a quiet machine, 100 to 250 ms under the gate's own load, when the scanner has forgotten the file
// already. One after another, the 300 files of a selection then took about a minute; 16 at a time, a few seconds. The
// files do not change during a run, so the text read first is the text, and the choice is the same.
const texts = new Map();
/** The text of a file (utf8), read from disk the first time this process asks for it. */
export function readText(file) {
	const key = path.resolve(file);
	let text = texts.get(key);
	if (text === undefined) { text = readFileSync(file, 'utf8'); texts.set(key, text); }
	return text;
}
/**
 * Reads files into readText's store, `at` at a time, so that their waits overlap. Only a speed-up: a file that cannot be
 * read is left out, and readText then reads it, or fails on it, as it would have. libuv opens files on its thread pool, 4
 * threads unless UV_THREADPOOL_SIZE says more before the first one is used (scripts/gate-fast.mjs sets it).
 */
export async function prefetch(files, at = 16) {
	const keys = [ ...new Set(files.map(f => path.resolve(f))) ].filter(k => !texts.has(k));
	let next = 0;
	const one = async () => {
		while (next < keys.length) {
			const key = keys[next++];
			try { const text = await readFile(key, 'utf8'); if (!texts.has(key)) texts.set(key, text); }
			catch { /* left to readText */ }
		}
	};
	await Promise.all(Array.from({ length : at }, one));
}
const TS_EXT = [ '.ts', '.tsx', '/index.ts', '/index.tsx' ];

/** The .ts file a relative import names (`./x.js` → `./x.ts`), or null when there is none. */
function resolveTs(from, spec) {
	if (!spec.startsWith('.')) return null;
	const raw = path.join(path.dirname(from), spec);
	const bare = raw.replace(/\.(m|c)?js$/, '');
	for (const c of [ raw, ...TS_EXT.map(e => bare + e) ]) if (/\.tsx?$/.test(c) && existsSync(c)) return posix(c);
	return null;
}

/**
 * The library's modules: for each src/ file, the files it imports, and the names it gives to the outside (declared with
 * `export`, or re-exported from another module, by their exported name).
 * @returns {{ imports : Map<string, Set<string>>, names : Map<string, Set<string>> }} imports by file, and for each
 *   exported name the files that give it (a re-export counts for the file it re-exports from)
 */
export function libraryGraph(root = 'src') {
	const ts = (typescript ??= require('typescript'));
	const files = existsSync(root) ? readdirSync(root, { recursive : true }).map(f => posix(path.join(root, f))).filter(f => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')) : [];
	const imports = new Map();
	const names = new Map();
	const packaged = [];
	const give = (name, file) => { if (!names.has(name)) names.set(name, new Set()); names.get(name).add(file); };
	for (const f of files) {
		const text = readText(f);
		const pre = ts.preProcessFile(text, true, true);
		imports.set(f, new Set(pre.importedFiles.map(i => resolveTs(f, i.fileName)).filter(x => x !== null)));
		// a workspace package imported by src/ ("nurbs-ts/sketch") loads library modules by their dist/ path: those are
		// edges too, added once every file is known
		for (const i of pre.importedFiles) {
			const p = /^(?:@nurbs-ts|nurbs-ts)\/([\w.-]+)/.exec(i.fileName);
			if (p !== null) packaged.push([ f, p[1] ]);
		}
		const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
		// the names this file imports, and from which file: `export { A as B }` of an imported A gives B for A's file
		const imported = new Map();
		for (const s of sf.statements) {
			if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
			const from = resolveTs(f, s.moduleSpecifier.text);
			const c = s.importClause;
			if (from === null || c === undefined) continue;
			if (c.name) imported.set(c.name.text, from);
			if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) imported.set(e.name.text, from);
			if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) imported.set(c.namedBindings.name.text, from);
		}
		const bindings = n => ts.isIdentifier(n) ? [ n.text ] : n.elements.flatMap(e => ts.isOmittedExpression(e) ? [] : bindings(e.name));
		for (const s of sf.statements) {
			const exported = ts.canHaveModifiers(s) && (ts.getModifiers(s) ?? []).some(m => m.kind === ts.SyntaxKind.ExportKeyword);
			if (exported && ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) {
				// a namespace object (`export const geom = { Arc, Circle : Circle2 }`) holds other modules' names: a spec
				// reaches a member by writing its key (`lib.geom.Arc`), so the keys count, for the file that gives each value
				const o = d.initializer !== undefined && ts.isObjectLiteralExpression(d.initializer) ? d.initializer : null;
				const members = o?.properties.every(p => ts.isShorthandPropertyAssignment(p) || (ts.isPropertyAssignment(p) && ts.isIdentifier(p.initializer) && !ts.isComputedPropertyName(p.name))) ? o.properties : null;
				if (members !== null && members !== undefined) for (const p of members) {
					const value = ts.isShorthandPropertyAssignment(p) ? p.name.text : p.initializer.text;
					give(p.name.getText(sf), imported.get(value) ?? f);
				}
				else for (const n of bindings(d.name)) give(n, f);
			}
			else if (exported && s.name !== undefined && ts.isIdentifier(s.name)) give(s.name.text, f);
			else if (ts.isExportDeclaration(s)) {
				const from = s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? resolveTs(f, s.moduleSpecifier.text) : null;
				const clause = s.exportClause;
				if (clause && ts.isNamedExports(clause)) for (const e of clause.elements) {
					const local = (e.propertyName ?? e.name).text;
					give(e.name.text, from ?? imported.get(local) ?? f);
				}
				else if (clause && ts.isNamespaceExport(clause)) give(clause.name.text, from ?? f);
			}
		}
	}
	for (const [ f, p ] of packaged) {
		const kernel = packageKernel(p);
		// a package that names the library another way may load any module
		for (const k of kernel ?? files) if (imports.has(k)) imports.get(f).add(k);
	}
	return { imports, names };
}

/** `file` and every library file that imports it, directly or through others. */
export function importers(graph, file) {
	const out = new Set([ file ]);
	for (let grew = true; grew;) {
		grew = false;
		for (const [ f, deps ] of graph.imports) if (!out.has(f) && [ ...deps ].some(d => out.has(d))) { out.add(f); grew = true; }
	}
	return out;
}

/**
 * The src/ files a workspace package's sources load by their dist/ path (`../../../dist/eval/Divide.js`), with those of
 * the workspace packages it names, or null when it names the library another way (a bare "nurbs-ts" import).
 */
function packageKernel(name, seen = new Set()) {
	if (seen.has(name)) return new Set();
	seen.add(name);
	const dir = path.join('packages', name);
	const src = path.join(dir, 'src');
	if (!existsSync(src)) return null;
	const out = new Set();
	for (const f of readdirSync(src, { recursive : true }).map(f => path.join(src, f)).filter(f => /\.(tsx?|m?js|cjs)$/.test(f))) {
		const text = readText(f);
		for (const m of text.matchAll(/(['"`])([^'"`\n]*)\1/g)) {
			const t = m[2];
			const d = /(?:^|\/)dist\/(.+)\.js$/.exec(t);
			if (d !== null && t.startsWith('.')) out.add(`src/${d[1]}.ts`);
			else if (/^nurbs-ts(\/|$)/.test(t)) return null;
			else if (/^@nurbs-ts\/[\w.-]+$/.test(t)) {
				const inner = packageKernel(t.slice('@nurbs-ts/'.length), seen);
				if (inner === null) return null;
				for (const k of inner) out.add(k);
			}
		}
	}
	return out;
}

const BUILTIN = new Set(builtinModules.flatMap(m => [ m, 'node:' + m ]));
// a string literal: its quote and its text (no template with a substitution: that is not a literal)
const STRINGS = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const LOADERS = /\b(?:require|import)\s*\(\s*([^)]*?)\s*\)/g;
const LITERAL = /^(['"`])((?:\\.|(?!\1)[^\\\n$])*)\1$/;

/**
 * What one spec file can reach, with the helper files it requires.
 * @returns {{ every : string | null, words : Set<string>, direct : Set<string>, editor : Set<string> | 'all' | null }}
 *   `every`: why its reach under src/ cannot be decided (null when it can); `words`: the words its files write;
 *   `direct`: the src/ files it loads by their dist/ path; `editor`: the editor files it names as entry points, 'all'
 *   when it names the editor without one, null when it does not name it
 */
export function specReach(spec) {
	const out = { every : null, words : new Set(), direct : new Set(), editor : null };
	const undecided = (file, why) => { if (out.every === null) out.every = `${posix(file)}: ${why}`; };
	const seen = new Set();
	const visit = file => {
		if (seen.has(file)) return;
		seen.add(file);
		const text = readText(file);
		for (const w of text.match(/[A-Za-z_$][\w$]*/g) ?? []) out.words.add(w);
		const libs = [];
		for (const m of text.matchAll(LOADERS)) {
			const lit = LITERAL.exec(m[1]);
			// code this file loads without naming it here may reach any file: of src/, and of editor/ too (a script run by
			// child_process, such as the check page's, bundles editor modules). esbuild bundles the entries the spec names,
			// which the editor search below reads (viewer/ and playground/ import nothing of editor/)
			if (lit === null) { undecided(file, `loads a path that is not a literal: ${m[0].slice(0, 60)}`); out.editor = 'all'; continue; }
			const target = lit[2];
			if (/^(node:)?(child_process|worker_threads|vm)$/.test(target) || target === 'esbuild') { undecided(file, `loads code another way ('${target}')`); if (target !== 'esbuild') out.editor = 'all'; continue; }
			const pkg = /^@nurbs-ts\/([\w.-]+)$/.exec(target);
			const kernel = pkg !== null ? packageKernel(pkg[1]) : null;
			if (kernel !== null) { for (const k of kernel) out.direct.add(k); continue; }
			if (/^(@nurbs-ts\/|nurbs-ts(\/|$))/.test(target)) { undecided(file, `loads the package '${target}'`); continue; }
			if (BUILTIN.has(target) || !target.startsWith('.')) continue; // a third-party package: it does not reach src/
			const abs = path.join(path.dirname(file), target);
			const rel = posix(path.relative('.', abs));
			const d = /^dist\/(.*)\.js$/.exec(rel);
			if (rel === 'dist/index.js') {
				// only `var lib = require(…)` (or `….default`, the namespaces' object) or `var { A, B } = require(…)`, ended
				// there, is read: the result indexed, called
				// on, assigned later, awaited or returned could reach a name built at run time
				const before = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*|\{[^}]*\})\s*=\s*$/.exec(text.slice(0, m.index));
				const after = /^(\.default)?\s*(;|,|\n|$)/.test(text.slice(m.index + m[0].length));
				if (before === null || !after || !m[0].startsWith('require')) undecided(file, `loads the library other than by \`var lib = require(…)\``);
				else if (!before[1].startsWith('{')) libs.push(before[1]);
			}
			else if (d !== null) out.direct.add(`src/${d[1]}.ts`);
			else if (/\.json$/.test(rel)) continue;
			else if (/\.(c|m)?js$/.test(rel) && existsSync(abs)) visit(abs);
			else undecided(file, `loads '${target}'`);
		}
		// the library object used other than by `lib.Name`: indexed, listed, or passed along
		for (const lib of libs) {
			const uses = [ ...text.matchAll(new RegExp('\\b' + lib.replace(/\$/g, '\\$') + '\\b(?!\\s*=\\s*require)(\\s*\\??\\.\\s*[A-Za-z_$][\\w$]*)*(\\s*\\S)?', 'g')) ];
			// `lib.Name[…]` indexes a value whose name is written; `lib[…]` and `lib.ns[…]` may build a name
			const bad = uses.find(u => u[1] === undefined || (/\[$/.test(u[2] ?? '') && (u[0].match(/\./g) ?? []).length <= 1));
			if (bad !== undefined) undecided(file, `uses the library object '${lib}' by more than a name: ${bad[0].trim().slice(0, 40)}`);
		}
		// the loaders' own literals were judged above
		const loaded = new Set([ ...text.matchAll(LOADERS) ].map(m => LITERAL.exec(m[1])?.[2]));
		for (const s of text.matchAll(STRINGS)) {
			const str = s[2];
			if (loaded.has(str)) continue;
			if (/(^|\/)(src|dist|build)(\/|$)/.test(str)) undecided(file, `names the path '${str.slice(0, 60)}'`);
		}
		// the editor files it names: 'editor/x.ts', or path.join(…, 'editor', 'controls', 'x.ts'); any other mention of
		// the editor in a string (a folder, a file that is not there, the app's name) reaches every editor file
		for (const s of text.matchAll(STRINGS)) {
			if (!/(^|\/)editor(\/|$)/.test(s[2])) continue;
			let name = s[2].replace(/^.*?(^|\/)(editor(\/|$))/, '$2');
			if (name === 'editor') {
				const rest = /^(\s*,\s*(['"])([^'"\n]+)\2)+/.exec(text.slice(s.index + s[0].length));
				if (rest !== null) name = [ 'editor', ...[ ...rest[0].matchAll(/(['"])([^'"\n]+)\1/g) ].map(m => m[2]) ].join('/');
			}
			const known = existsSync(name) && statSync(name).isFile();
			if (out.editor === 'all') break;
			if (!known) out.editor = 'all';
			else if (out.editor !== 'all') (out.editor ??= new Set()).add(name);
		}
	};
	visit(spec);
	return out;
}

const BUNDLED = /\.(ts|tsx|js|jsx)$/;

/**
 * The files of editor/ that an entry named by a spec brings in: every input of its esbuild bundle (the metafile), the
 * file alone when it is data (HTML, JSON, a picture), or null when it is a script that builds or serves the editor
 * (editor/build.mjs, editor/dev.mjs): that spec reaches every editor file. A bundle that fails is null too.
 */
export function editorInputs(entry) {
	if (!BUNDLED.test(entry)) return /\.(mjs|cjs)$/.test(entry) ? null : new Set([ entry ]);
	try {
		const esbuild = require('esbuild');
		const { PACKAGE_ALIAS } = require('./bundle-alias.cjs');
		const r = esbuild.buildSync({ entryPoints : [ entry ], bundle : true, write : false, metafile : true, logLevel : 'silent',
			format : 'esm', platform : 'browser', alias : PACKAGE_ALIAS, loader : { '.png' : 'empty', '.css' : 'empty', '.svg' : 'empty' } });
		return new Set(Object.keys(r.metafile.inputs).map(posix).filter(f => f.startsWith('editor/')));
	}
	catch {
		return null;
	}
}
