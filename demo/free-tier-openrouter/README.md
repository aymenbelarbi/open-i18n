# Demo: free-tier OpenRouter localization

A minimal project translated with **free OpenRouter models** — no hosted engine, only an
`OPENROUTER_API_KEY`. The source strings in `locales/en.json` deliberately exercise every
placeholder style the localizer validates: i18next `{{name}}`, ICU `{app}` / `{count, plural, ...}`,
printf `%d`, HTML tags, plus a do-not-translate term (`Acme`).

It also shows the **brand voice & terminology** features (`i18n.json`):

- `brandVoice`: an informal register for Spanish, formal for French/Japanese, plus a golden
  example that anchors the Spanish tone.
- `terminology`: `cart` is **enforced** per locale (`carrito`/`panier`); an external `glossary.csv` adds
  more enforced terms (`checkout`). If a model translates an enforced term
  otherwise, that key is retried on the next model in the chain; `Dashboard → Panel` is advisory.

## Run it

```bash
# from the repo root
pnpm install && pnpm --filter open-i18n build

cd demo/free-tier-openrouter

# smoke test without any API calls (pseudo-translation)
node ../../packages/cli/bin/cli.mjs run --pseudo

# the real thing (uses your OpenRouter daily free quota)
export OPENROUTER_API_KEY=sk-or-...
node ../../packages/cli/bin/cli.mjs run
```

Re-running is a no-op: the `i18n.lock` checksum file tracks what's already translated, so only
new or changed keys are sent (requests — not tokens — are the scarce free-tier resource).

Debug the request pacing with `OPEN_I18N_DEBUG=1` (one timestamped log line per request).

## Manual QA checklist

After a real run, verify in each target file:

- [ ] `greeting`: `{{name}}` survives byte-for-byte (react-i18next style)
- [ ] `welcome` / `stepIndicator`: `{app}`, `{current}`, `{total}` survive (next-intl/ICU style)
- [ ] `itemCount`: the plural expression still parses; inner text is translated
- [ ] `cartSummary`: `%d` and `<b>…</b>` survive
- [ ] `cta`: the `<a href="…">` tag is intact and the URL untouched
- [ ] `brand`: `Acme` is byte-identical in every locale (doNotTranslate, enforced)
- [ ] `cartSummary`: the enforced term appears as `carrito` (es) / `panier` (fr)
- [ ] Spanish reads informally (tú); French/Japanese read formally (vous / keigo)
- [ ] `checkout` (from `glossary.csv`) is enforced: `pago` (es) / `paiement` (fr)
- [ ] the per-locale summary line prints, e.g. `es: N/N translated`
- [ ] Re-running immediately reports everything as cached / no changes
- [ ] `node ../../packages/cli/bin/cli.mjs i18n --frozen` exits green

## Automated live check

The repo ships a gated integration test that exercises placeholder preservation
and enforced-term application against real free models. It is skipped unless you
opt in with both env vars:

```bash
RUN_LIVE_OR=1 OPENROUTER_API_KEY=sk-or-... \
  pnpm --filter open-i18n exec vitest run src/cli/localizer/free-tier/live.spec.ts
```

Because free models are shared best-effort capacity, a failure can mean the
models are saturated right now rather than a code bug — re-run if so.

## Notes

- Model chains live in `i18n.json` (`provider.models`). Free models rotate; when the CLI logs
  a skipped model, replace it there — `openrouter/free` (the final fallback) keeps runs
  working in the meantime.
- `ja` uses a Qwen-first chain (`provider.models.byLanguage.ja`) as an example of a
  per-language override.
