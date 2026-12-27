# RepoPilot

> **Controlled AI engineering for real GitHub repositories.** Inspect evidence → diagnose a bug → propose an exact patch → require human approval → create a PR.

RepoPilot is a Next.js-based AI coding-agent dashboard built around a simple safety boundary:

**AI can analyze and propose. A human decides whether GitHub gets changed.**

## What RepoPilot does

- Reads a public GitHub repository and builds relevant code context
- Works across frameworks and languages instead of assuming Next.js
- Investigates bugs, errors, failing tests, security concerns, and code paths
- Uses Gemini for structured diagnosis and patch planning
- Produces exact oldText → newText patches grounded in retrieved evidence
- Shows evidence and proposed changes before any write
- Requires explicit human approval before GitHub writes
- Creates an isolated branch for approved changes
- Can open a GitHub pull request for review
- Verifies patch text against current repository content before writing

## How it works

~~~text
GitHub repository
       |
       v
Repository scan -> tree + project structure
       |
       v
Context engine -> relevant source + tests
       |
       v
Gemini diagnosis -> evidence-based analysis
       |
       v
Patch proposal -> exact oldText -> newText
       |
       v
Human review
       |
   +---+---+
   |       |
 Reject  Approve
           |
           v
     GitHub branch
           |
           v
      Pull Request
~~~

## Dashboard

The web application includes:

- Workspace
- Agent
- Issues
- Runs
- Analytics
- Observability
- Patch review

## Safety model

RepoPilot is intentionally approval-gated.

### Read phase
Repository source is retrieved for analysis. No GitHub write is performed.

### AI phase
AI generation requires the separate single-operator bearer token. The model receives only retrieved repository evidence and is instructed not to invent files or claim execution it did not perform.

### Approval phase
The GitHub write endpoint requires operator authentication and an explicit approval flag. The UI requires patch review before sending approval. This is a single-operator access boundary, not cryptographic per-patch consent or multi-user authorization.

### Write phase
Approved changes are written to a separate branch. Before updating an existing file, RepoPilot verifies that the proposed oldText still exists in the current file. This helps prevent stale patches from silently overwriting newer work.

RepoPilot does not automatically merge pull requests.

## Run locally

Requirements:

- Node.js 24.x
- A separate randomly generated operator token for privileged AI and write routes
- Google Gemini API key for AI diagnosis
- GitHub token only if approved PR creation is required

Install:

~~~bash
npm install
~~~

Create .env.local:

~~~env
REPOPILOT_OPERATOR_TOKEN=
GEMINI_API_KEY=your_gemini_key
GITHUB_TOKEN=your_github_token
~~~

Generate the operator token locally with `openssl rand -hex 32`, and set it only in server configuration. Do not reuse the Gemini or GitHub key. Enter the operator token in the agent page when using the app over HTTPS (or on localhost). No token is stored by the app in localStorage or sent to Gemini/GitHub. Keep provider keys server-side and never commit any of these values. With no valid operator token configured, `/api/agent`, `/api/propose`, and `/api/apply` reject requests before parsing bodies or calling providers. Public repository inspection stays available.

Start:

~~~bash
npm run dev
~~~

Open http://localhost:3000.

Production build:

~~~bash
npm run build
npm start
~~~

## Deploy on Vercel

1. Import the repository into Vercel.
2. Use the Next.js framework preset.
3. Configure the separate operator token and GEMINI_API_KEY only for an intended private operator.
4. Leave GITHUB_TOKEN unset unless a separately reviewed write workflow requires it; restrict its privileges to the intended repository.
5. Deploy after reviewing the change and confirming access. Do not enable privileged access for a public multi-user service without durable quotas, rate limiting, independent authentication/authorization and spending controls.

No API key should be placed in client-side code.

## Example investigation

~~~text
Analyze this repository for a real, reproducible bug.
Do not assume a framework.
Inspect source and tests, identify one concrete issue,
and propose the smallest safe fix.
~~~

For a targeted investigation:

~~~text
Inspect packages/cortexward-agents/src/cortexward/agents/resilient_llm.py.
Determine whether retrying every Exception is correct.
Identify the bug and propose a minimal safe patch.
Do not modify files yet.
~~~

## Roadmap

- [x] Public GitHub repository scanning
- [x] Generic multi-language context retrieval
- [x] Evidence-based AI diagnosis
- [x] Structured patch proposals
- [x] Human approval gate
- [x] Approved GitHub branch writes
- [x] Pull request creation
- [x] Stale-patch verification
- [x] Web dashboard
- [x] Lightweight static security/dependency scanning
- [ ] Automated test execution in an isolated sandbox
- [x] Ranked source retrieval with explicit focus-file support
- [ ] AST-aware code indexing
- [ ] Semantic/vector retrieval
- [ ] Dependency graph analysis
- [x] Security signal analysis (credential/eval/shell/SQL patterns)
- [ ] Full CWE/advisory integration
- [ ] Multi-provider AI support
- [x] Privacy-first local run history
- [ ] Server-side persistent run history
- [ ] MCP integration
- [ ] Repository-specific project memory

## Build regression check

Run `npm run build` under Node 24 after installing dependencies. The pull request workflow checks compilation and page generation. It cannot confirm GitHub write access or provider credentials. For file filtering, verify synthetic paths such as `src/main.ts` and `app/page.TSX` are accepted while generated files under `dist/` and `.next/` are ignored. The security scan attempts up to 120 selected files, with at most eight source response bodies in progress per scan; the dependency reader checks its selected manifests separately. Failed HTTP responses are cancelled instead of read. The three risk endpoints share a 25-second network I/O deadline per request and forward cancellation to GitHub reads, including response bodies. A deadline returns HTTP 504 rather than a misleading incomplete report; cancelled client requests do not start queued reads. It examines up to the first 30,000 UTF-16 code units per file; once truncation is observed it cancels the remaining response rather than intentionally reading to EOF. It retains at most 100 findings from the scanned file prefixes, ranked by severity, then path, line and rule ID. Faster file responses cannot crowd out more severe findings. The dashboard shows the first eight matching findings initially, with a severity filter and an option to expand all returned findings. Filtering never hides the partial-coverage warning. A local JSON report downloads all returned finding locations (not just the filtered view), coverage flags, and manifest counts. It excludes raw manifest previews and source content, and identifies the immutable commit used for both scan readers. The dashboard calls the combined risk endpoint once, resolving the public default branch once per request; the older individual endpoints remain available for independent scans. Dependency coverage identifies each of six selected root manifests as counted, HTTP 404, unreadable, invalid package.json, or larger than 256 KiB. Only completely read, countable files contribute to the total; non-JSON counts are line heuristics, not syntax-aware dependency parsing. The workspace and export show whether revisions match; a differing or unknown revision is not equivalent to a single snapshot or a comprehensive advisory audit. Refreshing or changing repositories invalidates the previous export. The dashboard marks capped or incomplete scans as partial; these lightweight signals are not a full security audit. Changing the repository URL clears results and cancels pending client requests; refreshing a scan clears the previous scan output, including on failure. Analysis and risk-scan errors remain separate. After the production build, run `npx playwright install chromium` and `npm run test:browser` for dashboard regressions using synthetic API responses without contacting GitHub.

## Contributing

Issues, bug reports, improvements, tests, and documentation contributions are welcome.

Before submitting a patch, explain:

1. What problem it solves
2. How the problem can be reproduced
3. Why the proposed change is safe
4. How it was verified

## License

MIT
