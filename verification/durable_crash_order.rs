// Standalone bounded model; rustc --test durable_crash_order.rs -o model && ./model
// Abstract stable writes, not a filesystem or compiler test.
fn violations(cow: bool, weak: bool) -> usize {
    // bits: data stable, commit/root stable, acknowledgement
    let mut bad = 0;
    let mut seen = [false; 8];
    let mut work = vec![0usize];
    while let Some(s) = work.pop() {
        if seen[s] { continue; }
        seen[s] = true;
        let data = s & 1 != 0;
        let commit = s & 2 != 0;
        let ack = s & 4 != 0;
        // A crash drops volatile state; stable root/commit must reference stable data.
        if (commit && !data) || (ack && !(commit && data)) { bad += 1; }
        if !data { work.push(s | 1); }
        if !commit && (data || (weak && cow)) { work.push(s | 2); }
        if !ack && (commit || (weak && !cow)) { work.push(s | 4); }
    }
    bad
}
#[test] fn wal_order() { assert_eq!(violations(false, false), 0); }
#[test] fn cow_order() { assert_eq!(violations(true, false), 0); }
#[test] fn early_ack_mutant() { assert!(violations(false, true) > 0); }
#[test] fn early_root_mutant() { assert!(violations(true, true) > 0); }
