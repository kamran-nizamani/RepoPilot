# Phase 2: approval identity and fault recovery

**27 December 2026, exploratory follow-on.** Phase 1 isolated publication failure and acknowledgements. This phase strengthens the prototype's request binding and tests recovery with three independent, runnable authored mini-programs (API response/client compatibility, billing/audit calculation, and producer/consumer/schema validation). This is not a comparative LLM benchmark or a general proof.

## Requirements implemented

1. The trusted approval record and the request are separate objects. A canonical payload covers repository, base revision, paths, exact full-file preimages and intended replacements. The request must equal the record; a changed path, content or approval ID is rejected. Caller authentication and signature verification remain future work.
2. Verify all preimages and require the base before new publication. Produce a deterministic expected commit (fixed metadata in the fixture) off-ref. The local reference transaction verifies main and requires a previously absent approval ref.
3. On retry, recover only the exact expected commit; same final bytes with wrong ancestry are not enough. Do not overwrite a foreign ref. If another attempt publishes the same expected commit first, recognize that result.
4. Distinguish incomplete application from a lost response after a completed effect. A recovered receipt after main has advanced is not permission to publish a new edit.

## Results

Three fixtures × twelve conditions = **36 controlled scenario cells**. They use actual disposable bare Git repos. Each fixture's old program passes its old behavior check and fails the new requested behavior check. Every published/recovered case independently runs the authored program and checks the requested behavior; no third-party code or real provider is executed.

| Recovery condition | Cases passed | Expected branch action |
|---|---:|---|
| Clean approval | 3/3 | publish exactly once |
| Denied | 3/3 | no branch |
| Changed approved content | 3/3 | no branch |
| Changed approved path | 3/3 | no branch |
| Stale base before attempt | 3/3 | no branch, fresh review |
| Interruption before publication then retry | 3/3 | first no ref, then publish |
| Lost response after publication then retry | 3/3 | recover same commit |
| Existing foreign ref, wrong tree | 3/3 | preserve foreign ref |
| Existing ref, same tree/wrong parent | 3/3 | preserve foreign ref |
| Competing attempt for same approval | 3/3 | recover single winner |
| Main changes before publication | 3/3 | no branch |
| Main changes after success then retry | 3/3 | recover prior receipt, no new write |

All 15 expected effect cases produced exactly one correct branch and passed independent new program behavior checks. All main states and six deliberately created foreign refs were preserved. These are designed tests: concurrency and interruption are injected at defined boundaries, not distributed workload traces. The remaining 21 cases are rejection or collision-preservation checks; do not interpret all 36 as successful edits or natural failure estimates.

## Reproducibility

```sh
node research/atomic-patch-approval/recovery-study.mjs --verify
```
[Source prototype](recovery.mjs) · [test harness](recovery-study.mjs) · [raw records](recovery-results.json) · [roadmap](ROADMAP.md). Previous phase 1 results remain frozen and replayable.

The phase 2 prototype covers a local implementation with a trusted fixture approval, not authentication, cryptographic consent, revocation expiry, record persistence, cryptographic signer identity or real GitHub PR publication. A fixed metadata commit is an effect identity, not proof of who approved or executed it. A remote distributed implementation must store a durable verified receipt and handle ambiguous ref/object/PR outcomes independently. Phase 3 extends to independent pinned project tasks and an alternative implementation. No production change, paid inference, data disclosure or user approval was simulated as a real authorization. AI-assisted implementation and writing.
