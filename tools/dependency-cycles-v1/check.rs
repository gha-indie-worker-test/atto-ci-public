//! Host conformance only. Run with a trusted local atto executable.
use serde_json::Value;
use std::{collections::BTreeSet, env, fs, process::Command};
fn main() {
    let exe = env::args_os()
        .nth(1)
        .expect("provide path to the atto executable");
    let dir = tempfile::tempdir().unwrap();
    let input = dir.path().join("graph.json");
    let cases: Vec<Value> = serde_json::from_str(include_str!("cases.json")).unwrap();
    assert_eq!(cases.len(), 71);
    let mut ids = BTreeSet::new();
    for case in &cases {
        let id = case["id"].as_str().unwrap();
        assert!(ids.insert(id));
        let mut graph = case["graph"].clone();
        let mut baseline = None;
        for _ in 0..2 {
            fs::write(&input, serde_json::to_vec(&graph).unwrap()).unwrap();
            let run = Command::new(&exe)
                .arg("dependency-check")
                .arg(&input)
                .arg("--dependency-graph=json")
                .output()
                .unwrap();
            let report: Value = serde_json::from_slice(&run.stderr)
                .unwrap_or_else(|_| panic!("{id}: expected JSON diagnostic report"));
            assert!(run.stdout.is_empty(), "{id}");
            assert_eq!(report["release_authorized"], false, "{id}");
            let codes = case["codes"].as_array().unwrap();
            let diagnostics = report["diagnostics"].as_array().unwrap();
            assert_eq!(diagnostics.len(), codes.len(), "{id}");
            let expected_error = codes.iter().any(|v| v.as_str().unwrap().starts_with("E-"));
            assert_eq!(run.status.code(), Some(i32::from(expected_error)), "{id}");
            let edges = report["graph"]["edges"].as_array().unwrap();
            let mut actual: Vec<_> = edges.iter().map(Value::to_string).collect();
            let mut expected: Vec<_> = graph["edges"]
                .as_array()
                .unwrap()
                .iter()
                .map(Value::to_string)
                .collect();
            actual.sort();
            expected.sort();
            assert_eq!(actual, expected, "{id}");
            for (d, code) in diagnostics.iter().zip(codes) {
                assert_eq!(&d["code"], code, "{id}");
                assert_eq!(d["error"], code.as_str().unwrap().starts_with("E-"), "{id}");
                let path: Vec<_> = d["path"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|x| &edges[x.as_u64().unwrap() as usize])
                    .collect();
                assert!(!path.is_empty(), "{id}");
                if code != "E-UNSAFE-UPGRADE" {
                    for i in 0..path.len() {
                        assert_eq!(path[i]["to"], path[(i + 1) % path.len()]["from"], "{id}")
                    }
                }
            }
            if let Some(prior) = baseline.replace(report.clone()) {
                assert_eq!(prior, report, "{id}")
            }
            graph["edges"].as_array_mut().unwrap().reverse();
        }
    }
    println!("{} host cases passed in both edge orders", ids.len());
}
