# Independent sample feasibility: metadata screening (27 December 2026)

This is a prespecified screening pass under the [independent protocol](INDEPENDENT-PROTOCOL.md), not independent experimental evidence or model results.

## Procedure

Read the tree of the pinned [BugsInPyPP corpus](https://github.com/UNIST-LOFT/BugsInPyPP/tree/bbb7d38a99446af8471ae205db4aecb4a1e2bdb4) without checking out or executing any benchmark scripts. Identify each `projects/<project>/bugs/<bug-id>/bug.info` path and freeze all 501 unique IDs across 17 projects in the specified SHA-256 order, before metadata screening. The newline-delimited ordered ID digest is `1b4d604aea903d1cb8ecd28ad4b8ef42da25f7bc6048243806c5a262f792a152`. The full [order](independent-corpus-order.json) and [screening ledger](independent-screening.json) are separate from earlier experimental archives. Read metadata only, and verify upstream comparisons for all 60 candidates in the ordered prefix (FastAPI repository's canonical name resolved). Use observed full upstream changed paths instead of the benchmark patch header alone, since benchmark patches can omit source changes. A few upstream commit pairs span multiple commits; the full range still has to satisfy the source-path criterion. Pinned license notices at both revisions were retrieved for the ten remaining potential multi-source tasks. No upstream source, patches or test scripts are redistributed.

## Outcomes

| Screening result | Count |
|---|---:|
| Fewer than two ordinary implementation files (test configuration does not count) | 45 |
| Exact upstream pair unavailable (comparison 404; no substituted base) | 5 |
| Potential multi-source candidates with license notices, but isolated regression not yet run | 10 |
| Fully qualified tasks | 0 |

The ten runtime-blocked candidates, in frozen order, are spaCy 8; pandas 153, 93 and 53; youtube-dl 16; Keras 20; youtube-dl 32; Keras 19; Tornado 6; pandas 51. These are **not** a final chosen sample, and the two-per-project cap applies only to qualified tasks. Some titles and source paths may still require benign-use and license review. No tests of media downloads, external connections or credentials were performed. Actual test failures/passes are completely unknown.

The corpus records old Python environments; the available Python runtime is 3.12.16 and the attempt to initialize an isolated, network-disabled bubblewrap sandbox failed with a loopback NETLINK_ROUTE permission error. Docker and Conda were not present in this environment. Therefore no untrusted test, installation script or candidate code was executed. Do not count this as a successful regression check and do not substitute an environment without equivalent isolated bug/fix execution. The independent protocol's six-task/three-project goal is **not met**. At the prescribed 60-candidate cap, this is a qualification feasibility failure; the ten and five blocked candidates can be revisited in order if the underlying blocker is resolved, but no additional cases may be silently substituted. Freeze a qualified sample before any fault injections; if none qualify, report that limitation rather than claiming external validity.

## Reproduction

Run `python3 independent-screening-audit.py` in this directory to check the frozen ID ordering, exact screened prefix, count consistency and zero qualification claim. This verifies metadata accounting, not upstream regression behavior or independent researcher replication. GitHub links can be formed from the ledger's upstream repository and pinned base/fix OIDs; license blob SHAs are recorded. The documents are AI-assisted. No new experiment, publication, remote mutation or paid inference was conducted.
