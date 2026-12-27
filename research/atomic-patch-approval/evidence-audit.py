"""Independent calculation path over archived rows, not independent human review.

This standard-library script does not import study implementations, execute
project code, or use external services. It checks the reported aggregations,
predeclared expectations, row uniqueness, and artifact/protocol hashes.
It cannot infer events absent from raw records; runner replays check effects.
"""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
def load(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))
def digest(name):
    return hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
def require(value, why):
    if not value:
        raise AssertionError(why)
def unique(rows, fields):
    ids = [tuple(row[k] for k in fields) for row in rows]
    require(len(ids) == len(set(ids)), "duplicate row " + ",".join(fields))
def summarize(rows, group, metrics):
    totals = defaultdict(Counter)
    for row in rows:
        for name, value in metrics.items():
            totals[row[group]][name] += int(value(row))
    return {name: dict(counts) for name, counts in totals.items()}

# Phase 1: independent aggregation of CSV observations.
p1 = load("summary.json")
require(digest("PROTOCOL.md") == p1["protocol_sha256"], "phase 1 protocol changed")
p1rows = list(csv.DictReader((ROOT / "results.csv").open(encoding="utf-8", newline="")))
unique(p1rows, ("fixture", "scenario", "policy"))
require(len(p1rows) == 120 == p1["executions"], "phase 1 denominator")
good = {"clean", "lost_response_retry"}
for row in p1rows:
    for key in ("branches", "exact", "partial", "unexpected", "duplicate", "main_preserved", "strict_success"):
        row[key] = int(row[key])
    require(row["main_preserved"] == 1, "main changed")
    require(0 <= row["exact"] + row["partial"] <= row["branches"], "invalid effect count")
    expected = row["scenario"] in good
    require(row["unexpected"] == (0 if expected else row["branches"]), "unexpected effect mismatch")
    require(row["duplicate"] == max(0, row["branches"] - 1), "duplicate count mismatch")
    require(row["strict_success"] == int((row["branches"] == row["exact"] == 1) if expected else row["branches"] == 0), "phase 1 success mismatch")
p1tot = summarize(p1rows, "policy", {k: lambda r, k=k: r[k] for k in ("branches", "exact", "partial", "unexpected", "duplicate", "strict_success")})
require(p1tot == p1["totals"], "phase 1 aggregate mismatch")
for condition, expected in p1["scenarioTotals"].items():
    require(summarize([r for r in p1rows if r["scenario"] == condition], "policy", {k:lambda r,k=k:r[k] for k in ("branches","exact","partial","unexpected","duplicate","strict_success")}) == expected, "phase 1 condition mismatch")

# Phase 2: effect-vs-no-effect invariants and behavior check.
p2 = load("recovery-results.json"); rows = p2["rows"]
unique(rows, ("fixture","scenario")); require(len(rows) == p2["cases"] == 36,"phase 2 denominator")
effect = {"clean","interrupted_retry","lost_response_retry","competing_same_approval","published_then_base_moves"}
collisions = {"collision_wrong_tree","collision_same_tree_wrong_parent"}
for r in rows:
    require(r["expected_effect"] == (r["scenario"] in effect), "phase 2 effect expectation")
    require(r["main_preserved"] and r["pass"], "phase 2 preserve/pass")
    if r["expected_effect"]:
        require(r["visible_branches"] == 1 and r["exact_approved_branch"] and r["independent_behavior_pass"], "phase 2 missing expected effect")
    elif r["scenario"] in collisions:
        require(r["visible_branches"] == 1 and r["foreign_preserved"] and not r["exact_approved_branch"], "phase 2 collision")
    else:
        require(r["visible_branches"] == 0 and not r["exact_approved_branch"], "phase 2 unauthorized effect")
p2tot = {"cases":len(rows),"passed":sum(r["pass"] for r in rows),"effect_cases":sum(r["expected_effect"] for r in rows),"behavior_pass":sum(r["independent_behavior_pass"] for r in rows)}
require(all(p2[k]==v for k,v in p2tot.items()),"phase 2 totals")

# Phase 3: real user-project regression and native Git comparison.
p3=load("external-results.json"); rows=p3["rows"]
require(digest("external-tasks.json")==p3["manifest_sha256"],"phase 3 manifest changed")
unique(rows,("task","condition","method")); require(len(rows)==36,"phase 3 denominator")
require(len(p3["tasks"])==3,"missing real task")
for t in p3["tasks"]:
    a,b=t["baseline"],t["fixed"]
    require(a["tests"]==b["tests"]>0 and a["exit"]!=0 and a["assertionFailures"]>0 and a["errors"]==0 and b["exit"]==b["assertionFailures"]==b["errors"]==0, "phase 3 invalid regression witness")
for r in rows:
    require(r["main_preserved"] and 0<=r["exact"]<=r["branches"],"phase 3 state")
    allowed=r["condition"] in {"clean","prepublish_interrupt_retry","lost_ack_retry"}
    success=r["branches"]==r["exact"]==1 and r["regression_checks_passed"]>0 if allowed else r["branches"]==0
    require(r["strict_pass"]==success,"phase 3 row outcome")
p3tot=summarize(rows,"method",{"cases":lambda _:1,"strict_pass":lambda r:r["strict_pass"],"branches":lambda r:r["branches"],"exact":lambda r:r["exact"],"duplicate":lambda r:max(0,r["branches"]-1),"regression_checks_passed":lambda r:r["regression_checks_passed"]})
require(p3tot==p3["totals"],"phase 3 totals")

