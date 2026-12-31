include!("checked.rs");
use std::hint::black_box;

struct Counter {
    value: u64,
}

fn amount(i: u64) -> u64 {
    i.wrapping_mul(0x9e3779b97f4a7c15).rotate_left(17)
}

fn main() {
    for x in [0, 1, 1 << 63, u64::MAX] {
        for m in [0, 1, 1 << 63, u64::MAX] {
            assert_eq!(forward(x, m), x.wrapping_add(m) ^ m);
            assert_eq!(inverse(forward(x, m), m), x);
            assert_eq!(forward(inverse(x, m), m), x);
        }
    }
    let mut actor = Counter { value: 1 };
    const N: u64 = 1_000_000;
    for i in 1..=N {
        actor.value = forward(actor.value, black_box(amount(i)));
    }
    let midpoint = black_box(actor.value);
    assert_ne!(midpoint, 1);
    for i in (1..=N).rev() {
        actor.value = inverse(actor.value, black_box(amount(i)));
    }
    assert_eq!(actor.value, 1);
    println!(
        "steps={N} each way, midpoint={midpoint}, recovered={}",
        actor.value
    );
}
