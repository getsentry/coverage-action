import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { DefaultArtifactClient } from "@actions/artifact";
import * as core from "@actions/core";
import type { AggregatedCoverageResults } from "../types/coverage.js";
import type { AggregatedTestResults } from "../types/test-results.js";
import { createOctokit } from "./octokit.js";
import { captureError } from "./telemetry.js";

/**
 * Workflow run conclusions we consider valid for downloading base artifacts.
 * We accept "success" and "failure" because a workflow can have overall
 * "failure" conclusion due to unrelated jobs while the job that uploaded
 * the coverage artifact succeeded. We exclude "cancelled", "timed_out",
 * "action_required", and "stale" as those may have incomplete artifacts.
 */
const VALID_RUN_CONCLUSIONS = new Set(["success", "failure"]);

/** The JSON file each artifact type holds, as written by the upload methods. */
const RESULTS_FILES = {
  test: "test-results.json",
  coverage: "coverage-results.json",
};

/**
 * Manages artifact upload and download for test results comparison
 */
export class ArtifactManager {
  private artifactClient = new DefaultArtifactClient();
  private octokit;
  private baseRuns = new Map<
    string,
    ReturnType<ArtifactManager["fetchBaseRuns"]>
  >();
  private owner: string;
  private repo: string;
  private token: string;

  constructor(token: string) {
    this.token = token;
    this.octokit = createOctokit(token);
    // Get repository info from environment
    const repository = process.env.GITHUB_REPOSITORY || "";
    const [owner, repo] = repository.split("/");
    this.owner = owner || "";
    this.repo = repo || "";
  }

  /**
   * Sanitize branch name to be used in artifact name
   */
  private sanitizeBranchName(branchName: string): string {
    // Replace special characters with hyphens
    return branchName.replace(/[^a-zA-Z0-9-_]/g, "-");
  }

  /**
   * Generate artifact name for a branch.
   * Includes GITHUB_JOB to avoid conflicts when multiple jobs in the same
   * workflow run invoke the action.
   */
  private getArtifactName(
    branchName: string,
    type: "test" | "coverage" = "test",
    flags?: string[],
    name?: string,
  ): string {
    const sanitized = this.sanitizeBranchName(branchName);
    const jobId = process.env.GITHUB_JOB
      ? `-${this.sanitizeBranchName(process.env.GITHUB_JOB)}`
      : "";
    let artifactName = `codecov-${type}-results-${sanitized}${jobId}`;

    // Add name suffix if provided (useful for matrix builds to avoid conflicts)
    if (name) {
      artifactName += `-${this.sanitizeBranchName(name)}`;
    }

    // Add flag suffix if flags are provided
    if (flags && flags.length > 0) {
      const flagSuffix = flags.map((f) => this.sanitizeBranchName(f)).join("-");
      artifactName += `-${flagSuffix}`;
    }

    return artifactName;
  }

  /**
   * Generate artifact name WITHOUT the job ID suffix (for backwards-compatible
   * fallback when downloading from older workflow runs).
   */
  private getLegacyArtifactName(
    branchName: string,
    type: "test" | "coverage" = "test",
    flags?: string[],
    name?: string,
  ): string {
    const sanitized = this.sanitizeBranchName(branchName);
    let artifactName = `codecov-${type}-results-${sanitized}`;

    if (name) {
      artifactName += `-${this.sanitizeBranchName(name)}`;
    }

    if (flags && flags.length > 0) {
      const flagSuffix = flags.map((f) => this.sanitizeBranchName(f)).join("-");
      artifactName += `-${flagSuffix}`;
    }

    return artifactName;
  }

  /**
   * Upload test results as an artifact
   */
  async uploadResults(
    results: AggregatedTestResults,
    branchName: string,
    name?: string,
  ): Promise<void> {
    try {
      const artifactName = this.getArtifactName(
        branchName,
        "test",
        undefined,
        name,
      );
      core.info(`📤 Uploading test results as artifact: ${artifactName}`);

      // Create a temporary directory for the artifact
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codecov-test-"));
      const resultsFile = path.join(tmpDir, RESULTS_FILES.test);

      // Write results to file (without the comparison field to avoid circular data)
      const { comparison: _comparison, ...resultsToSave } = results;
      fs.writeFileSync(resultsFile, JSON.stringify(resultsToSave, null, 2));

      // Upload the artifact
      const uploadResult = await this.artifactClient.uploadArtifact(
        artifactName,
        [resultsFile],
        tmpDir,
      );

      core.info(
        `✅ Test artifact uploaded successfully. ID: ${uploadResult.id}`,
      );

      // Clean up temporary file
      fs.unlinkSync(resultsFile);
      fs.rmdirSync(tmpDir);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      captureError(error, "upload-artifact");
      core.warning(`Failed to upload test artifact: ${message}`);
      // Don't throw - artifact upload failure shouldn't fail the action
    }
  }

