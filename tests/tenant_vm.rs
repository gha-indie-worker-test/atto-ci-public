//! Runs AttoAssembly in the TenantVm runtime. Set ATTO_LLVM_SOURCE to an atto-source.llvm checkout.
use std::{env, fs, path::PathBuf, process::Command};

fn program(body: &[&[u8]]) -> Vec<u8> {
    let mut b = b"ATAB\x03\x01\0\0\x01\0".to_vec();
    for part in body { b.extend_from_slice(part); }
    b.push(255);
    b
}
const ZERO: &[u8] = &[1, 0, 0, 0, 0];
const FOUR: &[u8] = &[1, 4, 0, 0, 0];
const LOAD: &[u8] = &[0x30];
const STORE: &[u8] = &[0x31];

/// Compile the programs as one guest module, link them with the runtime and a host, and run it.
fn run(programs: &[&[u8]], source: &str) {
    let runtime = PathBuf::from(env::var_os("ATTO_LLVM_SOURCE").expect("ATTO_LLVM_SOURCE")).join("src/main/cpp");
    let tests = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests");
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("guest.o"), atto_assembly_cranelift::compile_tenant_module(programs).unwrap()).unwrap();
    let host = dir.path().join("host");
    let built = Command::new("c++")
        .args(["-std=c++17", "-O2", "-UNDEBUG", "-pthread", "-I"]).arg(&runtime)
        .arg(tests.join(source)).arg(runtime.join("oreslang/runtime/TenantVm.cpp"))
        .arg(dir.path().join("guest.o")).arg("-o").arg(&host)
        .status().unwrap();
    assert!(built.success());
    let run = Command::new(&host).output().unwrap();
    let text = String::from_utf8_lossy(&run.stdout);
    println!("{text}");
    assert!(run.status.success() && text.starts_with("PASS"), "{} {text}", run.status);
}

#[test]
#[ignore = "requires ATTO_LLVM_SOURCE and a C++17 compiler; run explicitly"]
fn hostile_tenant_cannot_reach_its_neighbours() {
    // The host places each turn's input at offset 0.
    let counter = program(&[FOUR, FOUR, LOAD, ZERO, LOAD, &[2], STORE, FOUR, LOAD]);
    let peek = program(&[ZERO, LOAD, LOAD]);
    let poke = program(&[ZERO, LOAD, &[1, 0x41, 0x41, 0x41, 0x41], STORE, ZERO]);
    run(&[&counter, &peek, &poke], "tenant_vm_host.cpp");
}

/// One v4 function with two i32 locals and the host effect.
fn v4(log2: u8, body: &[&[u8]]) -> Vec<u8> {
    let mut b = vec![b'A', b'T', b'A', b'B', 4, log2, 1, 0, 2, 1, 1, 1, 1];
    for part in body { b.extend_from_slice(part); }
    b.push(255);
    b
}
fn int(n: i32) -> Vec<u8> { [&[1][..], &n.to_le_bytes()].concat() }
const ADD: &[u8] = &[2];
const SUB: &[u8] = &[3];
const EQ: &[u8] = &[17];
const IF: &[u8] = &[0x23];
const ELSE: &[u8] = &[0x24];
const END: &[u8] = &[0x25];
const LOOP: &[u8] = &[0x27];
const BREAK_IF: &[u8] = &[0x28];
const SEND: &[u8] = &[0x41];
const STOP: &[u8] = &[0x42];
fn get(n: u8) -> [u8; 2] { [0x20, n] }
fn set(n: u8) -> [u8; 2] { [0x21, n] }
fn spawn(kind: u8) -> [u8; 2] { [0x40, kind] }

#[test]
#[ignore = "requires ATTO_LLVM_SOURCE and a C++17 compiler; run explicitly"]
fn v4_loops_and_actors_run_in_the_tenant_vm() {
    let (leaf_kind, child_kind) = (0, 1);
    let one = int(1);
    let leaf = v4(8, &[FOUR, FOUR, LOAD, ZERO, LOAD, ADD, STORE, FOUR, LOAD]);
    let child = v4(8, &[
        ZERO, LOAD, &int(42), EQ, IF,
            ZERO, &spawn(leaf_kind), &set(0),
        ELSE, END, &get(0),
    ]);
    // for i in 0..4 { total += spawn(slot i); total += send(slot i, input) }
    let fan_out = v4(8, &[
        LOOP,
            &get(0), FOUR, EQ, BREAK_IF,
            &get(1), &get(0), &spawn(child_kind), ADD,
            &get(0), ZERO, LOAD, SEND, ADD, &set(1),
            &get(0), &one, ADD, &set(0),
        END, &get(1),
    ]);
    // Needs far more steps than v3's limit of 4096.
    let sum = v4(20, &[
        ZERO, LOAD, &set(0),
        LOOP,
            &get(0), ZERO, EQ, BREAK_IF,
            &get(1), &get(0), ADD, &set(1),
            &get(0), &one, SUB, &set(0),
        END, &get(1),
    ]);
    // Input 0 spawns into slot 0, 1 sends to slot 0, and n stops slot n - 2.
    let driver = v4(8, &[
        ZERO, LOAD, ZERO, EQ, IF,
            ZERO, &spawn(leaf_kind), &set(0),
        ELSE,
            ZERO, LOAD, &one, EQ, IF,
                ZERO, &int(7), SEND, &set(0),
            ELSE,
                ZERO, LOAD, &int(2), SUB, STOP, &set(0),
            END,
        END, &get(0),
    ]);
    let peek = v4(16, &[ZERO, LOAD, LOAD]);
    let poke = v4(16, &[ZERO, LOAD, &one, STORE, ZERO]);
    let spin = v4(8, &[LOOP, ZERO, BREAK_IF, END, ZERO]);
    run(&[&leaf, &child, &fan_out, &sum, &driver, &peek, &poke, &spin], "tenant_vm_v4_host.cpp");
}
