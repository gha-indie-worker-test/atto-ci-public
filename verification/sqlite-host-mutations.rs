//! Mutation sensitivity of the actual .NET/SQLite bounded trace oracle.
//! Only temporary copies of the pinned provider are mutated.
use std::{env, fs, path::Path, process::Command};

const MUTANTS: [(&str, &str, &str); 4] = [
    ("ignore-payload-identity", "&&(n==0||(payload&&!memcmp(payload,b,n)))", "&&(n==0||payload!=NULL)"),
    ("ignore-count-cap", "if(max_pending>0){", "if(max_pending>0&&max_pending==INT64_MAX){"),
    ("corrupt-new-sequence", "o.status=ATTO_SQLITE_OK;o.version=next;return o;", "o.status=ATTO_SQLITE_OK;o.version=next;o.change_sequence++;return o;"),
    ("corrupt-conflict-version", "o.status=ATTO_SQLITE_CONFLICT;o.version=cur;return o;", "o.status=ATTO_SQLITE_CONFLICT;o.version=cur+1;return o;"),
];

fn run(provider: &Path, dll: &Path, root: &Path, source: &str, label: &str) {
    let tmp = root.join(label);
    fs::create_dir(&tmp).expect("new isolated mutant directory");
    let file = tmp.join("store.c");
    let library = tmp.join("libatto_sqlite_host.so");
    fs::write(&file, source).expect("write temporary provider");
    let built = Command::new("cc")
        .args(["-std=c11", "-Wall", "-Wextra", "-Werror", "-O2", "-fPIC", "-shared", "-I"])
        .arg(provider)
        .arg(&file)
        .arg(provider.join("sqlite_owned_gate.c"))
        .args(["-lsqlite3", "-o"])
        .arg(&library)
        .status().expect("launch C compiler");
    assert!(built.success(), "{label}: compilation failure is not a mutant kill");

    let output = Command::new("timeout")
        .args(["--kill-after=5s", "45s", "dotnet"])
        .arg(dll)
        .env("LD_LIBRARY_PATH", &tmp)
        .current_dir(&tmp)
        .output().expect("execute actual managed host");
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    if label == "control" {
        assert!(output.status.success() && stdout.contains("1039 total assertions"),
            "original provider failed: {}\n{stdout}\n{stderr}", output.status);
        println!("PASS original provider control");
    } else {
        assert!(!output.status.success()
            && !matches!(output.status.code(), Some(124 | 125 | 126 | 127 | 137))
            && stderr.contains("InvalidOperationException: assertion "),
            "{label}: expected real assertion failure, got {}\n{stdout}\n{stderr}", output.status);
        println!("REJECT {label}");
    }
}

fn main() {
    let args: Vec<_> = env::args_os().skip(1).collect();
    assert_eq!(args.len(), 3, "provider checkout, managed DLL, fresh scratch directory");
    let provider = fs::canonicalize(&args[0]).expect("provider checkout").join("native");
    let dll = fs::canonicalize(&args[1]).expect("managed DLL");
    let root = fs::canonicalize(&args[2]).expect("scratch directory");
    assert!(fs::read_dir(&root).expect("scratch directory").next().is_none());
    let original = fs::read_to_string(provider.join("sqlite_local_store.c")).expect("pinned C source");
    run(&provider, &dll, &root, &original, "control");
    for (label, before, after) in MUTANTS {
        assert_eq!(original.matches(before).count(), 1, "{label}: mutation anchor changed");
        run(&provider, &dll, &root, &original.replacen(before, after, 1), label);
    }
    println!("PASS actual .NET host mutation sensitivity: 4/4 compiled mutants rejected");
}
