// AI-assisted experimental bounded model; not an Atto interpreter.
// Compile: rustc --edition=2021 --test actor_model.rs -o actor_model_test
// Run: ./actor_model_test
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase { Ready, Read, Done, Cancelled }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Model { balance: u8, phase: [Phase; 2], observed: [u8; 2], paid: u8 }
#[derive(Clone, Copy, Debug)]
enum Event { Read(usize), Commit(usize), Cancel(usize) }
fn step(mut s: Model, e: Event, atomic: bool) -> Option<Model> {
    match e {
        Event::Read(i) if s.phase[i] == Phase::Ready => {
            s.observed[i] = s.balance;
            s.phase[i] = Phase::Read;
        }
        Event::Commit(i) if s.phase[i] == Phase::Read => {
            let available = if atomic { s.balance } else { s.observed[i] };
            if available > 0 {
                s.balance = available - 1;
                s.paid += 1;
            }
            s.phase[i] = Phase::Done;
        }
        Event::Cancel(i) if matches!(s.phase[i], Phase::Ready | Phase::Read) => {
            s.phase[i] = Phase::Cancelled;
        }
        _ => return None,
    }
    Some(s)
}
fn invariant(s: Model) -> bool { s.balance + s.paid == 1 }
fn initial() -> Model {
    Model { balance: 1, phase: [Phase::Ready; 2], observed: [0; 2], paid: 0 }
}
fn explore(s: Model, atomic: bool, trace: &mut Vec<Event>) -> Option<Vec<Event>> {
    if !invariant(s) { return Some(trace.clone()); }
    for i in 0..2 {
        for e in [Event::Read(i), Event::Commit(i), Event::Cancel(i)] {
            if let Some(next) = step(s, e, atomic) {
                trace.push(e);
                if let Some(bad) = explore(next, atomic, trace) { return Some(bad); }
                trace.pop();
            }
        }
    }
    None
}
#[test]
fn atomic_commit_preserves_conservation_in_all_bounded_traces() {
    assert!(explore(initial(), true, &mut vec![]).is_none());
}
#[test]
fn stale_read_negative_control() {
    let witness = explore(initial(), false, &mut vec![]).expect("must detect double payment");
    assert_eq!(witness.len(), 4);
}
#[test]
fn cancellation_disables_commit() {
    let s = step(initial(), Event::Read(0), true).unwrap();
    let s = step(s, Event::Cancel(0), true).unwrap();
    assert!(step(s, Event::Commit(0), true).is_none());
}
