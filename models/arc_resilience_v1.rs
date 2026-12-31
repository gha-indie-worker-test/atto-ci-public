//! ARC v1 bounded, deterministic HOST MODEL ONLY. No compiler/runtime/network proof.
//! Model a serialized trusted authority; partitions deny access, not actual consensus.
//! Run: rustc --edition=2021 -D warnings --test models/arc_resilience_v1.rs -o /tmp/arc && /tmp/arc
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Failure { Partitioned, Overloaded, Stale, Fenced, Conflict, Indeterminate, InvariantViolation }
type Result<T> = std::result::Result<T, Failure>;

#[derive(Clone, Debug, PartialEq, Eq)]
struct Budget {
    limit: u32,
    // Stable scoped IDs, retained for the entire bounded model horizon.
    reservations: BTreeMap<u32, (u32, bool)>,
}
impl Budget {
    fn new(limit: u32) -> Self { Self { limit, reservations: BTreeMap::new() } }
    fn used(&self) -> u32 { self.reservations.values().map(|(n, _)| *n).sum() }
    fn reserve(&mut self, reachable: bool, id: u32, amount: u32) -> Result<()> {
        if !reachable { return Err(Failure::Partitioned); }
        if let Some((old, _)) = self.reservations.get(&id) {
            return if *old == amount { Ok(()) } else { Err(Failure::Conflict) };
        }
        if amount == 0 || amount > self.limit - self.used() { return Err(Failure::Overloaded); }
        self.reservations.insert(id, (amount, false));
        Ok(())
    }
    fn commit(&mut self, reachable: bool, id: u32) -> Result<bool> {
        if !reachable { return Err(Failure::Partitioned); }
        let (_, committed) = self.reservations.get_mut(&id).ok_or(Failure::Fenced)?;
        let fresh = !*committed;
        *committed = true;
        Ok(fresh)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Sink {
    epoch: u32,
    owner: Option<u8>,
    version: u32,
    total: u32,
    receipts: BTreeMap<u32, (u32, u32)>, // request fingerprint (value in this model), receipt
}
impl Sink {
    fn new() -> Self { Self { epoch: 1, owner: Some(0), version: 0, total: 0, receipts: BTreeMap::new() } }
    fn fence(&mut self, reachable: bool, expected: u32) -> Result<u32> {
        if !reachable { return Err(Failure::Partitioned); }
        if expected != self.epoch { return Err(Failure::Stale); }
        let next = self.epoch.checked_add(1).ok_or(Failure::InvariantViolation)?;
        self.owner = None;
        self.epoch = next;
        Ok(next)
    }
    fn activate(&mut self, reachable: bool, epoch: u32, owner: u8, valid_checkpoint: bool) -> Result<()> {
        if !reachable { return Err(Failure::Partitioned); }
        if epoch != self.epoch || self.owner.is_some() { return Err(Failure::Fenced); }
        if !valid_checkpoint { return Err(Failure::InvariantViolation); }
        self.owner = Some(owner);
        Ok(())
    }
    fn write(&mut self, reachable: bool, owner: u8, epoch: u32, id: u32, value: u32, lost_reply: bool) -> Result<u32> {
        if !reachable { return Err(Failure::Partitioned); }
        // Authenticate before reading a receipt. Retry identity spans activations.
        if self.owner != Some(owner) || epoch != self.epoch { return Err(Failure::Fenced); }
        if let Some(&(old, receipt)) = self.receipts.get(&id) {
            return if old != value { Err(Failure::Conflict) } else if lost_reply { Err(Failure::Indeterminate) } else { Ok(receipt) };
        }
        let total = self.total.checked_add(value).ok_or(Failure::InvariantViolation)?;
        let version = self.version.checked_add(1).ok_or(Failure::InvariantViolation)?;
        self.total = total;
        self.version = version;
        self.receipts.insert(id, (value, total));
        if lost_reply { Err(Failure::Indeterminate) } else { Ok(total) }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Rollout { epoch: u32, generation: u32, expanded: bool, stopped: bool, escalated: bool }
impl Rollout {
    fn new() -> Self { Self { epoch: 1, generation: 1, expanded: false, stopped: false, escalated: false } }
    fn expand(&mut self, expected_epoch: u32, observed_generation: u32, healthy: Option<bool>) -> Result<()> {
        if expected_epoch != self.epoch || observed_generation != self.generation { return Err(Failure::Stale); }
        if self.stopped || healthy != Some(true) { self.stopped = true; return Err(Failure::InvariantViolation); }
        let next = self.epoch.checked_add(1).ok_or(Failure::InvariantViolation)?;
        self.epoch = next;
        self.expanded = true;
        Ok(())
    }
    fn rollback(&mut self, succeeded: bool) {
        self.stopped = true;
        if succeeded { self.expanded = false; } else { self.escalated = true; }
    }
}

#[derive(Clone, Debug)]
struct Dependencies {
    edges: BTreeMap<u8, Vec<u8>>, // node -> all required dependencies
    failed: BTreeSet<u8>,
}
impl Dependencies {
    fn available(&self, node: u8) -> bool { self.visit(node, &mut BTreeSet::new()) }
    fn visit(&self, node: u8, active: &mut BTreeSet<u8>) -> bool {
        if self.failed.contains(&node) || !active.insert(node) { return false; }
        let result = match self.edges.get(&node) {
            Some(deps) => deps.iter().all(|d| self.visit(*d, active)),
            None => false, // undeclared dependencies are not assumed available
        };
        active.remove(&node);
        result
    }
}

#[derive(Debug)]
struct Admission { per_tenant: [u32; 2], used: [u32; 2] }
impl Admission {
    fn admit(&mut self, tenant: usize, amount: u32) -> Result<()> {
        if tenant >= self.used.len() { return Err(Failure::Fenced); }
        if amount == 0 || amount > self.per_tenant[tenant] - self.used[tenant] { return Err(Failure::Overloaded); }
        self.used[tenant] += amount;
        Ok(())
    }
}

fn plan_commit(current: &mut u32, version: u32, invariant: bool) -> Result<()> {
    if *current != version { return Err(Failure::Stale); }
    if !invariant { return Err(Failure::InvariantViolation); }
    *current = current.checked_add(1).ok_or(Failure::InvariantViolation)?;
    Ok(())
}

// Enumerate all action schedules of a fixed length, in lexical order; no randomness,
// real time, threads or network. Actions are a bounded abstract event alphabet.
fn schedules(alphabet: usize, depth: usize, mut f: impl FnMut(&[usize])) {
    fn walk(alphabet: usize, prefix: &mut Vec<usize>, depth: usize, f: &mut impl FnMut(&[usize])) {
        if depth == 0 { f(prefix); return; }
        for action in 0..alphabet { prefix.push(action); walk(alphabet, prefix, depth - 1, f); prefix.pop(); }
    }
    walk(alphabet, &mut Vec::new(), depth, &mut f);
}

#[test]
fn res001_budget_exhaustion_and_duplicate_commit() {
    let mut b = Budget::new(3);
    for id in 0..3 { assert_eq!(b.reserve(true, id, 1), Ok(())); assert_eq!(b.commit(true, id), Ok(true)); }
    assert_eq!(b.reserve(true, 3, 1), Err(Failure::Overloaded));
    assert_eq!(b.commit(false, 0), Err(Failure::Partitioned));
    assert_eq!(b.commit(true, 0), Ok(false));
    assert_eq!(b.reserve(true, 0, 2), Err(Failure::Conflict));
    assert_eq!(b.used(), 3);
}

#[test]
fn res001_exhaustive_budget_schedules() {
    let mut count = 0;
    schedules(7, 5, |trace| {
        let mut b = Budget::new(2);
        let mut effects = 0;
        for &a in trace {
            match a {
                0..=2 => { let _ = b.reserve(true, a as u32, 1); }
                3..=5 => { if b.commit(true, (a - 3) as u32) == Ok(true) { effects += 1; } }
                _ => {
                    let before = b.clone();
                    assert_eq!(b.reserve(false, 9, 1), Err(Failure::Partitioned));
                    assert_eq!(before, b);
                }
            }
            assert!(effects <= b.used() && b.used() <= 2, "{trace:?}");
        }
        count += 1;
    });
    assert_eq!(count, 16_807);
}

#[test]
fn res002_canary_health_and_stale_evidence() {
    for health in [None, Some(false)] {
        let mut rollout = Rollout::new();
        assert_eq!(rollout.expand(1, 1, health), Err(Failure::InvariantViolation));
        assert!(!rollout.expanded);
        assert_eq!(rollout.expand(1, 1, Some(true)), Err(Failure::InvariantViolation));
    }
    let mut r = Rollout::new();
    assert_eq!(r.expand(1, 2, Some(true)), Err(Failure::Stale));
    assert_eq!(r.expand(1, 1, Some(true)), Ok(()));
    assert_eq!(r.expand(1, 1, Some(true)), Err(Failure::Stale));
}

#[test]
fn res004_res009_independence_and_shared_dependency_control() {
    // 0=application,1=control,2=network,3=recovery,4=management network,5=monitor
    let mut graph = Dependencies {
        edges: BTreeMap::from([(0, vec![1,2]), (1, vec![2]), (2, vec![]), (3, vec![4]), (4, vec![]), (5, vec![4])]),
        failed: BTreeSet::from([0,1,2]),
    };
    assert!(!graph.available(0)); assert!(graph.available(3)); assert!(graph.available(5));
    graph.edges.insert(3, vec![2]); // counterexample: nominally independent actor is not independent
    assert!(!graph.available(3));
    graph.edges.insert(3, vec![99]); assert!(!graph.available(3));
}

#[test]
fn res005_res012_res014_res017_fence_and_migration() {
    let mut s = Sink::new();
    assert_eq!(s.write(true, 0, 1, 1, 5, false), Ok(5));
    assert_eq!(s.fence(false, 1), Err(Failure::Partitioned));
    assert_eq!(s.fence(true, 1), Ok(2));
    let before = s.clone();
    assert_eq!(s.write(true, 0, 1, 2, 9, false), Err(Failure::Fenced));
    assert_eq!(s.write(true, 1, 2, 2, 9, false), Err(Failure::Fenced));
    assert_eq!(s, before);
    assert_eq!(s.activate(true, 2, 1, false), Err(Failure::InvariantViolation));
    assert_eq!(s.activate(true, 2, 1, true), Ok(()));
    assert_eq!(s.activate(true, 2, 0, true), Err(Failure::Fenced));
    assert_eq!(s.write(true, 1, 2, 2, 9, false), Ok(14));
    assert_eq!(s.write(true, 0, 1, 1, 5, false), Err(Failure::Fenced));
    assert_eq!(s.total, 14);
}

#[test]
fn res012_exhaustive_fence_schedules() {
    let mut count = 0;
    schedules(6, 5, |trace| {
        let mut s = Sink::new();
        for &a in trace {
            let before = s.clone();
            match a {
                0 => { let _ = s.fence(true, 1); }
                1 => { let _ = s.activate(true, 2, 1, true); }
                2 => { let _ = s.write(true, 0, 1, 5, 1, false); }
                3 => { let _ = s.write(true, 1, 2, 5, 1, false); }
                4 => { assert_eq!(s.fence(false, s.epoch), Err(Failure::Partitioned)); assert_eq!(s, before); }
                _ => { let _ = s.activate(true, 2, 0, true); }
            }
            assert!(s.epoch >= before.epoch);
            if s.epoch == 2 && s.owner == Some(1) && before.owner == Some(1) { assert_eq!(s.owner, before.owner); }
            assert!(s.total <= 1, "{trace:?}");
            assert_eq!(s.total as usize, s.receipts.len());
        }
        count += 1;
    });
    assert_eq!(count, 7_776);
}

#[test]
fn res007_res016_bounded_admission_and_reserved_tenant_capacity() {
    let mut a = Admission { per_tenant: [2,1], used: [0,0] };
    assert_eq!(a.admit(0, 2), Ok(())); assert_eq!(a.admit(0, 1), Err(Failure::Overloaded));
    assert_eq!(a.admit(1, 1), Ok(())); assert_eq!(a.admit(2, 1), Err(Failure::Fenced));
    assert_eq!(a.used, [2,1]);
}

#[test]
fn res015_stale_plan_and_failed_invariant_have_no_effect() {
    let mut current = 4;
    assert_eq!(plan_commit(&mut current, 3, true), Err(Failure::Stale));
    assert_eq!(plan_commit(&mut current, 4, false), Err(Failure::InvariantViolation));
    assert_eq!(current, 4);
    assert_eq!(plan_commit(&mut current, 4, true), Ok(()));
    assert_eq!(current, 5);
}

#[test]
fn res018_failed_rollback_stops_progress_and_escalates() {
    let mut r = Rollout::new();
    assert_eq!(r.expand(1, 1, Some(true)), Ok(()));
    r.rollback(false);
    assert!(r.expanded && r.stopped && r.escalated);
    assert_eq!(r.expand(2, 1, Some(true)), Err(Failure::InvariantViolation));
}

#[test]
fn res019_cyclic_and_missing_dependencies_fail_closed() {
    let graph = Dependencies { edges: BTreeMap::from([(0, vec![1]), (1, vec![0]), (2, vec![])]), failed: BTreeSet::new() };
    assert!(!graph.available(0)); assert!(graph.available(2)); assert!(!graph.available(3));
}

#[test]
fn res020_unknown_reply_then_takeover_and_retry() {
    let mut s = Sink::new();
    assert_eq!(s.write(true, 0, 1, 7, 12, true), Err(Failure::Indeterminate));
    assert_eq!(s.fence(true, 1), Ok(2));
    assert_eq!(s.activate(true, 2, 1, true), Ok(()));
    assert_eq!(s.write(true, 1, 2, 7, 12, false), Ok(12));
    assert_eq!(s.write(true, 1, 2, 7, 13, false), Err(Failure::Conflict));
    assert_eq!(s.write(true, 0, 1, 7, 12, false), Err(Failure::Fenced));
    assert_eq!(s.version, 1); assert_eq!(s.total, 12);
}

#[test]
fn overflow_is_fail_closed() {
    let mut s = Sink::new();
    s.epoch = u32::MAX;
    let before = s.clone();
    assert_eq!(s.fence(true, u32::MAX), Err(Failure::InvariantViolation));
    assert_eq!(s, before);
    s.total = u32::MAX;
    let before = s.clone();
    assert_eq!(s.write(true, 0, u32::MAX, 1, 1, false), Err(Failure::InvariantViolation));
    assert_eq!(s, before);
}

// Additional narrow controls; none constitutes a deployed recovery service.
#[derive(Debug, PartialEq, Eq)]
struct Retry { remaining: u8, attempts: u8 }
impl Retry {
    fn attempt(&mut self, dependency_available: bool) -> Result<()> {
        if self.remaining == 0 { return Err(Failure::Overloaded); }
        self.remaining -= 1;
        self.attempts += 1;
        if dependency_available { Ok(()) } else { Err(Failure::Partitioned) }
    }
}
#[test]
fn res003_dns_loss_shared_retry_budget() {
    let mut retry = Retry { remaining: 3, attempts: 0 };
    for _ in 0..3 { assert_eq!(retry.attempt(false), Err(Failure::Partitioned)); }
    assert_eq!(retry.attempt(true), Err(Failure::Overloaded));
    assert_eq!(retry.attempts, 3);
    // Degraded mode uses an explicitly prevalidated independent route only.
    let graph = Dependencies { edges: BTreeMap::from([(0, vec![1]), (1, vec![]), (2, vec![])]), failed: BTreeSet::from([1]) };
    assert!(!graph.available(0)); assert!(graph.available(2));
}

#[derive(Debug, PartialEq, Eq)]
struct Config { versions: [u32; 2], value: [u8; 2] }
impl Config {
    fn apply(&mut self, principal: usize, tenant: usize, expected: u32, value: u8) -> Result<()> {
        if tenant >= self.versions.len() || principal != tenant { return Err(Failure::Fenced); }
        if self.versions[tenant] != expected { return Err(Failure::Stale); }
        if value > 10 { return Err(Failure::InvariantViolation); }
        let next = expected.checked_add(1).ok_or(Failure::InvariantViolation)?;
        self.versions[tenant] = next;
        self.value[tenant] = value;
        Ok(())
    }
}
#[test]
fn res006_invalid_or_cross_tenant_config_no_mutation() {
    let mut c = Config { versions: [0,0], value: [1,2] };
    assert_eq!(c.apply(0,0,0,255), Err(Failure::InvariantViolation));
    assert_eq!(c.apply(0,1,0,5), Err(Failure::Fenced));
    assert_eq!(c.value,[1,2]); assert_eq!(c.versions,[0,0]);
    assert_eq!(c.apply(0,0,0,3),Ok(()));
    assert_eq!(c.apply(0,0,0,4),Err(Failure::Stale));
    assert_eq!(c.value,[3,2]); assert_eq!(c.versions,[1,0]);
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Resource { payload: u32, dependencies: Vec<u8> }
#[derive(Clone, Debug, PartialEq, Eq)]
struct Deleted { graph: BTreeMap<u8, Resource>, until: u32 }
#[derive(Clone, Debug, PartialEq, Eq)]
struct Inventory { live: BTreeMap<u8, Resource>, tombstone: Option<Deleted> }
impl Inventory {
    fn delete_all(&mut self, authorized: bool, now: u32, retention: u32) -> Result<()> {
        if !authorized || self.tombstone.is_some() { return Err(Failure::Fenced); }
        if retention == 0 { return Err(Failure::InvariantViolation); }
        let until = now.checked_add(retention).ok_or(Failure::InvariantViolation)?;
        self.tombstone = Some(Deleted { graph: std::mem::take(&mut self.live), until });
        Ok(())
    }
    fn restore(&mut self, authorized: bool, now: u32) -> Result<()> {
        if !authorized { return Err(Failure::Fenced); }
        let snapshot = self.tombstone.as_ref().ok_or(Failure::Stale)?;
        if now >= snapshot.until || !self.live.is_empty() { return Err(Failure::Stale); }
        let graph = Dependencies {
            edges: snapshot.graph.iter().map(|(&id, r)| (id, r.dependencies.clone())).collect(),
            failed: BTreeSet::new(),
        };
        if !snapshot.graph.keys().all(|&id| graph.available(id)) { return Err(Failure::InvariantViolation); }
        self.live = self.tombstone.take().ok_or(Failure::Stale)?.graph;
        Ok(())
    }
}
#[test]
fn res008_deletion_restore_graph_and_retention() {
    let original = BTreeMap::from([(1,Resource{payload:9,dependencies:vec![]}), (2,Resource{payload:7,dependencies:vec![1]})]);
    let mut i = Inventory { live:original.clone(), tombstone:None };
    assert_eq!(i.delete_all(false,1,5), Err(Failure::Fenced));
    assert_eq!(i.live, original);
    assert_eq!(i.delete_all(true,1,5),Ok(())); assert!(i.live.is_empty());
    assert_eq!(i.restore(false,2),Err(Failure::Fenced));
    let mut expired = i.clone();
    assert_eq!(expired.restore(true,6),Err(Failure::Stale));
    assert!(expired.live.is_empty());
    assert_eq!(i.restore(true,5),Ok(())); assert_eq!(i.live,original);
    assert_eq!(i.restore(true,5),Err(Failure::Stale));
}

#[test]
fn res010_independent_verified_boot_selection() {
    // Abstract boot acceptance and availability; not an image signature verifier.
    fn boot(primary: bool, recovery_verified: bool, independent_available: bool) -> Result<u8> {
        if primary { Ok(0) } else if recovery_verified && independent_available { Ok(1) } else { Err(Failure::InvariantViolation) }
    }
    assert_eq!(boot(false,true,true),Ok(1));
    assert_eq!(boot(false,false,true),Err(Failure::InvariantViolation));
    assert_eq!(boot(false,true,false),Err(Failure::InvariantViolation));
    assert_eq!(boot(true,false,false),Ok(0));
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct RestartBudget { root: u8, local: [u8;2] }
impl RestartBudget {
    fn restart(&mut self, child: usize) -> Result<()> {
        if child >= self.local.len() { return Err(Failure::Fenced); }
        if self.root == 0 || self.local[child] == 0 { return Err(Failure::Overloaded); }
        self.root -= 1; self.local[child] -= 1;
        Ok(())
    }
}
#[test]
fn res011_hierarchical_restart_budget_atomic_admission() {
    let mut b = RestartBudget { root:3,local:[2,2] };
    assert_eq!(b.restart(0),Ok(())); assert_eq!(b.restart(0),Ok(()));
    let before=b.clone(); assert_eq!(b.restart(0),Err(Failure::Overloaded)); assert_eq!(b,before);
    assert_eq!(b.restart(1),Ok(())); assert_eq!(b.restart(1),Err(Failure::Overloaded));
    assert_eq!(b.root,0); assert_eq!(b.local,[0,1]);
}

#[test]
fn res013_corrupt_checkpoint_bytes_fail_activation() {
    // Exact trusted byte anchor for this tiny fixture only; production uses
    // authenticated identity/schema/epoch and a collision-resistant digest.
    let expected = [1u8,2,3,4];
    let mut s=Sink::new();
    assert_eq!(s.fence(true,1),Ok(2));
    for position in 0..expected.len() {
        let mut corrupted=expected; corrupted[position] ^= 1;
        assert_eq!(s.activate(true,2,1,corrupted==expected),Err(Failure::InvariantViolation));
        assert_eq!(s.owner,None);
    }
    assert_eq!(s.activate(true,2,1,expected==[1,2,3,4]),Ok(()));
    assert_eq!(s.owner,Some(1));
}
