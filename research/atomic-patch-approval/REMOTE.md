# Phase 5: conservative remote transport and receipt recovery

**Exploratory simulator — 27 December 2026.** This phase does not connect to GitHub or implement its privileged production routes. It checks whether a proposed staged-draft policy can recover known effects and preserve ambiguity without relying on a response alone, and whether a stricter current-revision policy is supportable using documented REST requests.

## Transport requirements and limitation

[GitHub Git references](https://docs.github.com/en/rest/git/refs?apiVersion=2022-11-28) exposes exact ref reads and create with a ref name and commit SHA; the update endpoint has a fast-forward/force choice. The request schema does not include a conditional check of another ref. [GitHub pull requests](https://docs.github.com/en/rest/pulls/pulls?apiVersion=2022-11-28) accepts head/base branches and draft status, with list filters for head/base. It does not expose an expected pair of ref SHAs on create. [Git atomic push](https://git-scm.com/docs/git-push) is transactional for participating ref updates, not proof that a read-only main reference can be locked during REST branch creation. Consequently, do **not** claim that a sequence of REST read, create and read is equivalent to a local multi-ref transaction. The strict-current policy fails closed in the modeled boundary.

The alternative policy is explicitly weaker: authorized creation of an exact, pinned review artifact, optionally a draft PR, never main mutation. If main or head moves during a remote effect, mark the artifact as requiring fresh review, preserve it, and do not claim that the race was prevented or automatically delete/close anything. The user must separately authorize which policy is acceptable before real service integration.

[Protocol](REMOTE-PROTOCOL.md), SHA-256 `7834bdb200c5b39987493547da040c7057ecc8f02294cb4839bac4f45204e9e6`.

## Implementation

- [Receipt controller](remote-receipt.mjs) keeps an immutable fixture approval record in SQLite (identity, repo, base SHA/ref, exact expected head, policy and draft permission). A request must match that record; caller-supplied data cannot enroll a new approval.
- One stable create-only name per approval. Verify exact observed ref, never overwrite a foreign one. Record positively observed ref; if later absent, do not resurrect it.
- Persist a conditional PR-intent claim before dispatch. An unknown outcome requires reconciliation by exact draft head/base SHAs, repo, marker and state. No repeat PR request while intent is unresolved; retry only when positively known not dispatched. A local SQLite conditional claim stops two connections sharing one database from claiming the same pending intent. Cross-instance databases, distributed fencing and atomic remote revocation are not tested.
- Model strict-current as unsupported; staged mode checks current state before/after effects, never auto-merges. Read incomplete or contradictory state as pending/re-review/conflict rather than completion.
- [Simulation](remote-study.mjs) uses actual disposable local Git commit/ref effects, a separate SQLite simulated PR table and a receipt DB reopened between attempts. The adapter deliberately does not deduplicate PR POSTs, so a blindly repeated request could add another row. It simulates timing/failure, not actual HTTP behavior or API guarantee.

## Results: 38 preregistered cases + 6 post-hoc diagnostics

Two authored patches × nineteen scripted conditions. All 38 matched the defined protocol outcomes, but "protocol pass" includes fail-closed and pending cases; it is **not** 38 successful edits. No false complete observations and no duplicate simulated PR rows. No main mutation except scripted collaborator interventions. Two unknown PR-intent cases remain pending, deliberately trading availability for protection from duplicate effects.

| Diagnostic | Cases | Observed outcome |
|---|---:|---|
| strict-current policy | 2 | unsupported; no ref or PR effects |
| lost ref response, before and after effect | 4 | stable create-only ref eventually verified |
| lost PR response after effect | 2 | exact existing draft recovered |
| PR outcome unknown before effect | 2 | pending; one dispatch attempt, no duplicate |
| branch-only approval / revocation after branch | 4 | no PR created |
| main moved during ref creation | 2 | stale branch preserved, no PR |
| head or base moved during PR creation | 4 | **four stale/mismatched PRs exist**, flagged for re-review, not complete |
| post-hoc: confirmed ref deleted / PR closed | 4 | no recreation/reopen |
| post-hoc: two connections contend for local claim | 2 | exactly one wins; revoked claim denied |

All rows in [preregistered raw output](remote-results.json), [diagnostics](remote-diagnostic-results.json). After reviewing the first run, added the durability controls for an observed ref disappearing and a conditional SQLite claim; six post-hoc rows exercise those changes. The 38 preregistered result bytes remained unchanged (SHA-256 `acf7185b0dd724c4a4e389c8bd83b33d7312a9c23345c08814b9bd01b71c269d`); complete replay passed.

```sh
node research/atomic-patch-approval/remote-study.mjs --verify
```

## Residual risk and honest contribution

The important negative result is the remaining race: a successful REST-style create of a pinned branch may be stale relative to main; PR creation may observe a changed head/base between checks. The simulator detected all four stale/mismatched drafts and did not report them as complete, but **did not prevent their creation**. Thus we cannot claim a strict authorization invariant or atomic remote publication solely from these methods. At best a weaker, explicitly approved artifact policy plus postcondition/review gating offers transparency and duplicate recovery. Even matching fields and marker are not proof of actor identity; a malicious actor with repository write access could recreate an effect.

The receipt is local SQLite, not a distributed service; no real crash/power-loss, delayed network visibility, pagination, rate limits, malicious backend, token rotation, permissions, signed approval, authorization revocation race, or real provider/PR effects were exercised. Simulated REST response semantics do not establish how GitHub behaves in every failure. Do not infer natural failure rates from injected conditions. Phase 6 should consolidate the evidence, evaluate negative controls and independent implementations and seek external review. Actual integration remains blocked on genuine authenticated identity, immutable server-side approval, remote transport guarantees and deployment review; no live route changes or merge are part of this study.

AI-assisted research and implementation. Prior work on authorization completeness, effect receipts and dynamic state is credited in the earlier protocol; no first-in-world claim.
