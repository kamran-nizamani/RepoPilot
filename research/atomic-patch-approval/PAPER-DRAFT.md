# AtomicPatchApproval: review-bound Git patch publication under failures and retries

**Working manuscript, 27 December 2026. Not submitted or peer reviewed.** The artifact is a research prototype, not production security software. Authorship and disclosure are subject to author review.

## Abstract

Agent-assisted code editing can separate a reviewed patch from the actual repository effect. We investigate a narrower engineering question than permission recognition: whether a multi-file patch remains bound to the reviewed contents through stale state, interrupted writes and ambiguous retries. In a controlled local Git study of a pinned RepoPilot route, strict scenario compliance was 10/40 for the original sequential implementation, 25/40 for preflight plus sequential writes, and 40/40 for staged atomic publication with stable recovery. Further experiments test trusted-record binding, three previously fixed maintenance tasks, scope-aware re-review, and a simulated REST publication boundary. The latter exposes a crucial limitation: four stale or mismatched draft artifacts were detected but not prevented. No live authorization or remote publication guarantee is established. These deterministic comparisons motivate explicit effect receipts and fail-closed treatment of ambiguous outcomes; they do not establish population-level rates, model safety or methodological novelty.

## 1. Motivation and questions

A file-by-file approval interface can expose partial branches when a later replacement fails. A full preflight does not remove failures after preflight; an atomic tree alone does not prevent duplicate publication on retry. We ask:

1. When do sequential, prevalidated and atomic staged publication diverge on strict reviewed-content and ref invariants?
2. Does stable approval identity improve recovery on interruption, collision and ambiguous response?
3. How does complete declared dependency scope trade unnecessary re-review against incorrect effects?
4. Which guarantees survive a remote interface without a documented cross-reference conditional create?

The proposed contribution is an application-specific experimental comparison, a reproducible Git fixture artifact, and a negative result about the remote boundary. We do not propose a new Git transaction primitive.

## 2. Related work and novelty boundary

