# Architecture

How Open-i18n turns a source resource file into on-brand translations, and where each concern lives in the code. This is a contributor-facing map; for usage see the [README](../packages/cli/README.md).

<p align="center">
  <img src="https://raw.githubusercontent.com/aymenbelarbi/open-i18n/main/assets/architecture-overview.png" alt="Open-i18n pipeline: delta engine → preprocessing (terminology + brand voice) → batching &amp; pacing → model chain &amp; fallbacks → validation gate (placeholder integrity + enforced terms) → validated output files" width="100%" />
</p>

## The big picture

```
i18n.json + source files
      │
      ▼
 loaders/ ──────────► delta (utils/delta.ts) ──────────► localizer/
 (parse each format   (skip keys whose source              (translate the changed
  into a flat map)     checksum is unchanged)               keys for each locale)
                                                                   │
                                                                   ▼
                                                          write target files
                                                          + update i18n.lock
```

- **Loaders** (`src/cli/loaders/**`) parse each supported format (JSON, YAML, Markdown, Android XML, PO, …) into a flat key→string map and write it back. Untouched by the free-tier work.
- **Delta** (`src/cli/utils/delta.ts`) keeps `i18n.lock`, a checksum per source key. Only keys whose source text changed (or are missing/extra in a target) are sent for translation. Because the checksum covers _source text only_, changing `provider` settings (voice/terminology) does not re-translate existing keys — use `run --force`.
- **Translation** happens through the `run` command, which resolves down to the engine via `localizer/index.ts` (`createLocalizer`):

## Provider selection

`createLocalizer` chooses an implementation from the `provider` node:

| Config                                               | Implementation                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| none (default)                                       | free-tier engine with the built-in OpenRouter preset (`localizer/free-tier/preset.ts`) |
| `id: "openrouter"` **with** `models`                 | free-tier engine (`localizer/free-tier/`)                                              |
| single `model` (`openai`/`anthropic`/…/`openrouter`) | single-model path (`localizer/explicit.ts`)                                            |
| `dev.usePseudotranslator` / `--pseudo`               | pseudo localizer (no network)                                                          |

Before the engine sees the provider, `resolveProviderResources` (`localizer/free-tier/terminology-files.ts`) inlines any external termbase/voice files (relative to `i18n.json`).

## The free-tier engine

`localizer/free-tier/engine.ts` translates one file's delta-filtered keys into one locale. Modules it composes:

1. **Chain resolution** (`chain.ts`) — `resolveChain(models, locale)` returns the ordered model list for the locale: `byLanguage[locale]` (exact, then base language) or `default`, with `finalFallback` (`openrouter/free`) appended and duplicates removed.
2. **Batching** (`batching.ts`) — `packItems` groups keys into requests under `maxKeysPerRequest` / `maxCharsPerRequest`; an oversized single item is sent alone. The per-batch key cap is the tightest `perModelMaxKeys` across the chain, since one batch travels the whole chain.
3. **Rate limiting** (`rate-limiter.ts`) — a sliding-window limiter gates every call _before_ it is made (on the free tier, failed calls still burn daily quota). An optional `dailyRequestCap` stops the run cleanly.
4. **Prompt composition** (`messages.ts` + `terminology.ts` + `brand-voice.ts`) — see below.
5. **Model call** (`generateText` via the OpenRouter AI-SDK provider), with error classification (`errors.ts`) deciding retry-same / advance-chain / fatal.
6. **Acceptance** — each returned key is validated; rejects are _carried_ to the next model.

### Reject-and-carry (the reliability core)

For every returned key the engine checks, in order:

1. **Placeholders** (`placeholder-validation.ts`) — `{{count}}`, `{name}`, `%s`, `%1$d`, HTML tags must survive byte-for-byte.
2. **Enforced terms** (`terminology.ts` → `checkTerms`) — every required target term whose source appears must be present.

A failure at either step rejects that key for this model and re-queues it for the next model in the chain (the same mechanism protects both). A key no model satisfies is left untranslated (never written wrong) and retried next run. At the end the engine logs a per-locale summary: `es: 45/47 translated; 2 untranslated (term-enforcement: 1, omitted: 1)`.

### Brand voice & terminology

- **Terms** are collected from `glossary` (advisory), `terminology.terms`, `terminology.files`, and `doNotTranslate` (enforced verbatim) into one normalized list (`collectTerms`). Per batch, `selectRelevantTerms` returns only the terms whose source appears — capped and **enforced-first** for the prompt, while the _full_ enforced set is always returned for verification so the cap can't weaken enforcement.
- **Voice** (`brand-voice.ts`) resolves `instructions` + per-locale `byLanguage` + a `formality` register (mapped to target-language-generic guidance). `examples` become few-shot pairs.
- `messages.ts` layers these into one system prompt: base instruction → voice/formality → relevant terminology → placeholder & JSON-only rules, plus the golden-example few-shots.

The single-model path (`explicit.ts` / `basic.ts`) uses the **same** `buildMessages`, so voice and terminology apply there too — but with no chain to retry, an enforced-term miss is _warned_ rather than carried.

## Config & schema

`packages/spec/src/config.ts` defines versioned, additive config schemas (each version extends the previous via `extendConfigDefinition`; upgraders are pass-throughs that bump `version`). The committed `i18n.schema.json` at the repo root is generated from the latest definition — regenerate it after any change:

```bash
pnpm --filter @open-i18n/spec build && cp packages/spec/build/i18n.schema.json i18n.schema.json
```

## Testing

Every module under `localizer/free-tier/` has a co-located `*.spec.ts`. `live.spec.ts` is a gated integration test (`RUN_LIVE_OR=1` + `OPENROUTER_API_KEY`) that exercises real free models; it is skipped in CI.
