"""Finite-state safety model for fencing and atomic request deduplication.

This intentionally does NOT model Raft, disk persistence, network timing,
cryptographic authentication, leases, membership changes, or linearizability.
It is a small regression model for two local storage invariants only.
"""
from dataclasses import dataclass
from itertools import product
from typing import Tuple

# A deduplication key includes tenant, cluster, namespace, actor, incarnation and ID.
Key = Tuple[int, int, int, int, int, int]
Record = Tuple[Key, int, int]  # (request key, payload digest, accepted epoch)

@dataclass(frozen=True)
class State:
    epoch: int
    log: Tuple[Record, ...] = ()

@dataclass(frozen=True)
class Action:
    kind: str
    token: int = 0
    key: Key = (0, 0, 0, 0, 0, 0)
    digest: int = 0


def transition(state: State, action: Action, *, fence=True, dedupe=True, scope_bug=False):
    if action.kind == "elect":
        # Abstract compare-and-swap election; not an implementation of consensus.
        if action.token == state.epoch:
            return State(state.epoch + 1, state.log), "elected"
        return state, "stale-election"

    if action.kind != "write":
        raise ValueError(f"unknown action: {action.kind}")

    if fence and action.token != state.epoch:
        return state, "stale-owner"

    if scope_bug:
        # Deliberately defective control: indexes deduplication by request ID only.
        existing = [r for r in state.log if r[0][-1] == action.key[-1]]
    else:
        existing = [r for r in state.log if r[0] == action.key]
    if existing and dedupe:
        if existing[0][1] == action.digest:
            return state, "duplicate"
        return state, "id-collision"

    record = (action.key, action.digest, action.token)
    return State(state.epoch, state.log + (record,)), "committed"


def assert_invariants(before: State, after: State, action: Action, result: str):
    assert after.epoch >= before.epoch, "epoch regressed"
    keys = [r[0] for r in after.log]
    assert len(keys) == len(set(keys)), "same scoped request key committed more than once"
    assert all(1 <= r[2] <= after.epoch for r in after.log), "invalid commit epoch"
    if action.kind == "write" and action.token != before.epoch:
        assert result != "committed", "stale owner committed a write"
    if action.kind == "write" and result in ("duplicate", "id-collision", "stale-owner"):
        assert after == before, "rejected/retried request mutated state"


def explore(*, fence=True, dedupe=True, depth=5):
    initial = State(epoch=1)
    keys = [
        (tenant, cluster, namespace, actor, incarnation, request)
        for tenant, cluster, namespace, actor, incarnation, request
        in product(range(2), repeat=6)
    ]
    # Exercise a same-scope retry plus same command ID across each identity
    # boundary (tenant, cluster, namespace, actor, incarnation).
    scoped_keys = [keys[i] for i in (0, 1, 2, 4, 8, 16, 32)]
    actions = [Action("elect", token=t) for t in range(1, 4)]
    actions += [Action("write", token=t, key=k, digest=d)
                for t, k, d in product(range(1, 4), scoped_keys, range(2))]

    states = {initial}
    frontier = {initial}
    checks = 0
    for _ in range(depth):
        next_frontier = set()
        for state in frontier:
            for action in actions:
                after, result = transition(state, action, fence=fence, dedupe=dedupe)
                assert_invariants(state, after, action, result)
                next_frontier.add(after)
                checks += 1
        states |= next_frontier
        frontier = next_frontier
    return checks, len(states)


def verify_scope_isolation(*, scope_bug=False):
    state = State(epoch=1)
    # Same command ID in a different tenant must be a separate mutation.
    tenant_a = (0, 0, 0, 0, 0, 7)
    tenant_b = (1, 0, 0, 0, 0, 7)
    state, first = transition(
        state, Action("write", token=1, key=tenant_a, digest=99), scope_bug=scope_bug
    )
    assert first == "committed", "first scoped command did not commit"
    state, second = transition(
        state, Action("write", token=1, key=tenant_b, digest=99), scope_bug=scope_bug
    )
    assert second == "committed", "deduplication leaked across tenant/actor scope"
    assert len(state.log) == 2, "scoped commands did not both persist"


def expect_scope_negative_control_to_fail():
    try:
        verify_scope_isolation(scope_bug=True)
    except AssertionError:
        return True
    raise AssertionError("request-ID-only deduplication negative control escaped")


def expect_negative_control_to_fail(**kwargs):
    try:
        explore(**kwargs)
    except AssertionError:
        return True
    raise AssertionError(f"negative control escaped: {kwargs}")


if __name__ == "__main__":
    checks, states = explore()
    assert expect_negative_control_to_fail(fence=False), "fencing defect not detected"
    assert expect_negative_control_to_fail(dedupe=False), "deduplication defect not detected"
    verify_scope_isolation()
    assert expect_scope_negative_control_to_fail(), "request-ID-only scope defect not detected"
    print(f"PASS: {checks} transition checks across {states} reachable states")
    print("PASS: stale-owner negative control detected")
    print("PASS: duplicate-commit negative control detected")
    print("PASS: request-ID-only cross-tenant collision negative control detected")
    print("LIMIT: bounded abstract model; not a consensus or persistence proof")
