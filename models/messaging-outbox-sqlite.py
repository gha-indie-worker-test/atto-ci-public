"""Host-only two-store outbox reference. Trusted receipt bridge, not network/auth proof."""
import os
import signal
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

checks = 0

def check(ok):
    global checks
    checks += 1
    if not ok:
        raise AssertionError(f'check {checks}')

def db(path):
    c = sqlite3.connect(path, timeout=10, isolation_level=None)
    c.execute('PRAGMA synchronous=FULL')
    return c

def init(sender, receiver):
    for path, schema in [(sender, '''CREATE TABLE epoch(n INTEGER NOT NULL); INSERT INTO epoch VALUES(1);
        CREATE TABLE log(id INTEGER PRIMARY KEY, payload INTEGER NOT NULL);
        CREATE TABLE outbox(id INTEGER PRIMARY KEY REFERENCES log(id), done INTEGER NOT NULL CHECK(done IN (0,1)));'''),
        (receiver, '''CREATE TABLE inbox(id INTEGER PRIMARY KEY, payload INTEGER NOT NULL);
        CREATE TABLE effect(n INTEGER NOT NULL); INSERT INTO effect VALUES(0);''')]:
        with db(path) as c:
            check(c.execute('PRAGMA journal_mode=WAL').fetchone()[0] == 'wal')
            c.executescript(schema)
        c.close()

def append(c, ident, payload):
    old = c.execute('SELECT payload FROM log WHERE id=?', (ident,)).fetchone()
    if old is not None:
        return 'replay' if old[0] == payload else 'conflict'
    c.execute('INSERT INTO log VALUES (?,?)', (ident,payload))
    c.execute('INSERT INTO outbox VALUES (?,0)', (ident,))
    return 'append'

def receive(c, ident, payload):
    old = c.execute('SELECT payload FROM inbox WHERE id=?', (ident,)).fetchone()
    if old is not None:
        return 'replay' if old[0] == payload else 'conflict'
    c.execute('INSERT INTO inbox VALUES (?,?)', (ident,payload))
    c.execute('UPDATE effect SET n=n+?', (payload,))
    return 'apply'

def settle(c, ident, payload, epoch, receipt):
    # The receipt is an already verified, committed receiver observation.
    if receipt != (ident,payload,epoch):
        return False
    return c.execute('''UPDATE outbox SET done=1 WHERE id=? AND done=0
        AND EXISTS(SELECT 1 FROM log WHERE id=? AND payload=?)
        AND ?=(SELECT n FROM epoch)''', (ident,ident,payload,epoch)).rowcount == 1

def transact(path, action):
    c = db(path)
    try:
        c.execute('BEGIN IMMEDIATE')
        result = action(c)
        c.execute('COMMIT')
        return result
    finally:
        c.close()

def operation(c, kind):
    if kind == 'append':
        return append(c,1,7) == 'append'
    if kind == 'receive':
        return receive(c,1,7) == 'apply'
    if kind == 'settle':
        return settle(c,1,7,2,(1,7,2))
    raise ValueError(kind)

def kill_at(path, kind, after):
    result = subprocess.run([sys.executable, __file__, 'child', str(path), kind, str(int(after))], timeout=15)
    check(result.returncode == -signal.SIGKILL)


def row(path, sql):
    c = db(path)
    try:
        return c.execute(sql).fetchone()
    finally:
        c.close()

def scenario(sender, receiver):
    init(sender, receiver)
    kill_at(sender, 'append', False)
    check(row(sender,'SELECT (SELECT count(*) FROM log),(SELECT count(*) FROM outbox)') == (0,0))
    kill_at(sender, 'append', True)
    check(row(sender,'SELECT log.payload,outbox.done FROM log JOIN outbox USING(id)') == (7,0))
    check(transact(sender, lambda c: append(c,1,7)) == 'replay')
    check(transact(sender, lambda c: append(c,1,9)) == 'conflict')
    kill_at(receiver, 'receive', False)
    check(row(receiver,'SELECT (SELECT count(*) FROM inbox),n FROM effect') == (0,0))
    kill_at(receiver, 'receive', True)
    check(row(receiver,'SELECT (SELECT count(*) FROM inbox),n FROM effect') == (1,7))
    # Simulate lost receipt, then sender recovery and retransmission.
    transact(sender, lambda c: c.execute('UPDATE epoch SET n=n+1 WHERE n=1'))
    check(not transact(sender, lambda c: settle(c,1,7,1,(1,7,1))))
    check(not transact(sender, lambda c: settle(c,1,7,2,None)))
    check(not transact(sender, lambda c: settle(c,1,7,2,(1,9,2))))
    check(transact(receiver, lambda c: receive(c,1,7)) == 'replay')
    check(transact(receiver, lambda c: receive(c,1,9)) == 'conflict')
    check(row(receiver,'SELECT (SELECT count(*) FROM inbox),n FROM effect') == (1,7))
    kill_at(sender, 'settle', False)
    check(row(sender,'SELECT done FROM outbox') == (0,))
    kill_at(sender, 'settle', True)
    check(row(sender,'SELECT done FROM outbox') == (1,))
    check(not transact(sender, lambda c: settle(c,1,7,2,(1,7,2))))
    check(row(receiver,'SELECT (SELECT count(*) FROM inbox),n FROM effect') == (1,7))

if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[1] == 'child':
        c = db(sys.argv[2])
        c.execute('BEGIN IMMEDIATE')
        if not operation(c, sys.argv[3]):
            sys.exit(91)
        if sys.argv[4] == '1':
            c.execute('COMMIT')
        os.kill(os.getpid(), signal.SIGKILL)
    for _ in range(4):
        with tempfile.TemporaryDirectory() as root:
            scenario(Path(root)/'sender.db', Path(root)/'receiver.db')
    print(f'PASS checks={checks} crash_boundaries=24 sqlite={sqlite3.sqlite_version}')
