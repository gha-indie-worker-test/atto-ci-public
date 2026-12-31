use atto_assembly_validator::validate;
#[test]
fn depth_boundary() {
    let mut b = b"ATAB\0".to_vec();
    for _ in 0..256 { b.extend([1,0,0,0,0]); }
    let mut invalid = b.clone();
    invalid.extend([1,0,0,0,0]);
    invalid.extend(std::iter::repeat(2).take(256));
    invalid.push(255);
    assert!(validate(&invalid).is_err());
    b.extend(std::iter::repeat(2).take(255));
    b.push(255);
    assert!(validate(&b).is_ok());
}
#[test]
fn every_truncation_rejected() {
    let b = b"ATAB\0\x01\x2a\0\0\0\xff";
    for i in 0..b.len() { assert!(validate(&b[..i]).is_err()); }
}
#[test]
fn unknown_opcodes_rejected() {
    for op in 0..=255u8 {
        if [1,2,255].contains(&op) { continue; }
        let mut b = b"ATAB\0".to_vec(); b.extend([op,255]);
        assert!(validate(&b).is_err());
    }
}
