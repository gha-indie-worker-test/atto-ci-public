use std::path::PathBuf;
use typed_ai_conformance::{
    decode_example, run, schema_digest, summarize, Contract, ScenarioResult,
};

fn contract_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../contracts/typed-ai-inference-v2.json")
}

fn load() -> Contract {
    let text = std::fs::read_to_string(contract_path()).expect("contract must be readable");
    Contract::from_json(&text).expect("contract must parse")
}

#[test]
fn contract_has_60_scenarios_and_16_profiles() {
    let contract = load();
    assert_eq!(contract.version, 2);
    assert_eq!(contract.scenarios.len(), 60);
    assert_eq!(contract.profiles.len(), 16);
    assert_eq!(contract.scenarios[0].id, "AI01");
    assert_eq!(contract.scenarios[59].id, "AI60");
    contract.validate_structure().unwrap();
}

#[test]
fn runner_executes_host_subset_and_reports_guest_only() {
    let contract = load();
    let results = run(&contract);
    assert_eq!(results.len(), 60);
    let (executed, not_executed, failed) = summarize(&results);
    assert_eq!(failed, 0, "no executed check may fail");
    assert_eq!(executed + not_executed, 60);
    // Decoder + schema + lifecycle + assurance tiers are host-decidable.
    assert!(
        executed >= 30,
        "expected at least 30 executed checks, got {executed}"
    );
    assert!(
        not_executed >= 20,
        "expected guest-only scenarios, got {not_executed}"
    );
    for (id, _, result) in &results {
        if matches!(result, ScenarioResult::NotExecuted(_)) {
            assert!(
                !matches!(
                    id.as_str(),
                    "AI01" | "AI16" | "AI17" | "AI18" | "AI19" | "AI20"
                ),
                "{id} must be executed by the host oracle"
            );
        }
    }
}

#[test]
fn malformed_contracts_are_rejected() {
    assert!(Contract::from_json("not json").is_err());
    assert!(Contract::from_json("{}").is_err());
    let mut contract = load();
    contract.scenarios.pop();
    assert!(contract.validate_structure().is_err());
    contract.scenarios[0].guest_status = "PASS".to_owned();
    assert!(contract.validate_structure().is_err());
}

#[test]
fn schema_digest_matches_shared_ir_golden_vector() {
    // Same canonical encoding as atto-typed-ai-schema-ir and the
    // compiler descriptor generator: age/name/active, version 1.
    assert_eq!(
        schema_digest(&[("age", 0), ("name", 2), ("active", 1)], 1),
        "d5bca124da619f88"
    );
}

#[test]
fn oracle_rejects_the_negative_pairs() {
    assert!(decode_example(br#"{"age":1,"age":2,"name":"x","active":true}"#, false).is_err());
    assert!(decode_example(
        br#"{"age":9223372036854775808,"name":"x","active":true}"#,
        false
    )
    .is_err());
    assert!(decode_example(br#"{"age":1,"name":"\uD800","active":true}"#, false).is_err());
    assert!(decode_example(br#"{"age":1,"name":"x","active":true,}"#, false).is_err());
    assert!(decode_example(br#"{"age":1,"name":"x","active":true,}"#, true).is_ok());
}
