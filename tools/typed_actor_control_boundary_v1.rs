//! Source-only typed DATA vs supervisor CONTROL admission model.
//! This is not a compiled Atto guest, physical Worker test, or security proof.
#![forbid(unsafe_code)]
use std::{collections::BTreeSet, fs};

const PATH: &str = "contracts/typed-actor-control-boundary-v1.tsv";
const CASES: [(&str, &str, &str, &str); 8] = [
    ("CONTROL-001", "APP_DATA_CANNOT_ASSERT_CONTROL", "DENY", "HOST_ONLY"),
    ("CONTROL-002", "FOREIGN_WORKER_TERMINAL_NOTICE", "DENY", "HOST_ONLY"),
    ("CONTROL-003", "STALE_GENERATION_TERMINAL_NOTICE", "DENY", "HOST_ONLY"),
    ("CONTROL-004", "REPLAYED_TERMINAL_NOTICE", "DENY", "HOST_ONLY"),
    ("CONTROL-005", "HIDDEN_SYMBOL_OR_ACCESSOR_FIELDS", "DENY", "HOST_ONLY"),
    ("CONTROL-006", "PROXY_DESCRIPTOR_VALUE_SNAPSHOT", "DENY_LATE_GET", "HOST_ONLY"),
    ("CONTROL-007", "FULL_DATA_QUEUE_SUPERVISOR_CONTROL", "CONTROL_PRIORITY", "GUEST_REQUIRED"),
    ("CONTROL-008", "FORCED_TERMINATION_NO_GUEST_RECOVER", "SEPARATE_HOST_FAULT", "GUEST_REQUIRED"),
];

fn verify() -> Result<(), String> {
    let content = fs::read_to_string(PATH).map_err(|err| err.to_string())?;
    let mut lines = content.lines();
    if lines.next() != Some("# id\tboundary\ttarget\tstatus\tevidence_kind") {
        return Err("unexpected schema header".into());
    }
    let mut ids = BTreeSet::new();
    for (i, line) in lines.enumerate() {
        let cols: Vec<_> = line.split('\t').collect();
        if cols.len() != 5 || i >= CASES.len() {
            return Err("wrong registry arity/length".into());
        }
        let (id, boundary, result, evidence) = CASES[i];
        if cols[0] != id || cols[1] != boundary || cols[2] != result ||
            cols[3] != "NOT_EXECUTED" || cols[4] != evidence {
            return Err(format!("case {} mutated or falsely promoted", i + 1));
        }
        if !ids.insert(id) {
            return Err("duplicate case ID".into());
        }
    }
    if ids.len() != CASES.len() {
        return Err("missing CONTROL cases".into());
    }
    Ok(())
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Lane { ApplicationData, SupervisorControl, HostFault }
#[derive(Clone, Copy, Debug)]
struct Context {
    actual_worker: u64,
    expected_worker: u64,
    generation: u64,
    expected_generation: u64,
    sequence: u64,
    terminal_already_seen: bool,
    exact_own_data_snapshot: bool,
    bound_host_authority: bool,
    data_queue_full: bool,
}
fn admit(lane: Lane, c: Context) -> Result<&'static str, &'static str> {
    if lane == Lane::HostFault { return Ok("SEPARATE_HOST_FAULT"); }
    if lane == Lane::ApplicationData { return Err("DATA_CANNOT_ASSERT_CONTROL"); }
    if c.actual_worker != c.expected_worker || !c.bound_host_authority {
        return Err("FOREIGN_WORKER");
    }
    if c.generation != c.expected_generation { return Err("STALE_GENERATION"); }
    if c.terminal_already_seen || c.sequence != 0 { return Err("REPLAY"); }
    if !c.exact_own_data_snapshot { return Err("FORGED_SHAPE"); }
    // CONTROL priority is independent of application DATA occupancy.
    let _ = c.data_queue_full;
    Ok("CONTROL_PRIORITY")
}
fn baseline() -> Context {
    Context {
        actual_worker: 7, expected_worker: 7,
        generation: 3, expected_generation: 3,
        sequence: 0, terminal_already_seen: false,
        exact_own_data_snapshot: true, bound_host_authority: true,
        data_queue_full: false
    }
}
fn main() {
    match verify() {
        Ok(()) => println!("8 CONTROL SOURCE_ONLY target cases, guest=NOT_EXECUTED"),
        Err(err) => { eprintln!("{err}"); std::process::exit(1); }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn registry_status_must_not_claim_any_executed_guest() {
        verify().unwrap();
    }
    #[test] fn typed_data_cannot_be_escalated_by_sender_claim() {
        assert_eq!(admit(Lane::ApplicationData, baseline()), Err("DATA_CANNOT_ASSERT_CONTROL"));
    }
    #[test] fn worker_and_privilege_must_be_physically_bound() {
        let mut c = baseline();
        c.actual_worker = 9;
        assert_eq!(admit(Lane::SupervisorControl, c), Err("FOREIGN_WORKER"));
        c = baseline(); c.bound_host_authority = false;
        assert_eq!(admit(Lane::SupervisorControl, c), Err("FOREIGN_WORKER"));
    }
    #[test] fn generation_and_single_use_replay_fence() {
        let mut c = baseline(); c.generation = 2;
        assert_eq!(admit(Lane::SupervisorControl, c), Err("STALE_GENERATION"));
        c = baseline(); c.terminal_already_seen = true;
        assert_eq!(admit(Lane::SupervisorControl, c), Err("REPLAY"));
        c = baseline(); c.sequence = 1;
        assert_eq!(admit(Lane::SupervisorControl, c), Err("REPLAY"));
    }
    #[test] fn descriptor_validation_cannot_be_skipped() {
        let mut c = baseline(); c.exact_own_data_snapshot = false;
        assert_eq!(admit(Lane::SupervisorControl, c), Err("FORGED_SHAPE"));
    }
    #[test] fn data_backpressure_cannot_starve_supervisor_control_in_model() {
        let mut c = baseline(); c.data_queue_full = true;
        assert_eq!(admit(Lane::SupervisorControl, c), Ok("CONTROL_PRIORITY"));
    }
    #[test] fn forced_worker_failure_does_not_forge_guest_cleanup() {
        assert_eq!(admit(Lane::HostFault, baseline()), Ok("SEPARATE_HOST_FAULT"));
    }
}


