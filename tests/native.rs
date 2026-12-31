use std::{fs, process::Command};
#[test]
fn native_add() {
    let object = atto_assembly_cranelift::compile(b"ATAB\0\x01\x28\0\0\0\x01\x02\0\0\0\x02\xff").unwrap();
    let dir = std::env::temp_dir().join(format!("atto-cranelift-{}",std::process::id()));
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("module.o"), object).unwrap();
    fs::write(dir.join("main.c"), "extern int atto_entry(void); int main(void) { return atto_entry() == 42 ? 0 : 1; }").unwrap();
    assert!(Command::new("cc").current_dir(&dir).args(["module.o","main.c","-o","native"]).status().unwrap().success());
    assert!(Command::new(dir.join("native")).status().unwrap().success());
    fs::remove_dir_all(dir).unwrap();
}
