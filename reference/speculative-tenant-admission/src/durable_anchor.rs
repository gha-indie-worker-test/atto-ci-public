//! Separate database reference, not protection against rollback of both stores.
use crate::{anchor::{Anchor,AnchorError},revision::{Revision,compare,Verdict}};
use rusqlite::{Connection,params,OptionalExtension,TransactionBehavior};
use std::sync::Mutex;
pub struct DurableAnchor(Mutex<Connection>);
fn unavailable(_:rusqlite::Error)->AnchorError { AnchorError::Unavailable }
impl DurableAnchor {
    /// Host must provision an independent storage and recovery domain.
    pub fn open(path:&std::path::Path)->Result<Self,AnchorError> {
        let db=Connection::open(path).map_err(unavailable)?;
        db.execute_batch("PRAGMA synchronous=FULL; PRAGMA recursive_triggers=ON;
          CREATE TABLE IF NOT EXISTS enrollment (
            public_key BLOB PRIMARY KEY NOT NULL CHECK(length(public_key)=32),
            tenant TEXT NOT NULL CHECK(length(tenant)>0),
            issuer TEXT NOT NULL CHECK(length(issuer)>0)
          ) STRICT;
          CREATE TRIGGER IF NOT EXISTS enrollment_no_update BEFORE UPDATE ON enrollment
          BEGIN SELECT RAISE(ABORT,'immutable enrollment'); END;
          CREATE TRIGGER IF NOT EXISTS enrollment_no_delete BEFORE DELETE ON enrollment
          BEGIN SELECT RAISE(ABORT,'immutable enrollment'); END;
          CREATE TABLE IF NOT EXISTS anchor (
            tenant TEXT PRIMARY KEY NOT NULL,
            revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
            digest BLOB NOT NULL CHECK(length(digest)=32)
          ) STRICT;
          CREATE TABLE IF NOT EXISTS revoked_material (
            public_key BLOB PRIMARY KEY NOT NULL CHECK(length(public_key)=32)
          ) STRICT;
          CREATE TRIGGER IF NOT EXISTS revoked_material_no_delete BEFORE DELETE ON revoked_material
          BEGIN SELECT RAISE(ABORT,'terminal revocation'); END;
          CREATE TRIGGER IF NOT EXISTS revoked_material_no_update BEFORE UPDATE ON revoked_material
          BEGIN SELECT RAISE(ABORT,'terminal revocation'); END;").map_err(unavailable)?;
        Ok(Self(Mutex::new(db)))
    }
    /// Explicit trusted administrative enrollment; never automatic on admission.
    pub(crate) fn enroll(&self,tenant:&str,revision:Revision)->Result<(),AnchorError>{
        if tenant.is_empty() || revision.number==0 || revision.number>9_007_199_254_740_991 {
            return Err(AnchorError::Rejected);
        }
        self.0.lock().map_err(|_|AnchorError::Unavailable)?.execute(
            "INSERT INTO anchor VALUES (?1,?2,?3)",
            params![tenant,revision.number,&revision.digest[..]]).map_err(unavailable)?;
        Ok(())
    }
}
impl Anchor for DurableAnchor {
    fn read(&self,tenant:&str)->Result<Option<Revision>,AnchorError>{
        let db=self.0.lock().map_err(|_|AnchorError::Unavailable)?;
        let row:Option<(u64,Vec<u8>)>=db.query_row(
            "SELECT revision,digest FROM anchor WHERE tenant=?1",params![tenant],
            |r|Ok((r.get(0)?,r.get(1)?))).optional().map_err(unavailable)?;
        row.map(|(number,digest)|Ok(Revision{number,digest:digest.try_into().map_err(|_|AnchorError::Unavailable)?})).transpose()
    }
    fn advance(&self,tenant:&str,expected:Revision,next:Revision)->Result<(),AnchorError>{
        if compare(Some(expected),next)!=Verdict::Advance {return Err(AnchorError::Rejected);}
        let mut db=self.0.lock().map_err(|_|AnchorError::Unavailable)?;
        let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(unavailable)?;
        let count=tx.execute("UPDATE anchor SET revision=?1,digest=?2
            WHERE tenant=?3 AND revision=?4 AND digest=?5",
            params![next.number,&next.digest[..],tenant,expected.number,&expected.digest[..]]).map_err(unavailable)?;
        if count!=1{return Err(AnchorError::Conflict);}
        tx.commit().map_err(unavailable)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn cas_rejects_stale_and_missing() {
        let a=DurableAnchor::open(std::path::Path::new(":memory:")).unwrap();
        let old=Revision{number:1,digest:[1;32]};
        let next=Revision{number:2,digest:[2;32]};
        assert_eq!(a.read("t").unwrap(),None);
        a.enroll("t",old).unwrap();
        assert!(a.enroll("t",old).is_err());
        a.advance("t",old,next).unwrap();
        assert_eq!(a.advance("t",old,next),Err(AnchorError::Conflict));
        assert_eq!(a.advance("t",next,old),Err(AnchorError::Rejected));
        assert_eq!(a.read("t").unwrap(),Some(next));
    }
}

#[cfg(test)]
mod persistence_tests {
    use super::*;
    #[test] fn restart_and_independent_connections() {
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("anchor.sqlite");
        let old=Revision{number:1,digest:[1;32]};
        let left=Revision{number:2,digest:[2;32]};
        let right=Revision{number:2,digest:[3;32]};
        {
            let a=DurableAnchor::open(&path).unwrap();
            a.enroll("tenant",old).unwrap();
        }
        let a=DurableAnchor::open(&path).unwrap();
        let b=DurableAnchor::open(&path).unwrap();
        assert_eq!(a.read("tenant").unwrap(),Some(old));
        let barrier=std::sync::Barrier::new(2);
        std::thread::scope(|s| {
            let x=s.spawn(||{barrier.wait();a.advance("tenant",old,left)});
            let y=s.spawn(||{barrier.wait();b.advance("tenant",old,right)});
            let results=[x.join().unwrap(),y.join().unwrap()];
            assert_eq!(results.iter().filter(|r|r.is_ok()).count(),1);
            assert_eq!(results.iter().filter(|r|**r==Err(AnchorError::Conflict)).count(),1);
        });
        let winner=a.read("tenant").unwrap().unwrap();
        assert!(winner==left || winner==right);
        drop(a);drop(b);
        let reopened=DurableAnchor::open(&path).unwrap();
        assert_eq!(reopened.read("tenant").unwrap(),Some(winner));
        assert_eq!(reopened.advance("tenant",winner,old),Err(AnchorError::Rejected));
    }
}

impl DurableAnchor {
    /// Trusted administrative operation; commit before local registry changes.
    pub(crate) fn revoke_material(&self,key:&[u8;32])->Result<(),AnchorError>{
        self.0.lock().map_err(|_|AnchorError::Unavailable)?.execute(
            "INSERT INTO revoked_material VALUES (?1) ON CONFLICT(public_key) DO NOTHING",
            params![&key[..]]).map_err(unavailable)?;
        Ok(())
    }
    /// A negative result is only a snapshot, not a dispatch authorization.
    pub(crate) fn is_revoked(&self,key:&[u8;32])->Result<bool,AnchorError>{
        self.0.lock().map_err(|_|AnchorError::Unavailable)?.query_row(
            "SELECT EXISTS(SELECT 1 FROM revoked_material WHERE public_key=?1)",
            params![&key[..]],|r|r.get(0)).map_err(unavailable)
    }
}
#[cfg(test)]
#[test]
fn revocation_survives_reopen() {
    let dir=tempfile::tempdir().unwrap();
    let path=dir.path().join("revocations.sqlite");
    let key=[9;32];
    {
        let a=DurableAnchor::open(&path).unwrap();
        assert!(!a.is_revoked(&key).unwrap());
        a.revoke_material(&key).unwrap();
        a.revoke_material(&key).unwrap();
    }
    let a=DurableAnchor::open(&path).unwrap();
    assert!(a.is_revoked(&key).unwrap());
    assert!(!a.is_revoked(&[8;32]).unwrap());
    assert!(a.0.lock().unwrap().execute("DELETE FROM revoked_material",[]).is_err());
}

impl DurableAnchor {
    /// Independent administrative provisioning. Never called by admission.
    pub(crate) fn enroll_key(&self, tenant: &str, issuer: &str,
        key: &ed25519_dalek::VerifyingKey) -> Result<(), AnchorError> {
        if key.is_weak() { return Err(AnchorError::Rejected); }
        let count = self.0.lock().map_err(|_| AnchorError::Unavailable)?.execute(
            "INSERT INTO enrollment SELECT ?1,?2,?3
             WHERE NOT EXISTS(SELECT 1 FROM revoked_material WHERE public_key=?1)",
            params![&key.as_bytes()[..],tenant,issuer]).map_err(unavailable)?;
        if count == 1 { Ok(()) } else { Err(AnchorError::Rejected) }
    }

