//! The borrow-checker tools over the real stdio transport.
#![cfg(unix)]
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Output, Stdio};

const FAKE: &str = "tests/fixtures/checker.sh";

fn serve(args: &[&str], calls: &[(&str, Value)]) -> Output {
    let mut text = concat!(
        r#"{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}"#,
        "\n",
        r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
        "\n"
    )
    .to_string();
    text += &format!(
        "{}\n",
        json!({"jsonrpc":"2.0","id":1,"method":"tools/list"})
    );
    for (at, (name, arguments)) in calls.iter().enumerate() {
        let call = json!({"jsonrpc":"2.0","id":at + 2,"method":"tools/call","params":{"name":name,"arguments":arguments}});
        text += &format!("{call}\n");
    }
    let mut child = Command::new(env!("CARGO_BIN_EXE_atto-tooling-mcp"))
        .args(args)
        .env("ATTO_BORROW_LOG", "must-not-reach-the-checker")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("launch server");
    // A server that refuses to start closes its input.
    let _ = child.stdin.take().unwrap().write_all(text.as_bytes());
    child.wait_with_output().unwrap()
}

/// The tool list, then one reply per call.
fn replies(args: &[&str], calls: &[(&str, Value)]) -> Vec<Value> {
    let output = serve(args, calls);
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "{stderr}");
    let text = String::from_utf8(output.stdout).unwrap();
    let all: Vec<Value> = text
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(all.len(), calls.len() + 2, "{text}");
    all[1..].to_vec()
}

fn names(list: &Value) -> Vec<&str> {
    let tools = list["result"]["tools"].as_array().unwrap();
    tools.iter().map(|t| t["name"].as_str().unwrap()).collect()
}

#[test]
fn each_part_brings_its_own_tools() {
    let facts = replies(
        &["examples/facts.json"],
        &[("check_borrow_source", json!({"source":""}))],
    );
    assert_eq!(names(&facts[0]), ["lookup_fact"]);
    assert_eq!(facts[1]["error"]["message"], "unknown tool");

    let checks = [
        "check_borrow_source",
        "verify_borrow_mir",
        "explain_borrow_code",
    ];
    let only = replies(
        &["--borrow-checker", FAKE],
        &[("lookup_fact", json!({"id":"demo"}))],
    );
    assert_eq!(names(&only[0]), checks);
    assert_eq!(only[1]["error"]["message"], "unknown tool");
    assert_eq!(
        only[0]["result"]["tools"][0]["annotations"]["readOnlyHint"],
        true
    );

    let all = replies(
        &[
            "examples/facts.json",
            "--borrow-checker",
            FAKE,
            "--borrow-db",
            "x.db",
        ],
        &[],
    );
    assert_eq!(
        names(&all[0]),
        [
            "lookup_fact",
            checks[0],
            checks[1],
            checks[2],
            "list_borrow_runs"
        ]
    );
    // Recording a run is a write, so the hint must say so.
    assert_eq!(
        all[0]["result"]["tools"][1]["annotations"]["readOnlyHint"],
        false
    );
}

