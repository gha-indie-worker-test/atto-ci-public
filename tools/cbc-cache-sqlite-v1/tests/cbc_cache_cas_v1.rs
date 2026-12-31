//! Port of tests/cbc-cache-cas-v1.py: CAS publication under WAL with a stale
//! writer and a reader that keeps its snapshot until it ends its transaction.
use atto_conformance_cbc_cache_sqlite_v1::{publish, sqlite_version, TempDir};
use rusqlite::Connection;

type Row = (i64, String);

fn row(c: &Connection) -> Row {
    c.query_row("SELECT * FROM cache", [], |r| Ok((r.get(0)?, r.get(1)?)))
        .expect("row")
}

#[test]
fn cas_publication_stale_writer_and_reader_snapshot() {
    let d = TempDir::new("cas");
    let w = Connection::open(d.db()).unwrap();
    let mode: String = w
        .query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))
        .unwrap();
    assert_eq!(mode, "wal");
    w.execute_batch(
        "CREATE TABLE cache(generation INTEGER NOT NULL, evidence TEXT NOT NULL);
         INSERT INTO cache VALUES(0,'initial');",
    )
    .unwrap();
    let r = Connection::open(d.db()).unwrap();
    let mut scenarios = 0;
    for g in 0..128i64 {
        r.execute_batch("BEGIN").unwrap();
        let old = row(&r);
        assert_eq!(old.0, g);
        assert!(publish(&w, g, &(g + 1).to_string()).unwrap());
        assert!(!publish(&w, g, "stale").unwrap(), "stale writer must lose");
        assert_eq!(row(&r), old, "reader snapshot must be stable");
        r.execute_batch("COMMIT").unwrap();
        assert_eq!(row(&r), (g + 1, (g + 1).to_string()));
        scenarios += 1;
    }
    assert_eq!(scenarios, 128);
    println!(
        "128 publication, stale writer and reader snapshot scenarios passed; SQLite {}",
        sqlite_version()
    );
}
