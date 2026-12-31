"""Finite SQLite differential: three relation instances and SQL 3VL."""
import itertools
import sqlite3
from collections import Counter

KINDS = ('INNER', 'LEFT', 'RIGHT', 'FULL')
PREDICATES = ('b.id IS NOT NULL', 'b.id IS NOT NULL OR a.id IS NOT NULL',
              'b.v = 1', 'NOT (b.v = 1)', 'b.v IS NULL')


def check():
    db = sqlite3.connect(':memory:')
    for name in 'abc':
        db.execute(f'CREATE TABLE {name}(id INTEGER PRIMARY KEY, v INTEGER)')
    # Single key per input relation, absent or present with nullable payload.
    relations = ((), ((1, None),), ((1, 0),), ((1, 1),), ((2, 1),))
    cases = observations = filtered = 0
    misses = Counter()
    for inputs in itertools.product(relations, repeat=3):
        for name, data in zip('abc', inputs):
            db.execute(f'DELETE FROM {name}')
            db.executemany(f'INSERT INTO {name} VALUES (?, ?)', data)
        for first, second in itertools.product(KINDS, repeat=2):
            q = (f'SELECT a.id,b.id,c.id,b.v FROM a {first} JOIN b ON a.id=b.id '
                 f'{second} JOIN c ON b.id=c.id')
            flags = (first in ('RIGHT', 'FULL') or second in ('RIGHT', 'FULL'),
                     first in ('LEFT', 'FULL') or second in ('RIGHT', 'FULL'),
                     second in ('LEFT', 'FULL'))
            rows = db.execute(q).fetchall()
            cases += 1
            observations += len(rows)
            for row in rows:
                if any(x is None and not flag for x, flag in zip(row[:3], flags)):
                    raise AssertionError((first, second, inputs, row, flags))
                if first in ('LEFT', 'FULL') and second == 'LEFT' and row[1] is None:
                    misses['reset_inherited'] += 1
            for i, pred in enumerate(PREDICATES):
                actual = Counter(db.execute(q + ' WHERE ' + pred).fetchall())
                # Python oracle deliberately treats UNKNOWN as not TRUE.
                def keep(row):
                    a, b, _, v = row
                    return (b is not None, b is not None or a is not None,
                            v == 1, v is not None and v != 1, v is None)[i]
                expected = Counter(row for row in rows if keep(row))
                if actual != expected:
                    raise AssertionError((pred, inputs, first, second, actual, expected))
                filtered += 1
                if i == 1:
                    misses['or_refinement'] += sum(n for r, n in actual.items() if r[1] is None)
                if i == 0:
                    misses['payload_refinement'] += sum(n for r, n in actual.items() if r[3] is None)
                if i == 3:
                    misses['two_valued_not'] += sum(r[3] is None for r in rows)
            # ON applies before null extension, WHERE after it.
            if first == 'LEFT' and second == 'LEFT':
                on = db.execute(q.replace('a.id=b.id', 'a.id=b.id AND b.v=1')).fetchall()
                where = db.execute(q + ' WHERE b.v=1').fetchall()
                if Counter(on) != Counter(where):
                    misses['on_as_where'] += 1
    required = {'reset_inherited', 'or_refinement', 'payload_refinement', 'two_valued_not', 'on_as_where'}
    if set(misses) != required or not all(misses.values()):
        raise AssertionError(misses)
    db.close()
    print(f'SQLite {sqlite3.sqlite_version}: {cases} join cases, {observations} rows, '
          f'{filtered} predicate comparisons, mutation witnesses {dict(sorted(misses.items()))}')


if __name__ == '__main__':
    check()
