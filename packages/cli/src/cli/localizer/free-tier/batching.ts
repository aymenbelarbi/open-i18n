// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

export type BatchItem = {
  key: string;
  text: string;
};

export type Batch = {
  items: BatchItem[];
  chars: number;
  oversize: boolean;
};

export type PackOptions = {
  maxKeys: number;
  maxChars: number;
  oversizeItemChars: number;
};

export const DEFAULT_PACK_OPTIONS: PackOptions = {
  maxKeys: 40,
  maxChars: 8000,
  oversizeItemChars: 4000,
};

/**
 * Pack items into batches that respect maxKeys and maxChars. An item whose
 * text is at or above oversizeItemChars is emitted alone and flagged, so a
 * single huge string never drags a whole batch over the request size limit.
 */
export function packItems(
  items: BatchItem[],
  options: Partial<PackOptions> = {},
): Batch[] {
  const { maxKeys, maxChars, oversizeItemChars } = {
    ...DEFAULT_PACK_OPTIONS,
    ...options,
  };

  const batches: Batch[] = [];
  let current: BatchItem[] = [];
  let currentChars = 0;

  const flush = () => {
    if (current.length > 0) {
      batches.push({ items: current, chars: currentChars, oversize: false });
      current = [];
      currentChars = 0;
    }
  };

  for (const item of items) {
    const itemChars = item.text.length;

    if (itemChars >= oversizeItemChars) {
      flush();
      batches.push({ items: [item], chars: itemChars, oversize: true });
      continue;
    }

    const wouldExceedKeys = current.length + 1 > maxKeys;
    const wouldExceedChars =
      current.length > 0 && currentChars + itemChars > maxChars;
    if (wouldExceedKeys || wouldExceedChars) {
      flush();
    }

    current.push(item);
    currentChars += itemChars;
  }

  flush();

  return batches;
}
