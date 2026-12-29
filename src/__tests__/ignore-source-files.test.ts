import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AggregatedCoverageResults } from "../types/coverage.js";

const mocks = vi.hoisted(() => ({
  uploadCoverageResults: vi.fn(),
  createCommitStatus: vi.fn(),
  getPrDiff: vi.fn(),
  isPullRequest: vi.fn(),
  flushTelemetry: vi.fn(),
}));

vi.mock("../utils/telemetry.js", () => ({
  initTelemetry: vi.fn(),
  captureError: vi.fn(),
  flushTelemetry: mocks.flushTelemetry,
}));
vi.mock("../utils/artifact-manager.js", () => ({
  ArtifactManager: class {
    static getCurrentBranch = () => "main";
    uploadCoverageResults = mocks.uploadCoverageResults;
    downloadBaseCoverageResults = async () => null;
  },
}));
vi.mock("../utils/github-client.js", () => ({
  GitHubClient: class {
    getContextInfo = () => ({ eventName: "push", owner: "o", repo: "r" });
    getPullRequestCommitRefs = () => ({});
    getPullRequestNumber = () => undefined;
    isPullRequest = mocks.isPullRequest;
    getPrDiff = mocks.getPrDiff;
    createCommitStatus = mocks.createCommitStatus;
  },
}));

const LCOV = `SF:src/a.ts
DA:1,1
DA:2,1
LF:2
LH:2
end_of_record
SF:src/gen/b.ts
DA:1,0
DA:2,0
LF:2
LH:0
end_of_record
`;

describe("ignore in the config file", () => {
  let workspace: string;

  beforeEach(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-ignore-"));
    vi.stubEnv("GITHUB_WORKSPACE", workspace);
    vi.stubEnv("GITHUB_OUTPUT", "");
    // why: @actions/core keeps the first path, so it must outlive the workspace
    vi.stubEnv("GITHUB_STEP_SUMMARY", os.devNull);
    vi.resetModules();
    vi.resetAllMocks();
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
    mocks.isPullRequest.mockReturnValue(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  function write(file: string, content: string): void {
    const target = path.join(workspace, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  /** Run the action until it is done. */
  async function runAction(inputs: Record<string, string>): Promise<void> {
    const defaults = {
      token: "x",
      "base-branch": "main",
      directory: workspace,
      "enable-tests": "false",
      "enable-coverage": "true",
      "disable-search": "false",
      "fail-ci-if-error": "false",
      "handle-no-reports-found": "false",
      "fail-on-error": "false",
      "post-pr-comment": "false",
      verbose: "false",
    };
    for (const [name, value] of Object.entries({ ...defaults, ...inputs })) {
      vi.stubEnv(`INPUT_${name.toUpperCase()}`, value);
    }
    await import("../index.js");
    // The action flushes telemetry as its very last step
    await vi.waitFor(() => expect(mocks.flushTelemetry).toHaveBeenCalled());
  }

  function actionOutput(): string {
    return vi.mocked(process.stdout.write).mock.calls.join("");
  }

  function reportedCoverage(): AggregatedCoverageResults {
    expect(mocks.uploadCoverageResults).toHaveBeenCalledOnce();
    return mocks.uploadCoverageResults.mock.calls[0][0];
  }

  it("leaves ignored source files out of an explicit report", async () => {
    write("lcov.info", LCOV);
    write(".github/coverage.yml", 'coverage:\n  ignore:\n    - "src/gen/**"\n');

    await runAction({ files: path.join(workspace, "lcov.info") });
    const results = reportedCoverage();

    expect(results.lineRate).toBe(100);
    expect(results.files.map((f) => f.path)).toEqual(["src/a.ts"]);
  });

  it("still finds reports stored in an ignored folder", async () => {
    write("tests/lcov.info", LCOV);
    write(".github/coverage.yml", 'coverage:\n  ignore:\n    - "tests/**"\n');

    await runAction({});

    expect(reportedCoverage().lineRate).toBe(50);
  });

  it("doesn't measure an ignored file in a PR with another file's coverage", async () => {
    // Patch analysis falls back to files whose path has the same ending
    write(
      "lcov.info",
      "SF:index.ts\nDA:1,0\nend_of_record\nSF:src/gen/index.ts\nDA:1,1\nend_of_record\n",
    );
    write(".github/coverage.yml", 'ignore:\n  - "src/gen/**"\n');
    mocks.isPullRequest.mockReturnValue(true);
    mocks.getPrDiff.mockResolvedValue(`diff --git a/src/gen/index.ts b/src/gen/index.ts
--- a/src/gen/index.ts
+++ b/src/gen/index.ts
@@ -1,0 +1,1 @@
+const a = 1;
`);

    await runAction({ files: path.join(workspace, "lcov.info") });

    expect(mocks.createCommitStatus).toHaveBeenCalledWith(
      "codecov/patch",
      "success",
      "100.00% >= target 80%",
      undefined,
    );
  });

  it("reports no coverage when every file is ignored", async () => {
    write("lcov.info", LCOV);
    write(
      ".github/coverage.yml",
      'ignore:\n  - "src/**"\ncoverage:\n  status:\n    project:\n      target: 80\n',
    );

    await runAction({ files: path.join(workspace, "lcov.info") });

    expect(mocks.uploadCoverageResults).not.toHaveBeenCalled();
    expect(mocks.createCommitStatus).not.toHaveBeenCalled();
  });

  it("fails when every file is ignored and fail-ci-if-error is on", async () => {
    write("lcov.info", LCOV);
    write(".github/coverage.yml", 'ignore:\n  - "src/**"\n');

    await runAction({
      files: path.join(workspace, "lcov.info"),
      "fail-ci-if-error": "true",
    });
    const { exitCode } = process;
    // why: the test runner would exit with the action's code
    process.exitCode = undefined;

    expect(exitCode).toBe(1);
    expect(actionOutput()).toContain(
      "::error::Action failed: No coverage left: every source file is ignored",
    );
  });

  it.each([
    ["warns when no source file matches", "packages/x/src/gen/**", true],
    ["doesn't warn when a source file matches", "src/gen/**", false],
  ])("%s", async (_name, pattern, expected) => {
    write("lcov.info", LCOV);
    write(".github/coverage.yml", `ignore:\n  - "${pattern}"\n`);

    await runAction({ files: path.join(workspace, "lcov.info") });

    const warning = /::warning::.*ignore.*src\/a\.ts/;
    expect(warning.test(actionOutput())).toBe(expected);
    expect(actionOutput()).not.toContain("::error::");
  });
});
