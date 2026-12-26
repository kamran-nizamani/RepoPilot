import { NextResponse } from "next/server";
import { InvalidRiskRepository, resolveRiskSnapshot } from "../risk-snapshot";
import { readDependencies } from "../risk-readers";

export async function POST(req: Request) {
  try {
    const { repoUrl = "" } = await req.json();
    const snapshot = await resolveRiskSnapshot(repoUrl);
    return NextResponse.json(await readDependencies(snapshot));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Dependency scan failed" },
      { status: e instanceof InvalidRiskRepository ? 400 : 500 });
  }
}
