// Builds a pull request's check page (#278): one self-contained HTML file from the measured data and a small JSON
// of hand-written texts. See docs/check-pages.md.
//
//   npm run check-page -- --texts texts.json --out page.html [--before <root>] [--gate-log gate.log] [--data-out data.json] [--scenes] [--scene-file doc.graph.json] [--speed speed.json] [--opening opening.json] [--times times.json] [--screens screens.json] doc.graph.json[:outs] ...
//   npm run check-page -- --texts texts.json --out page.html --data data.json [--gate-log gate.log]
//
// `--configurator <doc.graph.json[:output]>` (repeatable, #411) adds the band in which each such document is built live in
// the browser, with one slider per number input, by this build and by the `--before` build side by side: each build's
// library is bundled into the page (configurator-worker.mjs) and run in a worker. The band stores no mesh, and the page's
// size is printed. With the first form the documents named without an option may then be left out.
//
// A docs-only change (#364: every file it changes against `--onto <ref>`, origin/main by default, is docs by the gate's
// rule, scripts/docs-only.mjs) builds no parts: the page lists the files and the gate's result, and has no viewer; the
// documents, `--before`, `--scenes`, `--scene-file` and `--configurator` are then not used. `--parts` builds
// them anyway. With `--data` the change is not read, and without `--onto` a checkout with no merge base with
// origin/main builds the page as before. A docs-only gate log (no "N passing" line, "docs only: 0 specs") is accepted for a docs-only change only
// (change.mjs `gateOf`).
//
// `--preview-pictures <dir>` and `--preview-live <doc.graph.json[:output]>` (#497) add the band "The GPU preview": the
// pictures test/testPreviewDraw.cjs wrote with PREVIEW_SPEC_OUT=<dir> (the preview beside the exact part at each setting,
// their differing pixels recounted here), and a live panel that draws the document's preview in the browser from its
// operands, with one slider per number input (preview-page.mjs). Either may be given alone.
//
// With either form: `--explain <explain.json> [--require-explained]` puts each pair's written cause and trace under it
// and, with --require-explained, refuses to build while a pair with a differing pixel has none or an explanation names a
// pair with none (#195, D-31); an explanation may also declare its pair's difference expected inside a mask (#413:
// `"expected": { "check", "mask": "lines" }`, `applyExplanations`); `--rule-demo` adds the band that shows the owner's
// pixel rule (a) computed on four hand-made pairs, and `--mask-demo` the band that shows a mask at work on two;
// `--same-twice <screens.json>` adds the table of a run that pictured one build against itself (#169).
//
// The first form measures the documents with data.mjs (refusing a dirty tree or a stale build); the second reuses
// data that data.mjs wrote, only when it was measured at HEAD. `--gate-log` reads the test counts from the log of a
// gate run (mocha's "N passing" lines), so they are not typed by hand either. The texts JSON holds:
//   { "title", "finding", "notChecked": [..], "verdict", "gate": "<what ran, what did not>",
//     "howToTry": { "intro", "commands", "then" }, "labels": { "<output>": "<name shown>" }, "pr": <n>, "issues": [<n>, ..] }
//
// `--pr <n>` and `--issue <n>` (repeatable; they win over the texts' "pr" and "issues") put the pull request's number at
// the end of the title, linked to it, and each issue with its title just below (#485). Both are read from GitHub with
// `gh api` in the repository of the checkout's `origin` remote (or `--repo owner/name`), and a number GitHub does not
// know, or an issue that is a pull request, is refused. Without a pull request the title says "no pull request yet".
// Every value is shown as text: the page sets it with textContent, and the JSON is escaped so that no value can
// close the script element that carries it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PACKAGE_ALIAS } from '../bundle-alias.mjs';
import { changeOf, gateOf } from './change.mjs';
import { commitOf, inside, parseDocArg, run } from './data.mjs';
import { EDGE_STEP, LEVELS, compareRule, decode, diff, encode, maskCompare, maskDemo, maskOf, ruleDemo } from './png.mjs';
import { ruleCounts, timeRow } from './screens.mjs';
import { SELF_TEST_TOL, balanced, median, order, orderOf, selfTestVerdict } from './speed.mjs';
import { MOMENTS } from '../speed/opening.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * JSON that is safe inside a `<script type="application/json">` element: every `<` becomes the six characters of its
 * JSON escape (backslash, u, 0, 0, 3, c), so neither `</script` nor `<!--` can appear. JSON.parse in the page restores
 * the `<`.
 */
export function scriptJson(value) {
	return JSON.stringify(value).replace(/</g, '\\u003c');
}

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);

/**
 * The scene viewer of #194, bundled for the page: esbuild on scripts/check-page/scene-viewer.mjs as an IIFE whose only
 * global is `SceneViewer`, minified. The viewer must load no nurbs-ts code (D-04): the bundle's metafile is checked and
 * any input under `src/` or `dist/` is refused, naming it. Returns the bundle's text and the metafile's inputs.
 * @param entry the viewer's file
 * @param root the directory the metafile's paths are relative to (the repository's root)
 */
export async function sceneViewerBundle(entry = path.join(here, 'scene-viewer.mjs'), root = path.resolve(here, '..', '..')) {
	const result = await build({ alias: PACKAGE_ALIAS, entryPoints: [ entry ], absWorkingDir: root, bundle: true, format: 'iife', globalName: 'SceneViewer', minify: true, write: false, metafile: true, platform: 'browser', logLevel: 'silent' });
	const inputs = Object.keys(result.metafile.inputs).map(i => i.replace(/\\/g, '/'));
	for (const input of inputs) {
		if (input.startsWith('src/') || input.startsWith('dist/')) throw new Error(`refused: the scene viewer ${path.basename(entry)} loads ${input}, which is nurbs-ts code; the viewer must stand alone`);
	}
	return { text: result.outputFiles[0].text, inputs };
}

/** The bundled scene viewer's text (see `sceneViewerBundle`). */
export const bundleSceneViewer = async (...a) => (await sceneViewerBundle(...a)).text;

// A block of the template that belongs to one option: its lines, from a line holding only `<!--NAME-->` to the line
// holding only `<!--/NAME-->`, are dropped, markers included, when the data has none of that option, so that a page
// built without the options is the page the template gave before the option existed.
const BLOCK = name => new RegExp(`^<!--${name}-->\\n[\\s\\S]*?^<!--/${name}-->\\n`, 'gm');
const KEEP = name => new RegExp(`^<!--/?${name}-->\\n`, 'gm');

/**
 * A script's text made safe to put inside an inline `<script>` element: every `</script` (in any case) becomes
 * `<\/script`, which reads the same inside a JavaScript string, template, regular expression or comment, the only
 * places it can occur. A text holding `<!--` or `<script` is refused instead of changed, since in some of those places
 * no escape reads the same (a regular expression with the `u` flag refuses `\!`), and either could put the HTML parser
 * in a state where the element does not end where it should.
 */
