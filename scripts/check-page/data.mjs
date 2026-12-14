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
// `--scenes` adds, for every output, the checks of its scene parts (the analysis and the view part as glTF): one face
// name per triangle, the editor's bytes, every corner's exact normal, a bit-for-bit round trip and the Khronos
// validator's verdict (#194). `--scene-file <doc.graph.json>` adds the document's scene as a .glb and as a .gltf plus
// .bin, for the page to offer and to draw in its stand-alone glTF viewer.
//
// It refuses to run on a dirty tree or on a dist/ older than the sources, so the page always describes a commit.
// See docs/check-pages.md.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

// the tests' one definition of each scene check (test/support), and the Khronos validator, loaded when a scene is checked
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));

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
 * @param resolve the document's components (`componentsNextTo`), or undefined for a document that uses none
 */
export function measure(lib, doc, output, withMesh, resolve = undefined) {
	let g, r;
	try {
		g = new lib.Graph();
		r = g.evaluate(doc, { output, resolve });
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
 * @param {{ file: string, doc: object, outputs?: string[], resolve?: Function }[]} docs (`resolve`: the document's
 *   components, `componentsNextTo`)
 */
export function collect(lib, docs, beforeLib = null) {
	return docs.map(({ file, doc, outputs, resolve }) => ({
		file,
		name: doc.meta && doc.meta.name || file,
		outputs: (outputs && outputs.length ? outputs : Object.keys(doc.outputs || {})).map(out => {
			const after = measure(lib, doc, out, true, resolve);
			if (beforeLib === null) return { out, after, before: null, changed: [], volumeDiff: null };
			const before = measure(beforeLib, doc, out, false, resolve);
			const changed = changes(before, after);
			// the before mesh is drawn only when something changed
			if (changed.length > 0 && before.error === undefined) before.mesh = measure(beforeLib, doc, out, true, resolve).mesh;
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

/**
 * The components of the document at `file` (relative to `root`): a component's `use` names a graph document in the same
 * folder, read as the editor and the tests read it (test/testEngine.cjs `resolveNextTo`). Without it a document with
 * components is refused ("nothing was given to resolve components") by both builds alike, and its outputs are not
 * compared (#194: crank-pair's flywheel-1, flywheel-2 and rod-2). Refuses a `use` that leaves the document's folder.
 */
export function componentsNextTo(root, file) {
	const dir = path.join(root, path.dirname(file));
	return use => {
		const rel = path.relative(dir, path.resolve(dir, use));
		if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`refused: the component ${use} is outside the folder of ${file}`);
		return JSON.parse(readFileSync(path.join(dir, rel), 'utf8'));
	};
}

// ---------------------------------------------------------------- scenes (#194)

/** A result of the scenes table: `ok` is true (a tick), false (a cross, with its `reason`) or null (not compared, with why). */
const pass = () => ({ ok: true, reason: null });
const fail = reason => ({ ok: false, reason });
const unknown = reason => ({ ok: null, reason });

/**
 * One face name per triangle: the three vertices of every triangle share one feature ID, below the property table's
 * count, which equals the number of names.
 * @param scene the part's scene
 * @param part `lib.Scenes.parts( scene )[ 0 ]`
 */
export function oneNamePerTriangle(scene, part) {
	const v = part.vertices, n = part.names.length;
	const faces = scene.gltf.meshes && scene.gltf.meshes[0].primitives.filter(p => p.mode === 4);
	for (const prim of faces || []) {
		const f = prim.extensions.EXT_mesh_features.featureIds[0];
		const table = scene.gltf.extensions.EXT_structural_metadata.propertyTables[f.propertyTable];
		if (f.featureCount !== n || table.count !== n) return fail(`the feature count ${f.featureCount}, the property table's count ${table.count} and the number of names ${n} are not equal`);
	}
	for (let s = 0; s < part.index.length / 3; s++) {
		const a = v.face[part.index[3 * s]], b = v.face[part.index[3 * s + 1]], c = v.face[part.index[3 * s + 2]];
		if (a !== b || b !== c) return fail(`triangle ${s}: its vertices name different faces (feature IDs ${a}, ${b}, ${c})`);
		if (!(a < n)) return fail(`triangle ${s}: feature ID ${a} is beyond the ${n} names`);
	}
	return pass();
}

const bytesOf = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const bitsOf = a => new Uint32Array(a.buffer, a.byteOffset, a.length);

/**
 * The part's vertices against the mesh the engine of main sends the editor, split as the editor splits it
 * (test/support/editorSplit.cjs): POSITION and the drawn NORMAL byte for byte, and the face every vertex names. A vertex
 * with no engine normal and only zero-area triangles has the unit NO_NORMAL in the scene where the editor leaves (0, 0, 0)
 * (PD-16).
 * @param lib the built library (for NO_NORMAL)
 * @param part the part
 * @param mesh the engine's packed mesh
 */
export async function sameAsEditor(lib, part, mesh) {
	const e = await require('../../test/support/editorSplit.cjs').split(mesh), v = part.vertices;
	if (e.position.length !== v.position.length) return fail(`the editor splits into ${e.position.length / 3} vertices, the scene has ${v.position.length / 3}`);
	const eb = bitsOf(e.position), vb = bitsOf(v.position);
	for (let i = 0; i < eb.length; i++) if (eb[i] !== vb[i]) return fail(`vertex ${Math.floor(i / 3)}: position component ${i % 3} is not the editor's (the scene has 0x${vb[i].toString(16)}, the editor 0x${eb[i].toString(16)})`);
	for (let i = 0; i < e.vface.length; i++) if (part.names[v.face[i]] !== mesh.names[e.vface[i]]) return fail(`vertex ${i}: the scene names the face '${part.names[v.face[i]]}', the editor's is '${mesh.names[e.vface[i]]}'`);
	const none = bitsOf(Float32Array.from(lib.NO_NORMAL)), nb = bitsOf(v.normal), en = bitsOf(e.normal);
	for (let i = 0; i < e.vface.length; i++) {
		const zero = e.normal[3 * i] === 0 && e.normal[3 * i + 1] === 0 && e.normal[3 * i + 2] === 0;
		for (let c = 0; c < 3; c++) {
			const want = zero ? none[c] : en[3 * i + c];
			if (nb[3 * i + c] !== want) return fail(`vertex ${i}: the drawn normal's component ${c} is 0x${nb[3 * i + c].toString(16)}, the editor's is 0x${want.toString(16)}`);
		}
	}
	return pass();
}

/**
 * Every triangle corner's exact normal against the engine's `normal` array, bit for bit (the tests' one definition,
 * `cornerNormalsDiffer` of test/support/sceneChecks.cjs).
 */
export function cornerNormals(part, mesh) {
	const checks = require('../../test/support/sceneChecks.cjs');
	const why = checks.cornerNormalsDiffer(part, mesh, checks.engineOrder(mesh, part.looks));
	return why === null ? pass() : fail(why);
}

/**
 * Saved and read back: `fromGlb( toGlb( s ) )` and `fromGltf( toGltf( s ) )` give every accessor's bytes (the corner
 * normals included) and the other fields as they were, and writing again gives the same bytes.
 */
export function roundTrip(lib, scene) {
	const checks = require('../../test/support/sceneChecks.cjs');
	const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
	try {
		const glb = lib.Scenes.toGlb(scene), read = lib.Scenes.fromGlb(glb);
		checks.sameScene(lib, scene, read, 'the .glb');
		if (!same(lib.Scenes.toGlb(read), glb)) return fail('writing the .glb that was read gives other bytes');
		const gl = lib.Scenes.toGltf(scene, 'part.bin'), read2 = lib.Scenes.fromGltf(gl.json, gl.bin), again = lib.Scenes.toGltf(read2, 'part.bin');
		checks.sameScene(lib, scene, read2, 'the .gltf');
		if (again.json !== gl.json || !same(again.bin, gl.bin)) return fail('writing the .gltf and .bin that were read gives other files');
		const a = lib.Scenes.parts(scene)[0].cornerNormals, b = lib.Scenes.parts(read2)[0].cornerNormals;
		if (a !== null && !same(bytesOf(a), bytesOf(b))) return fail('the corner normals changed in the .gltf round trip');
	} catch (e) {
		return fail(String(e && e.message || e));
	}
	return pass();
}

const SEVERITY = [ 'errors', 'warnings', 'informations', 'hints' ];

/**
 * The Khronos glTF Validator's verdict on a .glb: `ok` when it reports 0 errors. The record keeps the counts of errors,
 * warnings, informations and hints, and the codes of the warnings and informations with how often each occurs.
 * @param glb the file's bytes
 */
export async function validGlb(glb) {
	const report = await require('gltf-validator').validateBytes(new Uint8Array(glb), { maxIssues: 0, writeTimestamp: false, format: 'glb' });
	const counts = { errors: 0, warnings: 0, informations: 0, hints: 0 }, codes = { warnings: {}, informations: {} };
	for (const m of report.issues.messages) {
		counts[SEVERITY[m.severity]]++;
		if (m.severity === 1 || m.severity === 2) codes[SEVERITY[m.severity]][m.code] = (codes[SEVERITY[m.severity]][m.code] || 0) + 1;
	}
	const first = report.issues.messages.find(m => m.severity === 0);
	return { ok: counts.errors === 0, reason: first ? `${first.code} at ${first.pointer}: ${first.message} (${counts.errors} errors)` : null, ...counts, codes };
}

/** The key under which test/fixtures/engine-meshes.json records an output's meshes. */
const bakedKey = (file, out) => `${file}#${out}`;

let BASELINE;
const baseline = () => BASELINE ??= JSON.parse(readFileSync(path.join(HERE, '..', '..', 'test', 'fixtures', 'engine-meshes.json'), 'utf8'));

/**
 * What the build's engine sends for a document's outputs (#194, PR 2: every document fixture's scene comes from the engine):
 * through `EngineClient.local()`, one view per document, a `run` for one output and a shelf request for several (as
 * test/support/engineHash.cjs drives it). Per output, `analysis` and `view` are `{ scene }`, the scene of one reply (the result
 * or the first part reply, the refine or the refining part reply; since ENGINE_PROTOCOL 2 it is the reply's only mesh), or null
 * when there is none; or
 * `{ error }` when the output does not evaluate or is switched off. Null overall when the build's engine sends no scene
 * (PR 1's build, or a library with no engine): then the scenes are made with `Parts.of` and the rows say so.
 * @param lib the built library
 * @param doc the document
 * @param {string[]} outputs the outputs wanted
 * @param resolve the document's components (`componentsNextTo`), or undefined
 * @returns {Promise<Map<string, { analysis?: object | null, view?: object | null, error?: string }> | null>}
 */
export async function engineParts(lib, doc, outputs, resolve = undefined) {
	if (typeof lib.EngineClient?.local !== 'function' || outputs.length === 0) return null;
	const client = lib.EngineClient.local(new lib.Engine({ resolve }));
	try { return await asked(client.view('check-page'), doc, outputs); } finally { client.close?.(); } // (an older build's client has no close)
}

// engineParts's questions to one view of the engine
async function asked(view, doc, outputs) {
	const got = new Map();
	const piece = r => ({ scene: r.scene });
	// a build that sends scenes says why a reply has none (`sceneError`); a build that sends none says nothing
	const sendsNone = r => r.scene === undefined && r.sceneError === undefined;
	const noScene = r => `the engine built no scene for this reply: ${r.sceneError}`;
	if (outputs.length === 1) {
		const replies = await view.run({ doc, output: outputs[0] }), result = replies.find(r => r.kind === 'result');
		if (result === undefined) return null;
		if (!result.ok) got.set(outputs[0], { error: result.error });
		else {
			if (sendsNone(result)) return null;
			const refine = replies.find(r => r.kind === 'refine');
			if (result.sceneError !== undefined) got.set(outputs[0], { error: noScene(result) });
			else if (refine !== undefined && refine.sceneError !== undefined) got.set(outputs[0], { error: noScene(refine) });
			else got.set(outputs[0], { analysis: piece(result), view: refine === undefined ? null : piece(refine) });
		}
		return got;
	}
	const replies = await view.run({ doc, shelf: true }), shelf = replies.find(r => r.kind === 'shelf');
	if (shelf === undefined) return null;
	const parts = replies.filter(r => r.kind === 'part');
	if (parts.length > 0 && parts.some(sendsNone)) return null;
	for (const out of outputs) {
		const failure = shelf.failures.find(f => f.output === out);
		if (failure !== undefined) { got.set(out, { error: failure.error }); continue; }
		if (shelf.off.includes(out)) { got.set(out, { error: `the output ${out} is switched off` }); continue; }
		const a = parts.find(r => r.part === out && !r.refine), v = parts.find(r => r.part === out && r.refine);
		if (a === undefined) { got.set(out, { error: `the shelf has no part for the output ${out}` }); continue; }
		const failed = [ a, v ].find(r => r !== undefined && r.sceneError !== undefined);
		if (failed !== undefined) { got.set(out, { error: noScene(failed) }); continue; }
		got.set(out, { analysis: piece(a), view: v === undefined ? null : piece(v) });
	}
	return got;
}

/**
 * The scene parts of one output and the five results of each, computed on the built library (never typed).
 * @param lib the built library
 * @param beforeLib the library of main's build, or null
 * @param {{ file: string, doc: object, out: string, resolve?: Function }} o the document, its output and its components
 *   (`componentsNextTo`)
 * @param engine what the build's engine sent for this output (`engineParts`): the scenes of its replies, and each row says
 *   `source: "engine"`; without it the scenes are made with `Parts.of` and the rows say `source: "Parts.of"`. Either way the
 *   packed meshes the scenes are judged against are built here (`Meshes`, in the engine's order), since the engine no longer
 *   sends them; an engine's scene that is not made from the mesh built here is the row's error
 */
export async function sceneRows(lib, beforeLib, { file, doc, out, resolve }, engine = null) {
	const rows = [], source = engine === null ? 'Parts.of' : 'engine';
	let r = null, meshes, scenes = null;
	if (engine !== null) {
		if (engine.error !== undefined) return [ { file, out, source, error: engine.error } ];
		scenes = { analysis: engine.analysis?.scene ?? null, view: engine.view?.scene ?? null };
	}
	const graph = new lib.Graph();
	try { r = graph.evaluate(doc, { output: out, resolve }); } catch (e) { return [ { file, out, source, error: String(e && e.message || e) } ]; }
	// the engine's order: the analysis mesh first, then the view mesh
	try { meshes = { analysis: lib.Meshes.analysis(r), view: lib.Meshes.view(graph, r) ?? null }; } catch (e) { return [ { file, out, source, error: `the output has no mesh to pack: ${String(e && e.message || e)}` } ]; }
	if (scenes !== null) for (const kind of [ 'analysis', 'view' ]) if ((scenes[kind] === null) !== (meshes[kind] === null)) meshes[kind] = null;
	let main = null;
	if (beforeLib !== null) {
		try {
			const bg = new beforeLib.Graph(), br = bg.evaluate(doc, { output: out, resolve });
			main = { analysis: beforeLib.Meshes.analysis(br), view: beforeLib.Meshes.view(bg, br) };
		} catch (e) { main = { error: String(e && e.message || e) }; }
	}
	const digest = require('../../test/support/engineHash.cjs').digest, recorded = baseline()[bakedKey(file, out)];
	for (const kind of [ 'analysis', 'view' ]) {
		const mesh = meshes[kind];
		if (mesh === null) { rows.push({ file, out, kind, source, error: `the engine gives no ${kind} mesh for this output` }); continue; }
		const row = { file, out, kind, source };
		try {
			const scene = scenes !== null ? scenes[kind] : lib.Parts.of(out, r, mesh).scene, part = lib.Scenes.parts(scene)[0], glb = lib.Scenes.toGlb(scene);
			// the engine's scene is made from the packed mesh built here (the digest reads no edge, so no edges are made for it)
			const none = { pos: new Float32Array(0), idx: new Uint32Array(0) };
			if (scenes !== null && digest({ scene }) !== digest(lib.Parts.of(out, r, mesh, { edges: none, seams: none })))
				throw new Error(`the engine's ${kind} scene is not made from the mesh this build packs`);
			Object.assign(row, {
				triangles: mesh.idx.length / 3, engineVertices: mesh.pos.length / 3, vertices: part.vertices.position.length / 3, faces: part.names.length,
				edgeSegments: part.edges ? part.edges.index.length / 2 : 0, seamSegments: part.seams ? part.seams.index.length / 2 : 0, glbBytes: glb.length,
			});
			// the engine mesh of main that the editor receives, or the after mesh when its digest is the recorded one
			let reference = null, why = null;
			if (main !== null) {
				if (main.error !== undefined) why = `the build before refused this output: ${main.error}`;
				else if (main[kind] === null) why = `the build before gives no ${kind} mesh`;
				else reference = main[kind];
			} else if (recorded !== undefined && recorded.error === undefined && typeof recorded[kind] === 'string') {
				if (digest({ scene }) === recorded[kind]) reference = mesh;
				else why = `the ${kind} scene's digest is not the recorded one (${digest({ scene })} against ${recorded[kind]}), so the editor's mesh is not at hand`;
			} else why = 'no build before was given and no mesh of this output is recorded';
			const results = {
				oneNamePerTriangle: oneNamePerTriangle(scene, part),
				sameAsEditor: reference === null ? unknown(why) : await sameAsEditor(lib, part, reference),
				cornerNormals: reference === null ? unknown(why) : cornerNormals(part, reference),
				roundTrip: roundTrip(lib, scene),
			};
			const v = await validGlb(glb);
			results.valid = { ok: v.ok, reason: v.reason };
			Object.assign(row, { results, validator: { errors: v.errors, warnings: v.warnings, informations: v.informations, hints: v.hints, codes: v.codes } });
			if (part.cornerNormals !== null) Object.assign(row, require('../../test/support/sceneChecks.cjs').cornerStats(part));
		} catch (e) {
			row.error = String(e && e.message || e);
		}
		rows.push(row);
	}
	return rows;
}

/**
 * A document's scene as files, for the page to offer: the view part of every output, merged, written as a .glb and as a
 * .gltf plus .bin. `glb` and `bin` are base64, `gltf` is text. An output that does not evaluate or has no view mesh is
 * not in the files and is listed in `skipped` with its reason (`run` prints it); with no output left, it is an error.
 * @param lib the built library
 * @param doc the document
 * @param {string} file the document's path, whose name (without `.graph.json`) names the files
 * @param engine what the build's engine sent for the document's outputs (`engineParts`): the view part of each output is
 *   the scene of its refine reply (`source: "engine"` in the result); without it the scenes are made with `Parts.of`
 *   (`source: "Parts.of"`)
 * @param resolve the document's components (`componentsNextTo`), or undefined
 */
export function sceneFileOf(lib, doc, file, engine = null, resolve = undefined) {
	const name = path.basename(file).replace(/\.graph\.json$/, ''), graph = new lib.Graph(), scenes = [], skipped = [];
	for (const out of Object.keys(doc.outputs || {})) {
		if (engine !== null) {
			const e = engine.get(out);
			if (e === undefined) { skipped.push({ output: out, reason: 'the engine was not asked for it' }); continue; }
			if (e.error !== undefined) { skipped.push({ output: out, reason: `it does not evaluate: ${e.error}` }); continue; }
			if (e.view === null) { skipped.push({ output: out, reason: 'it has no view mesh' }); continue; }
			scenes.push(e.view.scene);
			continue;
		}
		let r;
		try { r = graph.evaluate(doc, { output: out, resolve }); } catch (e) { skipped.push({ output: out, reason: `it does not evaluate: ${e.message}` }); continue; }
		const view = lib.Meshes.view(graph, r);
		if (view === null) { skipped.push({ output: out, reason: 'it has no view mesh' }); continue; }
		scenes.push(lib.Parts.of(out, r, view).scene);
	}
	if (scenes.length === 0) throw new Error(`${file} has no output with a view mesh: there is no scene to show` + skipped.map(s => `; ${s.output}: ${s.reason}`).join(''));
	// the .gltf names its .bin by a URI, so the name is encoded (`part%.bin` is `part%25.bin`); the download keeps the plain name
	const scene = lib.Scenes.merge(scenes), gl = lib.Scenes.toGltf(scene, encodeURIComponent(`${name}.bin`));
	return { name, source: engine === null ? 'Parts.of' : 'engine', glb: Buffer.from(lib.Scenes.toGlb(scene)).toString('base64'), gltf: gl.json, bin: Buffer.from(gl.bin).toString('base64'), skipped };
}

/** Whether a row of the scenes table has all five ticks. */
export const allFive = row => row.error === undefined && Object.values(row.results).every(x => x.ok === true);

/**
 * Runs the whole measurement from command-line arguments, refusing a dirty tree, a stale build or a document
 * outside the repository. `docsOptional`: no document needs naming (the page script's `--configurator`, #411, brings
 * its own); without it, a run that names none is refused.
 */
export async function run(argv, { docsOptional = false } = {}) {
	const opt = { root: process.cwd(), before: null, out: null, 'gate-log': null, 'scene-file': null, scenes: false, docs: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--root' || a === '--before' || a === '--out' || a === '--gate-log' || a === '--scene-file') opt[a.slice(2)] = argv[++i];
		else if (a === '--scenes') opt.scenes = true;
		else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
		else opt.docs.push(a);
	}
	if (opt.docs.length === 0 && !docsOptional) throw new Error('name at least one graph document');
	opt.root = path.resolve(opt.root);
	const roots = [ [ opt.root, 'the tree' ] ];
	if (opt.before) roots.push([ path.resolve(opt.before), 'the before tree' ]);
	for (const [ root, label ] of roots) {
		const why = refusal({ ...stateOf(root), label });
		if (why !== null) throw new Error(`refused: ${why} (${root})`);
	}
	const docs = opt.docs.map(parseDocArg).map(d => {
		const file = inside(opt.root, d.path);
		return { file, doc: JSON.parse(readFileSync(path.join(opt.root, file), 'utf8')), outputs: d.outputs, resolve: componentsNextTo(opt.root, file) };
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
	if (sceneFile !== null) {
		const sceneDoc = JSON.parse(readFileSync(path.join(opt.root, sceneFile), 'utf8'));
		const sceneResolve = componentsNextTo(opt.root, sceneFile);
		data.sceneFile = sceneFileOf(lib, sceneDoc, sceneFile, await engineParts(lib, sceneDoc, Object.keys(sceneDoc.outputs || {}), sceneResolve), sceneResolve);
		// an output left out of the scene file is said, not dropped
		for (const s of data.sceneFile.skipped) console.error(`warning: ${sceneFile}: the output ${s.output} is not in the scene file: ${s.reason}`);
	}
	if (opt.scenes) {
		const rows = [];
		for (const { file, doc, outputs, resolve } of docs) {
			const wanted = outputs.length ? outputs : Object.keys(doc.outputs || {});
			// every scene comes from the engine's replies when the build's engine sends one, else from Parts.of
			const engine = await engineParts(lib, doc, wanted, resolve);
			for (const out of wanted) rows.push(...await sceneRows(lib, beforeLib, { file, doc, out, resolve }, engine === null ? null : engine.get(out)));
		}
		data.scenes = { compared: before === null ? 'recorded' : 'before', rows };
	}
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
