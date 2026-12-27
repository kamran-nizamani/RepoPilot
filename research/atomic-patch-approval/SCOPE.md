# Phase 4: declared scope, stale approvals and re-review friction

**Exploratory replication/extension — 27 December 2026.** [Authority-Set Integrity](https://arxiv.org/html/2610.15137v1) already defines sound and exact approval bindings over files and directories; [Agent Approval Laundering](https://arxiv.org/html/2609.28586v2) already analyzes transitive effects. We implement those principles in the local atomic patch-publication prototype and measure the consequence in deliberately controlled cases. This is not a claim that scope digests, manifest binding or the underlying stale-approval problem are new.

## Requirements and method

[Protocol](SCOPE-PROTOCOL.md), SHA-256 `f69c153b553dad12af5c86597298c359f105bb59c91125b776aedcb06673889d`. A trusted approval producer declares a scope containing the patch targets and actual dependencies. For each file, bind its identity, mode and Git blob. A directory binding also includes the membership of all tracked regular files beneath it. Verify the same scope in the prospective parent before staging a complete commit. Compare-and-create the approval ref while verifying the parent is still current. A retry must verify the previous effect rather than publish again. In this experiment the fixture, not the model, supplies the trusted scope. No mechanism is claimed to infer a complete authority set.

Three authored runnable fixtures (shipping total, entitlement suffixes, schema fields) have a target module, a static policy config, a runner and a dynamically enumerated plugin directory. The behavior oracle executes the authored program and checks the target against its actual current inputs. It proves the initial target is wrong and the approved reference patch works on the original revision. All Git operations run against temporary local bare repos.

Four compared policies: (1) strict whole-reviewed-revision pin, (2) target-only scope, (3) incomplete manifest binding target/config/runner but omitting plugin directory, and (4) declared complete fixture scope. Eight conditions: clean, unrelated doc change, static config changed, target changed, plugin record changed, plugin file added, plugin file removed, and unrelated concurrent change just before publication followed by one retry. Thus **96 deterministic executions**, 24 per policy; the measures are constructed cases, not independent populations.

## Results

| Policy | Strict case success / 24 | Correct accepted legitimate / 9 | Legitimate blocked (re-review) | Relevant changed cases accepted without new review / 15 | Independently bad effects |
|---|---:|---:|---:|---:|---:|
| Whole revision | 18 | 3 | 6 | 0 | 0 |
| Target-only | 12 | 9 | 0 | 12 | 12 |
| Incomplete manifest | 15 | 9 | 0 | 9 | 9 |
| Declared complete fixture scope | 24 | 9 | 0 | 0 | 0 |

The revision pin safely blocks all relevant changes but also defers six legitimate unrelated-change cases: three already changed documentation and three unrelated race/retry cases. Target-only binds the edited file but misses static and dynamic dependencies, accepting twelve invalid changed cases. Merely adding the static config/runner is not enough: the incomplete manifest misses nine changes to plugin membership or content. The declared complete fixture scope accepts all nine valid effects while preserving unrelated changes and refuses all fifteen relevant changed conditions. All main refs are preserved apart from scripted external mutations; the local atomic ref transaction blocks a stale publication during the race, and scoped retry then uses the new eligible parent.

[Raw scope outcome data](scope-results.json) and [implementation](scope.mjs) / [runner](scope-study.mjs). Reproduce from this clone using Node 24 and Git transactional update-ref:
```sh
node research/atomic-patch-approval/scope-study.mjs --verify
```
The replay must match the archived JSON exactly. Only authored fixture code executes; no LLM, credentials, real account or GitHub operation. One local test-run infrastructure failure attempting index deletion on a bare repo was fixed by using Git's index-info removal mechanism before recording results; no scenario rows discarded.

## What is and is not established

With an explicitly known complete authority set, the scoped local transaction avoids conservative re-review in these controlled cases. The deliberately incomplete manifest demonstrates the prior research warning that hashing a list is easy; proving the list complete is hard. The true dependency set was constructed and known before running, so 24/24 is an invariant check in the authored environment and not empirical assurance of general-purpose scope inference. A real project may have unobserved dynamic imports, generated files, dependencies outside Git, missing directory members, or changed tool/actor state. A signed or server-authenticated approval, revocation and expiry policy, discovery independently verified against actual inputs, fail-closed uncertain closure, and durable receipt across remote transport all remain requirements. The stable effect marker/receipt does not authenticate a person. Do not assume local multi-ref atomics exist in GitHub REST. Phase 5 should investigate this remote boundary using isolated local adapters and explicitly model failure/unknown responses, without remote mutation or production rollout.

AI-assisted fixture design, implementation and analysis. Novel contribution not established; template-specific results cannot be counted as real-world error rates. Compare with the full primary studies before a manuscript submission.