  /**
   * Upload coverage results as an artifact
   * @param results The coverage results to upload
   * @param branchName The branch name for the artifact
   * @param flags Optional flags to tag this coverage upload
   * @param name Optional name to differentiate uploads (e.g., in matrix builds)
   */
  async uploadCoverageResults(
    results: AggregatedCoverageResults,
    branchName: string,
    flags?: string[],
    name?: string,
  ): Promise<void> {
    try {
      const artifactName = this.getArtifactName(
        branchName,
        "coverage",
        flags,
        name,
      );
      core.info(`📤 Uploading coverage results as artifact: ${artifactName}`);

      if (flags && flags.length > 0) {
        core.info(`   Flags: ${flags.join(", ")}`);
      }

      // Create a temporary directory for the artifact
      const tmpDir = fs.mkdtempSync(
        path.join(os.tmpdir(), "codecov-coverage-"),
      );
      const resultsFile = path.join(tmpDir, RESULTS_FILES.coverage);

      // Write results to file (without the comparison field to avoid circular data)
      // Include flags and name metadata in the saved results
      const { comparison: _comparison, ...resultsToSave } = results;
      fs.writeFileSync(resultsFile, JSON.stringify(resultsToSave, null, 2));

      // Upload the artifact
      const uploadResult = await this.artifactClient.uploadArtifact(
        artifactName,
        [resultsFile],
        tmpDir,
      );

      core.info(
        `✅ Coverage artifact uploaded successfully. ID: ${uploadResult.id}`,
      );

      // Clean up temporary file
      fs.unlinkSync(resultsFile);
      fs.rmdirSync(tmpDir);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      captureError(error, "upload-artifact");
      core.warning(`Failed to upload coverage artifact: ${message}`);
      // Don't throw - artifact upload failure shouldn't fail the action
    }
  }

  /**
   * Test and coverage lookups both need the base runs, so fetch them once per branch.
   */
  private findBaseRuns(baseBranch: string) {
    let runs = this.baseRuns.get(baseBranch);
    if (!runs) {
      runs = this.fetchBaseRuns(baseBranch);
      this.baseRuns.set(baseBranch, runs);
    }
    return runs;
  }

  private async fetchBaseRuns(baseBranch: string) {
    const currentRun = await this.octokit.rest.actions.getWorkflowRun({
      owner: this.owner,
      repo: this.repo,
      run_id: Number(process.env.GITHUB_RUN_ID),
    });
    core.info(
      `   Searching completed runs of ${currentRun.data.path} on '${baseBranch}'`,
    );

    // Find the latest completed runs of the current workflow on the base branch.
    // We use "completed" instead of "success" because the overall workflow
    // conclusion may be "failure" due to unrelated jobs failing, even when
    // the job that uploaded the coverage artifact succeeded.
    const workflowRunsResponse =
      await this.octokit.rest.actions.listWorkflowRuns({
        owner: this.owner,
        repo: this.repo,
        workflow_id: currentRun.data.workflow_id,
        branch: baseBranch,
        status: "completed",
        per_page: 10,
      });

    // Filter to runs with valid conclusions (success, failure) — exclude
    // cancelled/timed_out runs that may have incomplete artifacts.
    return workflowRunsResponse.data.workflow_runs.filter(
      (r) =>
        r.conclusion &&
        VALID_RUN_CONCLUSIONS.has(r.conclusion) &&
        // A fork's branch can have the base branch's name, and so its artifact names too.
        r.head_repository?.full_name === `${this.owner}/${this.repo}`,
    );
  }

  /**
   * List every artifact of a run. The API returns 30 per page by default,
   * so runs with many matrix jobs would otherwise hide the one we need.
   */
  private listRunArtifacts(runId: number) {
    return this.octokit.paginate(
      this.octokit.rest.actions.listWorkflowRunArtifacts,
      { owner: this.owner, repo: this.repo, run_id: runId, per_page: 100 },
    );
  }

