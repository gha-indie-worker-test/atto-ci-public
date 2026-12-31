//! Verify exact payload bytes before parsing. Reference only: no trust-store,
//! revision anchor or scheduler integration. Never accept tenant-supplied keys.
use ed25519_dalek::{Signature, VerifyingKey};

const DOMAIN: &[u8] = b"atto.tenant-policy.v1\0";
const MAX_PAYLOAD: usize = 65536;

pub struct AuthenticatedPayload<'a> { bytes: &'a [u8], signing_key: [u8;32] }
impl<'a> AuthenticatedPayload<'a> {
    pub fn signing_key(&self) -> [u8;32] { self.signing_key }
    pub fn bytes(&self) -> &'a [u8] { self.bytes }
}

/// The key must be selected by a trusted host registry, not the envelope.
/// Authentication does not imply authorization, freshness or valid semantics.
pub(crate) fn authenticate<'a>(key: &VerifyingKey, payload: &'a [u8],
    signature: &[u8;64]) -> Option<AuthenticatedPayload<'a>> {
    if payload.is_empty() || payload.len() > MAX_PAYLOAD { return None; }
    let mut message = Vec::with_capacity(DOMAIN.len() + payload.len());
    message.extend_from_slice(DOMAIN);
    message.extend_from_slice(payload);
    key.verify_strict(&message, &Signature::from_bytes(signature)).ok()?;
    Some(AuthenticatedPayload { bytes: payload, signing_key: *key.as_bytes() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    #[test] fn exact_bytes_and_key_binding() {
        let key = SigningKey::from_bytes(&[7;32]);
        let payload = b"test policy";
        let mut msg = DOMAIN.to_vec();
        msg.extend_from_slice(payload);
        let sig = key.sign(&msg).to_bytes();
        assert_eq!(authenticate(&key.verifying_key(), payload, &sig).unwrap().bytes(), payload);
        assert!(authenticate(&key.verifying_key(), b"changed", &sig).is_none());
        let other = SigningKey::from_bytes(&[8;32]);
        assert!(authenticate(&other.verifying_key(), payload, &sig).is_none());
        assert!(authenticate(&key.verifying_key(), payload, &[0;64]).is_none());
        assert!(authenticate(&key.verifying_key(), &[], &sig).is_none());
        assert!(authenticate(&key.verifying_key(), &vec![0;MAX_PAYLOAD+1], &sig).is_none());
    }
}