export function inlineScript(text) {
	const bad = /<!--|<script/i.exec(text);
	if (bad) throw new Error(`refused: the script holds "${bad[0]}" at ${bad.index}, which an inline <script> element cannot hold safely`);
	return text.replace(/<\/(script)/gi, '<\\/$1');
}

/**
 * One build's library for the configurator (#411): esbuild on configurator-worker.mjs, its import of the library
 * (`../../dist/index.js`) pointed at `<root>/dist/index.js`, as a minified IIFE for a worker. The metafile is checked: every input under a
 * `dist/` folder must lie inside that root (its own dist/, or its packages' dist/, which the library imports since #323), so the page never runs one build's library under the other's name. Returns the
 * bundle's text and its size in bytes (UTF-8).
 * @param root the build's root (its dist/ built: `npm run build`)
 */
export async function configuratorBundle(root) {
	root = path.resolve(root);
	const index = path.join(root, 'dist', 'index.js');
	if (!existsSync(index)) throw new Error(`refused: ${root} has no build (dist/index.js): run npm run build there`);
	const entry = path.join(here, 'configurator-worker.mjs');
	const library = { name: 'library', setup(b) { b.onResolve({ filter: /^\.\.\/\.\.\/dist\/index\.js$/ }, a => a.importer === entry ? { path: index } : undefined); } };
	const result = await build({ entryPoints: [ entry ], plugins: [ library ], bundle: true, format: 'iife', minify: true,
		write: false, metafile: true, platform: 'browser', target: 'es2020', logLevel: 'silent', absWorkingDir: root });
	for (const input of Object.keys(result.metafile.inputs)) {
		const abs = path.resolve(root, input);
		if (abs.split(path.sep).includes('dist') && !abs.startsWith(root + path.sep)) throw new Error(`refused: the library bundled for ${root} reads ${abs}, another build's file`);
	}
	const text = inlineScript(result.outputFiles[0].text);
	return { text, bytes: Buffer.byteLength(text) };
}

/** The configurator band's own script (configurator-page.mjs, with the editor's range rules), bundled for the page. */
export async function configuratorUi() {
	const result = await build({ entryPoints: [ path.join(here, 'configurator-page.mjs') ], bundle: true, format: 'iife', globalName: 'Configurator', minify: true,
		write: false, platform: 'browser', target: 'es2020', logLevel: 'silent' });
	return inlineScript(result.outputFiles[0].text);
}

/**
 * The GPU preview band (#497): its data for the page and its script.
 *
 * `pictures` is the folder test/testPreviewDraw.cjs wrote with PREVIEW_SPEC_OUT: per setting `<output>.json` (the counts),
 * `<output>.preview.png`, `<output>.exact.png` and `<output>.diff.png` (the exact part with the differing pixels in red),
 * and `run.json` (the settings in order, the size and the rule's limits). The counts are not taken on trust: the pixels
 * where `diff` is not `exact` are counted, and a folder whose count disagrees is refused.
 *
 * `live` is a document inside the repository (`path[:output]`, its first output when none is named), whose preview the
 * page draws in the browser: this build's library and the drawing adapter are bundled into the band's script
 * (preview-page.mjs, its import of the library pointed at `<root>/dist/index.js`). A document whose tree has no GPU
 * preview is refused, with the tree's or the preview plan's reason. No mesh is stored.
 * @param {{ root: string, pictures?: string | null, live?: string | null }} o
 */
export async function previewBand({ root, pictures = null, live = null }) {
	root = path.resolve(root);
	const data = { pictures: null, live: null };
	if (pictures !== null) {
		const dir = path.resolve(pictures), runFile = path.join(dir, 'run.json');
		if (!existsSync(runFile)) throw new Error(`refused: ${dir} has no run.json: write the pictures with PREVIEW_SPEC_OUT=<dir> and test/testPreviewDraw.cjs`);
		const r = JSON.parse(readFileSync(runFile, 'utf8'));
		if (!Array.isArray(r.settings) || r.settings.length === 0) throw new Error(`refused: ${runFile} names no setting`);
		const settings = r.settings.map(output => {
			if (typeof output !== 'string' || !/^[\w.-]+$/.test(output)) throw new Error(`refused: ${runFile} names the setting ${JSON.stringify(output)}, which is not a plain name`);
			const s = JSON.parse(readFileSync(path.join(dir, `${output}.json`), 'utf8'));
			const png = k => readFileSync(path.join(dir, `${output}.${k}.png`));
			const exact = decode(png('exact')), marked = decode(png('diff'));
			if (exact.width !== r.width || exact.height !== r.height || marked.width !== r.width || marked.height !== r.height) throw new Error(`refused: the pictures of ${output} are not ${r.width} by ${r.height}, as run.json says`);
			let differing = 0;
			for (let i = 0; i < exact.rgba.length; i += 4) if (exact.rgba[i] !== marked.rgba[i] || exact.rgba[i + 1] !== marked.rgba[i + 1] || exact.rgba[i + 2] !== marked.rgba[i + 2]) differing++;
			if (differing !== s.differing) throw new Error(`refused: ${output}.json says ${s.differing} pixels differ, but ${output}.diff.png marks ${differing}`);
			if (s.cover + s.deep + s.turned !== s.differing) throw new Error(`refused: ${output}.json's reasons (${s.cover} + ${s.deep} + ${s.turned}) do not add up to its ${s.differing} differing pixels`);
			const uri = k => `data:image/png;base64,${png(k).toString('base64')}`;
			return { output, part: s.part, differing, offEdge: s.offEdge, cover: s.cover, deep: s.deep, turned: s.turned, preview: uri('preview'), diff: uri('diff') };
		});
		data.pictures = { settings, width: r.width, height: r.height, depth: r.depth, angle: r.angle, limit: r.limit, spec: r.spec };
	}
	let script = null;
	if (live !== null) {
		const d = parseDocArg(live), file = inside(root, d.path), doc = JSON.parse(readFileSync(path.join(root, file), 'utf8'));
		const outputs = Object.keys(doc.outputs || {});
		if (d.outputs.length > 1) throw new Error(`refused: --preview-live takes one output (${d.path} names ${d.outputs.length})`);
		const output = d.outputs[0] ?? outputs[0];
		if (output === undefined || !outputs.includes(output)) throw new Error(`refused: ${file} has no output ${output === undefined ? 'at all' : output}`);
		const index = path.join(root, 'dist', 'index.js');
		if (!existsSync(index)) throw new Error(`refused: ${root} has no build (dist/index.js): run npm run build there`);
		const lib = await import(pathToFileURL(index).href), tree = new lib.Graph().previewTree(doc, { output });
		if (tree.unsupported != null) throw new Error(`refused: ${file} (${output}) has no GPU preview: ${tree.unsupported}`);
		// a tree the ray view draws may still hold a leaf the GPU preview has no mesh for (a pipe, a sketched extrusion: #650)
		const plan = lib.PreviewPlans.plan(tree, { tolerance: 0.01 });
		if (plan.unsupported != null) throw new Error(`refused: ${file} (${output}) has no GPU preview: ${plan.unsupported}`);
		data.live = { file, name: doc.meta && doc.meta.name || file, output, doc, commit: commitOf(root) };
	}
	if (pictures !== null || live !== null) script = await previewScript(root);
	return { data, script };
}

