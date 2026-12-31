//! Usage: cbc21-upgrade-verdict-parity-v1 VECTORS.tsv llvm=COMPILER java=COMPILER rust=COMPILER
//!
//! Each vector is written in the backend's own syntax (Java and Rust compile
//! the same file contents), compiled once to record
//! the old version's manifest, then checked against it as the new version.
//! A backend that cannot express a field is excluded from that vector only if
//! its compiler really rejects the source.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use std::{env, fs};

struct Field<'a> {
    binding: &'a str,
    name: &'a str,
    kind: &'a str,
    init: &'a str,
}

struct Vector<'a> {
    id: &'a str,
    old: Vec<Field<'a>>,
    new: Vec<Field<'a>>,
    verdict: &'a str,
}

fn fields(text: &str) -> Result<Vec<Field<'_>>, String> {
    text.split(", ")
        .map(|f| match f.splitn(4, ' ').collect::<Vec<_>>()[..] {
            [binding @ ("let" | "val"), name, kind, init] => Ok(Field {
                binding,
                name,
                kind,
                init,
            }),
            _ => Err(format!("bad field `{f}`")),
        })
        .collect()
}

fn vectors(text: &str) -> Result<Vec<Vector<'_>>, String> {
    text.lines()
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| match l.split('\t').collect::<Vec<_>>()[..] {
            [id, old, new, verdict] => Ok(Vector {
                id,
                old: fields(old)?,
                new: fields(new)?,
                verdict,
            }),
            _ => Err(format!("bad vector `{l}`")),
        })
        .collect()
}

#[derive(Clone, Copy, PartialEq)]
enum Syntax {
    Llvm,
    Java,
    Rust,
}

impl Syntax {
    fn parse(name: &str) -> Result<Self, String> {
        match name {
            "llvm" => Ok(Self::Llvm),
            "java" => Ok(Self::Java),
            "rust" => Ok(Self::Rust),
            _ => Err(format!("unknown backend `{name}`")),
        }
    }

    /// Native LLVM actors have initialized int fields only; Rust requires an initializer.
    fn expresses(self, fields: &[Field]) -> bool {
        fields.iter().all(|f| match self {
            Self::Llvm => f.kind == "int" && f.init != "none",
            Self::Java => true,
            Self::Rust => f.init != "none",
        })
    }

    fn source(self, fields: &[Field]) -> String {
        let body: String = fields
            .iter()
            .map(|f| {
                let init = if f.init == "none" {
                    String::new()
                } else {
                    format!(" = {}", f.init)
                };
                match self {
                    Self::Llvm => format!("  {} {}: {}{init};\n", f.binding, f.name, f.kind),
                    Self::Java | Self::Rust => format!("  {} {} {}{init};\n", f.binding, f.kind, f.name),
                }
            })
            .collect();
        match self {
            Self::Llvm => format!(
                "define actor Counter as {{\n{body}  pub fnc on_message(int amount): int {{ return amount; }}\n}}\n"
            ),
            Self::Java | Self::Rust => format!(
                "define actor Counter as\n{body}  receive(ActorMail<int> mail): void {{ return; }}\nend\npub routine main(): void {{ return; }}\n"
            ),
        }
    }

    fn mode(self) -> &'static str {
        match self {
            Self::Llvm => "--target=host",
            Self::Java | Self::Rust => "--check",
        }
    }
}

struct Run {
    status: Option<i32>,
    stderr: String,
}

struct Backend {
    name: String,
    syntax: Syntax,
    compiler: String,
    dir: PathBuf,
}

