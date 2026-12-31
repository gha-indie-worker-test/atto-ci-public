//! Bounded serial mailbox model. Run rustc --edition=2021 --test model.rs -o /tmp/retire && /tmp/retire
//! Two one-shot requests, one callback per request, one logical actor, two incarnations.
//! Closing cancels outstanding work synchronously but cannot drop its external pins.
//! The scheduler owes a wake even in the publication gap. An in-flight dispatch
//! must return its lease before physical reclamation. No timing or fairness claim.
use std::collections::{HashSet, VecDeque};
#[derive(Clone, Copy, Debug, Hash, Eq, PartialEq)]
enum Owner {
    Idle,
    Publishing,
    Ready,
    Dispatch,
}
use Owner::*;
#[derive(Clone, Copy, Debug, Hash, Eq, PartialEq)]
struct State {
    epoch: u8,
    live: bool,
    closing: bool,
    owner: Owner,
    accepted: u8,
    queued: u8,
    running: u8,
    pinned: u8,
    settled: u8,
    charged: i8,
    outcomes: u8,
}
#[derive(PartialEq, Clone, Copy, Debug)]
enum Fault {
    None,
    LoseRetry,
    EarlyRefund,
    DoubleSettle,
    Replay,
    UnfencedSend,
    Overbook,
}
use Fault::*;
impl State {
    fn check(self, cap: i8) -> Result<(), &'static str> {
        if self.charged > cap {
            return Err("overbook");
        }
        if self.charged != (self.queued | self.running | self.pinned).count_ones() as i8 {
            return Err("reservation");
        }
        if self.outcomes != self.settled.count_ones() as u8 {
            return Err("settlement");
        }
        if self.accepted != (self.queued | self.running | self.settled)
            || self.queued & self.running != 0
            || self.settled & (self.queued | self.running) != 0
        {
            return Err("partition");
        }
        if self.queued != 0 && self.owner == Idle {
            return Err("wake");
        }
        if self.closing && (self.queued | self.running) != 0 {
            return Err("admission");
        }
        if !self.live && (self.owner != Idle || self.pinned != 0 || self.charged != 0) {
            return Err("retirement");
        }
        Ok(())
    }
    fn next(self, cap: i8, f: Fault) -> Vec<Self> {
        let mut v = vec![];
        if !self.live {
            if self.epoch == 1 {
                v.push(Self {
                    epoch: 2,
                    live: true,
                    closing: false,
                    ..self
                });
            }
            return v;
        }
        if (!self.closing || f == UnfencedSend) && (self.charged < cap || f == Overbook) {
            for bit in [1, 2] {
                if self.accepted & bit == 0 {
                    v.push(Self {
                        accepted: self.accepted | bit,
                        queued: self.queued | bit,
                        charged: self.charged + 1,
                        owner: if self.owner == Idle {
                            Publishing
                        } else {
                            self.owner
                        },
                        ..self
                    });
                }
            }
        }
        if !self.closing {
            let pending = self.queued | self.running;
            v.push(Self {
                closing: true,
                queued: 0,
                running: 0,
                settled: self.settled | pending,
                outcomes: self.outcomes + pending.count_ones() as u8,
                charged: if f == EarlyRefund {
                    0
                } else {
                    self.pinned.count_ones() as i8
                },
                ..self
            });
        }
        match self.owner {
            Publishing => v.push(Self {
                owner: Ready,
                ..self
            }),
            Ready => {
                v.push(Self {
                    owner: Dispatch,
                    ..self
                });
                v.push(Self {
                    owner: if f == LoseRetry { Idle } else { Publishing },
                    ..self
                });
            }
            Dispatch if self.running == 0 => {
                if self.queued == 0 {
                    v.push(Self {
                        owner: Idle,
                        ..self
                    });
                } else {
                    let bit = self.queued & self.queued.wrapping_neg();
                    v.push(Self {
                        queued: self.queued ^ bit,
                        running: bit,
                        pinned: self.pinned | bit,
                        ..self
                    });
                }
            }
            _ => {}
        }
        for ticket_epoch in 1..=self.epoch {
            if ticket_epoch != self.epoch && f != Replay {
                continue;
            }
            for bit in [1, 2] {
                if self.pinned & bit != 0 {
                    if ticket_epoch != self.epoch {
                        v.push(Self {
                            charged: self.charged - 1,
                            ..self
                        });
                        continue;
                    }
                    let active = self.running == bit;
                    v.push(Self {
                        pinned: self.pinned ^ bit,
                        running: self.running & !bit,
                        settled: self.settled | bit,
                        charged: self.charged - 1,
                        outcomes: self.outcomes + u8::from(active || f == DoubleSettle),
                        ..self
                    });
                }
            }
        }
        if self.closing && self.owner == Idle && self.pinned == 0 {
            v.push(Self {
                live: false,
                ..self
            });
        }
        v
    }
}
fn explore(cap: i8, f: Fault) -> Result<usize, &'static str> {
    let initial = State {
        epoch: 1,
        live: true,
        closing: false,
        owner: Idle,
        accepted: 0,
        queued: 0,
        running: 0,
        pinned: 0,
        settled: 0,
        charged: 0,
        outcomes: 0,
    };
    let mut queue = VecDeque::from([initial]);
    let mut seen = HashSet::new();
    while let Some(s) = queue.pop_front() {
        if !seen.insert(s) {
            continue;
        }
        s.check(cap)?;
        let next = s.next(cap, f);
        if next.is_empty() && s.live {
            return Err("deadlock");
        }
        queue.extend(next);
    }
    assert!(seen
        .iter()
        .any(|s| s.epoch == 2 && !s.live && s.settled == 3));
    // Existential drainability, including the ready / failed-claim retry cycle.
    // A scheduler that retries forever need not progress.
    let mut drained: HashSet<State> = seen.iter().copied().filter(|s| !s.live).collect();
    loop {
        let before = drained.len();
        for &s in &seen {
            if s.next(cap, f)
                .iter()
                .any(|n| drained.contains(n) && n.epoch == s.epoch)
            {
                drained.insert(s);
            }
        }
        if before == drained.len() {
            break;
        }
    }
    if drained != seen {
        return Err("cannot drain");
    }
    Ok(seen.len())
}
#[test]
fn exhaustive() {
    for cap in [1, 2] {
        println!(
            "capacity {cap}: {} reachable states",
            explore(cap, None).unwrap()
        )
    }
}
#[test]
fn mutants() {
    for (fault, reason) in [
        (LoseRetry, "wake"),
        (EarlyRefund, "reservation"),
        (DoubleSettle, "settlement"),
        (Replay, "reservation"),
        (UnfencedSend, "admission"),
        (Overbook, "overbook"),
    ] {
        assert_eq!(explore(1, fault), Err(reason), "{fault:?}");
    }
}
