//! Reference gate: logical admission is serialized with revocation.
//! A permit must live until all admitted work and continuations retire.
use crate::lease::{Binding, Lease};
use std::sync::{Condvar, Mutex};

struct State { lease: Lease, active: usize, last: u64 }
pub struct Gate<'a> { state: Mutex<State>, drained: Condvar, authority: &'a crate::durable_anchor::DurableAnchor }
pub struct Permit<'a, 'authority> { gate: &'a Gate<'authority> }

impl<'authority> Gate<'authority> {
    pub(crate) fn new(lease: Lease, authority: &'authority crate::durable_anchor::DurableAnchor) -> Self {
        Self { state: Mutex::new(State { lease, active: 0, last: 0 }), drained: Condvar::new(), authority }
    }

    fn validate(&self, binding: &Binding, now: Option<u64>, admit: bool) -> bool {
        let Ok(mut state) = self.state.lock() else { return false };
        if !state.lease.permits(binding, now) || now < Some(state.last) ||
            self.authority.fence(binding, admit.then_some(&mut state.active)).is_err() {
            state.lease.revoke();
            self.drained.notify_all();
            return false;
        }
        state.last = now.unwrap();
        true
    }

    pub(crate) fn admit_current(&self, binding: &Binding, now: Option<u64>)
        -> Option<Permit<'_, 'authority>> {
        self.validate(binding, now, true).then(|| Permit { gate: self })
    }

    /// Called by a trusted supervisor on invalidation, independently of retirement.
    pub fn cancel(&self) -> Result<(), &'static str> {
        self.state.lock().map_err(|_| "poisoned gate")?.lease.revoke();
        self.drained.notify_all();
        Ok(())
    }

    /// Timeout never authorizes reuse. The gate stays closed.
    pub fn revoke_and_drain(&self, timeout: std::time::Duration) -> Result<(), &'static str> {
        self.cancel()?;
        let state = self.state.lock().map_err(|_| "poisoned gate")?;
        let (state, _) = self.drained.wait_timeout_while(state, timeout, |s| s.active != 0)
            .map_err(|_| "poisoned gate")?;
        if state.active == 0 { Ok(()) } else { Err("work still active") }
    }
}

impl Permit<'_, '_> {
    /// Recheck on dequeue, resume and host entry. Keep this permit through retirement.
    #[must_use]
    pub(crate) fn checkpoint(&self, binding: &Binding, now: Option<u64>) -> bool {
        self.gate.validate(binding, now, false)
    }
}
impl Drop for Permit<'_, '_> {
    fn drop(&mut self) {
        // On poison the gate stays closed; wake waiters so they report failure.
        let mut state = match self.gate.state.lock() {
            Ok(s) => s,
            Err(e) => e.into_inner(),
        };
        state.active -= 1;
        if state.active == 0 { self.gate.drained.notify_all(); }
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::{durable_anchor::DurableAnchor, revision::Revision, anchor::Anchor};
    use std::time::Duration;

    fn enroll(a: &DurableAnchor) -> Binding {
        let key = ed25519_dalek::SigningKey::from_bytes(&[6;32]).verifying_key();
        a.enroll("a",Revision { number: 2, digest: [5;32] }).unwrap();
        a.enroll_key("a","issuer",&key).unwrap();
        Binding { topology: crate::Topology::SharedProcess, tenant: "a".into(), incarnation: 1, revision: 2,
            artifact: [3;32], hardware_epoch: 4, policy_digest: [5;32], signing_key: *key.as_bytes() }
    }

    #[test]
    fn clock_failure_is_terminal() {
        let a = DurableAnchor::open(std::path::Path::new(":memory:")).unwrap();
        let b = enroll(&a);
        for now in [Some(4), None, Some(10)] {
            let gate = Gate::new(Lease::fixture(b.clone(),10),&a);
            let permit = gate.admit_current(&b,Some(5)).unwrap();
            assert!(!permit.checkpoint(&b,now));
            assert!(gate.admit_current(&b,Some(6)).is_none());
        }
    }

    #[test]
    fn queued_work_rechecks_independent_authority() {
        for revoke in [false,true] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("authority.db");
            let a = DurableAnchor::open(&path).unwrap();
            let b = enroll(&a);
            let admin = DurableAnchor::open(&path).unwrap();
            let gate = Gate::new(Lease::fixture(b.clone(),10),&a);
            let permit = gate.admit_current(&b,Some(1)).unwrap();
            assert!(permit.checkpoint(&b,Some(2)));
            if revoke {
                admin.revoke_material(&b.signing_key).unwrap();
            } else {
                admin.advance("a", Revision { number:2, digest:[5;32] },
                    Revision { number:3, digest:[8;32] }).unwrap();
            }
            assert!(!permit.checkpoint(&b,Some(3)));
            assert!(gate.admit_current(&b,Some(3)).is_none());
            assert!(gate.revoke_and_drain(Duration::ZERO).is_err());
            drop(permit);
            gate.revoke_and_drain(Duration::ZERO).unwrap();
        }
    }

    #[test]
    fn concurrent_cancellation_drains_all_permits() {
        let a = DurableAnchor::open(std::path::Path::new(":memory:")).unwrap();
        let b = enroll(&a);
        let gate = Gate::new(Lease::fixture(b.clone(),10),&a);
        let barrier = std::sync::Barrier::new(9);
        std::thread::scope(|s| {
            for _ in 0..8 {
                let permit = gate.admit_current(&b,Some(1)).unwrap();
                let (barrier,b) = (&barrier,&b);
                s.spawn(move || {
                    barrier.wait();
                    assert!(!permit.checkpoint(b,Some(2)));
                });
            }
            let denied = gate.revoke_and_drain(Duration::ZERO);
            barrier.wait();
            assert!(denied.is_err());
            gate.revoke_and_drain(Duration::from_secs(5)).unwrap();
        });
        assert!(gate.admit_current(&b,Some(3)).is_none());
    }
}
