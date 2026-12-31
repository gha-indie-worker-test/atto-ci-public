use atto_assembly_cranelift::compile_tenant_module;
use std::process::Command;

const PEEK: &[u8] = b"ATAB\x03\x01\0\0\x01\0\x01\0\0\0\0\x30\x30\xff";

#[test]
fn admits_only_validated_programs() {
    assert!(compile_tenant_module(&[PEEK, PEEK]).is_ok());
    assert!(compile_tenant_module(&[]).is_err());
    assert!(compile_tenant_module(&vec![PEEK; 65]).is_err());
    // v0 has no memory profile, and one bad program refuses the whole module
    assert!(compile_tenant_module(&[b"ATAB\0\x01\0\0\0\0\xff"]).is_err());
    for end in 0..PEEK.len() { assert!(compile_tenant_module(&[PEEK, &PEEK[..end]]).is_err()); }
}

#[test]
fn tenant_code_masks_every_guest_access() {
    let path = std::env::temp_dir().join(format!("atto-tenant-{}.o", std::process::id()));
    std::fs::write(&path, compile_tenant_module(&[PEEK]).unwrap()).unwrap();
    let dump = Command::new("objdump").arg("-d").arg(&path).output();
    std::fs::remove_file(&path).unwrap();
    let text = String::from_utf8(dump.unwrap().stdout).unwrap();
    let masks = text.lines().filter(|line| {
        line.contains("movzbl") || line.contains("#0xff") || line.contains("$0xff,")
    }).count();
    assert_eq!(masks, 2, "{text}");
}

/// 4 KiB of memory. Spawns kind 0 into a slot read from memory until it succeeds, then follows a pointer.
/// Offsets start from a local, because a constant offset may be masked with a folded constant.
const V4: &[u8] = b"ATAB\x04\x0c\x01\0\x01\x01\x01\x01\
\x27\x20\0\x30\x40\0\x28\x25\
\x20\0\x30\x30\xff";

#[test]
fn v4_needs_a_tenant_vm_and_known_kinds() {
    assert!(compile_tenant_module(&[V4, PEEK]).is_ok());
    assert!(atto_assembly_cranelift::compile(V4).is_err());
    let mut unknown = V4.to_vec();
    unknown[17] = 2;
    assert_eq!(compile_tenant_module(&[&unknown, PEEK]).unwrap_err(), "spawn of an unknown kind");
    for end in 0..V4.len() { assert!(compile_tenant_module(&[&V4[..end]]).is_err()); }
}

#[test]
fn v4_masks_addresses_and_actor_slots() {
    let path = std::env::temp_dir().join(format!("atto-tenant4-{}.o", std::process::id()));
    std::fs::write(&path, compile_tenant_module(&[V4]).unwrap()).unwrap();
    let dump = Command::new("objdump").arg("-d").arg(&path).output();
    std::fs::remove_file(&path).unwrap();
    let text = String::from_utf8(dump.unwrap().stdout).unwrap();
    let count = |mask: &str| text.lines().filter(|line| line.contains("and")
        && line.split([' ', '\t', ',']).any(|t| t == format!("#{mask}") || t == format!("${mask}"))).count();
    assert_eq!((count("0xfff"), count("0xf")), (3, 1), "{text}");
}
