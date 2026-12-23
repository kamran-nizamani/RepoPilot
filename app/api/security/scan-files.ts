const rules=[
  {id:"hardcoded-secret",severity:"high",re:/\b(api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']{8,}["']/i,message:"Possible hardcoded credential."},
  {id:"private-key",severity:"critical",re:/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,message:"Private key material detected."},
  {id:"dangerous-eval",severity:"medium",re:/\beval\s*\(/,message:"Dynamic eval can execute untrusted input."},
  {id:"shell-exec",severity:"medium",re:/\b(?:child_process\.exec|os\.system|subprocess\.(?:run|Popen)|Runtime\.getRuntime\(\)\.exec)\b/,message:"Shell execution requires input validation."},
  {id:"sql-concat",severity:"high",re:/(SELECT|INSERT|UPDATE|DELETE)[^\n]{0,160}\+\s*[A-Za-z_$]/i,message:"Possible SQL string concatenation."}
];

const MAX_FILES = 120;
const MAX_CHARS = 30_000;
const MAX_FINDINGS = 100;

type Candidate = { path: string };
type Finding = { id: string; severity: string; path: string; line: number; message: string };

export async function scanFiles(
  candidates: Candidate[],
  readFile: (path: string) => Promise<Response>,
) {
  const selected = candidates.slice(0, MAX_FILES);
  let scanned = 0;
  let truncatedFiles = 0;
  let findingsCapped = false;
  const findings: Finding[] = [];
  await Promise.all(selected.map(async ({ path }) => {
    let text: string;
    try {
      const response = await readFile(path);
      if (!response.ok) return;
      text = await response.text();
    } catch {
      return;
    }
    scanned++;
    if (text.length > MAX_CHARS) truncatedFiles++;
    const lines = text.slice(0, MAX_CHARS).split("\n");
    for (const rule of rules) {
      lines.forEach((line, i) => {
        if (!rule.re.test(line)) return;
        if (findings.length < MAX_FINDINGS) {
          findings.push({id: rule.id, severity: rule.severity, path, line: i + 1, message: rule.message});
        } else {
          findingsCapped = true;
        }
      });
    }
  }));
  const order = { critical: 0, high: 1, medium: 2, low: 3 };
  findings.sort((a, b) => (order[a.severity as keyof typeof order] ?? 9) -
    (order[b.severity as keyof typeof order] ?? 9));
  return { eligible: candidates.length, attempted: selected.length, scanned,
    failed: selected.length - scanned, truncatedFiles, findingsCapped, findings };
}
