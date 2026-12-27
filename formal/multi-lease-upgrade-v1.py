"""Bounded abstract model: three physical tickets, two candidate IDs, one actor."""
from collections import deque
from dataclasses import dataclass, replace
import json


@dataclass(frozen=True)
class State:
    phase: str = 'live'
    revision: int = 0
    next_candidate: int = 1
    candidate: int = 0
    tickets: tuple = (0, 0, 0)  # unused, live, cancelled, physically complete
    charge: int = 0


ACTIONS = [('freeze', 0), ('prepare', 0), ('abort', 0), ('stop', 0), ('finish', 0)]
ACTIONS += [(kind, i) for kind in ('acquire', 'cancel', 'complete') for i in range(3)]
ACTIONS += [('commit', i) for i in (1, 2)]
MUTANTS = ('cancel_refund', 'duplicate_refund', 'wrong_ticket', 'reuse_ticket',
           'early_prepare', 'stale_candidate', 'early_stop', 'reuse_candidate')


def step(s, action, mutant=''):
    kind, i = action
    tickets = list(s.tickets)
    if kind == 'acquire' and s.phase == 'live' and (tickets[i] == 0 or
            (mutant == 'reuse_ticket' and tickets[i] == 3)):
        tickets[i] = 1
        return replace(s, tickets=tuple(tickets), charge=s.charge + 1)
    if kind == 'cancel' and tickets[i] == 1:
        tickets[i] = 2
        return replace(s, tickets=tuple(tickets), charge=s.charge - (mutant == 'cancel_refund'))
    if kind == 'complete':
        if mutant == 'wrong_ticket' and tickets[i] not in (1, 2):
            for j, status in enumerate(tickets):
                if status in (1, 2):
                    tickets[j] = 3
                    return replace(s, tickets=tuple(tickets), charge=s.charge - 1)
        if tickets[i] in (1, 2):
            tickets[i] = 3
            return replace(s, tickets=tuple(tickets), charge=s.charge - 1)
        if mutant == 'duplicate_refund' and tickets[i] == 3:
            return replace(s, charge=s.charge - 1)
    if kind == 'freeze' and s.phase == 'live' and s.next_candidate <= 2:
        return replace(s, phase='frozen', candidate=s.next_candidate,
                       next_candidate=s.next_candidate + 1)
    if kind == 'prepare' and s.phase == 'frozen' and (s.charge == 0 or mutant == 'early_prepare'):
        return replace(s, phase='prepared')
    if kind == 'abort' and s.phase in ('frozen', 'prepared'):
        return replace(s, phase='live', candidate=0,
                       next_candidate=s.next_candidate - (mutant == 'reuse_candidate'))
    if kind == 'commit' and s.phase == 'prepared' and (i == s.candidate or mutant == 'stale_candidate'):
        return replace(s, phase='live', candidate=0, revision=s.revision + 1)
    if kind == 'stop' and s.phase in ('live', 'frozen', 'prepared'):
        return replace(s, phase='stopping', candidate=0)
    if kind == 'finish' and s.phase == 'stopping' and (s.charge == 0 or mutant == 'early_stop'):
        return replace(s, phase='stopped')
    return s


def violation(s, t, action):
    kind, i = action
    debt = sum(status in (1, 2) for status in t.tickets)
    if t.charge != debt or not 0 <= t.charge <= 3:
        return 'charge equals physical debt'
    if any(a > b for a, b in zip(s.tickets, t.tickets)) or t.next_candidate < s.next_candidate:
        return 'identities never reused'
    for j, (before, after) in enumerate(zip(s.tickets, t.tickets)):
        if before != after:
            if j != i or (before, after, kind) not in ((0, 1, 'acquire'), (1, 2, 'cancel'),
                                                       (1, 3, 'complete'), (2, 3, 'complete')):
                return 'exact ticket transition'
            if kind == 'acquire' and s.phase != 'live':
                return 'admission only live'
    if t.phase in ('prepared', 'stopped') and debt:
        return 'physical quiescence'
    if t.revision != s.revision and not (kind == 'commit' and s.phase == 'prepared' and
            i == s.candidate and t.revision == s.revision + 1 and not debt):
        return 'exact candidate publication'
    if s.phase in ('stopping', 'stopped') and t.phase not in ('stopping', 'stopped'):
        return 'STOP terminal'
    if (t.candidate != 0) != (t.phase in ('frozen', 'prepared')):
        return 'candidate lifetime'
    return None


def explore():
    start = State()
    traces = {start: ()}
    queue = deque([start])
    killed = {}
    coverage = dict(three_pins=False, cancelled_debt=False, stale_completion=False,
                    stop_with_debt=False, abort_then_commit=False, two_commits=False)
    attempts = 0
    while queue:
        s = queue.popleft()
        for action in ACTIONS:
            attempts += 1
            t = step(s, action)
            problem = violation(s, t, action)
            if problem:
                raise AssertionError((problem, traces[s], action))
            kind, i = action
            coverage['three_pins'] |= t.charge == 3
            coverage['cancelled_debt'] |= t.charge > 0 and 2 in t.tickets
            coverage['stale_completion'] |= kind == 'complete' and s.tickets[i] == 3 and s.charge > 0 and s == t
            coverage['stop_with_debt'] |= t.phase == 'stopping' and t.charge > 0
            coverage['abort_then_commit'] |= t.revision == 1 and t.next_candidate == 3 and t.phase == 'live' and kind == 'commit'
            coverage['two_commits'] |= t.revision == 2
            for mutant in MUTANTS:
                if mutant not in killed:
                    problem = violation(s, step(s, action, mutant), action)
                    if problem:
                        killed[mutant] = {'invariant': problem, 'trace': traces[s] + (action,)}
            if t not in traces:
                traces[t] = traces[s] + (action,)
                queue.append(t)
    if set(killed) != set(MUTANTS) or not all(coverage.values()):
        raise AssertionError((killed, coverage))
    return dict(classification='BOUNDED_MULTI_LEASE_ONLY', states=len(traces), attempts=attempts,
                mutations_killed=len(killed), coverage=coverage, killed=killed)


if __name__ == '__main__':
    print(json.dumps(explore(), sort_keys=True))
