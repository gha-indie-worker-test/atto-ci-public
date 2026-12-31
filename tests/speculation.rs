use std::process::Command;

/// Six accesses whose addresses mostly come from guest memory. Each must be masked in the emitted
/// machine code, not only in the IR. Requires objdump, like the linker the native test uses.
#[test]
fn machine_code_masks_every_access() {
    let module = b"ATAB\x03\x01\0\0\x01\0\
\x01\0\0\0\0\x30\x30\x30\
\x01\0\0\0\0\x30\x01\x07\0\0\0\x31\
\x01\0\0\0\0\x30\x02\xff";
    let path = std::env::temp_dir().join(format!("atto-spec-{}.o", std::process::id()));
    std::fs::write(&path, atto_assembly_cranelift::compile(module).unwrap()).unwrap();
    let dump = Command::new("objdump").arg("-d").arg(&path).output();
    std::fs::remove_file(&path).unwrap();
    let dump = dump.unwrap();
    assert!(dump.status.success());
    let text = String::from_utf8(dump.stdout).unwrap();
    let masks = text.lines().filter(|line| {
        line.contains("movzbl") || line.contains("#0xff") || line.contains("$0xff,")
    }).count();
    assert_eq!(masks, 6, "{text}");
}
