import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRiskReport, isPartialSecurityScan, riskSnapshotStatus } from "../app/dashboard/risk-report.ts";

const complete = {
  repository: "fixture/repo", branch: "main", eligible: 0, attempted: 0,
  scanned: 0, failed: 0, truncatedFiles: 0, treeTruncated: false,
  findingsCapped: false, findings: [],
};
const dependencies = { repository: "fixture/repo", branch: "main", totalDeclared: 0, manifests: [] };

test("report distinguishes each scan coverage limit and preserves empty results", () => {
  assert.equal(isPartialSecurityScan(complete), false);
  for (const limitation of [
    { failed: 1 }, { eligible: 1 }, { truncatedFiles: 1 },
    { treeTruncated: true }, { findingsCapped: true },
  ]) {
    const scan = { ...complete, ...limitation };
    assert.equal(isPartialSecurityScan(scan), true);
    assert.equal(buildRiskReport(scan, dependencies, "2026-12-27T00:00:00Z").security.coverage.partial, true);
  }
  const report = buildRiskReport(complete, dependencies, "2026-12-27T00:00:00Z");
  assert.equal(report.security.coverage.partial, false);
  assert.deepEqual(report.security.findings, []);
  assert.deepEqual(report.dependencies.manifests, []);
  assert.match(report.limitations.join(" "), /No findings does not mean secure/);
});

test("export projects only explicit metadata and keeps the two branch identities", () => {
  const scan = { ...complete, findings: [{
    id: "fixture", severity: "high", path: "example.js", line: 1,
    source: "PRIVATE_SOURCE_MARKER", message: "PRIVATE_MESSAGE_MARKER"
  }], token: "PRIVATE_TOKEN_MARKER" };
  const deps = { ...dependencies, branch: "changed-branch", totalDeclared: 2,
    manifests: [{ file: "package.json", count: 2, preview: "PRIVATE_PREVIEW_MARKER" }] };
  const report = buildRiskReport(scan, deps, "2026-12-27T00:00:00Z");
  assert.deepEqual(report.security.findings, [{id: "fixture", severity: "high", path: "example.js", line: 1}]);
  assert.deepEqual(report.dependencies.manifests, [{file: "package.json", count: 2}]);
  assert.equal(report.security.branch, "main");
  assert.equal(report.dependencies.branch, "changed-branch");
  assert.equal(report.exportedAt, "2026-12-27T00:00:00Z");
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE_/);
});

test("only matching verifiable commit and repository identities are a shared revision", () => {
  const sha = "a".repeat(40), other = "b".repeat(40);
  const security = { ...complete, commitSha: sha };
  assert.equal(riskSnapshotStatus(security, { ...dependencies, commitSha: sha }), "same_revision");
  assert.equal(riskSnapshotStatus(security, { ...dependencies, repository: "other/repo", commitSha: sha }), "different_revisions");
  assert.equal(riskSnapshotStatus(security, { ...dependencies, commitSha: other }), "different_revisions");
  assert.equal(riskSnapshotStatus(security, { ...dependencies, commitSha: "main" }), "unknown");
  assert.equal(riskSnapshotStatus(security, dependencies), "unknown");
});