    pub(crate) fn authorized(&self, tenant: &str, issuer: &str, key: &[u8;32])
        -> Result<bool, AnchorError> {
        self.0.lock().map_err(|_| AnchorError::Unavailable)?.query_row(
            "SELECT EXISTS(SELECT 1 FROM enrollment
               WHERE public_key=?1 AND tenant=?2 AND issuer=?3)
             AND NOT EXISTS(SELECT 1 FROM revoked_material WHERE public_key=?1)",
            params![&key[..],tenant,issuer], |r| r.get(0)).map_err(unavailable)
    }

    /// Only update a tentative count under the local gate lock. No guest callbacks.
    pub(crate) fn fence(&self, binding: &crate::lease::Binding,
        active: Option<&mut usize>) -> Result<(), AnchorError> {
        let mut db = self.0.lock().map_err(|_| AnchorError::Unavailable)?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(unavailable)?;
        let current: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM anchor WHERE tenant=?1 AND revision=?2 AND digest=?3)
             AND EXISTS(SELECT 1 FROM enrollment WHERE tenant=?1 AND public_key=?4)
             AND NOT EXISTS(SELECT 1 FROM revoked_material WHERE public_key=?4)",
            params![binding.tenant,binding.revision,&binding.policy_digest[..],&binding.signing_key[..]],
            |r|r.get(0)).map_err(unavailable)?;
        if !current { return Err(AnchorError::Rejected); }
        if let Some(count) = active {
            *count = count.checked_add(1).ok_or(AnchorError::Rejected)?;
            if let Err(err) = tx.commit() {
                *count -= 1;
                return Err(unavailable(err));
            }
            Ok(())
        } else {
            tx.commit().map_err(unavailable)
        }
    }

    #[cfg(test)]
    fn check_binding(&self, binding: &crate::lease::Binding) -> Result<(), AnchorError> {
        self.fence(binding, None)
    }
}
#[cfg(test)]
#[test]
fn binding_snapshot_rejects_revocation_and_stale_revision(){
    let a=DurableAnchor::open(std::path::Path::new(":memory:")).unwrap();
    let key=ed25519_dalek::SigningKey::from_bytes(&[3;32]).verifying_key();
    let b=crate::lease::Binding{topology:crate::Topology::SharedProcess,tenant:"a".into(),incarnation:1,revision:1,
        policy_digest:[2;32],signing_key:*key.as_bytes(),artifact:[4;32],hardware_epoch:1};
    assert_eq!(a.check_binding(&b),Err(AnchorError::Rejected));
    let old=Revision{number:1,digest:[2;32]};
    a.enroll("a",old).unwrap();
    assert_eq!(a.check_binding(&b),Err(AnchorError::Rejected));
    a.enroll_key("a","issuer",&key).unwrap();
    assert!(!a.authorized("a","other",key.as_bytes()).unwrap());
    assert!(!a.authorized("other","issuer",key.as_bytes()).unwrap());
    assert!(a.enroll_key("other","issuer",&key).is_err());
    assert_eq!(a.check_binding(&b),Ok(()));
    let mut wrong=b.clone(); wrong.policy_digest=[9;32];
    assert_eq!(a.check_binding(&wrong),Err(AnchorError::Rejected));
    a.advance("a",old,Revision{number:2,digest:[5;32]}).unwrap();
    assert_eq!(a.check_binding(&b),Err(AnchorError::Rejected));
    let mut next=b; next.revision=2; next.policy_digest=[5;32];
    assert_eq!(a.check_binding(&next),Ok(()));
    a.revoke_material(&next.signing_key).unwrap();
    assert_eq!(a.check_binding(&next),Err(AnchorError::Rejected));
}

impl DurableAnchor {
    /// A local registry row cannot revoke another scope's key. Idempotent
    /// across a crash between the authority commit and the registry commit.
    pub(crate) fn retire_scoped(&self, tenant: &str, issuer: &str, key: &[u8;32])
        -> Result<(), AnchorError> {
        let mut db = self.0.lock().map_err(|_| AnchorError::Unavailable)?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(unavailable)?;
        let matches: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM enrollment WHERE public_key=?1 AND tenant=?2 AND issuer=?3)",
            params![&key[..],tenant,issuer], |r| r.get(0)).map_err(unavailable)?;
        if !matches { return Err(AnchorError::Rejected); }
        tx.execute("INSERT INTO revoked_material VALUES (?1) ON CONFLICT(public_key) DO NOTHING",
            params![&key[..]]).map_err(unavailable)?;
        tx.commit().map_err(unavailable)
    }
}
