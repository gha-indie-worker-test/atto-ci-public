extern "C" { fn atto_entry_checked(out: *mut u32) -> i32; }

fn main() {
    let mut out = 0;
    // SAFETY: only the statically linked checked fixture can access this
    // aligned output slot during the synchronous call.
    let status = unsafe { atto_entry_checked(&mut out) };
    assert_eq!((status,out),(0,42));
    println!("PASS: Atto source to ATAB v3 to linked Cranelift entry");
}
