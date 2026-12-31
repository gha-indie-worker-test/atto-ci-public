//! Child process for the interruption-recovery control. It opens the cache,
//! takes a write transaction, optionally updates and optionally commits, then
//! exits abruptly via `process::exit`, which skips destructors (the Rust
//! analogue of Python's `os._exit`). The connection is never closed cleanly.
use rusqlite::Connection;

fn main() {
    let mut args = std::env::args().skip(1);
    let db = args.next().expect("db path");
    let stage: u8 = args.next().expect("stage").parse().expect("stage 0..=2");
    let c = Connection::open(db).expect("open");
    c.execute_batch("BEGIN IMMEDIATE").expect("begin");
    if stage >= 1 {
        c.execute("UPDATE cache SET generation=1, evidence='new'", [])
            .expect("update");
    }
    if stage == 2 {
        c.execute_batch("COMMIT").expect("commit");
    }
    std::process::exit(0);
}
