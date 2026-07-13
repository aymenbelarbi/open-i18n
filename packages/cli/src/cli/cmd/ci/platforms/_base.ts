import { execSync } from "child_process";
import Z from "zod";

const defaultMessage = "feat: update translations via open-i18n";

interface BasePlatformConfig {
  baseBranchName: string;
  repositoryOwner: string;
  repositoryName: string;
}

export abstract class PlatformKit<
  PlatformConfig extends BasePlatformConfig = BasePlatformConfig,
> {
  abstract branchExists(props: { branch: string }): Promise<boolean>;

  abstract getOpenPullRequestNumber(props: {
    branch: string;
  }): Promise<number | undefined>;

  abstract closePullRequest(props: {
    pullRequestNumber: number;
  }): Promise<void>;

  abstract createPullRequest(props: {
    head: string;
    title: string;
    body?: string;
  }): Promise<number>;

  abstract commentOnPullRequest(props: {
    pullRequestNumber: number;
    body: string;
  }): Promise<void>;

  abstract get platformConfig(): PlatformConfig;

  abstract buildPullRequestUrl(pullRequestNumber: number): string;

  gitConfig(token?: string, repoUrl?: string) {
    if (token && repoUrl) {
      execSync(`git remote set-url origin ${repoUrl}`, {
        stdio: "inherit",
      });
    }
  }

  get config() {
    const env = Z.object({
      OPEN_I18N_PULL_REQUEST: Z.preprocess(
        (val) => val === "true" || val === true,
        Z.boolean(),
      ),
      OPEN_I18N_COMMIT_MESSAGE: Z.string().optional(),
      OPEN_I18N_PULL_REQUEST_TITLE: Z.string().optional(),
      OPEN_I18N_COMMIT_AUTHOR_NAME: Z.string().optional(),
      OPEN_I18N_COMMIT_AUTHOR_EMAIL: Z.string().optional(),
      OPEN_I18N_WORKING_DIRECTORY: Z.string().optional(),
      OPEN_I18N_PROCESS_OWN_COMMITS: Z.preprocess(
        (val) => val === "true" || val === true,
        Z.boolean(),
      ).optional(),
      OPEN_I18N_GPG_SIGN: Z.preprocess(
        (val) => val === "true" || val === true,
        Z.boolean(),
      ).optional(),
    }).parse(process.env);

    return {
      isPullRequestMode: env.OPEN_I18N_PULL_REQUEST,
      commitMessage: env.OPEN_I18N_COMMIT_MESSAGE || defaultMessage,
      pullRequestTitle: env.OPEN_I18N_PULL_REQUEST_TITLE || defaultMessage,
      commitAuthorName: env.OPEN_I18N_COMMIT_AUTHOR_NAME || "open-i18n",
      commitAuthorEmail:
        env.OPEN_I18N_COMMIT_AUTHOR_EMAIL || "open-i18n@users.noreply.github.com",
      workingDir: env.OPEN_I18N_WORKING_DIRECTORY || ".",
      processOwnCommits: env.OPEN_I18N_PROCESS_OWN_COMMITS || false,
      gpgSign: env.OPEN_I18N_GPG_SIGN || false,
    };
  }
}

export interface IConfig {
  isPullRequestMode: boolean;
  commitMessage: string;
  pullRequestTitle: string;
}
