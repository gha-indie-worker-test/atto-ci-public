//! Host-only storage reference. Database rollback is not prevented by SQL.
use rusqlite::{params, Connection, TransactionBehavior, Result};

pub(crate) fn initialize(db: &Connection) -> Result<()> {
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON;")?;
    db.execute_batch(include_str!("../trust.sql"))?;
    db.execute_batch(include_str!("../policy.sql"))
}

/// Caller must authenticate administrative authority and validate the new key.
/// Scope is inherited from the old key, not supplied by the caller.
pub(crate) fn rotate(db: &mut Connection, anchor: &crate::durable_anchor::DurableAnchor, old: &str, new: &str,
    key: &ed25519_dalek::VerifyingKey, now: i64) -> Result<()> {
    if key.is_weak() { return Err(rusqlite::Error::InvalidQuery); }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (tenant,issuer,bytes): (String,String,Vec<u8>) = tx.query_row(
        "SELECT tenant_id,issuer,public_key FROM active_trusted_key WHERE key_id=?1",
        params![old], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
    let previous: [u8;32] = bytes.try_into().map_err(|_| rusqlite::Error::InvalidQuery)?;
    if !anchor.authorized(&tenant,&issuer,key.as_bytes()).unwrap_or(false) {
        return Err(rusqlite::Error::InvalidQuery);
    }
    let inserted = tx.execute(
        "INSERT INTO trusted_key(key_id,issuer,tenant_id,public_key)
         SELECT ?1,issuer,tenant_id,?2 FROM active_trusted_key
         WHERE key_id=?3 AND public_key != ?2",
        params![new, &key.as_bytes()[..], old])?;
    if inserted != 1 { return Err(rusqlite::Error::QueryReturnedNoRows); }
    tx.execute("INSERT INTO revoked_key(key_id,revoked_at) VALUES (?1,?2)", params![old,now])?;
    // The anchor commits first. If the local commit fails, retry the same
    // rotation. The old material stays denied even on a restored policy DB.
    anchor.retire_scoped(&tenant,&issuer,&previous).map_err(|_| rusqlite::Error::InvalidQuery)?;
    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::SigningKey;
    #[test] fn rotation_is_atomic_and_preserves_scope() {
        let mut db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let a = SigningKey::from_bytes(&[7;32]).verifying_key();
        let b = SigningKey::from_bytes(&[8;32]).verifying_key();
        db.execute("INSERT INTO trusted_key VALUES ('a','issuer','tenant',?1)",params![&a.as_bytes()[..]]).unwrap();
        let anchor = crate::durable_anchor::DurableAnchor::open(std::path::Path::new(":memory:")).unwrap();
        anchor.enroll_key("tenant","issuer",&a).unwrap();
        assert!(rotate(&mut db,&anchor,"a","b",&b,1).is_err());
        anchor.enroll_key("tenant","issuer",&b).unwrap();
        assert!(rotate(&mut db,&anchor,"a","b",&b,-1).is_err());
        let count: i64 = db.query_row("SELECT count(*) FROM trusted_key",[],|r|r.get(0)).unwrap();
        assert_eq!(count,1);
        assert!(!anchor.is_revoked(a.as_bytes()).unwrap());
        rotate(&mut db,&anchor,"a","b",&b,1).unwrap();
        assert!(anchor.is_revoked(a.as_bytes()).unwrap());
        let active: (String,String,String) = db.query_row(
            "SELECT key_id,issuer,tenant_id FROM active_trusted_key",[],
            |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).unwrap();
        assert_eq!(active,("b".into(),"issuer".into(),"tenant".into()));
        assert!(rotate(&mut db,&anchor,"a","c",&a,2).is_err());
        assert!(db.execute("DELETE FROM revoked_key",[]).is_err());
        assert!(db.execute("UPDATE trusted_key SET tenant_id='other'",[]).is_err());
    }
}

 
/// A successful result is only a validated policy, not an admission lease.
/// The database must independently be qualified against rollback.
pub(crate) fn verify_policy(db: &Connection, anchor: &crate::durable_anchor::DurableAnchor, id: &str, tenant: &str,
    audience: &str, payload: &[u8], signature: &[u8;64],
    now: Option<time::OffsetDateTime>, known: &std::collections::BTreeSet<String>)
    -> Option<crate::policy::ValidatedPolicy> {
    let (issuer, bytes): (String, Vec<u8>) = db.query_row(
        "SELECT issuer,public_key FROM active_trusted_key WHERE key_id=?1 AND tenant_id=?2",
        params![id,tenant], |r| Ok((r.get(0)?,r.get(1)?))).ok()?;
    let bytes: [u8;32] = bytes.try_into().ok()?;
    if !anchor.authorized(tenant,&issuer,&bytes).ok()? { return None; }
    let key = ed25519_dalek::VerifyingKey::from_bytes(&bytes).ok()?;
    if key.is_weak() { return None; }
    let authenticated = crate::auth::authenticate(&key,payload,signature)?;
    crate::policy::validate(authenticated,tenant,&issuer,audience,now,known)
}

