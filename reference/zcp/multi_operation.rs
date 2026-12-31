// Standalone host model. Not guest evidence.
use std::collections::BTreeMap;
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Phase { Pending, CancelRequested, Retired }
#[derive(Default)]
struct Allocation { generation: u64, operations: BTreeMap<u64, Phase> }
impl Allocation {
    fn submit(&mut self, id: u64) -> bool {
        if self.operations.contains_key(&id) { return false; }
        self.operations.insert(id, Phase::Pending); true
    }
    fn cancel(&mut self, id: u64) {
        if let Some(p) = self.operations.get_mut(&id) {
            if *p == Phase::Pending { *p = Phase::CancelRequested; }
        }
    }
    fn retire(&mut self, generation: u64, id: u64) -> bool {
        if generation != self.generation { return false; }
        match self.operations.get_mut(&id) {
            Some(p) => { *p = Phase::Retired; true }, None => false
        }
    }
    fn reclaimable(&self) -> bool { self.operations.values().all(|p| *p == Phase::Retired) }
    fn recycle(&mut self) -> bool {
        if !self.reclaimable() { return false; }
        let Some(next) = self.generation.checked_add(1) else { return false; };
        self.generation = next; self.operations.clear(); true
    }
}
#[test] fn multiple_operations() {
    let mut a = Allocation::default();
    assert!(a.submit(1)); assert!(a.submit(2)); assert!(!a.submit(1));
    a.cancel(1); assert!(!a.recycle());
    assert!(a.retire(0,1)); assert!(!a.recycle());
    assert!(a.retire(0,2)); assert!(a.recycle());
    assert!(a.submit(1)); assert!(!a.retire(0,1)); assert!(!a.reclaimable());
    assert!(a.retire(1,1)); assert!(a.reclaimable());
}
#[test] fn exhaustive_small_intervals() {
    for a in 0..=8 { for b in a..=8 { for c in 0..=8 { for d in c..=8 {
        let overlap = a < b && c < d && a < d && c < b;
        let oracle = (a..b).any(|x| (c..d).contains(&x));
        assert_eq!(overlap, oracle);
    }}}}
}
