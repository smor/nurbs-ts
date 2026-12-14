// Builds a pull request's check page (#278): one self-contained HTML file from the measured data and a small JSON
// of hand-written texts. See docs/check-pages.md.
//
//   npm run check-page -- --texts texts.json --out page.html [--before <root>] [--gate-log gate.log] [--data-out data.json] [--scenes] [--scene-file doc.graph.json] [--speed speed.json] [--times times.json] [--screens screens.json] doc.graph.json[:outs] ...
//   npm run check-page -- --texts texts.json --out page.html --data data.json [--gate-log gate.log]
//
// With either form: `--explain <explain.json> [--require-explained]` puts each pair's written cause and trace under it
// and, with --require-explained, refuses to build while a pair with a differing pixel has none or an explanation names a
// pair with none (#195, D-31); `--rule-demo` adds the band that shows the owner's pixel rule (a) computed on four
// hand-made pairs; `--same-twice <screens.json>` adds the table of a run that pictured one build against itself (#169).
//
// The first form measures the documents with data.mjs (refusing a dirty tree or a stale build); the second reuses
// data that data.mjs wrote, only when it was measured at HEAD. `--gate-log` reads the test counts from the log of a
// gate run (mocha's "N passing" lines), so they are not typed by hand either. The texts JSON holds:
//   { "title", "finding", "notChecked": [..], "verdict", "gate": "<what ran, what did not>",
//     "howToTry": { "intro", "commands", "then" }, "labels": { "<output>": "<name shown>" } }
// Every value is shown as text: the page sets it with textContent, and the JSON is escaped so that no value can
// close the script element that carries it.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PACKAGE_ALIAS } from '../bundle-alias.mjs';
import { commitOf, parseGateLog, run } from './data.mjs';
import { EDGE_STEP, LEVELS, compareRule, decode, diff, encode, ruleDemo } from './png.mjs';
import { ruleCounts, timeRow } from './screens.mjs';
import { SELF_TEST_TOL, balanced, order, orderOf, selfTestVerdict } from './speed.mjs';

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
 * The page: the template with the data and texts put in. `viewer` is the bundled scene viewer (`bundleSceneViewer()`),
 * needed when the data has a `sceneFile`: it is put in as the text of an inline script (`inlineScript`). It was a
 * base64 `data:` URL before, which claude.ai's content security policy refuses for scripts (only inline scripts and
 * a few CDNs may run there), so the published page showed "the glTF viewer did not load".
 */
export function page(data, texts, template = readFileSync(path.join(here, 'page.html'), 'utf8'), viewer = null) {
	if (data && data.sceneFile && viewer === null) throw new Error('the data has a scene file: give the bundled viewer (bundleSceneViewer())');
	for (const [ name, on ] of [ [ 'scene-file', !!(data && data.sceneFile) ], [ 'scenes', !!(data && data.scenes) ], [ 'speed', !!(data && data.speed) ], [ 'times', !!(data && data.times) ], [ 'screens', !!(data && data.screens) ], [ 'rule-demo', !!(data && data.ruleDemo) ], [ 'same-twice', !!(data && data.sameTwice) ] ]) template = template.replace(on ? KEEP(name) : BLOCK(name), '');
	// one pass over the template, with a replacer function: a value that holds `__DATA__`, `__TITLE__` or `$&` is put
	// in as it is and never read again
	const put = {
		__TITLE__: () => escapeHtml(texts.title || 'Check page'),
		__DATA__: () => scriptJson({ data, texts }),
		__VIEWER__: () => inlineScript(viewer || ''),
	};
	return template.replace(/__TITLE__|__DATA__|__VIEWER__/g, k => put[k]());
}