/**
 * The band's script (`preview-page.mjs` with the library of `root`'s build), bundled for the page: also for a page
 * rebuilt from saved data (`--data`) whose band was made before.
 */
export async function previewScript(root) {
	const entry = path.join(here, 'preview-page.mjs'), index = path.join(root, 'dist', 'index.js');
	if (!existsSync(index)) throw new Error(`refused: ${root} has no build (dist/index.js): run npm run build there`);
	const library = { name: 'library', setup(b) { b.onResolve({ filter: /^\.\.\/\.\.\/dist\/index\.js$/ }, a => a.importer === entry ? { path: index } : undefined); } };
	const result = await build({ alias: PACKAGE_ALIAS, entryPoints: [ entry ], plugins: [ library ], bundle: true, format: 'iife', globalName: 'PreviewBand', minify: true,
		write: false, platform: 'browser', target: 'es2020', logLevel: 'silent', absWorkingDir: root });
	return inlineScript(result.outputFiles[0].text);
}

/**
 * The page's size in bytes, written in the page itself: the data holds this placeholder, of fixed length, which `page`
 * replaces with the number padded with spaces to the same length, so the size it states is the page's exact size.
 */
export const PAGE_BYTES = '__PAGE_BYTES________';

/**
 * The configurator band (#411): its data for the page (`items`, each a document as it is in the repository with its
 * output; `builds`, the commit of each side; `sizes`) and what goes into the page beside the data (`libs`, each build's
 * bundled library; `ui`, the band's script). No mesh is stored: the documents are built in the browser.
 * @param {{ root: string, before?: string | null, docs: string[] }} o the build's root, the before build's root, and the
 *   documents (`path[:output]`, inside the repository; the first output when none is named)
 */
export async function configurator({ root, before = null, docs }) {
	root = path.resolve(root);
	const items = docs.map(parseDocArg).map(d => {
		const file = inside(root, d.path), doc = JSON.parse(readFileSync(path.join(root, file), 'utf8'));
		const outputs = Object.keys(doc.outputs || {});
		if (d.outputs.length > 1) throw new Error(`refused: --configurator takes one output per document (${d.path} names ${d.outputs.length})`);
		const output = d.outputs[0] ?? outputs[0];
		if (output === undefined || !outputs.includes(output)) throw new Error(`refused: ${file} has no output ${output === undefined ? 'at all' : output}`);
		return { file, name: doc.meta && doc.meta.name || file, output, doc };
	});
	const sides = [ [ 'after', root ], ...(before ? [ [ 'before', path.resolve(before) ] ] : []) ];
	const libs = {}, bundles = {}, builds = [];
	for (const [ side, r ] of sides) {
		const b = await configuratorBundle(r);
		libs[side] = b.text; bundles[side] = b.bytes;
		builds.push({ side, commit: commitOf(r) });
	}
	// the before build first, on the left
	builds.reverse();
	const ui = await configuratorUi();
	return { data: { items, builds, sizes: { bundles, docs: Buffer.byteLength(scriptJson(items)), ui: Buffer.byteLength(ui), page: PAGE_BYTES } }, libs, ui };
}

/** The scripts the configurator band puts in the page: each build's library as text for its worker, then the band's script. */
function configuratorScripts({ libs, ui }) {
	return [ ...Object.entries(libs).map(([ side, text ]) => `<script type="text/plain" id="cfg-lib-${side}">${text}</script>`),
		`<script>${ui}</script>`,
		'<script>\n{ const C = JSON.parse(document.getElementById(\'data\').textContent).data.configurator; const libs = {}; for (const b of C.builds) libs[b.side] = document.getElementById(\'cfg-lib-\' + b.side).textContent; Configurator.start(C, libs, JSON.parse(document.getElementById(\'data\').textContent).texts.labels || {}); }\n</script>' ].join('\n');
}

/** A GitHub repository's full name, `owner/name`, as the page accepts it in its links. */
const REPO_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** The `owner/name` that a GitHub remote URL names (https, ssh or scp form, with or without `.git`), or null. */
export function githubRepoOfUrl(remote) {
	const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(String(remote).trim());
	return m && REPO_NAME.test(m[1]) ? m[1] : null;
}

/** The `owner/name` of the GitHub repository that the `origin` remote of the checkout at `root` names, or null. */
export function githubRepoOf(root) {
	try { return githubRepoOfUrl(execFileSync('git', [ 'remote', 'get-url', 'origin' ], { cwd: root, encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'ignore' ] })); } catch { return null; }
}

/** GitHub's answer for an API path (`repos/owner/name/pulls/1`), read with `gh api`; throws GitHub's message. */
export function ghGet(apiPath) {
	try {
		return JSON.parse(execFileSync('gh', [ 'api', apiPath ], { encoding: 'utf8', stdio: [ 'ignore', 'pipe', 'pipe' ] }));
	} catch (e) {
		const said = String(e.stderr || e.message).trim().split('\n')[0];
		throw new Error(`gh api ${apiPath}: ${said}`);
	}
}

/** A pull request or issue number as given (`485` or `#485`), or a refusal naming what was given. */
function numberOf(v, what) {
	const n = typeof v === 'number' ? v : /^#?\d+$/.test(String(v).trim()) ? Number(String(v).trim().replace('#', '')) : NaN;
	if (!Number.isInteger(n) || n <= 0) throw new Error(`refused: ${what} ${JSON.stringify(v)} is not a number`);
	return n;
}

/**
 * The header's links (#485): the pull request and the issues it serves, each with its number and its title as GitHub
 * gives them, in `repo`. Refuses a number GitHub does not know in that repository, and an issue that is a pull request.
 * `{ repo, pr: { number, title } | null, issues: [{ number, title }] }`; the page makes the links from these.
 * @param {{ repo: string, pr?: number | string | null, issues?: (number | string)[] }} o
 * @param get reads an API path (`ghGet`; a stub in the tests)
 */
export function linksOf({ repo, pr = null, issues = [] }, get = ghGet) {
	if (typeof repo !== 'string' || !REPO_NAME.test(repo)) throw new Error(`refused: ${JSON.stringify(repo)} is not a GitHub repository's owner/name; give --repo`);
	const ask = (kind, n) => {
		let r;
		try { r = get(`repos/${repo}/${kind}/${n}`); } catch (e) { throw new Error(`refused: GitHub knows no ${kind === 'pulls' ? 'pull request' : 'issue'} #${n} in ${repo} (${e.message})`); }
		if (!r || r.number !== n || typeof r.title !== 'string') throw new Error(`refused: GitHub's answer for #${n} in ${repo} has no number ${n} and title`);
		return r;
	};
	const p = pr === null || pr === undefined ? null : numberOf(pr, 'the pull request');
	const out = { repo, pr: null, issues: [] };
	if (p !== null) out.pr = { number: p, title: ask('pulls', p).title };
	for (const v of issues) {
		const n = numberOf(v, 'the issue'), r = ask('issues', n);
		if (r.pull_request) throw new Error(`refused: #${n} in ${repo} is a pull request, not an issue`);
		if (!out.issues.some(i => i.number === n)) out.issues.push({ number: n, title: r.title });
	}
	return out;
}

