# The headless render check (#169, chosen for #195)

[#169](https://github.com/smor/nurbs-ts/issues/169) asked whether headless-gl (npm `gl`) would let `npm run check` test what
the apps draw, not only what the kernel builds. [#195](https://github.com/smor/nurbs-ts/issues/195) needs that check to
judge its drawing adapter against today's drawing. This page answers #169's five questions from what ran on this Mac and
records the check chosen. See also [docs/research/viewers.md](viewers.md) §9 (headless tests) and
[docs/check-pages.md](../check-pages.md), "Pictures of the apps".

Measured on 2026-12-14 with Chrome/159.0.8154.58, build 3927ff8, 47 samples (12 editor, 20 viewer, 15 playground); load average about 13.94 with other jobs running.

## #169's five questions

1. **Does three.js r187 run on headless-gl?** Not tried: headless-gl was not installed, and this was decided from its own
   documentation (as #169 quotes it, 28 Nov 2026). Today's WebGL renderer needs two things it lacks: its own canvas
   (headless-gl has no canvas and no DOM, so the apps' pages cannot run on it), a multisampled context (headless-gl has
   no antialiasing, while every app asks three.js for `antialias: true`, so its pictures would not be the pictures the
   apps show and rule (a) compares, `editor/main.tsx`, `viewer/main.ts`, `playground/main.ts`); it also ignores
   `preserveDrawingBuffer`. Its WebGL 2, which three.js has required since
   r163, is not tested against the 2.0 conformance suite. It is also a native dependency with install scripts, which
   would need the owner's package check first.
2. **Can the viewer be drawn outside the page?** It does not need to be: headless Google Chrome draws the real pages
   (`editor/dist`, `viewer/dist`, `playground/dist`, opened from `file://`), so nothing moves to a module that runs in Node
   for the check's sake. `scripts/check-page/screens.mjs` drives it over the DevTools protocol with Node's own WebSocket.
3. **Are renders deterministic?** Yes, on one machine with one Chrome: every editor sample, viewer example and playground
   sample was pictured from the same build in 4 fresh browsers, on SwiftShader WebGL 2 (`--use-angle=swiftshader
   --enable-unsafe-swiftshader`), and in every sample 0 pixels differ (the table below). Across machines and operating
   systems it was not measured: the check therefore never stores reference pictures; it pictures both builds in the same
   run, on the same machine, with the same Chrome.
4. **Cost?** No install for the owner: the Google Chrome already on the Mac, no package (package.json and
   package-lock.json are unchanged). Time per picture, from starting the browser to the settled picture, on a machine
   shared with other work: median 6.7 s, longest 362.3 s (editor "Pottery of ancient Italy, by period and form").
5. **Against Playwright?** Not needed. Playwright is a package with its own browser download; the driver already in the
   repository (`screens.mjs`, written for #194) does what the check needs, with the installed Chrome, on fresh profiles,
   with the network off.

## The check chosen

Headless Google Chrome with SwiftShader on WebGL 2, driven by `scripts/check-page/screens.mjs`. It runs the real pages,
it is already built, it gives the same pixels twice (above), and it multisamples as the apps do. Pictures of two builds
are compared by the owner's rule (a), computed by `png.mjs compareRule` (docs/check-pages.md, "The pixel rule (a),
computed"), with the target of 0 differing pixels.

Since #317 (2026-12-14) the browser is Chrome Headless Shell, Google's test-only headless build, found in Puppeteer's or
Playwright's cache, instead of the Google Chrome app, whose every start bounced its Dock icon. The answers above were
measured with the app. The shell against the app on the same 47 samples, and the shell pictured twice, gave 0 differing
pixels in every sample, with the app's fonts for the generic families set on macOS (docs/check-pages.md, "The browser:
Chrome Headless Shell").

## Where the comparison runs

- For #195, headless SwiftShader WebGL 2: on every check page of a drawing change (`screens.mjs --before`), and inside
  `npm run check` and `gate:fast` whenever drawing code changes, from #195's third pull request on.
- WebGPU, and the probe of its headless drawing kept in `.planning/phases/03-drawing-adapter/03-RESEARCH.md`, moved to
  [#389](https://github.com/smor/nurbs-ts/issues/389) by the owner on 2026-12-14.

## Every sample, the same build pictured twice

| App | Sample | Pixels that differ | Time per picture (median, longest) |
|---|---|---:|---:|
| editor | Art nouveau vase | 0 | 6.5 s, 7.0 s |
| editor | Vine column | 0 | 9.1 s, 9.2 s |
| editor | Fern sprout | 0 | 6.6 s, 6.9 s |
| editor | Tulip lamp | 0 | 6.9 s, 7.0 s |
| editor | Helix frames: planes facing every way | 0 | 6.7 s, 7.0 s |
| editor | Pottery of ancient Italy, by period and form | 0 | 238.9 s, 362.3 s |
| editor | Wall bracket, with options (switches, a component) | 0 | 5.9 s, 6.0 s |
| editor | Box less a cone, rounded | 0 | 5.6 s, 5.8 s |
| editor | Crank and connecting rod | 0 | 6.2 s, 6.7 s |
| editor | 507: flywheel with a pin | 0 | 10.5 s, 15.6 s |
| editor | 507: six windows | 0 | 14.3 s, 16.6 s |
| editor | 507: rim and spoke | 0 | 6.8 s, 6.9 s |
| viewer | Exact circle | 0 | 3.9 s, 4.5 s |
| viewer | Interpolated trefoil | 0 | 3.8 s, 3.9 s |
| viewer | Fitted superellipse | 0 | 4.3 s, 4.6 s |
| viewer | Handle rail | 0 | 4.3 s, 4.6 s |
| viewer | Sphere | 0 | 4.7 s, 4.9 s |
| viewer | Torus | 0 | 4.7 s, 4.8 s |
| viewer | Saddle | 0 | 4.7 s, 4.8 s |
| viewer | Vessel wall | 0 | 5.3 s, 5.4 s |
| viewer | Sculpted grip | 0 | 6.4 s, 6.5 s |
| viewer | Mug with filleted handle | 0 | 6.7 s, 7.0 s |
| viewer | Boss, circular fillet (G1) | 0 | 5.3 s, 5.3 s |
| viewer | Box, G2 corners | 0 | 5.1 s, 5.4 s |
| viewer | Boss, G2 fillet | 0 | 4.9 s, 5.0 s |
| viewer | Appliance lid | 0 | 5.6 s, 5.7 s |
| viewer | Measuring cup | 0 | 5.3 s, 5.7 s |
| viewer | Appliance base | 0 | 9.3 s, 9.4 s |
| viewer | Capped pipe | 0 | 4.0 s, 4.1 s |
| viewer | Appliance base mesh | 0 | 14.2 s, 20.0 s |
| viewer | Mesh with holes | 0 | 21.1 s, 25.0 s |
| viewer | Two cubes on one edge | 0 | 8.7 s, 13.7 s |
| playground | Vessel | 0 | 10.0 s, 18.8 s |
| playground | Knot pipe | 0 | 5.7 s, 5.8 s |
| playground | Twisted ring | 0 | 14.3 s, 24.3 s |
| playground | Mug | 0 | 22.2 s, 36.0 s |
| playground | Pierced vessel | 0 | 21.4 s, 45.1 s |
| playground | Appliance | 0 | 30.0 s, 31.7 s |
| playground | Ribbon knot | 0 | 9.7 s, 11.2 s |
| playground | Block | 0 | 6.5 s, 7.5 s |
| playground | Primitive | 0 | 5.0 s, 5.3 s |
| playground | Grown sheet | 0 | 37.0 s, 81.1 s |
| playground | Vessel, made: FDM printer, 0.8 mm walls | 0 | 7.2 s, 7.7 s |
| playground | Vessel, made: Resin printer, 0.5 mm walls | 0 | 7.1 s, 7.5 s |
| playground | Vessel, made: SLS nylon, 0.7 mm walls | 0 | 8.9 s, 11.6 s |
| playground | Vessel, made: 3-axis CNC, 1.5 mm walls | 0 | 7.5 s, 7.7 s |
| playground | Vessel, made: Ceramic slip casting, 2.5 mm walls | 0 | 8.7 s, 9.2 s |

## Run it again

```
npm run editor && npm run viewer && npm run playground
node scripts/check-page/screens.mjs --app editor,viewer,playground --root . --before . --repeat 2 --timeout 1800 --out out/same-twice
```

The tree must be committed. Each sample is pictured twice per side, each time in a new browser; the run fails, naming the
sample, if any two pictures differ.
