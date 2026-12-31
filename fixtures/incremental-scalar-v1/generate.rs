//! Emit 825 differential checks in small guests for bounded compiler frontends.
//! Run in an empty staging directory. AI attribution OpenAI Codex.
use std::fs::File;
use std::io::{self, Write};

fn literal(x: i64) -> String {
    if x < 0 { format!("(0 - {})", -x) } else { x.to_string() }
}

fn check(name: &str, args: &[i64], expected: i64) -> String {
    let inputs = args.iter().copied().map(literal).collect::<Vec<_>>().join(", ");
    format!("  if {name}({inputs}) != {}; do return 1; fi", literal(expected))
}

fn main() -> io::Result<()> {
    let mut checks = Vec::new();
    for a in -2..=2 {
        for b in -2..=2 {
            for c in -2..=2 {
                let side = if b == c || a == c { 1 } else if a == b { 2 } else { 0 };
                checks.push(check("merge_side", &[a, b, c], side));
                for d in -2..=2 {
                    let fresh = (a + c) * (b + d);
                    checks.push(check("join_delta_bounded", &[a, b, c, d], fresh - a * b));
                }
            }
        }
    }
    for total in [-1_000_000_000i64, 0, 1_000_000_000] {
        for price in [-100_000, -1, 0, 1, 100_000] {
            for dw in [-10_000, -1, 0, 1, 10_000] {
                let sum = total + price * dw;
                let expected = if sum.abs() > 1_000_000_000 { 1_000_000_001 } else { sum };
                checks.push(check("sum_step_bounded", &[total, price, dw], expected));
            }
        }
    }
    assert_eq!(checks.len(), 825);
    for (i, chunk) in checks.chunks(12).enumerate() {
        let mut f = File::create_new(format!("sample{}.atto", i * 12))?;
        writeln!(f, "pub fnc main(): int {{")?;
        writeln!(f, "{}", chunk.join("\n"))?;
        writeln!(f, "  return 42;\n}}")?;
    }
    Ok(())
}