// A separate stateful reference oracle; no real runtime authority or guest execution.
// Keys include generation even when the same numeric turn ID is reused.
#[cfg(test)]
mod settlement_model {
    use std::collections::{BTreeMap, VecDeque};

    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    struct Turn(u64, u64); // generation, turn id

    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    enum Disposition { Queued, Running, Completed, Failed, Discarded }

    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    enum Phase { Live, Pending, Retired }

    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
    struct Notice { parent: u64, child: u64, turn: Turn }

    #[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
    struct Model {
        generation: u64,
        next: u64,
        phase: Phase,
        queue: VecDeque<Turn>,
        running: Option<Turn>,
        pending: Option<Notice>,
        ledger: BTreeMap<Turn, Disposition>,
    }

    impl Model {
        fn new() -> Self {
            Self { generation: 1, next: 1, phase: Phase::Live,
                queue: VecDeque::new(), running: None, pending: None,
                ledger: BTreeMap::new() }
        }

        // Application 'Panic' is an ordinary variant of the correct nominal
        // family; the tag has no influence on lifecycle or CONTROL authority.
        fn send(&mut self, generation: u64, family: u64, _panic_named_data: bool) -> bool {
            if self.phase != Phase::Live || generation != self.generation ||
                family != 17 || self.queue.len() >= 2 { return false; }
            let Some(next) = self.next.checked_add(1) else { return false; };
            let key = Turn(generation, self.next);
            if self.ledger.contains_key(&key) { return false; }
            self.next = next;
            self.queue.push_back(key);
            self.ledger.insert(key, Disposition::Queued);
            true
        }

        fn start(&mut self) -> bool {
            if self.phase != Phase::Live || self.running.is_some() { return false; }
            let Some(key) = self.queue.pop_front() else { return false; };
            self.running = Some(key);
            self.ledger.insert(key, Disposition::Running);
            true
        }

        fn complete(&mut self, key: Turn) -> bool {
            if self.phase != Phase::Live || self.running != Some(key) ||
                key.0 != self.generation { return false; }
            self.running = None;
            self.ledger.insert(key, Disposition::Completed);
            true
        }

