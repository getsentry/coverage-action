import * as fs from "node:fs";
import * as path from "node:path";
import * as core from "@actions/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactManager } from "../utils/artifact-manager.js";

const getWorkflowRun = vi.fn();
const listWorkflowRuns = vi.fn();
const listWorkflowRunArtifacts = vi.fn();
const downloadArtifact = vi.fn();

vi.mock("@actions/github", () => ({
  getOctokit: () => ({
    // Fetch pages until one comes back short, like Octokit's paginate.
    paginate: async (
      fn: (params: object) => Promise<{ data: { artifacts: unknown[] } }>,
      params: { per_page?: number },
    ) => {
      const items: unknown[] = [];
      for (let page = 1; ; page++) {
        const { data } = await fn({ ...params, page });
        items.push(...data.artifacts);
        if (data.artifacts.length < (params.per_page ?? 30)) return items;
      }
    },
    rest: {
      actions: {
        getWorkflowRun,
        listWorkflowRuns,
        listWorkflowRunArtifacts,
      },
    },
  }),
}));

vi.mock("@actions/core", () => ({
  info: vi.fn(),
  warning: vi.fn(),
}));

vi.mock("@actions/artifact", () => ({
  DefaultArtifactClient: class {
    uploadArtifact = vi.fn();
    downloadArtifact = downloadArtifact;
  },
}));

const coverageArtifactName = "codecov-coverage-results-main-test";
const testArtifactName = "codecov-test-results-main-test";

function run(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    run_number: id,
    conclusion: "success",
    head_repository: { full_name: "owner/repo" },
    ...overrides,
  };
}

/** Download writes the artifact's files into the requested directory, like the real client. */
function givenDownload(fileName: string, content: unknown) {
  downloadArtifact.mockImplementation(
    async (_id: number, options: { path: string }) => {
      fs.writeFileSync(
        path.join(options.path, fileName),
        JSON.stringify(content),
      );
      return { downloadPath: options.path };
    },
  );
}

function givenBaseRuns(runs: ReturnType<typeof run>[]) {
  listWorkflowRuns.mockResolvedValue({ data: { workflow_runs: runs } });
}

function givenArtifacts(artifactsByRun: Record<number, string>) {
  listWorkflowRunArtifacts.mockImplementation(
    async ({ run_id }: { run_id: number }) => ({
      data: {
        artifacts: artifactsByRun[run_id]
          ? [{ id: run_id * 10, name: artifactsByRun[run_id], expired: false }]
          : [],
      },
    }),
  );
}

describe("ArtifactManager base lookup", () => {
  let manager: ArtifactManager;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GITHUB_REPOSITORY", "owner/repo");
    vi.stubEnv("GITHUB_RUN_ID", "1234");
    vi.stubEnv("GITHUB_JOB", "test");
    getWorkflowRun.mockResolvedValue({
      data: { workflow_id: 42, path: ".github/workflows/ci.yml" },
    });
    givenBaseRuns([]);
    givenArtifacts({});
    manager = new ArtifactManager("token");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists completed runs of the current workflow on the base branch", async () => {
    await manager.downloadBaseCoverageResults("main");

    expect(getWorkflowRun).toHaveBeenCalledWith({
      owner: "owner",
      repo: "repo",
      run_id: 1234,
    });
    expect(listWorkflowRuns).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: "owner",
        repo: "repo",
        workflow_id: 42,
        branch: "main",
        status: "completed",
      }),
    );
    expect(core.info).toHaveBeenCalledWith(
      expect.stringContaining(".github/workflows/ci.yml"),
    );
  });

  it("never checks runs from other repositories, or skipped or cancelled runs", async () => {
    givenBaseRuns([
      run(1, { head_repository: { full_name: "someone/repo" } }),
      run(2, { conclusion: "skipped" }),
      run(3, { conclusion: "cancelled" }),
      run(4, { conclusion: "failure" }),
    ]);

    await manager.downloadBaseCoverageResults("main");

    expect(listWorkflowRunArtifacts).toHaveBeenCalledOnce();
    expect(listWorkflowRunArtifacts).toHaveBeenCalledWith(
      expect.objectContaining({ run_id: 4 }),
    );
  });

  it("downloads and parses the artifact from the first matching run", async () => {
    const coverage = { lineRate: 87.5, files: [] };
    givenBaseRuns([run(5), run(6), run(7)]);
    givenArtifacts({ 6: coverageArtifactName, 7: coverageArtifactName });
    givenDownload("coverage-results.json", coverage);

    const result = await manager.downloadBaseCoverageResults("main");

    expect(result).toEqual(coverage);
    expect(downloadArtifact).toHaveBeenCalledOnce();
    expect(downloadArtifact).toHaveBeenCalledWith(
      60,
      expect.objectContaining({
        findBy: expect.objectContaining({ token: "token", workflowRunId: 6 }),
      }),
    );
    expect(listWorkflowRunArtifacts).not.toHaveBeenCalledWith(
      expect.objectContaining({ run_id: 7 }),
    );
  });

  it("finds the artifact past the first page of a run's artifacts", async () => {
    const coverage = { lineRate: 50, files: [] };
    givenBaseRuns([run(5)]);
    const firstPage = Array.from({ length: 100 }, (_, i) => ({
      id: i,
      name: `other-${i}`,
      expired: false,
    }));
    listWorkflowRunArtifacts
      .mockResolvedValueOnce({ data: { artifacts: firstPage } })
      .mockResolvedValueOnce({
        data: {
          artifacts: [{ id: 500, name: coverageArtifactName, expired: false }],
        },
      });
    givenDownload("coverage-results.json", coverage);

    const result = await manager.downloadBaseCoverageResults("main");

    expect(result).toEqual(coverage);
    expect(downloadArtifact).toHaveBeenCalledWith(
      500,
      expect.objectContaining({
        findBy: expect.objectContaining({ token: "token", workflowRunId: 5 }),
      }),
    );
  });

  it("returns null when the artifact has no results file", async () => {
    givenBaseRuns([run(5)]);
    givenArtifacts({ 5: coverageArtifactName });
    givenDownload("something-else.json", {});

    const result = await manager.downloadBaseCoverageResults("main");

    expect(result).toBeNull();
    expect(core.warning).toHaveBeenCalledWith(
      expect.stringContaining("coverage-results.json"),
    );
  });

  it("looks up the base runs once for both test and coverage results", async () => {
    givenBaseRuns([run(5)]);

    await manager.downloadBaseResults("main");
    await manager.downloadBaseCoverageResults("main");

    expect(getWorkflowRun).toHaveBeenCalledOnce();
    expect(listWorkflowRuns).toHaveBeenCalledOnce();
  });

  it("looks up base test results the same way", async () => {
    const testResults = { totalTests: 3, passedTests: 3 };
    givenBaseRuns([
      run(8, { head_repository: { full_name: "someone/repo" } }),
      run(9),
    ]);
    givenArtifacts({ 8: testArtifactName, 9: testArtifactName });
    givenDownload("test-results.json", testResults);

    const result = await manager.downloadBaseResults("main");

    expect(result).toEqual(testResults);
    expect(listWorkflowRuns).toHaveBeenCalledWith(
      expect.objectContaining({ workflow_id: 42, branch: "main" }),
    );
    expect(downloadArtifact).toHaveBeenCalledWith(
      90,
      expect.objectContaining({
        findBy: expect.objectContaining({ token: "token", workflowRunId: 9 }),
      }),
    );
  });
});
