#![forbid(unsafe_code)]
use std::{fs, process::Command};

fn run(bytes: &[u8], status: u32, result: u32) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::write(root.join("body.o"), atto_assembly_cranelift::compile(bytes).unwrap()).unwrap();
    fs::write(root.join("body.ll"), atto_assembly_llvm::lower_binary(bytes).unwrap()).unwrap();
    fs::write(root.join("main.c"), format!(r#"
#include <stdint.h>
extern int32_t atto_entry_checked(uint32_t *);
int main(void) {{
    uint32_t out = 99;
    if (atto_entry_checked(&out) != {status}) return 1;
    return out != {result};
}}"#)).unwrap();
    for input in ["body.ll", "body.o"] {
        assert!(Command::new("clang").current_dir(root)
            .args(["-O2", input, "main.c", "-o", "check"]).status().unwrap().success());
        assert!(Command::new(root.join("check")).status().unwrap().success(), "{input} {bytes:?}");
    }
}

#[test]
fn published_example() {
    let hex: String = include_str!("../examples/structured.hex").split_whitespace().collect();
    let module: Vec<_> = (0..hex.len()).step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i+2], 16).unwrap()).collect();
    run(&module, 0, 42);
}

#[test]
fn first_executed_trap_wins() {
    for condition in [0, 1] {
        // if condition then slot0 = 1/0 else slot0 = 42
        let mut b = b"ATAB\x03".to_vec();
        b.extend([1,0,1,1,1,0,1,condition,0,0,0,0x23]);
        b.extend([1,1,0,0,0,1,0,0,0,0,8,0x21,0,0x24]);
        b.extend([1,42,0,0,0,0x21,0,0x25]);
        let mut valid = b.clone();
        valid.extend([0x20,0,255]);
        run(&valid, condition.into(), if condition == 0 {42} else {99});
        b.extend([1,253,0,0,0,0x30,255]);
        run(&b, if condition == 0 {3} else {1}, 99);
    }
}

#[test]
fn reject_invalid_declarations_and_excessive_expansion() {
    for body in [
        vec![0,0,2,0,1,0,0,0,0,255],
        vec![0,0,1,1,1,0,0,0,0,255],
        vec![1,0,1,1,0,0x20,0,255],
        vec![0,1,1,1,0,0x26,32,0x26,32,0x26,32,0x20,0,0x21,0,0x25,0x25,0x25,0x20,0,255],
    ] {
        let mut b = b"ATAB\x03\x01".to_vec();
        b.extend(body);
        assert!(atto_assembly_cranelift::compile(&b).is_err());
        assert!(atto_assembly_llvm::lower_binary(&b).is_err());
    }
}