  /**
   * Download test results from a base branch artifact using GitHub API
   */
  async downloadBaseResults(
    baseBranch: string,
    name?: string,
  ): Promise<AggregatedTestResults | null> {
    return this.downloadBase(
      baseBranch,
      [
        this.getArtifactName(baseBranch, "test", undefined, name),
        this.getArtifactName(baseBranch, "test"),
        this.getLegacyArtifactName(baseBranch, "test", undefined, name),
        this.getLegacyArtifactName(baseBranch, "test"),
      ],
      "test",
    );
  }

  /**
   * Download coverage results from a base branch artifact using GitHub API
   * @param baseBranch The base branch to download from
   * @param flags Optional flags to match specific flagged coverage
   * @param name Optional name to match specific named coverage (e.g., from matrix builds)
   */
  async downloadBaseCoverageResults(
    baseBranch: string,
    flags?: string[],
    name?: string,
  ): Promise<AggregatedCoverageResults | null> {
    if (flags && flags.length > 0) {
      core.info(`   Looking for flags: ${flags.join(", ")}`);
    }

    // In order of preference: flagged/named with job ID (current format),
    // unflagged with job ID, then the same two without job ID (legacy format).
    return this.downloadBase(
      baseBranch,
      [
        this.getArtifactName(baseBranch, "coverage", flags, name),
        this.getArtifactName(baseBranch, "coverage"),
        this.getLegacyArtifactName(baseBranch, "coverage", flags, name),
        this.getLegacyArtifactName(baseBranch, "coverage"),
      ],
      "coverage",
    );
  }

  /**
   * Find the newest base run that has one of the given artifacts, and read
   * the results file out of it. Names are tried in order within each run.
   */
  private async downloadBase<T>(
    baseBranch: string,
    names: string[],
    type: "test" | "coverage",
  ): Promise<T | null> {
    const artifactNamesToTry = [...new Set(names)];
    const resultsFileName = RESULTS_FILES[type];

    try {
      core.info(
        `📥 Attempting to download base ${type} results: ${artifactNamesToTry[0]}`,
      );

      const validRuns = await this.findBaseRuns(baseBranch);

      if (validRuns.length === 0) {
        core.info(
          `ℹ️ No completed workflow runs found for branch '${baseBranch}'`,
        );
        return null;
      }

      for (const run of validRuns) {
        const artifacts = await this.listRunArtifacts(run.id);

        for (const nameToTry of artifactNamesToTry) {
          const artifact = artifacts.find(
            (a) => a.name === nameToTry && !a.expired,
          );
          if (!artifact) {
            continue;
          }

          core.info(
            `Found ${type} artifact '${nameToTry}' from run #${run.run_number}`,
          );

          const tmpDir = fs.mkdtempSync(
            path.join(os.tmpdir(), `codecov-base-${type}-`),
          );
          try {
            // Streams the zip and extracts it in one go.
            await this.artifactClient.downloadArtifact(artifact.id, {
              path: tmpDir,
              findBy: {
                token: this.token,
                workflowRunId: run.id,
                repositoryOwner: this.owner,
                repositoryName: this.repo,
              },
            });

            const resultsFile = path.join(tmpDir, resultsFileName);
            if (!fs.existsSync(resultsFile)) {
              core.warning(
                `Downloaded artifact does not contain ${resultsFileName}`,
              );
              return null;
            }

            const results = JSON.parse(
              fs.readFileSync(resultsFile, "utf-8"),
            ) as T;
            core.info(
              `✅ Base ${type} results downloaded and extracted successfully`,
            );
            return results;
          } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
          }
        }
      }

      core.info(
        `ℹ️ No artifact '${artifactNamesToTry[0]}' found in recent workflow runs`,
      );
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      captureError(error, "download-base");
      core.warning(`Failed to download base ${type} artifact: ${message}`);
      return null;
    }
  }

  /**
   * Get the current branch name from the GitHub context
   */
  static getCurrentBranch(): string {
    // Try to get from GITHUB_REF
    const ref = process.env.GITHUB_REF || "";

    if (ref.startsWith("refs/heads/")) {
      return ref.replace("refs/heads/", "");
    }

    if (ref.startsWith("refs/pull/")) {
      // For PRs, use the head ref
      return process.env.GITHUB_HEAD_REF || "unknown";
    }

    return "unknown";
  }
}
