"""Bounded SQLite oracle for checked SQL nullability; not a compiler test."""
import itertools
import sqlite3


def verify():
    db = sqlite3.connect(':memory:')
    db.executescript('CREATE TABLE a(id INTEGER PRIMARY KEY, v INTEGER);'
                     'CREATE TABLE b(id INTEGER PRIMARY KEY, v INTEGER);')
    # Each of two keys is absent, present with NULL, or present with 0/1.
    relations = [tuple((i, v) for i, v in enumerate(s) if v != 'absent')
                 for s in itertools.product(('absent', None, 0, 1), repeat=2)]
    kinds = {'INNER': (False, False), 'LEFT': (False, True),
             'RIGHT': (True, False), 'FULL': (True, True)}
    cases = rows = refined = nullable_payloads = 0
    witnesses = {k: [0, 0] for k in kinds}
    for a, b in itertools.product(relations, repeat=2):
        db.execute('DELETE FROM a')
        db.execute('DELETE FROM b')
        db.executemany('INSERT INTO a VALUES (?,?)', a)
        db.executemany('INSERT INTO b VALUES (?,?)', b)
        for kind, allowed in kinds.items():
            q = f'SELECT a.id,b.id,b.v FROM a {kind} JOIN b ON a.id=b.id'
            actual = db.execute(q).fetchall()
            cases += 1
            rows += len(actual)
            for row in actual:
                for side in range(2):
                    if row[side] is None:
                        if not allowed[side]:
                            raise AssertionError((kind, a, b, row))
                        witnesses[kind][side] += 1
            # Null-rejection proves b.id present, but not b.v non-null.
            filtered = db.execute(q + ' WHERE b.id IS NOT NULL').fetchall()
            if any(r[1] is None for r in filtered):
                raise AssertionError('unsound null refinement')
            refined += len(filtered)
            nullable_payloads += sum(r[2] is None for r in filtered)
    for kind, allowed in kinds.items():
        if tuple(bool(n) for n in witnesses[kind]) != allowed:
            raise AssertionError(('missing mutation witness', kind))
    if not nullable_payloads:
        raise AssertionError('missing nullable payload witness')
    db.close()
    print(f'SQLite {sqlite3.sqlite_version}: {cases} join cases, {rows} rows, '
          f'{refined} refined rows, {nullable_payloads} nullable payload witnesses; '
          f'outer-side witnesses {witnesses}')


if __name__ == '__main__':
    verify()