        // Model input 'host' represents an out-of-band authority check, NOT
        // a field accepted from a serialized message.
        fn panic(&mut self, notice: Notice, host: bool) -> bool {
            if !host || notice.parent != 5 || notice.child != 7 ||
                notice.turn.0 != self.generation || self.phase != Phase::Live ||
                self.running != Some(notice.turn) { return false; }
            self.running = None;
            self.ledger.insert(notice.turn, Disposition::Failed);
            while let Some(key) = self.queue.pop_front() {
                self.ledger.insert(key, Disposition::Discarded);
            }
            self.pending = Some(notice);
            self.phase = Phase::Pending;
            true
        }

        fn dispatch(&mut self, notice: Notice, host: bool) -> bool {
            if !host || self.phase != Phase::Pending ||
                self.pending != Some(notice) { return false; }
            self.pending = None;
            self.phase = Phase::Retired;
            true
        }

        fn restart(&mut self) -> bool {
            if self.phase != Phase::Retired { return false; }
            let Some(generation) = self.generation.checked_add(1) else { return false; };
            self.generation = generation;
            self.next = 1;
            self.phase = Phase::Live;
            true
        }

        fn invariant(&self) {
            assert!(self.queue.len() <= 2);
            assert_eq!(self.pending.is_some(), self.phase == Phase::Pending);
            if self.phase != Phase::Live {
                assert!(self.queue.is_empty() && self.running.is_none());
            }
            for (key, disposition) in &self.ledger {
                assert_eq!(*disposition == Disposition::Queued, self.queue.contains(key));
                assert_eq!(*disposition == Disposition::Running, self.running == Some(*key));
                if key.0 != self.generation {
                    assert!(matches!(disposition, Disposition::Completed |
                        Disposition::Failed | Disposition::Discarded));
                }
            }
            for key in &self.queue {
                assert_eq!(self.ledger.get(key), Some(&Disposition::Queued));
            }
            if let Some(key) = self.running {
                assert_eq!(self.ledger.get(&key), Some(&Disposition::Running));
            }
        }
    }

    fn notice(turn: Turn) -> Notice { Notice { parent: 5, child: 7, turn } }

    #[test]
    fn panic_named_data_is_not_control_and_nominal_family_is_checked() {
        let mut m = Model::new();
        let before = m.clone();
        assert!(!m.send(1, 18, true));
        assert_eq!(m, before);
        assert!(m.send(1, 17, true));
        assert!(m.start());
        assert!(m.pending.is_none());
        assert!(m.complete(Turn(1, 1)));
        assert_eq!(m.ledger.get(&Turn(1, 1)), Some(&Disposition::Completed));
        m.invariant();
    }

    #[test]
    fn full_queue_panic_settles_once_and_reused_turn_id_is_generation_fenced() {
        let mut m = Model::new();
        assert!(m.send(1, 17, false) && m.start());
        assert!(m.send(1, 17, false) && m.send(1, 17, true));
        assert!(!m.send(1, 17, false));
        let n = notice(Turn(1, 1));
        let before = m.clone();
        assert!(!m.panic(n, false));
        assert!(!m.panic(Notice { parent: 9, ..n }, true));
        assert!(!m.panic(Notice { child: 9, ..n }, true));
        assert_eq!(m, before);
        assert!(m.panic(n, true));
        assert_eq!(m.ledger.get(&Turn(1, 1)), Some(&Disposition::Failed));
        assert_eq!(m.ledger.get(&Turn(1, 2)), Some(&Disposition::Discarded));
        assert_eq!(m.ledger.get(&Turn(1, 3)), Some(&Disposition::Discarded));
        let pending = m.clone();
        assert!(!m.start() && !m.restart() && !m.panic(n, true));
        assert!(!m.dispatch(n, false));
        assert_eq!(m, pending);
        assert!(m.dispatch(n, true));
        assert!(!m.dispatch(n, true));
        assert!(m.restart());
        assert!(m.send(2, 17, false) && m.start());
        let replacement = m.clone();
        assert!(!m.complete(Turn(1, 1)) && !m.panic(n, true) && !m.dispatch(n, true));
        assert_eq!(m, replacement);
        assert!(m.complete(Turn(2, 1)));
        assert_eq!(m.ledger.get(&Turn(1, 1)), Some(&Disposition::Failed));
        assert_eq!(m.ledger.get(&Turn(2, 1)), Some(&Disposition::Completed));
        m.invariant();
    }

