// Builds a pull request's check page (#278): one self-contained HTML file from the measured data and a small JSON
// of hand-written texts. See docs/check-pages.md.
//
//   npm run check-page -- --texts texts.json --out page.html [--before <root>] [--gate-log gate.log] [--data-out data.json] doc.graph.json[:outs] ...
//   npm run check-page -- --texts texts.json --out page.html --data data.json [--gate-log gate.log]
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
import { commitOf, parseGateLog, run } from './data.mjs';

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

/** The page: the template with the data and texts put in. */
export function page(data, texts, template = readFileSync(path.join(here, 'page.html'), 'utf8')) {
	// one pass over the template, with a replacer function: a value that holds `__DATA__`, `__TITLE__` or `$&` is put
	// in as it is and never read again
	const put = { __TITLE__: () => escapeHtml(texts.title || 'Check page'), __DATA__: () => scriptJson({ data, texts }) };
	return template.replace(/__TITLE__|__DATA__/g, k => put[k]());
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
		const opt = { texts: null, out: null, data: null, 'data-out': null, 'gate-log': null };
		for (let i = 0; i < argv.length; i++) {
			const k = argv[i].slice(2);
			if (argv[i].startsWith('--') && k in opt) opt[k] = argv[++i];
			else rest.push(argv[i], ...(argv[i] === '--before' || argv[i] === '--root' ? [ argv[++i] ] : []));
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
		if (data.sameCommit) console.error(`warning: the before build is the same commit (${data.commit.short}); nothing is compared`);
		if (opt['data-out']) writeFileSync(opt['data-out'], JSON.stringify(data));
		writeFileSync(opt.out, page(data, JSON.parse(readFileSync(opt.texts, 'utf8'))));
		console.error(`check page written to ${opt.out} (commit ${data.commit.short})`);
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
