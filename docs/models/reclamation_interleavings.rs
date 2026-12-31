//! One shared slot, two single-use readers. Run with rustc --test --edition=2021.
//! The absolute serial is ghost history. Only visible tags enter validation.
//! Delayed publication is a litmus abstraction, not a hardware memory model.
use std::collections::{HashSet, VecDeque};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Reader { Idle, Seen(u8), Buffered(u8), Invisible(u8), Published(u8), Active(u8), Cancelling(u8), Done }
use Reader::*;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Slot { Live, Retired, Free }
use Slot::*;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct State { slot: Slot, serial: u8, readers: [Reader; 2] }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Mode { Normal, AddressOnly, EarlyCancel, EarlyFree, Wrap, Delayed, FlushBeforeValidate }
use Mode::*;

impl State {
    fn tag(self) -> u8 { self.serial % 3 }

    fn unsafe_access(self) -> bool {
        self.readers.iter().any(|r| match *r {
            Invisible(g) | Active(g) | Cancelling(g) => self.slot == Free || g != self.serial,
            _ => false,
        })
    }

    fn successors(self, mode: Mode) -> Vec<Self> {
        let mut next = Vec::new();
        for (i, phase) in self.readers.into_iter().enumerate() {
            let mut step = |p| {
                let mut t = self;
                t.readers[i] = p;
                next.push(t);
            };
            match phase {
                Idle if self.slot == Live && self.serial < 3 => step(Seen(self.tag())),
                Seen(g) => {
                    step(if matches!(mode, Delayed | FlushBeforeValidate) {
                        Buffered(g)
                    } else { Published(g) });
                    step(Done);
                }
                Buffered(g) => {
                    step(Published(g));
                    if mode == Delayed && self.slot == Live && self.tag() == g {
                        // Validation succeeds before the guard is visible to the writer.
                        // Represent invisible active access separately below.
                        step(Invisible(g));
                    }
                    step(Done);
                }
                Invisible(g) => { step(Active(g)); step(Done); }
                Published(g) => {
                    let valid = self.slot == Live && (mode == AddressOnly || self.tag() == g);
                    step(if valid { Active(g) } else { Done });
                    step(Done);
                }
                Active(g) => { step(Cancelling(g)); step(Done); }
                Cancelling(_) => step(Done),
                Idle | Done => {}
            }
        }
        let protected = self.readers.iter().any(|r| match *r {
            Published(g) => g == self.tag(),
            Active(g) => mode != EarlyFree && g == self.tag(),
            Cancelling(g) => mode != EarlyCancel && g == self.tag(),
            _ => false,
        });
        match self.slot {
            Live => next.push(Self { slot: Retired, ..self }),
            Retired if !protected => next.push(Self { slot: Free, ..self }),
            Free if self.serial < 2 || (mode == Wrap && self.serial == 2) =>
                next.push(Self { slot: Live, serial: self.serial + 1, ..self }),
            _ => {}
        }
        next
    }
}

fn explore(mode: Mode) -> Result<(usize, usize, usize), Vec<State>> {
    let initial = State { slot: Live, serial: 0, readers: [Idle; 2] };
    let mut queue = VecDeque::from([vec![initial]]);
    let mut seen = HashSet::from([initial]);
    let (mut edges, mut leaves) = (0, 0);
    while let Some(path) = queue.pop_front() {
        let s = *path.last().unwrap();
        if s.unsafe_access() { return Err(path); }
        let next = s.successors(mode);
        if next.is_empty() {
            assert_eq!(s.slot, Free);
            assert!(s.serial >= 2);
            assert!(s.readers.iter().all(|r| matches!(r, Idle | Done)));
            leaves += 1;
        }
        edges += next.len();
        for t in next {
            if seen.insert(t) {
                let mut witness = path.clone();
                witness.push(t);
                queue.push_back(witness);
            }
        }
    }
    Ok((seen.len(), edges, leaves))
}

#[test]
fn reference_counts() {
    assert_eq!(explore(Normal), Ok((516, 1823, 4)));
    let flushed = explore(FlushBeforeValidate).unwrap();
    println!("flush before validation {flushed:?}");
    assert_eq!(flushed, (846, 3224, 4));
}

#[test]
fn negative_controls() {
    for (mode, steps) in [(AddressOnly, 6), (EarlyCancel, 6), (EarlyFree, 5),
                          (Wrap, 12), (Delayed, 5)] {
        let trace = explore(mode).unwrap_err();
        println!("{mode:?} {trace:?}");
        assert_eq!(trace.len() - 1, steps, "{mode:?}");
        let last = trace.last().unwrap();
        assert!(last.unsafe_access());
        match mode {
            Wrap => assert_eq!(last.serial, 3),
            AddressOnly => assert_eq!(last.serial, 1),
            EarlyCancel => assert!(last.readers.contains(&Cancelling(0))),
            Delayed => assert!(last.readers.contains(&Invisible(0))),
            EarlyFree => assert!(last.readers.contains(&Active(0))),
            _ => unreachable!(),
        }
    }
}

#[test]
fn wrap_witness() {
    // Match the JSON replay's twelve transitions, including publication
    // after reclamation and validation only after the original tag returns.
    let expected = [
        (Live, 0, Idle),
        (Live, 0, Seen(0)),
        (Retired, 0, Seen(0)),
        (Free, 0, Seen(0)),
        (Free, 0, Published(0)),
        (Live, 1, Published(0)),
        (Retired, 1, Published(0)),
        (Free, 1, Published(0)),
        (Live, 2, Published(0)),
        (Retired, 2, Published(0)),
        (Free, 2, Published(0)),
        (Live, 3, Published(0)),
        (Live, 3, Active(0)),
    ].map(|(slot, serial, reader)| State { slot, serial, readers: [reader, Idle] });
    assert_eq!(explore(Wrap).unwrap_err(), expected);
    // Only reuse after exhaustion should distinguish this path from Normal.
    for pair in expected.windows(2) {
        let wraps = pair[0].serial == 2 && pair[1].serial == 3;
        assert_eq!(pair[0].successors(Normal).contains(&pair[1]), !wraps);
    }
}
