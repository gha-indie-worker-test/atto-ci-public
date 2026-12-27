#!/usr/bin/env python3
"""Finite transition product for normal and ordinary-throw match completion.
Independent trace oracle: lexical registration lists, not compiler lowering.
Not a compiler refinement, unbounded theorem, cancellation or fatal proof.
"""
from itertools import product
from dataclasses import dataclass

@dataclass(frozen=True)
class State:
    frames: tuple
    pending: tuple | None = None  # kind, payload, original target
    trace: tuple = ()
    delivered: tuple = ()

def step(s, event, mutant=""):
    op, value = event
    fs, p, trace, delivered = s.frames, s.pending, s.trace, s.delivered
    if op == "enter" and p is None and len(fs) < 3:
        return State(fs + ((),), p, trace, delivered)
    if op == "register" and p is None and fs and len(fs[-1]) < 3:
        return State(fs[:-1] + (fs[-1] + (value,),), p, trace, delivered)
    if op in ("return", "throw") and fs and p is None:
        return State(fs, (op, value, len(fs)), trace, delivered)
    if op == "cleanup" and p is not None and fs and fs[-1]:
        i = 0 if mutant == "fifo" else -1
        label = fs[-1][i]
        remaining = fs[-1][1:] if i == 0 else fs[-1][:-1]
        if mutant == "duplicate": remaining = fs[-1]
        if mutant == "overwrite": p = (p[0], label, p[2])
        return State(fs[:-1] + (remaining,), p, trace + ((len(fs), label),), delivered)
    if op == "join" and p is not None and fs and (not fs[-1] or mutant == "early_join"):
        kind, result, target = p
        if kind == "return" or mutant == "throw_as_return":
            return State(fs[:-1], None, trace, delivered + ((kind, result, target),))
        if len(fs) == 1:
            return State((), None, trace, delivered + ((kind, result, target),))
        return State(fs[:-1], p, trace, delivered)
    return s

# Script histories deliberately exercise all registration orders, unentered
# inner branches, partial registration followed by throw, and a normal inner
# join followed by outer registration. Derive the oracle from source-level
# registration lists, independent of step() or its pending representation.
histories = transitions = 0
mutants = ("fifo", "duplicate", "overwrite", "early_join", "throw_as_return")
killed = set()
def verify(outer, inner, after, kind, mutant=""):
    global transitions
    s = State(())
    def emit(op, value=0):
        nonlocal s
        s = step(s, (op,value), mutant)
    emit("enter")
    for x in outer: emit("register",x)
    emit("enter")
    for x in inner: emit("register",x)
    emit(kind,42)
    # Denied registrations, entries and second returns must be stuttering.
    before = s
    emit("register",99); emit("enter"); emit("return",99)
    assert s == before
    if inner:
        before=s
        emit("join")
        assert s == before, "join before cleanup"
    for _ in inner:
        emit("cleanup")
        transitions += not mutant
    before=s
    emit("cleanup")
    assert s == before, "cleanup repeated"
    emit("join")
    want_inner = tuple((2,x) for x in reversed(inner))
    assert s.trace == want_inner, "inner cleanup order"
    if kind == "return":
        assert s.pending is None and s.delivered == (("return",42,2),)
        for x in after: emit("register",x)
        emit("return",7)
        expected_outer = outer+after
        final_delivered=(("return",42,2),("return",7,1))
    else:
        assert s.pending == ("throw",42,2) and not s.delivered
        # Registration following the throwing expression is never reached.
        before=s
        for x in after: emit("register",x)
        assert s == before
        expected_outer=outer
        final_delivered=(("throw",42,2),)
    for _ in expected_outer:
        emit("cleanup")
        transitions += not mutant
    emit("join")
    assert s.frames == () and s.pending is None
    assert s.trace == want_inner + tuple((1,x) for x in reversed(expected_outer))
    assert s.delivered == final_delivered, "wrong result/target/channel"

# Exhaustive Cartesian product of bounded literal sequences (0..3 per arm).
seqs=[p for n in range(4) for p in product((1,2), repeat=n)]
for outer, inner, after, kind in product(seqs,seqs,seqs,("return","throw")):
    if len(outer)+len(after)>3: continue
    verify(outer,inner,after,kind)
    histories+=1
    for mutant in mutants:
        if mutant in killed: continue
        try: verify(outer,inner,after,kind,mutant)
        except AssertionError: killed.add(mutant)
assert histories == 1470, histories
assert killed == set(mutants), killed
print("MATCH_CLEANUP_PRODUCT_PASS", "histories="+str(histories), "cleanup_transitions="+str(transitions), "mutants="+str(len(killed)))
