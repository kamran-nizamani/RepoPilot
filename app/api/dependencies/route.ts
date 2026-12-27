import { NextResponse } from "next/server";
import { readDependencies } from "../risk-readers";
import { resolveRiskSnapshot } from "../risk-snapshot";
import { createRiskRequest } from "../risk-request";

export async function POST(req: Request) {
  const budget = createRiskRequest(req);
  try {
    budget.signal.throwIfAborted();
    const { repoUrl = "" } = await req.json();
    const snapshot = await resolveRiskSnapshot(repoUrl, fetch, budget.signal);
    const result = await readDependencies(snapshot);
    budget.signal.throwIfAborted();
    return NextResponse.json(result);
  } catch (e) {
    return budget.failure(e, "Dependency scan failed");
  }
}
