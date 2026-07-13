import Z from "zod";
import { bucketTypeSchema } from "@open-i18n/spec";
import { composeLoaders } from "./_utils";
import createJsonLoader from "./json";
import createJson5Loader from "./json5";
import createJsoncLoader from "./jsonc";
import createFlatLoader from "./flat";
import createTextFileLoader from "./text-file";
import createYamlLoader from "./yaml";
import createRootKeyLoader from "./root-key";
import createFlutterLoader from "./flutter";
import { ILoader } from "./_types";
import createAilLoader from "./ail";
import createAndroidLoader from "./android";
import createCsvLoader from "./csv";
import createHtmlLoader from "./html";
import createMarkdownLoader from "./markdown";
import createMarkdocLoader from "./markdoc";
import createMjmlLoader from "./mjml";
import createPropertiesLoader from "./properties";
import createXcodeStringsLoader from "./xcode-strings";
import createXcodeStringsdictLoader from "./xcode-stringsdict";
import createXcodeXcstringsLoader from "./xcode-xcstrings";
import createXcodeXcstringsV2Loader from "./xcode-xcstrings-v2";
import createUnlocalizableLoader from "./unlocalizable";
import { createFormatterLoader, FormatterType } from "./formatters";
import createPoLoader from "./po";
import createXliffLoader from "./xliff";
import createXmlLoader from "./xml";
import createSrtLoader from "./srt";
import createDatoLoader from "./dato";
import createVttLoader from "./vtt";
import createVariableLoader from "./variable";
import createSyncLoader from "./sync";
import createPlutilJsonTextLoader from "./plutil-json-loader";
import createPhpLoader from "./php";
import createVueJsonLoader from "./vue-json";
import createTypescriptLoader from "./typescript";
import createInjectLocaleLoader from "./inject-locale";
import createLockedKeysLoader from "./locked-keys";
import createMdxFrontmatterSplitLoader from "./mdx2/frontmatter-split";
import createMdxCodePlaceholderLoader from "./mdx2/code-placeholder";
import createLocalizableMdxDocumentLoader from "./mdx2/localizable-document";
import createMdxSectionsSplit2Loader from "./mdx2/sections-split-2";
import createLockedPatternsLoader from "./locked-patterns";
import createIgnoredKeysLoader from "./ignored-keys";
import createPreservedKeysLoader from "./preserved-keys";
import createEjsLoader from "./ejs";
import createTwigLoader from "./twig";
import createEnsureKeyOrderLoader from "./ensure-key-order";
import createTxtLoader from "./txt";
import createJsonKeysLoader from "./json-dictionary";
import createCsvPerLocaleLoader from "./csv-per-locale";

type BucketLoaderOptions = {
  returnUnlocalizedKeys?: boolean;
  defaultLocale: string;
  injectLocale?: string[];
  targetLocale?: string;
  formatter?: FormatterType;
  keyColumn?: string;
};

/**
 * Helper function to encode keys for buckets that use flat loader
 * The flat loader encodes keys using encodeURIComponent, so we need to
 * encode locked/ignored keys patterns to match against the encoded keys
 */
function encodeKeys(keys: string[]): string[] {
  return keys.map((key) => encodeURIComponent(key));
}

/**
 * Normalizes patterns for CSV buckets (csv, csv-per-locale)
 * Automatically adds "*\/" prefix if pattern doesn't contain "/" and doesn't start with "*\/"
 * This allows users to write "id" instead of "*\/id"
 */
function normalizeCsvPatterns(patterns: string[]): string[] {
  return patterns.map((pattern) => {
    if (pattern.includes("/") || pattern.startsWith("*/")) {
      return pattern;
    }
    return `*/${pattern}`;
  });
}

