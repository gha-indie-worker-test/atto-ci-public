// Executable lock-linearized reference only, not a production allocator.
#[cfg(test)]
mod tests {
    use loom::sync::{Arc, Mutex};
    use loom::thread;

    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    enum Phase { Empty, Pending, Cancelled, Live, Draining }
    use Phase::*;
    #[derive(Debug)]
    struct Slot {
        phase: Phase, generation: u8, charged: bool, lease: bool,
        issued: bool, produced: u8, dropped: u8,
    }
    impl Slot {
        fn new() -> Self { Self { phase: Empty, generation: 0, charged: false,
            lease: false, issued: false, produced: 0, dropped: 0 } }
        fn check(&self) {
            assert_eq!(self.charged, self.phase != Empty, "budget lifetime");
            assert_eq!(self.lease, self.phase == Draining || (self.phase == Live && self.lease));
            assert!(!self.lease || self.issued);
            assert_eq!(self.produced - self.dropped,
                u8::from(matches!(self.phase, Live | Draining)), "drop accounting");
        }
        fn reserve(&mut self) -> Option<u8> {
            if self.phase != Empty || self.generation == 2 { return None; }
            self.generation += 1; self.phase = Pending; self.charged = true;
            self.issued = false; self.check(); Some(self.generation)
        }
        fn empty(&mut self) { self.phase = Empty; self.charged = false; }
        fn settle(&mut self, generation: u8, success: bool) -> bool {
            if generation != self.generation || !matches!(self.phase, Pending | Cancelled) { return false; }
            if success {
                self.produced += 1;
                if self.phase == Cancelled { self.dropped += 1; self.empty(); }
                else { self.phase = Live; }
            } else { self.empty(); }
            self.check(); true
        }
        fn cancel(&mut self, generation: u8) -> bool {
            if generation != self.generation { return false; }
            match self.phase {
                Pending => self.phase = Cancelled,
                Live if self.lease => self.phase = Draining,
                Live => { self.dropped += 1; self.empty(); }
                _ => return false,
            }
            self.check(); true
        }
        fn acquire(&mut self, generation: u8) -> bool {
            if generation != self.generation || self.phase != Live || self.issued { return false; }
            self.lease = true; self.issued = true; self.check(); true
        }
        fn release(&mut self, generation: u8) -> bool {
            if generation != self.generation || !self.lease { return false; }
            self.lease = false;
            if self.phase == Draining { self.dropped += 1; self.empty(); }
            self.check(); true
        }
    }
    #[test]
    fn cancellation_races_success_or_failure() {
        for success in [false, true] {
            loom::model(move || {
                let s = Arc::new(Mutex::new(Slot::new()));
                let g = s.lock().unwrap().reserve().unwrap();
                let p = s.clone();
                let producer = thread::spawn(move || {
                    let mut x = p.lock().unwrap();
                    assert!(x.settle(g, success));
                    assert!(!x.settle(g, success));
                });
                let c = s.clone();
                let canceller = thread::spawn(move || {
                    let mut x = c.lock().unwrap();
                    x.cancel(g);
                    if x.phase == Cancelled {
                        assert!(x.charged);
                        assert!(x.reserve().is_none());
                        assert!(!x.acquire(g));
                    }
                });
                producer.join().unwrap(); canceller.join().unwrap();
                let mut x = s.lock().unwrap();
                assert_eq!(x.phase, Empty);
                assert_eq!(x.produced, x.dropped);
                assert!(!x.charged);
                let next = x.reserve().unwrap();
                assert_ne!(next, g);
                assert!(!x.settle(g, true));
                assert!(!x.cancel(g));
                assert!(x.settle(next, false));
                assert!(x.reserve().is_none(), "generation exhaustion");
            });
        }
    }
    #[test]
    fn cancellation_races_lease_release() {
        loom::model(|| {
            let s = Arc::new(Mutex::new(Slot::new()));
            let g = { let mut x = s.lock().unwrap(); let g = x.reserve().unwrap();
                assert!(x.settle(g, true)); assert!(x.acquire(g)); g };
            let c = s.clone();
            let retire = thread::spawn(move || {
                let mut x = c.lock().unwrap();
                assert!(x.cancel(g));
                assert!(!x.acquire(g));
                if x.phase == Draining { assert!(x.charged); assert_eq!(x.dropped, 0); }
            });
            let r = s.clone();
            let release = thread::spawn(move || {
                let mut x = r.lock().unwrap();
                assert!(x.release(g)); assert!(!x.release(g));
            });
            retire.join().unwrap(); release.join().unwrap();
            let x = s.lock().unwrap();
            x.check(); assert_eq!(x.phase, Empty); assert_eq!(x.dropped, 1);
        });
    }
    #[test]
    fn competing_reservations_charge_once() {
        loom::model(|| {
            let s = Arc::new(Mutex::new(Slot::new()));
            let a = s.clone(); let b = s.clone();
            let p = thread::spawn(move || a.lock().unwrap().reserve());
            let q = thread::spawn(move || b.lock().unwrap().reserve());
            let p = p.join().unwrap(); let q = q.join().unwrap();
            assert_ne!(p.is_some(), q.is_some());
            let mut x = s.lock().unwrap();
            assert_eq!(x.generation, 1);
            assert!(x.settle(p.or(q).unwrap(), false));
            x.check(); assert!(!x.charged);
        });
    }
}
