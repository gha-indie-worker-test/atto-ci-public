// Standalone bounded admission model, not compiler or loader evidence.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Contract { target: u8, layout: u8, convention: u8, runtime: u8, ownership: u8, effects: u8, errors: u8, protocol: u8 }
fn admit(required: Contract, provided: Contract, artifact_bound: bool) -> bool {
    artifact_bound && required == provided
}
fn contract(bits: u16) -> Contract {
    let b = |i: u32| ((bits >> i) & 1) as u8;
    Contract { target:b(0), layout:b(1), convention:b(2), runtime:b(3), ownership:b(4), effects:b(5), errors:b(6), protocol:b(7) }
}
#[test]
fn exhaustive_admission_and_single_field_mutants() {
    let mut accepted = 0;
    for a in 0..256 {
        for b in 0..256 {
            for bound in [false,true] {
                let actual = admit(contract(a),contract(b),bound);
                assert_eq!(actual, bound && a == b);
                accepted += actual as usize;
            }
        }
        for bit in 0..8 {
            assert!(!admit(contract(a),contract(a ^ (1 << bit)),true));
        }
    }
    assert_eq!(accepted,256);
}
