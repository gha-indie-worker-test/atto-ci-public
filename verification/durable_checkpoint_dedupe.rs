// Bounded single-operation model; not a filesystem implementation.
fn explore(weak: bool) -> (usize, usize) {
    use std::collections::HashSet;
    let mut seen = HashSet::new();
    let mut pending = vec![(false,false,false,0u8)];
    let mut bad = 0;
    while let Some(s) = pending.pop() {
        if !seen.insert(s) { continue; }
        let (log, checkpoint, dedupe, count) = s;
        if count > 1 { bad += 1; continue; }
        if !log && !dedupe { pending.push((true,checkpoint,true,count+1)); }
        if log && !checkpoint { pending.push((log,true,dedupe,count)); }
        if checkpoint && log { pending.push((false,checkpoint,!weak && dedupe,count)); }
    }
    (seen.len(),bad)
}
#[test] fn retains_identity() { assert_eq!(explore(false),(4,0)); }
#[test] fn detects_lost_identity() { assert_eq!(explore(true),(5,1)); }
