// Experimental fixture frontend. Never splice arbitrary input into generated code.
use std::fmt::Write;

fn lower(src: &str) -> Result<String, &'static str> {
    const HEADER: &str = "define serial actor Counter {\n    var value: u64 = 1;\n    reversible sync mtd apply(amount: u64): void {\n";
    let body = src
        .strip_prefix(HEADER)
        .and_then(|s| s.strip_suffix("    }\n}\n"))
        .ok_or("unsupported actor")?;
    let mut ops = Vec::new();
    for line in body.lines() {
        if ops.len() == 64 {
            return Err("too many operations");
        }
        ops.push(match line.trim() {
            "value = value.wrapping_add(amount);" => {
                ('A', 'S', "x.wrapping_add(m)", "x.wrapping_sub(m)")
            }
            "value = value.wrapping_sub(amount);" => {
                ('S', 'A', "x.wrapping_sub(m)", "x.wrapping_add(m)")
            }
            "value = value ^ amount;" => ('X', 'X', "x ^ m", "x ^ m"),
            "value = 0;" => return Err("information loss requires a journal"),
            _ => return Err("unsupported operation or effect"),
        });
    }
    if ops.is_empty() {
        return Err("empty transition");
    }
    let mut out = String::from("// counter-v1 ");
    out.extend(ops.iter().map(|op| op.0));
    out.push('/');
    out.extend(ops.iter().rev().map(|op| op.1));
    out.push('\n');
    for name in ["forward", "inverse"] {
        writeln!(out, "fn {name}(mut x: u64, m: u64) -> u64 {{").unwrap();
        for i in 0..ops.len() {
            let expr = if name == "forward" {
                ops[i].2
            } else {
                ops[ops.len() - 1 - i].3
            };
            writeln!(out, "    x = {expr};").unwrap();
        }
        out.push_str("    x\n}\n");
    }
    Ok(out)
}

fn main() -> Result<(), &'static str> {
    print!("{}", lower(include_str!("counter.atto"))?);
    Ok(())
}

#[test]
fn reject_loss_effects_and_limits() {
    let src = include_str!("counter.atto");
    for bad in [
        "value = 0;",
        "send(amount);",
        "value = value / amount;",
        "value = value ^ amount;\n".repeat(65).as_str(),
    ] {
        assert!(lower(&src.replace("value = value ^ amount;", bad)).is_err());
    }
    assert!(lower(&src.replace("serial ", "")).is_err());
}

#[test]
fn reverse_order_and_subtraction() {
    let src = include_str!("counter.atto").replace("wrapping_add", "wrapping_sub");
    assert!(lower(&src).unwrap().starts_with("// counter-v1 SX/XA\n"));
}
