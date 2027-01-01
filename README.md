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

### Prepare an agent investigation from an issue

On **Issues**, load a public repository and use **Prepare agent** next to a returned issue. The Agent workspace opens with the canonical repository and issue number prefilled. Review the issue on GitHub and enter reproduction details or search terms yourself; the issue title, body and labels are not copied into the agent prompt. Opening the handoff does not call the model, retrieve additional source, or authorize writes. Changing the repository clears the selected issue and its prefilled prompt. The existing explicit Run and patch-review steps still apply.

## Safety model

RepoPilot is intentionally approval-gated.

### Read phase
Repository source is retrieved for analysis. No GitHub write is performed.

### AI phase
The model receives only retrieved repository evidence and is instructed not to invent files or claim execution it did not perform.

### Approval phase
A user must explicitly approve a proposed patch before the GitHub write endpoint accepts it. Replacement text for an existing file is applied literally, including JavaScript dollar sequences; unmodified surrounding content is retained. This does not make the multi-file write operation atomic or replace server authorization.

### Write phase
Approved changes are written to a separate branch. Before updating an existing file, RepoPilot verifies that the proposed oldText identifies a single occurrence, including overlapping matches; an empty anchor is accepted only for an empty file. An ambiguous anchor returns HTTP 409 without writing that file. The approval branch has already been created and earlier files may have been updated, so review the branch and propose a more specific anchor before retrying. Approved replacement content and supplied anchors must be explicit, well-formed Unicode strings; invalid text is rejected before branch creation. Existing files must decode as UTF-8 without replacement characters being introduced by decoding. The update preserves a leading UTF-8 BOM and unchanged UTF-8 bytes (including CRLF); invalid existing bytes return HTTP 409 before that file is written. A genuine U+FFFD character remains valid. Before any GitHub request, the apply route also requires the exact canonical repository owner/name, rather than a URL, path alias, or implicitly coerced value. Before branch creation, every proposed path must be a unique, well-formed relative Git file path: no empty, dot, parent or .git components, backslashes or control characters. Literal filename punctuation, percent signs and Unicode are encoded per path component for both content reads and writes. This guard checks the requested destinations, not the existence, type or simultaneous validity of every file. This is not revision binding or atomic multi-file application.

RepoPilot does not automatically merge pull requests.

## Run locally

Requirements:

- Node.js 24.x
- Google Gemini API key for AI diagnosis
- GitHub token only if approved PR creation is required

Install:

~~~bash
npm install
~~~

Create .env.local:

~~~env
GEMINI_API_KEY=your_gemini_key
GITHUB_TOKEN=your_github_token
~~~

Keep these values server-side. Never commit them.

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
3. Add GEMINI_API_KEY as a server environment variable.
4. Add GITHUB_TOKEN only if GitHub write/PR functionality is required.
5. Deploy.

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

Run `npm run build` under Node 24 after installing dependencies. The pull request workflow checks compilation and page generation. It cannot confirm GitHub write access or provider credentials. For file filtering, verify synthetic paths such as `src/main.ts` and `app/page.TSX` are accepted while generated files under `dist/` and `.next/` are ignored. The security scan examines up to the first 30,000 UTF-16 code units per file; once truncation is observed it cancels the remaining response rather than intentionally reading to EOF. It retains at most 100 findings from the scanned file prefixes, ranked by severity, then path, line and rule ID. Faster file responses cannot crowd out more severe findings. The dashboard marks capped or incomplete scans as partial; these lightweight signals are not a full security audit. Changing the repository URL clears results and cancels pending client requests; refreshing a scan clears the previous scan output, including on failure. Analysis and risk-scan errors remain separate. After the production build, run `npx playwright install chromium` and `npm run test:browser` for dashboard regressions using synthetic API responses without contacting GitHub.

## Contributing

Issues, bug reports, improvements, tests, and documentation contributions are welcome.

Before submitting a patch, explain:

1. What problem it solves
2. How the problem can be reproduced
3. Why the proposed change is safe
4. How it was verified

## License

MIT
