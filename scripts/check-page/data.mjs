// The data of a pull request's check page (#278), computed from a built dist/ so that no number is typed by hand.
//
//   node scripts/check-page/data.mjs --out data.json [--before <root>] [--root <root>] [--gate-log <file>] doc.graph.json[:out1,out2] ...
//
// For each graph document (all its outputs, or the ones named after a colon) it evaluates the output with
// `new Graph().evaluate()` on <root>/dist (the current checkout by default) and records the volume, closedness and
// genus (`checkClosedManifold`), the face names, the kernel's verdict, the view mesh and its shape (a hash and a
// bounding box). With `--before <root>` it evaluates the same documents on that root's dist/ too (a build of main) and
// marks what changed. With `--gate-log <file>` it reads the test counts from a gate's log.
//
// `--scene-file <doc.graph.json>` adds the document's scene as a .glb and as a .gltf plus
// .bin, for the page to offer and to draw in its stand-alone glTF viewer.
//
// It refuses to run on a dirty tree or on a dist/ older than the sources, so the page always describes a commit.
// See docs/check-pages.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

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

/**
 * The environment without git's repository variables. A git hook (pre-push runs the gate) sets GIT_DIR and others,
 * which would make `git -C <root>` read the hook's repository instead of <root>.
 */
export function gitEnv(env = process.env) {
	return Object.fromEntries(Object.entries(env).filter(([ k ]) => !k.startsWith('GIT_')));
}

const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', env: gitEnv() }).trim();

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
 * Besides the numbers it records the view mesh's shape: `shape`, a SHA-256 of the rounded vertices and the
 * triangles, and `box`, the rounded bounding box `[minX, minY, minZ, maxX, maxY, maxZ]`, so that a part that moved
 * or was mirrored is seen as changed even when its volume and face names are not; and `boundaries`, a SHA-256 of
 * each triangle's face, so that a face boundary that moves over an unchanged mesh is seen too.
 * @param lib the built library (`load(root)`)
 * @param {boolean} withMesh whether to keep the view mesh itself (to draw it)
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
	const m = { volume: null, closed: null, genus: null, faces, verdict: r.verdict ? r.verdict.kind : null, shape: null, box: null };
	if (r.result && r.result.report) m.volume = r.result.report.volume;
	if (r.result && r.result.mesh) {
		const c = r.result.mesh.checkClosedManifold();
		m.closed = c.closedManifold;
		m.genus = c.genus;
		const v = g.exportMesh(r, 'view'), at = new Map(faces.map((n, i) => [ n, i ]));
		const mesh = {
			v: v.mesh.vertices.flatMap(p => [ round(p[0]), round(p[1]), round(p[2]) ]),
			t: v.mesh.triangles.flatMap(t => [ t[0], t[1], t[2] ]),
			f: v.faceNames.map(n => at.get(n) ?? 0),
		};
		m.shape = shapeHash(mesh);
		m.box = boxOf(mesh.v);
		m.boundaries = faceHash(mesh, faces);
		if (withMesh) m.mesh = mesh;
	}
	return m;
}

/** A SHA-256 of a rounded mesh: its vertices written to the rounding step, then its triangles. */
export function shapeHash(mesh) {
	const h = createHash('sha256');
	h.update(mesh.v.map(x => x.toFixed(3)).join(' '));
	h.update('|');
	h.update(mesh.t.join(' '));
	return h.digest('hex');
}

/**
 * A SHA-256 of which face each triangle belongs to, by name. The shape hash leaves it out, so that a face boundary
 * that moves over the same mesh (triangles passing to the neighbouring face, as a fillet bug would do) is named on
 * its own, as "boundaries".
 */
export function faceHash(mesh, faces) {
	const h = createHash('sha256');
	h.update(mesh.f.join(' '));
	if (faces) h.update('|' + faces.join('\n'));
	return h.digest('hex');
}

function boxOf(v) {
	const b = [ Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity ];
	for (let i = 0; i < v.length; i++) {
		b[i % 3] = Math.min(b[i % 3], v[i]);
		b[3 + i % 3] = Math.max(b[3 + i % 3], v[i]);
	}
	return v.length ? b.map(round) : null;
}

/**
 * Two volumes count as the same when they differ by at most this fraction of the larger one. It measures the
 * round-off of the volume sum over the mesh's triangles, far below any change a person could see: for a 1000 mm³
 * part it is 1e-6 mm³. A smaller difference is still shown, but not highlighted.
 */
export const VOLUME_RTOL = 1e-9;

/** Whether two volumes differ beyond VOLUME_RTOL. */
export function volumeChanged(a, b) {
	if (a === null || b === null || a === undefined || b === undefined) return a !== b;
	return Math.abs(a - b) > VOLUME_RTOL * Math.max(Math.abs(a), Math.abs(b));
}

const FIELDS = [ 'error', 'closed', 'genus', 'faces', 'verdict', 'shape', 'box', 'boundaries' ];

/**
 * The fields of a measure that differ between before and after: `volume` beyond VOLUME_RTOL, `shape` when the
 * rounded view mesh differs, `position` when its bounding box moved, `boundaries` when triangles changed face, and
 * the others exactly.
 */
