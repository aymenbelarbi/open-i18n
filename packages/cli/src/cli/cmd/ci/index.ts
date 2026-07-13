import { Command } from "interactive-commander";
import createOra from "ora";
import { IIntegrationFlow } from "./flows/_base";
import { PullRequestFlow } from "./flows/pull-request";
import { InBranchFlow } from "./flows/in-branch";
import { getPlatformKit } from "./platforms";

interface CIOptions {
  parallel?: boolean;
  debug?: boolean;
  pullRequest?: boolean;
  commitMessage?: string;
  pullRequestTitle?: string;
  commitAuthorName?: string;
  commitAuthorEmail?: string;
  workingDirectory?: string;
  processOwnCommits?: boolean;
  gpgSign?: boolean;
}

export default new Command()
  .command("ci")
  .description("Run localization pipeline in CI/CD environment")
  .helpOption("-h, --help", "Show help")
  .option(
    "--parallel [boolean]",
    "Process translations concurrently for faster execution. Defaults to false",
    parseBooleanArg,
  )
  .option(
    "--pull-request [boolean]",
    "Create or update translations on a dedicated branch and manage pull requests automatically. When false, commits directly to current branch. Defaults to false",
    parseBooleanArg,
  )
  .option(
    "--commit-message <message>",
    "Commit message for localization changes. Defaults to 'feat: update translations via open-i18n'",
  )
  .option(
    "--pull-request-title <title>",
    "Title for the pull request when using --pull-request mode. Defaults to 'feat: update translations via open-i18n'",
  )
  .option(
    "--commit-author-name <name>",
    "Git commit author name. Defaults to 'open-i18n'",
  )
  .option(
    "--commit-author-email <email>",
    "Git commit author email. Defaults to 'open-i18n@users.noreply.github.com'",
  )
  .option(
    "--working-directory <dir>",
    "Directory to run localization from (useful for monorepos where localization files are in a subdirectory)",
  )
  .option(
    "--process-own-commits [boolean]",
    "Allow processing commits made by this CI user (bypasses infinite loop prevention)",
    parseBooleanArg,
  )
  .option(
    "--gpg-sign [boolean]",
    "Sign commits with GPG. Requires GPG to be configured in the environment",
    parseBooleanArg,
  )
  .action(async (options: CIOptions) => {
    const env = {
      OPEN_I18N_PULL_REQUEST: options.pullRequest?.toString() || "false",
      ...(options.commitMessage && {
        OPEN_I18N_COMMIT_MESSAGE: options.commitMessage,
      }),
      ...(options.pullRequestTitle && {
        OPEN_I18N_PULL_REQUEST_TITLE: options.pullRequestTitle,
      }),
      ...(options.commitAuthorName && {
        OPEN_I18N_COMMIT_AUTHOR_NAME: options.commitAuthorName,
      }),
      ...(options.commitAuthorEmail && {
        OPEN_I18N_COMMIT_AUTHOR_EMAIL: options.commitAuthorEmail,
      }),
      ...(options.workingDirectory && {
        OPEN_I18N_WORKING_DIRECTORY: options.workingDirectory,
      }),
      ...(options.processOwnCommits && {
        OPEN_I18N_PROCESS_OWN_COMMITS: options.processOwnCommits.toString(),
      }),
      ...(options.gpgSign && {
        OPEN_I18N_GPG_SIGN: options.gpgSign.toString(),
      }),
    };

    process.env = { ...process.env, ...env };

    const ora = createOra();
    const platformKit = getPlatformKit();
    const { isPullRequestMode } = platformKit.config;

    ora.info(`Pull request mode: ${isPullRequestMode ? "on" : "off"}`);

    const flow: IIntegrationFlow = isPullRequestMode
      ? new PullRequestFlow(ora, platformKit)
      : new InBranchFlow(ora, platformKit);

    const canRun = await flow.preRun?.();
    if (canRun === false) {
      return;
    }

    const hasChanges = await flow.run({
      parallel: options.parallel,
    });
    if (!hasChanges) {
      return;
    }

    await flow.postRun?.();
  });

function parseBooleanArg(val: string | boolean | undefined): boolean {
  if (val === true) return true;
  if (typeof val === "string") {
    return val.toLowerCase() === "true";
  }
  return false;
}
