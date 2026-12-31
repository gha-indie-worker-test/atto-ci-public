"""HOST ONLY: two SQLite stores, explicit SIGKILL at transaction boundaries."""
import os
import signal
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

STAGES = ("intent", "dispatch", "provider", "receipt", "ack")


def connect(root, name):
    db = sqlite3.connect(root / name, isolation_level=None, timeout=5)
    assert db.execute("PRAGMA journal_mode=WAL").fetchone()[0] == "wal"
    db.execute("PRAGMA synchronous=FULL")
    return db


def initialize(root):
    with connect(root, "local.db") as db:
        db.execute("CREATE TABLE op (id INTEGER PRIMARY KEY, phase INTEGER NOT NULL)")
    with connect(root, "provider.db") as db:
        db.execute("CREATE TABLE effect (receipt INTEGER PRIMARY KEY AUTOINCREMENT, op INTEGER NOT NULL)")


def snapshot(root):
    with connect(root, "local.db") as local, connect(root, "provider.db") as provider:
        phase = local.execute("SELECT phase FROM op WHERE id=1").fetchone()
        effects = provider.execute("SELECT COUNT(*) FROM effect WHERE op=1").fetchone()[0]
        return (0 if phase is None else phase[0], effects)


def transaction(root, stage, crash="none"):
    name = "provider.db" if stage == "provider" else "local.db"
    phase, effects = snapshot(root)
    expected = {"intent": (0, 0), "dispatch": (1, 0), "provider": (2, 0),
                "receipt": (2, 1), "ack": (3, 1)}
    assert (phase, effects) == expected[stage], (stage, phase, effects)
    with connect(root, name) as db:
        db.execute("BEGIN IMMEDIATE")
        if stage == "intent":
            db.execute("INSERT INTO op VALUES (1,1)")
        elif stage == "provider":
            # Deliberately NOT idempotent: each invocation adds an effect.
            db.execute("INSERT INTO effect(op) VALUES (1)")
        else:
            result = db.execute("UPDATE op SET phase=? WHERE id=1 AND phase=?",
                                (phase + 1, phase))
            assert result.rowcount == 1
        if crash == "before":
            os.kill(os.getpid(), signal.SIGKILL)
        db.execute("COMMIT")
        if crash == "after":
            os.kill(os.getpid(), signal.SIGKILL)


def recover(root):
    phase, effects = snapshot(root)
    # Absence of a receipt is not proof a remote request was cancelled.
    if phase == 2 and effects == 0:
        return "UNRESOLVED"
    if phase == 2 and effects == 1:
        transaction(root, "receipt")
        phase = 3
    if phase == 3:
        transaction(root, "ack")
    return "ACKED" if snapshot(root) == (4, 1) else "NOT_DISPATCHED"


def run():
    expected = [(0, 0), (1, 0), (2, 0), (2, 1), (3, 1), (4, 1)]
    killed = 0
    for i, stage in enumerate(STAGES):
        for barrier in ("before", "after"):
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                initialize(root)
                for prior in STAGES[:i]:
                    transaction(root, prior)
                child = subprocess.run([sys.executable, __file__, str(root), stage, barrier], timeout=15)
                assert child.returncode == -signal.SIGKILL, child.returncode
                killed += 1
                wanted = expected[i + (barrier == "after")]
                assert snapshot(root) == wanted, (stage, barrier, snapshot(root), wanted)
                result = recover(root)
                assert recover(root) == result  # repeated recovery is read-only once settled
                if wanted == (2, 0):
                    assert result == "UNRESOLVED" and snapshot(root) == (2, 0)
                elif wanted[1] == 1:
                    assert result == "ACKED" and snapshot(root) == (4, 1)
                else:
                    assert result == "NOT_DISPATCHED" and snapshot(root) == wanted
    print(f"HOST_ONLY sqlite={sqlite3.sqlite_version} SIGKILL_boundaries={killed} repeated_recoveries={killed}")


if __name__ == "__main__":
    if len(sys.argv) == 4:
        transaction(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
    else:
        run()
