import { getOctokit } from "@actions/github";
import { retry } from "@octokit/plugin-retry";

/**
 * Octokit client that retries server errors and rate-limit responses,
 * so a brief GitHub hiccup doesn't skip the comment or base comparison.
 */
export function createOctokit(token: string) {
  return getOctokit(token, {}, retry);
}