/**
 * The header's links a page gets (#485), from the command line's `--pr` and `--issue`, which win over the texts' `"pr"`
 * and `"issues"`. When neither gives any, data measured earlier keeps the links it has (`reused`), and otherwise the
 * page has none: `{ repo, pr: null, issues: [] }`. Refuses texts whose `"issues"` is not a list.
 * @param {{ pr?: string | null, issues?: string[], texts?: object, reused?: object | null, repo: string | null }} o
 * @param get reads a GitHub API path (`ghGet`; a stub in the tests)
 */
export function headerLinks({ pr = null, issues = [], texts = {}, reused = null, repo }, get = ghGet) {
	const p = pr ?? texts.pr ?? null, listed = issues.length > 0 ? issues : texts.issues ?? [];
	if (!Array.isArray(listed)) throw new Error(`refused: the texts' "issues" must be a list of numbers, not ${JSON.stringify(listed)}`);
	if (p === null && listed.length === 0) return reused ?? { repo, pr: null, issues: [] };
	return linksOf({ repo, pr: p, issues: listed }, get);
}

/**
 * The page: the template with the data and texts put in. `viewer` is the bundled scene viewer (`bundleSceneViewer()`),
 * needed when the data has a `sceneFile`: it is put in as the text of an inline script (`inlineScript`). It was a
 * base64 `data:` URL before, which claude.ai's content security policy refuses for scripts (only inline scripts and
 * a few CDNs may run there), so the published page showed "the glTF viewer did not load".
 */
export function page(data, texts, template = readFileSync(path.join(here, 'page.html'), 'utf8'), viewer = null, configured = null, preview = null) {
	if (data && data.sceneFile && viewer === null) throw new Error('the data has a scene file: give the bundled viewer (bundleSceneViewer())');
	if (data && data.preview && preview === null) throw new Error('the data has a preview band: give its script (previewBand())');
	if (data && data.configurator && configured === null) throw new Error('the data has a configurator: give its libraries and script (configurator())');
	for (const [ name, on ] of [ [ 'change', !!(data && data.change) ], [ 'parts', !(data && data.change && !data.change.parts) ], [ 'configurator', !!(data && data.configurator) ], [ 'preview', !!(data && data.preview) ], [ 'scene-file', !!(data && data.sceneFile) ], [ 'scenes', !!(data && data.scenes) ], [ 'speed', !!(data && data.speed) ], [ 'opening', !!(data && data.opening) ], [ 'times', !!(data && data.times) ], [ 'screens', !!(data && data.screens) ], [ 'rule-demo', !!(data && data.ruleDemo) ], [ 'mask-demo', !!(data && data.maskDemo) ], [ 'same-twice', !!(data && data.sameTwice) ] ]) template = template.replace(on ? KEEP(name) : BLOCK(name), '');
	// one pass over the template, with a replacer function: a value that holds `__DATA__`, `__TITLE__` or `$&` is put
	// in as it is and never read again
	const put = {
		__TITLE__: () => escapeHtml((texts.title || 'Check page') + (data && data.links && data.links.pr ? ` (#${data.links.pr.number})` : '')),
		__DATA__: () => scriptJson({ data, texts }),
		__VIEWER__: () => inlineScript(viewer || ''),
		__CONFIGURATOR__: () => configured === null ? '' : configuratorScripts(configured),
		__PREVIEW__: () => preview === null ? '' : `<script>${preview}</script>\n<script>\nwindow.previewBand = PreviewBand.start(JSON.parse(document.getElementById('data').textContent).data.preview);\n</script>`,
	};
	const html = template.replace(/__TITLE__|__DATA__|__VIEWER__|__CONFIGURATOR__|__PREVIEW__/g, k => put[k]());
	if (!(data && data.configurator)) return html;
	// the configurator states the page's size: the placeholder in the data becomes the size, padded to its own length
	const at = html.indexOf(PAGE_BYTES);
	if (at < 0 || html.indexOf(PAGE_BYTES, at + 1) >= 0) throw new Error('the page holds the size placeholder other than once');
	const bytes = String(Buffer.byteLength(html)).padEnd(PAGE_BYTES.length, ' ');
	return html.slice(0, at) + bytes + html.slice(at + PAGE_BYTES.length);
}

/**
 * The pictures band's data (#194, D-02): the record screens.mjs wrote (`screens.json`), with each pair's pictures read
 * from the files it names (relative to it) and put in as base64 (`beforePng`, `afterPng`: the files' exact bytes). The
 * count of differing pixels is computed again here from those bytes, with png.mjs, and a record whose count disagrees
 * is refused, naming the sample; a pair that differs gets its difference picture (`diffPng`). The owner's rule (a) is
 * computed again too (png.mjs `compareRule`), and a record whose rule counts disagree is refused, naming the sample; a pair
 * with a differing pixel gets the rule's picture (`rulePng`, failing pixels circled) and its differing pixels (`pixels`).
 * A pair shot with its mask (#413, `screens.mjs --mask lines`) gets `mask`: the mask is computed again here from the two
 * lines-alone pictures the record names (png.mjs `maskOf`), a record whose mask count disagrees is refused, and the
 * pair's differing pixels are counted inside and outside it (`maskCompare`: `inside`, `outside`, the first 200 outside
 * pixels, and the mask's picture, `png`). No mask file is read: a mask is always the difference of the lines pictures.
 * @param file the path of screens.json
 */
