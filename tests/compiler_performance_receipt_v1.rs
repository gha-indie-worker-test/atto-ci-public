// Reference receipt gate, not a compiler adapter.
// rustc --test compiler_performance_receipt_v1.rs -o receipt-tests && ./receipt-tests
#[derive(Clone, Debug)]
struct Receipt {
    source_head: [u8; 32],
    fixture: [u8; 32],
    executed: bool,
    ownership_verified: bool,
    clean_output: Vec<u8>,
    incremental_output: Vec<u8>,
    provider_rebuilt: u64,
    consumer_rebuilt: u64,
    consumer_relinked: u64,
    interface_unchanged: bool,
    implementation_changed: bool,
    inline_or_generic_dependency: bool,
}
fn admit(r: &Receipt, expected_head: [u8;32], expected_fixture: [u8;32]) -> bool {
    r.source_head == expected_head && r.fixture == expected_fixture &&
    r.executed && r.ownership_verified &&
    r.clean_output == r.incremental_output &&
    r.provider_rebuilt > 0 && r.consumer_rebuilt == 0 &&
    r.consumer_relinked == 0 && r.interface_unchanged &&
    r.implementation_changed && !r.inline_or_generic_dependency
}
#[cfg(test)]
mod tests {
    use super::*;
    fn good() -> Receipt {
        Receipt { source_head: [1;32], fixture: [2;32], executed: true,
            ownership_verified: true, clean_output: b"43".to_vec(),
            incremental_output: b"43".to_vec(), provider_rebuilt: 1,
            consumer_rebuilt: 0, consumer_relinked: 0, interface_unchanged: true,
            implementation_changed: true, inline_or_generic_dependency: false }
    }
    #[test] fn compatible_edit() { assert!(admit(&good(), [1;32], [2;32])); }
    #[test] fn negative_controls() {
        let mutations: [fn(&mut Receipt); 11] = [
            |r| r.source_head = [3;32], |r| r.fixture = [3;32],
            |r| r.executed = false, |r| r.ownership_verified = false,
            |r| r.incremental_output = b"42".to_vec(),
            |r| r.provider_rebuilt = 0, |r| r.consumer_rebuilt = 1,
            |r| r.consumer_relinked = 1, |r| r.interface_unchanged = false,
            |r| r.implementation_changed = false,
            |r| r.inline_or_generic_dependency = true,
        ];
        for (i, mutate) in mutations.iter().enumerate() {
            let mut r = good(); mutate(&mut r);
            assert!(!admit(&r, [1;32], [2;32]), "mutation {}", i);
        }
    }
}
