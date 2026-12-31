"""Host-only SQLite receiver linearizability; finite concurrent histories, not a distributed proof."""
import importlib.util
import itertools
import multiprocessing as mp
from pathlib import Path
import sqlite3
import tempfile
import time

spec = importlib.util.spec_from_file_location('outbox', Path(__file__).with_name('messaging-outbox-sqlite.py'))
outbox = importlib.util.module_from_spec(spec)
spec.loader.exec_module(outbox)


def legal(history):
    """Existential sequential witness respecting completed-before-invoked edges."""
    for order in itertools.permutations(history):
        rank = {h[0]: i for i, h in enumerate(order)}
        if any(a[3] < b[2] and rank[a[0]] >= rank[b[0]]
               for a in order for b in order if a[0] != b[0]):
            continue
        value = None
        for _, op, _, _, result in order:
            if op == 'read':
                expected = (0, 0) if value is None else (1, value)
            elif value is None:
                value = op
                expected = 'apply'
            else:
                expected = 'replay' if value == op else 'conflict'
            if result != expected:
                break
        else:
            return True
    return False


def worker(index, op, receiver, gate, queue):
    gate.wait(timeout=10)
    start = time.monotonic_ns()
    if op == 'read':
        result = outbox.row(receiver, 'SELECT (SELECT count(*) FROM inbox),n FROM effect')
    else:
        result = outbox.transact(receiver, lambda c: outbox.receive(c, 1, op))
    queue.put((index, op, start, time.monotonic_ns(), result))


def race(ctx, receiver, values):
    gate = ctx.Barrier(3)
    queue = ctx.Queue()
    children = [ctx.Process(target=worker, args=(i, op, receiver, gate, queue))
                for i, op in enumerate((*values, 'read'))]
    try:
        for p in children:
            p.start()
        history = [queue.get(timeout=15) for _ in children]
        for p in children:
            p.join(15)
            if p.exitcode != 0:
                raise AssertionError(f'worker exit {p.exitcode}')
        if not legal(history):
            raise AssertionError(f'nonlinearizable {history!r}')
        winner = next(h[1] for h in history if h[4] == 'apply')
        assert outbox.row(receiver, 'SELECT (SELECT count(*) FROM inbox),n FROM effect') == (1, winner)
        return winner
    finally:
        for p in children:
            if p.pid is not None:
                if p.is_alive():
                    p.kill()
                p.join()
        queue.close()
        queue.join_thread()


def main():
    controls = [
        [(0, 7, 0, 4, 'apply'), (1, 7, 1, 3, 'apply')],
        [(0, 7, 0, 1, 'apply'), (1, 'read', 2, 3, (0, 0))],
        [(0, 7, 0, 1, 'apply'), (1, 7, 2, 3, 'conflict')],
    ]
    for h in controls:
        assert not legal(h), h
    assert legal([(0, 7, 0, 4, 'apply'), (1, 'read', 1, 3, (0, 0))])
    ctx = mp.get_context('fork')
    for i in range(48):
        with tempfile.TemporaryDirectory() as root:
            sender, receiver = Path(root)/'sender.db', Path(root)/'receiver.db'
            outbox.init(sender, receiver)
            race(ctx, receiver, (7, 7 if i % 2 == 0 else 9))
    print(f'PASS histories=48 operations=144 negative_controls=3 positive_controls=1 sqlite={sqlite3.sqlite_version}')


if __name__ == '__main__':
    main()
