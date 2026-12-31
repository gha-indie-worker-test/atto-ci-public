//! Shared helpers for the CBC14 proof-cache SQLite controls.
//! These are host-side storage controls, not Atto guest execution.

use rusqlite::{params, Connection};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

/// A unique scratch directory under the system temp dir, removed on drop.
pub struct TempDir(pub PathBuf);

impl TempDir {
    pub fn new(tag: &str) -> Self {
        static N: AtomicU64 = AtomicU64::new(0);
        let p = std::env::temp_dir().join(format!(
            "atto-cbc-cache-{tag}-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&p).expect("create temp dir");
        TempDir(p)
    }
    pub fn db(&self) -> PathBuf {
        self.0.join("cache.db")
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Compare-and-swap publication: advance the generation only if it still equals
/// `expected`. Returns true when exactly one row was published.
pub fn publish(c: &Connection, expected: i64, candidate: &str) -> rusqlite::Result<bool> {
    c.execute_batch("BEGIN IMMEDIATE")?;
    let r = c.execute(
        "UPDATE cache SET generation=generation+1, evidence=?1 WHERE generation=?2",
        params![candidate, expected],
    );
    match r {
        Ok(n) => {
            c.execute_batch("COMMIT")?;
            Ok(n == 1)
        }
        Err(e) => {
            let _ = c.execute_batch("ROLLBACK");
            Err(e)
        }
    }
}

pub fn sqlite_version() -> &'static str {
    rusqlite::version()
}