A targeted search identified substantial overlap with [authority-set integrity (Hossen et al.)](https://arxiv.org/html/2610.15137v1), including the completeness of relevant evidence; [auditable authorization (Deng et al.)](https://arxiv.org/html/2611.19237v1), including approval completion and restoration; [closure-bound effect receipts (Zhang et al.)](https://arxiv.org/html/2609.28586v2); and [SWE-Shift](https://arxiv.org/html/2610.32196v1), notably F07 effect discrepancy and F11 stale evidence. These are competing and complementary approaches, not evidence that authorization, scope binding or receipts are novel. Git already provides [transactional ref updates](https://git-scm.com/docs/git-update-ref). The [GitHub refs API](https://docs.github.com/en/rest/git/refs?apiVersion=2022-11-28) and [pull requests API](https://docs.github.com/en/rest/pulls/pulls?apiVersion=2022-11-28) do not document the cross-ref expected-state predicate used by our local prototype. The experimental REST finding does not generalize to every GitHub interface. [GraphQL updateRefs](https://docs.github.com/en/graphql/reference/git#updaterefs) documents atomic changes to multiple references, per-reference beforeOid conditions, and an absent-reference condition. This is a stronger prior capability than the simulated REST flow. An unchanged protected reference acting as a read-only predicate in that operation, including ruleset and permission interactions, has not been established. [GraphQL createCommitOnBranch](https://docs.github.com/en/graphql/reference/commits#createcommitonbranchinput) conditionally creates a multi-file commit on one branch using expectedHeadOid, but does not join the creation of another branch or draft PR to that condition. [GraphQL CreatePullRequestInput](https://docs.github.com/en/graphql/reference/pulls#createpullrequestinput) identifies branches, not their expected OIDs; no atomic ref-update/PR-create transaction or replay guarantee from clientMutationId is documented. Distinguish constructing the approved tree, conditional ref publication, and review artifact creation. Prior work also includes [Gerrit Change-Id](https://gerrit-review.googlesource.com/Documentation/user-changeid.html#change-upload), which associates later patch sets with a stable review, not necessarily an immutable approved effect. Neither stable review identity nor atomic ref updates are new. The narrow candidate gap is the application-level preservation of reviewed effects through retries and the separate PR-creation boundary, compared against an already-idempotent native Git control. See the [external-validation protocol](INDEPENDENT-PROTOCOL.md). A systematic search, independently selected implementations and independent review are required before making a novelty claim.

## 3. Experimental design

All experiments use disposable local repositories, known intended patches, deterministic scripted interventions and no real user approvals, model calls or remote mutations. Phase 1 runs the actual RepoPilot apply route pinned at commit `2525eca0b378b2849c7e6806c6c65b339581df68` via a narrow synthetic adapter; it observes actual Git branch, parent and tree state rather than relying solely on responses. Independent fixture oracles assess the expected policy. Phase 2 adds trusted immutable records, exact preimages, create-only refs, and durable recovery identity; it includes runnable program behavior checks. Phase 3 uses three existing user-owned maintenance tasks and the original failing versus fixed regression tests. Phase 4 uses authored dependency-sensitive programs to compare whole-revision, target-only, intentionally incomplete, and complete declared scope policies. Phase 5 reopens local SQLite receipt state across attempts and simulates REST boundaries, including lost responses and races. It deliberately models strict-current policy as unsupported, and studies a weaker pinned draft artifact policy that detects stale effects.

Each phase has its own denominator, policy and oracle. The 332 archived scenario cells consist of 120, 36, 36, 96, 38 and six post-hoc diagnostics; they are not independent sampled observations and must not be pooled into a success percentage. Protocols, raw outputs, and their SHA-256 fingerprints are available in the linked artifact.

## 4. Results

| Phase 1 policy | Strict scenarios / 40 | Partial or mismatched branches | Duplicate retry branches |
|---|---:|---:|---:|
| Actual sequential route | 10 | 15 | 5 |
| Pinned preflight + sequential | 25 | 5 | 5 |
| Atomic staging + stable identity | 40 | 0 | 0 |

The late failure still leaves five partial branches after preflight; atomic staging leaves none in those controls. Unrelated revision drift intentionally requires new review in the strict policy. Main was preserved except for scripted collaborator changes.

Phase 2 matched 36/36 specified recovery outcomes and all 15 independent expected-effect program checks. Phase 3 reproduced regressions on three pinned prior fixes (four test functions); both comparators produced correct observed patch effects, but native cherry-pick with a unique ref per attempt matched 15/18 strict cases and produced 3 duplicate branches; stable approval-bound recovery matched 18/18 with no duplicates. This contrast does not imply superiority over an already-idempotent native Git workflow.

| Phase 4 policy | Strict cases / 24 | Legitimate changes blocked | Unsafe/bad accepts |
|---|---:|---:|---:|
| Whole revision | 18 | 6 | 0 |
| Target only | 12 | 0 | 12 |
| Incomplete manifest | 15 | 0 | 9 |
| Complete declared scope | 24 | 0 | 0 |

Scope completeness is known by fixture construction. The experiment does not solve inference of complete dependency closure in arbitrary code.

Phase 5 met all 38 preregistered simulator outcomes, including refused and pending outcomes, not 38 successful edits. It recorded zero false completions and duplicate PRs, four stale or mismatched draft races (detected, not prevented), and two unknown PR intents deliberately left pending. Six separately reported post-hoc diagnostics cover deleted verified refs, closed PRs and a conditional claim shared by local SQLite connections. The frozen 38 preregistered rows were unchanged. A local ledger is not proof of distributed fencing, actor attribution, remote atomicity or revocation during an in-flight request.

## 5. Reproducibility and evidence audit

[Phase 1](README.md), [Phase 2](RECOVERY.md), [Phase 3](EXTERNAL.md), [Phase 4](SCOPE.md), [Phase 5](REMOTE.md). The archived CSV and JSON evidence can be independently aggregated by the Python standard-library [audit](evidence-audit.py); [audit results](evidence-audit.json) record hashes, unique scenario keys, separate denominators, and cross-checks. This is an independent calculation path, not an independent researcher or verification of live effects. The Node replay scripts reconstruct local fixtures; CI replays phases 1, 2, 4 and 5 and verifies the artifact audit. Phase 3 requires authorized local full-history clones of the three specified repositories and is not run by CI; two lack explicit licenses and their source is not redistributed.

## 6. Threats to validity and next experiments

The comparator was deliberately selected to reproduce a failure mechanism, not representative of every Git implementation. Most tasks and interventions are constructed by the same team; the three maintenance fixes are AI-assisted prior user-owned tasks, not independent external samples. Multiple cells share fixture substance. The results are descriptive, with no inference to real-world incident rates. The exact-content oracle is not equivalent to semantic correctness, and runnable fixture checks have limited coverage. Faults are injected rather than sampled from normal operation. The remote simulator is specific to a REST-style contract; GraphQL and other hosted review implementations were not tested. The prototype does not test a production operator identity, signed authorization, multi-tenant isolation, real remote transport, distributed execution, or a complete dependency inference algorithm. Unreachable Git objects may remain. The remote race is a substantive negative result: detection cannot substitute for prevention.

The [prespecified independent corpus screening](INDEPENDENT-SCREENING.md) froze 501 ordered metadata IDs from BugsInPyPP and screened the first 60. Forty-five cases had fewer than two verified ordinary implementation paths, five upstream pairs were unavailable, and ten potential multi-source tasks had pinned license notices but lacked a verified isolated regression runtime. Thus zero tasks qualified and no new independent experiments were run. The failure to establish a compatible network-isolated test environment is reported as a feasibility limitation, not a behavioral result. Before claiming a paper-ready contribution, resolve the qualification blockers within the frozen protocol, verify regression evidence before execution, obtain independent human review, compare against the closest published methods and an already-idempotent native Git comparator, and report adverse and null outcomes. Confirm any remote experiment's authorization, policy and isolation first. Do not deploy a weaker staged-draft policy as a strict-current guarantee.

## 7. Conclusion and disclosure

The controlled artifact illustrates why preflight, atomic effects, stable recovery identity and an explicit consistency contract address different failure modes. Local transactions support a strict invariant in this harness; the modeled REST-style PR-creation boundary does not establish the same guarantee. Documented GraphQL ref transactions are a stronger comparison point, not a tested integration. This research remains exploratory. AI assisted design, implementation and drafting; actual contribution and authorship must be reviewed and disclosed under the selected venue's rules. No human participant data, paid inference, production credentials, external submission or live GitHub test mutations were used. Independent external validation, replication by a different researcher, and publication review are pending.
