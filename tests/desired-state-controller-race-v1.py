"""Host-only competing controller witness; one resource and two SQLite stores."""
import multiprocessing as mp
import sqlite3
import tempfile
from pathlib import Path


def connect(path):
    c = sqlite3.connect(path, timeout=10)
    c.execute('PRAGMA synchronous=FULL')
    return c


def init(root, initial):
    with connect(root / 'control.db') as c:
        c.execute('PRAGMA journal_mode=WAL')
        c.executescript('CREATE TABLE state(epoch INTEGER,g INTEGER,target INTEGER,dirty INTEGER);'
                        'CREATE TABLE intent(id INTEGER PRIMARY KEY,g INTEGER,target INTEGER,done INTEGER);'
                        'CREATE UNIQUE INDEX one_pending ON intent(done) WHERE done=0;')
        c.execute('INSERT INTO state VALUES(1,1,?,1)', (1-initial,))
    with connect(root / 'provider.db') as p:
        p.execute('PRAGMA journal_mode=WAL')
        p.executescript('CREATE TABLE actual(value INTEGER,applications INTEGER);'
                        'CREATE TABLE effects(id INTEGER PRIMARY KEY,target INTEGER);')
        p.execute('INSERT INTO actual VALUES(?,0)', (initial,))


def admit(root, epoch):
    with connect(root / 'control.db') as c:
        c.execute('BEGIN IMMEDIATE')
        e,g,target,dirty = c.execute('SELECT * FROM state').fetchone()
        if epoch != e or not dirty:
            return None
        old = c.execute('SELECT id,g,target FROM intent WHERE done=0').fetchone()
        if old is not None:
            return old
        ticket = c.execute('SELECT COALESCE(MAX(id),0)+1 FROM intent').fetchone()[0]
        c.execute('INSERT INTO intent VALUES(?,?,?,0)', (ticket,g,target))
        return ticket,g,target


def effect(root, ticket):
    ident,_,target = ticket
    with connect(root / 'provider.db') as p:
        p.execute('BEGIN IMMEDIATE')
        old = p.execute('SELECT target FROM effects WHERE id=?', (ident,)).fetchone()
        if old is not None:
            assert old == (target,)
            return False
        p.execute('INSERT INTO effects VALUES(?,?)', (ident,target))
        p.execute('UPDATE actual SET value=?,applications=applications+1', (target,))
        return True


def settle(root, epoch, ticket):
    ident,g,target = ticket
    with connect(root / 'provider.db') as p:
        if p.execute('SELECT target FROM effects WHERE id=?', (ident,)).fetchone() != (target,):
            return False
    with connect(root / 'control.db') as c:
        c.execute('BEGIN IMMEDIATE')
        if c.execute('SELECT epoch FROM state').fetchone() != (epoch,):
            return False
        if c.execute('UPDATE intent SET done=1 WHERE id=? AND g=? AND target=? AND done=0', ticket).rowcount != 1:
            return False
        c.execute('UPDATE state SET dirty=0 WHERE g=? AND target=?', (g,target))
        return True


def contender(root, epoch, ticket, barrier, out):
    barrier.wait(timeout=10)
    out.put((epoch, effect(root,ticket), settle(root,epoch,ticket)))


def run_case(ctx, initial, newer, preapplied):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        init(root,initial)
        ticket = admit(root,1)
        assert ticket == (1,1,1-initial)
        assert not settle(root,1,ticket), 'receipt before effect'
        if preapplied:
            assert effect(root,ticket)
        with connect(root / 'control.db') as c:
            c.execute('BEGIN IMMEDIATE')
            c.execute('UPDATE state SET epoch=2')
            if newer:
                c.execute('UPDATE state SET g=2,target=?,dirty=1', (initial,))
        assert admit(root,1) is None, 'stale leader admitted'
        assert admit(root,2) == ticket, 'handoff lost reservation'
        barrier, out = ctx.Barrier(3), ctx.Queue()
        workers = [ctx.Process(target=contender,args=(root,e,ticket,barrier,out)) for e in (1,2)]
        try:
            for w in workers:
                w.start()
            barrier.wait(timeout=10)
            results = sorted(out.get(timeout=15) for _ in workers)
            for w in workers:
                w.join(10)
                assert w.exitcode == 0
        finally:
            for w in workers:
                if w.is_alive():
                    w.terminate(); w.join()
            out.close(); out.join_thread()
        assert results[0][0] == 1 and not results[0][2], 'stale leader settled'
        assert results[1][0] == 2 and results[1][2], 'current leader did not settle'
        assert sum(x[1] for x in results) == int(not preapplied), 'duplicate physical application'
        with connect(root / 'control.db') as c:
            assert c.execute('SELECT dirty FROM state').fetchone() == (int(newer),), 'lost newer desired state'
        assert admit(root,1) is None, 'stale leader admitted after settlement'
        if newer:
            next_ticket = admit(root,2)
            assert next_ticket == (2,2,initial)
            assert effect(root,next_ticket) and settle(root,2,next_ticket)
        assert not effect(root,ticket), 'old effect replayed'
        assert not settle(root,2,ticket), 'old receipt replayed'
        assert admit(root,2) is None
        with connect(root / 'control.db') as c, connect(root / 'provider.db') as p:
            assert c.execute('SELECT dirty FROM state').fetchone() == (0,)
            assert c.execute('SELECT COUNT(*) FROM intent WHERE done=0').fetchone() == (0,)
            assert p.execute('SELECT * FROM actual').fetchone() == (initial if newer else 1-initial,1+int(newer))
            assert c.execute('SELECT id,target FROM intent ORDER BY id').fetchall() == p.execute('SELECT * FROM effects ORDER BY id').fetchall()
            assert c.execute('PRAGMA integrity_check').fetchone() == p.execute('PRAGMA integrity_check').fetchone() == ('ok',)


if __name__ == '__main__':
    ctx = mp.get_context('spawn')
    for _ in range(4):
        for initial in (0,1):
            for newer in (False,True):
                for preapplied in (False,True):
                    run_case(ctx,initial,newer,preapplied)
    print(f'PASS 32 two-controller races, 64 contender processes, SQLite {sqlite3.sqlite_version}')
