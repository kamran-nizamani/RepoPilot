# Phase 3: pinned maintenance patches and native Git comparison

**Exploratory external-validity extension — 27 December 2026.** The initial phases use authored code. This extension uses actual earlier multi-file maintenance commits from three separate user-owned projects. The commits predate this study and fix different project-level bugs, but these are a convenience sample of AI-assisted work by the same operator, not independent human authors or a representative held-out test set. The study does not exclude future independent validation.

## Frozen selection and reproducibility

[Task manifest](external-tasks.json), SHA-256 `9e894957ccbcd9da000ac3caa410220b5ba024abaeffe3bbf619372e421fb35f`. Each chosen change modifies existing source and test files (and related documentation); none creates files. Baseline and fixed trees are independently read from pinned Git revisions, not re-created or rewritten. New regression test files are overlaid on the baseline only for the failing-case check. The exact fix tree must pass the same selected tests.

| Project | Maintenance regression | Actual baseline | Pinned fixed state |
|---|---|---|---|
| [SQL Schema Drift Gate](https://github.com/kamran-nizamani/sql-schema-drift-gate/commit/b72beb2690740535280713f1a755b0c534b36038) | Avoid leaking row/error/path details in summary | 2 tests, 3 failing assertions/subtests, no errors | 2/2 pass |
| [PDF Table Regression Gate](https://github.com/kamran-nizamani/pdf-table-regression-gate/commit/c9fb208d1e298d758a52fb110e639db79968aef7) | Distinguish compatibility glyphs in label identity | 1 test, 4 failing assertions/subtests, no errors | 1/1 pass |
| [Aether AI Engineer](https://github.com/kamran-nizamani/aether-ai-engineer/commit/e31ccaf818be6f477ceb6ebf81dac9a84b286fe4) | Validate the cited AST symbol identity | 1 test, 4 failing assertions/subtests, no errors | 1/1 pass |

These are selected test functions rather than complete project suites. PDF's additional integration test file is part of the full approved patch tree, but its ReportLab-backed test is not run in this protocol. SQL and PDF do not have a LICENSE file at the selected revisions; Aether has Apache-2.0. Project source is not redistributed. Use the user's authorized local checkouts; public accessibility alone does not grant redistribution rights.

## Intervention and comparator

36 executions: three tasks × six conditions × two policies. Both policies stage the complete fix from its exact reviewed base and publish via a local Git reference transaction that verifies main and creates the ref. Comparator uses actual detached Git cherry-pick and a fresh attempt-specific branch, whereas approval-bound prototype uses the stable approval ID and verifies the expected deterministic commit on retry. This is a stronger baseline than sequential per-file commits; it isolates **receipt/idempotency**, not a claim that native Git cannot commit atomically.

Conditions: clean, deny, interruption before publication then retry, lost response after success then retry, main already changed, main changes immediately before publication. Branch expected effects are read back and scored against the real fixed tree and exact parent. Any successful branch is materialized in a private temporary directory and must pass the selected regression tests. All primary/main changes are scripted interventions only. Python tests use sanitized environments and Python-level IPv4/IPv6 socket blocking; this is not an OS-level sandbox and the runner is for the explicitly reviewed user-owned code only. No real provider calls or GitHub writes.

## Results

| Method | Strict successes | Exact published branches | Duplicate branches after lost acknowledgement | Selected regression function passes |
|---|---:|---:|---:|---:|
| Native cherry-pick, unique ref each attempt | 15/18 | 12 | 3 | 16 |
| Approval-bound atomic recovery | 18/18 | 9 | 0 | 12 |

Both methods published only complete, correct reviewed trees in successful operations. Both blocked all denied, stale-before and race-before-publication cases, and both recovered from failure before publication. The difference occurs only in the lost-success-response case: native fresh-attempt branches yielded two valid copies each on the three tasks, while the stable verified receipt recovered the single existing branch. The larger regression-pass count for the native baseline simply reflects duplicate branches; it is not better quality. All main refs were preserved apart from the planned external fixture mutations. Four selected regression functions across three projects distinguish the base from the already-known fix.

[Raw rows, source hashes and test results](external-results.json). Exact replay compares all results byte for byte. GitHub CI continues to replay phases 1 and 2; it deliberately does **not** fetch or execute these other user project repos. Phase 3 is independently replayable on authorized local full-history clones with Node 24, Git transactional update-ref and Python 3.12 (the checked environment). The script validates the expected remote and exact commit-parent pair, does not mutate source clones, and has no network download path.

```sh
# LOCAL_PROJECTS must contain full-history clones named according to external-tasks.json:
# sql-drift, pdf-table-gate, aether-ai-engineer
node research/atomic-patch-approval/external-study.mjs --sources "$LOCAL_PROJECTS" --verify
```

## Interpretation and next step

The experiment extends the pilot from synthetic format-equivalent files to actual prior bug fixes; it supports a **narrow idempotent receipt requirement** under these deliberately constructed conditions, not any generic improvement over a properly idempotent Git implementation. All approaches compare fixed intended edits, not model-generated repairs. The tasks share developer provenance and are not statistically independent evidence for a deployment-wide failure rate. An independently selected corpus, different implementations and a broader behavior oracle remain necessary. Phase 4 should isolate verified authority-set scope and unrelated changes, measuring avoided re-review alongside false acceptance. Prior authority-set research already motivates this and must be credited. No live auth, remote publication, PR recovery, human approval or publication submission was tested. AI-assisted study design and implementation.
