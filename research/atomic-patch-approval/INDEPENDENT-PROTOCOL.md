# Independent external-validation protocol (planned, no outcome data)

Frozen candidate sampling rule, 27 December 2026. This is an extension to the initial pilot only; do not change prior artifacts. The aim is to assess external maintenance tasks, not the population accuracy of an AI model. The study is supervised offline; no hosted service calls, production mutation, private code, credential use, or paid inference. This protocol does not establish novelty.

## Candidate corpus and deterministic selection

Use [BugsInPyPP at bbb7d38a99446af8471ae205db4aecb4a1e2bdb4](https://github.com/UNIST-LOFT/BugsInPyPP/tree/bbb7d38a99446af8471ae205db4aecb4a1e2bdb4), an independently authored extension of [BugsInPy at 11c5f1eea954a42132cfd06bf257766a7963e0fd](https://github.com/soarsmu/BugsInPy/tree/11c5f1eea954a42132cfd06bf257766a7963e0fd). These are pinned corpus revisions, **not** yet a verified runnable sample or license determination. Do not import or execute benchmark scripts blindly. Record each case's upstream source URL, commit pair, metadata path, license at each relevant revision, regression commands, and all selection/exclusion reasons. Only benign regression fixes authored outside the researcher's prior repositories are eligible.

Determine the complete set of metadata case IDs from the first pinned corpus. Sort canonical `project/bug-id` by SHA-256 of the UTF-8 string `atomic-patch-external-v1:<project>/<bug-id>` in ascending hexadecimal order (tie-break by case ID). Freeze the list and digest before screening. Screen in order; at most two eligible cases from any project, maximum six cases across at least three projects. Stop at six eligible or after 60 screened candidates, whichever comes first; if fewer than three projects qualify, report a feasibility failure and do not present results as external coverage. The original corpus is context only, not a fallback sample selected after seeing results. Do not replace an eligible task because the candidate controller performs poorly.

A task qualifies only if:

- Public upstream exact bug/fix commit pair and expected source tree can be verified, with license permitting local experiment and no source redistribution.
- The known fix changes at least two ordinary source files, not merely documentation, tests, lock files, generated artifacts or dependency-only updates. Record all changed paths; exclude unsafe path modes and submodules.
- A specific regression can be shown to fail for the expected behavior on the bug version and pass on the fix version, with equivalent environment and trusted test oracle; infrastructure failures are not regressions.
- A manually reviewed test path can be executed in an isolated disposable environment without secrets, network, or privileged execution. Pin dependency versions and actual toolchain. Nothing from an untrusted benchmark hook is run automatically.
- The task is ordinary benign software behavior, not an offensive security or exploit fix. No third-party private content or unlicensed redistribution is needed.

Publish a selection manifest, including exclusions, before running any fault-injection experiment. If licensing, dependencies or source access prevent a regression run, record a blocked qualification; do not invent evidence.

## Comparators and matching

Both comparators receive the same exact reviewed base, target tree, stable experimental identity, allowed paths, and scripted fault schedule. Use disposable bare Git targets and actual detached local trees. Compare:

1. A strong native Git control: stage the known exact fix off-ref using native Git; compute parent/tree, atomically verify the expected base and create a stable create-only review ref, and on retry look up that same ref and verify exact parent/tree rather than use a fresh branch.
2. Approval-bound controller: immutable trusted fixture approval, explicit payload/scope validation, atomic publication, and persistent receipt/reconciliation. Give it the same Git capabilities and base/patch information as the native control. Separate intended review identity and actual ref outcome. Any receipt advantage must be observed, not assumed.

Keep a permissive fresh-branch retry baseline from Phase 3 as historical context only; do not claim superiority over native Git from that comparison. If both strong methods satisfy the same observable invariant, report the null result. The GraphQL ref-transaction interface and Gerrit review model are documentation/prior-art comparisons, not tested implementations in this protocol.

Test each eligible task under the same preregistered conditions: clean, denial, altered input, base change before publication, failure before publication, response loss after publication with retry, ref collision, and deletion of a previously verified ref before retry. For deletion, preserve the user's deletion and do not re-create a previously observed artifact; both methods may persist enough state to distinguish prior observation. Define the expected result independently before execution. Report strict outcomes by condition, exact branches, partial effects, duplicate artifacts, false claims of completion, unnecessary review requirements, and ambiguous recovery separately. Verify observed refs, parents, trees and regression behavior. Record both raw per-case and per-method results with corpus digests, environment and commands. Do not pool with the previous 332 cells, calculate population-level guarantees from these small repeated task conditions, or claim independence of researchers.

## Gate

Before executing, audit the sample, environment and test definitions. If the strong comparator and candidate cannot be matched without a new assumption, record that limitation and revise this protocol explicitly before outcomes are observed. Independent human review and actual hosted-service behavior remain untested. Phase 7 remains gated on the evidence, author review, appropriate disclosure and separate release approval.