export function screensData(file) {
	const record = JSON.parse(readFileSync(file, 'utf8'));
	const dir = path.dirname(path.resolve(file));
	const read = rel => {
		const p = path.resolve(dir, rel);
		if (p !== dir && !p.startsWith(dir + path.sep)) throw new Error(`refused: screens.json names ${rel}, outside its own folder`);
		return readFileSync(p);
	};
	const apps = record.apps.map(a => ({ app: a.app, samples: a.samples.map(s => {
		if (s.missing) return { id: s.id, title: s.title, missing: s.missing };
		if (s.refused) return { id: s.id, title: s.title, refused: s.refused };
		const bytes = { before: read(s.before), after: read(s.after) };
		const pics = { before: decode(bytes.before), after: decode(bytes.after) };
		const sized = pics.before.width === pics.after.width && pics.before.height === pics.after.height;
		const d = sized ? diff(pics.before, pics.after) : null;
		const differing = d === null ? pics.after.width * pics.after.height : d.count;
		if (differing !== s.differing) throw new Error(`refused: screens.json says ${s.differing} pixels differ for ${a.app} "${s.title}", but its pictures differ in ${differing}`);
		const r = sized ? compareRule(pics.before, pics.after) : null, rule = r === null ? null : ruleCounts(r);
		if (JSON.stringify(rule) !== JSON.stringify(s.rule ?? null)) throw new Error(`refused: screens.json gives the rule's counts ${JSON.stringify(s.rule ?? null)} for ${a.app} "${s.title}", but its pictures give ${JSON.stringify(rule)}`);
		let mask = null;
		if (s.mask && s.mask.refused) mask = { kind: s.mask.kind, refused: String(s.mask.refused) };
		else if (s.mask) {
			if (!sized) throw new Error(`refused: screens.json gives a mask for ${a.app} "${s.title}", whose pictures differ in size`);
			// the lines pictures are read only from the names screens.mjs gives them, and never from the pair's own pictures
			for (const side of [ 'before', 'after' ]) if (s.mask[side] !== `${a.app}/${s.id}.${side}.lines.png`) throw new Error(`refused: screens.json names ${JSON.stringify(s.mask[side])} as the ${side} lines picture of ${a.app} "${s.title}", not ${a.app}/${s.id}.${side}.lines.png`);
			const lineBytes = { before: read(s.mask.before), after: read(s.mask.after) };
			if (lineBytes.before.equals(bytes.before) || lineBytes.after.equals(bytes.after)) throw new Error(`refused: a lines picture of ${a.app} "${s.title}" is its own picture, not its lines alone`);
			const lines = { before: decode(lineBytes.before), after: decode(lineBytes.after) };
			for (const side of [ 'before', 'after' ]) if (lines[side].width !== pics.after.width || lines[side].height !== pics.after.height) throw new Error(`refused: the ${side} lines picture of ${a.app} "${s.title}" is ${lines[side].width} by ${lines[side].height}, its pictures ${pics.after.width} by ${pics.after.height}`);
			const m = maskOf(lines.before, lines.after);
			if (m.pixels !== s.mask.pixels) throw new Error(`refused: screens.json says the mask of ${a.app} "${s.title}" holds ${s.mask.pixels} pixels, but its lines pictures differ in ${m.pixels}`);
			const c = maskCompare(pics.before, pics.after, m.mask);
			mask = { kind: s.mask.kind, pixels: m.pixels, inside: c.inside, outside: c.outside, outsidePixels: c.outsidePixels.slice(0, MAX_LISTED), png: encode(c.image).toString('base64') };
		}
		return { id: s.id, title: s.title, rule, mask, pixels: r !== null && r.differing > 0 ? r.pixels.slice(0, MAX_LISTED) : null, rulePng: r !== null && r.differing > 0 ? encode(r.image).toString('base64') : null, width: pics.after.width, height: pics.after.height, differing, sizes: sized ? null : `${pics.before.width} by ${pics.before.height} before, ${pics.after.width} by ${pics.after.height} after`,
			beforePng: bytes.before.toString('base64'), afterPng: bytes.after.toString('base64'), diffPng: d !== null && d.count > 0 ? encode(d.image).toString('base64') : null };
	}) }));
	return { chrome: record.chrome, beforeChrome: record.beforeChrome ?? null, flags: record.flags, window: record.window, repeat: record.repeat ?? 1, made: record.made, before: record.before, after: record.after, levels: LEVELS, apps };
}

/** The differing pixels listed under a pair on the page, at most (the full list is in the run's `<id>.rule.json`). */
const MAX_LISTED = 200;

/**
 * The explanations of differing pairs (#195, D-31; `--explain`): the file maps `"<app>:<id>"` to `{ cause, trace }`, both
 * text. Each is put under its pair in the pictures bands (`explain` on the sample). Returns the offending lines that
 * `--require-explained` refuses on: a pair with a differing pixel and no explanation, an explanation with no cause or no
 * trace, and an explanation naming a pair that has none (a stale entry). Refuses a file that is not such a map.
 *
 * An explanation may also declare its pair's difference approved (#413): `"expected": { "check": <the owner's approved
 * check that names this difference, quoted>, "mask": "lines" }`. The pair then gets `expected` (`expectedVerdict`): it
 * passes as expected only when its mask was shot and every differing pixel lies inside it. A declaration with no check,
 * another mask, or a mask other than the one shot is an offending line; a failing verdict is `ruleFailures`'s.
 * @param bands the pictures bands' data (`screensData`'s), each with its apps and samples
 * @param explain the parsed explanations file
 * @param name the file's name, for the lines
 */
export function applyExplanations(bands, explain, name) {
	if (explain === null || typeof explain !== 'object' || Array.isArray(explain)) throw new Error(`refused: ${name} is not a map of "<app>:<id>" to { cause, trace }`);
	const bad = [], differs = new Set(), seen = new Set();
	for (const band of bands) for (const a of band.apps) for (const s of a.samples) {
		const key = `${a.app}:${s.id}`;
		seen.add(key);
		// a pair missing from one build was not compared: like a pair that differs, it needs its written reason
		const n = s.refused ? null : s.missing ? -1 : s.differing;
		if (n !== null && n !== 0) differs.add(key);
		const e = explain[key];
		if (e !== undefined) s.explain = { cause: String(e.cause ?? ''), trace: String(e.trace ?? '') };
		if (e !== undefined && e.expected !== undefined) {
			const x = e.expected;
			if (x === null || typeof x !== 'object' || typeof x.check !== 'string' || !x.check.trim()) bad.push(`${name} expects ${key} to differ without quoting the owner's approved check that names it ("check")`);
			else if (x.mask !== 'lines') bad.push(`${name} expects ${key} to differ inside the mask ${JSON.stringify(x.mask)}; the only mask is "lines"`);
			else if (s.mask && s.mask.kind !== x.mask) bad.push(`${name} expects ${key} inside the mask "${x.mask}", but its mask was shot as "${s.mask.kind}"`);
			// a pair missing from one build cannot be judged; one that does not differ is named as a stale entry below
			else if (n !== null && n < 0) bad.push(`${name} expects ${key} to differ, but it is not in the ${s.missing} build, so nothing was compared`);
			else if (n !== null && n !== 0) s.expected = { check: x.check, mask: x.mask, ...expectedVerdict(s) };
		}
		if (n !== null && n !== 0) {
			if (e === undefined) bad.push(n < 0 ? `${key} is not in the ${s.missing} build, so nothing was compared, and has no explanation in ${name}` : `${key} differs by ${n} pixels and has no explanation in ${name}`);
			else if (!s.explain.cause.trim() || !s.explain.trace.trim()) bad.push(`${name} explains ${key} without both a cause and a trace`);
		}
	}
	for (const key of Object.keys(explain)) if (!differs.has(key)) bad.push(`${name} explains ${key}, which does not differ${seen.has(key) ? '' : ' (no such pair)'}`);
	return bad;
}

/**
 * The verdict of a pair declared expected (#413): `{ pass, inside, outside, outsidePixels, why }`. It passes only when the
 * pair was compared (shot on both builds, at one size), its mask was shot, and not one differing pixel lies outside the
 * mask. Outside the mask nothing is forgiven: one pixel of 1 level fails it, even one that rule (a) would call faint.
 * @param s a sample of `screensData`
 */
