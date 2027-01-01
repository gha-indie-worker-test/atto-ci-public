#!/usr/bin/env python3
"""Exact transcript and real source mutations for the abstract Option/trap model.
This is not a compiler, CIL, or concurrency refinement theorem.
"""
import pathlib
import re
import subprocess
import sys

model = pathlib.Path(sys.argv[1])
source = model.read_text(encoding="utf-8")
labels = re.findall(r'^\(echo "([^"]+)"\)$', source, re.MULTILINE)
expected = ["unsat"] * 7 + ["sat"] * 4
if len(labels) != len(expected) or len(set(labels)) != len(labels):
    raise SystemExit("incorrect proof inventory")
def execute(text):
    result = subprocess.run(["z3", "-in", "-T:30"], input=text, text=True,
                            capture_output=True, timeout=40, check=True)
    if result.stderr:
        raise RuntimeError(result.stderr)
    lines = result.stdout.splitlines()
    if len(lines) != 2 * len(labels):
        raise RuntimeError("wrong transcript length")
    if lines[::2] != labels or any(x not in {"sat", "unsat"} for x in lines[1::2]):
        raise RuntimeError("malformed proof transcript")
    return lines[1::2]
if execute(source) != expected:
    raise RuntimeError("unexpected original results")
mutants = [
    ("wrap_instead_of_trap", "(define-fun trap-wrap () (_ BitVec 3) (ite (= shape (_ bv1 3)) (_ bv2 3) wrap))",
     "(define-fun trap-wrap () (_ BitVec 3) wrap)", 0),
    ("lose_some_payload", "(ite (or direct-error direct-terminal) (_ bv0 64) payload)",
     "(_ bv0 64)", 2),
    ("wrong_absence_identity", "(not present)) absent-id (_ bv0 64)", "(not present)) err-id (_ bv0 64)", 3),
    ("wrong_throw_identity", "(ite (= effect (_ bv1 3)) err-id", "(ite (= effect (_ bv1 3)) absent-id", 4),
    ("swallow_terminal", "(define-fun direct-terminal () Bool (bvuge effect (_ bv4 3)))",
     "(define-fun direct-terminal () Bool false)", 5),
    ("reverse_status_projection", "(ite wants-ok present (not present))", "(ite wants-ok (not present) present)", 6),
]
for name, before, after, index in mutants:
    if source.count(before) != 1:
        raise RuntimeError("mutation target not unique: " + name)
    modified = source.replace(before, after)
    if execute(modified)[index] != "sat":
        raise RuntimeError("mutation survived: " + name)
    print("TRAP_OPTION_MUTANT_DETECTED", name)
print("TRAP_OPTION_ABSTRACT_PASS obligations=7 controls=4 mutations=6")
