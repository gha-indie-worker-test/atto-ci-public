use std::{fs,process::Command};
fn binary(version:u8,opcode:u8,a:i32,b:i32)->Vec<u8>{
 let mut v=b"ATAB".to_vec(); v.push(version);
 for n in [a,b] {v.push(1);v.extend(n.to_le_bytes());}
 v.extend([opcode,255]);v
}
#[test]
fn differential_native(){
 let dir=std::env::temp_dir().join(format!("atto-diff-{}",std::process::id()));
 fs::create_dir(&dir).unwrap();
 for (a,b) in [(40,2),(i32::MAX,1),(i32::MIN,-1),(-1,1),(0,0),(-123,456)] {
  for opcode in 2..=7 {
  let bytes=binary(1,opcode,a,b);
  let expected=match opcode {2=>a.wrapping_add(b),3=>a.wrapping_sub(b),4=>a.wrapping_mul(b),5=>a&b,6=>a|b,7=>a^b,_=>unreachable!()};
  fs::write(dir.join("module.o"),atto_assembly_cranelift::compile(&bytes).unwrap()).unwrap();
  fs::write(dir.join("module.ll"),atto_assembly_llvm::lower_binary(&bytes).unwrap()).unwrap();
  fs::write(dir.join("main.c"),format!("#include <stdint.h>\nextern int32_t atto_entry(void); int main(void) {{ return (uint32_t)atto_entry() == UINT32_C({}) ? 0 : 1; }}",expected as u32)).unwrap();
  for input in ["module.o","module.ll"] {
   assert!(Command::new("clang").current_dir(&dir).args([input,"main.c","-o","native"]).status().unwrap().success());
   assert!(Command::new(dir.join("native")).status().unwrap().success());
  }
 }
 }
 fs::remove_dir_all(dir).unwrap();
}
#[test]
fn reject_fixtures(){
 for line in include_str!("../fixtures/v0.tsv").lines().skip(1) {
  let f:Vec<_>=line.split('\t').collect();
  let bytes:Vec<u8>=(0..f[1].len()).step_by(2).map(|i|u8::from_str_radix(&f[1][i..i+2],16).unwrap()).collect();
  let accept=match f[2] {"accept"=>true,"reject"=>false,_=>panic!("bad fixture")};
  assert_eq!(atto_assembly_validator::validate(&bytes).is_ok(),accept,"{}",f[0]);
  assert_eq!(atto_assembly_cranelift::compile(&bytes).is_ok(),accept,"{}",f[0]);
  assert_eq!(atto_assembly_llvm::lower_binary(&bytes).is_ok(),accept,"{}",f[0]);
 }
}

#[test]
fn version_gates(){
 for op in 2..=7 { for version in [0,1,2,3,4,255] {
 let bytes=binary(version,op,40,2);
 let ok=version==2 || version==1 || (version==0 && op==2);
 assert_eq!(atto_assembly_validator::validate(&bytes).is_ok(),ok);
 assert_eq!(atto_assembly_cranelift::compile(&bytes).is_ok(),ok);
 assert_eq!(atto_assembly_llvm::lower_binary(&bytes).is_ok(),ok);
 }}
}
