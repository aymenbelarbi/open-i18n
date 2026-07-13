import { InteractiveCommand, InteractiveOption } from "interactive-commander";
import Ora from "ora";
import { getConfig, saveConfig } from "../utils/config";
import {
  defaultConfig,
  LocaleCode,
  resolveLocaleCode,
  bucketTypes,
} from "@open-i18n/spec";
import fs from "fs";
import path from "path";
import _ from "lodash";
import { checkbox, confirm, input } from "@inquirer/prompts";
import findLocaleFiles from "../utils/find-locale-paths";
import { ensurePatterns } from "../utils/ensure-patterns";
import updateGitignore from "../utils/update-gitignore";
import { OPENROUTER_FREE_PRESET } from "../localizer/free-tier/preset";
import cursorInitCmd from "./init/cursor";

const throwHelpError = (option: string, value: string) => {
  // Better error message for invalid locale or bucket format inputs
  throw new Error(
    `Invalid ${option}: "${value}".\n\n` +
      `Accepted formats:\n` +
      `  es,fr\n` +
      `  es fr\n` +
      `  'es', 'fr'`,
  );
};

// Parses comma or space separated list of values, removing extra whitespace and quotes
export const parseListInput = (value: string): string[] =>
  value
    .split(/[,\s]+/)
    .map((v) => v.replace(/^['"]|['"]$/g, ""))
    .filter(Boolean);


export default new InteractiveCommand()
  .command("init")
  .description("Create i18n.json configuration file for a new project")
  .helpOption("-h, --help", "Show help")
  .addOption(
    new InteractiveOption(
      "-f --force",
      "Overwrite existing configuration instead of aborting initialization (destructive operation)",
    )
      .prompt(undefined)
      .default(false),
  )
  .addOption(
    new InteractiveOption(
      "-s --source <locale>",
      "Primary language of your application that content will be translated from. Defaults to 'en'",
    )
      .argParser((value) => {
        try {
          resolveLocaleCode(value as LocaleCode);
        } catch (e) {
          throwHelpError("locale", value);
        }
        return value;
      })
      .default("en"),
  )
  .addOption(
    new InteractiveOption(
      "-t --targets <locale...>",
      "Target languages to translate to. Accepts locale codes like 'es', 'fr', 'de-AT' separated by commas or spaces. Defaults to 'es'",
    )
      .argParser((value: string) => {
        const values = parseListInput(value) as LocaleCode[];
        values.forEach((value) => {
          try {
            resolveLocaleCode(value);
          } catch (e) {
            throwHelpError("locale", value);
          }
        });
        return values;
      })
      .default("es"),
  )
  .addOption(
    new InteractiveOption(
      "-b, --bucket <type>",
      "File format for your translation files. Must match a supported type such as json, yaml, or android",
    )
      .argParser((value) => {
        if (!bucketTypes.includes(value as (typeof bucketTypes)[number])) {
          throwHelpError("bucket format", value);
        }
        return value;
      })
      .default("json"),
  )
  .addOption(
    new InteractiveOption(
      "-p, --paths [path...]",
      "File paths containing translations when using --no-interactive mode. Specify paths with [locale] placeholder, separated by commas or spaces",
    )
      .argParser((value) => {
        if (!value || value.length === 0) return [];
        const values = parseListInput(value);

        for (const p of values) {
          try {
            const dirPath = path.dirname(p);
            const stats = fs.statSync(dirPath);
            if (!stats.isDirectory()) {
              throw new Error(`${dirPath} is not a directory`);
            }
          } catch (err) {
            throw new Error(`Invalid path: ${p}`);
          }
        }
        return values;
      })
      .prompt(undefined) // make non-interactive
      .default([]),
  )
  .addOption(
    new InteractiveOption(
      "--provider <preset>",
      "Translation provider preset. Use 'openrouter-free' to translate with free OpenRouter models (default preset, written explicitly for customization)",
    )
      .argParser((value) => {
        if (value !== "openrouter-free") {
          throw new Error(
            `Invalid provider preset: "${value}". Supported presets: openrouter-free`,
          );
        }
        return value;
      })
      .prompt(undefined) // make non-interactive
      .default(undefined),
  )
  .action(async (options, command) => {
    // The -y/--no-interactive flag is registered by .interactive() on the
    // root command; its parsed value only surfaces via optsWithGlobals(),
    // not in this command's own options object.
    const isInteractive =
      command.optsWithGlobals().interactive ?? options.interactive;

    const spinner = Ora().start("Initializing project");

    let existingConfig = await getConfig(false);
    if (existingConfig && !options.force) {
      spinner.fail("Project already initialized");
      return process.exit(1);
    }

    const newConfig = _.cloneDeep(defaultConfig);

    newConfig.locale.source = options.source;
    newConfig.locale.targets = options.targets;

    if (!isInteractive) {
      newConfig.buckets = {
        [options.bucket]: {
          include: options.paths || [],
        },
      };
    } else {
      let selectedPatterns: string[] = [];
      const localeFiles = findLocaleFiles(options.bucket);

      if (!localeFiles) {
        spinner.warn(
          `Bucket type "${options.bucket}" does not supported automatic initialization. Add paths to "i18n.json" manually.`,
        );
        newConfig.buckets = {
          [options.bucket]: {
            include: options.paths || [],
          },
        };
      } else {
        const { patterns, defaultPatterns } = localeFiles;

        if (patterns.length > 0) {
          spinner.succeed("Found existing locale files:");

          selectedPatterns = await checkbox({
            message: "Select the paths to use",
            choices: patterns.map((value) => ({
              value,
            })),
          });
        } else {
          spinner.succeed("No existing locale files found.");
        }

        if (selectedPatterns.length === 0) {
          const useDefault = await confirm({
            message: `Use (and create) default path ${defaultPatterns.join(
              ", ",
            )}?`,
          });
          if (useDefault) {
            ensurePatterns(defaultPatterns, options.source);
            selectedPatterns = defaultPatterns;
          }
        }

        if (selectedPatterns.length === 0) {
          const customPaths = await input({
            message: "Enter paths to use",
          });
          selectedPatterns = parseListInput(customPaths);
        }

        newConfig.buckets = {
          [options.bucket]: {
            include: selectedPatterns || [],
          },
        };
      }
    }

    // The free-tier OpenRouter preset is the default: `--provider openrouter-free`
    // writes it explicitly into i18n.json, while omitting a provider leaves the
    // config bare and the CLI falls back to the same preset at runtime.
    const writePreset = options.provider === "openrouter-free";
    if (writePreset) {
      newConfig.provider = _.cloneDeep(OPENROUTER_FREE_PRESET);
    }

    await saveConfig(newConfig);

    spinner.succeed(
      writePreset
        ? "Project initialized with the free-tier OpenRouter provider"
        : "Project initialized (defaults to free OpenRouter models)",
    );

    // BYOK — the only requirement is an OpenRouter API key in the environment.
    if (process.env.OPENROUTER_API_KEY) {
      Ora().succeed("OPENROUTER_API_KEY detected");
    } else {
      Ora().warn(
        "Set OPENROUTER_API_KEY in your environment before running translations.",
      );
    }
    updateGitignore();
    Ora().info(
      "Free models are rate-limited per OpenRouter account (requests/day). Edit the model chains in i18n.json as free models rotate.",
    );
  })
  .addCommand(cursorInitCmd);
