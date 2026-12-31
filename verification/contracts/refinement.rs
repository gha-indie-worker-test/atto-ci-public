//! Reference model for finite effect/authority sets and scalar budgets.
//! Not a verifier for arbitrary predicates or concurrent resource bounds.
use std::collections::BTreeSet;

#[derive(Clone, Debug)]
struct Contract {
    effects: Option<BTreeSet<String>>,
    authority: Option<BTreeSet<String>>,
    budget: Option<u64>,
    domain: String,
}

fn refines(old: &Contract, new: &Contract) -> bool {
    match (&old.effects, &new.effects, &old.authority, &new.authority, old.budget, new.budget) {
        (Some(e), Some(f), Some(a), Some(b), Some(x), Some(y)) =>
            !old.domain.is_empty() && old.domain == new.domain &&
            f.is_subset(e) && b.is_subset(a) && y <= x,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn c(e: &[&str], a: &[&str], b: u64) -> Contract {
        Contract { effects: Some(e.iter().map(|s| s.to_string()).collect()),
            authority: Some(a.iter().map(|s| s.to_string()).collect()),
            budget: Some(b), domain: "actor:memory_bytes".into() }
    }
    #[test] fn narrower() {
        assert!(refines(&c(&["read","write"], &["file"], 10), &c(&["read"], &[], 5)));
    }
    #[test] fn wider_effect() {
        assert!(!refines(&c(&[], &[], 10), &c(&["read"], &[], 10)));
    }
    #[test] fn wider_authority() {
        assert!(!refines(&c(&[], &[], 10), &c(&[], &["file"], 10)));
    }
    #[test] fn larger_budget() {
        assert!(!refines(&c(&[], &[], 10), &c(&[], &[], 11)));
    }
    #[test] fn unknown() {
        let old = c(&[], &[], 10);
        let mut new = old.clone(); new.effects = None;
        assert!(!refines(&old, &new));
        assert!(!refines(&new, &old));
    }
    #[test] fn domain_mismatch() {
        let old = c(&[], &[], 10);
        let mut new = old.clone(); new.domain = "invocation:memory_bytes".into();
        assert!(!refines(&old, &new));
    }
    #[test] fn finite_transitivity() {
        let mut cases = Vec::new();
        for e in [vec![],vec!["read"],vec!["write"],vec!["read","write"]] {
            for a in [vec![],vec!["file"]] {
                for b in [0,1,u64::MAX] { cases.push(c(&e,&a,b)); }
            }
        }
        for x in &cases { for y in &cases { for z in &cases {
            if refines(x,y) && refines(y,z) { assert!(refines(x,z)); }
        }}}
    }
}
