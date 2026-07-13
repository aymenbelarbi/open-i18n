import dotenv from "dotenv";
dotenv.config();

import { InteractiveCommand } from "interactive-commander";
import figlet from "figlet";
import { vice } from "gradient-string";

import initCmd from "./cmd/init";
import showCmd from "./cmd/show";
import i18nCmd from "./cmd/i18n";
import lockfileCmd from "./cmd/lockfile";
import cleanupCmd from "./cmd/cleanup";
import ciCmd from "./cmd/ci";
import statusCmd from "./cmd/status";
import packageJson from "../../package.json";
import run from "./cmd/run";
import purgeCmd from "./cmd/purge";

export default new InteractiveCommand()
  .name("open-i18n")
  .description("Open-i18n CLI — translate resource files with free OpenRouter models")
  .helpOption("-h, --help", "Show help")
  .addHelpText(
    "beforeAll",
    `
${vice(
  figlet.textSync("OPEN-I18N", {
    font: "ANSI Shadow",
    horizontalLayout: "default",
    verticalLayout: "default",
  }),
)}

⚡️ Open-source localization for web & mobile — powered by free OpenRouter models.

https://github.com/aymenbelarbi/open-i18n
`,
  )
  .version(`v${packageJson.version}`, "-v, --version", "Show version")
  .addCommand(initCmd)
  .interactive(
    "-y, --no-interactive",
    "Run every command in non-interactive mode (no prompts); required when scripting",
  ) // all interactive commands above
  .addCommand(i18nCmd)
  .addCommand(showCmd)
  .addCommand(lockfileCmd)
  .addCommand(cleanupCmd)
  .addCommand(ciCmd)
  .addCommand(statusCmd)
  .addCommand(run)
  .addCommand(purgeCmd)
  .exitOverride((err) => {
    // Exit with code 0 when help or version is displayed
    if (
      err.code === "commander.helpDisplayed" ||
      err.code === "commander.version" ||
      err.code === "commander.help"
    ) {
      process.exit(0);
    }
    process.exit(1);
  });
