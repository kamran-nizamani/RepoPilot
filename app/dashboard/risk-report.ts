// Explicit projection: exported JSON contains only the metadata used by the
// risk workspace, not raw manifest previews or unrecognized response fields.
export type RiskFinding = {
  id: string;
  severity: string;
  path: string;
  line: number;
};

export type SecurityResult = {
  repository: string;
  branch: string;
  commitSha?: string;
  eligible: number;
  attempted: number;
  scanned: number;
  failed: number;
  truncatedFiles: number;
  treeTruncated: boolean;
  findingsCapped: boolean;
  findings: RiskFinding[];
};

export type DependencyCoverage = {
  checked: number;
  counted: number;
  notFound: number;
  incomplete: number;
  statuses: {file: string; status: "counted" | "not_found" | "unreadable" | "invalid" | "too_large"}[];
};

export type DependencyResult = {
  repository: string;
  branch: string;
  commitSha?: string;
  totalDeclared: number;
  coverage?: DependencyCoverage;
  manifests: { file: string; count: number }[];
};

export function isPartialSecurityScan(scan: SecurityResult) {
  return scan.failed > 0 || scan.attempted < scan.eligible ||
    scan.truncatedFiles > 0 || scan.treeTruncated || scan.findingsCapped;
}

function normalizedCommit(value: unknown) {
  return typeof value === "string" && /^[a-f0-9]{40}$/i.test(value) ? value.toLowerCase() : null;
}

export function riskSnapshotStatus(security: SecurityResult, dependencies: DependencyResult) {
  const left = normalizedCommit(security.commitSha), right = normalizedCommit(dependencies.commitSha);
  if (!left || !right || !security.repository || !dependencies.repository) return "unknown";
  return left === right && security.repository.toLowerCase() === dependencies.repository.toLowerCase()
    ? "same_revision" : "different_revisions";
}

export function buildRiskReport(security: SecurityResult, dependencies: DependencyResult,
  exportedAt: string) {
  return {
    schemaVersion: 1,
    exportedAt,
    snapshotStatus: riskSnapshotStatus(security, dependencies),
    security: {
      repository: security.repository,
      branch: security.branch,
      commitSha: normalizedCommit(security.commitSha),
      coverage: {
        eligible: security.eligible,
        attempted: security.attempted,
        scanned: security.scanned,
        failed: security.failed,
        truncatedFiles: security.truncatedFiles,
        treeTruncated: security.treeTruncated,
        findingsCapped: security.findingsCapped,
        partial: isPartialSecurityScan(security),
      },
      findings: security.findings.map(({ id, severity, path, line }) => ({ id, severity, path, line })),
    },
    dependencies: {
      repository: dependencies.repository,
      branch: dependencies.branch,
      commitSha: normalizedCommit(dependencies.commitSha),
      totalDeclared: dependencies.totalDeclared,
      coverage: dependencies.coverage ? {
        checked: dependencies.coverage.checked,
        counted: dependencies.coverage.counted,
        notFound: dependencies.coverage.notFound,
        incomplete: dependencies.coverage.incomplete,
        statuses: dependencies.coverage.statuses.map(({ file, status }) => ({ file, status })),
      } : null,
      manifests: dependencies.manifests.map(({ file, count }) => ({ file, count })),
    },
    limitations: [
      "Lightweight static signals only; not a full security audit. No findings does not mean secure.",
      "Dependency counts are heuristics from selected root manifests, not an installed inventory or advisory audit. Non-JSON manifests count nonempty, non-#comment lines.",
      "Missing coverage is unknown. Not found denotes an HTTP 404; incomplete reads and invalid package.json files are excluded from counts.",
      riskSnapshotStatus(security, dependencies) === "same_revision"
        ? "Security and dependency results identify the same immutable commit."
        : "Compare commit identities and snapshot status; separate scans are not guaranteed to be pinned to the same commit.",
    ],
  };
}
