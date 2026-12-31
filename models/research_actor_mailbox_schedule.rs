//! Host-only schedule oracle: two senders, two ordered messages each,
//! one FIFO mailbox, one receiver, capacity 1 or 2. No weak memory,
//! cancellation, actor restart, distributed transport or guest proof.
//! Includes a separate bounded close/retry model with immediate settlement.
use std::collections::{BTreeSet, VecDeque};

#[derive(Clone, Debug, Default)]
struct State {
    sent: [u8; 2],
    queue: VecDeque<(u8, u8)>,
    accepted: Vec<(u8, u8)>,
    received: Vec<(u8, u8)>,
}

fn step(s: &State, action: u8, cap: usize, lifo_mutant: bool) -> Option<State> {
    let mut n = s.clone();
    match action {
        0 | 1 => {
            let i = usize::from(action);
            if n.sent[i] == 2 || n.queue.len() >= cap {
                return None;
            }
            let message = (action, n.sent[i]);
            n.sent[i] += 1;
            n.queue.push_back(message);
            n.accepted.push(message);
        }
        2 => {
            let message = if lifo_mutant {
                n.queue.pop_back()?
            } else {
                n.queue.pop_front()?
            };
            n.received.push(message);
        }
        _ => return None,
    }
    Some(n)
}

fn visit(
    state: State,
    path: &mut Vec<u8>,
    cap: usize,
    mutant: bool,
    traces: &mut BTreeSet<Vec<u8>>,
) -> bool {
    assert!(state.queue.len() <= cap);
    assert_eq!(state.accepted.len(), state.received.len() + state.queue.len());
    assert_eq!(state.accepted.iter().copied().collect::<BTreeSet<_>>().len(), state.accepted.len());
    if path.len() == 8 {
        assert_eq!(state.sent, [2, 2]);
        assert!(state.queue.is_empty());
        traces.insert(path.clone());
        return state.accepted == state.received;
    }
    let mut invariant = true;
    for action in 0..3 {
        if let Some(next) = step(&state, action, cap, mutant) {
            path.push(action);
            invariant &= visit(next, path, cap, mutant, traces);
            path.pop();
        }
    }
    invariant
}

/// Independent declarative oracle: prefix counts, no mailbox implementation.
fn legal(schedule: &[u8], cap: usize) -> bool {
    let mut count = [0usize; 3];
    for &action in schedule {
        count[usize::from(action)] += 1;
        let sent = count[0] + count[1];
        if count[0] > 2 || count[1] > 2 || count[2] > sent || sent - count[2] > cap {
            return false;
        }
    }
    count == [2, 2, 4]
}

#[test]
fn all_bounded_mailbox_schedules_equal_declarative_oracle() {
    for cap in [1, 2] {
        let mut expected = BTreeSet::new();
        for code in 0u32..3u32.pow(8) {
            let mut n = code;
            let mut path = Vec::new();
            for _ in 0..8 {
                path.push((n % 3) as u8);
                n /= 3;
            }
            if legal(&path, cap) {
                expected.insert(path);
            }
        }
        let mut actual = BTreeSet::new();
        assert!(visit(State::default(), &mut Vec::new(), cap, false, &mut actual));
        assert!(!actual.is_empty());
        assert_eq!(actual, expected);
        println!("capacity={cap} complete_schedules={}", actual.len());
    }
}

#[test]
fn lifo_mutant_is_detected_at_capacity_two() {
    let mut actual = BTreeSet::new();
    assert!(!visit(State::default(), &mut Vec::new(), 2, true, &mut actual));
    assert!(!actual.is_empty());
}


// Closed bounded abstraction: close prevents new DATA admission but permits
// draining accepted FIFO items. A receive settles immediately in this model.
// This is NOT the full STOP/CONTROL, selective-receive or in-flight protocol.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Outcome {
    Admit((u8, u8)),
    Closed,
    Exhausted,
    Full,
    Receive((u8, u8)),
    Empty,
    Close,
    AlreadyClosed,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mutation {
    None,
    AdmitAfterClose,
    ConsumeOnFull,
    Lifo,
    ReopenOnClose,
}

#[derive(Default)]
struct AttemptState {
    mailbox: State,
    closed: bool,
}

