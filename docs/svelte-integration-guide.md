---
title: Svelte AI Translation with Open-i18n
---

## What is Svelte?

[Svelte](https://svelte.dev/) is a modern framework for building web applications.
Unlike other frameworks, Svelte compiles your code to highly optimized JavaScript at build time, so your app runs faster in the browser.

---

## What is Open-i18n?

[Open-i18n](https://github.com/aymenbelarbi/open-i18n) is an open-source localization **CLI**.
It translates the resource files in your project with **free OpenRouter models** — you supply only an `OPENROUTER_API_KEY`; there is no account, login, or hosted service. A lockfile tracks what's already translated, so re-runs only process new or changed content.

---

## About this guide

This guide explains how to set up the **Open-i18n CLI** in a Svelte project. You will learn how to:

- Install Svelte or SvelteKit
- Create static content
- Configure and run Open-i18n
- Use translated content in your Svelte components

---

## Step 1. Install Svelte (if you have an existing Svelte project, skip to **Step 2**)

### Using SvelteKit

1. Open a terminal.
2. Create a new project:

   ```bash
   npx sv create <name-of-the-app>
   ```

3. Follow the prompts to choose options.
4. Navigate into the project directory:

   ```bash
   cd <name-of-the-app>
   ```

5. Start the development server:

   ```bash
   npm run dev -- --open
   ```

### Using Vite + Svelte (Svelte compiler only)

1. Create a new project, then install dependencies:

   ```bash
   npm create vite@latest <name-of-the-app> -- --template svelte
   cd <name-of-the-app>
   npm install
   ```

2. Start the development server:

   ```bash
   npm run dev -- --open
   ```

---

## Step 2. Get an OpenRouter API key

Open-i18n translates with free OpenRouter models, so the only credential you need is an OpenRouter key — there is no Open-i18n account.

1. Create a free key at [openrouter.ai/keys](https://openrouter.ai/keys).
2. Export it in your shell:

   ```bash
   export OPENROUTER_API_KEY=sk-or-...
   ```

---

## Step 3. Install and configure Open-i18n

### 1. Make the `open-i18n` command available

Open-i18n isn't published to npm — build it from the repository once and link it (see the [README Installation](https://github.com/aymenbelarbi/open-i18n#installation) for details):

```bash
git clone https://github.com/aymenbelarbi/open-i18n && cd open-i18n
pnpm install && pnpm turbo build --filter=open-i18n
(cd packages/cli && npm link)
```

### 2. Initialize Open-i18n in your project

From your Svelte project root:

```bash
open-i18n init
```

### 3. Create a directory for localizable content

```bash
mkdir -p src/lib/i18n
```

### 4. Create an English content file

```bash
touch src/lib/i18n/en.json
```

### 5. Populate it with your content, for example:

```json
{
  "home": {
    "title": "Welcome",
    "subtitle": "This text is translated by Open-i18n"
  },
  "cta": "Get started"
}
```

### 6. Configure the CLI

`init` writes an `i18n.json` at the project root; make sure it points at your message files:

```json
{
  "$schema": "https://raw.githubusercontent.com/aymenbelarbi/open-i18n/main/i18n.schema.json",
  "version": "1.19",
  "locale": {
    "source": "en",
    "targets": ["es"]
  },
  "buckets": {
    "json": {
      "include": ["src/lib/i18n/[locale].json"]
    }
  }
}
```

`[locale]` is replaced at runtime, so content is read from `src/lib/i18n/en.json` and written to `src/lib/i18n/es.json`. With no `provider` configured, translations use the default free-tier OpenRouter preset. To keep output on-brand and terminologically consistent, add a `provider.brandVoice` / `provider.terminology` block — see [Brand voice & terminology](https://github.com/aymenbelarbi/open-i18n#brand-voice--terminology).

### 7. Run the CLI to generate target-language content

```bash
open-i18n run
```

The CLI creates the target files (`src/lib/i18n/es.json`) and an `i18n.lock` file that tracks what's already translated, so later runs only process new or changed strings.

---

## Step 4. Create an i18n consumer

Add the following Svelte store setup to manage translations:

```ts
// src/lib/i18n.ts
import { writable } from "svelte/store";
import en from "$lib/i18n/en.json";
import es from "$lib/i18n/es.json";

const translations = { en, es };

type Locale = keyof typeof translations;

// Narrow the browser language to a supported locale or fall back to 'en'
const detectedLang = (navigator.language.split("-")[0] || "en") as string;
const browserLang: Locale = (Object.keys(translations) as Locale[]).includes(
  detectedLang as Locale
)
  ? (detectedLang as Locale)
  : "en";

// Svelte stores
export const locale = writable<Locale>(browserLang);
export const t = writable(translations[browserLang]);

// Change the locale dynamically
export function setLocale(newLocale: Locale) {
  if (translations[newLocale]) {
    locale.set(newLocale);
    t.set(translations[newLocale]);
  }
}
```

---

## Step 5. Use translations in a Svelte component

```svelte
<script lang="ts">
  import { t, locale, setLocale } from "$lib/i18n";
  import { onDestroy } from "svelte";

  let translation: {
    home: { title: string; subtitle: string };
    cta: string;
  };

  // Subscribe to the translation store
  const unsubscribe = t.subscribe((value) => {
    translation = value;
  });

  // Cleanup on destroy
  onDestroy(() => {
    unsubscribe();
  });

  // Toggle language
  function toggleLocale() {
    const next = $locale === "en" ? "es" : "en";
    setLocale(next);
  }
</script>

<h2>{translation.home.title}</h2>
<p>{translation.home.subtitle}</p>

<button>{translation.cta}</button>

<button on:click={toggleLocale}>
  {$locale === "en" ? "Switch to Español" : "Cambiar a English"}
</button>
```

---

## Step 6. Run and test

Start your dev server again:

```bash
npm run dev
```

Visit your app and click the toggle button — the text should switch between **English** and **Spanish**, translated by **Open-i18n**.

---

## Docs

- [Open-i18n README](https://github.com/aymenbelarbi/open-i18n#readme)
- [Svelte Documentation](https://svelte.dev/docs)
