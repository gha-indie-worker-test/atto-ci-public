"""Active SMT mutations: each must falsify its specified inductive obligation."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "formal/ContinuationTwoPoolStopComposition.smt2"
CONTROLS = [
    ("partial_capacity", "(<= (+ used1 cost1) cap1)", "true", 2),
    ("peer_mutation", "(= (b s) (b t))", "true", 3),
    ("quarantine_refund", "(ite (held n) cost 0)",
     "(ite (and (held n) (distinct (phase n) 5)) cost 0)", 5),
    ("rank_only_ready", "(not (held l))", "(or (not (held l)) (= (phase l) 5))", 9),
    ("reopen", "(and (not (ordinary l)) (= n (local (phase l) true (sealed l))))",
     "(and (sealed l) (= n (local (phase l) false false)))", 7),
    ("early_refund", "(and (= (phase l) 3) (= n (local 4 (ordinary l) (sealed l))))",
     "(and (or (= (phase l) 2) (= (phase l) 3)) (= n (local 4 (ordinary l) (sealed l))))", 6),
    ("quarantine_escape", "(and (= (phase l) 3) (= n (local 4 (ordinary l) (sealed l))))",
     "(and (or (= (phase l) 3) (= (phase l) 5)) (= n (local 4 (ordinary l) (sealed l))))", 4),
    ("zero_vector", "(> (+ a0 a1) 0)", "true", 10),
]

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def solve(source):
    result = subprocess.run(["z3", "-in", "-smt2"], input=source, text=True,
                            capture_output=True, timeout=60, check=True)
    rows = result.stdout.splitlines()
    require(not result.stderr and len(rows) == 16 and all(x in ("sat", "unsat") for x in rows),
            f"invalid solver transcript: {result.stdout}\n{result.stderr}")
    return rows

def main():
    source = SOURCE.read_text(encoding="utf-8")
    baseline = solve(source)
    require(baseline == ["unsat"]*10+["sat"]*6, "baseline mismatch")
    for name, old, new, query in CONTROLS:
        require(source.count(old) == 1, f"ambiguous mutation anchor: {name}")
        actual = solve(source.replace(old, new, 1))
        require(actual[query-1] == "sat" and baseline[query-1] == "unsat",
                f"mutant survived: {name} at obligation {query}: {actual}")
        print(f"COMPOSITION_MUTANT_REJECTED {name} obligation={query}")
    print("COMPOSITION_MUTATIONS_PASS mutants=8")

if __name__ == "__main__":
    main()
