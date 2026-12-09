// The data of a pull request's check page (#278), computed from a built dist/ so that no number is typed by hand.
//
//   node scripts/check-page/data.mjs --out data.json [--before <root>] [--root <root>] doc.graph.json[:out1,out2] ...
//
// For each graph document (all its outputs, or the ones named after a colon) it evaluates the output with
// `new Graph().evaluate()` on <root>/dist (the current checkout by default) and records the volume, closedness and
// genus (`checkClosedManifold`), the face names, the kernel's verdict and the view mesh. With `--before <root>` it
// evaluates the same documents on that root's dist/ too (a build of main) and marks what changed.
//
// It refuses to run on a dirty tree or on a dist/ older than the sources, so the page always describes a commit.
// See docs/check-pages.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Vertices of the view mesh are rounded to this step (mm): enough to draw, and it keeps the page small. */
const MESH_STEP = 1e-3;

const round = x => Math.round(x / MESH_STEP) * MESH_STEP;

/**
 * Why a root cannot be measured, or null when it can.
 * @param {{ dirty: string[], distTime: number | null, sourceTime: number, label?: string }} s
 *   dirty: the lines of `git status --porcelain`; distTime: the mtime of dist/index.js (null when missing);
 *   sourceTime: the newest mtime of the sources the build reads.
 */
export function refusal({ dirty, distTime, sourceTime, label = 'the tree' }) {
	if (dirty.length > 0) return `${label} has uncommitted changes (${dirty.length}): commit them, so the page describes a commit`;
	if (distTime === null) return `${label} has no build: run npm run build`;
	if (distTime < sourceTime) return `${label}'s dist/ is older than its sources: run npm run build`;
	return null;
}

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

function newest(dir) {
	let t = 0;
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
	}
	return t;
}

/** The state of a root that `refusal` judges. */
export function stateOf(root) {
	const dist = path.join(root, 'dist', 'index.js');
	return {
		dirty: git(root, 'status', '--porcelain').split('\n').filter(Boolean),
		distTime: existsSync(dist) ? statSync(dist).mtimeMs : null,
		sourceTime: Math.max(newest(path.join(root, 'src')), statSync(path.join(root, 'tsconfig.json')).mtimeMs),
	};
}

/** The commit a root is on: its full hash, short hash, branch and commit date. */
export function commitOf(root) {
	return {
		sha: git(root, 'rev-parse', 'HEAD'),
		short: git(root, 'rev-parse', '--short', 'HEAD'),
		branch: git(root, 'rev-parse', '--abbrev-ref', 'HEAD'),
		date: git(root, 'log', '-1', '--format=%cI'),
	};
}

/** Loads the library built in <root>/dist. */
export async function load(root) {
	return import(pathToFileURL(path.join(root, 'dist', 'index.js')).href);
}

/**
 * Evaluates one output of a document and measures it. A refused document gives `{ error }`.
 * @param lib the built library (`load(root)`)
 * @param {boolean} withMesh whether to record the view mesh
 */
export function measure(lib, doc, output, withMesh) {
	let g, r;
	try {
		g = new lib.Graph();
		r = g.evaluate(doc, { output });
	} catch (e) {
		return { error: String(e && e.message || e) };
	}
	const faces = [ ...new Set(r.faceNames) ];
	const m = { volume: null, closed: null, genus: null, faces, verdict: r.verdict ? r.verdict.kind : null };
	if (r.result && r.result.report) m.volume = r.result.report.volume;
	if (r.result && r.result.mesh) {
		const c = r.result.mesh.checkClosedManifold();
		m.closed = c.closedManifold;
		m.genus = c.genus;
	}
	if (withMesh && r.result && r.result.mesh) {
		const v = g.exportMesh(r, 'view'), at = new Map(faces.map((n, i) => [ n, i ]));
		m.mesh = {
			v: v.mesh.vertices.flatMap(p => [ round(p[0]), round(p[1]), round(p[2]) ]),
			t: v.mesh.triangles.flatMap(t => [ t[0], t[1], t[2] ]),
			f: v.faceNames.map(n => at.get(n) ?? 0),
		};
	}
	return m;
}

const FIELDS = [ 'error', 'volume', 'closed', 'genus', 'faces', 'verdict' ];

/** The fields of a measure that differ between before and after (exact comparison: the kernel is deterministic). */
export function changes(before, after) {
	return FIELDS.filter(k => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
}

/**
 * Measures documents on a library, and on a second library for "before" when one is given.
 * @param {{ file: string, doc: object, outputs?: string[] }[]} docs
 */
export function collect(lib, docs, beforeLib = null) {
	return docs.map(({ file, doc, outputs }) => ({
		file,
		name: doc.meta && doc.meta.name || file,
		outputs: (outputs && outputs.length ? outputs : Object.keys(doc.outputs || {})).map(out => {
			const after = measure(lib, doc, out, true);
			if (beforeLib === null) return { out, after, before: null, changed: [] };
			const changed = changes(measure(beforeLib, doc, out, false), after);
			// the before mesh is drawn only when something changed
			const before = measure(beforeLib, doc, out, changed.length > 0);
			return { out, after, before, changed };
		}),
	}));
}

/** Parses `path[:out1,out2]`. */
export function parseDocArg(arg) {
	const i = arg.lastIndexOf(':');
	if (i > 0 && !arg.slice(i + 1).includes('/')) return { path: arg.slice(0, i), outputs: arg.slice(i + 1).split(',').filter(Boolean) };
	return { path: arg, outputs: [] };
}

/** Runs the whole measurement from command-line arguments, refusing a dirty tree or a stale build. */
export async function run(argv) {
	const opt = { root: process.cwd(), before: null, out: null, docs: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--root' || a === '--before' || a === '--out') opt[a.slice(2)] = argv[++i];
		else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
		else opt.docs.push(a);
	}
	if (opt.docs.length === 0) throw new Error('name at least one graph document');
	opt.root = path.resolve(opt.root);
	const roots = [ [ opt.root, 'the tree' ] ];
	if (opt.before) roots.push([ path.resolve(opt.before), 'the before tree' ]);
	for (const [ root, label ] of roots) {
		const why = refusal({ ...stateOf(root), label });
		if (why !== null) throw new Error(`refused: ${why} (${root})`);
	}
	const docs = opt.docs.map(parseDocArg).map(d => ({
		file: path.relative(opt.root, path.resolve(opt.root, d.path)),
		doc: JSON.parse(readFileSync(path.resolve(opt.root, d.path), 'utf8')),
		outputs: d.outputs,
	}));
	const lib = await load(opt.root), beforeLib = opt.before ? await load(path.resolve(opt.before)) : null;
	const data = {
		commit: commitOf(opt.root),
		before: opt.before ? commitOf(path.resolve(opt.before)) : null,
		docs: collect(lib, docs, beforeLib),
	};
	return { data, out: opt.out };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		const { data, out } = await run(process.argv.slice(2));
		const text = JSON.stringify(data);
		if (out) writeFileSync(out, text); else process.stdout.write(text + '\n');
		const n = data.docs.flatMap(d => d.outputs), c = n.filter(o => o.changed.length > 0).length;
		console.error(`check-page data: ${n.length} outputs at ${data.commit.short}` + (data.before ? `, ${c} changed against ${data.before.short}` : ''));
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
