use std::io::Write;
use std::process::{Command, Output, Stdio};

fn invoke(args: &[&str], input: &str) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_atto-tooling-mcp"))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("launch tool");
    if let Err(error) = child
        .stdin
        .take()
        .expect("pipe stdin")
        .write_all(input.as_bytes())
    {
        assert_eq!(error.kind(), std::io::ErrorKind::BrokenPipe);
    }
    child.wait_with_output().expect("collect output")
}

fn check(args: &[&str], input: &str, code: i32, expected: &str) {
    let result = invoke(args, input);
    let stderr = String::from_utf8(result.stderr).expect("UTF-8 diagnostics");
    assert_eq!(result.status.code(), Some(code), "{stderr}");
    if code == 2 {
        assert!(
            result.stdout.is_empty(),
            "invalid input published partial stdout"
        );
        assert!(
            stderr.contains(expected),
            "expected {expected:?} in {stderr:?}"
        );
    } else {
        assert!(stderr.is_empty(), "{stderr}");
        assert_eq!(String::from_utf8(result.stdout).unwrap(), expected);
    }
}

#[test]
fn requires_initialization_before_tool_listing() {
    check(&["examples/facts.json"], "{\"jsonrpc\":\"2.0\",\"id\":3,\"method\":\"tools/list\"}\n", 0, "{\"error\":{\"code\":-32002,\"message\":\"session not initialized\"},\"id\":3,\"jsonrpc\":\"2.0\"}\n");
}

#[test]
fn rejects_missing_index() {
    check(&["nonexistent-facts.json"], "", 2, "No such file");
}

#[test]
fn rejects_oversized_frame_before_json_parsing() {
    check(
        &["examples/facts.json"],
        &" ".repeat(65537),
        2,
        "record exceeds 65536 bytes",
    );
}
