// rustc --edition=2021 check.rs -o /tmp/callable-registry
// Emit portable fixture files into a fresh directory. No compiler claims.
use std::{collections::BTreeSet, env, fs, path::PathBuf};
fn main() {
    let dest = PathBuf::from(env::args_os().nth(1).expect("fresh output directory"));
    fs::create_dir(&dest).unwrap();
    let mut ids = BTreeSet::new();
    let mut counts = [0, 0];
    for row in include_str!("cases.tsv").lines().chain(include_str!("refs.tsv").lines()).chain(include_str!("intrinsics.tsv").lines()) {
        let mut fields = row.split('\t');
        let id = fields.next().unwrap();
        let expected = fields.next().unwrap();
        let source = fields.next().unwrap();
        assert!(fields.next().is_none() && source.contains("pub fnc main():int"));
        assert!(!id.is_empty() && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_'));
        assert!(ids.insert(id), "duplicate {id}");
        if expected == "reject" {
            counts[1] += 1;
        } else {
            assert_eq!(expected.parse::<i64>().unwrap().to_string(), expected);
            counts[0] += 1;
        }
        fs::write(dest.join(format!("{id}.atto")), source).unwrap();
        fs::write(dest.join(format!("{id}.expected")), expected).unwrap();
    }
    assert_eq!(counts, [98, 62]);
    println!("160 fixtures extracted. Run the compiler separately.");
}
