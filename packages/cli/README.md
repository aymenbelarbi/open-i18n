![Open-i18n — translate your app's resource files with free OpenRouter models](docs/assets/open-i18n-header.png)

# Open-i18n

**Translate your app's resource files with free OpenRouter models — no platform, no subscription, no account.**

[Overview](#overview) · [Installation](#installation) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Configuration](#configuration) · [Supported formats](#supported-formats) · [Commands](#commands) · [Framework integration](#framework-integration) · [CI/CD](#cicd-usage)

![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg) ![Config schema v1.19](https://img.shields.io/badge/i18n.json-v1.19-brightgreen.svg) ![Models: OpenRouter free](https://img.shields.io/badge/models-OpenRouter%20free-orange.svg) ![Account: none required](https://img.shields.io/badge/account-none%20required-success.svg)

## Overview

Open-i18n is an open-source localization CLI. Point it at your JSON, YAML, Markdown, Android, or iOS resource files and it translates them with free `:free` models on [OpenRouter](https://openrouter.ai) — no translation platform, no subscription, no account with anyone but OpenRouter. A lockfile tracks what's already translated, so re-runs only process new or changed strings.

Translating resource files with LLMs is a solved problem — what's expensive is the infrastructure around it: change detection, file-format round-tripping, placeholder safety, retries. Open-i18n keeps that infrastructure and replaces the paid engine with OpenRouter's free tier, engineered around its real constraints.

| Constraint                                                                                                     | Design response                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requests are the scarce resource — per-minute and per-day caps, per account, and failed calls still burn quota | The CLI batches many keys per request and paces itself with a client-side rate limiter _before_ each call                                                                                                     |
| Free models rotate and retire without notice                                                                   | Ordered _model chains_ per language, ending in the `openrouter/free` auto-router; a rotated-out model is skipped, not fatal                                                                                   |
| Free models are less reliable                                                                                  | Every translation is validated per key — a broken placeholder or missing enforced term rejects the key and retries it on the next model; a key no model can satisfy is left untranslated, never written wrong |

### Capabilities

| Capability                | What it means                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Free models only          | Bring an `OPENROUTER_API_KEY` and nothing else — no other account or subscription                                   |
| Per-language model chains | Ordered fallbacks ending in `openrouter/free`; a rotated-out model is skipped, not fatal                            |
| Placeholder-safe          | `{{count}}`, `{name}`, `%s`, `<b>` and similar tokens are verified byte-for-byte; a broken one is never written     |
| On-brand output           | Brand voice + per-locale terminology, with hard enforcement that retries down the chain until a required term lands |
| Universal formats         | JSON, YAML, Markdown/MDX, Android, iOS, PO, XLIFF, CSV, and more                                                    |
| Delta lockfile            | Only new or changed keys are ever sent; requests — the scarce free-tier resource — are spent carefully              |

## Installation

Not published to npm — run it straight from the repository:

```bash
git clone https://github.com/aymenbelarbi/open-i18n && cd open-i18n
pnpm install && pnpm turbo build --filter=open-i18n

# either invoke the built binary directly:
node packages/cli/bin/cli.mjs --help

# or link it globally so `open-i18n` works anywhere:
(cd packages/cli && npm link)
open-i18n --help
```

To publish your own npm build later, restore a release workflow and run `pnpm changeset version && pnpm publish -r`.

Behind a corporate proxy or a restricted network? Node's `fetch` ignores `HTTPS_PROXY` by default — see [`troubleshooting.md`](./troubleshooting.md) for the `NODE_USE_ENV_PROXY=1` fix and host-allowlist notes.

## Quick start

```bash
# 1. Get a free API key at https://openrouter.ai/keys
export OPENROUTER_API_KEY=sk-or-...

# 2. In your project root (after installing — see Installation above):
open-i18n init                # detects locale files, writes i18n.json
open-i18n run                 # translates to all target locales

# 3. Re-run any time — only new/changed keys are sent
open-i18n run
```

`init` writes an `i18n.json` like:

```jsonc
{
  "version": "1.19",
  "locale": { "source": "en", "targets": ["es", "fr", "ja"] },
  "buckets": { "json": { "include": ["locales/[locale].json"] } },
}
```

With no `provider` configured, translations use the default free-tier preset: DeepSeek/Llama chains, Qwen-first for Japanese/Chinese/Korean, `openrouter/free` fallback, 20 requests/minute pacing. Run `init --provider openrouter-free` to write the preset into `i18n.json` explicitly so you can customize it.

## How it works

![Open-i18n pipeline: delta engine → preprocessing (terminology + brand voice) → batching & pacing → model chain & fallbacks → validation gate (placeholder integrity + enforced terms) → validated output files](docs/assets/open-i18n-solution-overview.png)

Each `run` flows through one pipeline:

| Step | Stage                   | What happens                                                                                                                                                                                                                                                                                                 |
| ---- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Delta engine            | `i18n.lock` holds a checksum per source key, so only new or changed keys are processed. Deleting a target file re-translates it; `--force` re-translates everything; `--frozen` verifies without writing. Changing `brandVoice`/`terminology` does not touch existing keys — use `--force` to re-apply them. |
| 2    | Preprocessing           | The terms relevant to each batch are selected from your glossary/termbase, and brand voice + formality are resolved for the target locale. Large termbases are filtered _per request_ so they never bloat the prompt.                                                                                        |
| 3    | Batching & pacing       | Keys are packed into requests under key/character caps and released by a client-side rate limiter (default 20 rpm) _before_ each call, because failed free-tier calls still burn daily quota.                                                                                                                |
| 4    | Model chain & fallbacks | Each batch walks the per-language chain (`models.byLanguage` → `models.default` → `finalFallback`). A rotated-out or failing model is skipped, and the next one takes over.                                                                                                                                  |
| 5    | Validation gate         | Every returned key is checked for placeholder integrity and enforced terms; a failure rejects that key and retries it on the next model in the chain. Keys no model can satisfy are left untranslated and reported — never written wrong.                                                                    |
| 6    | Validated output        | Target files are written and `i18n.lock` is updated. A per-locale summary is printed, e.g. `es: 45/47 translated; 2 untranslated (term-enforcement: 1, omitted: 1)`.                                                                                                                                         |

For a code-level tour of the engine, see [`docs/architecture.md`](../../docs/architecture.md).

## Configuration

### Provider configuration

The presence of `provider.models` activates the free-tier engine:

```jsonc
{
  "provider": {
    "id": "openrouter",
    "models": {
      // ordered chain, tried top to bottom per batch
      "default": [
        "deepseek/deepseek-chat:free",
        "meta-llama/llama-3.3-70b-instruct:free",
      ],
      // per-locale overrides (exact locale, then base language)
      "byLanguage": {
        "ja": [
          "qwen/qwen-2.5-72b-instruct:free",
          "deepseek/deepseek-chat:free",
        ],
      },
      // auto-router across currently-available free models; appended to every chain
      "finalFallback": "openrouter/free",
    },
    "rateLimit": { "requestsPerMinute": 20 },
  },
}
```

All provider options (only `id` and `models.default` are required; `prompt` is deprecated and ignored — the prompt is composed internally):

| Field                         | Default                | Meaning                                                                                                     |
| ----------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `models.default`              | —                      | Ordered model chain for every locale                                                                        |
| `models.byLanguage`           | `{}`                   | Locale → chain override (matches exact locale, then base language)                                          |
| `models.finalFallback`        | `"openrouter/free"`    | Appended as the last element of every chain                                                                 |
| `rateLimit.requestsPerMinute` | `20`                   | Client-side pacing cap (OpenRouter's `:free` per-minute limit)                                              |
| `rateLimit.dailyRequestCap`   | `0` (off)              | Stop cleanly after N requests; remaining keys retry on the next run                                         |
| `batch.maxKeysPerRequest`     | `40`                   | Keys packed per request                                                                                     |
| `batch.maxCharsPerRequest`    | `8000`                 | Source characters packed per request                                                                        |
| `batch.perModelMaxKeys`       | `{}`                   | Model id → tighter key cap                                                                                  |
| `batch.oversizeItemChars`     | `4000`                 | Items at/above this size are sent alone                                                                     |
| `glossary`                    | `{}`                   | Source term → required target term, enforced via the prompt                                                 |
| `doNotTranslate`              | `[]`                   | Terms copied verbatim into every translation                                                                |
| `placeholderPatterns`         | `[]`                   | Extra regexes treated as placeholders that must survive translation                                         |
| `apiKeyEnv`                   | `"OPENROUTER_API_KEY"` | Environment variable holding the API key                                                                    |
| `brandVoice`                  | —                      | On-brand tone, register, and golden examples — see [Brand voice & terminology](#brand-voice--terminology)   |
| `terminology`                 | —                      | Per-locale required terms, optionally enforced — see [Brand voice & terminology](#brand-voice--terminology) |

Other BYOK providers still work with a single `model` instead of `models` chains: `openai`, `anthropic`, `google`, `mistral`, `ollama`, or `openrouter` with a paid model.

**Free-tier realities** (verify at [openrouter.ai/docs](https://openrouter.ai/docs/api/reference/limits) — they change): `:free` models are capped at ~20 requests/minute; the daily cap is ~50 requests until the account has bought $10 in credits once, then ~1,000/day. Limits are per account, not per key. Set `OPEN_I18N_DEBUG=1` to log a timestamped line per request and audit the pacing.

### Brand voice & terminology

Both are optional. Leave them out and translations behave exactly as above; add them to make output on-brand and terminologically consistent.

```jsonc
{
  "provider": {
    "id": "openrouter",
    "models": { "default": ["deepseek/deepseek-chat:free"] },

    "brandVoice": {
      "instructions": "Warm, concise, confident. Never use exclamation marks.",
      "byLanguage": { "de": "Use Sie-form; avoid anglicisms." },
      "formality": { "es": "informal", "ja": "formal" }, // or one value for all locales
      "examples": [
        // golden translations → voice anchors
        { "source": "Get started", "target": "Empieza ya", "locale": "es" },
      ],
    },

    "terminology": {
      "terms": [
        // enforced: verified in the output; if missing, the key is retried on the
        // next model in the chain. Best for invariant terms (brand/product names).
        {
          "source": "Wallet",
          "targets": { "es": "Billetera", "fr": "Portefeuille" },
          "enforce": true,
          "note": "the in-app wallet, never 'cartera'",
        },

        // advisory: guides the model via the prompt but is never enforced —
        // right for common nouns that inflect.
        { "source": "Dashboard", "target": "Panel" },
      ],
    },
  },
}
```

How it works, and why it's reliable on free models:

| Aspect                               | Behavior                                                                                                                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Term selection                       | Only terms whose source text appears in a given batch are injected into that request, so a large termbase never bloats the prompt or dilutes a small model's attention                                                               |
| Enforcement (`enforce: true`)        | A hard guarantee, not a hope — each enforced term is verified in the output; a miss rejects the key and retries it on the next model in the chain, the same mechanism that protects placeholders                                     |
| Unsatisfiable enforced terms         | Left untranslated and logged rather than shipped wrong                                                                                                                                                                               |
| Enforcement scope                    | Opt-in per term, so it's applied only to invariant terms (brand names, product names, acronyms) — inflecting common nouns should stay advisory to avoid false rejections                                                             |
| Voice injection                      | Layered into the prompt; `examples` are injected as few-shot pairs — 2-3 on-brand translations steer tone far better than adjectives alone                                                                                           |
| Formality                            | Maps to concrete register guidance for the target language (formal/informal second person, honorifics where the language distinguishes them)                                                                                         |
| Provider coverage                    | Applies to free-tier chains and single-model providers (`openai`/`anthropic`/… with a `model`) alike; hard enforcement (retry on a miss) needs the `models` chain — on a single model, a missed enforced term is warned, not retried |
| Legacy config                        | `glossary` and `doNotTranslate` still work: `glossary` behaves as advisory terms, and `doNotTranslate` terms are now verified verbatim for free                                                                                      |
| Re-applying to existing translations | The delta engine only (re)translates changed keys, so tuning `brandVoice`/`terminology` does not touch keys already in your target files — run `open-i18n run --force` to re-translate everything with the new voice/terms           |
| Run visibility                       | Each run prints a per-locale summary, e.g. `es: 45/47 translated; 2 untranslated (term-enforcement: 1, omitted: 1)`, so an unsatisfied key is visible, not silent                                                                    |

Precedence when rules overlap on the same text:

| Rank | Rule                                 |
| ---- | ------------------------------------ |
| 1    | Placeholders                         |
| 2    | `doNotTranslate` (enforced verbatim) |
| 3    | Enforced terms                       |
| 4    | Advisory terms                       |
| 5    | Brand voice                          |

### External termbase & voice files

For real technical dictionaries, keep terms in files (resolved relative to `i18n.json`) instead of inline:

```jsonc
"terminology": { "files": ["i18n/glossary.csv", "i18n/legal-terms.json"] },
"brandVoice":  { "instructions": "Warm, concise.", "file": "i18n/voice.md" }
```

CSV format — a `source` column is required; every other column header is a locale code whose cell is that locale's term:

| Column                            | Meaning                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| `source`                          | Required. The source-locale term to match.                                                 |
| `<locale code>` (e.g. `es`, `fr`) | The required or suggested term for that locale.                                            |
| `target`                          | Optional. An all-locale target, used when no per-locale column matches.                    |
| `enforce`                         | Optional. `true`/`false` — whether the term is verified in the output (default: advisory). |
| `caseSensitive`                   | Optional. `true`/`false` — whether matching is case-sensitive.                             |
| `note`                            | Optional. Freeform disambiguation shown to the model.                                      |

```csv
source,es,fr,enforce,note
checkout,pago,paiement,true,the checkout flow
Wishlist,Lista de deseos,Liste de souhaits,false,saved items
```

JSON format mirrors the inline `terms` array shape — an array, or `{ "terms": [...] }`.

File terms merge with inline `terms`; inline entries win on conflict. The `brandVoice.file` contents are appended to `instructions`.

See `demo/free-tier-openrouter/glossary.csv` for a runnable example.

## Supported formats

JSON, JSONC, YAML, Markdown, MDX, Markdoc, Android XML, iOS `.strings` / `.stringsdict` / Xcode `.xcstrings`, Flutter ARB, PO/POT, XLIFF, CSV, properties, PHP, PowerShell, EJS, srt/vtt subtitles, TypeScript, plain text, and more — see `open-i18n show` and the `buckets` section of the JSON schema (`i18n.schema.json` at the repo root).

## Commands

| Command    | What it does                                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init`     | Scaffold `i18n.json`; `--provider openrouter-free` writes the preset explicitly                                                                           |
| `run`      | Translate changed strings (parallel, watch mode, `--pseudo` for testing); `--frozen` is a CI check that fails if translations are out of sync with source |
| `status`   | Report missing/updated keys and word counts per locale                                                                                                    |
| `show`     | Print resolved config, files, locked/ignored keys                                                                                                         |
| `ci`       | Run localization in CI and commit/PR the result (`--pull-request`)                                                                                        |
| `lockfile` | Regenerate `i18n.lock` checksums                                                                                                                          |
| `cleanup`  | Remove keys from target files that no longer exist in the source                                                                                          |
| `purge`    | Delete all translations for the configured targets                                                                                                        |

## Framework integration

Open-i18n translates resource files, so point `buckets` at wherever your i18n library keeps messages:

| Framework     | `buckets` config                                                                | Placeholder notes                                                                       |
| ------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| next-intl     | `"buckets": { "json": { "include": ["messages/[locale].json"] } }`              | ICU `{name}` and `{count, plural, ...}` are validated                                   |
| react-i18next | `"buckets": { "json": { "include": ["public/locales/[locale]/common.json"] } }` | `{{name}}` interpolations and `_one`/`_other` plural keys pass through as ordinary keys |
| vue-i18n      | `"buckets": { "json": { "include": ["src/locales/[locale].json"] } }`           | Named `{msg}` params are validated; add linked messages (`@:key`) to `doNotTranslate`   |

See [`demo/free-tier-openrouter`](../../demo/free-tier-openrouter) for a runnable example, [`docs/vue-integration-guide.md`](../../docs/vue-integration-guide.md) and [`docs/svelte-integration-guide.md`](../../docs/svelte-integration-guide.md) for framework walkthroughs, and [`docs/architecture.md`](../../docs/architecture.md) for how the engine works internally.

## CI/CD usage

The package isn't on npm, so CI checks out and builds the tool, then runs it against your project:

```yaml
# .github/workflows/i18n-check.yml — fail the build if translations are stale
- uses: actions/checkout@v4
- uses: actions/checkout@v4
  with:
    repository: aymenbelarbi/open-i18n
    path: .open-i18n
- uses: pnpm/action-setup@v4
- run: cd .open-i18n && pnpm install && pnpm turbo build --filter=open-i18n
- run: node .open-i18n/packages/cli/bin/cli.mjs i18n --frozen
  env:
    OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
```

`i18n --frozen` needs no API key when nothing changed; the key is only used if it has to verify translatable deltas. To let CI translate and commit/PR the result, run `open-i18n ci --pull-request` the same way.

## Contributing

1. `pnpm install`, `pnpm turbo build`, `pnpm turbo test`
2. Every PR needs a changeset: `pnpm new` (or `pnpm new:empty` for docs-only changes)
3. After changing the config spec, rebuild and refresh the schema: `pnpm --filter @open-i18n/spec build && cp packages/spec/build/i18n.schema.json i18n.schema.json`

## License

Apache-2.0 — see [`LICENSE.md`](../../LICENSE.md), which retains the required upstream copyright notices for the open-source code this project builds on.
