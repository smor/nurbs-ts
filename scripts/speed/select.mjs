// Which of the editor's samples a change can make slower (#371): the samples whose edit runs a file that changed.
//
// The coverage map (map.mjs) records, for each sample of editor/samples.ts, the source files its edit runs. A night's
// table times main against the last timed night's main, and only the samples whose files changed between the two; the
// others are listed as skipped, with the reason. The map of both commits is read (a file the old code ran and the new
// one no longer does can still change the time), and when either is missing or was made at another commit, every
// sample is timed. A change to shared code (src/core, src/engine) or to the build's settings times every sample.
import { execFileSync } from 'node:child_process';

/** The version of the map's format: a map of another version is stale. */
export const MAP_VERSION = 1;

/** Shared code: a change under these folders times every sample, whatever the map says (#371, Wanted 2). */
export const SHARED = Object.freeze([ 'src/core/', 'src/engine/' ]);

/** The build's settings: a change to one of these files changes every build (the compiler, the dependencies). */
export const BUILD_SETTINGS = /^(?:package\.json|package-lock\.json|tsconfig[^/]*\.json|packages\/[^/]+\/(?:package\.json|tsconfig[^/]*\.json))$/;

/** Whether a path is the library's source (the code a build of `dist/` comes from). */
export const isSource = f => f.startsWith('src/') || /^packages\/[^/]+\/src\//.test(f);

/**
 * The settings a sample needs in the table, besides the defaults (docs/check-pages.md, "How to run it"): the pottery
 * shelf's edit is named, its first vessel's height H (since #416 a parameter of the vessel's section; before, the first
 * number of the text of its outer profile, a path that no longer exists, so the first night after #416 has no before for
 * it), and each new process first evaluates the whole shelf (about 2 minutes), so it runs over 3 pairs of processes, as
 * in #194's final table.
 */
export const SAMPLE_SETTINGS = Object.freeze({
	'Pottery of ancient Italy, by period and form': Object.freeze({ edit: 'nodes.EBA_cup_section.sketch.params.H', processes: 3 }),
});

/** Why a map cannot be used for a commit, or null: missing, of another format, or made at another commit. */
export function mapProblem(map, commit, label) {
	if (map === null || map === undefined) return `there is no coverage map of ${label}`;
	if (map.version !== MAP_VERSION) return `the coverage map of ${label} is of format ${map.version}, not ${MAP_VERSION}`;
	if (map.commit !== commit) return `the coverage map of ${label} was made at ${String(map.commit).slice(0, 8)}, not at ${commit.slice(0, 8)}`;
	return null;
}

/**
 * The samples to time and those skipped, each with its reason.
 * @param titles the samples' titles (editor/samples.ts of the after commit)
 * @param changed the paths changed between the two commits (deleted and renamed ones by both names)
 * @param maps `{ before, after }`: the coverage maps of the two commits (null when missing)
 * @param commits `{ before, after }`: the two commits' full hashes
 * @returns `{ timed: [{ title, why }], skipped: [{ title, why }], all: why | null }` (`all`: why every sample is timed)
 */
export function select({ titles, changed, maps, commits }) {
	const sources = changed.filter(isSource);
	const shared = sources.find(f => SHARED.some(d => f.startsWith(d)));
	const settings = changed.find(f => BUILD_SETTINGS.test(f));
	const all = mapProblem(maps.before, commits.before, `the last timed night (${commits.before.slice(0, 8)})`)
		?? mapProblem(maps.after, commits.after, `tonight's main (${commits.after.slice(0, 8)})`)
		?? (shared !== undefined ? `a change to shared code (${shared})` : null)
		?? (settings !== undefined ? `a change to the build's settings (${settings})` : null);
	if (all !== null) return { timed: titles.map(title => ({ title, why: all })), skipped: [], all };
	const timed = [], skipped = [];
	for (const title of titles) {
		const entries = [ maps.before.samples[title], maps.after.samples[title] ].filter(e => e !== undefined && Array.isArray(e.files));
		if (entries.length < 2) { timed.push({ title, why: 'its edit is not in both coverage maps' }); continue; }
		const files = new Set(entries.flatMap(e => e.files));
		const hits = sources.filter(f => files.has(f));
		if (hits.length > 0) timed.push({ title, why: `its edit runs ${hits.join(', ')}` });
		else skipped.push({ title, why: sources.length === 0 ? 'no source file changed' : `none of the ${files.size} source files its edit runs changed` });
	}
	return { timed, skipped, all: null };
}

/** The paths changed between two commits of the repository at `cwd`: both names of a rename, deleted files included. */
export function changedFiles(cwd, before, after, env = process.env) {
	const out = execFileSync('git', [ 'diff', '--name-only', '--no-renames', before, after ], { cwd, encoding: 'utf8', env });
	return out.split('\n').filter(Boolean).sort();
}