#[cfg(test)]
mod persistent_verification_tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    #[test] fn revoked_key_cannot_validate_new_policy() {
        let mut db = Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let a = SigningKey::from_bytes(&[7;32]);
        let b = SigningKey::from_bytes(&[8;32]);
        db.execute("INSERT INTO trusted_key VALUES ('a','issuer','tenant',?1)",
            params![&a.verifying_key().as_bytes()[..]]).unwrap();
        let payload = br#"{"version":1,"tenant_id":"tenant","trust_domain":"tenant","revision":2,"issuer":"issuer","audience":"runtime","not_before":"2026-01-01T00:00:00Z","expires_at":"2027-01-01T00:00:00Z","isolation":"shared_process","required_guarantees":["bounds"],"native_ffi":"denied","timers":"restricted","cpu_sharing":"same_trust_domain","fallback":["separate_process"]}"#;
        let mut msg = b"atto.tenant-policy.v1\0".to_vec();
        msg.extend_from_slice(payload);
        let sig = a.sign(&msg).to_bytes();
        let anchor = crate::durable_anchor::DurableAnchor::open(std::path::Path::new(":memory:")).unwrap();
        let now = Some(time::OffsetDateTime::from_unix_timestamp(1780000000).unwrap());
        let known = std::collections::BTreeSet::from(["bounds".to_string()]);
        assert!(verify_policy(&db,&anchor,"a","tenant","runtime",payload,&sig,now,&known).is_none());
        anchor.enroll_key("tenant","issuer",&a.verifying_key()).unwrap();
        let validated = verify_policy(&db,&anchor,"a","tenant","runtime",payload,&sig,now,&known).unwrap();
        assert_eq!(validated.signing_key(), *a.verifying_key().as_bytes());
        assert!(current_policy(&db,&anchor,"a","tenant","runtime",payload,&sig,now,&known).is_none());
        anchor.enroll("tenant",validated.revision_binding()).unwrap();
        assert!(current_policy(&db,&anchor,"a","tenant","runtime",payload,&sig,now,&known).is_some());
        use crate::{policy::{Placement,CpuReservation,HostAccess},Topology};
        let mut shared = Placement {
            topology: Topology::SharedProcess, artifact: [8;32], epoch: 9,
            expires_at: 1780000020, guarantees: std::collections::BTreeSet::from(
                [String::from("bounds"),String::from("host")]),
            domain: "tenant".into(), cpu: CpuReservation::SameDomain,
            native_code_denied: true, ffi: HostAccess::Denied, timers_restricted: true,
        };
        let mandatory = std::collections::BTreeSet::from([String::from("host")]);
        let qualify = |records: &[Placement]| crate::lease::qualify(
            &validated,&anchor,1,[8;32],now,u64::MAX,&mandatory,records);
        let mut separate = shared.clone();
        separate.topology = Topology::SeparateProcess;
        separate.cpu = CpuReservation::ExclusiveCore;
        assert!(qualify(&[shared.clone()]).is_some());
        assert!(qualify(&[shared.clone(),shared.clone()]).is_none());
        for i in 0..9 {
            let mut bad = shared.clone();
            match i {
                0 => bad.domain = "other".into(),
                1 => bad.native_code_denied = false,
                2 => bad.ffi = HostAccess::QualifiedHostOnly,
                3 => bad.timers_restricted = false,
                4 => bad.artifact[0] ^= 1,
                5 => bad.epoch = 0,
                6 => bad.expires_at = 1780000000,
                7 => { bad.guarantees.remove("host"); }
                _ => { bad.guarantees.remove("bounds"); }
            }
            assert!(qualify(&[bad]).is_none());
        }
        shared.native_code_denied = false;
        let (lease,binding) = qualify(&[shared,separate]).unwrap();
        assert_eq!(binding.topology,Topology::SeparateProcess);
        let gate = crate::gate::Gate::new(lease,&anchor);
        let permit = gate.admit_current(&binding,Some(1780000001)).unwrap();
        assert!(!permit.checkpoint(&binding,Some(1780000020)));
        drop(permit);
        let altered = [payload.as_slice(), b" "].concat();
        let mut altered_msg = b"atto.tenant-policy.v1\0".to_vec();
        altered_msg.extend_from_slice(&altered);
        let altered_sig = a.sign(&altered_msg).to_bytes();
        assert!(verify_policy(&db,&anchor,"a","tenant","runtime",&altered,&altered_sig,now,&known).is_some());
        assert!(current_policy(&db,&anchor,"a","tenant","runtime",&altered,&altered_sig,now,&known).is_none());
        let next = crate::revision::Revision {number:3,digest:[99;32]};
        crate::anchor::Anchor::advance(&anchor,"tenant",validated.revision_binding(),next).unwrap();
        assert!(current_policy(&db,&anchor,"a","tenant","runtime",payload,&sig,now,&known).is_none());
        assert!(verify_policy(&db,&anchor,"a","other","runtime",payload,&sig,now,&known).is_none());
        anchor.revoke_material(a.verifying_key().as_bytes()).unwrap();
        assert!(verify_policy(&db,&anchor,"a","tenant","runtime",payload,&sig,now,&known).is_none());
        assert!(rotate(&mut db,&anchor,"a","b",&b.verifying_key(),1).is_err());
        anchor.enroll_key("tenant","issuer",&b.verifying_key()).unwrap();
        rotate(&mut db,&anchor,"a","b",&b.verifying_key(),1).unwrap();
        assert!(verify_policy(&db,&anchor,"a","tenant","runtime",payload,&sig,now,&known).is_none());
        assert!(verify_policy(&db,&anchor,"b","tenant","runtime",payload,&sig,now,&known).is_none());
        assert!(verify_policy(&db,&anchor,"b","tenant","runtime",payload,&b.sign(&msg).to_bytes(),now,&known).is_some());
    }
}

