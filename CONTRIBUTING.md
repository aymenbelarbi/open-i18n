# Contributing to Open-i18n

Thanks for contributing!

## Workflow

1. Open an issue (or pick an existing one) at https://github.com/aymenbelarbi/open-i18n/issues
2. Fork/branch, make your change, and open a PR referencing the issue.

## PR requirements

- **Changeset** — every PR needs one: `pnpm new` (or `pnpm new:empty` for changes that don't affect the packages, e.g. docs).
- **Tests** — new behavior needs tests, and `pnpm turbo test` must pass.
- **Typecheck/build** — `pnpm turbo build` must pass (build runs typecheck first).
- **Schema** — if you change the config spec, refresh the committed schema:
  `pnpm --filter @open-i18n/spec build && cp packages/spec/build/i18n.schema.json i18n.schema.json`

## Repo layout

- `packages/cli` — the `open-i18n` CLI (loaders, delta engine, free-tier OpenRouter localizer)
- `packages/spec` — `i18n.json` config schema and parsing
- `packages/locales` — locale code registry
- `demo/` — runnable example projects
