#[cfg(test)]
mod tests {
    use loom::sync::{Arc, Mutex};
    use loom::sync::atomic::{AtomicU64, Ordering};
    use loom::thread;
    // Generated from exact pinned production source by prepare.py.
    include!("issuer.generated.rs");
    mod ledger { include!("ledger.generated.rs"); }
    use ledger::CompletionLedger;

    #[test]
    fn issuer_final_two_ids_are_unique_and_exhaustion_absorbs() {
        loom::model(|| {
            let c = Arc::new(AtomicU64::new(u64::MAX - 2));
            let mut threads = Vec::new();
            for _ in 0..3 {
                let c = c.clone();
                threads.push(thread::spawn(move || allocate_issuer(&c)));
            }
            let mut ids = Vec::new();
            let mut denied = 0;
            for t in threads {
                match t.join().unwrap() {
                    Ok(id) => ids.push(id),
                    Err(e) => { assert_eq!(e, "queue issuer exhausted"); denied += 1; }
                }
            }
            ids.sort_unstable();
            assert_eq!(ids, vec![u64::MAX - 2, u64::MAX - 1]);
            assert_eq!(denied, 1);
            assert!(allocate_issuer(&c).is_err());
            assert_eq!(c.load(Ordering::Relaxed), u64::MAX);
        });
    }

    #[test]
    fn duplicate_ack_and_reused_operation_are_serialized() {
        loom::model(|| {
            let mut l = CompletionLedger::new(7, 1).unwrap();
            let old = l.register(1).unwrap();
            let mut peer = CompletionLedger::new(7, 1).unwrap();
            let foreign = peer.register(1).unwrap();
            let shared = Arc::new(Mutex::new(l));
            let a = shared.clone();
            let first = old.clone();
            let t1 = thread::spawn(move || {
                let mut l = a.lock().unwrap();
                if l.complete(&first).is_ok() {
                    let fresh = l.register(1).unwrap();
                    assert!(l.complete(&first).is_err());
                    Some(fresh)
                } else { None }
            });
            let b = shared.clone();
            let second = old.clone();
            let t2 = thread::spawn(move || {
                let mut l = b.lock().unwrap();
                assert!(l.complete(&foreign).is_err());
                if l.complete(&second).is_ok() {
                    let fresh = l.register(1).unwrap();
                    assert!(l.complete(&second).is_err());
                    Some(fresh)
                } else { None }
            });
            let a = t1.join().unwrap();
            let b = t2.join().unwrap();
            assert_ne!(a.is_some(), b.is_some());
            let fresh = a.or(b).unwrap();
            let mut l = shared.lock().unwrap();
            assert!(!l.is_empty());
            assert!(l.complete(&old).is_err());
            l.complete(&fresh).unwrap();
            assert!(l.is_empty());
        });
    }

    // Actual instrumented CompletionLedger, surrounded by an abstract
    // serialized broker gate. The worker terminal flag publishes host data;
    // settlement is permitted only after join, never just a close request.
    #[test]
    fn admission_close_and_join_retirement_are_serialized() {
        struct Broker {
            closed: bool,
            live: bool,
            ledger: CompletionLedger,
        }
        loom::model(|| {
            let broker = Arc::new(Mutex::new(Broker {
                closed: false, live: true,
                ledger: CompletionLedger::new(7, 1).unwrap(),
            }));
            let b = broker.clone();
            let admission = thread::spawn(move || {
                let receipt = {
                    let mut state = b.lock().unwrap();
                    if state.closed {
                        assert!(state.ledger.is_empty());
                        return false;
                    }
                    assert!(state.live);
                    state.ledger.register(1).unwrap()
                };
                let worker = thread::spawn(|| 42u64);
                // Do not hold the broker mutex during a physical join.
                assert_eq!(worker.join().unwrap(), 42);
                let mut state = b.lock().unwrap();
                assert!(state.live);
                state.ledger.complete(&receipt).unwrap();
                assert!(state.ledger.complete(&receipt).is_err());
                if state.closed && state.ledger.is_empty() { state.live = false; }
                true
            });
            let b = broker.clone();
            let shutdown = thread::spawn(move || {
                let mut state = b.lock().unwrap();
                state.closed = true;
                if state.ledger.is_empty() { state.live = false; }
                else { assert!(state.live); }
            });
            let _admitted = admission.join().unwrap();
            shutdown.join().unwrap();
            let state = broker.lock().unwrap();
            assert!(state.closed && !state.live && state.ledger.is_empty());
        });
    }

    // Competing close and duplicate settlement paths must preserve a second
    // physical owner; closing the registry is not a receipt.
    #[test]
    fn close_duplicate_settlement_and_second_owner_retirement() {
        struct Broker {
            closed: bool,
            live: bool,
            ledger: CompletionLedger,
        }
        loom::model(|| {
            let mut ledger = CompletionLedger::new(7, 2).unwrap();
            let first = ledger.register(1).unwrap();
            let second = ledger.register(2).unwrap();
            let broker = Arc::new(Mutex::new(Broker { closed: false, live: true, ledger }));
            let b = broker.clone();
            let a = first.clone();
            let finish = thread::spawn(move || {
                let mut state = b.lock().unwrap();
                state.ledger.complete(&a).is_ok()
            });
            let b = broker.clone();
            let a = first.clone();
            let close = thread::spawn(move || {
                let mut state = b.lock().unwrap();
                state.closed = true;
                let accepted = state.ledger.complete(&a).is_ok();
                assert!(!state.ledger.is_empty());
                assert!(state.live);
                accepted
            });
            assert_ne!(finish.join().unwrap(), close.join().unwrap());
            let mut state = broker.lock().unwrap();
            assert!(state.closed && state.live);
            assert!(!state.ledger.is_empty());
            assert!(state.ledger.complete(&first).is_err());
            state.ledger.complete(&second).unwrap();
            assert!(state.ledger.is_empty());
            state.live = false;
            assert!(!state.live);
        });
    }
}
