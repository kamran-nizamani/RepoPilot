import type { resolveRiskSnapshot } from "./risk-snapshot";
import { isScannableSourcePath } from "./security/source-paths";
import { scanFiles } from "./security/scan-files";

type Snapshot = Awaited<ReturnType<typeof resolveRiskSnapshot>>;
function identity(snapshot: Snapshot) {
  return { repository: snapshot.repository, branch: snapshot.branch, commitSha: snapshot.commitSha };
}

export async function readSecurity(snapshot: Snapshot) {
  const tree = await snapshot.readTree();
  const files = tree.tree.filter((x: any) =>
    x.type === "blob" && typeof x.path === "string" && isScannableSourcePath(x.path));
  const coverage = await scanFiles(files, snapshot.readFile, snapshot.signal);
  return { ...identity(snapshot), treeTruncated: tree.truncated === true, ...coverage };
}

// Selected root manifests only. Never count a truncated file as if it were
// complete, or confuse an unavailable response with a valid empty manifest.
const MAX_MANIFEST_BYTES = 256 * 1024;
type ManifestStatus = "counted" | "not_found" | "unreadable" | "invalid" | "too_large";

async function readManifestText(response: Response): Promise<string | null> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_MANIFEST_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function objectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function countManifest(name: string, text: string): number | null {
  if (name !== "package.json") {
    // Deliberately heuristic: nonempty, non-#comment lines are not a
    // language-aware dependency parser or an installed dependency inventory.
    return text.split("\n").filter(x => x.trim() && !x.trim().startsWith("#")).length;
  }
  try {
    const value: unknown = JSON.parse(text);
    if (!objectRecord(value)) return null;
    const keys = new Set<string>();
    for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
      if (!Object.hasOwn(value, field)) continue;
      const section = value[field];
      if (!objectRecord(section) || Object.values(section).some(v => typeof v !== "string")) return null;
      for (const key of Object.keys(section)) keys.add(key);
    }
    return keys.size;
  } catch {
    return null;
  }
}

export async function readDependencies(snapshot: Snapshot) {
  const names = ["package.json", "requirements.txt", "pyproject.toml", "go.mod", "Cargo.toml", "pom.xml"];
  const manifests: { file: string; count: number; preview: string }[] = [];
  const statuses: { file: string; status: ManifestStatus }[] = [];
  for (const file of names) {
    snapshot.signal?.throwIfAborted();
    let status: ManifestStatus;
    try {
      const response = await snapshot.readFile(file);
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        status = response.status === 404 ? "not_found" : "unreadable";
      } else {
        const text = await readManifestText(response);
        if (text === null) status = "too_large";
        else {
          const count = countManifest(file, text);
          if (count === null) status = "invalid";
          else {
            status = "counted";
            manifests.push({ file, count, preview: text.slice(0, 5000) });
          }
        }
      }
    } catch {
      status = "unreadable";
    }
    snapshot.signal?.throwIfAborted();
    statuses.push({ file, status });
  }
  const notFound = statuses.filter(x => x.status === "not_found").length;
  return { ...identity(snapshot), manifests, totalDeclared: manifests.reduce((n, x) => n + x.count, 0),
    coverage: { checked: names.length, counted: manifests.length, notFound,
      incomplete: names.length - notFound - manifests.length, statuses } };
}