export default function createBucketLoader(
  bucketType: Z.infer<typeof bucketTypeSchema>,
  bucketPathPattern: string,
  options: BucketLoaderOptions,
  lockedKeys?: string[],
  lockedPatterns?: string[],
  ignoredKeys?: string[],
  preservedKeys?: string[],
  localizableKeys?: string[],
): ILoader<void, Record<string, any>> {
  // Each entry composes the loader pipeline for one bucket type. The closures
  // capture the function parameters exactly as the previous switch cases did,
  // so loader order and behavior are preserved. Adding a new bucket type is now
  // a single declarative entry instead of a new switch case.
  const factories: Record<string, () => ILoader<any, any>[]> = {
    ail: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createAilLoader(),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    android: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createAndroidLoader(),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    csv: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createCsvLoader({ keyColumn: options.keyColumn }),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    "csv-per-locale": () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createCsvPerLocaleLoader(),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createLockedKeysLoader(normalizeCsvPatterns(lockedKeys || [])),
      createIgnoredKeysLoader(normalizeCsvPatterns(ignoredKeys || [])),
      createPreservedKeysLoader(normalizeCsvPatterns(preservedKeys || [])),
      createSyncLoader(),
      createUnlocalizableLoader(
        options.returnUnlocalizedKeys,
        normalizeCsvPatterns(localizableKeys || []),
      ),
    ],
    html: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "html", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createHtmlLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    ejs: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createEjsLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    json: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "json", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createJsonLoader(),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createInjectLocaleLoader(options.injectLocale),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    json5: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createJson5Loader(),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createInjectLocaleLoader(options.injectLocale),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    jsonc: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createJsoncLoader(),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createInjectLocaleLoader(options.injectLocale),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    markdown: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "markdown", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createMarkdownLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    markdoc: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createMarkdocLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    mdx: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "mdx", bucketPathPattern),
      createMdxCodePlaceholderLoader(),
      createLockedPatternsLoader(lockedPatterns),
      createMdxFrontmatterSplitLoader(),
      createMdxSectionsSplit2Loader(),
      createLocalizableMdxDocumentLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    mjml: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "html", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createMjmlLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    po: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createPoLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createVariableLoader({ type: "python" }),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    properties: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createPropertiesLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    "xcode-strings": () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createXcodeStringsLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    "xcode-stringsdict": () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createXcodeStringsdictLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    "xcode-xcstrings": () => [
      createTextFileLoader(bucketPathPattern),
      createPlutilJsonTextLoader(),
      createLockedPatternsLoader(lockedPatterns),
      createJsonLoader(),
      createXcodeXcstringsLoader(options.defaultLocale),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(encodeKeys(lockedKeys || [])),
      createIgnoredKeysLoader(encodeKeys(ignoredKeys || [])),
      createPreservedKeysLoader(encodeKeys(preservedKeys || [])),
      createSyncLoader(),
      createVariableLoader({ type: "ieee" }),
      createUnlocalizableLoader(
        options.returnUnlocalizedKeys,
        encodeKeys(localizableKeys || []),
      ),
    ],
    "xcode-xcstrings-v2": () => [
      createTextFileLoader(bucketPathPattern),
      createPlutilJsonTextLoader(),
      createLockedPatternsLoader(lockedPatterns),
      createJsonLoader(),
      createXcodeXcstringsV2Loader(options.defaultLocale),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(encodeKeys(lockedKeys || [])),
      createIgnoredKeysLoader(encodeKeys(ignoredKeys || [])),
      createPreservedKeysLoader(encodeKeys(preservedKeys || [])),
      createSyncLoader(),
      createVariableLoader({ type: "ieee" }),
      createUnlocalizableLoader(
        options.returnUnlocalizedKeys,
        encodeKeys(localizableKeys || []),
      ),
    ],
    yaml: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "yaml", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createYamlLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    "yaml-root-key": () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "yaml", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createYamlLoader(),
      createRootKeyLoader(true),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    flutter: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "json", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createJsonLoader(),
      createEnsureKeyOrderLoader(),
      createFlutterLoader(),
      createFlatLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    xliff: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createXliffLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    xml: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createXmlLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    srt: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createSrtLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    dato: () => [
      createDatoLoader(bucketPathPattern),
      createSyncLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    vtt: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createVttLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    php: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createPhpLoader(),
      createSyncLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    "vue-json": () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createVueJsonLoader(),
      createSyncLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    typescript: () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "typescript", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createTypescriptLoader(),
      createFlatLoader(),
      createEnsureKeyOrderLoader(),
      createSyncLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    twig: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createTwigLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    txt: () => [
      createTextFileLoader(bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createTxtLoader(),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
    "json-dictionary": () => [
      createTextFileLoader(bucketPathPattern),
      createFormatterLoader(options.formatter, "json", bucketPathPattern),
      createLockedPatternsLoader(lockedPatterns),
      createJsonLoader(),
      createJsonKeysLoader(),
      createEnsureKeyOrderLoader(),
      createFlatLoader(),
      createInjectLocaleLoader(options.injectLocale),
      createLockedKeysLoader(lockedKeys || []),
      createIgnoredKeysLoader(ignoredKeys || []),
      createPreservedKeysLoader(preservedKeys || []),
      createSyncLoader(),
      createUnlocalizableLoader(options.returnUnlocalizedKeys, localizableKeys),
    ],
  };

  const factory = factories[bucketType];
  if (!factory) {
    throw new Error(`Unsupported bucket type: ${bucketType}`);
  }

  return composeLoaders(...factory());
}
