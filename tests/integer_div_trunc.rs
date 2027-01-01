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
fn the_operator_is_not_truncating_division() {
    for (named, infix) in [
        ("Integer.div_trunc(x, y)", "x / y"),
        ("Integer.div_trunc(x + 1, y)", "(x + 1) / y"),
        ("Integer.div_trunc(x, 8)", "x / 8"),
    ] {
        let source = |e: &str| {
            format!("fnc divide(int x, int y): int {{ {GUARD} return {e}; }} pub fnc main(): int {{ return divide(84, 2); }}")
        };
        compile(&source(named)).expect(named);
        assert_eq!(compile(&source(infix)).expect_err(infix).code, "E_TYPE", "{infix}");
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

/// This profile has no floating point, so it refuses `/` on two ints.
#[test]
fn overflow_recovery_profile_uses_the_named_operation() {
    let source = |e: &str| {
        format!("fnc q(int a, int b): int {{ try {{ return {e}; }} catch (e) {{ if e is type DivisionByZeroError {{ return -9; }} else {{ throw e; }} fi }} finally {{ }} }} pub fnc main(): int {{ return q(7, 2); }}")
    };
    compile(&source("Integer.div_trunc(a, b)")).expect("named division");
    assert_eq!(compile(&source("a / b")).unwrap_err().code, "E_INT_DIVISION");
    assert!(compile(&source("Integer.rem(a, b)")).is_err());
}

#[test]
fn struct_constructors_type_both_divisions() {
    let source = |e: &str| {
        format!("define struct Half {{int value;}} with {{constructor(int n){{self.value={e};}}}} pub fnc main():int{{const Half h=Half::make(84);return h.value;}}")
    };
    compile(&source("n")).expect("the program without a division");
    compile(&source("Integer.div_trunc(n, 2)")).expect("named division");
    assert!(compile(&source("n / 2")).is_err(), "a double does not fit the int field");
}

/// Restricted expression checks that admitted `/` admit the named operation.
#[test]
fn nested_set_and_named_stages_admit_the_named_operation() {
    for source in [
        "pub fnc main(): int { let int n = 84; val int m = (set n <- Integer.div_trunc(n, 2)) + 0; return m; }",
        "pub fnc main(): int { return 84 |> fnc half(int n): int { return Integer.div_trunc(n, 2); }; }",
    ] {
        if let Err(e) = compile(source) { panic!("{source}: {e}"); }
    }
}
