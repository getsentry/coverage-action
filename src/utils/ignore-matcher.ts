import * as fs from "node:fs";
import * as path from "node:path";
import { Minimatch } from "minimatch";

/**
 * Create a function that tells whether a source file from a coverage report
 * matches one of the `ignore` patterns. Patterns are globs relative to the
 * workspace. A plain path also matches everything inside that folder.
 */
export function createIgnoreMatcher(
  patterns: string[],
  workspace: string,
  fileExists: (filePath: string) => boolean = fs.existsSync,
): (filePath: string) => boolean {
  const matchers = patterns.flatMap(compilePattern);
  if (matchers.length === 0) return () => false;

  return (filePath) => {
    const candidates = toRepoPaths(filePath, workspace, fileExists);
    return matchers.some((matcher) => candidates.some((c) => matcher.match(c)));
  };
}

function compilePattern(pattern: string): Minimatch[] {
  const options = {
    dot: true,
    nocomment: true,
    // why: a negated pattern would otherwise ignore every other file
    nonegate: true,
  };
  const normalized = pattern.replace(/^\.?\//, "").replace(/\/+$/, "");
  const matcher = new Minimatch(normalized, options);
  return matcher.hasMagic()
    ? [matcher]
    : [matcher, new Minimatch(`${normalized}/**`, options)];
}

/**
 * Reports can hold absolute paths or Go import paths
 * (github.com/owner/repo/pkg/file.go). Drop leading folders until the rest
 * is a file in the workspace. Return the reported path too: a generated file
 * may not be in the checkout, and the search can then find an unrelated file
 * with the same name.
 */
function toRepoPaths(
  filePath: string,
  workspace: string,
  fileExists: (filePath: string) => boolean,
): string[] {
  const toPosix = (p: string) => p.replace(/\\/g, "/");
  const root = `${toPosix(workspace).replace(/\/+$/, "")}/`;
  const posixPath = toPosix(filePath);
  const relative = posixPath.startsWith(root)
    ? posixPath.slice(root.length)
    : posixPath;
  const segments = path.posix
    .normalize(relative)
    .split("/")
    .filter((segment) => segment && segment !== "..");

  const suffixes = segments.map((_, i) => segments.slice(i).join("/"));
  const existing = suffixes.find((suffix) =>
    fileExists(path.join(workspace, suffix)),
  );
  return existing ? [segments.join("/"), existing] : [segments.join("/")];
}
