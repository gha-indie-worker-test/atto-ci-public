"""Synthetic SQLite EXPLAIN reference; never use a production connection."""
import sqlite3


def verify():
    db = sqlite3.connect(':memory:', isolation_level=None)
    db.executescript('CREATE TABLE items(id INTEGER PRIMARY KEY, name TEXT NOT NULL);'
                     "INSERT INTO items VALUES (1, 'original');")
    allowed = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_INSERT,
               sqlite3.SQLITE_UPDATE, sqlite3.SQLITE_DELETE}
    db.set_authorizer(lambda action, *_: sqlite3.SQLITE_OK if action in allowed
                      else sqlite3.SQLITE_DENY)
    statements = [('SELECT name FROM items WHERE id=?', (1,)),
                  ('INSERT INTO items VALUES (?,?)', (2, 'new')),
                  ('UPDATE items SET name=? WHERE id=?', ('new', 1)),
                  ('DELETE FROM items WHERE id=?', (1,))]
    rejected = ['PRAGMA user_version=9', 'CREATE TABLE other(id INT)',
                'ATTACH DATABASE ":memory:" AS other', 'SELECT missing FROM items',
                'SELECT name FROM missing', 'SELECT 1; SELECT 2',
                'SELECT random()', 'BEGIN', 'SELECT FROM items']
    count = 0
    for sql, args in statements:
        before = db.total_changes
        plan = db.execute('EXPLAIN ' + sql, args).fetchall()
        if not plan or db.total_changes != before:
            raise AssertionError(sql)
        if db.execute('SELECT id,name FROM items').fetchall() != [(1, 'original')]:
            raise AssertionError('data changed')
        count += 1
    for sql in rejected:
        try:
            db.execute('EXPLAIN ' + sql).fetchall()
        except sqlite3.Error:
            count += 1
        else:
            raise AssertionError(('unexpected admission', sql))
    # Verify the fixture can actually detect mutation if EXPLAIN is omitted.
    db.execute('UPDATE items SET name=? WHERE id=?', ('control', 1))
    if db.execute('SELECT name FROM items').fetchall() != [('control',)]:
        raise AssertionError('vacuous mutation control')
    db.close()
    print(f'SQLite {sqlite3.sqlite_version}: {count} cases, one execution control')


if __name__ == '__main__':
    verify()
