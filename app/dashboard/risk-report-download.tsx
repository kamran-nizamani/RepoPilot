"use client";

import { useState } from "react";
import { buildRiskReport, riskSnapshotStatus, type SecurityResult, type DependencyResult } from "./risk-report";

export default function RiskReportDownload({ security, dependencies }: {
  security: SecurityResult;
  dependencies: DependencyResult;
}) {
  const [error, setError] = useState("");
  const status = riskSnapshotStatus(security, dependencies);

  function download() {
    setError("");
    let url: string | undefined;
    let anchor: HTMLAnchorElement | undefined;
    try {
      const report = buildRiskReport(security, dependencies, new Date().toISOString());
      url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + "\n"],
        { type: "application/json" }));
      anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "repopilot-risk-report.json";
      document.body.appendChild(anchor);
      anchor.click();
    } catch {
      setError("Couldn't prepare the risk report. Please try again.");
    } finally {
      anchor?.remove();
      // Let the browser begin the requested download before releasing its URL.
      if (url) {
        const downloadUrl = url;
        setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      }
    }
  }

  return <div style={{ marginTop: 12 }}>
    <button className="btn ghost" type="button" onClick={download}>Download risk report (JSON)</button>
    <p className="muted">Downloads all returned finding locations and coverage, plus manifest counts.
      No raw source or manifest previews. This is not a complete audit.</p>
    <p className={status === "same_revision" ? "muted" : "warn"} role="status">
      {status === "same_revision" ? "Both scans used the same commit." :
        status === "different_revisions" ? "Scans used different revisions. Refresh before comparing results." :
        "Commit identity unavailable. The scans may not represent the same revision."}
    </p>
    <p className="muted">Security commit: {security.commitSha || "unknown"}<br/>
      Dependencies commit: {dependencies.commitSha || "unknown"}</p>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
