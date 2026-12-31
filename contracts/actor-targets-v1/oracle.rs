// Host reference for the proposed local admission contract. No guest execution.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Status {
    Admitted,
    Denied,
    Stale,
    Closed,
    Full,
}
use Status::*;

#[derive(Clone, Copy)]
struct Edge {
    id: usize,
    generation: u32,
}

#[derive(Default, Clone)]
struct Mailbox {
    generation: u32,
    revoked: bool,
    closed: bool,
    queue: Vec<i32>,
}

fn wire(ids: &[usize], boxes: &[Mailbox]) -> Result<Vec<Edge>, &'static str> {
    if ids.len() > 256 {
        return Err("bound");
    }
    let mut edges = Vec::new();
    for (i, &id) in ids.iter().enumerate() {
        let b = boxes.get(id).ok_or("invalid")?;
        if b.revoked || b.closed {
            return Err("invalid");
        }
        if ids[..i].contains(&id) {
            return Err("duplicate");
        }
        edges.push(Edge {
            id,
            generation: b.generation,
        });
    }
    Ok(edges)
}

fn broadcast(edges: &[Edge], boxes: &mut [Mailbox], payload: impl FnOnce() -> i32) -> Vec<Status> {
    let value = payload();
    edges
        .iter()
        .map(|e| {
            let b = &mut boxes[e.id];
            if b.revoked {
                Denied
            } else if b.generation != e.generation {
                Stale
            } else if b.closed {
                Closed
            } else if b.queue.len() >= 2 {
                Full
            } else {
                b.queue.push(value);
                Admitted
            }
        })
        .collect()
}

#[test]
fn graph_stages_evaluate_once_and_preserve_fifo() {
    for n in [0, 1, 32, 40, 256] {
        let mut boxes = vec![Mailbox::default(); n];
        let ids: Vec<_> = (0..n).rev().collect();
        let edges = wire(&ids, &boxes).unwrap();
        let mut calls = 0;
        for x in [7, 8] {
            let report = broadcast(&edges, &mut boxes, || {
                calls += 1;
                x
            });
            assert_eq!(report, vec![Admitted; n]);
        }
        assert_eq!(calls, 2);
        assert!(boxes.iter().all(|b| b.queue == [7, 8]));
    }
}

#[test]
fn partial_admission_uses_slot_order_and_never_retargets() {
    let mut boxes = vec![Mailbox::default(); 6];
    let edges = wire(&[5, 2, 3, 1, 4, 0], &boxes).unwrap();
    boxes[2].queue.extend([10, 11]);
    boxes[3].generation += 1;
    boxes[1].closed = true;
    boxes[4].revoked = true;
    boxes[4].generation += 1;
    let report = broadcast(&edges, &mut boxes, || 9);
    assert_eq!(report, [Admitted, Full, Stale, Closed, Denied, Admitted]);
    assert_eq!(boxes[2].queue, [10, 11]);
    for i in [1, 3, 4] {
        assert!(boxes[i].queue.is_empty());
    }
    for i in [5, 0] {
        assert_eq!(boxes[i].queue, [9]);
    }
}

#[test]
fn invalid_lists_never_publish_a_partial_result() {
    let boxes = vec![Mailbox::default(); 257];
    assert_eq!(wire(&[0, 1, 0], &boxes).err(), Some("duplicate"));
    assert_eq!(wire(&[0, 257], &boxes).err(), Some("invalid"));
    assert_eq!(
        wire(&(0..257).collect::<Vec<_>>(), &boxes).err(),
        Some("bound")
    );
}

#[test]
fn two_senders_share_one_bounded_inbox() {
    let mut boxes = vec![Mailbox::default(); 3];
    let a = wire(&[0, 1], &boxes).unwrap();
    let b = wire(&[1, 2], &boxes).unwrap();
    assert_eq!(broadcast(&a, &mut boxes, || 6), [Admitted, Admitted]);
    assert_eq!(broadcast(&b, &mut boxes, || 7), [Admitted, Admitted]);
    assert_eq!(broadcast(&a, &mut boxes, || 8), [Admitted, Full]);
    assert_eq!(boxes[1].queue, [6, 7]);
}
