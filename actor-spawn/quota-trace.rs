use actor_spawn_reservation::{Charge, Error, Gate};
use std::io::{self, Write};

fn main() -> io::Result<()> {
    let mut out = io::BufWriter::new(io::stdout().lock());
    let cost = Charge::new(1, 2, 3, 4).unwrap();
    for word in 0..4096 {
        let mut gate = Gate::<1, 1>::new(cost);
        let p = gate.reserve(cost).unwrap();
        let init = gate.begin_init(&p).unwrap();
        assert!(gate.complete_init(&init, true).unwrap());
        let mut last = None;
        for k in 0..6 {
            let status = match (word >> (2 * k)) & 3 {
                0 => gate.try_enter_receive_checked(&p).map(|next| {
                    if next.is_some() {
                        last = next;
                        "ok"
                    } else {
                        "closed"
                    }
                }),
                1 => match &last {
                    Some(ticket) => gate.finish_receive(ticket).map(|_| "ok"),
                    None => Ok("none"),
                },
                2 => gate.retire(&p).map(|_| "ok"),
                _ => gate.release_after_quiescence(&p).map(|_| "ok"),
            };
            let result = match status {
                Ok(value) => value,
                Err(Error::Full) => "E_SPAWN_FULL",
                Err(Error::InFlight) => "E_SPAWN_IN_FLIGHT",
                Err(Error::NotRetired) => "E_SPAWN_NOT_RETIRED",
                Err(Error::Stale) => "E_SPAWN_STALE_PERMIT",
                Err(other) => panic!("unexpected status {other:?}"),
            };
            let [heap, stacks, bytes, messages] = gate.usage();
            writeln!(out, "{result},{heap},{stacks},{bytes},{messages}")?;
        }
    }
    out.flush()
}
