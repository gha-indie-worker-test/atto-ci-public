//! In-memory host trust registry reference; persistence and rotation are external.
use crate::{auth::authenticate, policy::{validate, ValidatedPolicy}};
use ed25519_dalek::VerifyingKey;
use std::collections::{BTreeMap, BTreeSet};

pub struct Registry { keys: BTreeMap<String, Entry> }
struct Entry { key: VerifyingKey, issuer: String, tenant: String, revoked: bool }
impl Registry {
    pub fn new() -> Self { Self { keys: BTreeMap::new() } }
    pub(crate) fn register(&mut self, id: String, key: VerifyingKey,
        issuer: String, tenant: String) -> bool {
        if id.is_empty() || issuer.is_empty() || tenant.is_empty() ||
           key.is_weak() || self.keys.contains_key(&id) ||
           self.keys.values().any(|entry| entry.key.as_bytes() == key.as_bytes()) { return false; }
        self.keys.insert(id, Entry { key, issuer, tenant, revoked: false });
        true
    }
    pub(crate) fn revoke(&mut self, id: &str) -> bool {
        match self.keys.get_mut(id) {
            Some(entry) => { entry.revoked = true; true }
            None => false,
        }
    }
    pub(crate) fn verify(&self, id: &str, tenant: &str, audience: &str,
        payload: &[u8], signature: &[u8;64], now: Option<time::OffsetDateTime>,
        known: &BTreeSet<String>) -> Option<ValidatedPolicy> {
        let entry = self.keys.get(id)?;
        if entry.revoked || entry.tenant != tenant { return None; }
        let auth = authenticate(&entry.key, payload, signature)?;
        validate(auth, tenant, &entry.issuer, audience, now, known)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    const PAYLOAD: &[u8] = br#"{"version":1,"tenant_id":"a","trust_domain":"a","revision":2,"issuer":"authority","audience":"runtime","not_before":"2026-01-01T00:00:00Z","expires_at":"2027-01-01T00:00:00Z","isolation":"shared_process","required_guarantees":["bounds"],"native_ffi":"denied","timers":"restricted","cpu_sharing":"same_trust_domain","fallback":["separate_process"]}"#;
    fn verify(reg: &Registry, id: &str, tenant: &str, key: &SigningKey) -> bool {
        let mut msg = b"atto.tenant-policy.v1\0".to_vec();
        msg.extend_from_slice(PAYLOAD);
        reg.verify(id, tenant, "runtime", PAYLOAD, &key.sign(&msg).to_bytes(),
            Some(time::OffsetDateTime::from_unix_timestamp(1780000000).unwrap()),
            &BTreeSet::from(["bounds".to_string()])).is_some()
    }
    #[test] fn scope_and_revocation() {
        let key = SigningKey::from_bytes(&[7;32]);
        let other = SigningKey::from_bytes(&[8;32]);
        let mut reg = Registry::new();
        assert!(reg.register("k1".into(),key.verifying_key(),"authority".into(),"a".into()));
        assert!(verify(&reg,"k1","a",&key));
        assert!(!verify(&reg,"k1","b",&key));
        assert!(!verify(&reg,"missing","a",&key));
        assert!(!verify(&reg,"k1","a",&other));
        assert!(!reg.register("k1".into(),other.verifying_key(),"authority".into(),"a".into()));
        assert!(!reg.register("alias".into(),key.verifying_key(),"authority".into(),"b".into()));
        assert!(reg.revoke("k1"));
        assert!(!reg.register("alias".into(),key.verifying_key(),"authority".into(),"a".into()));
        assert!(!verify(&reg,"k1","a",&key));
        assert!(!reg.register("k1".into(),key.verifying_key(),"authority".into(),"a".into()));
        assert!(reg.register("k2".into(),other.verifying_key(),"authority".into(),"a".into()));
        assert!(verify(&reg,"k2","a",&other));
    }
}
