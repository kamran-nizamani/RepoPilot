import { NextResponse } from "next/server";
import { InvalidRiskRepository } from "./risk-snapshot";

// Shared budget includes metadata, tree and raw response bodies. This is
// a per-request I/O deadline, not an overall server capacity guarantee.
const RISK_DEADLINE_MS = 25_000;

export function createRiskRequest(req: Request) {
  const deadline = AbortSignal.timeout(RISK_DEADLINE_MS);
  const sibling = new AbortController();
  const signal = AbortSignal.any([req.signal, deadline, sibling.signal]);
  return {
    signal,
    abortSibling() { sibling.abort(); },
    failure(error: unknown, fallback: string) {
      if (req.signal.aborted) return NextResponse.json({ error: "Risk scan cancelled." }, { status: 499 });
      if (deadline.aborted) return NextResponse.json({
        error: "Risk scan timed out. No complete report was produced; try again."
      }, { status: 504 });
      return NextResponse.json({ error: error instanceof Error ? error.message : fallback },
        { status: error instanceof InvalidRiskRepository ? 400 : 500 });
    },
  };
}