export function changes(before, after) {
	const out = [];
	if (volumeChanged(before.volume ?? null, after.volume ?? null)) out.push('volume');
	for (const k of FIELDS) {
		if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out.push(k === 'box' ? 'position' : k);
	}
	return out;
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
			if (beforeLib === null) return { out, after, before: null, changed: [], volumeDiff: null };
			const before = measure(beforeLib, doc, out, false);
			const changed = changes(before, after);
			// the before mesh is drawn only when something changed
			if (changed.length > 0 && before.error === undefined) before.mesh = measure(beforeLib, doc, out, true).mesh;
			const volumeDiff = typeof before.volume === 'number' && typeof after.volume === 'number' ? after.volume - before.volume : null;
			return { out, after, before, changed, volumeDiff };
		}),
	}));
}

/** The test counts of a gate log: the sum of mocha's "N passing", "N failing" and "N pending" lines. */
export function parseGateLog(text) {
	const sum = re => [ ...text.matchAll(re) ].reduce((s, m) => s + Number(m[1]), 0);
	const runs = [ ...text.matchAll(/^\s*(\d+) passing\b/gm) ].length;
	if (runs === 0) throw new Error('the gate log has no "N passing" line');
	return { passing: sum(/^\s*(\d+) passing\b/gm), failing: sum(/^\s*(\d+) failing\b/gm), pending: sum(/^\s*(\d+) pending\b/gm), runs };
}

/** Parses `path[:out1,out2]`. */
export function parseDocArg(arg) {
	const i = arg.lastIndexOf(':');
	if (i > 0 && !arg.slice(i + 1).includes('/')) return { path: arg.slice(0, i), outputs: arg.slice(i + 1).split(',').filter(Boolean) };
	return { path: arg, outputs: [] };
}

/** A document's path relative to the root, refusing one outside it. */
export function inside(root, p) {
	const rel = path.relative(root, path.resolve(root, p));
	if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`refused: ${p} is outside the repository (${root})`);
	return rel;
}

// ---------------------------------------------------------------- scenes (#194)

/**
 * A document's scene as files, for the page to offer: the view part of every output (after the analysis mesh, the
 * engine's order), merged, written as a .glb and as a .gltf plus .bin. `glb` and `bin` are base64, `gltf` is text.
 * @param lib the built library
 * @param doc the document
 * @param {string} file the document's path, whose name (without `.graph.json`) names the files
 */
export function sceneFileOf(lib, doc, file) {
	const name = path.basename(file).replace(/\.graph\.json$/, ''), graph = new lib.Graph(), scenes = [];
	for (const out of Object.keys(doc.outputs || {})) {
		let r;
		try { r = graph.evaluate(doc, { output: out }); } catch { continue; }
		lib.Meshes.analysis(r);
		const view = lib.Meshes.view(graph, r);
		if (view !== null) scenes.push(lib.Parts.of(out, r, view).scene);
	}
	if (scenes.length === 0) throw new Error(`${file} has no output with a view mesh: there is no scene to show`);
	const scene = lib.Scenes.merge(scenes), gl = lib.Scenes.toGltf(scene, `${name}.bin`);
	return { name, glb: Buffer.from(lib.Scenes.toGlb(scene)).toString('base64'), gltf: gl.json, bin: Buffer.from(gl.bin).toString('base64') };
}

/**
 * Runs the whole measurement from command-line arguments, refusing a dirty tree, a stale build or a document
 * outside the repository.
 */
export async function run(argv) {
	const opt = { root: process.cwd(), before: null, out: null, 'gate-log': null, 'scene-file': null, docs: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--root' || a === '--before' || a === '--out' || a === '--gate-log' || a === '--scene-file') opt[a.slice(2)] = argv[++i];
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
	const docs = opt.docs.map(parseDocArg).map(d => {
		const file = inside(opt.root, d.path);
		return { file, doc: JSON.parse(readFileSync(path.join(opt.root, file), 'utf8')), outputs: d.outputs };
	});
	const lib = await load(opt.root), beforeLib = opt.before ? await load(path.resolve(opt.before)) : null;
	const commit = commitOf(opt.root), before = opt.before ? commitOf(path.resolve(opt.before)) : null;
	const sceneFile = opt['scene-file'] ? inside(opt.root, opt['scene-file']) : null;
	const data = {
		commit,
		before,
		// a before build of the same commit compares nothing: the page warns
		sameCommit: before !== null && before.sha === commit.sha,
		gate: opt['gate-log'] ? { ...parseGateLog(readFileSync(opt['gate-log'], 'utf8')), log: path.basename(opt['gate-log']) } : null,
		docs: collect(lib, docs, beforeLib),
	};
	if (sceneFile !== null) data.sceneFile = sceneFileOf(lib, JSON.parse(readFileSync(path.join(opt.root, sceneFile), 'utf8')), sceneFile);
	return { data, out: opt.out };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		const { data, out } = await run(process.argv.slice(2));
		const text = JSON.stringify(data);
		if (out) writeFileSync(out, text); else process.stdout.write(text + '\n');
		const n = data.docs.flatMap(d => d.outputs), c = n.filter(o => o.changed.length > 0).length;
		console.error(`check-page data: ${n.length} outputs at ${data.commit.short}` + (data.before ? `, ${c} changed against ${data.before.short}` : ''));
		if (data.sameCommit) console.error(`warning: the before build is the same commit (${data.commit.short}); nothing is compared`);
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