    // Enumerate all action sequences of length 6 including illegal/stale/foreign
    // operations. A rejected operation must be an identity transition.
    #[test]
    fn bounded_transition_exploration_preserves_accounting_and_denial_atomicity() {
        fn explore(m: Model, depth: usize, count: &mut usize) {
            m.invariant();
            if depth == 0 { *count += 1; return; }
            let g = m.generation;
            let current = m.running.unwrap_or(Turn(g, 1));
            let n = notice(current);
            for action in 0..10 {
                let mut next = m.clone();
                let ok = match action {
                    0 => next.send(g, 17, false),
                    1 => next.send(g, 17, true),
                    2 => next.send(g, 18, true),
                    3 => next.start(),
                    4 => next.complete(current),
                    5 => next.panic(n, true),
                    6 => next.panic(n, false),
                    7 => next.dispatch(next.pending.unwrap_or(n), true),
                    8 => next.restart(),
                    _ => next.complete(Turn(g.saturating_sub(1), current.1)),
                };
                if !ok { assert_eq!(next, m); }
                for (key, old) in &m.ledger {
                    if matches!(old, Disposition::Completed | Disposition::Failed | Disposition::Discarded) {
                        assert_eq!(next.ledger.get(key), Some(old));
                    }
                }
                explore(next, depth - 1, count);
            }
        }
        let mut count = 0;
        explore(Model::new(), 6, &mut count);
        assert_eq!(count, 1_000_000);
    }

    // Unlike the length-six path test, this reaches two complete restarts.
    // Deduplicate structurally equal states at each depth, not across depths.
    #[test]
    fn deep_state_exploration_reaches_generation_three_and_checks_authority() {
        use std::collections::BTreeSet;
        let mut layer = BTreeSet::from([Model::new()]);
        let mut max_generation = 1;
        let mut transitions = 0usize;
        for _ in 0..12 {
            let mut next_layer = BTreeSet::new();
            for m in &layer {
                let g = m.generation;
                let current = m.running.unwrap_or(Turn(g, 1));
                let old = Turn(g.saturating_sub(1), current.1);
                let n = notice(current);
                let pending = m.pending.unwrap_or(n);
                for action in 0..15 {
                    let mut next = m.clone();
                    let ok = match action {
                        0 => next.send(g, 17, false),
                        1 => next.send(g, 17, true),
                        2 => next.send(g, 18, true),
                        3 => next.send(old.0, 17, false),
                        4 => next.start(),
                        5 => next.complete(current),
                        6 => next.complete(old),
                        7 => next.panic(n, true),
                        8 => next.panic(n, false),
                        9 => next.panic(Notice { parent: 9, ..n }, true),
                        10 => next.panic(Notice { child: 9, ..n }, true),
                        11 => next.dispatch(pending, true),
                        12 => next.dispatch(pending, false),
                        13 => next.dispatch(notice(old), true),
                        _ => next.restart(),
                    };
                    transitions += 1;
                    // Independent expectations prevent a vacuous deny-all model.
                    let expected = match action {
                        0 | 1 => m.phase == Phase::Live && m.queue.len() < 2,
                        4 => m.phase == Phase::Live && m.running.is_none() && !m.queue.is_empty(),
                        5 | 7 => m.phase == Phase::Live && m.running == Some(current),
                        11 => m.phase == Phase::Pending,
                        14 => m.phase == Phase::Retired,
                        _ => false,
                    };
                    assert_eq!(ok, expected, "action {action} at {m:?}");
                    if !ok { assert_eq!(&next, m); }
                    if ok && action <= 1 {
                        assert_eq!(next.phase, Phase::Live);
                        assert!(next.pending.is_none());
                    }
                    if let Some(n) = next.pending {
                        assert_eq!(next.ledger.get(&n.turn), Some(&Disposition::Failed));
                    }
                    next.invariant();
                    for (key, disposition) in &m.ledger {
                        if matches!(disposition, Disposition::Completed |
                            Disposition::Failed | Disposition::Discarded) {
                            assert_eq!(next.ledger.get(key), Some(disposition));
                        }
                    }
                    max_generation = max_generation.max(next.generation);
                    next_layer.insert(next);
                }
            }
            layer = next_layer;
        }
        assert_eq!(max_generation, 3);
        assert!(layer.iter().any(|m| m.generation == 3 && m.running.is_some()));
        assert!(transitions > 1_000);
        println!("depth=12 transitions={transitions} final_states={} max_generation={max_generation}",
            layer.len());
    }
}
