//! Bounded Loom model for packed versioned-borrow pins, publication and writer admission.
//! Research model only: not the production runtime, a full C++/JMM proof, or a liveness proof.
#[cfg(test)]
mod tests {
    use loom::sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering::*},
        Arc,
    };
    use loom::thread;

    const GEN_MASK: usize = 0x0f;
    const PIN_SHIFT: usize = 4;
    const PIN_BITS: usize = 4;
    const MAX_PINS: usize = (1 << PIN_BITS) - 1;
    const MAX_GENERATION: usize = 2;

    fn pin(slot: usize) -> usize { 1 << (PIN_SHIFT + slot * PIN_BITS) }
    fn pins(state: usize, slot: usize) -> usize {
        (state >> (PIN_SHIFT + slot * PIN_BITS)) & MAX_PINS
    }

    struct Shared {
        // Low nibble: generation. Following nibbles: pin counts for each slot.
        state: AtomicUsize,
        data: [AtomicUsize; 2],
        writer: AtomicBool,
    }

    impl Shared {
        fn new() -> Self {
            Self {
                state: AtomicUsize::new(0),
                data: [AtomicUsize::new(100), AtomicUsize::new(0)],
                writer: AtomicBool::new(false),
            }
        }

        fn generation(&self) -> usize { self.state.load(SeqCst) & GEN_MASK }

        fn check_active_payload(&self) {
            let state = self.state.load(SeqCst);
            let generation = state & GEN_MASK;
            assert_eq!(
                self.data[generation % 2].load(Relaxed),
                100 + generation,
                "snapshot identity"
            );
        }

        fn publish(&self) -> bool { self.publish_mode(false, false, true) }

        fn publish_mode(&self, early: bool, relaxed: bool, use_writer_gate: bool) -> bool {
            if use_writer_gate
                && self.writer.compare_exchange(false, true, Acquire, Relaxed).is_err()
            {
                return false; // bounded try-lock; caller/scheduler decides whether to retry
            }

            // Stage once from the active payload. With writer admission held, this
            // remains the correct base across reader-pin CAS retries. Without it,
            // two writers can stage from the same generation and lose one update.
            let initial = self.state.load(Acquire);
            let initial_generation = initial & GEN_MASK;
            if initial_generation >= MAX_GENERATION {
                if use_writer_gate { self.writer.store(false, Release); }
                return false;
            }
            let candidate = self.data[initial_generation % 2].load(Relaxed) + 1;
            thread::yield_now();

            let result = self.publish_staged(candidate, early, relaxed);
            if use_writer_gate {
                self.writer.store(false, Release);
            }
            result
        }

        fn publish_staged(&self, candidate: usize, early: bool, relaxed: bool) -> bool {
            for _ in 0..4 {
                let old = self.state.load(Acquire);
                let generation = old & GEN_MASK;
                if generation >= MAX_GENERATION {
                    return false;
                }
                let next = generation + 1;
                let slot = next % 2;
                if pins(old, slot) != 0 {
                    return false;
                }
                if !early {
                    self.data[slot].store(candidate, Relaxed);
                }
                thread::yield_now();

                let new = (old & !GEN_MASK) | next;
                let success = if relaxed {
                    self.state.compare_exchange(old, new, Relaxed, Relaxed).is_ok()
                } else {
                    self.state.compare_exchange(old, new, AcqRel, Acquire).is_ok()
                };
                if success {
                    if early {
                        thread::yield_now();
                        self.data[slot].store(candidate, Relaxed);
                    }
                    return true;
                }
            }
            false
        }

        fn read(&self, missing_pin: bool) -> bool {
            for _ in 0..4 {
                let old = self.state.load(Acquire);
                let generation = old & GEN_MASK;
                let slot = generation % 2;

                if !missing_pin {
                    if pins(old, slot) == MAX_PINS {
                        return false;
                    }
                    if self.state.compare_exchange(
                        old,
                        old + pin(slot),
                        AcqRel,
                        Acquire,
                    ).is_err() {
                        continue;
                    }
                }

                let expected = 100 + generation;
                assert_eq!(self.data[slot].load(Relaxed), expected, "snapshot identity");
                thread::yield_now();
                assert_eq!(self.data[slot].load(Relaxed), expected, "snapshot identity");

                if !missing_pin {
                    let prior = self.state.fetch_sub(pin(slot), Release);
                    assert!(pins(prior, slot) > 0, "reader pin underflow");
                }
                return true;
            }
            false
        }

        fn read_retry(&self) -> bool {
            for _ in 0..16 {
                if self.read(false) { return true; }
                thread::yield_now();
            }
            false
        }
    }

    #[test]
    fn reader_registration_and_publication_use_one_packed_atomic() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let writer = thread::spawn(move || { let _ = s.publish(); });
            let s = shared.clone();
            let reader = thread::spawn(move || { let _ = s.read_retry(); });
            writer.join().unwrap();
            reader.join().unwrap();
            let end = shared.state.load(SeqCst);
            assert_eq!(pins(end, 0) + pins(end, 1), 0);
            assert!((end & GEN_MASK) <= MAX_GENERATION);
            shared.check_active_payload();
        });
    }

    #[test]
    fn two_writers_serialize_staged_payload_updates() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let mut writers = Vec::new();
            for _ in 0..2 {
                let s = shared.clone();
                writers.push(thread::spawn(move || s.publish()));
            }
            let mut successes = 0;
            for writer in writers {
                if writer.join().unwrap() { successes += 1; }
            }
            // A concurrent try-lock miss is normal; retry after the racing writer exits.
            if successes == 1 {
                assert!(shared.publish());
                successes += 1;
            }
            assert_eq!(successes, 2);
            assert_eq!(shared.generation(), 2);
            shared.check_active_payload();
            assert_eq!(shared.data[0].load(Relaxed), 102);
            assert_eq!(shared.data[1].load(Relaxed), 101);
        });
    }

    #[test]
    fn two_readers_share_one_slot_and_retry_bounded_admission() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let mut readers = Vec::new();
            for _ in 0..2 {
                let s = shared.clone();
                readers.push(thread::spawn(move || { assert!(s.read_retry()); }));
            }
            for reader in readers { reader.join().unwrap(); }
            let end = shared.state.load(SeqCst);
            assert_eq!(pins(end, 0), 0);
            assert_eq!(pins(end, 1), 0);
        });
    }

    #[test]
    fn pin_counter_saturation_fails_closed() {
        loom::model(|| {
            let shared = Shared::new();
            shared.state.store(MAX_PINS * pin(0), SeqCst);
            assert!(!shared.read(false));
            assert_eq!(pins(shared.state.load(SeqCst), 0), MAX_PINS);
        });
    }

    #[test]
    fn generation_saturation_fails_closed() {
        loom::model(|| {
            let shared = Shared::new();
            assert!(shared.publish());
            assert!(shared.publish());
            assert!(!shared.publish());
            assert_eq!(shared.generation(), MAX_GENERATION);
            shared.check_active_payload();
        });
    }

    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_publish_before_payload() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let published = Arc::new(AtomicBool::new(false));
            let observed = Arc::new(AtomicBool::new(false));

            let s = shared.clone();
            let p = published.clone();
            let o = observed.clone();
            let writer = thread::spawn(move || {
                let old = s.state.load(Acquire);
                assert_eq!(old & GEN_MASK, 0);
                assert!(s.state.compare_exchange(old, 1, AcqRel, Acquire).is_ok());
                p.store(true, Release);
                while !o.load(Acquire) { thread::yield_now(); }
                s.data[1].store(101, Relaxed);
            });

            let s = shared.clone();
            let p = published.clone();
            let o = observed.clone();
            let reader = thread::spawn(move || {
                while !p.load(Acquire) { thread::yield_now(); }
                assert_eq!(s.data[1].load(Relaxed), 101, "snapshot identity");
                o.store(true, Release);
            });
            writer.join().unwrap();
            reader.join().unwrap();
        });
    }

    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_missing_reader_pin() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let observed = Arc::new(AtomicBool::new(false));

            let s = shared.clone();
            let o = observed.clone();
            let reader = thread::spawn(move || {
                let old = s.state.load(Acquire);
                let generation = old & GEN_MASK;
                assert_eq!(generation, 0);
                assert_eq!(s.data[0].load(Relaxed), 100);
                // Deliberately omit the reader pin, then let two publications reuse slot 0.
                o.store(true, Release);
                while s.generation() < 2 { thread::yield_now(); }
                assert_eq!(s.data[0].load(Relaxed), 100, "snapshot identity");
            });

            let s = shared.clone();
            let o = observed.clone();
            let writer = thread::spawn(move || {
                while !o.load(Acquire) { thread::yield_now(); }
                assert!(s.publish());
                assert!(s.publish());
            });
            reader.join().unwrap();
            writer.join().unwrap();
        });
    }

    #[test]
    fn release_acquire_publication_orders_payload() {
        loom::model(|| {
            let payload = Arc::new(AtomicUsize::new(0));
            let published = Arc::new(AtomicUsize::new(0));
            let w_payload = payload.clone();
            let w_published = published.clone();
            let writer = thread::spawn(move || {
                w_payload.store(1, Relaxed);
                w_published.store(1, Release);
            });
            let r_payload = payload.clone();
            let r_published = published.clone();
            let reader = thread::spawn(move || {
                if r_published.load(Acquire) == 1 {
                    assert_eq!(r_payload.load(Relaxed), 1, "release/acquire payload visibility");
                }
            });
            writer.join().unwrap();
            reader.join().unwrap();
        });
    }

    #[test]
    #[should_panic(expected = "relaxed payload visibility")]
    fn mutant_relaxed_publication_does_not_order_payload() {
        loom::model(|| {
            let payload = Arc::new(AtomicUsize::new(0));
            let published = Arc::new(AtomicUsize::new(0));
            let w_payload = payload.clone();
            let w_published = published.clone();
            let writer = thread::spawn(move || {
                w_payload.store(1, Relaxed);
                w_published.store(1, Relaxed);
            });
            let r_payload = payload.clone();
            let r_published = published.clone();
            let reader = thread::spawn(move || {
                if r_published.load(Acquire) == 1 {
                    assert_eq!(r_payload.load(Relaxed), 1, "relaxed payload visibility");
                }
            });
            writer.join().unwrap();
            reader.join().unwrap();
        });
    }

    #[test]
    #[should_panic(expected = "snapshot identity")]
    fn mutant_missing_writer_gate_loses_staged_update() {
        loom::model(|| {
            let shared = Arc::new(Shared::new());
            let mut writers = Vec::new();
            for _ in 0..2 {
                let s = shared.clone();
                writers.push(thread::spawn(move || {
                    let _ = s.publish_mode(false, false, false);
                }));
            }
            for writer in writers { writer.join().unwrap(); }
            shared.check_active_payload();
        });
    }
}

