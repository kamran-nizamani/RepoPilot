const rules=[
  {id:"hardcoded-secret",severity:"high",re:/\b(api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']{8,}["']/i,message:"Possible hardcoded credential."},
  {id:"private-key",severity:"critical",re:/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,message:"Private key material detected."},
  {id:"dangerous-eval",severity:"medium",re:/\beval\s*\(/,message:"Dynamic eval can execute untrusted input."},
  {id:"shell-exec",severity:"medium",re:/\b(?:child_process\.exec|os\.system|subprocess\.(?:run|Popen)|Runtime\.getRuntime\(\)\.exec)\b/,message:"Shell execution requires input validation."},
  {id:"sql-concat",severity:"high",re:/(SELECT|INSERT|UPDATE|DELETE)[^\n]{0,160}\+\s*[A-Za-z_$]/i,message:"Possible SQL string concatenation."}
];

const MAX_FILES = 120;
const MAX_CONCURRENT_SOURCE_READS = 8;
const MAX_CHARS = 30_000;
const MAX_FINDINGS = 100;

type Candidate = { path: string };
type Finding = { id: string; severity: string; path: string; line: number; message: string };

const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function compareFindings(a: Finding, b: Finding) {
  return (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9) ||
    compareText(a.path, b.path) || a.line - b.line || compareText(a.id, b.id);
}

// Read only enough UTF-8 to know the existing character prefix and whether
// bytes were omitted. Bound decoder work even when a transport yields a large
// chunk. TextDecoder preserves split sequences and Response.text()'s BOM behavior.
async function readPrefix(response: Response) {
  if (!response.body) return { text: "", truncated: false };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        text += decoder.decode();
        return { text: text.slice(0, MAX_CHARS), truncated: text.length > MAX_CHARS };
      }
      for (let offset = 0; offset < value.length; offset += 8192) {
        text += decoder.decode(value.subarray(offset, offset + 8192), { stream: true });
        if (text.length > MAX_CHARS) {
          // Once truncation is observed, the scanned prefix is complete.
          // A cancellation failure cannot invalidate already-read text.
          await reader.cancel().catch(() => undefined);
          return { text: text.slice(0, MAX_CHARS), truncated: true };
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function scanFiles(
  candidates: Candidate[],
  readFile: (path: string) => Promise<Response>,
  signal?: AbortSignal,
) {
  const selected = candidates.slice(0, MAX_FILES);
  let scanned = 0;
  let truncatedFiles = 0;
  let findingsCapped = false;
  const findings: Finding[] = [];
  // Retain only the highest-ranked findings, independent of response timing.
  // Once full, a more severe finding can displace the current lowest ranked one.
  function retain(finding: Finding) {
    if (findings.length === MAX_FINDINGS) {
      findingsCapped = true;
      if (compareFindings(finding, findings[findings.length - 1]) >= 0) return;
      findings.pop();
    }
    let lo = 0, hi = findings.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compareFindings(finding, findings[mid]) < 0) hi = mid;
      else lo = mid + 1;
    }
    findings.splice(lo, 0, finding);
  }
  async function scanOne({ path }: Candidate) {
    let prefix: Awaited<ReturnType<typeof readPrefix>>;
    try {
      const response = await readFile(path);
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return;
      }
      prefix = await readPrefix(response);
    } catch {
      return;
    }
    scanned++;
    if (prefix.truncated) truncatedFiles++;
    const lines = prefix.text.split("\n");
    for (const rule of rules) {
      lines.forEach((line, i) => {
        if (!rule.re.test(line)) return;
        retain({id: rule.id, severity: rule.severity, path, line: i + 1, message: rule.message});
      });
    }
  }
  // Claim one selected path at a time and keep its slot until its response
  // body is consumed or cancelled. A failed read does not stop other workers.
  let next = 0;
  async function worker() {
    while (!signal?.aborted && next < selected.length) {
      const candidate = selected[next++];
      await scanOne(candidate);
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_SOURCE_READS, selected.length) }, worker));
  signal?.throwIfAborted();
  return { eligible: candidates.length, attempted: next, scanned,
    failed: next - scanned, truncatedFiles, findingsCapped, findings };
}
