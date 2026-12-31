// Standalone structural checker. No emitter code or solver dependency.
use std::io::{self, Read};

fn check(bytes: &[u8]) -> bool {
    let Some((header, code)) = std::str::from_utf8(bytes)
        .ok()
        .and_then(|s| s.split_once('\n'))
    else {
        return false;
    };
    let Some((f, r)) = header
        .strip_prefix("// counter-v1 ")
        .and_then(|s| s.split_once('/'))
    else {
        return false;
    };
    // This verifier is pinned to the reviewed fixture, including its initial state.
    if include_str!("counter.atto")
        != concat!(
            "define serial actor Counter {\n",
            "    var value: u64 = 1;\n",
            "    reversible sync mtd apply(amount: u64): void {\n",
            "        value = value.wrapping_add(amount);\n",
            "        value = value ^ amount;\n",
            "    }\n}\n"
        )
        || f != "AX"
        || f.len() != r.len()
    {
        return false;
    }
    // Adjacent cancellation proves the composition by induction on pair count.
    if !f
        .bytes()
        .rev()
        .zip(r.bytes())
        .all(|pair| matches!(pair, (b'A', b'S') | (b'S', b'A') | (b'X', b'X')))
    {
        return false;
    }
    let mut lines = code.split_terminator('\n');
    for (signature, ops) in [
        ("fn forward(mut x: u64, m: u64) -> u64 {", f),
        ("fn inverse(mut x: u64, m: u64) -> u64 {", r),
    ] {
        if lines.next() != Some(signature) {
            return false;
        }
        for op in ops.bytes() {
            let expected = match op {
                b'X' => "    x = x ^ m;",
                b'S' => "    x = x.wrapping_sub(m);",
                b'A' => "    x = x.wrapping_add(m);",
                _ => return false,
            };
            if lines.next() != Some(expected) {
                return false;
            }
        }
        if lines.next() != Some("    x") || lines.next() != Some("}") {
            return false;
        }
    }
    lines.next().is_none() && code.ends_with('\n')
}
fn main() -> Result<(), &'static str> {
    let mut buf = Vec::new();
    io::stdin()
        .take(4097)
        .read_to_end(&mut buf)
        .map_err(|_| "read failed")?;
    if buf.len() > 4096 || !check(&buf) {
        return Err("invalid counter-v1 artifact");
    }
    Ok(())
}
