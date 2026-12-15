import type { ErrorEvent } from "@sentry/node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureError, initTelemetry } from "../utils/telemetry.js";

const captureException = vi.fn();
const setTag = vi.fn();
let initOptions: { beforeSend: (event: ErrorEvent) => ErrorEvent };

vi.mock("@sentry/node", () => ({
  initWithoutDefaultIntegrations: (options: typeof initOptions) => {
    initOptions = options;
  },
  linkedErrorsIntegration: () => ({}),
  dedupeIntegration: () => ({}),
  setTags: vi.fn(),
  captureException: (error: unknown) => captureException(error),
  withScope: (callback: (scope: { setTag: typeof setTag }) => void) =>
    callback({ setTag }),
  flush: vi.fn(),
}));

describe("telemetry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GITHUB_WORKSPACE", "/home/runner/work/repo/repo");
    initTelemetry(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports errors tagged with the step they happened in", () => {
    const error = new Error("boom");

    captureError(error, "download-base");

    expect(captureException).toHaveBeenCalledWith(error);
    expect(setTag).toHaveBeenCalledWith("step", "download-base");
  });

  it("skips permission and not-found API errors, which fork PRs hit normally", () => {
    for (const status of [401, 403, 404]) {
      captureError(Object.assign(new Error("nope"), { status }), "pr-comment");
    }

    expect(captureException).not.toHaveBeenCalled();
  });

  it("still reports server errors from the API", () => {
    captureError(Object.assign(new Error("oops"), { status: 502 }), "pr-diff");

    expect(captureException).toHaveBeenCalledOnce();
  });

  it("removes the workspace path from messages and stack frames", () => {
    const event = initOptions.beforeSend({
      type: undefined,
      exception: {
        values: [
          {
            value: "ENOENT: /home/runner/work/repo/repo/coverage.xml",
            stacktrace: {
              frames: [{ filename: "/home/runner/work/repo/repo/src/a.ts" }],
            },
          },
        ],
      },
    });

    const exception = event.exception?.values?.[0];
    expect(exception?.value).toBe("ENOENT: <workspace>/coverage.xml");
    expect(exception?.stacktrace?.frames?.[0].filename).toBe(
      "<workspace>/src/a.ts",
    );
  });
});
