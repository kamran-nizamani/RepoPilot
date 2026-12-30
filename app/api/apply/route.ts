import { NextResponse } from "next/server";

type PatchFile = { path?: unknown; oldText?: string; content: string };

function hasValidText(file: unknown): file is PatchFile {
  if (!file || typeof file !== "object" || Array.isArray(file)) return false;
  const raw = file as Record<string, unknown>;
  return typeof raw.content === "string" && raw.content.isWellFormed() &&
    (raw.oldText === undefined || (typeof raw.oldText === "string" && raw.oldText.isWellFormed()));
}

export async function POST(req: Request) {
  try {
    const {
      repo,
      branch = "repopilot/approved-change",
      base = "main",
      files = [],
      message = "chore: apply RepoPilot approved patch",
      createPr = true,
      approved = false,
    } = await req.json();

    if (approved !== true) {
      return NextResponse.json(
        { error: "Explicit human approval is required before GitHub writes." },
        { status: 403 }
      );
    }

    if (!process.env.GITHUB_TOKEN) {
      return NextResponse.json(
        { error: "GitHub write access is not configured. Add GITHUB_TOKEN server-side before approving changes." },
        { status: 503 }
      );
    }

    if (!repo || !Array.isArray(files) || files.length === 0) {
      return NextResponse.json({ error: "Approval payload is incomplete." }, { status: 400 });
    }

    // Reject lossy UTF-16 conversion and implicit replacement coercion for
    // every proposed file before the approval branch is created.
    if (!files.every(hasValidText)) {
      return NextResponse.json(
        { error: "Every patch must contain explicit valid Unicode text for content and any oldText anchor." },
        { status: 400 }
      );
    }

    const h = {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    };

    const r = await fetch(
      `https://api.github.com/repos/${repo}/git/ref/heads/${encodeURIComponent(base)}`,
      { headers: h }
    );
    if (!r.ok) throw Error("Base branch could not be read.");
    const ref = await r.json();

    const br = await fetch(`https://api.github.com/repos/${repo}/git/refs`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: ref.object.sha }),
    });
    if (!br.ok) throw Error("Could not create approval branch.");

    for (const rawFile of files as PatchFile[]) {
      const path = String(rawFile.path || "");
      if (!path || path.startsWith("/") || path.includes("..")) {
        throw Error(`Unsafe patch path: ${path}`);
      }

      const contentUrl = `https://api.github.com/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`;
      const cr = await fetch(contentUrl, { headers: h });

      let existing: any = null;
      if (cr.ok) {
        existing = await cr.json();
      } else if (cr.status !== 404) {
        throw Error(`Could not read current content for ${path}.`);
      }

      const proposedContent = rawFile.content;

      if (existing) {
        if (typeof rawFile.oldText !== "string") {
          throw Error(`Missing oldText verification for ${path}.`);
        }

        const raw = await fetch(existing.download_url, { headers: h });
        if (!raw.ok) throw Error(`Could not verify current content for ${path}.`);

        // Response.text() strips a leading BOM and substitutes malformed
        // UTF-8. Preserve the BOM as text and fail on undecodable bytes so
        // untouched file content cannot silently change during a patch.
        const bytes = await raw.arrayBuffer();
        let current: string;
        try {
          current = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
        } catch {
          return NextResponse.json(
            { error: `Existing file ${path} is not valid UTF-8. No write was made for that file; review approval branch ${branch} for any earlier changes.`, branch },
            { status: 409 }
          );
        }
        const oldText = rawFile.oldText;

        const firstMatch = current.indexOf(oldText);
        if (firstMatch < 0) {
          throw Error(
            `Patch is stale or no longer matches ${path}; no write was made for that file.`
          );
        }

        // Exact text alone cannot identify which occurrence was reviewed.
        // Search from firstMatch + 1 so overlapping occurrences count too.
        // An empty anchor is meaningful only for an actually empty file.
        const ambiguity = oldText.length === 0
          ? (current.length > 0 ? "empty oldText" : null)
          : (current.indexOf(oldText, firstMatch + 1) >= 0 ? "multiple matches for oldText" : null);
        if (ambiguity) {
          return NextResponse.json(
            { error: `Ambiguous patch for ${path}: ${ambiguity}. No write was made for that file; review approval branch ${branch} for any earlier changes.`, branch },
            { status: 409 }
          );
        }

        // Slice at the single verified occurrence. This preserves the complete
        // surrounding file and treats all reviewed replacement characters literally.
        const updatedContent = current.slice(0, firstMatch) + proposedContent + current.slice(firstMatch + oldText.length);

        const payload = {
          message,
          content: Buffer.from(updatedContent, "utf8").toString("base64"),
          branch,
          sha: existing.sha,
        };

        const wr = await fetch(
          `https://api.github.com/repos/${repo}/contents/${path}`,
          { method: "PUT", headers: h, body: JSON.stringify(payload) }
        );
        if (!wr.ok) throw Error(`Could not write ${path}.`);
      } else {
        // For a genuinely new file, the proposal content is the complete file.
        if (typeof rawFile.oldText === "string" && rawFile.oldText.length > 0) {
          throw Error(`Cannot apply oldText patch to missing file ${path}.`);
        }

        const payload = {
          message,
          content: Buffer.from(proposedContent, "utf8").toString("base64"),
          branch,
        };

        const wr = await fetch(
          `https://api.github.com/repos/${repo}/contents/${path}`,
          { method: "PUT", headers: h, body: JSON.stringify(payload) }
        );
        if (!wr.ok) throw Error(`Could not write ${path}.`);
      }
    }

    if (!createPr) return NextResponse.json({ branch });

    const pr = await fetch(`https://api.github.com/repos/${repo}/pulls`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        title: message,
        head: branch,
        base,
        body: "Generated by RepoPilot after explicit human approval. Please review before merging.",
      }),
    });

    if (!pr.ok) throw Error("Changes committed, but PR creation failed.");

    const p = await pr.json();
    return NextResponse.json({ branch, prUrl: p.html_url, prNumber: p.number });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Approved change failed" },
      { status: 500 }
    );
  }
}
