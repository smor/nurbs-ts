// ESLint flat config: the recommended JavaScript and TypeScript rules over src/, tuned for numeric geometry code.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
    // .claude/ holds workbench's lanes and nightly worktree, whole checkouts linted on their own; .cache/ its state
    { ignores: [ "dist/", "packages/*/dist/", "node_modules/", "docs/", "out/", "scratch/", "examples/", "playground/dist/", "viewer/dist/", "editor/dist/", ".claude/", ".cache/", "**/*.cjs", "**/*.mjs" ] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    // the rules that read the types, on the library (#299): today's problems are held in eslint-suppressions.json, so a
    // new one fails and a fixed one must be pruned (`npx eslint --prune-suppressions`); the blocks below keep their
    // own severities for the rules they tune
    // and on the workspace packages (#319), which start with no suppression
    ...tseslint.configs.strictTypeChecked.map(c => ({ ...c, files: [ "src/**/*.ts", "packages/*/src/**/*.ts" ] })),
    { files: [ "src/**/*.ts", "packages/*/src/**/*.ts" ], languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } } },
    {
        files: [ "src/**/*.ts", "packages/*/src/**/*.ts", "viewer/**/*.ts", "playground/**/*.ts", "editor/**/*.ts", "editor/**/*.tsx" ],
        rules: {
            // `_`-prefixed names mark parameters and bindings that are deliberately unused (callbacks, destructuring)
            "@typescript-eslint/no-unused-vars": [ "error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" } ],
            // `any` is confined to the worker/serialisation boundary; flag new uses without failing the build
            "@typescript-eslint/no-explicit-any": "warn",
            // upstream verb pre-declares loop temporaries; harmless, reported for gradual cleanup
            "no-useless-assignment": "warn",
            // a suppression must say why
            "@typescript-eslint/ban-ts-comment": [ "error", { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true } ],
        }
    },
    {
        files: [ "src/**/*.ts", "packages/*/src/**/*.ts" ],
        rules: {
            // geometry must be reproducible: no hidden randomness in library code (see AGENTS.md)
            "no-restricted-properties": [ "error", { object: "Math", property: "random", message: "Library code must be deterministic. Take a seeded generator as a parameter." },
                // the elementary functions differ in the last bit between engines and versions (#270): core/Fdlibm gives
                // the same bits everywhere (only +, -, *, / and sqrt are correctly rounded by every engine)
                { object: "Math", property: "sin", message: "Not the same bits on every engine (#270): use Fdlibm.sin from core/Fdlibm." },
                { object: "Math", property: "cos", message: "Not the same bits on every engine (#270): use Fdlibm.cos from core/Fdlibm." },
                { object: "Math", property: "tan", message: "Not the same bits on every engine (#270): use Fdlibm.tan from core/Fdlibm." },
                { object: "Math", property: "asin", message: "Not the same bits on every engine (#270): use Fdlibm.asin from core/Fdlibm." },
                { object: "Math", property: "acos", message: "Not the same bits on every engine (#270): use Fdlibm.acos from core/Fdlibm." },
                { object: "Math", property: "atan", message: "Not the same bits on every engine (#270): use Fdlibm.atan from core/Fdlibm." },
                { object: "Math", property: "atan2", message: "Not the same bits on every engine (#270): use Fdlibm.atan2 from core/Fdlibm." },
                { object: "Math", property: "sinh", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "cosh", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "tanh", message: "Not the same bits on every engine (#270): use Fdlibm.tanh from core/Fdlibm." },
                { object: "Math", property: "asinh", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "acosh", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "atanh", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "exp", message: "Not the same bits on every engine (#270): use Fdlibm.exp from core/Fdlibm." },
                { object: "Math", property: "expm1", message: "Not the same bits on every engine (#270): use Fdlibm.expm1 from core/Fdlibm." },
                { object: "Math", property: "log", message: "Not the same bits on every engine (#270): use Fdlibm.log from core/Fdlibm." },
                { object: "Math", property: "log1p", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "log2", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "log10", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "pow", message: "Not the same bits on every engine (#270): use Fdlibm.pow from core/Fdlibm." },
                { object: "Math", property: "cbrt", message: "Not the same bits on every engine (#270): use Fdlibm.<function>, ported from fdlibm from core/Fdlibm." },
                { object: "Math", property: "hypot", message: "Not the same bits on every engine (#270): use Fdlibm.hypot from core/Fdlibm." },
            ],
            // x ** y is Math.pow, with the same freedom
            "no-restricted-syntax": [ "error",
                { selector: "BinaryExpression[operator='**']", message: "Not the same bits on every engine (#270): use Fdlibm.pow, or x * x." },
                { selector: "AssignmentExpression[operator='**=']", message: "Not the same bits on every engine (#270): use Fdlibm.pow." },
            ],
        }
    },
    {
        linterOptions: { reportUnusedDisableDirectives: "error" }
    }
);
