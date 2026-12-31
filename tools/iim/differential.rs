//! Host differential check. Build against the companion iim.rs using --extern iim.
use iim::{Book, Rental};
use std::collections::BTreeMap;
fn valid(rows: &BTreeMap<u32, Rental>, t: u64) -> bool {
    let mut busy = std::collections::BTreeSet::new();
    for r in rows.values() {
        if r.start >= r.end {
            return false;
        }
        if r.until.is_some_and(|d| d <= t) {
            continue;
        }
        for day in r.start..r.end {
            if !busy.insert((r.car, day)) {
                return false;
            }
        }
    }
    true
}
#[test]
fn fresh_equivalence() {
    let b = Book::default();
    let mut seed = 27u64;
    let mut next = || {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        (seed >> 32) as u32
    };
    let mut rows = BTreeMap::new();
    let mut accepted = 0;
    let mut published_time = 0;
    for t in 1..=1000000u64 {
        let mut candidate = rows.clone();
        let mut batch = vec![];
        for _ in 0..1 + next() % 4 {
            let id = next() % 32;
            if let Some(old) = candidate.remove(&id) {
                batch.push((old, -1))
            }
            if next() % 4 != 0 {
                let start = (next() % 24) as i32 - 12;
                let r = Rental {
                    id,
                    car: next() % 4,
                    start,
                    end: start + (next() % 6) as i32,
                    until: (next() % 2 == 0).then_some(t + 5),
                };
                candidate.insert(id, r);
                batch.push((r, 1));
            }
        }
        let before = b.snapshot();
        let ok = valid(&candidate, t);
        assert_eq!(b.apply(|| t, &batch).is_ok(), ok, "step {t} {batch:?}");
        if ok {
            rows = candidate;
            published_time = t;
            accepted += 1;
        } else {
            assert_eq!(before, b.snapshot())
        }
        let s = b.snapshot();
        assert_eq!(s.rows, rows);
        assert_eq!(s.time, published_time);
        assert_eq!(s.version, accepted);
        let mut groups = BTreeMap::<u32, Vec<i64>>::new();
        for r in rows
            .values()
            .filter(|r| r.until.map_or(true, |d| s.time < d))
        {
            groups
                .entry(r.car)
                .or_default()
                .push(i64::from(r.end) - i64::from(r.start));
        }
        assert_eq!(s.durations.len(), groups.len());
        for (car, v) in groups {
            let a = &s.durations[&car];
            assert_eq!(
                (a.count, a.sum, a.min(), a.max()),
                (
                    v.len() as u64,
                    v.iter().map(|x| i128::from(*x)).sum(),
                    v.iter().min().copied(),
                    v.iter().max().copied()
                )
            );
        }
    }
    assert!(accepted > 0 && accepted < 1000000);
}
