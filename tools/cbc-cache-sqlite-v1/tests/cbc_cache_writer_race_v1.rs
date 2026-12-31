//! Port of tests/cbc-cache-writer-race-v1.py: four writers released by a barrier
//! race to advance the same generation; exactly one wins and its evidence is
//! the one recorded.
use atto_conformance_cbc_cache_sqlite_v1::{sqlite_version, TempDir};
use rusqlite::{params, Connection};
use std::sync::{Arc, Barrier};
use std::time::Duration;

#[test]
fn four_writer_cas_race() {
    let d = TempDir::new("race");
    {
        let c = Connection::open(d.db()).unwrap();
        c.query_row("PRAGMA journal_mode=WAL", [], |r| r.get::<_, String>(0))
            .unwrap();
        c.execute_batch(
            "CREATE TABLE cache(id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER NOT NULL, evidence TEXT NOT NULL);
             INSERT INTO cache VALUES(1,0,'initial');",
        )
        .unwrap();
    }
    let (mut races, mut winners, mut stale) = (0, 0, 0);
    for g in 0..64i64 {
        let barrier = Arc::new(Barrier::new(4));
        let handles: Vec<_> = (0..4)
            .map(|i| {
                let (b, p) = (barrier.clone(), d.db());
                std::thread::spawn(move || -> usize {
                    let c = Connection::open(p).unwrap();
                    c.busy_timeout(Duration::from_secs(10)).unwrap();
                    b.wait();
                    c.execute_batch("BEGIN IMMEDIATE").unwrap();
                    let n = c
                        .execute(
                            "UPDATE cache SET generation=generation+1,evidence=?1 WHERE id=1 AND generation=?2",
                            params![i.to_string(), g],
                        )
                        .unwrap();
                    c.execute_batch("COMMIT").unwrap();
                    n
                })
            })
            .collect();
        let outcomes: Vec<usize> = handles.into_iter().map(|h| h.join().unwrap()).collect();
        assert_eq!(outcomes.iter().sum::<usize>(), 1, "exactly one winner");
        let winner = outcomes.iter().position(|&n| n == 1).unwrap();
        let c = Connection::open(d.db()).unwrap();
        let got: (i64, String) = c
            .query_row("SELECT generation,evidence FROM cache", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(got, (g + 1, winner.to_string()));
        races += 1;
        winners += 1;
        stale += 3;
    }
    println!(
        "{races} races; {winners} winners; {stale} stale writers; SQLite {}",
        sqlite_version()
    );
}