export function expectedVerdict(s) {
	const no = why => ({ pass: false, inside: 0, outside: null, outsidePixels: [], why });
	if (s.refused) return no('it could not be shot');
	if (s.missing) return no(`it is not in the ${s.missing} build`);
	if (s.sizes) return no(`its pictures differ in size (${s.sizes})`);
	if (!s.mask) return no('its mask was not shot (screens.mjs --mask lines)');
	if (s.mask.refused) return no(`its mask could not be shot: ${s.mask.refused}`);
	const where = s.mask.outsidePixels.map(p => `(${p.x}, ${p.y})`).join(', ') + (s.mask.outside > s.mask.outsidePixels.length ? `, and ${s.mask.outside - s.mask.outsidePixels.length} more` : '');
	return { pass: s.mask.outside === 0, inside: s.mask.inside, outside: s.mask.outside, outsidePixels: s.mask.outsidePixels,
		why: s.mask.outside === 0 ? null : `${s.mask.outside === 1 ? '1 differing pixel lies' : s.mask.outside + ' differing pixels lie'} outside its mask: ${where}` };
}

/**
 * The pairs that fail the owner's rule (a) and so fail the page (#195, issuecomment-7679926338: "any pixel past that, or
 * any difference wider than a 1-pixel edge, fails the page"), one line each: a pair whose rule verdict fails, a pair whose
 * pictures differ in size (the rule cannot be computed, and the pictures are not the same), and a pair that could not be
 * shot. An explanation never makes such a pair pass: `--require-explained` refuses to build while one is left, and without
 * it the page shows the failing verdict at the top of its pictures band. A pair declared expected (#413, `expected` set by
 * `applyExplanations`) is judged by its mask instead of rule (a): it is left out when every differing pixel lies inside
 * the mask, and fails, naming the pixels outside, when one does not. A pair that is not declared expected is judged by
 * rule (a) as before, whatever mask it has.
 * @param bands the pictures bands' data (`screensData`'s), each with its apps and samples
 */
export function ruleFailures(bands) {
	const out = [];
	for (const band of bands) for (const a of band.apps) for (const s of a.samples) {
		const key = `${a.app}:${s.id}`;
		if (s.refused) out.push(`${key} could not be shot, so rule (a) was not computed: ${s.refused}`);
		else if (s.missing) continue;
		else if (s.sizes) out.push(`${key} fails rule (a): the pictures differ in size (${s.sizes})`);
		else if (s.expected) { if (!s.expected.pass) out.push(`${key} was declared expected, but ${s.expected.why}`); }
		else if (s.rule && !s.rule.pass) out.push(`${key} fails rule (a): ${s.rule.failing} failing pixels (${s.rule.over} over ${band.levels ?? LEVELS} levels, ${s.rule.offEdge} off an edge, ${s.rule.wide} wider than 1 pixel)`);
	}
	return out;
}

/**
 * The band "The pixel rule, computed" (`--rule-demo`): the rule's numbers and png.mjs `ruleDemo()`'s four hand-made pairs,
 * each with its pictures, the rule's counts computed here by `compareRule`, and the rule's picture.
 */
export function ruleDemoData() {
	return { levels: LEVELS, edgeStep: EDGE_STEP, pairs: ruleDemo().map(p => {
		const r = compareRule(p.before, p.after);
		return { id: p.id, title: p.title, width: p.after.width, height: p.after.height, rule: ruleCounts(r), beforePng: encode(p.before).toString('base64'), afterPng: encode(p.after).toString('base64'), rulePng: encode(r.image).toString('base64') };
	}) };
}

/**
 * The band "An approved difference, inside its mask" (`--mask-demo`, #413): png.mjs `maskDemo()`'s two hand-made pairs,
 * each judged by the same code as the apps' pairs (`maskOf`, `maskCompare`, `expectedVerdict`), with its pictures, the
 * lines-alone picture after, and the mask's picture.
 */
export function maskDemoData() {
	return { pairs: maskDemo().map(p => {
		const m = maskOf(p.linesBefore, p.linesAfter), c = maskCompare(p.before, p.after, m.mask);
		const v = expectedVerdict({ mask: { kind: 'lines', pixels: m.pixels, inside: c.inside, outside: c.outside, outsidePixels: c.outsidePixels } });
		return { id: p.id, title: p.title, width: p.after.width, height: p.after.height, differing: c.differing, mask: m.pixels, verdict: v,
			beforePng: encode(p.before).toString('base64'), afterPng: encode(p.after).toString('base64'), linesPng: encode(p.linesAfter).toString('base64'), maskPng: encode(c.image).toString('base64') };
	}) };
}

/**
 * The table of a run that pictured one build against itself (`--same-twice`, #169's determinism): per sample its counts,
 * read through `screensData` (so recounted and refused as the pictures band is), without the pictures themselves, and the
 * times of its pictures from the record (`ms`: every shot's, from starting its browser to the settled picture, in ms).
 */
export function sameTwiceData(file) {
	const record = JSON.parse(readFileSync(file, 'utf8')), d = screensData(file);
	if (d.before.commit.sha !== d.after.commit.sha) throw new Error(`refused: ${path.basename(file)} compares ${d.before.commit.short} with ${d.after.commit.short}, not one build with itself`);
	// a record of two browsers (`--before-chrome`, #317) is one build in two browsers, not one build pictured twice in one
	if (d.beforeChrome !== null) throw new Error(`refused: ${path.basename(file)} pictures its before side in ${d.beforeChrome} and its after side in ${d.chrome}: it is not one build in one browser; give it with --screens`);
	const ms = new Map(record.apps.flatMap(a => a.samples.map(s => [ `${a.app}:${s.id}`, s.shotMs ? [ ...s.shotMs.before, ...s.shotMs.after ] : null ])));
	return { chrome: d.chrome, flags: d.flags, repeat: d.repeat, made: d.made, commit: d.after.commit, apps: d.apps.map(a => ({ app: a.app, samples: a.samples.map(s => ({ id: s.id, title: s.title, missing: s.missing, refused: s.refused, differing: s.differing, sizes: s.sizes, rule: s.rule, ms: ms.get(`${a.app}:${s.id}`) ?? null })) })) };
}

/**
 * The opening band's data (#541): the record `scripts/speed/opening.mjs --out` wrote. Each side's medians are computed
 * again from its runs, and a record whose medians differ from its runs, whose moments are not in the engine's order
 * (first piece <= all built <= first piece sharp <= all sharp) or not positive, is refused, naming the sample.
 * @param file the path of opening.json
 * @returns `{ after, before, rows: [{ title, refused } | { title, after, before }] }` (`before` null when the record has none)
 */