impl Backend {
    fn compile(&self, file: &str, fields: &[Field], from: Option<&Path>, manifest: &Path) -> Result<Run, String> {
        let source = self.dir.join(file);
        fs::write(&source, self.syntax.source(fields)).map_err(|e| e.to_string())?;
        let mut command = Command::new(&self.compiler);
        command
            .arg(self.syntax.mode())
            .arg(format!("--actor-state-manifest={}", manifest.display()));
        if let Some(from) = from {
            command.arg(format!("--upgrade-from={}", from.display()));
        }
        let output = command
            .arg(&source)
            .output()
            .map_err(|e| format!("cannot run {}: {e}", self.compiler))?;
        Ok(Run {
            status: output.status.code(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        })
    }

    /// `Ok(true)` is a matching verdict, `Ok(false)` a verified exclusion.
    fn check(&self, v: &Vector) -> Result<bool, String> {
        let (old, new) = (
            self.dir.join(format!("{}.old", v.id)),
            self.dir.join(format!("{}.new", v.id)),
        );
        let first = self.compile(&format!("{}-old.atto", v.id), &v.old, None, &old)?;
        if first.status != Some(0) || !old.is_file() {
            return Err(format!("old version did not compile: {}", first.stderr.trim()));
        }
        let second = self.compile(&format!("{}-new.atto", v.id), &v.new, Some(&old), &new)?;
        let verdict = codes(&second.stderr);
        if !self.syntax.expresses(&v.new) {
            // A refusal by the upgrade check itself would mean the source is expressible.
            return if second.status == Some(1) && verdict.is_empty() && !new.exists() {
                Ok(false)
            } else {
                Err(format!(
                    "listed as inexpressible, but gave {:?} `{verdict}`",
                    second.status
                ))
            };
        }
        let (status, expected) = if v.verdict == "admit" { (0, "") } else { (1, v.verdict) };
        if second.status != Some(status) || verdict != expected {
            return Err(format!(
                "expected `{}`, got {:?} `{verdict}`: {}",
                v.verdict,
                second.status,
                second.stderr.trim()
            ));
        }
        if new.exists() != (status == 0) {
            return Err("a manifest must be written exactly when the upgrade is admitted".into());
        }
        Ok(true)
    }
}

/// Distinct `E_UPGRADE_*` codes in a diagnostic, sorted and joined by commas.
fn codes(stderr: &str) -> String {
    let mut found: Vec<&str> = stderr
        .split(|c: char| !(c.is_ascii_uppercase() || c == '_'))
        .filter(|w| w.starts_with("E_UPGRADE_"))
        .collect();
    found.sort_unstable();
    found.dedup();
    found.join(",")
}

fn run(args: &[String], dir: &Path) -> Result<(), String> {
    let [path, compilers @ ..] = args else {
        return Err("usage: VECTORS.tsv llvm=COMPILER java=COMPILER rust=COMPILER".into());
    };
    let text = fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
    let vectors = vectors(&text)?;
    let mut backends = Vec::new();
    for argument in compilers {
        let (name, compiler) = argument.split_once('=').ok_or("expected BACKEND=COMPILER")?;
        let dir = dir.join(name);
        fs::create_dir(&dir).map_err(|e| format!("{name}: {e}"))?;
        backends.push(Backend {
            name: name.into(),
            syntax: Syntax::parse(name)?,
            compiler: compiler.into(),
            dir,
        });
    }
    if backends.len() < 2 || vectors.is_empty() {
        return Err("parity needs two backends and at least one vector".into());
    }
    let (mut shared, mut failures) = (0, 0);
    for v in &vectors {
        let mut matched = 0;
        for b in &backends {
            match b.check(v) {
                Ok(true) => matched += 1,
                Ok(false) => println!(
                    "EXCLUDED {} {}: the compiler rejects this field declaration",
                    b.name, v.id
                ),
                Err(why) => {
                    failures += 1;
                    println!("FAIL {} {}: {why}", b.name, v.id);
                }
            }
        }
        if matched == backends.len() {
            shared += 1;
            println!("EQUAL {} {}", v.id, v.verdict);
        }
    }
    println!(
        "CBC21_UPGRADE_VERDICT_PARITY vectors={} equal={shared} failures={failures}",
        vectors.len()
    );
    if failures > 0 || shared == 0 {
        return Err("backends disagree with the shared verdicts".into());
    }
    println!("CBC21_UPGRADE_VERDICT_PARITY_V1_PASS");
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    let dir = env::temp_dir().join(format!("cbc21-verdict-parity-{}", std::process::id()));
    let result = fs::create_dir(&dir)
        .map_err(|e| e.to_string())
        .and_then(|()| run(&args, &dir));
    let _ = fs::remove_dir_all(&dir);
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_sorted_and_distinct() {
        assert_eq!(
            codes("x: E_UPGRADE_B_C: a; E_UPGRADE_A: b; E_UPGRADE_A: c"),
            "E_UPGRADE_A,E_UPGRADE_B_C"
        );
        assert_eq!(codes("error: expected 'int'"), "");
    }

    #[test]
    fn published_vectors_parse_and_cover_both_verdicts() {
        let v = vectors(include_str!("../../../contracts/cbc21-upgrade-verdict-vectors-v1.tsv")).unwrap();
        assert!(v.iter().any(|v| v.verdict == "admit") && v.iter().any(|v| v.verdict != "admit"));
        for v in &v {
            assert!(
                v.verdict == "admit" || codes(v.verdict) == v.verdict,
                "{}: verdict not canonical",
                v.id
            );
            assert!(
                v.old.iter().all(|f| f.kind == "int" && f.init != "none"),
                "{}: old version must compile everywhere",
                v.id
            );
        }
    }

    #[test]
    fn java_and_rust_compile_the_same_source() {
        let v = vectors(include_str!("../../../contracts/cbc21-upgrade-verdict-vectors-v1.tsv")).unwrap();
        assert!(v.iter().all(|v| Syntax::Java.source(&v.new) == Syntax::Rust.source(&v.new)));
    }

    #[test]
    fn malformed_vectors_are_rejected() {
        assert!(vectors("a\tlet x int 0\tadmit").is_err());
        assert!(vectors("a\tmut x int 0\tlet x int 0\tadmit").is_err());
    }
}
