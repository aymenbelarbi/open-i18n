import { I18nConfig } from "@open-i18n/spec";

import createExplicitLocalizer from "./explicit";
import createPseudoLocalizer from "./pseudo";
import createFreeTierLocalizer, { isFreeTierProvider } from "./free-tier";
import { OPENROUTER_FREE_PRESET } from "./free-tier/preset";
import { resolveProviderResources } from "./free-tier/terminology-files";
import { ILocalizer } from "./_types";

export default function createLocalizer(
  provider: I18nConfig["provider"] | "pseudo" | null | undefined,
): ILocalizer {
  if (provider === "pseudo") {
    return createPseudoLocalizer();
  }

  // Zero-config default: translate with free OpenRouter models. Inline any
  // external terminology/voice files (relative to i18n.json) before use.
  const effectiveProvider = resolveProviderResources(
    provider ?? OPENROUTER_FREE_PRESET,
  );

  if (isFreeTierProvider(effectiveProvider)) {
    return createFreeTierLocalizer(effectiveProvider);
  }

  return createExplicitLocalizer(effectiveProvider);
}