/**
 * The pictures band's data (#194, D-02): the record screens.mjs wrote (`screens.json`), with each pair's pictures read
 * from the files it names (relative to it) and put in as base64 (`beforePng`, `afterPng`: the files' exact bytes). The
 * count of differing pixels is computed again here from those bytes, with png.mjs, and a record whose count disagrees
 * is refused, naming the sample; a pair that differs gets its difference picture (`diffPng`). The owner's rule (a) is
 * computed again too (png.mjs `compareRule`), and a record whose rule counts disagree is refused, naming the sample; a pair
 * with a differing pixel gets the rule's picture (`rulePng`, failing pixels circled) and its differing pixels (`pixels`).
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
		return { id: s.id, title: s.title, rule, pixels: r !== null && r.differing > 0 ? r.pixels.slice(0, MAX_LISTED) : null, rulePng: r !== null && r.differing > 0 ? encode(r.image).toString('base64') : null, width: pics.after.width, height: pics.after.height, differing, sizes: sized ? null : `${pics.before.width} by ${pics.before.height} before, ${pics.after.width} by ${pics.after.height} after`,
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
		if (n !== null && n !== 0) {
			if (e === undefined) bad.push(n < 0 ? `${key} is not in the ${s.missing} build, so nothing was compared, and has no explanation in ${name}` : `${key} differs by ${n} pixels and has no explanation in ${name}`);
			else if (!s.explain.cause.trim() || !s.explain.trace.trim()) bad.push(`${name} explains ${key} without both a cause and a trace`);
		}
	}
	for (const key of Object.keys(explain)) if (!differs.has(key)) bad.push(`${name} explains ${key}, which does not differ${seen.has(key) ? '' : ' (no such pair)'}`);
	return bad;
}

/**
 * The pairs that fail the owner's rule (a) and so fail the page (#195, issuecomment-7679926338: "any pixel past that, or
 * any difference wider than a 1-pixel edge, fails the page"), one line each: a pair whose rule verdict fails, a pair whose
 * pictures differ in size (the rule cannot be computed, and the pictures are not the same), and a pair that could not be
 * shot. An explanation never makes such a pair pass: `--require-explained` refuses to build while one is left, and without
 * it the page shows the failing verdict at the top of its pictures band.
 * @param bands the pictures bands' data (`screensData`'s), each with its apps and samples
 */
export function ruleFailures(bands) {
	const out = [];
	for (const band of bands) for (const a of band.apps) for (const s of a.samples) {
		const key = `${a.app}:${s.id}`;
		if (s.refused) out.push(`${key} could not be shot, so rule (a) was not computed: ${s.refused}`);
		else if (s.missing) continue;
		else if (s.sizes) out.push(`${key} fails rule (a): the pictures differ in size (${s.sizes})`);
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
 * The browser's speed band's data (#194, D-07, plan 02-08): the record `screens.mjs --time` wrote (`times.json`). Each
 * row's verdict is computed again here from its runs (`timeRow` on the two builds' times and the Node scene time it
 * names, in the run order the record names: `order`, or `alternating` for a record from before it was kept), and a record
 * whose medians, added time, share or verdict disagree is refused, naming the row.
 * @param file the path of times.json
 */
export function timesData(file) {
	const record = JSON.parse(readFileSync(file, 'utf8'));
	const ordered = record.order ?? 'alternating';
	if (record.rows.some(r => !r.refused)) {
		const why = selfTestRefusal(record.selfTest, 'times.json', orderOf(ordered));
		if (why !== null) throw new Error(`refused: ${why}`);
	}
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
		const opt = { texts: null, out: null, data: null, 'data-out': null, 'gate-log': null, speed: null, times: null, screens: null, explain: null, 'same-twice': null };
		const flags = { 'require-explained': false, 'rule-demo': false };
		for (let i = 0; i < argv.length; i++) {
			const k = argv[i].slice(2);
			if (argv[i].startsWith('--') && k in flags) flags[k] = true;
			else if (argv[i].startsWith('--') && k in opt) opt[k] = argv[++i];
			else rest.push(argv[i], ...(argv[i] === '--before' || argv[i] === '--root' || argv[i] === '--scene-file' ? [ argv[++i] ] : []));
		}
		if (!opt.texts || !opt.out) throw new Error('give --texts <texts.json> and --out <page.html>');
		let data;
		if (opt.data) {
			data = JSON.parse(readFileSync(opt.data, 'utf8'));
			const at = rest.indexOf('--root'), root = path.resolve(at >= 0 ? rest[at + 1] : process.cwd());
			const why = reuseRefusal(data, commitOf(root).sha);
			if (why !== null) throw new Error(`refused: ${why}`);
		} else data = (await run(rest)).data;
		if (opt['gate-log']) data.gate = { ...parseGateLog(readFileSync(opt['gate-log'], 'utf8')), log: path.basename(opt['gate-log']) };
		if (opt.speed) data.speed = speedData(opt.speed);
		if (opt.times) data.times = timesData(opt.times);
		if (opt.screens) data.screens = screensData(opt.screens);
		if (opt['same-twice']) data.sameTwice = sameTwiceData(opt['same-twice']);
		if (flags['rule-demo']) data.ruleDemo = ruleDemoData();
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
		if (opt['data-out']) writeFileSync(opt['data-out'], JSON.stringify(data));
		writeFileSync(opt.out, page(data, JSON.parse(readFileSync(opt.texts, 'utf8')), undefined, data.sceneFile ? await bundleSceneViewer() : null));
		console.error(`check page written to ${opt.out} (commit ${data.commit.short})`);
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
