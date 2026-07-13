// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import fs from "fs";
import path from "path";
import { I18nConfig } from "@open-i18n/spec";

type Provider = NonNullable<I18nConfig["provider"]>;
type TermEntry = NonNullable<
  NonNullable<Provider["terminology"]>["terms"]
>[number];

const MAX_FILE_BYTES = 5 * 1024 * 1024; // guard against accidental huge files

// Columns that are term attributes rather than per-locale targets.
const SPECIAL_COLUMNS = new Set([
  "source",
  "target",
  "enforce",
  "casesensitive",
  "note",
]);

function readFile(baseDir: string, relPath: string, kind: string): string {
  const full = path.resolve(baseDir, relPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(full);
  } catch {
    throw new Error(`${kind} file not found: ${relPath} (resolved ${full})`);
  }
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error(`${kind} file too large (> 5 MB): ${relPath}`);
  }
  return fs.readFileSync(full, "utf8");
}

/** Minimal RFC-4180-ish CSV parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  // trailing field/row (no final newline)
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function toBool(value: string | undefined): boolean | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  return /^(true|yes|1)$/i.test(value.trim());
}

/**
 * CSV term file. The header names the columns; `source` is required. A column
 * named `target` is a flat all-locale target; `enforce`/`caseSensitive`/`note`
 * are attributes; every other column header is treated as a locale code whose
 * cell is that locale's target.
 */
export function parseTermCsv(text: string): TermEntry[] {
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  const lower = header.map((h) => h.toLowerCase());
  const sourceIdx = lower.indexOf("source");
  if (sourceIdx === -1) {
    throw new Error("CSV term file must have a 'source' column.");
  }

  const localeCols = header
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => !SPECIAL_COLUMNS.has(h.toLowerCase()));

  const terms: TermEntry[] = [];
  for (const cells of rows.slice(1)) {
    const source = (cells[sourceIdx] ?? "").trim();
    if (!source) continue;

    const targets: Record<string, string> = {};
    for (const { h, i } of localeCols) {
      const v = (cells[i] ?? "").trim();
      if (v) targets[h] = v;
    }
    const flatTarget = (cells[lower.indexOf("target")] ?? "").trim();
    const term: TermEntry = { source };
    if (Object.keys(targets).length > 0) term.targets = targets;
    if (flatTarget) term.target = flatTarget;
    const enforce = toBool(cells[lower.indexOf("enforce")]);
    if (enforce !== undefined) term.enforce = enforce;
    const cs = toBool(cells[lower.indexOf("casesensitive")]);
    if (cs !== undefined) term.caseSensitive = cs;
    const note = (cells[lower.indexOf("note")] ?? "").trim();
    if (note) term.note = note;
    terms.push(term);
  }
  return terms;
}

export function parseTermJson(text: string, relPath: string): TermEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Invalid JSON in term file ${relPath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  const arr = Array.isArray(data)
    ? data
    : Array.isArray((data as any)?.terms)
      ? (data as any).terms
      : null;
  if (!arr) {
    throw new Error(
      `Term file ${relPath} must be a JSON array of terms (or { "terms": [...] }).`,
    );
  }
  return arr as TermEntry[];
}

function loadTermFile(baseDir: string, relPath: string): TermEntry[] {
  const text = readFile(baseDir, relPath, "Terminology");
  const ext = path.extname(relPath).toLowerCase();
  if (ext === ".json") return parseTermJson(text, relPath);
  if (ext === ".csv") return parseTermCsv(text);
  throw new Error(
    `Unsupported term file extension "${ext}" (${relPath}); use .csv or .json.`,
  );
}

/**
 * Resolve external terminology/voice files referenced by a provider into a new
 * provider with their contents inlined: file terms are merged *before* inline
 * `terms` (so inline entries win on conflict), and a voice `file` is appended
 * to `brandVoice.instructions`. Returns the provider unchanged when nothing is
 * referenced. `baseDir` defaults to the current working directory (where the
 * CLI runs, i.e. alongside i18n.json).
 */
export function resolveProviderResources(
  provider: Provider,
  baseDir: string = process.cwd(),
): Provider {
  const terminology = provider.terminology;
  const brandVoice = provider.brandVoice;
  const fileList = terminology?.files ?? [];
  const voiceFile = brandVoice?.file;
  if (fileList.length === 0 && !voiceFile) {
    return provider;
  }

  const next: Provider = { ...provider };

  if (fileList.length > 0) {
    const fileTerms = fileList.flatMap((f) => loadTermFile(baseDir, f));
    next.terminology = {
      ...terminology,
      terms: [...fileTerms, ...(terminology?.terms ?? [])],
    };
  }

  if (voiceFile) {
    const guide = readFile(baseDir, voiceFile, "Voice guide").trim();
    const merged = [brandVoice?.instructions, guide]
      .filter((s): s is string => !!s && s.trim().length > 0)
      .join("\n\n");
    next.brandVoice = { ...brandVoice, instructions: merged };
  }

  return next;
}
