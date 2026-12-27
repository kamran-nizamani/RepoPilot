export type Issue = { number: number; title: string; labels: string[]; url: string };
export type IssueResults = { repository: string; issues: Issue[] };

export function parseIssueRepository(value: string) {
  const match = value.trim().match(/^https?:\/\/(?:www\.)?github\.com\/([a-z0-9][a-z0-9-]*)\/([a-z0-9_.-]+)\/?$/i);
  const owner = match?.[1], repo = match?.[2].replace(/\.git$/i, "");
  if (!owner || !repo || repo === "." || repo === "..")
    throw Error("Enter a public GitHub repository URL.");
  const repository = `${owner}/${repo}`;
  return { repository, url: `https://github.com/${repository}` };
}

export function issueResults(data: unknown, repository: string): IssueResults {
  if (typeof data !== "object" || data === null)
    throw Error("Invalid issue results.");
  const value = data as Record<string, unknown>;
  if (typeof value.repository !== "string" || value.repository.toLowerCase() !== repository.toLowerCase())
    throw Error("Issue results did not match the requested repository.");
  if (!Array.isArray(value.issues)) throw Error("Invalid issue results.");
  const seen = new Set<number>();
  const issues = value.issues.map((x: any) => {
    if (!x || !Number.isSafeInteger(x.number) || x.number <= 0 || seen.has(x.number) ||
        typeof x.title !== "string" || !Array.isArray(x.labels) ||
        x.labels.some((label: unknown) => typeof label !== "string"))
      throw Error("Invalid issue results.");
    seen.add(x.number);
    // Construct a canonical repository-bound link rather than trusting a URL
    // field included in upstream data.
    return { number: x.number, title: x.title, labels: x.labels,
      url: `https://github.com/${repository}/issues/${x.number}` };
  });
  return { repository, issues };
}

export function issueLabels(issues: readonly Issue[]): string[] {
  return [...new Set(issues.flatMap(issue => issue.labels).filter(label => label.trim()))]
    .sort((a, b) => a.localeCompare(b));
}

export function filterIssues(issues: readonly Issue[], query: string, label: string): Issue[] {
  const text = query.trim().toLowerCase();
  return issues.filter(issue => {
    if (label && !issue.labels.includes(label)) return false;
    if (!text) return true;
    if (/^#?\d+$/.test(text)) return String(issue.number) === text.replace(/^#/, "");
    return issue.title.toLowerCase().includes(text) ||
      issue.labels.some(value => value.toLowerCase().includes(text));
  });
}
