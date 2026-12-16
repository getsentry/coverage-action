import * as core from "@actions/core";
import { GitHubClient } from "../utils/github-client.js";
import { captureError } from "../utils/telemetry.js";

export class StatusReporter {
  private client: GitHubClient;
  private statusKey?: string;

  /**
   * @param statusKey Optional key appended to every status context, e.g.
   *   `codecov/patch (frontend)`. Steps that share this action and report on
   *   the same commit need distinct keys, or each overwrites the other's status.
   */
  constructor(token: string, statusKey?: string) {
    this.client = new GitHubClient(token);
    this.statusKey = statusKey;
  }

  /**
   * Report status check to GitHub
   */
  async reportStatus(
    context: string,
    state: "success" | "failure" | "pending",
    description: string,
    targetUrl?: string,
  ): Promise<void> {
    const reportedContext = this.statusKey
      ? `${context} (${this.statusKey})`
      : context;

    try {
      // Use the exposed octokit instance and context info from GitHubClient
      // We need to access private properties or extend GitHubClient to support this.
      // Since GitHubClient wraps octokit and doesn't expose it directly in the current implementation,
      // we'll rely on a new method we'll need to add to GitHubClient, or use the existing patterns.

      // Checking GitHubClient implementation first...
      // It seems we need to extend GitHubClient to support createCommitStatus
      await this.client.createCommitStatus(
        reportedContext,
        state,
        description,
        targetUrl,
      );

      core.info(
        `✅ Reported status '${reportedContext}': ${state} - ${description}`,
      );
    } catch (error) {
      captureError(error, "commit-status");
      core.warning(
        `Failed to report status '${reportedContext}': ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
