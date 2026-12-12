// The spec files of the gates: the library's (test/*.cjs) and each workspace package's (packages/*/test/*.cjs, #319),
// in that order and sorted within each. .mocharc.cjs names the same two globs for a plain `mocha` run.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const cjs = dir => existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.cjs')).sort().map(f => path.join(dir, f)) : [];

/** Every spec file, relative to the repository's root (the current folder). */
export function specFiles() {
	const packages = existsSync('packages') ? readdirSync('packages', { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() : [];
	return [ ...cjs('test'), ...packages.flatMap(p => cjs(path.join('packages', p, 'test'))) ];
}