export function openingData(file) {
	const record = JSON.parse(readFileSync(file, 'utf8')), name = path.basename(file);
	if (!record.after || !Array.isArray(record.rows)) throw new Error(`refused: ${name} is not a record of scripts/speed/opening.mjs (no after commit or rows)`);
	const side = (row, k) => {
		const s = row[k];
		if (s === null || s === undefined) return null;
		if (!Array.isArray(s.runs) || s.runs.length === 0) throw new Error(`refused: ${name} gives no runs for "${row.title}" (${k})`);
		for (const m of s.runs) {
			const xs = MOMENTS.map(x => m[x]);
			if (!xs.every(x => typeof x === 'number' && Number.isFinite(x) && x > 0)) throw new Error(`refused: ${name} gives a moment that is not a positive time for "${row.title}" (${k})`);
			if (xs.some((x, i) => i > 0 && x < xs[i - 1])) throw new Error(`refused: ${name} gives moments out of the engine's order for "${row.title}" (${k}): ${MOMENTS.join(' <= ')}`);
		}
		const again = Object.fromEntries(MOMENTS.map(x => [ x, median(s.runs.map(m => m[x])) ]));
		for (const x of MOMENTS) if (again[x] !== s.median?.[x]) throw new Error(`refused: ${name} gives ${x} ${s.median?.[x]} for "${row.title}" (${k}), but its runs give ${again[x]}`);
		return { outputs: s.outputs, failed: s.failed ?? [], runs: s.runs.length, median: again };
	};
	const rows = record.rows.map(r => r.refused ? { title: r.title, refused: r.refused } : { title: r.title, after: side(r, 'after'), before: record.before ? side(r, 'before') : null });
	return { after: record.after, before: record.before ?? null, rows };
}

/**
 * The browser's speed band's data (#194, D-07, plan 02-08): the record `screens.mjs --time` wrote (`times.json`). Each
 * row's verdict is computed again here from its runs (`timeRow` on the two builds' times and the Node scene time it
 * names, in the run order the record names: `order`, or `alternating` for a record from before it was kept), and a record
 * whose medians, added time, share or verdict disagree is refused, naming the row.
 * @param file the path of times.json
 */
export function timesData(file) {
	const record = JSON.parse(readFileSync(file, 'utf8'));
	const ordered = record.order ?? 'alternating';
	// a record of no row at all says nothing ("All 0 rows are within" would read as a pass); one of refused rows only
	// lists them. A self-test that is there is checked either way (#353): a failed one is never shown under the band.
	// (the self-test first: a failed one leaves no row, and its reason is the one to read)
	if (record.selfTest != null || (Array.isArray(record.rows) && record.rows.some(r => !r.refused))) {
		const why = selfTestRefusal(record.selfTest, 'times.json', orderOf(ordered));
		if (why !== null) throw new Error(`refused: ${why}`);
	}
	if (!Array.isArray(record.rows) || record.rows.length === 0) throw new Error('refused: times.json has no row: nothing was timed');
	for (const r of record.rows) {
		if (r.refused) continue;
		const again = timeRow({ before: r.before.all, after: r.after.all, sceneMs: r.sceneMs, limit: record.limit, order: ordered });
		for (const k of [ 'runs', 'added', 'share', 'ok', 'diff' ]) {
			if (again[k] !== r[k]) throw new Error(`refused: times.json gives ${k} ${JSON.stringify(r[k])} for ${r.app} "${r.title}", but its runs give ${JSON.stringify(again[k])}`);
		}
		for (const side of [ 'before', 'after' ]) if (again[side].median !== r[side].median) throw new Error(`refused: times.json gives the ${side} median ${r[side].median} for ${r.app} "${r.title}", but its runs give ${again[side].median}`);
		if (JSON.stringify(again.orders) !== JSON.stringify(r.orders)) throw new Error(`refused: times.json gives orders ${JSON.stringify(r.orders)} for ${r.app} "${r.title}", but its runs give ${JSON.stringify(again.orders)}`);
	}
	return record;
}

/**
 * Why a record's self-test (speed.mjs `selfTestSummary` of its `selfTest` records, screens.mjs's for `--time`) cannot
 * stand behind its verdicts, or null: there must be one, with at least one sample, each sample's orders and verdict are
 * computed again from its runs (made in the run order `ord`, speed.mjs `order` by default) with the tolerance of this
 * checkout, and every one must pass.
 */
export function selfTestRefusal(t, name, ord = order) {
	if (t == null || !Array.isArray(t.rows) || t.rows.length === 0) return `${name} has no self-test (the after build timed against itself), so its verdicts cannot be read`;
	if (t.tol !== SELF_TEST_TOL) return `${name}'s self-test was judged with a tolerance of ${t.tol}, not ${SELF_TEST_TOL}`;
	for (const r of t.rows) {
		const again = balanced(r.before.all, r.after.all, ord), verdict = selfTestVerdict({ beforeFirst: again.beforeFirst, afterFirst: again.afterFirst });
		if (r.tol !== SELF_TEST_TOL || verdict.beforeFirst !== r.beforeFirst || verdict.afterFirst !== r.afterFirst || verdict.ok !== r.ok) return `${name}'s self-test on "${r.title}" gives ${JSON.stringify([ r.beforeFirst, r.afterFirst, r.ok ])}, but its runs give ${JSON.stringify([ verdict.beforeFirst, verdict.afterFirst, verdict.ok ])}`;
	}
	const ok = t.rows.every(r => r.ok);
	if (ok !== t.ok) return `${name}'s self-test says ok ${t.ok}, but its samples say ${ok}`;
	if (!ok) return `${name}'s self-test failed: ${t.rows.filter(r => !r.ok).map(r => `"${r.title}": ${r.why}`).join('; ')}`;
	return null;
}

/**
 * The Node speed band's data (#194, D-07, plan 02-08): the record speed.mjs wrote (`speed.json`). Each timed row's verdict
 * is computed again from its runs (speed.mjs `balanced` on the two builds' times), and a record whose added time, verdict
 * or orders disagree is refused, naming the row (a record of an odd count of runs is refused by `balanced` itself).
 * @param file the path of speed.json
 */
export function speedData(file) {
	const record = JSON.parse(readFileSync(file, 'utf8'));
	if (record.samples.some(r => r.edit !== null)) {
		const why = selfTestRefusal(record.selfTest, 'speed.json');
		if (why !== null) throw new Error(`refused: ${why}`);
	}
	for (const r of record.samples) {
		if (r.edit === null) continue;
		const again = balanced(r.before.all, r.after.all), orders = { beforeFirst: again.beforeFirst, afterFirst: again.afterFirst };
		if (again.added !== r.added || (again.added <= record.limit) !== r.addedOk) throw new Error(`refused: speed.json gives added ${r.added} for "${r.title}", but its runs give ${again.added}`);
		if (JSON.stringify(orders) !== JSON.stringify(r.orders)) throw new Error(`refused: speed.json gives orders ${JSON.stringify(r.orders)} for "${r.title}", but its runs give ${JSON.stringify(orders)}`);
	}
	return record;
}

