//! Independent fixture oracle for closed readonly resource receipts.
//! Not a general proof checker or an artifact admission mechanism.
use std::{env, fs, io::Read, path::Path, process::ExitCode};

const MARKER: &str = "ATTO_READONLY_RESOURCE_V1";
const MAX_BYTES: u64 = 1024 * 1024;

fn expected(fixture: &str) -> Option<(usize, usize)> {
    match fixture {
        "ordinary" => Some((16, 3)),
        "leaf" => Some((16, 2)),
        "wide" => Some((24, 3)),
        _ => None,
    }
}
fn prefix(backend: &str) -> Option<&'static str> {
    match backend {
        "llvm" | "cranelift" => Some("; "),
        "forge-x86_64" => Some("# "),
        "forge-arm64" => Some("// "),
        _ => None,
    }
}
fn check(backend: &str, fixture: &str, text: &str) -> Result<(), String> {
    let (payload, depth) = expected(fixture).ok_or("unknown independent fixture")?;
    let comment = prefix(backend).ok_or("unknown backend format")?;
    let expected_line = format!("{comment}{MARKER} root_objects=1 root_payload_bytes={payload} guest_call_depth={depth} heap_ops=0");
    let mut candidates = text.lines().filter(|line| line.contains(MARKER));
    if candidates.next() != Some(expected_line.as_str()) || candidates.next().is_some() {
        return Err("resource receipt absent, ambiguous, or inconsistent with fixture oracle".into());
    }
    // Independent, intentionally narrow structural cross-check for the
    // exact LLVM closed profile: its single root slot must be the expected
    // i64 array, not merely a matching comment. No general IR parsing claim.
    if backend == "llvm" {
        let allocations: Vec<_> = text.lines().filter(|line| line.contains(" = alloca ")).collect();
        let shape = format!(" = alloca [{} x i64], align 8", payload / 8);
        if allocations.len() != 1 || !allocations[0].ends_with(&shape) {
            return Err("LLVM fixture stack-object shape disagrees with receipt".into());
        }
    }
    // Narrow CLIF structural check: one explicit stack slot with the
    // expected payload size. This is not a complete CLIF parser.
    if backend == "cranelift" {
        let slots: Vec<_> = text.lines().filter_map(|line| {
            let (name, decl) = line.trim().split_once(" = explicit_slot ")?;
            Some((name, decl))
        }).collect();
        if slots.len() != 1 {
            return Err("Cranelift fixture must contain one explicit stack slot".into());
        }
        let (slot, decl) = slots[0];
        let size = decl.split(|ch: char| ch == ',' || ch.is_whitespace()).next()
            .and_then(|n| n.parse::<usize>().ok());
        if !slot.starts_with("ss") || !slot[2..].bytes().all(|b| b.is_ascii_digit())
            || slot.len() == 2 || size != Some(payload) {
            return Err("Cranelift fixture stack slot disagrees with receipt".into());
        }
        if !text.lines().any(|line| {
            line.split_once(" = stack_addr.").is_some_and(|(_, operands)| {
                operands.split(|ch: char| ch == ',' || ch.is_whitespace()).any(|word| word == slot)
            })
        }) {
            return Err("Cranelift fixture does not reference the expected stack slot".into());
        }
    }
    Ok(())
}
fn read_text(path: &Path) -> Result<String, String> {
    let f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    f.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES { return Err("fixture output exceeds limit".into()); }
    String::from_utf8(bytes).map_err(|_| "fixture output is not UTF-8".into())
}
fn run() -> Result<(), String> {
    let args: Vec<_> = env::args_os().collect();
    if args.len() != 4 { return Err("usage: readonly-receipt-oracle BACKEND FIXTURE TEXT-ARTIFACT".into()); }
    let backend = args[1].to_str().ok_or("backend encoding")?;
    let fixture = args[2].to_str().ok_or("fixture encoding")?;
    let artifact = read_text(Path::new(&args[3]))?;
    check(backend, fixture, &artifact)?;
    println!("READONLY_FIXTURE_RECEIPT_PASS backend={backend} fixture={fixture}");
    Ok(())
}
fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => { eprintln!("{e}"); ExitCode::FAILURE }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn line(p: &str, payload: usize, depth: usize) -> String {
        format!("{p}{MARKER} root_objects=1 root_payload_bytes={payload} guest_call_depth={depth} heap_ops=0")
    }
    #[test]
    fn independent_fixture_matrix() {
        for b in ["llvm", "cranelift", "forge-x86_64", "forge-arm64"] {
            for (fixture, payload, depth) in [("ordinary",16,3), ("leaf",16,2), ("wide",24,3)] {
                let receipt = line(prefix(b).unwrap(), payload, depth);
                let text = if b == "llvm" {
                    format!("  %v0 = alloca [{} x i64], align 8\n{receipt}\n", payload / 8)
                } else if b == "cranelift" {
                    format!("    ss0 = explicit_slot {payload}, align = 8\n    v0 = stack_addr.i64 ss0\n{receipt}\n")
                } else { format!("{receipt}\n") };
                assert!(check(b, fixture, &text).is_ok());
            }
        }
    }
    #[test]
    fn rejects_inconsistent_reports() {
        let good = line("# ", 16, 3);
        for wrong in [
            String::new(), line("# ", 24, 3), line("# ", 16, 2),
            line("; ", 16, 3), format!("{good}\n{good}"),
            format!("{good} extra=0"), good.replace("heap_ops=0", "heap_ops=1"),
        ] {
            assert!(check("forge-x86_64", "ordinary", &wrong).is_err());
        }
        assert!(check("unknown", "ordinary", &good).is_err());
        assert!(check("forge-x86_64", "unknown", &good).is_err());
    }
    #[test]
    fn clif_comment_is_not_sufficient_structural_evidence() {
        let receipt = line("; ", 16, 3);
        for wrong in [
            receipt.clone(),
            format!("ss0 = explicit_slot 24\nv0 = stack_addr.i64 ss0\n{receipt}"),
            format!("ss0 = explicit_slot 16\nss1 = explicit_slot 16\nv0 = stack_addr.i64 ss0\n{receipt}"),
            format!("ss0 = explicit_slot 16\nv0 = stack_addr.i64 ss1\n{receipt}"),
            format!("ss0 = explicit_slot 16\n{receipt}"),
        ] { assert!(check("cranelift", "ordinary", &wrong).is_err()); }
    }
    #[test]
    fn llvm_comment_is_not_sufficient_structural_evidence() {
        let receipt = line("; ", 16, 3);
        for wrong in [
            receipt.clone(),
            format!("  %v0 = alloca [3 x i64], align 8\n{receipt}"),
            format!("  %v0 = alloca [2 x i64], align 8\n  %v1 = alloca [2 x i64], align 8\n{receipt}"),
        ] { assert!(check("llvm", "ordinary", &wrong).is_err()); }
    }
}
