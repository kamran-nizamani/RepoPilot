import { NextResponse } from "next/server";
import { isScannableSourcePath } from "./source-paths";
import { scanFiles } from "./scan-files";
import { InvalidRiskRepository, resolveRiskSnapshot } from "../risk-snapshot";

export async function POST(req: Request) {
  try {
    const { repoUrl = "" } = await req.json();
    const snapshot = await resolveRiskSnapshot(repoUrl);
    const tree = await snapshot.readTree();
    const files = tree.tree.filter((x: any) =>
      x.type === "blob" && typeof x.path === "string" && isScannableSourcePath(x.path));
    const coverage = await scanFiles(files, snapshot.readFile);
    return NextResponse.json({
      repository: snapshot.repository, branch: snapshot.branch, commitSha: snapshot.commitSha,
      treeTruncated: tree.truncated === true, ...coverage,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Security scan failed" },
      { status: e instanceof InvalidRiskRepository ? 400 : 500 });
  }
}
