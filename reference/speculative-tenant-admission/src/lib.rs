//! Host-only reference decision kernel. Inputs are trusted verifier outputs,
//! NOT deserialized tenant claims. No cryptographic or hardware verification here.
pub mod lease;
pub mod gate;
pub mod revision;
pub mod auth;
pub mod policy;
pub mod registry;
pub mod storage;
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Topology { SharedProcess, SeparateProcess, DedicatedVm, DedicatedHost }

#[derive(Debug)]
pub struct Policy {
    pub primary: Topology,
    pub fallback: Vec<Topology>,
    pub required: BTreeSet<String>,
}

#[derive(Debug)]
pub struct Evidence {
    pub topology: Topology,
    pub guarantees: BTreeSet<String>,
    pub current: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Decision { Admit(Topology), Reject }

fn valid_guarantee(g: &str) -> bool {
    g.len() <= 128 && g.as_bytes().first().is_some_and(u8::is_ascii_lowercase) &&
        g.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_.-".contains(&b))
}

/// Model only: caller must establish all preconditions atomically and bind
/// the decision to an incarnation, artifact and hardware epoch.
pub fn decide(policy: &Policy, authenticated_current_policy: bool,
              current_artifact: bool, evidence: &[Evidence]) -> Decision {
    if !authenticated_current_policy || !current_artifact || policy.required.is_empty() {
        return Decision::Reject;
    }
    if policy.required.iter().any(|g| !valid_guarantee(g)) ||
        policy.fallback.iter().collect::<BTreeSet<_>>().len() != policy.fallback.len() ||
        policy.fallback.iter().any(|t| *t <= policy.primary) {
        return Decision::Reject;
    }
    for topology in std::iter::once(&policy.primary).chain(policy.fallback.iter()) {
        // Do not union guarantees from distinct qualification records.
        let mut matching = evidence.iter().filter(|e| e.topology == *topology);
        if let Some(e) = matching.next() {
            if matching.next().is_none() && e.current &&
                policy.required.is_subset(&e.guarantees) {
                return Decision::Admit(*topology);
            }
        }
    }
    Decision::Reject
}

#[cfg(test)]
mod tests {
    use super::*;
    fn set(s: &[&str]) -> BTreeSet<String> {
        s.iter().map(|v| v.to_string()).collect()
    }
    fn policy() -> Policy {
        Policy { primary: Topology::SharedProcess,
            fallback: vec![Topology::SeparateProcess],
            required: set(&["bounds", "smt"]) }
    }
    fn evidence(t: Topology, g: &[&str]) -> Evidence {
        Evidence { topology: t, guarantees: set(g), current: true }
    }
    #[test] fn qualified_primary() {
        assert_eq!(decide(&policy(), true, true,
            &[evidence(Topology::SharedProcess, &["bounds","smt"])]),
            Decision::Admit(Topology::SharedProcess));
    }
    #[test] fn qualified_fallback() {
        assert_eq!(decide(&policy(), true, true,
            &[evidence(Topology::SeparateProcess, &["bounds","smt"])]),
            Decision::Admit(Topology::SeparateProcess));
    }
    #[test] fn missing_or_partial_evidence() {
        assert_eq!(decide(&policy(), true, true, &[]), Decision::Reject);
        assert_eq!(decide(&policy(), true, true,
            &[evidence(Topology::SeparateProcess, &["bounds"])]), Decision::Reject);
    }
    #[test] fn unauthenticated_or_wrong_artifact() {
        let e = [evidence(Topology::SharedProcess, &["bounds","smt"])];
        assert_eq!(decide(&policy(), false, true, &e), Decision::Reject);
        assert_eq!(decide(&policy(), true, false, &e), Decision::Reject);
    }
    #[test] fn no_union_or_ambiguous_records() {
        let e = [evidence(Topology::SharedProcess, &["bounds"]),
                 evidence(Topology::SharedProcess, &["smt"])];
        assert_eq!(decide(&policy(), true, true, &e), Decision::Reject);
    }
    #[test] fn stale_evidence() {
        let mut e = evidence(Topology::SharedProcess, &["bounds","smt"]);
        e.current = false;
        assert_eq!(decide(&policy(), true, true, &[e]), Decision::Reject);
    }
    #[test] fn unauthorized_fallback() {
        let e = [evidence(Topology::DedicatedHost, &["bounds","smt"])];
        assert_eq!(decide(&policy(), true, true, &e), Decision::Reject);
    }
    #[test] fn malformed_requirements_and_duplicates_fail_closed() {
        let mut p = policy();
        let e = [evidence(Topology::SharedProcess, &["bounds","smt"])];
        p.fallback.push(Topology::SeparateProcess);
        assert_eq!(decide(&p,true,true,&e),Decision::Reject);
        for bad in ["","Upper","x/y","x\0","2fast",&"a".repeat(129)] {
            assert!(!valid_guarantee(bad));
        }
    }
    #[test] fn downgrade_rejected() {
        let mut p = policy();
        p.primary = Topology::DedicatedVm;
        assert_eq!(decide(&p, true, true, &[]), Decision::Reject);
    }
}

pub mod anchor;

pub mod durable_anchor;