#[cfg(test)]
mod key_alias_tests {
    use super::*;
    #[test] fn revoked_material_cannot_return_under_new_id() {
        let mut db=Connection::open_in_memory().unwrap();
        initialize(&db).unwrap();
        let old=ed25519_dalek::SigningKey::from_bytes(&[11;32]).verifying_key();
        let new=ed25519_dalek::SigningKey::from_bytes(&[12;32]).verifying_key();
        db.execute("INSERT INTO trusted_key VALUES ('old','issuer','tenant',?1)",params![&old.as_bytes()[..]]).unwrap();
        let anchor = crate::durable_anchor::DurableAnchor::open(std::path::Path::new(":memory:")).unwrap();
        anchor.enroll_key("tenant","issuer",&old).unwrap();
        anchor.enroll_key("tenant","issuer",&new).unwrap();
        rotate(&mut db,&anchor,"old","new",&new,1).unwrap();
        assert!(db.execute("INSERT INTO trusted_key VALUES ('alias','issuer','tenant',?1)",params![&old.as_bytes()[..]]).is_err());
        assert!(rotate(&mut db,&anchor,"new","alias",&old,2).is_err());
        assert_eq!(db.query_row("SELECT count(*) FROM active_trusted_key",[],|r|r.get::<_,i64>(0)).unwrap(),1);
    }
}

/// A current authenticated policy snapshot, not a scheduler permit.
/// Both authority checks must succeed. Concurrent changes still require fencing.
pub(crate) fn current_policy(db: &Connection,
    anchor: &crate::durable_anchor::DurableAnchor, id: &str, tenant: &str,
    audience: &str, payload: &[u8], signature: &[u8;64],
    now: Option<time::OffsetDateTime>, known: &std::collections::BTreeSet<String>)
    -> Option<crate::policy::ValidatedPolicy> {
    let policy = verify_policy(db,anchor,id,tenant,audience,payload,signature,now,known)?;
    crate::anchor::check_current(anchor,&policy).ok()?;
    if anchor.is_revoked(&policy.signing_key()).ok()? { return None; }
    Some(policy)
}
