import { describe, expect, it } from "vitest";
import { CoverageParserFactory } from "../parsers/parser-factory.js";

describe("CoverageParserFactory", () => {
  // Sample content for each format
  const cloverXML = `<?xml version="1.0"?>
<coverage clover="3.2.0">
  <project timestamp="123">
    <metrics statements="10" coveredstatements="5" conditionals="2" coveredconditionals="1" methods="3" coveredmethods="2" elements="15" coveredelements="8"/>
  </project>
</coverage>`;

  const coberturaXML = `<?xml version="1.0"?>
<coverage line-rate="0.5" branch-rate="0.3">
  <packages>
    <package name="pkg">
      <classes>
        <class filename="file.py">
          <lines><line number="1" hits="1"/></lines>
        </class>
      </classes>
    </package>
  </packages>
</coverage>`;

  const jacocoXML = `<?xml version="1.0"?>
<report name="test">
  <package name="pkg">
    <sourcefile name="File.java">
      <line nr="1" mi="0" ci="5" mb="0" cb="0"/>
      <counter type="LINE" missed="0" covered="1"/>
      <counter type="BRANCH" missed="0" covered="0"/>
      <counter type="METHOD" missed="0" covered="1"/>
    </sourcefile>
  </package>
  <counter type="LINE" missed="0" covered="1"/>
  <counter type="BRANCH" missed="0" covered="0"/>
  <counter type="METHOD" missed="0" covered="1"/>
</report>`;

  const lcovContent = `SF:/src/file.ts
DA:1,5
DA:2,0
LF:2
LH:1
end_of_record
`;

  const istanbulJSON = JSON.stringify({
    "/src/file.ts": {
      path: "/src/file.ts",
      statementMap: {
        "0": { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } },
      },
      fnMap: {},
      branchMap: {},
      s: { "0": 5 },
      f: {},
      b: {},
    },
  });

  const goCoverage = `mode: set
github.com/user/project/file.go:1.1,3.2 1 1
`;

  describe("detectParser", () => {
    it("should detect Clover format", () => {
      const parser = CoverageParserFactory.detectParser(cloverXML);
      expect(parser?.format).toBe("clover");
    });

    it("should detect Cobertura format", () => {
      const parser = CoverageParserFactory.detectParser(coberturaXML);
      expect(parser?.format).toBe("cobertura");
    });

    it("should detect JaCoCo format", () => {
      const parser = CoverageParserFactory.detectParser(jacocoXML);
      expect(parser?.format).toBe("jacoco");
    });

    it("should detect LCOV format", () => {
      const parser = CoverageParserFactory.detectParser(lcovContent);
      expect(parser?.format).toBe("lcov");
    });

    it("should detect Istanbul format", () => {
      const parser = CoverageParserFactory.detectParser(istanbulJSON);
      expect(parser?.format).toBe("istanbul");
    });

    it("should detect Go format", () => {
      const parser = CoverageParserFactory.detectParser(goCoverage);
      expect(parser?.format).toBe("go");
    });

    it("should use file path hints", () => {
      // LCOV by extension
      const parser1 = CoverageParserFactory.detectParser("", "lcov.info");
      expect(parser1?.format).toBe("lcov");

      // Go by extension
      const parser2 = CoverageParserFactory.detectParser("", "coverage.out");
      expect(parser2?.format).toBe("go");
    });

    it("should return null for unknown format", () => {
      const parser = CoverageParserFactory.detectParser("random content");
      expect(parser).toBeNull();
    });
  });

  describe("detectFormatFromPath", () => {
    it("should detect Clover from path", () => {
      expect(CoverageParserFactory.detectFormatFromPath("clover.xml")).toBe(
        "clover",
      );
      expect(
        CoverageParserFactory.detectFormatFromPath("coverage/clover.xml"),
      ).toBe("clover");
    });

    it("should detect Cobertura from path", () => {
      expect(CoverageParserFactory.detectFormatFromPath("cobertura.xml")).toBe(
        "cobertura",
      );
      expect(
        CoverageParserFactory.detectFormatFromPath("cobertura-coverage.xml"),
      ).toBe("cobertura");
      expect(
        CoverageParserFactory.detectFormatFromPath("coverage.cobertura.xml"),
      ).toBe("cobertura");
    });

    it("should detect JaCoCo from path", () => {
      expect(CoverageParserFactory.detectFormatFromPath("jacoco.xml")).toBe(
        "jacoco",
      );
      expect(
        CoverageParserFactory.detectFormatFromPath("build/jacoco/test.xml"),
      ).toBe("jacoco");
    });

    it("should detect LCOV from path", () => {
      expect(CoverageParserFactory.detectFormatFromPath("lcov.info")).toBe(
        "lcov",
      );
      expect(CoverageParserFactory.detectFormatFromPath("coverage.lcov")).toBe(
        "lcov",
      );
    });

    it("should detect Istanbul from path", () => {
      expect(
        CoverageParserFactory.detectFormatFromPath("coverage-final.json"),
      ).toBe("istanbul");
    });

    it("should detect Go from path", () => {
      expect(CoverageParserFactory.detectFormatFromPath("coverage.out")).toBe(
        "go",
      );
      expect(CoverageParserFactory.detectFormatFromPath("cover.out")).toBe(
        "go",
      );
    });

    it("should return null for unknown paths", () => {
      expect(
        CoverageParserFactory.detectFormatFromPath("unknown.txt"),
      ).toBeNull();
    });
  });

  describe("getParser", () => {
    it("should return correct parser for each format", () => {
      expect(CoverageParserFactory.getParser("clover").format).toBe("clover");
      expect(CoverageParserFactory.getParser("cobertura").format).toBe(
        "cobertura",
      );
      expect(CoverageParserFactory.getParser("jacoco").format).toBe("jacoco");
      expect(CoverageParserFactory.getParser("lcov").format).toBe("lcov");
      expect(CoverageParserFactory.getParser("istanbul").format).toBe(
        "istanbul",
      );
      expect(CoverageParserFactory.getParser("go").format).toBe("go");
    });

    it("should throw for unknown format", () => {
      expect(() => CoverageParserFactory.getParser("unknown" as never)).toThrow(
        "Unsupported coverage format",
      );
    });
  });

  describe("parseContent", () => {
    it("should parse with auto-detection", async () => {
      const result = await CoverageParserFactory.parseContent(lcovContent);
      expect(result.files).toHaveLength(1);
    });

    it("should parse with explicit format", async () => {
      const result = await CoverageParserFactory.parseContent(
        lcovContent,
        undefined,
        "lcov",
      );
      expect(result.files).toHaveLength(1);
    });

    it("should parse with auto format hint", async () => {
      const result = await CoverageParserFactory.parseContent(
        lcovContent,
        "lcov.info",
        "auto",
      );
      expect(result.files).toHaveLength(1);
    });

    it("should throw for undetectable format", async () => {
      await expect(
        CoverageParserFactory.parseContent("unknown content"),
      ).rejects.toThrow("Unable to detect coverage format");
    });
  });

  describe("getSupportedFormats", () => {
    it("should return all supported formats", () => {
      const formats = CoverageParserFactory.getSupportedFormats();
      expect(formats).toContain("clover");
      expect(formats).toContain("cobertura");
      expect(formats).toContain("jacoco");
      expect(formats).toContain("lcov");
      expect(formats).toContain("istanbul");
      expect(formats).toContain("go");
      expect(formats).toContain("codecov");
      expect(formats).toHaveLength(7);
    });
  });

  describe("aggregateResults", () => {
    it("should aggregate multiple results", async () => {
      const result1 = await CoverageParserFactory.parseContent(lcovContent);
      const result2 = await CoverageParserFactory.parseContent(goCoverage);

      const aggregated = CoverageParserFactory.aggregateResults([
        result1,
        result2,
      ]);

      // Combined files from both results
      expect(aggregated.files.length).toBeGreaterThanOrEqual(2);

      // Combined metrics
      expect(aggregated.totalStatements).toBe(
        result1.metrics.statements + result2.metrics.statements,
      );
    });

    it("should handle empty results array", () => {
      const aggregated = CoverageParserFactory.aggregateResults([]);

      expect(aggregated.totalStatements).toBe(0);
      expect(aggregated.lineRate).toBe(0);
      expect(aggregated.files).toHaveLength(0);
    });

    it("should keep report totals for files the file list leaves out", async () => {
      // The clover parser only lists files directly under <project>, so
      // files inside <package> are missing from the list. The project
      // totals still count them.
      const clover = `<?xml version="1.0"?>
<coverage generated="1" clover="4.4.1">
  <project timestamp="1">
    <metrics statements="10" coveredstatements="7" conditionals="0" coveredconditionals="0" methods="0" coveredmethods="0"/>
    <package name="src">
      <file name="a.js" path="/repo/src/a.js">
        <metrics statements="10" coveredstatements="7" conditionals="0" coveredconditionals="0" methods="0" coveredmethods="0"/>
      </file>
    </package>
  </project>
</coverage>`;

      const result = await CoverageParserFactory.parseContent(clover);
      const aggregated = CoverageParserFactory.aggregateResults([result]);

      expect(aggregated.totalStatements).toBe(10);
      expect(aggregated.coveredStatements).toBe(7);
      expect(aggregated.lineRate).toBe(70);
    });

    it("should subtract ignored files from the report totals", async () => {
      // 4 statements aren't in the file list (see the test above), so they
      // stay. The ignored file has no path attribute, as in PHPUnit reports.
      const clover = `<?xml version="1.0"?>
<coverage generated="1" clover="4.4.1">
  <project timestamp="1">
    <metrics statements="10" coveredstatements="6" conditionals="6" coveredconditionals="3" methods="3" coveredmethods="2"/>
    <file name="/repo/src/A.php">
      <metrics statements="4" coveredstatements="3" conditionals="2" coveredconditionals="2" methods="1" coveredmethods="1"/>
    </file>
    <file name="/repo/gen/B.php">
      <metrics statements="2" coveredstatements="0" conditionals="4" coveredconditionals="1" methods="1" coveredmethods="0"/>
    </file>
  </project>
</coverage>`;

      const result = await CoverageParserFactory.parseContent(clover);
      const aggregated = CoverageParserFactory.aggregateResults(
        [result],
        new Set(["/repo/gen/B.php"]),
      );

      expect(aggregated.files.map((f) => f.name)).toEqual(["/repo/src/A.php"]);
      expect(aggregated).toMatchObject({
        totalStatements: 8,
        coveredStatements: 6,
        totalConditionals: 2,
        coveredConditionals: 2,
        totalMethods: 2,
        coveredMethods: 2,
        lineRate: 75,
        branchRate: 100,
        totalFiles: 1,
      });
    });

    it("should drop an ignored file from every report that has it", async () => {
      const report = (hits: number) =>
        `SF:src/a.ts\nDA:1,1\nend_of_record\nSF:gen/b.ts\nDA:1,${hits}\nDA:2,0\nend_of_record\n`;
      const results = await Promise.all(
        [report(0), report(1)].map((r) =>
          CoverageParserFactory.parseContent(r),
        ),
      );

      const aggregated = CoverageParserFactory.aggregateResults(
        results,
        new Set(["gen/b.ts"]),
      );

      expect(aggregated.totalStatements).toBe(1);
      expect(aggregated.lineRate).toBe(100);
    });

    it("should merge same file across reports with union of line hits", async () => {
      // Multiple reports covering the same file. Lines 1,2 hit by report
      // A, lines 2,3 hit by report B. Union should report 3/4 covered,
      // not 3/8.
      const reportA = `<?xml version="1.0"?>
<coverage line-rate="0.5">
  <packages><package name="p"><classes>
    <class filename="src/shared.cs">
      <lines>
        <line number="1" hits="5"/>
        <line number="2" hits="2"/>
        <line number="3" hits="0"/>
        <line number="4" hits="0"/>
      </lines>
    </class>
  </classes></package></packages>
</coverage>`;
      const reportB = `<?xml version="1.0"?>
<coverage line-rate="0.5">
  <packages><package name="p"><classes>
    <class filename="src/shared.cs">
      <lines>
        <line number="1" hits="0"/>
        <line number="2" hits="3"/>
        <line number="3" hits="1"/>
        <line number="4" hits="0"/>
      </lines>
    </class>
  </classes></package></packages>
</coverage>`;

      const a = await CoverageParserFactory.parseContent(reportA);
      const b = await CoverageParserFactory.parseContent(reportB);
      const aggregated = CoverageParserFactory.aggregateResults([a, b]);

      expect(aggregated.files).toHaveLength(1);
      expect(aggregated.totalStatements).toBe(4);
      expect(aggregated.coveredStatements).toBe(3);
      expect(aggregated.lineRate).toBe(75);

      const merged = aggregated.files[0];
      expect(merged.lines.find((l) => l.lineNumber === 1)?.count).toBe(5);
      expect(merged.lines.find((l) => l.lineNumber === 2)?.count).toBe(3);
      expect(merged.lines.find((l) => l.lineNumber === 3)?.count).toBe(1);
      expect(merged.lines.find((l) => l.lineNumber === 4)?.count).toBe(0);
      expect(merged.missingLines).toEqual([4]);
    });

    it("should sum disjoint classes sharing a path within one report", async () => {
      // Cobertura emits one <class> per type; a single source file with
      // multiple types (inner classes, partial classes) produces several
      // FileCoverage entries sharing a path. These are disjoint parts
      // of the file and must be summed, not unioned (which would both
      // undercount the denominator and let coveredStatements exceed it).
      const report = `<?xml version="1.0"?>
<coverage line-rate="0.5">
  <packages><package name="p"><classes>
    <class filename="src/multi.py">
      <lines>
        <line number="1" hits="1"/>
        <line number="2" hits="1"/>
        <line number="3" hits="0"/>
      </lines>
    </class>
    <class filename="src/multi.py">
      <lines>
        <line number="10" hits="1"/>
        <line number="11" hits="0"/>
      </lines>
    </class>
  </classes></package></packages>
</coverage>`;

      const result = await CoverageParserFactory.parseContent(report);
      const aggregated = CoverageParserFactory.aggregateResults([result]);

      expect(aggregated.files).toHaveLength(1);
      expect(aggregated.totalStatements).toBe(5);
      expect(aggregated.coveredStatements).toBe(3);
      expect(aggregated.lineRate).toBe(60);
    });

    it("should drop a partial mark when another report covers the line fully", async () => {
      const report = (coverage: string) => `<?xml version="1.0"?>
<coverage line-rate="1">
  <packages><package name="p"><classes>
    <class filename="src/branch.py">
      <lines>
        <line number="1" hits="1" branch="true" condition-coverage="${coverage}"/>
      </lines>
    </class>
  </classes></package></packages>
</coverage>`;

      const partial = await CoverageParserFactory.parseContent(
        report("50% (1/2)"),
      );
      const full = await CoverageParserFactory.parseContent(
        report("100% (2/2)"),
      );

      const merged = CoverageParserFactory.aggregateResults([partial, full]);
      expect(merged.files[0].partialLines).toEqual([]);
      expect(merged.coveredConditionals).toBe(2);

      const bothPartial = CoverageParserFactory.aggregateResults([
        partial,
        partial,
      ]);
      expect(bothPartial.files[0].partialLines).toEqual([1]);
    });

    it("should union repeated LCOV records for one file", async () => {
      // Two records for the same file in one report, each hitting a
      // different line. Both lines are hit, so 2 of 2, not 2 of 4.
      const report = `SF:src/repeat.ts
DA:1,1
DA:2,0
LF:2
LH:1
end_of_record
SF:src/repeat.ts
DA:1,0
DA:2,1
LF:2
LH:1
end_of_record
`;

      const result = await CoverageParserFactory.parseContent(report);
      const aggregated = CoverageParserFactory.aggregateResults([result]);

      expect(aggregated.files).toHaveLength(1);
      expect(aggregated.totalStatements).toBe(2);
      expect(aggregated.coveredStatements).toBe(2);
      expect(aggregated.lineRate).toBe(100);
      expect(aggregated.files[0].missingLines).toEqual([]);
    });

    it("should union coveredStatements when Go reports exercise disjoint blocks", async () => {
      // Go reports statement count as semantic blocks, not physical lines:
      // `file.go:1.1,3.2 2 1` is one block covering lines 1-3 with 2
      // statements. Merging must not collapse statements to lines.length,
      // and when reports cover disjoint blocks (report A hits block 1 only,
      // report B hits block 2 only), the union should credit both.
      const reportA = `mode: set
github.com/x/p/f.go:1.1,3.2 2 1
github.com/x/p/f.go:5.1,7.2 2 0
`;
      const reportB = `mode: set
github.com/x/p/f.go:1.1,3.2 2 0
github.com/x/p/f.go:5.1,7.2 2 1
`;

      const a = await CoverageParserFactory.parseContent(reportA);
      const b = await CoverageParserFactory.parseContent(reportB);
      const aggregated = CoverageParserFactory.aggregateResults([a, b]);

      expect(aggregated.files).toHaveLength(1);
      // 2 blocks × 2 statements = 4 statements total, not 6 physical lines.
      expect(aggregated.totalStatements).toBe(4);
      // Union of disjoint coverage: A covers 2 stmts, B covers 2 stmts,
      // overlap is 0 → 4 covered, not max(2,2)=2.
      expect(aggregated.coveredStatements).toBe(4);
      expect(aggregated.lineRate).toBe(100);
    });

    it("should not treat Go as line-aligned when counts match by chance", async () => {
      // 3 statements over 3 lines, but 2 of them sit on the covered line 1.
      // The same report twice must stay 2 of 3, not 1 of 3.
      const report = `mode: set
github.com/x/p/f.go:1.1,1.10 2 1
github.com/x/p/f.go:2.1,3.10 1 0
`;

      const a = await CoverageParserFactory.parseContent(report);
      const aggregated = CoverageParserFactory.aggregateResults([a, a]);

      expect(aggregated.totalStatements).toBe(3);
      expect(aggregated.coveredStatements).toBe(2);
    });

    it("should not overstate Istanbul coverage when reports overlap", async () => {
      // Two statements per line, so statements don't line up 1:1 with
      // lines. A hits lines 1-2, B hits lines 2-3: the union covers 3 of
      // 4 lines, so 6 of 8 statements, not the 8 a plain sum gives.
      const istanbulReport = (hitLines: number[]) => {
        const statementMap: Record<string, object> = {};
        const s: Record<string, number> = {};
        for (let line = 1; line <= 4; line++) {
          for (const half of [0, 1]) {
            const id = String((line - 1) * 2 + half);
            statementMap[id] = {
              start: { line, column: half * 10 },
              end: { line, column: half * 10 + 5 },
            };
            s[id] = hitLines.includes(line) ? 1 : 0;
          }
        }
        return JSON.stringify({
          "/src/a.ts": {
            path: "/src/a.ts",
            statementMap,
            fnMap: {},
            branchMap: {},
            s,
            f: {},
            b: {},
          },
        });
      };

      const a = await CoverageParserFactory.parseContent(
        istanbulReport([1, 2]),
      );
      const b = await CoverageParserFactory.parseContent(
        istanbulReport([2, 3]),
      );

      const overlapping = CoverageParserFactory.aggregateResults([a, b]);
      expect(overlapping.totalStatements).toBe(8);
      expect(overlapping.coveredStatements).toBe(6);
      expect(overlapping.lineRate).toBe(75);

      // The same report twice must not change the result.
      const duplicate = CoverageParserFactory.aggregateResults([a, a]);
      expect(duplicate.coveredStatements).toBe(4);
      expect(duplicate.lineRate).toBe(50);
    });

    it("should not inflate a duplicate Istanbul report with uneven lines", async () => {
      // Line 1 has 5 statements, lines 2-4 have 1 each. Only lines 2-4 are
      // hit, so 3 of 8 statements. Uploading it twice must stay 3 of 8.
      const statementMap: Record<string, object> = {};
      const s: Record<string, number> = {};
      const lineOf = [1, 1, 1, 1, 1, 2, 3, 4];
      lineOf.forEach((line, i) => {
        statementMap[String(i)] = {
          start: { line, column: i },
          end: { line, column: i + 1 },
        };
        s[String(i)] = line === 1 ? 0 : 1;
      });
      const report = JSON.stringify({
        "/src/b.ts": {
          path: "/src/b.ts",
          statementMap,
          fnMap: {},
          branchMap: {},
          s,
          f: {},
          b: {},
        },
      });

      const a = await CoverageParserFactory.parseContent(report);
      const aggregated = CoverageParserFactory.aggregateResults([a, a]);

      expect(aggregated.totalStatements).toBe(8);
      expect(aggregated.coveredStatements).toBe(3);
      expect(aggregated.lineRate).toBe(37.5);
    });

    it("should count every line when reports list different lines", async () => {
      // A lists lines 1-2, B lists lines 3-4, all hit. The file has 4
      // statements, so the rate is 100%, not 4 of 2.
      const report = (lines: number[]) => `<?xml version="1.0"?>
<coverage line-rate="1">
  <packages><package name="p"><classes>
    <class filename="src/split.py">
      <lines>
${lines.map((n) => `        <line number="${n}" hits="1"/>`).join("\n")}
      </lines>
    </class>
  </classes></package></packages>
</coverage>`;

      const a = await CoverageParserFactory.parseContent(report([1, 2]));
      const b = await CoverageParserFactory.parseContent(report([3, 4]));
      const aggregated = CoverageParserFactory.aggregateResults([a, b]);

      expect(aggregated.totalStatements).toBe(4);
      expect(aggregated.coveredStatements).toBe(4);
      expect(aggregated.lineRate).toBe(100);
      expect(aggregated.files[0].lineRate).toBe(100);
    });
  });
});
