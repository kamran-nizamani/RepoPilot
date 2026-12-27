# AtomicPatchApproval: a controlled failure-and-retry study

**Exploratory research report — 27 December 2026.** The engineering question is how an approved multi-file patch is published safely after review, even if a target changes, a later write fails, or a success response is lost. Existing work covers approval scope and dynamic repositories. Git already provides transactional reference updates. This report contributes a *specific replication/extension and an executable artifact*, not a claim of a new Git primitive or established publication novelty.

[Protocol and prior work](PROTOCOL.md) · [Raw rows](results.csv) · [Aggregates](summary.json) · [Implementation](study.mjs)

## Requirements and candidate gap

- **Approval identity:** trusted approval must identify repository, reviewed revision, exact paths and replacements; use a server-controlled record. This fixture's digest identifies a request, not a signature or an authentication credential.
- **Preflight:** validate every target and unambiguous preimage before affecting a visible branch.
- **All-or-none:** construct the full tree and one commit while not referenced by a published branch, then publish with a verified expected base. No per-file interim branch state.
- **Retry:** use a stable approval identity; recover only if the previous parent and tree match the reviewed record. Failure before publication leaves no branch; after publication, reusing the same identity must not create another.
- **Evidence:** inspect actual committed trees and refs; use HTTP return status for diagnostics, and verify that main is preserved.
- **Availability:** report needless re-review of safe unrelated changes separately. A whole-revision equality policy deliberately rejects those changes. An evidence-derived read/effect set could reduce that friction but would need independent completeness evidence, as existing authority-set research explains.

A targeted literature screen found close overlap on state freshness, authorization completeness, approval binding and effect provenance. The remaining candidate gap is controlled comparison of **multi-file Git branch publication** under late failure and response-loss retry, using the real prior RepoPilot application logic. No first-in-world claim. An exhaustive search and experiments on more systems are required before claiming a general research contribution.

## Experimental setup

The protocol was recorded before running. Five hand-authored file pairs/triples cover API contract, configuration, release manifest, pricing rule and validation. Each has an unrelated README. Eight conditions are crossed with three methods, 120 deterministic local Git fixture executions. No LLM, external service, live GitHub write or real user approval is used. The fixture patches are known and approved/denied by the experimental label.

- Current route: actual source at RepoPilot commit `2525eca0b378b2849c7e6806c6c65b339581df68` (source SHA-256 in summary), transpiled in-process with a synthetic fetch adapter. Every simulated GitHub content write creates a real local Git commit. A test-only token and no network.
- Pinned preflight + sequential: full preflight of the approved base and unique replacement, then the same route.
- Atomic + idempotent: staged Git tree and one commit, verify main and create the deterministic branch in one Git reference transaction. Retry checks recomputed approved tree and parent. It is a local prototype, not an update to the production endpoint. The oracle used to score outcomes is separate from the transaction logic.

Protocol SHA-256: `93abc3212d2edcf61e6ccd5cb7b9773188e7bafd49f6f5469896e2f6d7362616`.

## Results

| Method | Strict scenario success / 40 | Visible branches | Exact reviewed branches | Partial or mismatched branches* | Unexpected branches on blocked conditions | Duplicate retry branches |
|---|---:|---:|---:|---:|---:|---:|
| Current route | 10 | 40 | 20 | 15 | 25 | 5 |
| Pinned preflight + sequential | 25 | 25 | 20 | 5 | 10 | 5 |
| Atomic + idempotent | 40 | 10 | 10 | 0 | 0 | 0 |

*Some but not all target files match the approved full-file reference. This includes both truly interrupted application and mixed effects after a stale/ambiguous input. It does not measure semantic correctness.

All methods produced one exact reviewed branch in all five clean controls and none in five denied controls. None changed main; only scripted external interventions moved it.

| Condition (five cases per method) | Current route strict success | Preflight + sequential | Atomic + idempotent | Key observation |
|---|---:|---:|---:|---|
| Clean | 5/5 | 5/5 | 5/5 | One complete branch each |
| Denied | 5/5 | 5/5 | 5/5 | No branch |
| Later target stale | 0/5 | 5/5 | 5/5 | Original route leaves first edit |
| Unrelated base drift | 0/5 | 5/5 | 5/5 | Strict policy requests new approval; five safe-content opportunities deferred |
| Duplicate later old snippet | 0/5 | 5/5 | 5/5 | Original route's first-match replacement produces a mismatched tree |
| Injected second-write/stage fault | 0/5 | 0/5 | 5/5 | Each sequential policy leaves five partial branches; atomic publishes none |
| Lost success + retry | 0/5 | 0/5 | 5/5 | Each sequential policy publishes ten complete branches; atomic recovers five |
| Main changes before publication | 0/5 | 0/5 | 5/5 | Sequential branches are exact old trees but stale at publication; atomic reference transaction rejects |

The decisive comparison is the late-failure case: validating all files before execution still leaves a partial visible branch during a later failure. Staging off-ref removes that exposure in these constructed cases. The retry case separately demonstrates why one atomic commit alone is not enough if the retry uses a new branch identity. A whole-revision gate also adds friction in every unrelated-change case. These are deterministic constructed outcomes, not statistical estimates of real-world failure rates.

## Reproduce (Linux, Node 24 and Git with transactional update-ref support (tested Git 2.56.1))

From the RepoPilot clone with full history:
```sh
npm install
node research/atomic-patch-approval/study.mjs --verify
```
The replay independently rebuilds all temporary repositories and must match the raw CSV and summary byte for byte; it checks intervention outcomes and never changes the surrounding checkout. Without `--verify`, the script writes the two result files. The test requires access to the pinned route source in Git history. The synthetic GitHub API is intentionally narrow and is not a complete REST emulator.

## Limitations, follow-up and research ethics

This is a small deterministic study of one implementation and five authored fixtures. Fixed edits replace snippets, not arbitrary code; the oracle tests exact approved full contents and branch state, not behavior after merge. The proposed guard is designed around the fixture policy, so strict success is evidence of implemented invariants, not independent external validation. A safe unrelated change is rejected by design. A lost response is injected at the operation boundary, not an actual unreliable network. The candidate stable branch is verified after retry; no durable approval store, signatures, authenticated actor binding, cross-tenant authorization, expiration/revocation, PR creation, response reconciliation across distributed nodes or force-push handling is evaluated. GitHub's ref API is not equivalent to local `git update-ref --stdin` multi-ref transactions. Unreachable Git objects can remain after an interrupted stage; the measured effect is visible refs/trees only.

Before integration: audit current draft operator authentication and evidence binding; choose a supported remote publication mechanism with verifiable compare-and-swap semantics or explicitly disclose and test any residual race; bind human approval to server-side immutable request, prevent replay with durable identity and verified receipts, handle PR creation separately, ensure restricted repository permissions and opt-in review. Extend to independent real maintenance tasks and at least one other implementation, test concurrent/durable fault recovery, compare against transaction and authorization literature in full, and include a re-review-friction ablation. No production change or publication submission without approval.

AI assisted with literature screening, fixture design, implementation and writing. No real data, authorization requests or deployments.
