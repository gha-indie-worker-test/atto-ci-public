// HOST_ONLY: standalone Rust reference for one-shot terminal publication.
// No unsafe, heap allocation inside publish/read, or external dependencies.
// Requires a target supporting native Rust AtomicU64; not a guest or scheduler proof.
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};
use std::sync::Barrier;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Receipt {
    accepted: u64,
    successful: u64,
    failed: u64,
    abandoned: u64,
    code: u64,
    owner: u64,
}

impl Receipt {
    fn valid(self) -> bool {
        self.owner != 0
            && self.successful <= self.accepted
            && self.failed <= self.accepted - self.successful
            && self.abandoned == self.accepted - self.successful - self.failed
            && (self.code == 0 || self.failed != 0)
    }
}

const EMPTY: u8 = 0;
const WRITING: u8 = 1;
const PUBLISHED: u8 = 2;

struct Publication {
    state: AtomicU8,
    fields: [AtomicU64; 6],
}

impl Publication {
    fn new() -> Self {
        Self {
            state: AtomicU8::new(EMPTY),
            fields: std::array::from_fn(|_| AtomicU64::new(0)),
        }
    }

    // Caller supplies trusted physical quiescence. No authentication here.
    fn publish(&self, quiescent: bool, receipt: Receipt) -> bool {
        if !quiescent || !receipt.valid() {
            return false;
        }
        if self.state.compare_exchange(
            EMPTY, WRITING, Ordering::Relaxed, Ordering::Relaxed
        ).is_err() {
            return false;
        }
        let words = [
            receipt.accepted, receipt.successful, receipt.failed,
            receipt.abandoned, receipt.code, receipt.owner,
        ];
        for (field, word) in self.fields.iter().zip(words) {
            field.store(word, Ordering::Relaxed);
        }
        // Only the CAS winner writes, and there is no reset transition.
        self.state.store(PUBLISHED, Ordering::Release);
        true
    }

    fn read(&self) -> Option<Receipt> {
        if self.state.load(Ordering::Acquire) != PUBLISHED {
            return None;
        }
        // Publication's acquire/release edge orders all six immutable words.
        let [accepted, successful, failed, abandoned, code, owner] =
            std::array::from_fn(|i| self.fields[i].load(Ordering::Relaxed));
        Some(Receipt { accepted, successful, failed, abandoned, code, owner })
    }
}

fn main() {
    const ROUNDS: usize = 512;
    const PRODUCERS: usize = 4;
    const READERS: usize = 2;
    for _ in 0..ROUNDS {
        let p = Publication::new();
        let good = Receipt {
            accepted: 1, successful: 1, failed: 0,
            abandoned: 0, code: 0, owner: 1,
        };
        assert_eq!(p.read(), None);
        assert!(!p.publish(false, good));
        assert!(!p.publish(true, Receipt { failed: 1, ..good }));
        assert!(!p.publish(true, Receipt { code: 1, ..good }));
        assert!(!p.publish(true, Receipt { owner: 0, ..good }));
        assert_eq!(p.read(), None);
        let inputs: [Receipt; PRODUCERS] = std::array::from_fn(|i| Receipt {
            accepted: u64::MAX, successful: u64::MAX - i as u64 - 1,
            failed: 1, abandoned: i as u64,
            code: i as u64 + 1, owner: i as u64 + 1,
        });
        let start = Barrier::new(PRODUCERS + READERS + 1);
        let (wins, observed) = thread::scope(|scope| {
            let mut writers = Vec::with_capacity(PRODUCERS);
            let mut watchers = Vec::with_capacity(READERS);
            for input in inputs {
                let (gate, publication) = (&start, &p);
                writers.push(scope.spawn(move || {
                    gate.wait();
                    publication.publish(true, input)
                }));
            }
            for _ in 0..READERS {
                let (gate, publication) = (&start, &p);
                watchers.push(scope.spawn(move || {
                    gate.wait();
                    let deadline = Instant::now() + Duration::from_secs(5);
                    let receipt = loop {
                        if let Some(receipt) = publication.read() {
                            break receipt;
                        }
                        assert!(Instant::now() < deadline, "publication timeout");
                        thread::yield_now();
                    };
                    for _ in 0..32 {
                        assert_eq!(publication.read(), Some(receipt));
                    }
                    receipt
                }));
            }
            start.wait();
            let wins: Vec<bool> = writers.into_iter().map(|h| h.join().unwrap()).collect();
            let observed: Vec<Receipt> = watchers.into_iter().map(|h| h.join().unwrap()).collect();
            (wins, observed)
        });
        assert_eq!(wins.iter().filter(|&&won| won).count(), 1);
        let winner = wins.iter().position(|&won| won).unwrap();
        assert!(observed.iter().all(|r| *r == inputs[winner]));
        for input in inputs {
            assert!(!p.publish(true, input));
        }
        assert_eq!(p.read(), Some(inputs[winner]));
    }
    println!(
        "TERMINAL_PUBLICATION_PASS rounds={} contenders={} readers={} stable_reads={} late_denials={}",
        ROUNDS, ROUNDS * PRODUCERS, ROUNDS * READERS,
        ROUNDS * READERS * 32, ROUNDS * PRODUCERS
    );
}
