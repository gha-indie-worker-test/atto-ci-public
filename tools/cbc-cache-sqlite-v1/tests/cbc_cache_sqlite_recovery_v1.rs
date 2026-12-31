//! Port of tests/cbc-cache-sqlite-recovery-v1.py: a writer process dies abruptly
//! (a) after BEGIN IMMEDIATE, (b) after an uncommitted UPDATE, (c) after COMMIT.
//! Only (c) may be visible; (a) and (b) must recover to the old generation.
use atto_conformance_cbc_cache_sqlite_v1::{sqlite_version, TempDir};
use rusqlite::Connection;
use std::process::Command;

#[test]
fn process_interruption_checkpoints() {
    let d = TempDir::new("recovery");
    {
        let c = Connection::open(d.db()).unwrap();
        c.execute_batch(
            "create table cache(generation integer primary key, evidence text not null);
             insert into cache values(0,'old');",
        )
        .unwrap();
    }
    let mut passed = 0;
    for stage in 0..3u8 {
        let st = Command::new(env!("CARGO_BIN_EXE_cbc-cache-crash-child"))
            .arg(d.db())
            .arg(stage.to_string())
            .status()
            .expect("spawn child");
        assert!(st.success(), "child stage {stage} failed: {st}");
        let c = Connection::open(d.db()).unwrap();
        let rows: Vec<(i64, String)> = c
            .prepare("select * from cache")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        let expected = if stage == 2 {
            vec![(1, "new".to_string())]
        } else {
            vec![(0, "old".to_string())]
        };
        assert_eq!(rows, expected, "stage {stage}");
        passed += 1;
    }
    assert_eq!(passed, 3);
    println!(
        "3/3 process interruption checkpoints passed {}",
        sqlite_version()
    );
}
