use std::{fs,process::Command};
use atto_assembly::{encode_version, Op};

fn native(bytes: &[u8], status: u32, result: i32) {
    limited(bytes, status, result, 256);
}
fn limited(bytes:&[u8], status:u32, result:i32, limit:u32) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::write(root.join("module.o"),atto_assembly_cranelift::compile_with_limit(bytes,limit).unwrap()).unwrap();
    fs::write(root.join("module.ll"),atto_assembly_llvm::lower_binary_with_limit(bytes,limit).unwrap()).unwrap();
    let expected = if status == 0 { result as u32 } else { 0xdeadbeef };
    fs::write(root.join("main.c"),format!(r#"
#include <stdint.h>
extern int32_t atto_entry_checked(uint32_t *);
int main(void) {{
    for (int i=0;i<2;i++) {{
        uint32_t out[3] = {{7,0xdeadbeef,9}};
        if (atto_entry_checked(out+1) != {status}) return 1;
        if (out[1] != UINT32_C({expected})) return 2;
        if (out[0]!=7 || out[2]!=9) return 3;
    }}
    return 0;
}}"#)).unwrap();
    for input in ["module.ll","module.o"] {
        assert!(Command::new("clang").current_dir(root).args(["-O2",input,"main.c","-o","native"]).status().unwrap().success(),"{input} {bytes:?}");
        let outcome = Command::new(root.join("native")).status().unwrap();
        assert!(outcome.success(),"{input} {bytes:?} {outcome}");
    }
}

#[test]
fn integer_matrix() {
    use Op::*;
    for (a,b) in [(i32::MIN,-1),(-7,0),(-7,3),(7,-3),(-1,31),(1,32),(i32::MIN,63),(42,42)] {
        let (x,y) = (a as u32,b as u32);
        for (idx,(op,value)) in [
            (DivS,a.checked_div(b)), (DivU,x.checked_div(y).map(|v|v as i32)),
            (RemS,(b!=0).then(||a.wrapping_rem(b))), (RemU,x.checked_rem(y).map(|v|v as i32)),
            (Shl,Some(a.wrapping_shl(y))), (ShrS,Some(a.wrapping_shr(y))),
            (ShrU,Some(x.wrapping_shr(y) as i32)), (Rotl,Some(a.rotate_left(y))), (Rotr,Some(a.rotate_right(y))),
            (Eq,Some((a==b) as i32)),(Ne,Some((a!=b) as i32)),
            (LtS,Some((a<b) as i32)),(LtU,Some((x<y) as i32)),
            (LeS,Some((a<=b) as i32)),(LeU,Some((x<=y) as i32)),
            (GtS,Some((a>b) as i32)),(GtU,Some((x>y) as i32)),
            (GeS,Some((a>=b) as i32)),(GeU,Some((x>=y) as i32)),
        ].into_iter().enumerate() {
            let bytes = encode_version(2,&[Const(a),Const(b),op,Return]).unwrap();
            assert_eq!(bytes[15],8+idx as u8);
            native(&bytes,if value.is_some(){0}else if b==0{1}else{2},value.unwrap_or_default());
        }
    }
}

fn push(b:&mut Vec<u8>, n:i32) { b.push(1); b.extend(n.to_le_bytes()); }
fn entry() -> Vec<u8> {
    let mut b=b"ATAB\x03".to_vec();
    b.extend([1,0,0,1,0]);
    b
}
fn reject(b:&[u8]) {
    assert!(atto_assembly_validator::validate(b).is_err(),"{b:?}");
    assert!(atto_assembly_llvm::lower_binary(b).is_err());
    assert!(atto_assembly_cranelift::compile(b).is_err());
}

#[test]
fn memory_and_control() {
    for addr in [0,1,252,253,255,256,-1,i32::MIN] {
        let trap = if (addr as u32)>252 {3} else {0};
        let mut b=entry();
        push(&mut b,addr);
        b.extend([0x30,255]);
        native(&b,trap,0);
        let mut b=entry();
        push(&mut b,addr);
        push(&mut b,-123);
        b.push(0x31);
        push(&mut b,addr);
        b.extend([0x30,255]);
        native(&b,trap,-123);
    }
    for cond in [0,1,-1] {
        let mut b=b"ATAB\x03".to_vec();
        b.extend([2,1,0,1,1,0,0x20,0]);
        push(&mut b,2);
        b.extend([4,255,0,1,1,1,0]);
        push(&mut b,cond);
        b.push(0x23);
        push(&mut b,20);
        b.extend([0x21,0,0x24]);
        push(&mut b,5);
        b.extend([0x21,0,0x25,0x26,2,0x20,0]);
        push(&mut b,1);
        b.extend([2,0x21,0,0x25,0x20,0,0x22,0,255]);
        native(&b,0,if cond==0 {14} else {44});
        for end in 0..b.len() { reject(&b[..end]); }
    }
    for bad in [&[0x20,0,255][..], &[0x22,0,255], &[0x25,255], &[0x30,255], &[0x26,33,0x25,255]] {
        let mut b=entry(); b.extend_from_slice(bad); reject(&b);
    }
}

#[test]
fn restricted_prefix() {
    for limit in [4u32, 63, 128, 255, 256] {
        for addr in [limit-4, limit-3, u32::MAX] {
            let mut b = entry();
            push(&mut b,addr as i32);
            push(&mut b,42);
            b.push(0x31);
            push(&mut b,addr as i32);
            b.extend([0x30,255]);
            limited(&b, if addr==limit-4 {0} else {3}, 42, limit);
            let mut load=entry();
            push(&mut load,addr as i32);
            load.extend([0x30,255]);
            limited(&load, if addr==limit-4 {0} else {3}, 0, limit);
        }
    }
}
