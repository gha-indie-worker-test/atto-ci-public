mod checker;
mod input;
mod facts;
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    ffi::OsString,
    io::{self, BufRead, Read, Write},
    process::ExitCode,
};

/// What the operator chose to serve; each part brings its own tools.
#[derive(Default)]
struct Sources {
    facts: Option<BTreeMap<String, String>>,
    checker: Option<checker::Checker>,
}

#[derive(Default)]
struct Session {
    initialized: bool,
    ready: bool,
}
impl Session {
    fn handle(&mut self, text: &str, sources: &Sources) -> Option<Value> {
        let error = |id: Value, code: i64, message: &str| json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}});
        let request = match serde_json::from_str::<Value>(text) {
            Ok(v) => v,
            Err(_) => return Some(error(Value::Null, -32700, "parse error")),
        };
        let id = request.get("id");
        let method = request.get("method").and_then(Value::as_str);
        if request["jsonrpc"] != "2.0"
            || method.is_none()
            || id.is_some_and(|v| !(v.is_i64() || v.is_u64() || v.is_string()))
        {
            return Some(error(Value::Null, -32600, "invalid request"));
        }
        let method = method?;
        if method == "notifications/initialized" && id.is_none() {
            // The notification has no method-specific parameters. Permit only
            // an optional MCP metadata object; malformed input cannot arm tools.
            let valid = match request.get("params") {
                None => true,
                Some(Value::Object(p)) => p.iter().all(|(k, v)| k == "_meta" && v.is_object()),
                _ => false,
            };
            if valid && self.initialized {
                self.ready = true;
            }
            return None;
        }
        let id = id?.clone();
        let result = match method {
            "initialize" if !self.initialized => {
                let params = &request["params"];
                if !params["protocolVersion"].is_string()
                    || !params["capabilities"].is_object()
                    || !params["clientInfo"]["name"].is_string()
                    || !params["clientInfo"]["version"].is_string()
                {
                    return Some(error(id, -32602, "invalid initialize parameters"));
                }
                self.initialized = true;
                json!({"protocolVersion":"2025-11-25","serverInfo":{"name":"atto-tooling-mcp","version":"0.1.0"},"capabilities":{"tools":{}}})
            }
            "ping" => json!({}),
            _ if !self.ready => return Some(error(id, -32002, "session not initialized")),
            "tools/list" => {
                let mut tools = Vec::new();
                if sources.facts.is_some() {
                    tools.push(json!({"name":"lookup_fact","description":"Read an exact evidence ID from the local index","inputSchema":{"type":"object","properties":{"id":{"type":"string"}},"required":["id"],"additionalProperties":false},"annotations":{"readOnlyHint":true}}));
                }
                if let Some(checker) = &sources.checker {
                    tools.extend(checker.tools());
                }
                json!({"tools":tools})
            }
            "tools/call" if sources.facts.is_some() && request["params"]["name"] == "lookup_fact" => {
                let Some(arguments) = request["params"]["arguments"]
                    .as_object()
                    .filter(|a| a.len() == 1)
                else {
                    return Some(error(id, -32602, "expected one argument"));
                };
                let Some(key) = arguments.get("id").and_then(Value::as_str) else {
                    return Some(error(id, -32602, "expected string id"));
                };
                match sources.facts.as_ref().and_then(|facts| facts.get(key)) {
                    Some(value) => {
                        json!({"content":[{"type":"text","text":value}],"isError":false})
                    }
                    None => {
                        json!({"content":[{"type":"text","text":"unknown fact ID"}],"isError":true})
                    }
                }
            }
            "tools/call" => {
                let params = &request["params"];
                let outcome = sources
                    .checker
                    .as_ref()
                    .zip(params["name"].as_str())
                    .and_then(|(checker, name)| checker.call(name, &params["arguments"]));
                match outcome {
                    Some(Ok(result)) => result,
                    Some(Err(message)) => return Some(error(id, -32602, &message)),
                    None => return Some(error(id, -32602, "unknown tool")),
                }
            }
            _ => return Some(error(id, -32601, "method not found")),
        };
        Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
    }
}
const USAGE: &str =
    "usage: atto-tooling-mcp [FACTS.json] [--borrow-checker PATH [--borrow-db FILE]]";

