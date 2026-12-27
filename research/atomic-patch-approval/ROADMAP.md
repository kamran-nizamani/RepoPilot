# AtomicPatchApproval research roadmap

**Research question:** How can an agent's explicitly approved multi-file change be made visible as one durable, review-bound Git effect, even when repository state changes or execution/retry fails? The general problem of stale evidence, authority-set binding and approval completion is established. We are testing a specific application transaction boundary; novelty and publication suitability are provisional.

| Phase | Deliverable | Evidence / exit criteria | Status |
|---|---|---|---|
| 0. Literature and scope | Compare authority-set integrity, approval laundering, auditable authorization, SWE-Shift and Git transaction semantics; define what is not novel | Primary sources, precise question, no priority claim | Initial targeted screen complete; full systematic review remains |
| 1. Reproduce problem | Pinned actual RepoPilot apply route, controlled fault injection and local Git prototype | Five fixture families × eight conditions × three policies; raw results, independent replay and branch-state checks | Complete: 120 executions; current route 10/40, preflight 25/40, prototype 40/40 on strict fixture policy |
| 2. Strengthen approval identity and retry | Trusted immutable approval record separate from request, exact patch/base verification, stable recovery handle, atomic publication | Holdout recovery cases covering mutated request, colliding ref, wrong parent, retry after interruption/lost response, competing publication, current-base drift; independent behavior checks for real runnable authored code | Initial recovery matrix complete: 36/36 controls, 15/15 independent behavior checks |
| 3. External validity | Independent pinned maintenance tasks and at least one other open-source patch implementation with suitable licence; compare sequential/atomic baselines | Reproducible task selection, tests that independently distinguish complete, partial and incorrect outcomes; separate infrastructure faults; report negative results | Pending |
| 4. Scope versus re-review friction | Compare whole-revision pin against verified read/effect-set binding under relevant and irrelevant edits | Soundness controls include missing and changed dependencies; measure false acceptance, blocked valid changes and additional review burden. Do not present prior authority-set work as a novel idea | Pending |
| 5. Service integration | Evaluate the actual remote Git transport's concurrency guarantees and recovery receipts; design single-operator authenticated, durable approved-patch flow | No assumption that GitHub REST provides local multi-ref CAS; mock/local integration tests including PR creation response loss, permission revocation, idempotence and branch naming; security review before live changes | Pending |
| 6. Independent evaluation and report | Freeze held-out protocol, verify source and license, independent reproduction and manuscript with limitations | Raw data, test artifacts, reproducible scripts, uncertainty and external validity; compare against related work and choose legitimate venue only if supported | Pending |
| 7. Release and submission | Review implementation and written report with Kamran | No merge, production credential configuration, deployment, paid inference, publication or external submission without appropriate separate approval | Pending |

## Shared requirements

- Bind authorized repository identity, exact reviewed base, patch payload and unique approval identity in the trusted execution layer; do not treat a model assertion, a client boolean, or a digest alone as authenticated consent.
- Validate all file paths, exact preimages and permitted scope before publication; untrusted code never runs automatically. Preserve collaborators' work and do not overwrite an unrelated ref.
- Isolate experiments in disposable Git repositories. Observe actual ref, tree and parent state and independent behavior checks. Track deny, false acceptance, partial visibility, duplicate effect, recovery success, re-review friction and failure category independently.
- Test clean and denied controls, injected failures, loss or reordering of results, retry/concurrency and stale approvals. Distinguish synthetic fault injection from natural failure rates.
- Keep phase 1 data frozen; new protocols and results are separate. Every reported measurement must be reproducible. Use distinct meaningful file commits on the draft research branch; never pad counts.
- Do not claim general safety, model improvement, causal language effects or academic novelty from designed fixtures. Do not run real GitHub mutations, private code, provider calls or deploy during experiments. Respect licensing, institutional review and disclosure requirements.

Phase 2 initial pilot is complete ([results](RECOVERY.md)); next milestone is phase 3 external validity, not a production launch. Existing [phase 1 report](README.md) and [protocol](PROTOCOL.md) remain unchanged.
