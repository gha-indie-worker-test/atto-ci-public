#!/usr/bin/env python3
"""Bounded symbolic refinement of a 16-gate i64 conditional-return tail.

Inputs are arbitrary i64 operands, selector decisions and faults. The source
oracle independently selects the lowest terminal index. The lowered model
walks the gates in reverse (nested lazy branches), retaining an evaluation
trace. This is a model of the lowering shape, not a proof of compiler code.
"""
import subprocess

N = 16
lines = ["(set-logic QF_BV)"]
def add(s):
    lines.append(s)
def define(name, sort, term):
    add(f"(define-fun {name} () {sort} {term})")
def bv(x, width):
    return f"(_ bv{x} {width})"
def query(name, assertion):
    add(f'(echo "{name}")')
    add(f"(push) (assert {assertion}) (check-sat) (pop)")
for i in range(N):
    add(f"(declare-const v{i} (_ BitVec 64))")
    add(f"(declare-const fault{i} Bool)")
    add(f"(declare-const explicit{i} Bool)")
    add(f"(declare-const selector{i} (_ BitVec 64))")
    define(f"ok{i}", "Bool", f"(ite explicit{i} (= v{i} selector{i}) (distinct v{i} {bv(0,64)}))")
    define(f"stop{i}", "Bool", f"(or fault{i} ok{i})")
add("(declare-const fallback (_ BitVec 64))")
add("(declare-const fallback_fault Bool)")
# Lowest-index source oracle; no nested branch recurrence.
for i in range(N+1):
    before = "true" if i == 0 else "(and " + " ".join(f"(not stop{j})" for j in range(i)) + ")"
    define(f"reach{i}", "Bool", before)
    define(f"terminal{i}", "Bool", before if i == N else f"(and {before} stop{i})")
def disjunction(terms):
    return "(or " + " ".join(terms) + ")"
def bit_or(terms):
    acc = terms[0]
    for term in terms[1:]:
        acc = f"(bvor {acc} {term})"
    return acc
define("oracle_trace", "(_ BitVec 17)", bit_or([f"(ite reach{i} {bv(1<<i,17)} {bv(0,17)})" for i in range(N+1)]))
define("oracle_fault", "Bool", disjunction([f"(and terminal{i} fault{i})" for i in range(N)] + [f"(and terminal{N} fallback_fault)"]))
define("oracle_value", "(_ BitVec 64)", bit_or([f"(ite (and terminal{i} (not fault{i})) v{i} {bv(0,64)})" for i in range(N)] + [f"(ite (and terminal{N} (not fallback_fault)) fallback {bv(0,64)})"]))
define(f"trace{N}", "(_ BitVec 17)", bv(1<<N,17))
define(f"err{N}", "Bool", "fallback_fault")
define(f"out{N}", "(_ BitVec 64)", f"(ite fallback_fault {bv(0,64)} fallback)")
for i in reversed(range(N)):
    define(f"trace{i}", "(_ BitVec 17)", f"(bvor {bv(1<<i,17)} (ite stop{i} {bv(0,17)} trace{i+1}))")
    define(f"err{i}", "Bool", f"(ite fault{i} true (ite ok{i} false err{i+1}))")
    define(f"out{i}", "(_ BitVec 64)", f"(ite fault{i} {bv(0,64)} (ite ok{i} v{i} out{i+1}))")
query("trace-refinement", "(distinct trace0 oracle_trace)")
query("fault-refinement", "(distinct err0 oracle_fault)")
query("value-refinement", "(distinct out0 oracle_value)")
query("terminal-partition", "(not " + disjunction([f"terminal{i}" for i in range(N+1)]) + ")")
query("no-two-terminal-indices", disjunction([f"(and terminal{i} terminal{j})" for i in range(N+1) for j in range(i+1,N+1)]))
query("zero-explicit-approval", f"(and explicit0 (= v0 {bv(0,64)}) (= selector0 {bv(0,64)}) (not fault0) (or err0 (distinct out0 {bv(0,64)}) (distinct trace0 {bv(1,17)})))")
query("fault-before-approval", f"(and fault0 ok0 (or (not err0) (distinct trace0 {bv(1,17)})))")
# Satisfiable witnesses expose the difference from eagerly evaluating all tails,
# swallowing faults, or treating explicit zero as false.
query("eager-tail-mutant", f"(and ok0 (not fault0) fault1 (not err0) (distinct trace0 {bv((1<<(N+1))-1,17)}))")
query("fault-swallow-mutant", "(and fault0 ok0 err0)")
query("zero-truthiness-mutant", f"(and explicit0 (= selector0 {bv(0,64)}) (= v0 {bv(0,64)}) (not fault0) ok0 (not err0))")
names = ["trace-refinement","fault-refinement","value-refinement","terminal-partition","no-two-terminal-indices","zero-explicit-approval","fault-before-approval","eager-tail-mutant","fault-swallow-mutant","zero-truthiness-mutant"]
expected = [item for i,name in enumerate(names) for item in (name,"unsat" if i<7 else "sat")]
run = subprocess.run(["z3","-in","-smt2"],input="\n".join(lines)+"\n",text=True,capture_output=True,check=True,timeout=60)
if run.stderr.strip() or run.stdout.splitlines()!=expected:
    raise SystemExit(f"Unexpected solver result: {run.stdout!r} {run.stderr!r}")
print(run.stdout,end="")
print("PASS 7 counterexample queries, 3 mutation witnesses; 16 gates; model only")
