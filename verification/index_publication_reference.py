"""SQLite reference for atomic index generation publication, not AttoIndex refinement."""
import pathlib
import sqlite3
import subprocess
import sys
import tempfile
import os


def need(ok, msg):
    if not ok:
        raise RuntimeError(msg)


OLD = (0, [('a', 'a0'), ('b', 'b0')], [('a', 'b')])
NEW = (1, [('a', 'a1'), ('c', 'c1')], [('a', 'c')])


def connect(path):
    db = sqlite3.connect(path, isolation_level=None, timeout=5)
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('PRAGMA synchronous=FULL')
    return db


def init(path, journal):
    with connect(path) as db:
        need(db.execute('PRAGMA journal_mode='+journal).fetchone()[0].lower() == journal.lower(), 'journal')
        db.executescript('CREATE TABLE epoch(v INTEGER NOT NULL); INSERT INTO epoch VALUES(0);'
                         'CREATE TABLE units(id TEXT PRIMARY KEY, digest TEXT NOT NULL);'
                         'CREATE TABLE edges(a TEXT REFERENCES units(id), b TEXT REFERENCES units(id), PRIMARY KEY(a,b));'
                         "INSERT INTO units VALUES('a','a0'),('b','b0'); INSERT INTO edges VALUES('a','b');")


def snapshot(db):
    return (db.execute('SELECT v FROM epoch').fetchone()[0],
            db.execute('SELECT id,digest FROM units ORDER BY id').fetchall(),
            db.execute('SELECT a,b FROM edges ORDER BY a,b').fetchall())


def publish(db, expected, crash=-1, atomic=True):
    if atomic:
        db.execute('BEGIN IMMEDIATE')
    if db.execute('SELECT v FROM epoch').fetchone()[0] != expected:
        if atomic:
            db.execute('ROLLBACK')
        return False
    statements = ['DELETE FROM edges', 'DELETE FROM units',
                  "INSERT INTO units VALUES('a','a1'),('c','c1')",
                  "INSERT INTO edges VALUES('a','c')", 'UPDATE epoch SET v=v+1']
    for i in range(len(statements)+1):
        if i == crash:
            os._exit(73)
        if i < len(statements):
            db.execute(statements[i])
    if atomic:
        db.execute('COMMIT')
    if crash == len(statements)+1:
        os._exit(73)
    return True


def main():
    cases = mutations = stale = readers = 0
    with tempfile.TemporaryDirectory() as root:
        for journal in ('DELETE', 'WAL'):
            for atomic in (True, False):
                for prefix in range(7):
                    path = str(pathlib.Path(root)/f'{journal}-{atomic}-{prefix}.db')
                    init(path, journal)
                    r = subprocess.run([sys.executable, __file__, 'child', path, str(prefix), str(int(atomic))], timeout=10)
                    need(r.returncode == 73, 'child did not exit at injection')
                    with connect(path) as db:
                        seen = snapshot(db)
                        need(db.execute('PRAGMA integrity_check').fetchone() == ('ok',), 'integrity')
                        need(not db.execute('PRAGMA foreign_key_check').fetchall(), 'foreign keys')
                        if atomic:
                            need(seen == (NEW if prefix == 6 else OLD), 'partial atomic generation')
                            cases += 1
                        elif 0 < prefix < 5:
                            need(seen not in (OLD, NEW), 'autocommit mutant escaped')
                            mutations += 1
            path = str(pathlib.Path(root)/f'{journal}-stale.db')
            init(path, journal)
            with connect(path) as db:
                need(publish(db, 0), 'first commit')
                need(not publish(db, 0), 'stale writer accepted')
                need(snapshot(db) == NEW, 'stale writer changed index')
                stale += 1
        path = str(pathlib.Path(root)/'reader.db')
        init(path, 'WAL')
        with connect(path) as reader, connect(path) as writer:
            reader.execute('BEGIN')
            need(snapshot(reader) == OLD, 'reader start')
            need(publish(writer, 0), 'concurrent publish')
            need(snapshot(reader) == OLD, 'reader mixed generations')
            reader.execute('COMMIT')
            need(snapshot(reader) == NEW, 'reader failed refresh')
            readers += 1
    print(f'INDEX_PUBLICATION atomic_prefixes={cases} autocommit_mutations={mutations} stale_writers={stale} pinned_readers={readers} sqlite={sqlite3.sqlite_version}')


if __name__ == '__main__':
    if len(sys.argv) > 1:
        need(len(sys.argv) == 5 and sys.argv[1] == 'child', 'invalid arguments')
        publish(connect(sys.argv[2]), 0, int(sys.argv[3]), bool(int(sys.argv[4])))
        raise RuntimeError('missed crash injection')
    main()
