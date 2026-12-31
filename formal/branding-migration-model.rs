#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Disposition { LabelPreserve, MigrateWithAlias, Hold }

#[derive(Clone, Copy)]
struct Evidence { historical: bool, abi: bool, pinned: bool, active: bool, canonical: bool, alias: bool }

impl Evidence {
    fn from_bits(bits: u8) -> Self {
        let bit = |n: u32| bits & (1u8 << n) != 0;
        Self { historical: bit(0), abi: bit(1), pinned: bit(2), active: bit(3), canonical: bit(4), alias: bit(5) }
    }
    fn frozen(self) -> bool { self.historical || self.abi || self.pinned }
}

fn classify(e: Evidence) -> Disposition {
    if e.frozen() { Disposition::LabelPreserve }
    else if e.active && e.canonical && e.alias { Disposition::MigrateWithAlias }
    else { Disposition::Hold }
}

fn obligations(e: Evidence, d: Disposition) -> [bool; 6] {
    let migrated = d == Disposition::MigrateWithAlias;
    [
        !e.frozen() || d == Disposition::LabelPreserve,
        !migrated || (!e.frozen() && e.active && e.canonical && e.alias),
        e.active || !migrated,
        e.canonical || !migrated,
        e.alias || !migrated,
        e.frozen() || e.active || d == Disposition::Hold,
    ]
}

#[test]
fn exhaustive_valuations() {
    let mut counts = [0usize; 3];
    for bits in 0..64 {
        let e = Evidence::from_bits(bits);
        let d = classify(e);
        assert!(obligations(e, d).iter().all(|v| *v), "valuation {}", bits);
        let expected = match (e.historical, e.abi, e.pinned, e.active, e.canonical, e.alias) {
            (true, _, _, _, _, _) | (_, true, _, _, _, _) | (_, _, true, _, _, _) => Disposition::LabelPreserve,
            (false, false, false, true, true, true) => Disposition::MigrateWithAlias,
            _ => Disposition::Hold,
        };
        assert_eq!(d, expected, "exact disposition for valuation {}", bits);
        counts[match d { Disposition::LabelPreserve => 0, Disposition::MigrateWithAlias => 1, Disposition::Hold => 2 }] += 1;
    }
    assert_eq!(counts, [56, 1, 7]);
}

#[test]
fn defective_models_are_rejected() {
    let defective: [fn(Evidence) -> Disposition; 3] = [
        |_| Disposition::MigrateWithAlias,
        |e| if e.historical { Disposition::Hold } else { classify(e) },
        |e| if !e.alias && e.active { Disposition::MigrateWithAlias } else { classify(e) },
    ];
    for model in defective {
        assert!((0..64).any(|bits| {
            let e = Evidence::from_bits(bits);
            obligations(e, model(e)).iter().any(|v| !v)
        }));
    }
}
