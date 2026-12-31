//! One trusted host supervisor with bounded sibling mailboxes.
#[path = "../src/actor_placement.rs"]
pub mod actor_placement;
#[path = "../src/actor_slab_heap.rs"]
pub mod actor_slab_heap;
#[path = "../src/actor_slab_temporal_heap.rs"]
pub mod actor_slab_temporal_heap;
#[path = "../src/receive_admission_v1.rs"]
pub mod receive_admission_v1;
use actor_placement::{Actor, Broker, Dispatch, Grant, Placement, Trust};
use actor_slab_heap::{Config, ScopedHandle32};
use actor_slab_temporal_heap::Mode as Loan;
use receive_admission_v1::{Invocation, Kind, Mode};
use std::io::Write;
include!(env!("ATTO_ENTRY"));
#[cfg(native_object)]
unsafe extern "C" {
    fn oreslang_scalar_entry(payload: i64, prior: i64) -> i64;
}
#[cfg(checked_native_object)]
unsafe extern "C" {
    fn oreslang_scalar_entry(
        payload: i64,
        prior: i64,
        unused2: i64,
        unused3: i64,
        result: *mut i64,
    ) -> i32;
}
fn receive(payload: i64, prior: i64) -> i64 {
    #[cfg(native_object)]
    {
        // SAFETY: only link the trusted two-i64 LLVM fixture object produced for this plan.
        let reply = unsafe { oreslang_scalar_entry(payload, prior) };
        assert_eq!(Some(reply), payload.checked_add(prior));
        reply
    }
    #[cfg(checked_native_object)]
    {
        // The repository's Cranelift emitter exports its stable checked scalar
        // ABI: four input slots, an initialized output pointer, and an i32 status.
        let mut reply = 0i64;
        let status = unsafe { oreslang_scalar_entry(payload, prior, 0, 0, &mut reply) };
        assert_eq!(status, 0, "checked compiled actor receive failed");
        assert_eq!(Some(reply), payload.checked_add(prior));
        reply
    }
    #[cfg(not(any(native_object, checked_native_object)))]
    {
        payload.checked_add(prior).expect("validated addition")
    }
}
const CAP: usize = 1 << 20;
struct Worker {
    actor: Actor,
    grant: Grant,
    mail: ScopedHandle32,
    state: Option<ScopedHandle32>,
    pending: Option<Invocation>,
}
struct Supervisor {
    broker: Broker,
    children: Vec<Worker>,
}
impl Supervisor {
    fn spawn(&mut self) {
        self.spawn_direct(Dispatch::Shared);
    }
    fn spawn_direct(&mut self, dispatch: Dispatch) {
        assert!(self.children.len() < 8);
        let mut cfg = Config::new(65536, 65536);
        cfg.commit_granule = 4096;
        cfg.handle_capacity = 2;
        cfg.handle_generation_bits = 2;
        let a = self
            .broker
            .spawn(Trust::Trusted, Placement::Direct(dispatch), cfg, 2, 2, CAP)
            .unwrap();
        let mode = if SERIAL {
            Mode::Serial
        } else {
            Mode::Concurrent
        };
        let grant = self
            .broker
            .attach(a, mode, if SERIAL { 1 } else { 2 }, 0)
            .unwrap();
        let mail = self.broker.allocate(a, 8).unwrap();
        let state = (!TURNS.is_empty()).then(|| {
            let handle = self.broker.allocate(a, 8).unwrap();
            self.broker.with_loan(a, &handle, Loan::Write, |mut cell| {
                for (i, byte) in DELTA.to_le_bytes().into_iter().enumerate() {
                    cell.write(i, byte).unwrap();
                }
            }).unwrap();
            handle
        });
        self.children.push(Worker {
            actor: a,
            grant,
            mail,
            state,
            pending: None,
        });
        eprintln!("ready {mode:?}");
    }
    fn send(&mut self, index: usize, value: i64) {
        let w = &mut self.children[index];
        assert!(w.pending.is_none());
        self.broker
            .with_loan(w.actor, &w.mail, Loan::Write, |mut cell| {
                for (i, b) in value.to_le_bytes().iter().enumerate() {
                    cell.write(i, *b).unwrap()
                }
            })
            .unwrap();
        w.pending = Some(self.broker.enqueue(w.grant, Kind::Data).unwrap());
        eprintln!("sent");
    }
    fn dispatch(&mut self, index: usize) -> i64 {
        let w = &mut self.children[index];
        let id = w.pending.take().unwrap();
        let turn = self.broker.begin(w.grant, id).unwrap();
        let value = self
            .broker
            .with_loan(w.actor, &w.mail, Loan::Read, |cell| {
                i64::from_le_bytes(std::array::from_fn(|i| cell.read(i).unwrap()))
            })
            .unwrap();
        let reply = if let Some(handle) = &w.state {
            self.broker.with_loan(w.actor, handle, Loan::Write, |mut cell| {
                let prior = i64::from_le_bytes(std::array::from_fn(|i| cell.read(i).unwrap()));
                let next = receive(value, prior);
                for (i, byte) in next.to_le_bytes().into_iter().enumerate() {
                    cell.write(i, byte).unwrap();
                }
                next
            }).unwrap()
        } else {
            receive(value, DELTA)
        };
        self.broker.returned(w.grant, turn).unwrap();
        let cleanup = self.broker.cleanup(w.grant, id).unwrap();

        self.broker.cleaned(w.grant, id, cleanup, true).unwrap();
        reply
    }
    fn stop(&mut self, completed: bool) {
        for w in self.children.drain(..) {
            self.broker.destroy(w.actor, &w.mail).unwrap();
            if let Some(state) = &w.state {
                self.broker.destroy(w.actor, state).unwrap();
            }
            self.broker.retire(w.actor).unwrap();
            assert!(self.broker.enqueue(w.grant, Kind::Data).is_err());
            if completed { eprintln!("done"); }
        }
    }
}
fn main() -> std::io::Result<()> {
    // The host knows the entire chain before constructing the broker or any child.
    let limit = match std::env::var("ATTO_WORKERS_MAX_CHILDREN") {
        Err(std::env::VarError::NotPresent) => 8,
        Ok(s) if matches!(s.as_bytes(), [b'1'..=b'8']) => usize::from(s.as_bytes()[0] - b'0'),
        _ => {
            eprintln!("E_SPAWN_POLICY");
            std::process::exit(1);
        }
    };
    if STAGES > limit {
        eprintln!("E_SPAWN_QUOTA");
        std::process::exit(1);
    }
    let mut workers = Supervisor {
        broker: Broker::new(STAGES * CAP),
        children: Vec::new(),
    };
    for _ in 0..STAGES {
        workers.spawn();
    }
    let result = (|| -> std::io::Result<()> {
        let mut stdout = std::io::stdout().lock();
        let mut publish = |value| -> std::io::Result<()> {
            write!(stdout, "{value}")?;
            stdout.flush()?;
            eprintln!("output");
            Ok(())
        };
        if TURNS.is_empty() {
            let mut output = INPUT;
            for stage in 0..STAGES {
                workers.send(stage, output);
                output = workers.dispatch(stage);
            }
            publish(output)?;
        } else {
            for &value in TURNS {
                workers.send(0, value);
                publish(workers.dispatch(0))?;
            }
        }
        Ok(())
    })();
    workers.stop(result.is_ok());
    result
}

