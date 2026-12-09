// Builds a pull request's check page (#278): one self-contained HTML file from the measured data and a small JSON
// of hand-written texts. See docs/check-pages.md.
//
//   npm run check-page -- --texts texts.json --out page.html [--before <root>] [--data-out data.json] doc.graph.json[:outs] ...
//   npm run check-page -- --texts texts.json --out page.html --data data.json
//
// The first form measures the documents with data.mjs (refusing a dirty tree or a stale build); the second reuses
// data that data.mjs wrote. The texts JSON holds:
//   { "title", "finding", "notChecked": [..], "verdict", "gate": { "text", "figure", "figureLabel" },
//     "howToTry": { "intro", "commands", "then" }, "labels": { "<output>": "<name shown>" } }
// Every value is shown as text: the page sets it with textContent, and the JSON is escaped so that no value can
// close the script element that carries it.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { run } from './data.mjs';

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
	// replacer functions, so that `$` in a value is not read as a replacement pattern
	return template
		.replace('__TITLE__', () => escapeHtml(texts.title || 'Check page'))
		.replace('__DATA__', () => scriptJson({ data, texts }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		const argv = process.argv.slice(2), rest = [];
		const opt = { texts: null, out: null, data: null, 'data-out': null };
		for (let i = 0; i < argv.length; i++) {
			const k = argv[i].slice(2);
			if (argv[i].startsWith('--') && k in opt) opt[k] = argv[++i];
			else rest.push(argv[i], ...(argv[i] === '--before' || argv[i] === '--root' ? [ argv[++i] ] : []));
		}
		if (!opt.texts || !opt.out) throw new Error('give --texts <texts.json> and --out <page.html>');
		const data = opt.data ? JSON.parse(readFileSync(opt.data, 'utf8')) : (await run(rest)).data;
		if (opt['data-out']) writeFileSync(opt['data-out'], JSON.stringify(data));
		writeFileSync(opt.out, page(data, JSON.parse(readFileSync(opt.texts, 'utf8'))));
		console.error(`check page written to ${opt.out} (commit ${data.commit.short})`);
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
