// node tools/exact-view/catalog.mjs  (after npm run build)
// every catalogue primitive at its defaults: does the preview draw it, and are its face names the exact part's?
import path from "node:path"; import url from "node:url";
const root = path.join(path.dirname(url.fileURLToPath(import.meta.url)), "..", "..");
const lib = await import(url.pathToFileURL(path.join(root, "dist/index.js")).href);
const { Catalog } = await import(url.pathToFileURL(path.join(root, "dist/solid/primitives/Catalog.js")).href);
const slug = s => s.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const g = new lib.Graph(); let ok = 0, no = 0, bad = 0;
for (const e of Catalog.ENTRIES) {
  const doc = { version : 2, meta : { name : "p" }, nodes : { p : { type : "primitive/" + slug(e.name), in : {} } }, outputs : { p : "@p" } };
  let line;
  try {
    const t = g.previewTree(doc, { output : "@p" });
    if (t.unsupported != null) { line = "NO   " + t.unsupported; no++; }
    else {
      const plan = lib.PreviewPlans.plan(t, { maxVectors : 1000, tolerance : 0.01, trace : true });
      if (plan.unsupported != null) { line = "NO   plan: " + plan.unsupported; no++; }
      else {
        const n = 256;
        const ray = Array.from({ length : n }, (_, k) => lib.PreviewPlans.faceName(t, 0, k)).filter(x => x);
        const exact = [...new Set(g.evaluate(doc, { output : "@p" }).faceNames.map(x => x.replace(/#\d+$/, "")))];
        const miss = exact.filter(x => !ray.includes(x)), extra = ray.filter(x => !exact.includes(x));
        if (miss.length || extra.length) { line = "NAMES exact lacks " + JSON.stringify(extra) + " ray lacks " + JSON.stringify(miss); bad++; }
        else { line = "OK   " + t.leaves[0].shape.kind + " " + exact.length + " faces"; ok++; }
      }
    }
  } catch (err) { line = "ERR  " + String(err.message).slice(0, 120); bad++; }
  console.log(e.name.padEnd(30), line);
}
console.log({ ok, no, bad });
