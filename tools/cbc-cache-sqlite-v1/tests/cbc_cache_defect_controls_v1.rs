//! Defect controls (new in the Rust port): each deliberately broken publication
//! rule must be observably wrong, so the CAS controls cannot pass vacuously.
use atto_conformance_cbc_cache_sqlite_v1::{publish, TempDir};
use rusqlite::{params, Connection};

fn fresh(tag: &str) -> (TempDir, Connection) {
    let d = TempDir::new(tag);
    let c = Connection::open(d.db()).unwrap();
    c.execute_batch(
        "CREATE TABLE cache(generation INTEGER NOT NULL, evidence TEXT NOT NULL);
         INSERT INTO cache VALUES(0,'initial');",
    )
    .unwrap();
    (d, c)
}

#[test]
fn defect_unconditional_update_lets_stale_writer_win() {
    let (_d, c) = fresh("defect-uncond");
    // Defective publish: no generation predicate.
    let bad = |cand: &str| {
        c.execute(
            "UPDATE cache SET generation=generation+1, evidence=?1",
            params![cand],
        )
        .unwrap()
            == 1
    };
    assert!(bad("1"));
    assert!(bad("stale"), "defect: stale writer is accepted");
    let ev: String = c
        .query_row("SELECT evidence FROM cache", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ev, "stale", "defect overwrites committed evidence");
    // The real rule rejects the same stale attempt.
    let (_d2, c2) = fresh("defect-ok");
    assert!(publish(&c2, 0, "1").unwrap());
    assert!(!publish(&c2, 0, "stale").unwrap());
}

#[test]
fn defect_read_uncommitted_reader_would_see_torn_publication() {
    // Without a snapshot (no BEGIN on the reader), the reader observes the new
    // generation mid-scenario, which the snapshot control forbids.
    let (d, w) = fresh("defect-snapshot");
    w.query_row("PRAGMA journal_mode=WAL", [], |r| r.get::<_, String>(0))
        .unwrap();
    let r = Connection::open(d.db()).unwrap();
    let before: i64 = r
        .query_row("SELECT generation FROM cache", [], |x| x.get(0))
        .unwrap();
    assert!(publish(&w, 0, "1").unwrap());
    let after: i64 = r
        .query_row("SELECT generation FROM cache", [], |x| x.get(0))
        .unwrap();
    assert_ne!(before, after, "autocommit reader is not snapshot-stable");
}
