// Host-only integration adapter. See run.sh for module paths.
use boundary::{check_value, Boundary, Denial, Value};
use receive::{Admission, Kind, Mode};

#[test]
fn all_capture_combinations() {
    let cases = include_str!("captures.tsv");
    let mut count = 0;
    for (index, line) in cases.lines().skip(1).enumerate() {
        let (mask, expected) = line.split_once('\t').unwrap();
        let mask = mask.parse::<usize>().unwrap();
        assert_eq!(index, mask);
        let bit = |i: usize| mask & (1usize << i) != 0;
        let node = Value {
            children: &[0],
            send: bit(0),
            sync: bit(1),
            loan: bit(2),
            private_heap_ref: bit(3),
            suspend_safe: bit(4),
            actor_representation: bit(5),
        };
        let modes = [
            Boundary::Inline { suspends: false },
            Boundary::Inline { suspends: true },
            Boundary::OwnedTask { suspends: false },
            Boundary::OwnedTask { suspends: true },
            Boundary::SharedTask {
                scoped: bit(6),
                suspends: false,
            },
            Boundary::SharedTask {
                scoped: bit(6),
                suspends: true,
            },
            Boundary::Actor { authorized: bit(7) },
        ];
        let graph = [node];
        let mut actual = String::new();
        for mode in modes {
            let outcome: Result<(), Denial> = check_value(&graph, 0, mode);
            actual.push(if outcome.is_ok() { '1' } else { '0' });
        }
        assert_eq!(actual, expected, "mask {mask}");
        count += 1;
    }
    assert_eq!(count, 256);
}

fn permutations(events: &mut [u8], at: usize, total: &mut usize) {
    if at < events.len() {
        for i in at..events.len() {
            events.swap(i, at);
            permutations(events, at + 1, total);
            events.swap(i, at);
        }
        return;
    }
    for mode in [Mode::Serial, Mode::Concurrent] {
        let mut g = Admission::<1>::new(1, 1, mode, 1, 0).unwrap();
        let t = g.admit(Kind::Data).unwrap();
        let turn = g.begin(t).unwrap();
        let pin = g.pin(turn).unwrap();
        let op = g.begin_replacement(1).unwrap();
        let (mut returned, mut released, mut retired, mut stopped, mut published) =
            (false, false, false, false, false);
        for event in events.iter() {
            match event {
                0 => {
                    let _ = g.cancel(t);
                }
                1 => {
                    g.finish_turn(turn).unwrap();
                    returned = true;
                }
                2 => {
                    g.unpin_returned(pin).unwrap();
                    assert!(g.unpin_returned(pin).is_err());
                    released = true;
                }
                3 => {
                    let cleanup = g.begin_cleanup(t);
                    assert_eq!(cleanup.is_ok(), returned && released);
                    if let Ok(c) = cleanup {
                        g.finish_cleanup(c, true).unwrap();
                        retired = true;
                    }
                }
                4 => {
                    published = g.commit_replacement(op).is_ok();
                    assert_eq!(published, retired && !stopped);
                }
                5 => {
                    g.fence();
                    stopped = true;
                }
                _ => unreachable!(),
            }
            assert_eq!(g.generation(), 1 + u64::from(published));
            assert_eq!(g.checkpoint_ready(), retired && stopped);
        }
        assert!(g.abort_replacement(op).is_err());
        assert!(g.admit(Kind::Data).is_err());
        *total += 1;
    }
}

#[test]
fn publication_orderings() {
    let mut total = 0;
    permutations(&mut [0, 1, 2, 3, 4, 5], 0, &mut total);
    assert_eq!(total, 1440);
}

// Compare the worklist with an independent transitive closure over every
// directed graph on three nodes, including self edges and disconnected cycles.
#[test]
fn all_three_node_effect_graphs() {
    use boundary::{check_calls, infer_calls, Callable, Effect, Profile};
    let mut cases = 0;
    for mask in 0usize..512 {
        let mut reach = [[false; 3]; 3];
        let mut edges = [Vec::new(), Vec::new(), Vec::new()];
        for i in 0..3 {
            reach[i][i] = true;
            for j in 0..3 {
                if mask & (1 << (i * 3 + j)) != 0 {
                    reach[i][j] = true;
                    edges[i].push(j);
                }
            }
        }
        for k in 0..3 {
            for i in 0..3 {
                for j in 0..3 {
                    reach[i][j] |= reach[i][k] && reach[k][j];
                }
            }
        }
        for native in 0usize..8 {
            let graph: Vec<_> = (0..3)
                .map(|i| Callable {
                    effects: if native & (1 << i) != 0 {
                        &[Effect::NativeThread]
                    } else {
                        &[Effect::TaskSpawn]
                    },
                    callees: &edges[i],
                })
                .collect();
            for root in 0..3 {
                let actual = infer_calls(&graph, root).unwrap();
                let requires_thread =
                    |i: usize| (0..3).any(|j| reach[i][j] && native & (1 << j) != 0);
                for i in 0..3 {
                    assert_eq!(actual[i].is_some(), reach[root][i]);
                    if let Some(summary) = actual[i] {
                        assert_eq!(summary.native_thread, requires_thread(i));
                        assert_eq!(
                            summary.spawns_task,
                            (0..3).any(|j| reach[i][j] && native & (1 << j) == 0)
                        );
                    }
                }
                let expected = if requires_thread(root) {
                    Err(Denial::NativeThread)
                } else {
                    Ok(())
                };
                assert_eq!(check_calls(&graph, root, Profile::TenantVm, true), expected);
                cases += 1;
            }
        }
    }
    assert_eq!(cases, 12288);
}
