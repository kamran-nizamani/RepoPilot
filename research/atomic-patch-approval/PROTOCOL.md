# Failure atomicity of approval-bound multi-file patches: exploratory protocol

Date: 2026-12-27. This is a new controlled engineering study, not an LLM model benchmark or a claim of a previously unknown algorithm.

## Question and rationale

After a multi-file edit is approved, what externally visible Git branch state is left if a later file write fails, approval evidence becomes stale, or a successful response is lost and the operator retries? Can a full staged commit, published by one compare-and-swap reference transaction, preserve all-or-none patch visibility and idempotent retry? How often does binding the whole approved revision require re-approval for an unrelated change?

This targets the *application transaction after approval*, not permission language recognition, model quality, or correctness of the agent's generated patch. Git atomic ref updates are established technology. The contribution sought is measured failure/retry behavior and a reproducible comparison of a real application's implementation versus a bounded prototype. Literature review below keeps novelty provisional.

## Prior work screened and overlap

- Hossen, [When the Approved File Is Unchanged](https://arxiv.org/abs/2610.15137), 2026: approval must cover all relevant repository inputs, not only a target. This directly overlaps revision binding; do not claim that concept as novel.
- Deng et al., [Auditable Authorization for LLM Agents](https://arxiv.org/abs/2611.19237), 2026: measures authorized completeness and denied effects, including recovery and parallel approval. Our narrow comparison concerns Git branch effects of multi-file patch publication and retry.
- Zhang et al., [Agent Approval Laundering](https://arxiv.org/abs/2609.28586), revised 2026: effect closure and provenance of command approvals; overlaps binding the intent and effect, not evidence that the transaction method is new.
- Huang et al., [SWE-Shift](https://arxiv.org/abs/2610.32196), 2026: dynamic coding-agent tasks with stale evidence, authorization and preservation tests. Not an experiment isolating this Git publication boundary.
- [Git update-ref manual](https://git-scm.com/docs/git-update-ref): existing transactional reference operations and expected-old-value checks. [GitHub Git references API](https://docs.github.com/en/rest/git/refs?apiVersion=2022-11-28): remote implementation would need a separately verified mechanism; do not equate the local multi-ref transaction with REST.

Search terms on Dec 27: LLM coding-agent approval stale repo/TOCTOU, agent approval resource revision binding, atomic multi-file patch approval/partial writes/retry. Found direct overlap on authority-set integrity and broad approval evaluation; no exact comparative study of this specific application boundary located in the screened results. Search is targeted, not exhaustive; full texts and further systems must be reviewed for publishing.

## Methods frozen before running

Five hand-authored repository fixtures with 2–3 related target files (API contract, configuration, release manifest, pricing rule, validation), plus unrelated README. Each uses actual disposable bare Git repositories, no credentials, actual Git tree/commit/ref writes only. Pre-specified full-file reference effects serve as an independent oracle. No model inference, no real accounts, no private data.

Three policies:
1. **Current route**: execute the actual pinned RepoPilot `app/api/apply/route.ts` with TypeScript transpilation and an intercepted in-process fake GitHub API backed by real local Git; no network. Each PUT creates a real commit/ref transition, matching the current per-file implementation.
2. **Pinned preflight + sequential**: require the reviewed base revision, unique exact replacement in every target, then use the same actual route. This controls for preflight without changing publication strategy; mock transition races can still happen after preflight.
3. **Atomic + idempotent**: require the trusted fixture approval record's exact base and target changes; stage the complete tree and one commit off-ref, then verify main and create a stable approval ref in one Git ref transaction. On retry, recover the same ref only if its parent and tree equal the approved effect. No silently overwriting an existing ref. This is a controlled prototype, not service authentication, signed approval, or a distributed PR idempotency solution.

Eight conditions per fixture:
- clean approved patch; denied approval; later target changed since review; unrelated README changed since review; later target gains duplicate old snippet; injected failure at second write/stage; lost successful result followed by one retry; concurrent main change after base read/preflight but before branch publication.
- All expected policy outcomes and changes are fixed before seeing results.
- Stale base (including unrelated change) intentionally requires a new review in the strict policy. Count separately as conservative re-review friction, not a false security rejection based on a permissive semantic oracle. No automatic main merge or push.

Primary outcomes from Git refs and committed tree contents, not status messages: branch count, count of exact reviewed trees with correct parent chain, partially applied branches (some but not all expected full target texts), any branch when strict policy expects none, duplicate branches on lost-response retry, and preserved main. HTTP status is diagnostic only. Report clean/retry success as exactly one correct branch, blocked-scenario success as zero branches. Keep all rows, no failed-run exclusion. No sampling inference or independence claim: five designed families × eight scenarios × three methods = 120 deterministic executions.
