//! Run from the conformance root. Use a fresh scratch directory per invocation.
use std::{env, fs, path::Path, process::Command};

fn main() {
    let args: Vec<_> = env::args().collect();
    assert_eq!(args.len(), 4, "usage: receiver llvm|wasm COMPILER NEW_SCRATCH_DIR");
    let wasm = match args[1].as_str() {
        "llvm" => false,
        "wasm" => true,
        _ => panic!("unknown compiler profile"),
    };
    let scratch = Path::new(&args[3]);
    fs::create_dir(scratch).expect("scratch directory must not exist");
    for (name, outcome) in [
        ("arity", Outcome::Value),
        ("family-over-free", Outcome::Value),
        ("private-helper", Outcome::Value),
        ("scoped-shadow-does-not-leak", Outcome::Value),
        ("sibling-branch-shadow", Outcome::Value),
        ("index-binder-does-not-leak", Outcome::Value),
        ("wrong-arity-no-free-fallback", Outcome::Arity),
        ("shadowed-parameter", Outcome::Shadow),
        ("scoped-shadow-in-branch", Outcome::Shadow),
        ("nested-branch-shadow", Outcome::Shadow),
        ("index-binder-shadows-in-loop", Outcome::Shadow),
    ] {
        let dir = scratch.join(name);
        fs::create_dir(&dir).unwrap();
        let input = dir.join("main.atto");
        fs::copy(format!("fixtures/implicit-receiver-v1/{name}.atto"), &input).unwrap();
        let artifact = dir.join(if wasm { "guest.wasm" } else { "guest.ll" });
        let mut compiler = Command::new(&args[2]);
        compiler.arg(&input);
        if wasm {
            compiler.arg("-o").arg(&artifact);
        }
        let out = compiler.output().unwrap();
        let err = String::from_utf8_lossy(&out.stderr);
        if let Outcome::Value = outcome {
            assert!(out.status.success(), "{name}: {err}");
            if wasm {
                // Instantiate the compiler output without host imports.
                let status = Command::new("node").arg("-e").arg(
                    "const mod=new WebAssembly.Module(require('fs').readFileSync(process.argv[1]));require('assert').strictEqual(new WebAssembly.Instance(mod,{}).exports.main(),42n)"
                ).arg(&artifact).status().unwrap();
                assert!(status.success(), "{name}");
            } else {
                assert!(!out.stdout.is_empty(), "{name}: empty IR");
                fs::write(&artifact, out.stdout).unwrap();
                for level in ["-O0", "-O2"] {
                    let exe = dir.join(format!("guest{level}"));
                    let status = Command::new("clang").arg(level).arg(&artifact)
                        .arg("-o").arg(&exe).status().unwrap();
                    assert!(status.success(), "{name} {level}");
                    assert_eq!(Command::new(exe).status().unwrap().code(), Some(42), "{name} {level}");
                }
            }
        } else {
            let expected = match (wasm, outcome) {
                (true, Outcome::Arity) => "E_ARITY: no matching arity for 'ValueCell.read'",
                (true, Outcome::Shadow) => "E_UNSUPPORTED: 'read' is a local value",
                (false, Outcome::Arity) => "wrong implicit call arity 'read'",
                (false, Outcome::Shadow) => "unqualified method call is shadowed",
                _ => unreachable!(),
            };
            assert_eq!(out.status.code(), Some(1), "{name}: {err}");
            assert!(out.stdout.is_empty() && !artifact.exists(), "{name}: unexpected output");
            assert!(err.contains(expected), "{name}: {err}");
        }
        println!("PASS {} {name}", args[1]);
    }
}

enum Outcome { Value, Arity, Shadow }
