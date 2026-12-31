//! CLI: run the typed AI conformance contract against the host oracle.
//!
//! Usage: `typed-ai-conformance --contract <path>`
//! Exits non-zero if the contract is malformed or any EXECUTED check
//! fails. NOT_EXECUTED (guest-only) scenarios are reported, not failed:
//! they need backend evidence that does not exist yet.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    let mut contract_path: Option<String> = None;
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--contract" && i + 1 < args.len() {
            contract_path = Some(args[i + 1].clone());
            i += 2;
        } else {
            eprintln!("usage: typed-ai-conformance --contract <path>");
            return ExitCode::from(2);
        }
    }
    let Some(path) = contract_path else {
        eprintln!("usage: typed-ai-conformance --contract <path>");
        return ExitCode::from(2);
    };
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) => {
            eprintln!("cannot read {path}: {e}");
            return ExitCode::from(2);
        }
    };
    let contract = match typed_ai_conformance::Contract::from_json(&text) {
        Ok(contract) => contract,
        Err(e) => {
            eprintln!("malformed contract {path}: {e}");
            return ExitCode::from(1);
        }
    };
    if let Err(e) = contract.validate_structure() {
        eprintln!("contract structure invalid: {e}");
        return ExitCode::from(1);
    }
    let results = typed_ai_conformance::run(&contract);
    for (id, tier, result) in &results {
        match result {
            typed_ai_conformance::ScenarioResult::Executed => {
                println!("{id} {tier} EXECUTED");
            }
            typed_ai_conformance::ScenarioResult::NotExecuted(reason) => {
                println!("{id} {tier} NOT_EXECUTED ({reason})");
            }
            typed_ai_conformance::ScenarioResult::Failed(reason) => {
                println!("{id} {tier} FAILED ({reason})");
            }
        }
    }
    let (executed, not_executed, failed) = typed_ai_conformance::summarize(&results);
    println!(
        "typed-ai-conformance: {executed} executed, {not_executed} not executed, {failed} failed ({} scenarios, {} profiles)",
        results.len(),
        contract.profiles.len()
    );
    if failed > 0 {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}