impl AttemptState {
    fn attempt(&mut self, action: u8, cap: usize, mutation: Mutation) -> Outcome {
        let s = &mut self.mailbox;
        match action {
            0 | 1 => {
                let sender = usize::from(action);
                if self.closed && mutation != Mutation::AdmitAfterClose {
                    return Outcome::Closed;
                }
                if s.sent[sender] == 2 {
                    return Outcome::Exhausted;
                }
                if s.queue.len() == cap {
                    if mutation == Mutation::ConsumeOnFull {
                        s.sent[sender] += 1;
                    }
                    return Outcome::Full;
                }
                let message = (action, s.sent[sender]);
                s.sent[sender] += 1;
                s.accepted.push(message);
                s.queue.push_back(message);
                Outcome::Admit(message)
            }
            2 => {
                let message = if mutation == Mutation::Lifo {
                    s.queue.pop_back()
                } else {
                    s.queue.pop_front()
                };
                match message {
                    Some(message) => {
                        s.received.push(message);
                        Outcome::Receive(message)
                    }
                    None => Outcome::Empty,
                }
            }
            3 => {
                if self.closed {
                    if mutation == Mutation::ReopenOnClose {
                        self.closed = false;
                    }
                    Outcome::AlreadyClosed
                } else {
                    self.closed = true;
                    Outcome::Close
                }
            }
            _ => unreachable!("closed action alphabet"),
        }
    }
}

/// Declarative prefix oracle: immutable admission order plus a delivery
/// cursor, no queue, no sender counters. Rejection preserves all state.
#[derive(Default)]
struct Prefix {
    accepted: Vec<(u8, u8)>,
    delivered: usize,
    closed: bool,
}

impl Prefix {
    fn sent(&self, sender: u8) -> u8 {
        self.accepted.iter().filter(|m| m.0 == sender).count() as u8
    }

    fn attempt(&mut self, action: u8, cap: usize) -> Outcome {
        match action {
            0 | 1 => {
                if self.closed {
                    return Outcome::Closed;
                }
                let count = self.sent(action);
                if count == 2 {
                    return Outcome::Exhausted;
                }
                if self.accepted.len() - self.delivered == cap {
                    return Outcome::Full;
                }
                let message = (action, count);
                self.accepted.push(message);
                Outcome::Admit(message)
            }
            2 => match self.accepted.get(self.delivered).copied() {
                Some(message) => {
                    self.delivered += 1;
                    Outcome::Receive(message)
                }
                None => Outcome::Empty,
            },
            3 => {
                if self.closed {
                    Outcome::AlreadyClosed
                } else {
                    self.closed = true;
                    Outcome::Close
                }
            }
            _ => unreachable!("closed action alphabet"),
        }
    }

    fn agrees(&self, actual: &AttemptState) -> bool {
        let s = &actual.mailbox;
        actual.closed == self.closed
            && s.sent == [self.sent(0), self.sent(1)]
            && s.accepted == self.accepted
            && s.received == self.accepted[..self.delivered]
            && s.queue.iter().copied().eq(self.accepted[self.delivered..].iter().copied())
    }
}

#[test]
fn bounded_close_and_retry_refines_prefix_oracle() {
    let mut traces = 0usize;
    let mut checks = 0usize;
    let mut counts = [0usize; 8];
    for cap in [1, 2] {
        for code in 0u32..4u32.pow(7) {
            let mut n = code;
            let mut actual = AttemptState::default();
            let mut oracle = Prefix::default();
            for _ in 0..7 {
                let action = (n % 4) as u8;
                n /= 4;
                let got = actual.attempt(action, cap, Mutation::None);
                assert_eq!(got, oracle.attempt(action, cap), "cap={cap} code={code}");
                assert!(oracle.agrees(&actual), "cap={cap} code={code}");
                counts[match got {
                    Outcome::Admit(_) => 0,
                    Outcome::Closed => 1,
                    Outcome::Exhausted => 2,
                    Outcome::Full => 3,
                    Outcome::Receive(_) => 4,
                    Outcome::Empty => 5,
                    Outcome::Close => 6,
                    Outcome::AlreadyClosed => 7,
                }] += 1;
                checks += 1;
            }
            traces += 1;
        }
    }
    assert_eq!(traces, 32_768);
    assert_eq!(checks, 229_376);
    assert_eq!(counts, [35_534, 57_900, 4_042, 17_212, 22_462, 34_882, 28_394, 28_950]);
    println!("CLOSE_RETRY_PASS traces={traces} prefixes={checks} outcomes={counts:?}");
}

#[test]
fn bounded_close_and_retry_detects_all_four_mutations() {
    let mut detected = 0;
    for mutation in [
        Mutation::AdmitAfterClose,
        Mutation::ConsumeOnFull,
        Mutation::Lifo,
        Mutation::ReopenOnClose,
    ] {
        let mut witness = false;
        'search: for cap in [1, 2] {
            for code in 0u32..4u32.pow(7) {
                let mut n = code;
                let mut actual = AttemptState::default();
                let mut oracle = Prefix::default();
                for _ in 0..7 {
                    let action = (n % 4) as u8;
                    n /= 4;
                    if actual.attempt(action, cap, mutation) != oracle.attempt(action, cap)
                        || !oracle.agrees(&actual)
                    {
                        witness = true;
                        break 'search;
                    }
                }
            }
        }
        assert!(witness);
        detected += 1;
    }
    assert_eq!(detected, 4);
    println!("CLOSE_RETRY_MUTATIONS_PASS detected={detected}");
}
