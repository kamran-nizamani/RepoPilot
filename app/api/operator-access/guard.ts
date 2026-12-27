import { timingSafeEqual } from "node:crypto";

// A single-operator deployment uses a separate, randomly generated 32-byte
// secret, represented as 64 hexadecimal characters. Never reuse provider keys.
export function operatorConfigured(value: unknown): value is string {
  return typeof value === "string" && value.length === 64 && /^[a-f0-9]{64}$/i.test(value);
}

export function requireOperator(req: Request, secret: string | undefined): Response | null {
  const headers = { "Cache-Control": "no-store" };
  if (!operatorConfigured(secret)) {
    return Response.json({ error: "Operator access is not configured; privileged operations are disabled." },
      { status: 503, headers });
  }
  const match = req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i);
  // Reject malformed headers before decoding. Hex case is a representation only;
  // a byte comparison avoids a variable-length secret comparison.
  if (!match || !timingSafeEqual(Buffer.from(match[1], "hex"), Buffer.from(secret, "hex"))) {
    return Response.json({ error: "Valid operator access token required." },
      { status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer" } });
  }
  return null;
}
