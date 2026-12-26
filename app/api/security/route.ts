import { NextResponse } from "next/server";
import { readSecurity } from "../risk-readers";
import { InvalidRiskRepository, resolveRiskSnapshot } from "../risk-snapshot";

export async function POST(req: Request) {
  try {
    const { repoUrl = "" } = await req.json();
    const snapshot = await resolveRiskSnapshot(repoUrl);
    return NextResponse.json(await readSecurity(snapshot));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Security scan failed" },
      { status: e instanceof InvalidRiskRepository ? 400 : 500 });
  }
}
