"""Host-only two SQLite stores, real SIGKILL; provider transactional idempotency assumed."""
import os
import signal
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path


def db(path):
    c = sqlite3.connect(path)
    c.execute('PRAGMA journal_mode=WAL')
    c.execute('PRAGMA synchronous=FULL')
    return c


def init(root, initial):
    with db(root / 'control.db') as c:
        c.executescript('CREATE TABLE desired(g INTEGER, target INTEGER, dirty INTEGER);'
                        'CREATE TABLE intent(id INTEGER PRIMARY KEY, g INTEGER, target INTEGER, done INTEGER);')
        c.execute('INSERT INTO desired VALUES(1, ?, 1)', (1-initial,))
    with db(root / 'provider.db') as p:
        p.executescript('CREATE TABLE actual(value INTEGER, applications INTEGER);'
                        'CREATE TABLE effects(id INTEGER PRIMARY KEY, target INTEGER);')
        p.execute('INSERT INTO actual VALUES(?,0)', (initial,))


def cut(stage, point):
    if stage == point:
        os.kill(os.getpid(), signal.SIGKILL)


def work(root, stage):
    with db(root / 'control.db') as c:
        c.execute('BEGIN IMMEDIATE')
        row = c.execute('SELECT id,g,target FROM intent WHERE done=0').fetchone()
        if row is None:
            g, target, dirty = c.execute('SELECT * FROM desired').fetchone()
            if not dirty:
                return
            ident = c.execute('SELECT COALESCE(MAX(id),0)+1 FROM intent').fetchone()[0]
            row = (ident, g, target)
            c.execute('INSERT INTO intent VALUES(?,?,?,0)', row)
        cut(stage, 'before_intent_commit')
    cut(stage, 'after_intent_commit')
    ident, g, target = row
    with db(root / 'provider.db') as p:
        p.execute('BEGIN IMMEDIATE')
        old = p.execute('SELECT target FROM effects WHERE id=?', (ident,)).fetchone()
        if old is None:
            p.execute('INSERT INTO effects VALUES(?,?)', (ident,target))
            p.execute('UPDATE actual SET value=?, applications=applications+1', (target,))
        else:
            assert old == (target,), 'operation identity reused for another target'
        cut(stage, 'before_effect_commit')
    cut(stage, 'after_effect_commit')
    with db(root / 'control.db') as c:
        c.execute('BEGIN IMMEDIATE')
        assert c.execute('UPDATE intent SET done=1 WHERE id=? AND done=0', (ident,)).rowcount == 1
        c.execute('UPDATE desired SET dirty=0 WHERE g=? AND target=?', (g,target))
        cut(stage, 'before_receipt_commit')
    cut(stage, 'after_receipt_commit')


def test():
    stages = ('before_intent_commit', 'after_intent_commit', 'before_effect_commit',
              'after_effect_commit', 'before_receipt_commit', 'after_receipt_commit')
    cases = kills = 0
    for initial in (0,1):
        for stage in stages:
            for newer in (False, True):
                with tempfile.TemporaryDirectory() as tmp:
                    root = Path(tmp)
                    init(root, initial)
                    proc = subprocess.run([sys.executable, __file__, 'worker', tmp, stage])
                    assert proc.returncode == -signal.SIGKILL, (stage,proc.returncode)
                    kills += 1
                    with db(root / 'control.db') as c:
                        pending = c.execute('SELECT COUNT(*) FROM intent WHERE done=0').fetchone()[0]
                        if newer:
                            c.execute('UPDATE desired SET g=2,target=?,dirty=1', (initial,))
                    work(root, 'none')
                    if newer and pending:
                        with db(root / 'control.db') as c:
                            assert c.execute('SELECT dirty FROM desired').fetchone() == (1,)
                    work(root, 'none')
                    work(root, 'none')
                    with db(root / 'control.db') as c, db(root / 'provider.db') as p:
                        assert c.execute('SELECT COUNT(*) FROM intent WHERE done=0').fetchone() == (0,)
                        assert c.execute('SELECT dirty FROM desired').fetchone() == (0,)
                        assert p.execute('SELECT value FROM actual').fetchone() == (initial if newer else 1-initial,)
                        intents = c.execute('SELECT id,target FROM intent ORDER BY id').fetchall()
                        effects = p.execute('SELECT id,target FROM effects ORDER BY id').fetchall()
                        assert intents == effects
                        expected = 1 if not newer or stage == 'before_intent_commit' else 2
                        assert len(effects) == expected, (stage,newer,effects)
                        assert p.execute('SELECT applications FROM actual').fetchone() == (expected,), 'duplicate physical application'
                        assert p.execute('PRAGMA integrity_check').fetchone() == ('ok',)
                        assert c.execute('PRAGMA integrity_check').fetchone() == ('ok',)
                    cases += 1
    print(f'PASS {cases} recovery cases, {kills} SIGKILLs, SQLite {sqlite3.sqlite_version}')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'worker':
        work(Path(sys.argv[2]), sys.argv[3])
    else:
        test()
