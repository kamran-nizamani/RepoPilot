"use client";

import { useState } from "react";

export type RiskFinding = {
  id: string;
  severity: string;
  path: string;
  line: number;
  message?: string;
};

const PAGE_SIZE = 8;

export default function RiskFindings({ findings }: { findings: RiskFinding[] }) {
  const [severity, setSeverity] = useState("all");
  const [expanded, setExpanded] = useState(false);
  const matching = severity === "all" ? findings : findings.filter(f => f.severity === severity);
  const shown = expanded ? matching : matching.slice(0, PAGE_SIZE);

  return <>
    <h3>{findings.length} findings</h3>
    {findings.length > 0 && <>
      <label className="muted" htmlFor="finding-severity">Filter by severity</label>{" "}
      <select id="finding-severity" className="risk-filter" value={severity}
        onChange={e => { setSeverity(e.target.value); setExpanded(false); }}>
        <option value="all">All severities</option>
        {["critical", "high", "medium", "low"].map(level =>
          <option key={level} value={level}>
            {level[0].toUpperCase() + level.slice(1)} ({findings.filter(f => f.severity === level).length})
          </option>)}
      </select>
      <p className="muted" aria-live="polite">
        Showing {shown.length} of {matching.length} matching findings ({findings.length} returned).
      </p>
      {matching.length === 0 && <p className="muted">No returned findings match this filter.</p>}
      {shown.map((finding, index) =>
        <div className="rowline" key={finding.path + ":" + finding.line + ":" + finding.id + ":" + index}>
          <span>{finding.severity} · {finding.path}:{finding.line}</span><b>{finding.id}</b>
        </div>)}
      {matching.length > PAGE_SIZE && <button className="btn ghost" type="button"
        onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>
        {expanded ? "Show first 8 findings" : `Show all ${matching.length} matching findings`}
      </button>}
    </>}
  </>;
}
