//! Host-only lease model; no scheduler integration or authenticated issuer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Binding {
    pub tenant: String,
    pub topology: crate::Topology,
    pub incarnation: u64,
    pub revision: u64,
    pub policy_digest: [u8;32],
    pub signing_key: [u8;32],
    pub artifact: [u8; 32],
    pub hardware_epoch: u64,
}
pub struct Lease {
    binding: Binding,
    issued_at: u64,
    expires_at: u64,
    revoked: bool,
}
impl Lease {
    // Crate-internal: only a future trusted admission authority may issue.
    fn issue(binding: Binding, expires_at: u64) -> Self {
        Self { binding, issued_at: 0, expires_at, revoked: false }
    }
    #[cfg(test)]
    pub(crate) fn fixture(binding: Binding, expires_at: u64) -> Self {
        Self::issue(binding,expires_at)
    }
    pub fn revoke(&mut self) { self.revoked = true; }
    // Caller must hold the same dispatch/revocation synchronization boundary
    // through actual dispatch. A Boolean result is not a transferable permit.
    pub fn permits(&self, current: &Binding, trusted_now: Option<u64>) -> bool {
        !self.revoked && self.binding == *current &&
            trusted_now.is_some_and(|now| now >= self.issued_at && now < self.expires_at)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn binding() -> Binding {
        Binding { topology: crate::Topology::SharedProcess, tenant: "a".into(), incarnation: 1, revision: 2,
                  artifact: [3;32], hardware_epoch: 4, policy_digest: [5;32], signing_key: [6;32] }
    }
    #[test] fn exact_binding_and_expiry() {
        let b = binding();
        let l = Lease::issue(b.clone(), 10);
        assert!(l.permits(&b, Some(9)));
        assert!(!l.permits(&b, Some(10)));
        assert!(!l.permits(&b, None));
    }
    #[test] fn all_binding_fields_are_fenced() {
        let b = binding();
        let l = Lease::issue(b.clone(), 10);
        let mut variants = vec![b.clone(); 8];
        variants[0].tenant = "b".into();
        variants[1].incarnation += 1;
        variants[2].revision += 1;
        variants[3].artifact[0] ^= 1;
        variants[4].hardware_epoch += 1;
        variants[5].policy_digest[0] ^= 1;
        variants[6].signing_key[0] ^= 1;
        variants[7].topology = crate::Topology::SeparateProcess;
        for v in variants { assert!(!l.permits(&v, Some(1))); }
    }
    #[test] fn revocation_is_terminal() {
        let b = binding();
        let mut l = Lease::issue(b.clone(), 10);
        l.revoke();
        assert!(!l.permits(&b, Some(1)));
    }
}

/// Constructs a candidate lease only. Hardware qualification and synchronized
/// authority checks must precede use. All clock values are Unix seconds.
fn from_policy(policy: &crate::policy::ValidatedPolicy,
    incarnation:u64, artifact:[u8;32], hardware_epoch:u64,
    now:Option<time::OffsetDateTime>, requested_expiry:u64) -> Option<Lease> {
    let now=now?;
    let (start,end)=policy.validity();
    if now<start || now>=end || incarnation==0 || hardware_epoch==0 {return None;}
    let expires_at=requested_expiry.min(u64::try_from(end.unix_timestamp()).ok()?);
    if expires_at<=u64::try_from(now.unix_timestamp()).ok()? {return None;}
    let revision=policy.revision_binding();
    let mut lease = Lease::issue(Binding {
        topology: policy.primary(), tenant:policy.tenant().to_owned(), incarnation, revision:revision.number,
        policy_digest:revision.digest, signing_key:policy.signing_key(),
        artifact, hardware_epoch,
    },expires_at);
    lease.issued_at = u64::try_from(now.unix_timestamp()).ok()?;
    Some(lease)
}

#[cfg(test)]
#[test]
fn authenticated_lease_bounds() {
    use ed25519_dalek::{Signer,SigningKey};
    let key=SigningKey::from_bytes(&[17;32]);
    let payload=br#"{"version":1,"tenant_id":"a","trust_domain":"a","revision":2,"issuer":"authority","audience":"runtime","not_before":"2026-01-01T00:00:00Z","expires_at":"2027-01-01T00:00:00.500Z","isolation":"shared_process","required_guarantees":["bounds"],"native_ffi":"denied","timers":"restricted","cpu_sharing":"same_trust_domain","fallback":["separate_process"]}"#;
    let mut msg=b"atto.tenant-policy.v1\0".to_vec();
    msg.extend_from_slice(payload);
    let auth=crate::auth::authenticate(&key.verifying_key(),payload,&key.sign(&msg).to_bytes()).unwrap();
    let now=Some(time::OffsetDateTime::from_unix_timestamp(1780000000).unwrap());
    let policy=crate::policy::validate(auth,"a","authority","runtime",now,
        &std::collections::BTreeSet::from(["bounds".to_owned()])).unwrap();
    let lease=from_policy(&policy,1,[3;32],4,now,u64::MAX).unwrap();
    assert!(!lease.permits(&lease.binding, Some(1779999999)));
    assert_eq!(lease.binding.tenant,"a");
    assert_eq!(lease.binding.revision,2);
    assert_eq!(lease.binding.policy_digest,policy.revision_binding().digest);
    assert_eq!(lease.binding.signing_key,*key.verifying_key().as_bytes());
    assert_eq!(lease.expires_at,1798761600);
    assert!(lease.permits(&lease.binding,Some(1798761599)));
    assert!(!lease.permits(&lease.binding,Some(1798761600)));
    assert_eq!(from_policy(&policy,1,[3;32],4,now,1780000001).unwrap().expires_at,1780000001);
    assert!(from_policy(&policy,1,[3;32],4,now,1780000000).is_none());
    assert!(from_policy(&policy,0,[3;32],4,now,u64::MAX).is_none());
    assert!(from_policy(&policy,1,[3;32],0,now,u64::MAX).is_none());
    assert!(from_policy(&policy,1,[3;32],4,None,u64::MAX).is_none());
    assert!(from_policy(&policy,1,[3;32],4,Some(time::OffsetDateTime::UNIX_EPOCH),u64::MAX).is_none());
    assert!(from_policy(&policy,1,[3;32],4,Some(time::OffsetDateTime::from_unix_timestamp(1798761601).unwrap()),u64::MAX).is_none());
}

pub(crate) fn qualify(policy: &crate::policy::ValidatedPolicy,
    authority: &crate::durable_anchor::DurableAnchor, incarnation: u64, artifact: [u8;32],
    now: Option<time::OffsetDateTime>, requested_expiry: u64,
    mandatory: &std::collections::BTreeSet<String>, placements: &[crate::policy::Placement])
    -> Option<(Lease, Binding)> {
    if !authority.authorized(policy.tenant(),policy.issuer(),&policy.signing_key()).ok()? {
        return None;
    }
    let selected = policy.select(&artifact,u64::try_from(now?.unix_timestamp()).ok()?,mandatory,placements)?;
    let mut lease = from_policy(policy,incarnation,artifact,selected.epoch,now,
        requested_expiry.min(selected.expires_at))?;
    lease.binding.topology = selected.topology;
    authority.fence(&lease.binding,None).ok()?;
    let binding = lease.binding.clone();
    Some((lease,binding))
}
