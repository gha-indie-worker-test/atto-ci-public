pub mod machine;
use machine::*;
use std::{hint::black_box, mem::size_of, time::Instant};
fn main() {
    let c = Chart {
        nodes: &[
            Node(1, None, 0),
            Node(2, Some(1), 0),
            Node(3, Some(1), 0),
            Node(5, None, 1),
        ],
        edges: &[Edge(2, 1, 3, 0), Edge(3, 1, 2, 0)],
    };
    type M<'a> = Machine<'a, u8, 2, 2>;
    let mut m = M::new(
        &c,
        Image {
            actor: 7,
            epoch: 1,
            version: 0,
            now: 0,
            deadline: None,
            active: [2, 5],
        },
    )
    .unwrap();
    let now = Instant::now();
    for seq in 0..1000000 {
        m.send(1, black_box(1)).unwrap();
        black_box(m.turn::<4>(1, seq).unwrap());
    }
    let elapsed = now.elapsed().as_nanos();
    assert_eq!(m.snapshot().version, 1000000);
    assert_eq!(m.snapshot().active, [2, 5]);
    println!(
        "turns=1000000 elapsed_ns={elapsed} instance_bytes={} checkpoint_bytes={}",
        size_of::<M>(),
        m.checkpoint().unwrap().len()
    );
}
