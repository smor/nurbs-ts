// Which changed files are docs: the one rule that the everyday gate (`scripts/gate-fast.mjs`, which runs no spec for a
// docs-only change) and the check page (`scripts/check-page/change.mjs`, which builds no parts for one, #364) both use,
// so the two can never disagree on what "docs only" means.
//
// A file is docs when it is Markdown anywhere, anything under docs/, or an image outside a src/ folder (the library's
// or a workspace package's). Paths are relative to the repository's root, with forward slashes, as git prints them.

const IMAGE = /\.(png|jpe?g|gif|svg|webp)$/i;
const inSrc = f => f.startsWith('src/') || /^packages\/[^/]+\/src\//.test(f);

/** Whether a changed file is docs (see the header). */
export const isDoc = f => /\.(md|markdown)$/i.test(f) || f.startsWith('docs/') || (IMAGE.test(f) && !inSrc(f));

/**
 * Whether a change is docs only: it names at least one file, and every file is docs. A change with no file is not
 * docs only (the gate runs everything for it).
 * @param {string[]} files the changed files
 */
export const docsOnly = files => files.length > 0 && files.every(isDoc);
