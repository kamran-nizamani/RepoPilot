import { NextResponse } from "next/server";
import { resolveRiskSnapshot } from "../risk-snapshot";
import { createRiskRequest } from "../risk-request";
import { readDependencies, readSecurity } from "../risk-readers";

// Both readers consume the same resolved commit; no second default-branch
// lookup can race a branch update between security and dependency results.
export async function POST(req: Request) {
  const budget = createRiskRequest(req);
  try {
    budget.signal.throwIfAborted();
    const { repoUrl = "" } = await req.json();
    const snapshot = await resolveRiskSnapshot(repoUrl, fetch, budget.signal);
    const readers = [readSecurity(snapshot), readDependencies(snapshot)] as const;
    let security: Awaited<typeof readers[0]>, dependencies: Awaited<typeof readers[1]>;
    try {
      [security, dependencies] = await Promise.all(readers);
    } catch (error) {
      // If either reader cannot finish, interrupt its sibling and await
      // both before returning. Never report a partial result as complete.
      budget.abortSibling();
      await Promise.allSettled(readers);
      throw error;
    }
    budget.signal.throwIfAborted();
    return NextResponse.json({
      security,
      dependencies: { ...dependencies,
        manifests: dependencies.manifests.map(({ file, count }) => ({ file, count })) },
    });
  } catch (e) {
    return budget.failure(e, "Risk scan failed");
  }
}