fn sources(mut args: impl Iterator<Item = OsString>) -> Result<Sources, String> {
    let (mut facts, mut program, mut database) = (None, None, None);
    while let Some(arg) = args.next() {
        let slot = match arg.to_str() {
            Some("--borrow-checker") => &mut program,
            Some("--borrow-db") => &mut database,
            Some(option) if option.starts_with("--") => return Err(USAGE.into()),
            _ => {
                if facts.replace(arg).is_some() {
                    return Err(USAGE.into());
                }
                continue;
            }
        };
        let value = args.next().filter(|value| !value.is_empty());
        if slot.is_some() || value.is_none() {
            return Err(USAGE.into());
        }
        *slot = value;
    }
    if (facts.is_none() && program.is_none()) || (program.is_none() && database.is_some()) {
        return Err(USAGE.into());
    }
    let facts = facts.map(|path| {
        let file = input::open_file(path).map_err(|e| e.to_string())?;
        let bytes = input::bytes(file, 1024 * 1024).map_err(|e| e.to_string())?;
        facts::parse(&bytes).map_err(|e| e.to_string())
    });
    let checker = program.map(|program| checker::Checker::connect(program, database));
    Ok(Sources {
        facts: facts.transpose()?,
        checker: checker.transpose()?,
    })
}
fn run() -> Result<(), String> {
    let sources = sources(std::env::args_os().skip(1))?;
    // Source files and MIR need more room than a fact lookup.
    let limit = match sources.checker {
        Some(_) => 4 * 1024 * 1024,
        None => 64 * 1024,
    };
    let mut session = Session::default();
    let mut out = io::stdout().lock();
    let mut stdin = io::stdin().lock();
    let mut buffer = Vec::new();
    while read_record(&mut stdin, &mut buffer, limit).map_err(|e| e.to_string())? {
        let line = std::str::from_utf8(&buffer).map_err(|e| e.to_string())?;
        if let Some(response) = session.handle(line, &sources) {
            writeln!(out, "{response}")
                .and_then(|_| out.flush())
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::from(2)
        }
    }
}
/// Read one LF-delimited record without buffering an unbounded line.
fn read_record(input: &mut impl BufRead, buffer: &mut Vec<u8>, limit: usize) -> io::Result<bool> {
    buffer.clear();
    let read = (&mut *input)
        .take(limit as u64 + 1)
        .read_until(b'\n', buffer)?;
    if read > limit {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("record exceeds {limit} bytes"),
        ));
    }
    Ok(read != 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn returns_evidence_after_initialization() {
        let facts = Sources {
            facts: Some(BTreeMap::from([("demo".into(), "src/main.atto:7".into())])),
            checker: None,
        };
        let mut session = Session::default();
        let call = r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"lookup_fact","arguments":{"id":"demo"}}}"#;
        assert_eq!(
            session.handle(call, &facts).unwrap()["error"]["code"],
            -32002
        );
        session
            .handle(
                r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"fixture","version":"0.1.0"}}}"#,
                &facts,
            )
            .unwrap();
        assert!(session
            .handle(
                r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
                &facts
            )
            .is_none());
        assert_eq!(
            session.handle(call, &facts).unwrap()["result"]["content"][0]["text"],
            "src/main.atto:7"
        );
    }

    #[test]
    fn malformed_or_early_notification_does_not_arm_lookup() {
        let facts = Sources {
            facts: Some(BTreeMap::from([("demo".into(), "source evidence".into())])),
            checker: None,
        };
        let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"fixture","version":"1"}}}"#;
        let ready = r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;
        let call = r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"lookup_fact","arguments":{"id":"demo"}}}"#;
        let mut session = Session::default();
        assert!(session.handle(ready, &facts).is_none());
        assert!(session.handle(init, &facts).unwrap().get("result").is_some());
        for invalid in [
            r#"{"jsonrpc":"2.0","method":"notifications/initialized","params":null}"#,
            r#"{"jsonrpc":"2.0","method":"notifications/initialized","params":[]}"#,
            r#"{"jsonrpc":"2.0","method":"notifications/initialized","params":{"unexpected":true}}"#,
            r#"{"jsonrpc":"2.0","method":"notifications/initialized","params":{"_meta":false}}"#,
            r#"{"jsonrpc":"2.0","id":3,"method":"notifications/initialized"}"#,
        ] {
            session.handle(invalid, &facts);
            assert_eq!(session.handle(call, &facts).unwrap()["error"]["code"], -32002);
        }
        assert!(session.handle(ready, &facts).is_none());
        assert_eq!(session.handle(call, &facts).unwrap()["result"]["content"][0]["text"], "source evidence");
    }
}
