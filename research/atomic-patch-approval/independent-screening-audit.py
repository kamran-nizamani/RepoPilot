"""Verify frozen case ordering and descriptive metadata screening; no upstream code runs."""
import collections
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent

def verify():
    order = json.loads((ROOT / "independent-corpus-order.json").read_text())
    screen = json.loads((ROOT / "independent-screening.json").read_text())
    ids = order["ordered_case_ids"]
    assert len(ids) == len(set(ids)) == order["case_count"] == 501
    assert len({case.split("/")[0] for case in ids}) == order["project_count"] == 17
    def key(case):
        return (hashlib.sha256(("atomic-patch-external-v1:" + case).encode()).hexdigest(), case)
    assert ids == sorted(ids, key=key)
    digest = hashlib.sha256(("\n".join(ids) + "\n").encode()).hexdigest()
    assert digest == order["ordered_case_ids_sha256"] == screen["order_sha256"]
    assert order["revision"] == screen["revision"]
    rows = screen["rows"]
    assert len(rows) == screen["screened_prefix_count"] == 60
    assert [r["case"] for r in rows] == ids[:60]
    assert [r["rank"] for r in rows] == list(range(1, 61))
    counts = dict(collections.Counter(row["status"] for row in rows))
    assert counts == screen["counts"]
    assert counts == {"excluded_fewer_than_two_ordinary_source_files":45,
                      "blocked_exact_pair":5,
                      "blocked_isolated_regression_not_run":10}
    for row in rows:
        c = row["upstream_comparison"]["compare"]
        if row["status"] == "blocked_isolated_regression_not_run":
            assert c["base"] and c["head"] and c["status"] == "ahead"
            assert len(row["license_at_both_revisions"]) == 2
            assert all(x.get("blob_sha") for x in row["license_at_both_revisions"])
        elif row["status"] == "blocked_exact_pair":
            assert not c.get("base") and row["upstream_comparison"]["error"]
    assert screen["qualified"] == 0 and not screen["isolated_runtime"]["untrusted_code_executed"]
    print("Verified 501 ordered IDs, 60 screening rows, 45 exclusions, 5 unresolved pairs, 10 runtime-blocked prospects, 0 qualified tasks.")
if __name__ == "__main__":
    verify()
