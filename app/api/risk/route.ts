import { NextResponse } from "next/server";
import { InvalidRiskRepository, resolveRiskSnapshot } from "../risk-snapshot";
import { readDependencies, readSecurity } from "../risk-readers";

// Both readers consume the same resolved commit; no second default-branch
// lookup can race a branch update between security and dependency results.
export async function POST(req: Request) {
  try {
    const { repoUrl = "" } = await req.json();
    const snapshot = await resolveRiskSnapshot(repoUrl);
    const [security, dependencies] = await Promise.all([
      readSecurity(snapshot), readDependencies(snapshot),
    ]);
    return NextResponse.json({
      security,
      dependencies: { ...dependencies,
        manifests: dependencies.manifests.map(({ file, count }) => ({ file, count })) },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Risk scan failed" },
      { status: e instanceof InvalidRiskRepository ? 400 : 500 });
  }
}
