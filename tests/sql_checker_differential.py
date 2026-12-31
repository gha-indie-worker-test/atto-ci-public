"""Check normalized SQL and inferred NULL masks emitted by a real compiler.
Input is a trusted local witness TSV, not arbitrary external SQL or a sandbox.
"""
import itertools
import sqlite3
import sys
from pathlib import Path


def verify(path):
    queries = []
    for line in Path(path).read_text(encoding='utf-8').splitlines():
        sql, flags = line.split('\t')
        if not sql.startswith('SELECT ') or len(flags) != 4 or set(flags) - {'0', '1'}:
            raise ValueError('invalid witness output')
        queries.append((sql, flags))
    if len(queries) != 64 or len({q for q, _ in queries}) != 64:
        raise ValueError('incomplete join census')
    db = sqlite3.connect(':memory:')
    db.executescript('CREATE TABLE a(id INTEGER PRIMARY KEY,v INTEGER);'
                     'CREATE TABLE b(id INTEGER PRIMARY KEY,v INTEGER);'
                     'CREATE TABLE c(id INTEGER PRIMARY KEY);')
    relations = [[], [(1,None)], [(1,0)], [(1,1)], [(2,1)]]
    cases = rows = 0
    seen = [0,0,0,0]
    try:
        for a,b,c in itertools.product(relations,repeat=3):
            for name,data in [('a',a),('b',b),('c',c)]:
                db.execute('DELETE FROM '+name)
                if name == 'c':
                    db.executemany('INSERT INTO c VALUES(?)',[(x,) for x,_ in data])
                else:
                    db.executemany('INSERT INTO '+name+' VALUES(?,?)',data)
            for query,flags in queries:
                for row in db.execute(query):
                    if len(row) != 4:
                        raise AssertionError('unexpected row arity')
                    for i,(value,flag) in enumerate(zip(row,flags)):
                        if value is None:
                            if flag == '0':
                                raise AssertionError((query,row,flags))
                            seen[i] += 1
                    rows += 1
                cases += 1
    finally:
        db.close()
    if not all(seen) or cases != 8000 or rows != 6860:
        raise AssertionError(('incomplete differential census',cases,rows,seen))
    print(f'SQLite {sqlite3.sqlite_version}: {cases} queries, {rows} rows, NULL witnesses {seen}')


if __name__ == '__main__':
    verify(sys.argv[1])