#[test]
fn suspended_cancel_fences_wake_and_preserves_other_child() {
    use actor_slab_temporal_heap::Error;
    let mut host = Supervisor {
        broker: Broker::new(2 * CAP),
        children: Vec::new(),
    };
    host.spawn();
    host.send(0, INPUT);
    let old = host.children.pop().unwrap();
    let id = old.pending.unwrap();
    let t = host.broker.begin(old.grant, id).unwrap();
    let w = host.broker.park(old.grant, t).unwrap();
    host.broker.returned_parked(old.grant, t).unwrap();
    assert_eq!(host.broker.retire(old.actor), Err(Error::Draining));
    assert!(host.broker.wake(old.grant, w).is_err());
    host.spawn();
    host.send(0, INPUT);
    let next = &host.children[0];
    assert_ne!(old.actor, next.actor);
    assert!(
        host.broker
            .with_loan(next.actor, &old.mail, Loan::Read, |_| ())
            .is_err()
    );
    let clean = host.broker.cleanup(old.grant, id).unwrap();
    host.broker.cleaned(old.grant, id, clean, true).unwrap();
    host.broker.retire(old.actor).unwrap();
    assert!(host.broker.wake(old.grant, w).is_err());
    assert_eq!(host.dispatch(0), INPUT + DELTA);
    host.stop(true);
}

