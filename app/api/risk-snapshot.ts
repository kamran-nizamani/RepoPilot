// Resolve the public default branch once per scan, then read by immutable
// object identifiers. Never construct a host or ref from an arbitrary URL.
const headers = { Accept: "application/vnd.github+json", "User-Agent": "RepoPilot" };
const apiOptions = { headers, cache: "no-store" as const };

export class InvalidRiskRepository extends Error {}

export function parseRiskRepository(value: unknown) {
  if (typeof value !== "string")
    throw new InvalidRiskRepository("Use a public GitHub repository URL.");
  const match = value.match(/^https?:\/\/github\.com\/([a-z0-9][a-z0-9-]*)\/([a-z0-9_.-]+)(?:[#?].*)?$/i);
  const owner = match?.[1], repo = match?.[2].replace(/\.git$/i, "");
  if (!owner || !repo || repo === "." || repo === "..")
    throw new InvalidRiskRepository("Use a public GitHub repository URL.");
  return { owner, repo };
}

function objectSha(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{40}$/i.test(value);
}

export async function resolveRiskSnapshot(repoUrl: unknown, request: typeof fetch = fetch, signal?: AbortSignal) {
  const get = (url: string) => {
    signal?.throwIfAborted();
    return request(url, { ...apiOptions, signal });
  };
  const { owner, repo } = parseRiskRepository(repoUrl);
  const repository = `${owner}/${repo}`;
  const api = `https://api.github.com/repos/${repository}`;
  const meta = await get(api);
  if (!meta.ok) throw Error("Repository could not be read.");
  const branch = (await meta.json()).default_branch;
  if (typeof branch !== "string" || !branch.trim() ||
      branch.split("/").some((part: string) => !part || part === "." || part === ".."))
    throw Error("Repository default branch could not be resolved.");
  const branchResponse = await get(`${api}/branches/${encodeURIComponent(branch)}`);
  if (!branchResponse.ok) throw Error("Repository revision could not be resolved.");
  const data = await branchResponse.json();
  const commitSha = data.commit?.sha;
  const treeSha = data.commit?.commit?.tree?.sha;
  if (data.name !== branch || !objectSha(commitSha) || !objectSha(treeSha))
    throw Error("Repository revision could not be verified.");

  return {
    repository, branch, commitSha: commitSha.toLowerCase(), signal,
    async readTree() {
      const response = await get(`${api}/git/trees/${treeSha}?recursive=1`);
      if (!response.ok) throw Error("Repository tree could not be read.");
      const tree = await response.json();
      if (!objectSha(tree.sha) || tree.sha.toLowerCase() !== treeSha.toLowerCase() ||
          !Array.isArray(tree.tree))
        throw Error("Repository tree did not match the resolved revision.");
      return tree;
    },
    readFile(path: string) {
      const parts = path.split("/");
      if (parts.some(part => !part || part === "." || part === ".."))
        throw Error("Invalid repository file path.");
      const encoded = parts.map(encodeURIComponent).join("/");
      return get(`https://raw.githubusercontent.com/${repository}/${commitSha}/${encoded}`);
    },
  };
}
