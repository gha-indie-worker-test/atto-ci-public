//! External authority contract. Implementations must provide durable, linearizable
//! compare-and-swap, independently of the policy database and its backups.
use crate::{policy::ValidatedPolicy, revision::{compare, Revision, Verdict}};
#[derive(Debug, PartialEq, Eq)]
pub enum AnchorError { Unavailable, Conflict, Rejected }
pub trait Anchor {
    fn read(&self, tenant: &str) -> Result<Option<Revision>, AnchorError>;
    fn advance(&self, tenant: &str, expected: Revision, next: Revision)
        -> Result<(), AnchorError>;
}
/// Admission may only use a matching current revision. Publication is separate.
/// This snapshot check alone does not fence concurrent revocation or dispatch.
pub(crate) fn check_current(anchor: &impl Anchor, policy: &ValidatedPolicy)
    -> Result<(), AnchorError> {
    match compare(anchor.read(policy.tenant())?, policy.revision_binding()) {
        Verdict::Unchanged => Ok(()),
        _ => Err(AnchorError::Rejected),
    }
}
/// Only an authenticated administrative publisher may invoke this operation.
/// A crash after advance but before database publication must fail closed.
pub(crate) fn publish_revision(anchor: &impl Anchor, policy: &ValidatedPolicy)
    -> Result<(), AnchorError> {
    let old = anchor.read(policy.tenant())?.ok_or(AnchorError::Rejected)?;
    let next = policy.revision_binding();
    match compare(Some(old), next) {
        Verdict::Unchanged => Ok(()),
        Verdict::Advance => anchor.advance(policy.tenant(), old, next),
        Verdict::Reject => Err(AnchorError::Rejected),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{collections::BTreeMap, sync::{Mutex, Barrier}};
    // Test double only: deliberately not durable or production-qualified.
    struct MemoryAnchor(Mutex<BTreeMap<String,Revision>>);
    impl Anchor for MemoryAnchor {
        fn read(&self, tenant: &str) -> Result<Option<Revision>,AnchorError> {
            Ok(self.0.lock().map_err(|_|AnchorError::Unavailable)?.get(tenant).copied())
        }
        fn advance(&self, tenant: &str, expected: Revision, next: Revision)
            -> Result<(),AnchorError> {
            let mut map = self.0.lock().map_err(|_|AnchorError::Unavailable)?;
            if map.get(tenant) != Some(&expected) { return Err(AnchorError::Conflict); }
            if compare(Some(expected),next) != Verdict::Advance { return Err(AnchorError::Rejected); }
            map.insert(tenant.to_owned(),next);
            Ok(())
        }
    }
    fn rev(number:u64, byte:u8)->Revision { Revision {number,digest:[byte;32]} }
    #[test] fn concurrent_publishers_cannot_equivocate() {
        let old=rev(1,1);
        let anchor=MemoryAnchor(Mutex::new(BTreeMap::from([("a".into(),old)])));
        let barrier=Barrier::new(2);
        std::thread::scope(|s| {
            let a=s.spawn(|| { barrier.wait(); anchor.advance("a",old,rev(2,2)) });
            let b=s.spawn(|| { barrier.wait(); anchor.advance("a",old,rev(2,3)) });
            let outcomes=[a.join().unwrap(),b.join().unwrap()];
            assert_eq!(outcomes.iter().filter(|r|r.is_ok()).count(),1);
            assert_eq!(outcomes.iter().filter(|r|**r==Err(AnchorError::Conflict)).count(),1);
        });
        let current=anchor.read("a").unwrap().unwrap();
        assert_eq!(current.number,2);
        assert_eq!(anchor.advance("a",current,old),Err(AnchorError::Rejected));
        assert_eq!(anchor.advance("b",old,rev(2,2)),Err(AnchorError::Conflict));
    }
}
