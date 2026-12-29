import { describe, expect, it } from "vitest";
import { createIgnoreMatcher } from "../utils/ignore-matcher.js";

const WORKSPACE = "/home/runner/work/repo/repo";

function matcher(patterns: string[], repoFiles: string[] = []) {
  const existing = new Set(repoFiles.map((f) => `${WORKSPACE}/${f}`));
  return createIgnoreMatcher(patterns, WORKSPACE, (p) => existing.has(p));
}

describe("createIgnoreMatcher", () => {
  it.each([
    ["src/gen/**", "src/gen/deep/b.ts", true],
    ["src/gen/**", "src/a.ts", false],
    ["src/gen/**", "packages/x/src/gen/b.ts", false],
    ["**/*.test.ts", "src/a.test.ts", true],
    ["**/*.test.ts", "a.test.ts", true],
    ["src/*", "src/a.ts", true],
    ["src/*", "src/deep/a.ts", false],
    ["**/gen/**", "src/.hidden/gen/b.ts", true],
    ["src/gen", "src/gen/b.ts", true],
    ["src/gen/", "src/gen/b.ts", true],
    ["./src/gen", "src/gen/b.ts", true],
    ["src/gen", "src/generated.ts", false],
    ["src/a.ts", "src/a.ts", true],
    // A negated pattern must not turn into "ignore everything else"
    ["!src/gen/**", "src/a.ts", false],
  ])("pattern %s on %s -> %s", (pattern, file, expected) => {
    expect(matcher([pattern])(file)).toBe(expected);
  });

  it("matches absolute paths relative to the workspace", () => {
    expect(matcher(["src/gen/**"])(`${WORKSPACE}/src/gen/b.ts`)).toBe(true);
  });

  it("matches Go import paths by the file they point to", () => {
    const isIgnored = matcher(
      ["internal/gen/**"],
      ["internal/gen/b.go", "internal/a.go"],
    );

    expect(isIgnored("github.com/o/r/internal/gen/b.go")).toBe(true);
    expect(isIgnored("github.com/o/r/internal/a.go")).toBe(false);
  });

  it("matches the reported path when the file isn't in the checkout", () => {
    // The generated file isn't committed, but a root file has the same name
    const isIgnored = matcher(["src/gen/**"], ["index.ts"]);

    expect(isIgnored("src/gen/index.ts")).toBe(true);
    expect(isIgnored("index.ts")).toBe(false);
  });

  it("matches Windows paths", () => {
    expect(matcher(["src/gen/**"])("src\\gen\\b.ts")).toBe(true);
  });

  it("ignores nothing without patterns", () => {
    expect(matcher([])("src/a.ts")).toBe(false);
  });
});
