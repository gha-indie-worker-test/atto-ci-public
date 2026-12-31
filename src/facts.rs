//! Strict fact-index decoding: a duplicate decoded key is ambiguous evidence.
use serde::de::{self, MapAccess, Visitor};
use std::{collections::BTreeMap, fmt};

pub fn parse(bytes: &[u8]) -> Result<BTreeMap<String, String>, serde_json::Error> {
    struct Facts;
    impl<'de> Visitor<'de> for Facts {
        type Value = BTreeMap<String, String>;

        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("an object of unique fact IDs and string evidence")
        }

        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
            let mut out = BTreeMap::new();
            while let Some((key, value)) = map.next_entry::<String, String>()? {
                if out.insert(key, value).is_some() {
                    return Err(de::Error::custom("duplicate fact ID"));
                }
            }
            Ok(out)
        }
    }

    let mut decoder = serde_json::Deserializer::from_slice(bytes);
    let facts = serde::de::Deserializer::deserialize_map(&mut decoder, Facts)?;
    decoder.end()?;
    Ok(facts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_decoded_ids_fail_closed() {
        for input in [
            br#"{"a":"first","a":"second"}"#.as_slice(),
            br#"{"a":"same","a":"same"}"#.as_slice(),
            br#"{"a":"first","\u0061":"second"}"#.as_slice(),
        ] {
            assert!(parse(input).unwrap_err().to_string().contains("duplicate fact ID"));
        }
    }

    #[test]
    fn accepts_exact_unique_ids_but_not_other_shapes() {
        let facts = parse(br#"{"a":"first","A":"second"}"#).unwrap();
        assert_eq!(facts["a"], "first");
        assert_eq!(facts["A"], "second");
        for invalid in [br#"[]"#.as_slice(), br#"{"a":7}"#.as_slice(), br#"{} {}"#.as_slice()] {
            assert!(parse(invalid).is_err());
        }
    }
}