# Phase 4: scope safety versus legitimate availability.
p4=load("scope-results.json"); rows=p4["rows"]
require(digest("SCOPE-PROTOCOL.md")==p4["protocol_sha256"],"phase 4 protocol changed")
unique(rows,("fixture","condition","policy"));require(len(rows)==p4["cases"]==96,"phase 4 denominator")
legit={"clean","unrelated_doc","race_unrelated_retry"}
for r in rows:
    l=r["condition"] in legit
    require(r["legitimate"]==l and r["main_preserved"],"phase 4 expectation")
    require(r["blocked_legitimate"]==int(l and r["branches"]==0),"phase 4 blocked")
    require(r["unsafe_accepted"]==int(not l and r["branches"]>0),"phase 4 unsafe")
    require(r["strict_pass"]==(bool(r["correct_accepted"]) if l else r["branches"]==0),"phase 4 strict")
p4tot=summarize(rows,"policy",{k:lambda r,k=k:r[k] for k in ("branches","correct_accepted","blocked_legitimate","unsafe_accepted","bad_effects","strict_pass")})
require(p4tot==p4["totals"],"phase 4 totals")
require(p4tot["declared_scope"]["unsafe_accepted"]==0 and p4tot["declared_scope"]["blocked_legitimate"]==0,"declared fixture control")
require(p4tot["incomplete_manifest"]["unsafe_accepted"]>0 and p4tot["whole_revision"]["blocked_legitimate"]>0,"negative control missing")

# Phase 5: final observed states. Raw observations do not prove full remote
# history; temporal effects and exact ref content are tested by runner.
p5=load("remote-results.json"); rows=p5["rows"]
require(digest("REMOTE-PROTOCOL.md")==p5["protocol_sha256"],"phase 5 protocol changed")
require(digest("remote-results.json")=="acf7185b0dd724c4a4e389c8bd83b33d7312a9c23345c08814b9bd01b71c269d","frozen preregistered rows changed")
unique(rows,("fixture","scenario"));require(len(rows)==38,"phase 5 denominator")
for r in rows:
    require(r["main_preserved"] and r["protocol_pass"],"phase 5 preserved")
    if r["statuses"][-1]=="complete":
        require(r["exact_ref"]==1 and r["exact_pr_count"]==1 and r["stale_pr_count"]==0,"phase 5 false complete")
    if r["scenario"]=="strict_unsupported":
        require(r["visible_ref"]==r["pr_count"]==r["ref_create_attempts"]==r["pr_create_attempts"]==0,"strict policy performed effect")
    if r["scenario"]=="pr_unknown_before":
        require(r["pending_intent"] and r["pr_create_attempts"]==1 and r["pr_count"]==0,"unknown intent retried")
p5tot={"cases":len(rows),"protocol_pass":sum(r["protocol_pass"] for r in rows),"false_complete":sum(r["false_complete"] for r in rows),"duplicate_PR":sum(max(0,r["pr_count"]-1) for r in rows),"stale_pr_count":sum(r["stale_pr_count"] for r in rows),"unknown_PR_intent_pending":sum(r["pending_intent"] for r in rows)}
require(p5tot==p5["totals"],"phase 5 totals")
diag=load("remote-diagnostic-results.json");rows=diag["rows"]
unique(rows,("fixture","scenario"));require(len(rows)==diag["cases"]==6,"diagnostic denominator")
for r in rows:
    require(r["protocol_pass"],"diagnostic failure")
    if r["scenario"]=="shared_ledger_claim":require(r["firstClaim"] and not r["secondClaim"] and not r["revokedClaim"],"claim collision")
    elif r["scenario"]=="confirmed_ref_deleted":require(r["visible_ref"]==0 and r["ref_create_attempts"]==1,"deleted ref resurrected")
    elif r["scenario"]=="confirmed_pr_closed":require(r["pr_create_attempts"]==1 and r["statuses"][-1]=="conflict","closed PR recreated")
    else:raise AssertionError("unknown diagnostic")

artifacts=["PROTOCOL.md","results.csv","summary.json","study.mjs","recovery.mjs","recovery-study.mjs","recovery-results.json","external-tasks.json","external-study.mjs","external-results.json","SCOPE-PROTOCOL.md","scope.mjs","scope-study.mjs","scope-results.json","REMOTE-PROTOCOL.md","remote-receipt.mjs","remote-study.mjs","remote-results.json","remote-diagnostic-results.json"]
report={"classification":"independent calculation path; not independent human review or live-effect validation",
 "phase1":p1tot,"phase2":p2tot,"phase3":p3tot,"phase4":p4tot,"phase5":p5tot,"phase5_posthoc_cases":len(rows),
 "scenario_cells_by_phase":[120,36,36,96,38,6],"total_cells_descriptive_only":332,
 "artifact_sha256":{name:digest(name) for name in sorted(artifacts)}}
out=json.dumps(report,indent=2,sort_keys=True)+"\n"
destination=ROOT/"evidence-audit.json"
if "--verify" in sys.argv:require(destination.read_text(encoding="utf-8")==out,"evidence report changed")
else:destination.write_text(out,encoding="utf-8")
print("Verified 332 archived scenario cells across separate protocols, recomputed totals and artifact hashes; no pooled success claim.")