#[test]
fn passes_the_text_and_only_fixed_options() {
    let source = "fnc main(): int { return 0; }\n// \"é\"";
    let all = replies(
        &["--borrow-checker", FAKE],
        &[
            ("check_borrow_source", json!({"source":source})),
            (
                "check_borrow_source",
                json!({"source":source,"path":"--db=evil","allow_legacy_syntax":true}),
            ),
            (
                "verify_borrow_mir",
                json!({"mir":{"schema":"atto-borrow-mir-v1"}}),
            ),
            ("explain_borrow_code", json!({"code":"E_MOVED"})),
        ],
    );
    let answer = |at: usize| &all[at]["result"]["structuredContent"];
    assert_eq!(
        answer(1)["args"],
        "check - --stdin-name=source.atto --format=json"
    );
    assert_eq!(answer(1)["bytes"], source.len());
    assert_eq!(answer(1)["env"], "");
    assert_eq!(
        answer(2)["args"],
        "check - --stdin-name=--db=evil --allow-legacy-syntax --format=json"
    );
    assert_eq!(answer(3)["args"], "verify-mir - --format=json");
    assert_eq!(answer(4)["title"], "moved");
    // Findings are an answer, not a failed call, and the text repeats them.
    assert_eq!(all[1]["result"]["isError"], false);
    let text = all[1]["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(&serde_json::from_str::<Value>(text).unwrap(), answer(1));
}

#[test]
fn records_and_lists_runs_only_with_a_database() {
    // The history file must exist before it is listed; any file will do here.
    let args = ["--borrow-checker", FAKE, "--borrow-db", FAKE];
    let all = replies(
        &args,
        &[
            ("check_borrow_source", json!({"source":"x"})),
            ("list_borrow_runs", json!({"limit":3})),
            ("list_borrow_runs", json!({"limit":501})),
        ],
    );
    let answer = |at: usize| &all[at]["result"]["structuredContent"]["args"];
    assert_eq!(
        *answer(1),
        format!("check - --stdin-name=source.atto --db {FAKE} --label=mcp --format=json")
    );
    assert_eq!(
        *answer(2),
        format!("history --limit=3 --db {FAKE} --format=json")
    );
    assert_eq!(all[3]["error"]["code"], -32602);

    let missing = replies(
        &["--borrow-checker", FAKE, "--borrow-db", "no-such.db"],
        &[("list_borrow_runs", json!({}))],
    );
    assert_eq!(missing[1]["result"]["structuredContent"]["runs"], json!([]));
}

#[test]
fn refuses_bad_arguments_without_running_the_checker() {
    let calls = [
        ("check_borrow_source", json!({})),
        ("check_borrow_source", json!({"source":7})),
        ("check_borrow_source", json!({"source":"x","path":"a\nb"})),
        ("check_borrow_source", json!({"source":"x","path":""})),
        (
            "check_borrow_source",
            json!({"source":"x","allow_legacy_syntax":"yes"}),
        ),
        ("check_borrow_source", json!({"source":"x","db":"/tmp/x"})),
        ("verify_borrow_mir", json!({"mir":"{}"})),
        ("explain_borrow_code", json!([])),
        ("list_borrow_runs", json!({})),
    ];
    for reply in &replies(&["--borrow-checker", FAKE], &calls)[1..] {
        assert_eq!(reply["error"]["code"], -32602, "{reply}");
    }
}

#[test]
fn a_failed_check_is_an_error_and_the_session_goes_on() {
    let all = replies(
        &["--borrow-checker", FAKE],
        &[
            ("check_borrow_source", json!({"source":"REFUSE"})),
            ("check_borrow_source", json!({"source":"GARBAGE"})),
            ("explain_borrow_code", json!({"code":"E_NOPE"})),
            ("check_borrow_source", json!({"source":"fine"})),
        ],
    );
    let text = |at: usize| all[at]["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(text(1), "atto-borrow-check: refused");
    assert_eq!(text(2), "borrow checker gave an unreadable answer");
    assert_eq!(text(3), "unknown diagnostic code");
    for reply in &all[1..4] {
        assert_eq!(reply["result"]["isError"], true);
    }
    assert_eq!(all[4]["result"]["isError"], false);
}

#[test]
fn will_not_start_with_the_wrong_program_or_options() {
    for args in [
        &["--borrow-checker", "/bin/echo"][..],
        &["--borrow-checker", "/no/such/program"],
        &["--borrow-checker"],
        &["--borrow-db", "x.db"],
        &["examples/facts.json", "examples/facts.json"],
        &["examples/facts.json", "--unknown"],
        &["--borrow-checker", FAKE, "--borrow-checker", FAKE],
        &[],
    ] {
        let output = serve(args, &[]);
        assert_eq!(output.status.code(), Some(2), "{args:?}");
        assert!(
            output.stdout.is_empty() && !output.stderr.is_empty(),
            "{args:?}"
        );
    }
}

/// The contract with the real program. CI installs it at a pinned commit.
#[test]
#[ignore = "set ATTO_BORROW_CHECK to the atto-borrow-check program"]
fn works_with_the_real_checker() {
    let program = std::env::var("ATTO_BORROW_CHECK").expect("ATTO_BORROW_CHECK");
    let database = std::env::temp_dir().join(format!("atto-mcp-{}.db", std::process::id()));
    let moved = "fnc read(Item x): int { return x.id; }\nfnc run(rebind Item a): int {\n  val b = take! a;\n  return read(a);\n}\n";
    let mir: Value = serde_json::from_str(include_str!("fixtures/mir.json")).unwrap();
    let all = replies(
        &[
            "--borrow-checker",
            &program,
            "--borrow-db",
            database.to_str().unwrap(),
        ],
        &[
            (
                "check_borrow_source",
                json!({"source":moved,"path":"a.atto"}),
            ),
            (
                "check_borrow_source",
                json!({"source":moved.replace("read(a)", "read(b)")}),
            ),
            ("verify_borrow_mir", json!({"mir":mir})),
            ("verify_borrow_mir", json!({"mir":{}})),
            ("explain_borrow_code", json!({"code":"E_MOVED"})),
            ("list_borrow_runs", json!({})),
            (
                "check_borrow_source",
                json!({"source":"fnc f(take! Item x): void { }\n".repeat(500)}),
            ),
        ],
    );
    let _ = std::fs::remove_file(&database);
    let answer = |at: usize| &all[at]["result"]["structuredContent"];
    // A long list is cut short, and the totals still cover all of it.
    let many = &answer(7)["files"][0];
    assert_eq!(many["findings"].as_array().unwrap().len(), 200);
    assert_eq!(many["omittedFindings"], 300);
    assert_eq!(answer(7)["summary"]["errors"], 500);
    assert!(answer(1)["files"][0]["omittedFindings"].is_null());
    let finding = &answer(1)["files"][0]["findings"][0];
    assert_eq!(
        (&finding["code"], &finding["line"]),
        (&json!("E_MOVED"), &json!(4))
    );
    assert_eq!(answer(2)["summary"]["errors"], 0, "{}", all[2]);
    assert_eq!(
        answer(3)["summary"]["assurance"],
        "canonical-mir",
        "{}",
        all[3]
    );
    assert_eq!(answer(3)["summary"]["errors"], 1);
    assert_eq!(all[4]["result"]["isError"], true, "{}", all[4]);
    assert!(answer(5)["right"].is_string());
    let runs = answer(6)["runs"].as_array().unwrap();
    assert_eq!(runs.len(), 3, "{}", all[6]);
    assert!(runs.iter().all(|run| run["label"] == "mcp"));
}
