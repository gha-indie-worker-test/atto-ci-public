//! Pure comparison model; persistence and authentication are external obligations.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Revision { pub number: u64, pub digest: [u8; 32] }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict { Advance, Unchanged, Reject }
/// Missing anchor is not a first enrollment. Enrollment is a separate,
/// authenticated administrative operation. Advance requires durable CAS
/// against the independent anchor before any execution is authorized.
pub fn compare(anchor: Option<Revision>, candidate: Revision) -> Verdict {
    let Some(old) = anchor else { return Verdict::Reject; };
    if candidate.number == 0 || candidate.number > 9_007_199_254_740_991 ||
       old.number == 0 || old.number > 9_007_199_254_740_991 {
        return Verdict::Reject;
    }
    match candidate.number.cmp(&old.number) {
        std::cmp::Ordering::Less => Verdict::Reject,
        std::cmp::Ordering::Equal if candidate.digest == old.digest => Verdict::Unchanged,
        std::cmp::Ordering::Equal => Verdict::Reject,
        std::cmp::Ordering::Greater => Verdict::Advance,
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn r(number: u64, byte: u8) -> Revision { Revision { number, digest: [byte;32] } }
    #[test] fn rollback_and_equivocation() {
        assert_eq!(compare(Some(r(2,1)),r(1,1)), Verdict::Reject);
        assert_eq!(compare(Some(r(2,1)),r(2,2)), Verdict::Reject);
        assert_eq!(compare(Some(r(2,1)),r(2,1)), Verdict::Unchanged);
        assert_eq!(compare(Some(r(2,1)),r(3,2)), Verdict::Advance);
    }
    #[test] fn unavailable_or_invalid_anchor() {
        assert_eq!(compare(None,r(1,1)), Verdict::Reject);
        assert_eq!(compare(Some(r(0,1)),r(1,1)), Verdict::Reject);
        assert_eq!(compare(Some(r(1,1)),r(u64::MAX,1)), Verdict::Reject);
    }
}
