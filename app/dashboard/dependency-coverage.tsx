import type { DependencyResult } from "./risk-report";

export default function DependencyCoverage({ dependencies }: { dependencies: DependencyResult }) {
  const coverage = dependencies.coverage;
  return <>
    <h3>{dependencies.totalDeclared} counted manifest entries</h3>
    <p className="muted">Selected root manifests only. Non-JSON counts are line estimates, not an advisory audit.</p>
    {!coverage ? <p className="warn" role="status">Manifest coverage unavailable; counts may be incomplete.</p> : <>
      <p className="muted">{coverage.counted} of {coverage.checked} selected manifests counted; {coverage.notFound} returned HTTP 404.</p>
      {coverage.incomplete > 0 && <div className="warn" role="status">
        <p>Incomplete manifest results: {coverage.incomplete} of {coverage.checked} checks could not be counted.</p>
        <ul>{coverage.statuses.filter(x => x.status !== "counted" && x.status !== "not_found").map(x =>
          <li key={x.file}>{x.status === "invalid" ? "Invalid " : x.status === "too_large" ? "Too large: " : "Unreadable: "}{x.file}</li>
        )}</ul>
      </div>}
    </>}
  </>;
}
