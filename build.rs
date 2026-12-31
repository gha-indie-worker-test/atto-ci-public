use std::{env, fs, path::PathBuf, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var_os("CARGO_FEATURE_NATIVE_SESSION_V1").is_none() {
        return;
    }
    assert_eq!(env::var("HOST"), env::var("TARGET"), "host tools only");
    assert_eq!(env::var("CARGO_CFG_TARGET_OS").unwrap(), "linux");
    println!("cargo:rerun-if-env-changed=ATTO_LLVM_ROOT");
    println!("cargo:rerun-if-env-changed=CXX");
    println!("cargo:rerun-if-changed=src/native_session.cpp");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let root = PathBuf::from(env::var_os("ATTO_LLVM_ROOT").expect("set ATTO_LLVM_ROOT"));
    assert!(root.is_absolute());
    let header = root.join("native-deps/handle_plan.hpp");
    println!("cargo:rerun-if-changed={}", header.display());
    let copy = out.join("handle_plan.hpp");
    fs::copy(header, &copy).unwrap();
    let digest = Command::new("sha256sum").arg(copy).output().unwrap();
    assert!(
        digest.status.success()
            && digest
                .stdout
                .starts_with(b"b085e6d0249a715bf7d8a64cc2b847c5a07c4d3b993d1675ec08984ecf5dc268 "),
        "unexpected LLVM native session header"
    );
    let obj = out.join("session.o");
    assert!(
        Command::new(env::var_os("CXX").unwrap_or_else(|| "c++".into()))
            .args(["-std=c++17", "-O2", "-fPIC", "-I"])
            .arg(&out)
            .args(["-c", "src/native_session.cpp", "-o"])
            .arg(&obj)
            .status()
            .unwrap()
            .success()
    );
    assert!(
        Command::new("ar")
            .arg("rcs")
            .arg(out.join("libsession.a"))
            .arg(obj)
            .status()
            .unwrap()
            .success()
    );
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=session");
    println!("cargo:rustc-link-lib=dylib=stdc++");
}
