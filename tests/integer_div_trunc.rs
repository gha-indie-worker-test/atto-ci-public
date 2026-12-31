//! `Integer.div_trunc(a, b)`: truncating i64 division under the same proof
//! boundary as int `/`. A divisor that is not proven positive, or a proven
//! constant that would fail, is rejected; it never becomes a Wasm trap.
use atto_compiler::compile;
use std::io::Write;
use std::process::{Command, Stdio};

const GUARD: &str = "if y <= 0 do return -1; fi";

fn code(source: &str) -> String {
    match compile(source) {
        Ok(_) => "COMPILED".into(),
        Err(e) => e.to_string(),
    }
}

fn lit(n: i64) -> String {
    n.to_string()
}

#[test]
fn values_match_an_i128_reference() {
    let left = [i64::MIN, i64::MIN + 1, -1_000_000_007, -7, -6, -1, 0, 1, 6, 7, 1_000_000_007, i64::MAX - 1, i64::MAX];
    let positive = [1, 2, 3, 7, 8, 4_294_967_296, i64::MAX];
    let mut body = String::new();
    let mut id = 100;
    let mut check = |call: String, want: i128| {
        id += 1;
        body += &format!("  if {call} != {} do return {id}; fi\n", lit(i64::try_from(want).expect("fits")));
    };
    for a in left {
        for b in positive {
            // Rust's integer division truncates toward zero, as the spec requires.
            let want = i128::from(a) / i128::from(b);
            check(format!("divide({}, {})", lit(a), lit(b)), want);
            check(format!("Integer.div_trunc({}, {})", lit(a), lit(b)), want);
        }
    }
    for (a, b) in [(7, -2), (-7, -2), (i64::MIN, i64::MIN), (i64::MAX, i64::MIN), (42, -1), (i64::MAX, -1)] {
        check(format!("Integer.div_trunc({}, {})", lit(a), lit(b)), i128::from(a) / i128::from(b));
    }
    check("Integer.div_trunc(Integer.div_trunc(100, 7), 3)".into(), 4);
    check("Integer.div_trunc(40 + 45, 1 + 1) * 2 + Integer.rem(85, 2)".into(), 85);
    let source = format!(
        "fnc divide(int x, int y): int {{\n  {GUARD}\n  return Integer.div_trunc(x, y);\n}}\npub fnc main(): int {{\n{body}  return 42;\n}}\n"
    );
    let wasm = compile(&source).unwrap_or_else(|e| panic!("{e}"));
    let mut child = Command::new("node")
        .args(["-e", "const m=new WebAssembly.Module(require('fs').readFileSync(0));if(WebAssembly.Module.imports(m).length)throw Error('imports');console.log(String(new WebAssembly.Instance(m,{}).exports.main()))"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .expect("node");
    child.stdin.take().unwrap().write_all(&wasm).unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "42", "the number names the failing check");
}

#[test]
fn emits_the_same_wasm_as_int_division() {
    for (named, infix) in [
        ("Integer.div_trunc(x, y)", "x / y"),
        ("Integer.div_trunc(x + 1, y)", "(x + 1) / y"),
        ("Integer.div_trunc(x, 8)", "x / 8"),
    ] {
        let source = |e: &str| {
            format!("fnc divide(int x, int y): int {{ {GUARD} return {e}; }} pub fnc main(): int {{ return divide(84, 2); }}")
        };
        assert_eq!(compile(&source(named)).expect(named), compile(&source(infix)).expect(infix), "{named}");
    }
}

#[test]
fn unproven_or_failing_division_is_rejected() {
    for body in [
        "return Integer.div_trunc(x, y);",
        "if y < 0 do return -1; fi return Integer.div_trunc(x, y);",
        "if x <= 0 do return -1; fi return Integer.div_trunc(x, y);",
        "if y <= 0 do return -1; fi return Integer.div_trunc(x, y - 1);",
        "return Integer.div_trunc(x, 0);",
        "return Integer.div_trunc(x, -1);",
        "return Integer.div_trunc(-9223372036854775808, -1);",
    ] {
        let source = format!("fnc divide(int x, int y): int {{ {body} }} pub fnc main(): int {{ return divide(84, 2); }}");
        let got = code(&source);
        assert!(got.contains("E_UNSUPPORTED") && got.contains("proven nonzero divisor"), "{body}: {got}");
    }
}

#[test]
fn operands_arity_and_shadowing_fail_closed() {
    for (source, want) in [
        ("pub fnc main(): int { return Integer.div_trunc(true, 1); }", "Integer.div_trunc requires exact int operands"),
        ("pub fnc main(): int { return Integer.div_trunc(1, 2.0); }", "Integer.div_trunc requires exact int operands"),
        ("pub fnc main(): int { return Integer.div_trunc(1); }", "E_ARITY"),
        ("pub fnc main(): int { return Integer.div_trunc(1, 2, 3); }", "E_ARITY"),
        ("pub fnc main(): int { const Integer = 7; return Integer.div_trunc(1, 2); }", "E_INTEGER_SHADOW"),
        ("fnc Integer(): int { return 1; } pub fnc main(): int { return Integer.div_trunc(1, 2); }", "E_INTEGER_SHADOW"),
    ] {
        let got = code(source);
        assert!(got.contains(want), "{source}: {got}");
    }
    assert_ne!(code("pub fnc main(): int { return Integer.div_floor(7, 2); }"), "COMPILED");
}
