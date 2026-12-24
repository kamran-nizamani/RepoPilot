import { NextResponse } from "next/server";
import { runtimeConfiguration } from "./configuration";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "repopilot-web",
    mode: "hosted",
    configuration: runtimeConfiguration(process.env),
  }, { headers: { "Cache-Control": "no-store" } });
}
