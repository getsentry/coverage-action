import * as Sentry from "@sentry/node";

// sentry/coverage-action project. DSNs only allow sending events, so they're safe to ship.
const DSN =
  "https://342159cc82c1846c0410f7b7d8dd5d1d@o1.ingest.us.sentry.io/4512604120678400";

/** Expected failures on fork PRs or missing permissions, not bugs. */
const IGNORED_HTTP_STATUSES = new Set([401, 403, 404]);

/**
 * Send crash reports for this action to Sentry, unless the user opted out.
 * Only the error, its stack, and a few run tags are sent: no request data,
 * environment, or file contents.
 */
export function initTelemetry(enabled: boolean): void {
  Sentry.initWithoutDefaultIntegrations({
    dsn: DSN,
    enabled,
    release: process.env.GITHUB_ACTION_REF || undefined,
    environment: "production",
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    serverName: "github-actions",
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
    ],
    beforeSend: scrubEvent,
  });

  Sentry.setTags({
    event_name: process.env.GITHUB_EVENT_NAME,
    runner_os: process.env.RUNNER_OS,
    node: process.version,
  });
}

/**
 * Report an error that the action handled, tagged with the step it happened in.
 */
export function captureError(error: unknown, step: string): void {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === "number" && IGNORED_HTTP_STATUSES.has(status)) {
    return;
  }

  Sentry.withScope((scope) => {
    scope.setTag("step", step);
    Sentry.captureException(error);
  });
}

/**
 * Wait for queued reports to be sent. Telemetry must never fail the action.
 */
export async function flushTelemetry(): Promise<void> {
  try {
    await Sentry.flush(2000);
  } catch {
    // Nothing the user can do about it.
  }
}

/**
 * Replace the user's workspace path in messages and stack frames, so repo
 * paths don't leave the runner.
 */
function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const workspace = process.env.GITHUB_WORKSPACE;
  if (!workspace) {
    return event;
  }

  const scrub = (text?: string) => text?.split(workspace).join("<workspace>");
  for (const exception of event.exception?.values ?? []) {
    exception.value = scrub(exception.value);
    for (const frame of exception.stacktrace?.frames ?? []) {
      frame.filename = scrub(frame.filename);
      frame.abs_path = scrub(frame.abs_path);
    }
  }
  event.message = scrub(event.message);
  return event;
}