#[test]
fn direct_mail_survives_tenant_revocation() {
    use actor_slab_temporal_heap::Error;
    for dispatch in [Dispatch::Shared, Dispatch::Isolated] {
        let mut host = Supervisor {
            broker: Broker::new(3 * CAP),
            children: Vec::new(),
        };
        host.spawn_direct(dispatch);
        host.send(0, INPUT);
        let direct = &host.children[0];
        assert_eq!(
            host.broker.placement(direct.actor).unwrap(),
            Placement::Direct(dispatch)
        );
        let tenant = host.broker.tenant(2 * CAP).unwrap();
        let hosted = Placement::Hosted(tenant);
        let spawn = |broker: &mut Broker, trust, placement| {
            let mut cfg = Config::new(65536, 65536);
            cfg.commit_granule = 4096;
            cfg.handle_capacity = 2;
            cfg.handle_generation_bits = 2;
            broker.spawn(trust, placement, cfg, 2, 2, CAP)
        };
        for place in [Placement::Direct(dispatch), hosted] {
            assert_eq!(
                spawn(&mut host.broker, Trust::Untrusted, place),
                Err(Error::Authority)
            );
        }
        let a = spawn(&mut host.broker, Trust::Trusted, hosted).unwrap();
        let b = spawn(&mut host.broker, Trust::Trusted, hosted).unwrap();
        let first = host.broker.allocate(a, 8).unwrap();
        let second = host.broker.allocate(b, 8).unwrap();
        assert_eq!(first.word(), second.word());
        assert!(
            host.broker
                .with_loan(b, &first, Loan::Read, |_| ())
                .is_err()
        );
        assert!(
            host.broker
                .with_loan(a, &direct.mail, Loan::Write, |_| ())
                .is_err()
        );
        host.broker.revoke(tenant).unwrap();
        for actor in [a, b] {
            assert!(host.broker.allocate(actor, 8).is_err());
        }
        assert_eq!(
            spawn(&mut host.broker, Trust::Trusted, hosted),
            Err(Error::Authority)
        );
        assert_eq!(host.dispatch(0), INPUT + DELTA);
        host.stop(true);
    }
}

#[test]
fn copied_reply_outlives_retired_sender() {
    let mut host = Supervisor {
        broker: Broker::new(2 * CAP),
        children: Vec::new(),
    };
    host.spawn();
    host.spawn();
    let sender = &host.children[0];
    let receiver = &host.children[1];
    assert_ne!(sender.actor, receiver.actor);
    assert_eq!(sender.mail.word(), receiver.mail.word());
    assert!(
        host.broker
            .with_loan(receiver.actor, &sender.mail, Loan::Read, |_| ())
            .is_err()
    );
    host.send(0, -1 - DELTA);
    let reply = host.dispatch(0);
    host.send(1, reply);
    let old = host.children.remove(0);
    host.broker.retire(old.actor).unwrap();
    assert!(host.broker.enqueue(old.grant, Kind::Data).is_err());
    let child = &host.children[0];
    let saved = host
        .broker
        .with_loan(child.actor, &child.mail, Loan::Read, |cell| {
            i64::from_le_bytes(std::array::from_fn(|i| cell.read(i).unwrap()))
        })
        .unwrap();
    assert_eq!(saved, -1);
    assert_eq!(host.dispatch(0), DELTA - 1);
    host.stop(true);
}
