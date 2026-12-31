// Host reference only; no Atto guest or allocation evidence.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
struct NonCopyKey(String);
struct Record { group: NonCopyKey, rank: u32 }
fn key(r: &Record) -> (&NonCopyKey, std::cmp::Reverse<u32>) {
    (&r.group, std::cmp::Reverse(r.rank))
}
#[test]
fn borrowed_keys() {
    let mut rows = [
        Record { group: NonCopyKey("b".into()), rank: 1 },
        Record { group: NonCopyKey("a".into()), rank: 1 },
        Record { group: NonCopyKey("a".into()), rank: 2 },
    ];
    rows.sort_by(|a,b| key(a).cmp(&key(b)));
    assert_eq!(rows.iter().map(|r| r.rank).collect::<Vec<_>>(), vec![2,1,1]);
    assert_eq!(rows[2].group.0,"b");
    for a in &rows { for b in &rows { for c in &rows {
        assert_eq!(key(a).cmp(&key(b)),key(b).cmp(&key(a)).reverse());
        if key(a) <= key(b) && key(b) <= key(c) { assert!(key(a) <= key(c)); }
    }}}
}