#[cfg(test)]
mod multi_reader {
    use loom::sync::{Arc, atomic::{AtomicBool, AtomicUsize, Ordering::*}};
    use loom::thread;
    const GEN_MASK: usize = 15;
    // Three-thread search is bounded to at most three preemptions. This is an
    // explicit finite exploration budget, not an all-schedules proof.
    fn bounded_model<F>(f: F)
    where F: Fn() + Send + Sync + 'static {
        let mut builder = loom::model::Builder::new();
        builder.preemption_bound = Some(3);
        builder.check(f);
    }
    fn unit(slot: usize) -> usize { 1 << (4 + 4*slot) }
    fn count(state: usize, slot: usize) -> usize { (state >> (4+4*slot)) & 15 }
    struct Shared {
        state: AtomicUsize,
        data: [AtomicUsize; 2],
        cancel: AtomicBool,
    }
    impl Shared {
        fn new() -> Self {
            Self { state: AtomicUsize::new(0), data: [AtomicUsize::new(100), AtomicUsize::new(0)], cancel: AtomicBool::new(false) }
        }
        fn pin(&self) -> Option<usize> {
            let old = self.state.load(Acquire);
            let generation = old & GEN_MASK;
            let slot = generation % 2;
            assert!(count(old, slot) < 2);
            self.state.compare_exchange(old, old + unit(slot), AcqRel, Acquire).ok().map(|_| generation)
        }
        fn read(&self, generation: usize) {
            assert_eq!(self.data[generation % 2].load(Relaxed), 100+generation, "multi-reader snapshot identity");
        }
        fn unpin(&self, generation: usize) {
            let prior = self.state.fetch_sub(unit(generation % 2), Release);
            assert!((1..=2).contains(&count(prior, generation % 2)), "pin conservation");
        }
        fn publish(&self, allow_one_pin: bool) -> bool {
            let old = self.state.load(Acquire);
            let generation = old & GEN_MASK;
            assert!(generation < 2);
            let next = generation+1;
            let slot = next%2;
            let pins = count(old, slot);
            if pins > usize::from(allow_one_pin) { return false; }
            self.data[slot].store(100+next, Relaxed);
            self.state.compare_exchange(old, (old & !GEN_MASK)|next, AcqRel, Acquire).is_ok()
        }
        fn reader(&self, cancellable: bool, early_release: bool) {
            if let Some(g) = self.pin() {
                self.read(g);
                let cancel_requested = cancellable && self.cancel.load(Acquire);
                if cancel_requested && early_release {
                    self.unpin(g);
                    self.read(g); // fault: access after surrendering the pin
                } else {
                    // An observed cancellation is only a request until actual
                    // last use. Keep our own pin, independent of the other reader.
                    self.read(g);
                    self.unpin(g);
                }
            }
        }
    }
    fn concurrent(allow_one_pin: bool, early_release: bool) {
        bounded_model(move || {
            let shared = Arc::new(Shared::new());
            let s = shared.clone();
            let w = thread::spawn(move || {
                if s.publish(allow_one_pin) {
                    s.cancel.store(true, Release);
                    let _ = s.publish(allow_one_pin);
                }
            });
            let s = shared.clone();
            let a = thread::spawn(move || s.reader(true, early_release));
            let s = shared.clone();
            let b = thread::spawn(move || s.reader(false, false));
            w.join().unwrap(); a.join().unwrap(); b.join().unwrap();
            let state = shared.state.load(Acquire);
            assert_eq!(count(state,0)+count(state,1),0);
        });
    }
    #[test]
    fn two_readers_and_cancellation() { concurrent(false, false); }
    #[test]
    fn two_simultaneous_pins_and_partial_retirement() {
        bounded_model(|| {
            let s = Shared::new();
            let a = s.pin().unwrap();
            let b = s.pin().unwrap();
            assert_eq!((a,b),(0,0));
            assert_eq!(count(s.state.load(Acquire),0),2);
            assert!(s.publish(false));
            s.cancel.store(true, Release);
            assert!(!s.publish(false));
            s.read(a);s.unpin(a);
            assert_eq!(count(s.state.load(Acquire),0),1);
            assert!(!s.publish(false));
            s.read(b);s.unpin(b);
            assert!(s.publish(false));
            let c=s.pin().unwrap();assert_eq!(c,2);s.read(c);s.unpin(c);
        });
    }
    #[test]
    #[should_panic(expected="multi-reader snapshot identity")]
    fn mutant_reuse_with_one_pin() { concurrent(true,false); }
    #[test]
    #[should_panic(expected="multi-reader snapshot identity")]
    fn mutant_cancellation_before_last_access() { concurrent(false,true); }
}
