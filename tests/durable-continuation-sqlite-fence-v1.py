"""HOST_ONLY: serialized SQLite ownership fencing, not an Atto runtime."""
import os
import signal
import sqlite3
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

MAX_EPOCH = (1 << 63) - 1  # SQLite signed INTEGER profile; never wrap.


def connect(path):
    db = sqlite3.connect(path, timeout=10, isolation_level=None)
    db.execute("PRAGMA synchronous=FULL")
    return db


def init(path, epoch=1):
    with connect(path) as db:
        assert db.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
        db.execute("CREATE TABLE op (id INTEGER PRIMARY KEY, epoch INTEGER NOT NULL, phase INTEGER NOT NULL)")
        db.execute("INSERT INTO op VALUES (1,?,2)", (epoch,))


def snapshot(path):
    with connect(path) as db:
        return db.execute("SELECT epoch,phase FROM op WHERE id=1").fetchone()


def claim(path, expected, crash=None):
    with connect(path) as db:
        db.execute("BEGIN IMMEDIATE")
        count = db.execute("UPDATE op SET epoch=epoch+1 WHERE id=1 AND epoch=? AND epoch<? AND phase=2",
                           (expected, MAX_EPOCH)).rowcount
        if crash == "before":
            assert count == 1
            os.kill(os.getpid(), signal.SIGKILL)
        db.execute("COMMIT")
        if crash == "after":
            assert count == 1
            os.kill(os.getpid(), signal.SIGKILL)
        return count


def settle(path, epoch):
    with connect(path) as db:
        db.execute("BEGIN IMMEDIATE")
        count = db.execute("UPDATE op SET phase=3 WHERE id=1 AND epoch=? AND phase=2", (epoch,)).rowcount
        db.execute("COMMIT")
        return count


def race(fn):
    barrier = Barrier(2, timeout=10)
    def worker():
        barrier.wait()
        return fn()
    with ThreadPoolExecutor(max_workers=2) as pool:
        return sorted(f.result(timeout=20) for f in [pool.submit(worker), pool.submit(worker)])


def run():
    races = stale = replays = killed = 0
    for _ in range(32):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "owner.db"
            init(path)
            assert race(lambda: claim(path, 1)) == [0, 1]
            assert snapshot(path) == (2, 2)
            assert settle(path, 1) == 0
            stale += 1
            assert race(lambda: settle(path, 2)) == [0, 1]
            assert snapshot(path) == (2, 3)
            assert settle(path, 2) == 0 and claim(path, 2) == 0
            races += 2
            replays += 2
    for point in ("before", "after"):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "owner.db"
            init(path)
            child = subprocess.run([sys.executable, __file__, str(path), point], timeout=15)
            assert child.returncode == -signal.SIGKILL
            assert snapshot(path) == (1 if point == "before" else 2, 2)
            assert claim(path, 1) == (1 if point == "before" else 0)
            assert settle(path, 1) == 0 and settle(path, 2) == 1
            killed += 1
            stale += 1
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "owner.db"
        init(path, MAX_EPOCH)
        assert claim(path, MAX_EPOCH) == 0 and snapshot(path) == (MAX_EPOCH, 2)
        assert settle(path, MAX_EPOCH) == 1
    print(f"HOST_ONLY sqlite={sqlite3.sqlite_version} races={races} stale={stale} replays={replays} SIGKILL={killed} exhaustion=1")


if __name__ == "__main__":
    if len(sys.argv) == 3:
        claim(Path(sys.argv[1]), 1, sys.argv[2])
    else:
        run()
