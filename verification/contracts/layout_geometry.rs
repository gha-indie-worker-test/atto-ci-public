//! Checked geometry for a single strided storage region.
fn geometry(count: u64, stride: u64, alignment: u64, quota: u64) -> Option<u64> {
    if !alignment.is_power_of_two() || stride == 0 || stride % alignment != 0 {
        return None;
    }
    let bytes = count.checked_mul(stride)?;
    if bytes > quota { return None; }
    Some(bytes)
}
#[test] fn valid() { assert_eq!(geometry(4, 64, 64, 256), Some(256)); }
#[test] fn overflow() { assert_eq!(geometry(u64::MAX, 64, 64, u64::MAX), None); }
#[test] fn quota() { assert_eq!(geometry(4, 64, 64, 255), None); }
#[test] fn invalid_alignment() {
    for a in [0, 3, 128] { assert_eq!(geometry(4, 64, a, 256), None); }
}
#[test] fn empty() { assert_eq!(geometry(0, 64, 64, 0), Some(0)); }
#[test] fn zero_stride() { assert_eq!(geometry(1, 0, 1, 0), None); }
