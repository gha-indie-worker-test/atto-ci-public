//! Checks the index facts that the real compiler writes for local variables.
//!
//! Usage: `index-lineage-check ORESNET_DLL`
//!
//! Each expected row is worked out here from the test program itself, never from
//! the compiler's output. Every program runs twice, and both results must match.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::{env, fs, process};

type Check<T> = Result<T, String>;

/// An expression, the variables it reads in order, and whether it is a plain copy.
type Expression = (&'static str, &'static [&'static str], bool);

const EXPRESSIONS: [Expression; 8] = [
    ("x", &["x"], true),
    ("y", &["y"], true),
    ("x+x", &["x", "x"], false),
    ("x+y", &["x", "y"], false),
    ("y+x", &["y", "x"], false),
    ("-x", &["x"], false),
    ("7", &[], false),
    ("x*(y+x)", &["x", "y", "x"], false),
];

/// Accepted programs outside the straight-line subset. The compiler must report
/// no local facts at all for them, not the facts it found before giving up.
const WITHOUT_FACTS: [&str; 2] = [
    "pub fnc main(): int { let int x = 42; if true { return x; } else { return 0; } }\n",
    "pub fnc main(): int { let int x = 42; return Integer.div_trunc(x, 1); }\n",
];

const REJECTED: [&str; 4] = [
    "pub fnc main(): int { const int x = 1; set x <- 42; return x; }",
    "pub fnc main(): int { let int x = x; return x; }",
    "pub fnc main(): int { let int x = 1; set missing <- 42; return x; }",
    "pub fnc main(): int { const int x = 1; const int x = 2; return x; }",
];

fn id(name: &str) -> String {
    format!("main/0#{name}@0")
}

fn binding(name: &str, mutable: bool) -> Value {
    json!({"kind": "binding", "id": id(name), "fn": "main/0", "name": name, "type": "int",
           "mutable": mutable, "role": "local", "param_index": null, "line": 0, "col": 0})
}

fn reference(name: &str, access: &str) -> Value {
    json!({"kind": "ref", "fn": "main/0", "binding": id(name), "access": access,
           "line": 0, "col": 0, "guard": null})
}

/// The reads of an expression, then one flow per distinct variable it reads.
fn value_facts(target: &str, reads: &[&str], direct: bool) -> Vec<Value> {
    let target = if target == "return" {
        "main/0#return".to_owned()
    } else {
        id(target)
    };
    let relation = if direct {
        "COPIED_FROM"
    } else {
        "DERIVED_FROM"
    };
    let mut rows: Vec<Value> = reads.iter().map(|name| reference(name, "read")).collect();
    for (i, name) in reads.iter().enumerate() {
        if !reads[..i].contains(name) {
            rows.push(
                json!({"kind": "flow", "fn": "main/0", "dst": target, "src": id(name),
                             "rel": relation, "line": 0, "col": 0, "guard": null}),
            );
        }
    }
    rows
}

/// Source text, unit name and expected rows of every accepted program with facts.
fn programs() -> Vec<(String, String, Vec<Value>)> {
    let mut programs = Vec::new();
    for (init, init_reads, init_direct) in EXPRESSIONS {
        for (result, result_reads, result_direct) in EXPRESSIONS {
            let mut rows = vec![binding("x", true), reference("x", "write")];
            rows.extend([binding("y", true), reference("y", "write")]);
            rows.extend(value_facts("x", init_reads, init_direct));
            rows.push(reference("x", "write"));
            rows.extend(value_facts("return", result_reads, result_direct));
            programs.push((
                format!("pub fnc main(): int {{ let int x = 11; let int y = 7; set x <- {init}; return {result}; }}\n"),
                format!("src/日本😀/lineage-{}.atto", programs.len()),
                rows,
            ));
        }
    }
    for declaration in ["const int y = x;", "int y = x;"] {
        let mut rows = vec![
            binding("x", true),
            reference("x", "write"),
            binding("y", false),
        ];
        rows.extend(value_facts("y", &["x"], true));
        rows.push(reference("y", "write"));
        rows.extend(value_facts("return", &["y"], true));
        programs.push((
            format!("pub fnc main(): int {{ let int x = 11; {declaration} return y; }}\n"),
            format!("src/constant-{}.atto", programs.len()),
            rows,
        ));
    }
    programs
}

fn verify(source: &str, unit: &str, output: &str, expected: &[Value]) -> Check<()> {
    let rows = output
        .lines()
        .map(|line| serde_json::from_str(line).map_err(|e| format!("{unit}: {e}: {line}")))
        .collect::<Check<Vec<Value>>>()?;
    let [header, function, facts @ ..] = rows.as_slice() else {
        return Err(format!("{unit}: only {} rows", rows.len()));
    };
    let hash: String = Sha256::digest(source)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    for (row, key, wanted) in [
        (header, "unit", unit),
        (header, "source_sha256", hash.as_str()),
        (header, "precision", "none"),
        (header, "outcome", "accepted"),
        (function, "kind", "function"),
        (function, "id", "main/0"),
        (function, "coverage", "partial"),
    ] {
        if row[key] != wanted {
            return Err(format!("{unit}: {key} is {}, expected {wanted}", row[key]));
        }
    }
    if facts != expected {
        return Err(format!(
            "{unit}: facts differ\n found    {facts:?}\n expected {expected:?}"
        ));
    }
    Ok(())
}

struct Compiler {
    dll: PathBuf,
    file: PathBuf,
}

impl Compiler {
    fn run(&self, unit: &str) -> Check<Output> {
        Command::new("dotnet")
            .arg(&self.dll)
            .arg("--index-facts-v1")
            .arg(&self.file)
            .arg(unit)
            .output()
            .map_err(|e| format!("dotnet: {e}"))
    }

    fn accept(&self, source: &str, unit: &str, expected: &[Value]) -> Check<()> {
        fs::write(&self.file, source).map_err(|e| e.to_string())?;
        let (first, second) = (self.run(unit)?, self.run(unit)?);
        for run in [&first, &second] {
            if !run.status.success() || !run.stderr.is_empty() {
                return Err(format!(
                    "{unit}: {}: {}",
                    run.status,
                    String::from_utf8_lossy(&run.stderr)
                ));
            }
        }
        if first.stdout != second.stdout {
            return Err(format!("{unit}: two runs gave different output"));
        }
        let output = String::from_utf8(first.stdout).map_err(|e| format!("{unit}: {e}"))?;
        verify(source, unit, &output, expected)
    }

    fn reject(&self, source: &str) -> Check<()> {
        fs::write(&self.file, source).map_err(|e| e.to_string())?;
        let run = self.run("src/rejected.atto")?;
        if run.status.code() != Some(1)
            || !run.stdout.is_empty()
            || run.stderr.trim_ascii().is_empty()
        {
            return Err(format!("not rejected with a message: {source}: {run:?}"));
        }
        Ok(())
    }
}

fn check_all(dll: &Path, directory: &Path) -> Check<()> {
    let compiler = Compiler {
        dll: dll.to_owned(),
        file: directory.join("main.atto"),
    };
    let programs = programs();
    for (source, unit, expected) in &programs {
        compiler.accept(source, unit, expected)?;
    }
    for (i, source) in WITHOUT_FACTS.iter().enumerate() {
        compiler.accept(source, &format!("src/rollback-{i}.atto"), &[])?;
    }
    for source in REJECTED {
        compiler.reject(source)?;
    }
    println!(
        "NET_INDEX_LINEAGE_PASS accepted={} rollback={} rejected={} deterministic_replays={}",
        programs.len(),
        WITHOUT_FACTS.len(),
        REJECTED.len(),
        programs.len() + WITHOUT_FACTS.len()
    );
    Ok(())
}

fn run() -> Check<()> {
    let mut arguments = env::args_os().skip(1);
    let (Some(dll), None) = (arguments.next(), arguments.next()) else {
        return Err("usage: index-lineage-check ORESNET_DLL".into());
    };
    let dll = fs::canonicalize(&dll).map_err(|e| format!("{}: {e}", dll.to_string_lossy()))?;
    let directory = env::temp_dir().join(format!("atto-index-lineage-{}", process::id()));
    fs::create_dir(&directory).map_err(|e| e.to_string())?;
    let result = check_all(&dll, &directory);
    let _ = fs::remove_dir_all(&directory);
    result
}

fn main() {
    if let Err(message) = run() {
        eprintln!("index-lineage-check: {message}");
        process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn output(source: &str, unit: &str, facts: &[Value]) -> String {
        let hash: String = Sha256::digest(source)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let header = json!({"unit": unit, "source_sha256": hash, "precision": "none", "outcome": "accepted"});
        let function = json!({"kind": "function", "id": "main/0", "coverage": "partial"});
        [&[header, function], facts]
            .concat()
            .iter()
            .map(|row| format!("{row}\n"))
            .collect()
    }

    #[test]
    fn covers_66_programs() {
        assert_eq!(programs().len(), 66);
    }

    #[test]
    fn repeated_reads_give_one_flow() {
        let rows = value_facts("return", &["x", "y", "x"], false);
        let kinds: Vec<_> = rows
            .iter()
            .map(|row| row["kind"].as_str().unwrap())
            .collect();
        assert_eq!(kinds, ["ref", "ref", "ref", "flow", "flow"]);
        assert_eq!(rows[3]["dst"], "main/0#return");
        assert_eq!(rows[3]["rel"], "DERIVED_FROM");
    }

    #[test]
    fn accepts_only_the_exact_facts() {
        for (source, unit, facts) in programs() {
            assert_eq!(
                verify(&source, &unit, &output(&source, &unit, &facts), &facts),
                Ok(())
            );
            let fewer = output(&source, &unit, &facts[1..]);
            assert!(verify(&source, &unit, &fewer, &facts).is_err());
            let mut swapped = facts.clone();
            swapped.swap(0, 1);
            assert!(verify(&source, &unit, &output(&source, &unit, &swapped), &facts).is_err());
        }
    }

    #[test]
    fn refuses_leftover_facts_and_wrong_headers() {
        let (source, unit) = (WITHOUT_FACTS[0], "src/a.atto");
        assert_eq!(
            verify(source, unit, &output(source, unit, &[]), &[]),
            Ok(())
        );
        assert!(verify(
            source,
            unit,
            &output(source, unit, &[binding("x", true)]),
            &[]
        )
        .is_err());
        assert!(verify(source, unit, &output("other", unit, &[]), &[]).is_err());
        assert!(verify(source, unit, &output(source, "src/b.atto", &[]), &[]).is_err());
        assert!(verify(source, unit, "", &[]).is_err());
    }
}