/** Why data measured earlier cannot be used for the checkout at `root`, or null when it can. */
export function reuseRefusal(data, head) {
	if (!data || !data.commit || data.commit.sha !== head) {
		return `the data was measured at ${data && data.commit ? data.commit.short : 'no commit'}, not at HEAD ${head.slice(0, 7)}: measure again`;
	}
	return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		const argv = process.argv.slice(2), rest = [];
		const opt = { texts: null, out: null, onto: null, data: null, 'data-out': null, 'gate-log': null, speed: null, opening: null, times: null, screens: null, explain: null, 'same-twice': null, 'preview-pictures': null, 'preview-live': null, pr: null, repo: null };
		const configured = [], issues = [];
		const flags = { 'require-explained': false, 'rule-demo': false, 'mask-demo': false, parts: false };
		for (let i = 0; i < argv.length; i++) {
			const k = argv[i].slice(2);
			if (argv[i] === '--configurator') configured.push(argv[++i]);
			else if (argv[i] === '--issue' || argv[i] === '--pr' || argv[i] === '--repo') {
				const v = argv[++i];
				if (v === undefined || v.startsWith('--')) throw new Error(`refused: ${argv[i - 1]} needs a value`);
				if (argv[i - 1] === '--issue') issues.push(v); else opt[k] = v;
			}
			else if (argv[i].startsWith('--') && k in flags) flags[k] = true;
			else if (argv[i].startsWith('--') && k in opt) opt[k] = argv[++i];
			else rest.push(argv[i], ...(argv[i] === '--before' || argv[i] === '--root' || argv[i] === '--scene-file' ? [ argv[++i] ] : []));
		}
		if (!opt.texts || !opt.out) throw new Error('give --texts <texts.json> and --out <page.html>');
		const texts = JSON.parse(readFileSync(opt.texts, 'utf8'));
		const at = k => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
		const root = path.resolve(at('--root') ?? process.cwd());
		// the header's links are read from GitHub before anything is measured, so that a wrong number costs no run; data
		// measured earlier keeps its own links when neither the options nor the texts give any
		const links = headerLinks({ pr: opt.pr, issues, texts, reused: opt.data ? JSON.parse(readFileSync(opt.data, 'utf8')).links ?? null : null, repo: opt.repo ?? githubRepoOf(root) });
		// the change is not read for data measured earlier (`--data` describes its own page), and a missing default base
		// leaves the page as it was before #364; a base given with --onto that git cannot find is refused
		const change = opt.data ? null : changeOf(root, opt.onto ?? 'origin/main', { required: opt.onto !== null });
		const docsPage = change !== null && change.docsOnly && !flags.parts;
		let data;
		if (docsPage) {
			if (change.dirty.length > 0) throw new Error(`refused: the tree has uncommitted changes (${change.dirty.length}): commit them, so the page describes a commit (${root})`);
			const unused = [ ...rest.filter((a, i) => a !== '--root' && rest[i - 1] !== '--root'), ...configured.map(c => `--configurator ${c}`) ];
			if (unused.length > 0) console.error(`docs only: no parts are built, so these are not used (give --parts to build them): ${unused.join(' ')}`);
			data = { commit: commitOf(root), before: null, sameCommit: false, gate: null, docs: [] };
		} else if (opt.data) {
			data = JSON.parse(readFileSync(opt.data, 'utf8'));
			const at = rest.indexOf('--root'), root = path.resolve(at >= 0 ? rest[at + 1] : process.cwd());
			const why = reuseRefusal(data, commitOf(root).sha);
			if (why !== null) throw new Error(`refused: ${why}`);
		} else data = (await run(rest, { docsOptional: configured.length > 0 || !!opt['preview-pictures'] || !!opt['preview-live'] })).data;
		if (change !== null && change.docsOnly) data.change = { onto: change.onto, base: change.base, files: change.files, parts: !docsPage };
		let cfg = null;
		if (configured.length > 0 && !docsPage) {
			cfg = await configurator({ root, before: at('--before'), docs: configured });
			data.configurator = cfg.data;
		}
		let pv = null;
		if ((opt['preview-pictures'] || opt['preview-live']) && !docsPage) {
			pv = await previewBand({ root, pictures: opt['preview-pictures'], live: opt['preview-live'] });
			data.preview = pv.data;
		} else if (data.preview && !docsPage) pv = { data: data.preview, script: await previewScript(root) };
		if (opt['gate-log']) {
			// a docs-only run's result goes with the change, which only a docs-only page has; test counts stay where they were
			const g = { ...gateOf(readFileSync(opt['gate-log'], 'utf8'), change, data.commit, root), log: path.basename(opt['gate-log']) };
			if (g.docsOnly) data.change.gate = g; else data.gate = g;
		}
		if (opt.speed) data.speed = speedData(opt.speed);
		if (opt.opening) data.opening = openingData(opt.opening);
		if (opt.times) data.times = timesData(opt.times);
		if (opt.screens) data.screens = screensData(opt.screens);
		if (opt['same-twice']) data.sameTwice = sameTwiceData(opt['same-twice']);
		if (flags['rule-demo']) data.ruleDemo = ruleDemoData();
		if (flags['mask-demo']) data.maskDemo = maskDemoData();
		if (flags['require-explained'] && !opt.explain) throw new Error('refused: --require-explained needs --explain <explain.json> (an empty {} when nothing differs)');
		if (opt.explain) {
			const bands = [ data.screens, data.sameTwice ].filter(b => b);
			const bad = applyExplanations(bands, JSON.parse(readFileSync(opt.explain, 'utf8')), path.basename(opt.explain));
			data.explained = { file: path.basename(opt.explain), required: flags['require-explained'] };
			const fails = ruleFailures(bands);
			if (flags['require-explained'] && bad.length + fails.length > 0) throw new Error(`refused (--require-explained):\n${[ ...fails, ...bad ].join('\n')}`);
			for (const line of [ ...fails, ...bad ]) console.error(`warning: ${line}`);
		} else for (const line of ruleFailures([ data.screens, data.sameTwice ].filter(b => b))) console.error(`warning: ${line}`);
		if (data.sameCommit) console.error(`warning: the before build is the same commit (${data.commit.short}); nothing is compared`);
		data.links = links;
		if (opt['data-out']) writeFileSync(opt['data-out'], JSON.stringify(data));
		const html = page(data, texts, undefined, data.sceneFile ? await bundleSceneViewer() : null, cfg, pv === null ? null : pv.script);
		writeFileSync(opt.out, html);
		console.error(`check page written to ${opt.out} (commit ${data.commit.short}${data.links.pr ? `, pull request #${data.links.pr.number}` : ', no pull request yet: give --pr <n> once it is open'})`);
		if (cfg !== null) {
			const k = n => `${(n / 1024).toFixed(0)} KB`, z = cfg.data.sizes;
			console.error(`page size: ${k(Buffer.byteLength(html))} (${Buffer.byteLength(html)} bytes); configurator: ${cfg.data.builds.map(b => `${b.side} library ${k(z.bundles[b.side])}`).join(', ')}, documents ${k(z.docs)}, band script ${k(z.ui)}`);
		}
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
