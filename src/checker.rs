//! Borrow-checker tools, answered by the `atto-borrow-check` program.
//!
//! The program is chosen when the server starts and must introduce itself
//! before any tool is offered. A client supplies text only: never a path to
//! open, a program to run or an option to pass.
use serde_json::{json, Value};
use std::{
    ffi::{OsStr, OsString},
    io::{Read, Write},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(20);
const MAX_OUTPUT: usize = 8 * 1024 * 1024;
const MAX_NAME: usize = 1024;
/// Findings returned per file. The summary still counts all of them.
const MAX_FINDINGS: usize = 200;

pub struct Checker {
    program: OsString,
    database: Option<OsString>,
    diagnostics: Vec<Value>,
}

struct Finished {
    code: Option<i32>,
    stdout: Vec<u8>,
    stderr: String,
}

impl Checker {
    /// Run `capabilities` and refuse a program that is not a v1 checker.
    pub fn connect(program: OsString, database: Option<OsString>) -> Result<Self, String> {
        let name = program.to_string_lossy().into_owned();
        let reply = run(&program, &["capabilities".into()], b"", TIMEOUT, MAX_OUTPUT)
            .map_err(|e| format!("borrow checker {name}: {e}"))?;
        let reply: Value = serde_json::from_slice(&reply.stdout)
            .map_err(|_| format!("borrow checker {name}: no capabilities reply"))?;
        if reply["schema"] != "atto-borrow-capabilities-v1"
            || reply["resultSchema"] != "atto-borrow-check-v1"
            || reply["mirSchema"] != "atto-borrow-mir-v1"
        {
            return Err(format!("borrow checker {name}: unsupported version"));
        }
        if database.is_some() && reply["sqlite"] != true {
            return Err(format!("borrow checker {name}: built without SQLite"));
        }
        let Value::Array(diagnostics) = reply["diagnostics"].clone() else {
            return Err(format!("borrow checker {name}: no diagnostics list"));
        };
        Ok(Self {
            program,
            database,
            diagnostics,
        })
    }

    pub fn tools(&self) -> Vec<Value> {
        // Checks only write when the operator asked for a history database.
        let checks = json!({"readOnlyHint":self.database.is_none(),"destructiveHint":false,"openWorldHint":false});
        let reads = json!({"readOnlyHint":true,"openWorldHint":false});
        let mut tools = vec![
            json!({"name":"check_borrow_source","description":"Check the text of one .atto file with the AttoLang reference borrow checker. It applies the ownership rules that one file is enough to decide. No findings does not prove the program safe, and each compiler still does its own borrow checking.","inputSchema":{"type":"object","properties":{"source":{"type":"string","description":"The complete text of the file"},"path":{"type":"string","description":"Name to show in findings. It is never opened"},"allow_legacy_syntax":{"type":"boolean","description":"Report the older ownership spellings as warnings, for code pinned to a compiler that needs them"}},"required":["source"],"additionalProperties":false},"annotations":checks}),
            json!({"name":"verify_borrow_mir","description":"Verify one function that a compiler exported as atto-borrow-mir-v1 with the reference ownership and loan rules. Line and column in a finding are the block and operation, counted from 1. It does not show that the export matches the source.","inputSchema":{"type":"object","properties":{"mir":{"type":"object","description":"One atto-borrow-mir-v1 document"}},"required":["mir"],"additionalProperties":false},"annotations":checks}),
            json!({"name":"explain_borrow_code","description":"Explain a borrow-checker diagnostic such as E_MOVED: the reason, and where known a wrong and a right example and the atto-spec document.","inputSchema":{"type":"object","properties":{"code":{"type":"string"}},"required":["code"],"additionalProperties":false},"annotations":reads}),
        ];
        if self.database.is_some() {
            tools.push(json!({"name":"list_borrow_runs","description":"List recorded borrow-checker runs, newest first, with totals and counts per diagnostic code.","inputSchema":{"type":"object","properties":{"limit":{"type":"integer","minimum":1,"maximum":500}},"additionalProperties":false},"annotations":reads}));
        }
        tools
    }

    /// `None`: not one of these tools. `Err`: invalid arguments.
    pub fn call(&self, tool: &str, arguments: &Value) -> Option<Result<Value, String>> {
        let allowed: &[&str] = match tool {
            "check_borrow_source" => &["source", "path", "allow_legacy_syntax"],
            "verify_borrow_mir" => &["mir"],
            "explain_borrow_code" => &["code"],
            "list_borrow_runs" if self.database.is_some() => &["limit"],
            _ => return None,
        };
        let empty = serde_json::Map::new();
        let arguments = match arguments {
            Value::Null => &empty,
            Value::Object(map) => map,
            _ => return Some(Err("arguments must be an object".into())),
        };
        if let Some(name) = arguments.keys().find(|k| !allowed.contains(&k.as_str())) {
            return Some(Err(format!("unknown argument {name}")));
        }
        let get = |name: &str| arguments.get(name).unwrap_or(&Value::Null);
        Some(match tool {
            "check_borrow_source" => {
                self.check(get("source"), get("path"), get("allow_legacy_syntax"))
            }
            "verify_borrow_mir" => match get("mir") {
                mir @ Value::Object(_) => Ok(self.record(
                    vec!["verify-mir".into(), "-".into()],
                    mir.to_string().as_bytes(),
                )),
                _ => Err("mir must be an object".into()),
            },
            "explain_borrow_code" => match get("code").as_str() {
                Some(code) => Ok(self
                    .diagnostics
                    .iter()
                    .find(|entry| entry["code"] == code)
                    .map_or_else(
                        || failure("unknown diagnostic code"),
                        |entry| success(entry.clone()),
                    )),
                None => Err("code must be a string".into()),
            },
            _ => self.history(get("limit")),
        })
    }

    fn check(&self, source: &Value, path: &Value, legacy: &Value) -> Result<Value, String> {
        let source = source.as_str().ok_or("source must be a string")?;
        let path = match path {
            Value::Null => "source.atto",
            Value::String(path)
                if !path.is_empty()
                    && path.len() <= MAX_NAME
                    && !path.chars().any(char::is_control) =>
            {
                path
            }
            _ => return Err("path must be a short, printable string".into()),
        };
        let mut args: Vec<OsString> = vec!["check".into(), "-".into()];
        // One word, so that a name can never be read as an option.
        args.push(format!("--stdin-name={path}").into());
        match legacy {
            Value::Null | Value::Bool(false) => {}
            Value::Bool(true) => args.push("--allow-legacy-syntax".into()),
            _ => return Err("allow_legacy_syntax must be a boolean".into()),
        }
        Ok(self.record(args, source.as_bytes()))
    }

    fn record(&self, mut args: Vec<OsString>, input: &[u8]) -> Value {
        if let Some(database) = &self.database {
            args.extend(["--db".into(), database.clone(), "--label=mcp".into()]);
        }
        self.answer(args, input, "atto-borrow-check-v1")
    }

    fn history(&self, limit: &Value) -> Result<Value, String> {
        let limit = match limit {
            Value::Null => 20,
            limit => limit
                .as_u64()
                .filter(|n| (1..=500).contains(n))
                .ok_or("limit must be 1 to 500")?,
        };
        let database = self.database.clone().unwrap_or_default();
        if !std::path::Path::new(&database).exists() {
            return Ok(success(
                json!({"schema":"atto-borrow-history-v1","damagedLines":0,"runs":[]}),
            ));
        }
        let args = vec![
            "history".into(),
            format!("--limit={limit}").into(),
            "--db".into(),
            database,
        ];
        Ok(self.answer(args, b"", "atto-borrow-history-v1"))
    }

    fn answer(&self, mut args: Vec<OsString>, input: &[u8], schema: &str) -> Value {
        args.push("--format=json".into());
        let done = match run(&self.program, &args, input, TIMEOUT, MAX_OUTPUT) {
            Ok(done) => done,
            Err(e) => return failure(&format!("borrow checker: {e}")),
        };
        // 0 is clean and 1 is findings; anything else is not an answer.
        if !matches!(done.code, Some(0 | 1)) {
            let reason = done.stderr.lines().next().unwrap_or("").trim();
            return failure(if reason.is_empty() {
                "borrow checker stopped without an answer"
            } else {
                reason
            });
        }
        match serde_json::from_slice::<Value>(&done.stdout) {
            Ok(reply) if reply["schema"] == schema => success(shorten(reply)),
            _ => failure("borrow checker gave an unreadable answer"),
        }
    }
}

/// Keep an answer small enough to read, and say how much was left out.
fn shorten(mut reply: Value) -> Value {
    for file in reply["files"].as_array_mut().into_iter().flatten() {
        let Some(findings) = file["findings"].as_array_mut() else {
            continue;
        };
        let omitted = findings.len().saturating_sub(MAX_FINDINGS);
        if omitted > 0 {
            findings.truncate(MAX_FINDINGS);
            file["omittedFindings"] = omitted.into();
        }
    }
    reply
}

fn success(reply: Value) -> Value {
    json!({"content":[{"type":"text","text":reply.to_string()}],"structuredContent":reply,"isError":false})
}
fn failure(message: &str) -> Value {
    json!({"content":[{"type":"text","text":message}],"isError":true})
}

/// Run a program with bounded time and output.
fn run(
    program: &OsStr,
    args: &[OsString],
    input: &[u8],
    timeout: Duration,
    limit: usize,
) -> Result<Finished, String> {
    let deadline = Instant::now() + timeout;
    let mut child = Command::new(program)
        .args(args)
        // The operator's shell settings must not redirect a client's text.
        .env_remove("ATTO_BORROW_LOG")
        .env_remove("ATTO_BORROW_DB")
        .env_remove("ATTO_BORROW_LABEL")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    let input = input.to_vec();
    thread::spawn(move || {
        // The program may stop reading early; its exit status says why.
        let _ = stdin.map(|mut pipe| pipe.write_all(&input));
    });
    // Closing the pipe at the limit also stops a program that keeps writing.
    let collect = |pipe: Option<Box<dyn Read + Send>>, limit: usize| {
        let (send, receive) = mpsc::channel();
        thread::spawn(move || {
            let mut bytes = Vec::new();
            let read = pipe.map(|pipe| pipe.take(limit as u64 + 1).read_to_end(&mut bytes));
            let _ = send.send(match read {
                Some(Err(e)) => Err(e.to_string()),
                _ => Ok(bytes),
            });
        });
        receive
    };
    let stdout = collect(stdout.map(|p| Box::new(p) as Box<dyn Read + Send>), limit);
    let stderr = collect(
        stderr.map(|p| Box::new(p) as Box<dyn Read + Send>),
        64 * 1024,
    );
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(2)),
            outcome => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(match outcome {
                    Err(e) => e.to_string(),
                    _ => format!("no answer within {} s", timeout.as_secs_f32()),
                });
            }
        }
    };
    // A leftover child of the program could still hold the pipes open.
    let wait = Duration::from_secs(2);
    let late = |_| "output did not end".to_string();
    let stdout = stdout.recv_timeout(wait).map_err(late)??;
    let stderr = stderr.recv_timeout(wait).map_err(late)??;
    if stdout.len() > limit {
        return Err(format!("output exceeds {limit} bytes"));
    }
    Ok(Finished {
        code: status.code(),
        stdout,
        stderr: String::from_utf8_lossy(&stderr).into_owned(),
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn shell(script: &str, input: &[u8], ms: u64, limit: usize) -> Result<Finished, String> {
        let args = ["-c".into(), script.into()];
        run(
            OsStr::new("/bin/sh"),
            &args,
            input,
            Duration::from_millis(ms),
            limit,
        )
    }

    #[test]
    fn a_program_that_hangs_is_stopped() {
        let start = Instant::now();
        let error = shell("exec sleep 30", b"", 200, 10).err().unwrap();
        assert!(error.contains("no answer within"), "{error}");
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn a_program_that_floods_its_output_is_refused() {
        let error = shell("exec yes", b"", 10_000, 1000).err().unwrap();
        assert!(error.contains("output exceeds 1000 bytes"), "{error}");
    }

    #[test]
    fn large_input_and_output_do_not_block_each_other() {
        let input = vec![b'x'; 3 * 1024 * 1024];
        let done = shell("exec cat", &input, 20_000, input.len()).unwrap();
        assert_eq!((done.code, done.stdout.len()), (Some(0), input.len()));
    }

    #[test]
    fn a_program_that_ignores_its_input_still_answers() {
        let done = shell("echo no >&2; exit 2", &vec![b'x'; 1024 * 1024], 10_000, 10).unwrap();
        assert_eq!((done.code, done.stderr.as_str()), (Some(2), "no\n"));
    }
}
