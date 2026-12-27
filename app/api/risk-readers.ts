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
  const coverage = await scanFiles(files, snapshot.readFile);
  return { ...identity(snapshot), treeTruncated: tree.truncated === true, ...coverage };
}

export async function readDependencies(snapshot: Snapshot) {
  const names = ["package.json", "requirements.txt", "pyproject.toml", "go.mod", "Cargo.toml", "pom.xml"];
  const manifests: { file: string; count: number; preview: string }[] = [];
  for (const name of names) {
    const response = await snapshot.readFile(name);
    if (!response.ok) continue;
    const text = await response.text();
    let count = 0;
    if (name === "package.json") {
      try {
        const x = JSON.parse(text);
        count = Object.keys({ ...x.dependencies, ...x.devDependencies, ...x.peerDependencies }).length;
      } catch {}
    } else {
      count = text.split("\n").filter(x => x.trim() && !x.trim().startsWith("#")).length;
    }
    manifests.push({ file: name, count, preview: text.slice(0, 5000) });
  }
  return { ...identity(snapshot), manifests, totalDeclared: manifests.reduce((n, x) => n + x.count, 0) };
}
