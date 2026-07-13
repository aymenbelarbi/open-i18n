import { defineConfig } from "tsup";

export default defineConfig({
  clean: true,
  entry: {
    cli: "src/cli/index.ts",
    spec: "src/spec/index.ts",
    "locale-codes": "src/locale-codes/index.ts",
  },
  outDir: "build",
  format: ["cjs", "esm"],
  dts: true,
  cjsInterop: true,
  splitting: true,
  shims: true,
  bundle: true,
  sourcemap: true,
  external: [
    "readline/promises",
    "@babel/traverse",
    "@open-i18n/spec",
    "@open-i18n/locales",
    "@open-i18n/logging",
    "zod",
    "glob",
  ],
  outExtension: (ctx) => ({
    js: ctx.format === "cjs" ? ".cjs" : ".mjs",
  }),
});
