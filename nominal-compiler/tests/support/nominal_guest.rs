//! Compiles a program with `atto-llvm` and runs the native result.
//!
//! Every program is built with clang at `-O0` and `-O2` and linked with the
//! repository's native runtime. Both builds must agree.
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::OnceLock;

const RUNTIME: [&str; 4] = [
    "NativeRecordRegion",
    "NativeIntArrayRegion",
    "NativeStringRegion",
    "NativeStringArrayCodec",
];
const FAILED: i32 = 3;
const HOST: &str = "#include <stdint.h>
#include <stdio.h>
extern int32_t oreslang_nominal_entry_v1(int64_t *);
int main(void) {
    int64_t value = 0;
    if (oreslang_nominal_entry_v1(&value) != 0) return 3;
    printf(\"%lld\\n\", (long long)value);
    return 0;
}
";

/// A folder of this test process. The compiler follows no links, so its path
/// is physical.
fn folder() -> &'static Path {
    static FOLDER: OnceLock<PathBuf> = OnceLock::new();
    FOLDER.get_or_init(|| {
        let path = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("nominal-guest-{}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        path.canonicalize().unwrap()
    })
}

fn output(command: &mut Command) -> Output {
    let output = command
        .output()
        .unwrap_or_else(|error| panic!("{command:?}: {error}"));
    assert!(
        output.status.code().is_some(),
        "{command:?} was killed: {}",
        output.status
    );
    output
}

fn clang(arguments: &[&str]) {
    let compiler = std::env::var("CC").unwrap_or_else(|_| "clang".into());
    let built = output(Command::new(compiler).args(arguments));
    assert!(
        built.status.success(),
        "{arguments:?}\n{}",
        String::from_utf8_lossy(&built.stderr)
    );
}

fn text(path: &Path) -> &str {
    path.to_str().unwrap()
}

/// The runtime and the host, built once for all programs.
fn runtime() -> &'static [PathBuf] {
    static OBJECTS: OnceLock<Vec<PathBuf>> = OnceLock::new();
    OBJECTS.get_or_init(|| {
        let include = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/main/cpp");
        let host = folder().join("host.c");
        std::fs::write(&host, HOST).unwrap();
        let sources = RUNTIME
            .iter()
            .map(|name| include.join(format!("oreslang/runtime/{name}.c")))
            .chain([host]);
        sources
            .enumerate()
            .map(|(index, source)| {
                let object = folder().join(format!("runtime-{index}.o"));
                let nested = include.join("oreslang");
                clang(&[
                    "-O1",
                    "-pthread",
                    "-I",
                    text(&include),
                    "-I",
                    text(&nested),
                    "-c",
                    text(&source),
                    "-o",
                    text(&object),
                ]);
                object
            })
            .collect()
    })
}

/// The LLVM IR of a program, or what the compiler reported.
pub fn compile(source: &str) -> Result<PathBuf, String> {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let guest = folder().join(format!("guest-{id}.atto"));
    let ir = folder().join(format!("guest-{id}.ll"));
    std::fs::write(&guest, source).unwrap();
    let built = output(
        Command::new(env!("CARGO_BIN_EXE_atto-llvm"))
            .arg("--emit-nominal-llvm-v1")
            .args([&guest, Path::new("-o"), &ir]),
    );
    if built.status.success() {
        Ok(ir)
    } else {
        Err(String::from_utf8_lossy(&built.stderr).into_owned())
    }
}

/// What `main` returned, or `None` after a checked guest failure. A crash is
/// not a checked failure and panics here.
pub fn run(source: &str) -> Option<i64> {
    let ir = compile(source).unwrap_or_else(|error| panic!("{source}\n{error}"));
    let at = |level: &str| {
        let program = ir.with_extension(&level[1..]);
        let mut arguments = vec![level, "-pthread", "-Wno-override-module", text(&ir)];
        arguments.extend(runtime().iter().map(|object| text(object)));
        arguments.extend(["-o", text(&program)]);
        clang(&arguments);
        let ran = output(&mut Command::new(&program));
        match ran.status.code() {
            Some(0) => Some(
                String::from_utf8(ran.stdout)
                    .unwrap()
                    .trim()
                    .parse()
                    .unwrap(),
            ),
            Some(FAILED) => None,
            _ => panic!("{level} {}\n{source}", ran.status),
        }
    };
    let (optimized, plain) = std::thread::scope(|threads| {
        let plain = threads.spawn(|| at("-O0"));
        (at("-O2"), plain.join().unwrap())
    });
    assert_eq!(plain, optimized, "-O0 and -O2 differ\n{source}");
    plain
}
