//! Host-only adapter for the existing lifetime-bound receipt reference.
#[path = "theatre_fenced_receipt.rs"]
mod theatre_fenced_receipt;
use theatre_fenced_receipt::{Ledger, Pin, Ticket};
use std::io::{self, BufRead};

fn run_case(lines: &[String], count: &mut usize) {
    let ledger = Ledger::new();
    let foreign_ledger = Ledger::new();
    let foreign = foreign_ledger.publish(999);
    let mut current: Option<Ticket<'_>> = None;
    let mut previous: Option<Ticket<'_>> = None;
    let mut pins: [Option<Pin<'_>>; 8] = std::array::from_fn(|_| None);
    println!("{}|reset|RESET", *count);
    *count += 1;
    for line in lines {
        let mut fields = line.split_whitespace();
        let op = fields.next().expect("operation");
        let mut arg = || fields.next().expect("argument").parse::<u64>().expect("integer");
        let result = match op {
            "publish" => {
                if let Some(ticket) = ledger.publish(arg()) {
                    previous = current;
                    current = Some(ticket);
                    "OK".to_owned()
                } else { "DENIED".to_owned() }
            }
            "close" => { ledger.close(); "OK".to_owned() }
            "retire" => if ledger.retire() { "OK" } else { "DENIED" }.to_owned(),
            "rotate" => if ledger.rotate() { "OK" } else { "DENIED" }.to_owned(),
            "acquire" | "stale" | "foreign" => {
                let i = usize::try_from(arg()).expect("reader");
                assert!(i < pins.len());
                let ticket = match op {
                    "acquire" => current.as_ref(),
                    "stale" => previous.as_ref(),
                    _ => foreign.as_ref(),
                };
                if let Some(pin) = ticket.and_then(|t| ledger.acquire(t, i as u32)) {
                    assert!(pins[i].is_none());
                    pins[i] = Some(pin);
                    "OK".to_owned()
                } else { "DENIED".to_owned() }
            }
            "read" => {
                let i = usize::try_from(arg()).expect("reader");
                pins[i].as_ref().and_then(|p| p.read(7))
                    .map_or_else(|| "DENIED".to_owned(), |v| v.to_string())
            }
            "release" => {
                let i = usize::try_from(arg()).expect("reader");
                if let Some(pin) = pins[i].take() {
                    drop(pin);
                    assert!(pins[i].is_none());
                    "OK".to_owned()
                } else { "DENIED".to_owned() }
            }
            _ => panic!("unknown operation: {op}"),
        };
        assert!(fields.next().is_none(), "extra argument");
        println!("{}|{}|{}", *count, line, result);
        *count += 1;
    }
    // Local pins drop before ledger; no reset or reuse of owner identity.
}
fn main() -> io::Result<()> {
    let mut count = 0;
    let mut lines = Vec::new();
    let mut started = false;
    for line in io::stdin().lock().lines() {
        let line = line?;
        if line == "reset" {
            if started { run_case(&lines, &mut count); lines.clear(); }
            started = true;
        } else {
            assert!(started, "missing reset");
            lines.push(line);
        }
    }
    if started { run_case(&lines, &mut count); }
    Ok(())
}
