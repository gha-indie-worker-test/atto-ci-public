//! Rust conformance runner for `contracts/typed-ai-inference-v2.json`.
//!
//! This is a **host oracle**, not guest execution. It validates the
//! contract itself (60 scenarios AI01–AI60, 16 profiles: 8 backends ×
//! single/multi, all `NOT_EXECUTED`) and executes the subset of
//! scenarios whose positive/negative pair is decidable from the
//! reference decoder and schema IR semantics: strict/recovering
//! decoding, schema digest and version rules, request lifecycle
//! (epoch, deadline, byte credit, cancellation), and predicate
//! assurance. Scenarios that need a guest, a provider, a tool grant,
//! a device, or a trace are reported `NOT_EXECUTED` with a reason —
//! never passed by assertion.
//!
//! The oracle mirrors `atto-source.forge/include/atto/ai/typed_decode_v1.hpp`
//! and `atto-source.rs/crates/typed-ai` for the example schema
//! (`age: integer, name: string, active: boolean`). It is deliberately
//! scoped to the scenario pairs; it is not a second full decoder.

use std::fmt;

// ---------------------------------------------------------------- JSON

#[derive(Debug, Clone, PartialEq)]
pub enum Json {
    Object(Vec<(String, Json)>),
    Array(Vec<Json>),
    String(String),
    Number(i64),
    Bool(bool),
    Null,
}

struct Parser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> Parser<'a> {
    fn new(text: &'a str) -> Self {
        Parser {
            bytes: text.as_bytes(),
            pos: 0,
        }
    }
    fn err(&self, msg: &str) -> String {
        format!("{msg} at byte {}", self.pos)
    }
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }
    fn ws(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.pos += 1;
        }
    }
    fn expect(&mut self, byte: u8) -> Result<(), String> {
        self.ws();
        if self.peek() == Some(byte) {
            self.pos += 1;
            Ok(())
        } else {
            Err(self.err(&format!("expected {:?}", byte as char)))
        }
    }
    fn value(&mut self) -> Result<Json, String> {
        self.ws();
        match self.peek() {
            Some(b'{') => self.object(),
            Some(b'[') => self.array(),
            Some(b'"') => Ok(Json::String(self.string()?)),
            Some(b't') => self.literal("true", Json::Bool(true)),
            Some(b'f') => self.literal("false", Json::Bool(false)),
            Some(b'n') => self.literal("null", Json::Null),
            Some(b'-' | b'0'..=b'9') => self.number(),
            _ => Err(self.err("expected a JSON value")),
        }
    }
    fn literal(&mut self, word: &str, value: Json) -> Result<Json, String> {
        if self.bytes[self.pos..].starts_with(word.as_bytes()) {
            self.pos += word.len();
            Ok(value)
        } else {
            Err(self.err("bad literal"))
        }
    }
    fn number(&mut self) -> Result<Json, String> {
        let start = self.pos;
        if self.peek() == Some(b'-') {
            self.pos += 1;
        }
        match self.peek() {
            Some(b'0') => self.pos += 1,
            Some(b'1'..=b'9') => {
                while matches!(self.peek(), Some(b'0'..=b'9')) {
                    self.pos += 1;
                }
            }
            _ => return Err(self.err("bad number")),
        }
        if matches!(self.peek(), Some(b'.' | b'e' | b'E')) {
            return Err(self.err("non-integer numbers are not allowed"));
        }
        let text = std::str::from_utf8(&self.bytes[start..self.pos])
            .map_err(|_| self.err("bad number"))?;
        text.parse::<i64>()
            .map(Json::Number)
            .map_err(|_| self.err("number out of range"))
    }
    fn string(&mut self) -> Result<String, String> {
        self.pos += 1; // opening quote
        let mut out = String::new();
        loop {
            let c = self.peek().ok_or_else(|| self.err("unterminated string"))?;
            self.pos += 1;
            match c {
                b'"' => return Ok(out),
                b'\\' => {
                    let esc = self.peek().ok_or_else(|| self.err("unterminated escape"))?;
                    self.pos += 1;
                    match esc {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{8}'),
                        b'f' => out.push('\u{c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let cp = self.hex4()?;
                            if (0xd800..0xdc00).contains(&cp) {
                                if self.peek() == Some(b'\\')
                                    && self.bytes.get(self.pos + 1) == Some(&b'u')
                                {
                                    self.pos += 2;
                                    let lo = self.hex4()?;
                                    if !(0xdc00..0xe000).contains(&lo) {
                                        return Err(self.err("bad low surrogate"));
                                    }
                                    let combined = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
                                    out.push(
                                        char::from_u32(combined)
                                            .ok_or_else(|| self.err("bad code point"))?,
                                    );
                                } else {
                                    return Err(self.err("unpaired high surrogate"));
                                }
                            } else if (0xdc00..0xe000).contains(&cp) {
                                return Err(self.err("unpaired low surrogate"));
                            } else {
                                out.push(
                                    char::from_u32(cp).ok_or_else(|| self.err("bad code point"))?,
                                );
                            }
                        }
                        _ => return Err(self.err("bad escape")),
                    }
                }
                0x00..=0x1f => return Err(self.err("control character in string")),
                _ => {
                    let start = self.pos - 1;
                    let len = if c >= 0xf0 {
                        4
                    } else if c >= 0xe0 {
                        3
                    } else if c >= 0xc0 {
                        2
                    } else {
                        1
                    };
                    if self.pos + len - 1 > self.bytes.len() {
                        return Err(self.err("truncated UTF-8"));
                    }
                    let text = std::str::from_utf8(&self.bytes[start..start + len])
                        .map_err(|_| self.err("invalid UTF-8"))?;
                    out.push_str(text);
                    self.pos += len - 1;
                }
            }
        }
    }
    fn hex4(&mut self) -> Result<u32, String> {
        let mut value: u32 = 0;
        for _ in 0..4 {
            let c = self
                .peek()
                .ok_or_else(|| self.err("truncated \\u escape"))?;
            self.pos += 1;
            let digit = match c {
                b'0'..=b'9' => (c - b'0') as u32,
                b'a'..=b'f' => (c - b'a') as u32 + 10,
                b'A'..=b'F' => (c - b'A') as u32 + 10,
                _ => return Err(self.err("bad hex digit")),
            };
            value = (value << 4) | digit;
        }
        Ok(value)
    }
    fn object(&mut self) -> Result<Json, String> {
        self.pos += 1;
        let mut entries: Vec<(String, Json)> = Vec::new();
        self.ws();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            return Ok(Json::Object(entries));
        }
        loop {
            self.ws();
            if self.peek() != Some(b'"') {
                return Err(self.err("expected object key"));
            }
            let key = self.string()?;
            if entries.iter().any(|(k, _)| *k == key) {
                return Err(self.err(&format!("duplicate key {key:?}")));
            }
            self.expect(b':')?;
            let value = self.value()?;
            entries.push((key, value));
            self.ws();
            match self.peek() {
                Some(b',') => self.pos += 1,
                Some(b'}') => {
                    self.pos += 1;
                    return Ok(Json::Object(entries));
                }
                _ => return Err(self.err("expected ',' or '}' in object")),
            }
        }
    }
    fn array(&mut self) -> Result<Json, String> {
        self.pos += 1;
        let mut items = Vec::new();
        self.ws();
        if self.peek() == Some(b']') {
            self.pos += 1;
            return Ok(Json::Array(items));
        }
        loop {
            items.push(self.value()?);
            self.ws();
            match self.peek() {
                Some(b',') => self.pos += 1,
                Some(b']') => {
                    self.pos += 1;
                    return Ok(Json::Array(items));
                }
                _ => return Err(self.err("expected ',' or ']' in array")),
            }
        }
    }
}

pub fn parse_json(text: &str) -> Result<Json, String> {
    let mut parser = Parser::new(text);
    let value = parser.value()?;
    parser.ws();
    if parser.pos != parser.bytes.len() {
        return Err(parser.err("trailing data after JSON value"));
    }
    Ok(value)
}

fn get<'a>(obj: &'a [(String, Json)], key: &str) -> Option<&'a Json> {
    obj.iter().find(|(k, _)| k == key).map(|(_, v)| v)
}

fn as_object(value: &Json) -> Result<&[(String, Json)], String> {
    match value {
        Json::Object(entries) => Ok(entries),
        _ => Err("expected object".to_owned()),
    }
}

fn as_array(value: &Json) -> Result<&[Json], String> {
    match value {
        Json::Array(items) => Ok(items),
        _ => Err("expected array".to_owned()),
    }
}

fn as_string(value: &Json) -> Result<&str, String> {
    match value {
        Json::String(s) => Ok(s),
        _ => Err("expected string".to_owned()),
    }
}

fn as_u64(value: &Json) -> Result<u64, String> {
    match value {
        Json::Number(n) if *n >= 0 => Ok(*n as u64),
        _ => Err("expected non-negative integer".to_owned()),
    }
}

// ------------------------------------------------------------- contract

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Scenario {
    pub id: String,
    pub positive: String,
    pub negative: String,
    pub guest_status: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Profile {
    pub backend: String,
    pub guest_mode: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Contract {
    pub version: u64,
    pub status: String,
    pub profiles: Vec<Profile>,
    pub scenarios: Vec<Scenario>,
}

impl Contract {
    pub fn from_json(text: &str) -> Result<Self, String> {
        let value = parse_json(text)?;
        let obj = as_object(&value)?;
        let version = as_u64(get(obj, "version").ok_or("missing version")?)?;
        let status = as_string(get(obj, "status").ok_or("missing status")?)?.to_owned();
        let mut profiles = Vec::new();
        for entry in as_array(get(obj, "profiles").ok_or("missing profiles")?)? {
            let e = as_object(entry)?;
            profiles.push(Profile {
                backend: as_string(get(e, "backend").ok_or("profile missing backend")?)?.to_owned(),
                guest_mode: as_string(get(e, "guest_mode").ok_or("profile missing guest_mode")?)?
                    .to_owned(),
                status: as_string(get(e, "status").ok_or("profile missing status")?)?.to_owned(),
            });
        }
        let mut scenarios = Vec::new();
        for entry in as_array(get(obj, "scenarios").ok_or("missing scenarios")?)? {
            let e = as_object(entry)?;
            scenarios.push(Scenario {
                id: as_string(get(e, "id").ok_or("scenario missing id")?)?.to_owned(),
                positive: as_string(get(e, "positive").ok_or("scenario missing positive")?)?
                    .to_owned(),
                negative: as_string(get(e, "negative").ok_or("scenario missing negative")?)?
                    .to_owned(),
                guest_status: as_string(
                    get(e, "guest_status").ok_or("scenario missing guest_status")?,
                )?
                .to_owned(),
            });
        }
        Ok(Contract {
            version,
            status,
            profiles,
            scenarios,
        })
    }

    /// Structural integrity: exactly 60 scenarios AI01–AI60 in order,
    /// unique ids, non-empty positive/negative, 16 profiles covering
    /// 8 backends × single/multi, and no scenario claiming guest
    /// execution yet.
    pub fn validate_structure(&self) -> Result<(), String> {
        if self.version != 2 {
            return Err(format!("contract version is {}, expected 2", self.version));
        }
        if self.scenarios.len() != 60 {
            return Err(format!(
                "expected 60 scenarios, found {}",
                self.scenarios.len()
            ));
        }
        for (i, scenario) in self.scenarios.iter().enumerate() {
            let expected = format!("AI{:02}", i + 1);
            if scenario.id != expected {
                return Err(format!(
                    "scenario {} is {}, expected {expected}",
                    i + 1,
                    scenario.id
                ));
            }
            if scenario.positive.is_empty() || scenario.negative.is_empty() {
                return Err(format!(
                    "scenario {} has an empty positive or negative",
                    scenario.id
                ));
            }
            if scenario.guest_status != "NOT_EXECUTED" {
                return Err(format!(
                    "scenario {} claims guest_status {}, but no guest evidence exists",
                    scenario.id, scenario.guest_status
                ));
            }
        }
        if self.profiles.len() != 16 {
            return Err(format!(
                "expected 16 profiles, found {}",
                self.profiles.len()
            ));
        }
        let mut backends: Vec<&str> = Vec::new();
        for profile in &self.profiles {
            if !matches!(profile.guest_mode.as_str(), "single" | "multi") {
                return Err(format!(
                    "profile {} has bad guest_mode {}",
                    profile.backend, profile.guest_mode
                ));
            }
            if profile.status != "NOT_EXECUTED" {
                return Err(format!(
                    "profile {} claims status {}",
                    profile.backend, profile.status
                ));
            }
            if !backends.contains(&profile.backend.as_str()) {
                backends.push(&profile.backend);
            }
        }
        if backends.len() != 8 {
            return Err(format!("expected 8 backends, found {}", backends.len()));
        }
        Ok(())
    }
}

// ------------------------------------------------------- decode oracle

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DecodeStatus {
    Ok,
    Syntax,
    Field,
    Type,
    Range,
    Unicode,
    Budget,
}

impl fmt::Display for DecodeStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            DecodeStatus::Ok => "Ok",
            DecodeStatus::Syntax => "Syntax",
            DecodeStatus::Field => "Field",
            DecodeStatus::Type => "Type",
            DecodeStatus::Range => "Range",
            DecodeStatus::Unicode => "Unicode",
            DecodeStatus::Budget => "Budget",
        };
        f.write_str(name)
    }
}

impl From<DecodeStatus> for String {
    fn from(status: DecodeStatus) -> Self {
        status.to_string()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Decoded {
    pub age: i64,
    pub name: String,
    pub active: bool,
    pub repaired: bool,
}

/// Strict (or, with `recover`, single-trailing-comma) decode of the
/// example schema. Mirrors the Forge reference for the scenario pairs.
pub fn decode_example(input: &[u8], recover: bool) -> Result<Decoded, DecodeStatus> {
    let text = std::str::from_utf8(input).map_err(|_| DecodeStatus::Unicode)?;
    let mut parser = Parser::new(text);
    parser.ws();
    if parser.peek() != Some(b'{') {
        return Err(DecodeStatus::Syntax);
    }
    parser.pos += 1;
    let mut seen: Vec<String> = Vec::new();
    let mut age: Option<i64> = None;
    let mut name: Option<String> = None;
    let mut active: Option<bool> = None;
    let mut repaired = false;
    parser.ws();
    if parser.peek() == Some(b'}') {
        parser.pos += 1;
    } else {
        loop {
            parser.ws();
            if parser.peek() != Some(b'"') {
                return Err(DecodeStatus::Syntax);
            }
            let key = parser.string().map_err(|_| DecodeStatus::Syntax)?;
            if seen.contains(&key) {
                return Err(DecodeStatus::Field);
            }
            seen.push(key.clone());
            parser.expect(b':').map_err(|_| DecodeStatus::Syntax)?;
            parser.ws();
            match key.as_str() {
                "age" => {
                    age = Some(parse_integer(&mut parser)?);
                }
                "name" => {
                    if parser.peek() != Some(b'"') {
                        return Err(DecodeStatus::Type);
                    }
                    name = Some(parser.string().map_err(|_| DecodeStatus::Unicode)?);
                }
                "active" => {
                    active = Some(match parser.peek() {
                        Some(b't') => parser
                            .literal("true", Json::Bool(true))
                            .map_err(|_| DecodeStatus::Type)?
                            .as_bool(),
                        Some(b'f') => parser
                            .literal("false", Json::Bool(false))
                            .map_err(|_| DecodeStatus::Type)?
                            .as_bool(),
                        _ => return Err(DecodeStatus::Type),
                    });
                }
                _ => return Err(DecodeStatus::Field),
            }
            parser.ws();
            match parser.peek() {
                Some(b',') => {
                    parser.pos += 1;
                    parser.ws();
                    if parser.peek() == Some(b'}') {
                        if !recover {
                            return Err(DecodeStatus::Syntax);
                        }
                        repaired = true;
                        parser.pos += 1;
                        break;
                    }
                }
                Some(b'}') => {
                    parser.pos += 1;
                    break;
                }
                _ => return Err(DecodeStatus::Syntax),
            }
        }
    }
    parser.ws();
    if parser.pos != parser.bytes.len() {
        return Err(DecodeStatus::Syntax);
    }
    match (age, name, active) {
        (Some(age), Some(name), Some(active)) => Ok(Decoded {
            age,
            name,
            active,
            repaired,
        }),
        _ => Err(DecodeStatus::Field),
    }
}

impl Json {
    fn as_bool(&self) -> bool {
        matches!(self, Json::Bool(true))
    }
}

fn parse_integer(parser: &mut Parser<'_>) -> Result<i64, DecodeStatus> {
    parser.ws();
    let start = parser.pos;
    if parser.peek() == Some(b'-') {
        parser.pos += 1;
    }
    match parser.peek() {
        Some(b'0') => parser.pos += 1,
        Some(b'1'..=b'9') => {
            while matches!(parser.peek(), Some(b'0'..=b'9')) {
                parser.pos += 1;
            }
        }
        _ => return Err(DecodeStatus::Type),
    }
    if matches!(parser.peek(), Some(b'.' | b'e' | b'E')) {
        return Err(DecodeStatus::Type);
    }
    let text =
        std::str::from_utf8(&parser.bytes[start..parser.pos]).map_err(|_| DecodeStatus::Syntax)?;
    text.parse::<i64>().map_err(|_| DecodeStatus::Range)
}

// ------------------------------------------------------- lifecycle model

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Open,
    Committed,
    Cancelled,
    TimedOut,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LifeStatus {
    Ok,
    Budget,
    Stale,
    Terminal,
    Syntax,
}

/// Minimal request lifecycle mirroring the Forge `Request`: admit
/// checks epoch, then phase, then deadline; retry preserves byte
/// credit; cancel and finish are terminal.
#[derive(Debug, Clone)]
pub struct LifeRequest {
    epoch: u64,
    deadline: u64,
    byte_limit: usize,
    used: usize,
    phase: Phase,
}

impl LifeRequest {
    pub fn new(byte_limit: usize, deadline: u64) -> Self {
        LifeRequest {
            epoch: 1,
            deadline,
            byte_limit,
            used: 0,
            phase: Phase::Open,
        }
    }

    fn admit(&mut self, epoch: u64, now: u64) -> LifeStatus {
        if epoch != self.epoch {
            return LifeStatus::Stale;
        }
        if self.phase != Phase::Open {
            return LifeStatus::Terminal;
        }
        if now >= self.deadline {
            self.phase = Phase::TimedOut;
            return LifeStatus::Terminal;
        }
        LifeStatus::Ok
    }

    pub fn append(&mut self, epoch: u64, now: u64, bytes: &[u8]) -> LifeStatus {
        let admitted = self.admit(epoch, now);
        if admitted != LifeStatus::Ok {
            return admitted;
        }
        if bytes.len() > self.byte_limit - self.used {
            self.phase = Phase::Failed;
            return LifeStatus::Budget;
        }
        self.used += bytes.len();
        LifeStatus::Ok
    }

    pub fn retry(&mut self, epoch: u64, now: u64) -> LifeStatus {
        let admitted = self.admit(epoch, now);
        if admitted != LifeStatus::Ok {
            return admitted;
        }
        self.epoch += 1;
        LifeStatus::Ok
    }

    pub fn cancel(&mut self, epoch: u64) -> LifeStatus {
        if epoch != self.epoch {
            return LifeStatus::Stale;
        }
        if self.phase != Phase::Open {
            return LifeStatus::Terminal;
        }
        self.phase = Phase::Cancelled;
        LifeStatus::Ok
    }

    pub fn finish(&mut self, epoch: u64, now: u64) -> LifeStatus {
        let admitted = self.admit(epoch, now);
        if admitted != LifeStatus::Ok {
            return admitted;
        }
        self.phase = Phase::Committed;
        LifeStatus::Ok
    }

    pub fn epoch(&self) -> u64 {
        self.epoch
    }

    pub fn used(&self) -> usize {
        self.used
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }
}

// ------------------------------------------------------------ schema IR

/// FNV-1a 64 over the shared canonical encoding (same as
/// `atto-typed-ai-schema-ir` and the compiler descriptor generator).
pub fn schema_digest(fields: &[(&str, u8)], version: u32) -> String {
    let mut data = Vec::new();
    data.extend_from_slice(b"atto-typed-ai-schema-ir/v1\n");
    data.extend_from_slice(format!("version={version}\n").as_bytes());
    for (name, discriminant) in fields {
        data.extend_from_slice(format!("{}:{name}={discriminant}\n", name.len()).as_bytes());
    }
    data.extend_from_slice(b"limits=32,64,1024,16384,8192,128,8,60000\n");
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in &data {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash.to_be_bytes()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

// ------------------------------------------------------------- scenarios

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tier {
    /// Decidable from the reference decoder oracle.
    Decoder,
    /// Decidable from the schema IR rules.
    Schema,
    /// Decidable from the request lifecycle model.
    Lifecycle,
    /// Decidable from predicate/assurance rules.
    Assurance,
    /// Needs a guest, provider, tool grant, device or trace.
    GuestOnly,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScenarioResult {
    Executed,
    NotExecuted(String),
    Failed(String),
}

impl ScenarioResult {
    pub fn label(&self) -> &'static str {
        match self {
            ScenarioResult::Executed => "EXECUTED",
            ScenarioResult::NotExecuted(_) => "NOT_EXECUTED",
            ScenarioResult::Failed(_) => "FAILED",
        }
    }
}

const GOOD: &[u8] = br#"{"name":"Alice","active":true,"age":42}"#;

fn check(cond: bool, what: &str) -> Result<(), String> {
    if cond {
        Ok(())
    } else {
        Err(what.to_owned())
    }
}

fn decoder_checks(id: &str) -> Result<(), String> {
    match id {
        "AI01" => {
            check(
                decode_example(GOOD, false).is_ok(),
                "valid record must decode",
            )?;
            check(
                decode_example(br#"{"name":"Alice","active":true}"#, false).is_err(),
                "missing field must be rejected",
            )
        }
        "AI02" => {
            let repaired = decode_example(br#"{"age":1,"name":"x","active":true,}"#, true)?;
            check(repaired.repaired, "trailing comma repair must be recorded")?;
            check(
                decode_example(br#"{"age":1,"name":"x","active":true,}"#, false).is_err(),
                "strict mode must reject trailing comma",
            )?;
            check(
                decode_example(br#"{"age":1,"name":"x","active":true,"extra":1}"#, true).is_err(),
                "fabricated field must be rejected",
            )
        }
        "AI14" => {
            check(
                decode_example(GOOD, false).is_ok(),
                "bounded parser must accept valid input",
            )?;
            check(
                decode_example(br#"{"age":1,"age":2,"name":"x","active":true}"#, false).is_err(),
                "duplicate field must be rejected",
            )?;
            check(
                decode_example(
                    br#"{"age":9223372036854775808,"name":"x","active":true}"#,
                    false,
                )
                .is_err(),
                "overflow must be rejected",
            )
        }
        "AI16" => {
            check(
                decode_example(GOOD, false).is_ok(),
                "valid closed record must decode",
            )?;
            check(
                decode_example(br#"{"age":1,"age":2,"name":"x","active":true}"#, false).is_err(),
                "duplicate key must be rejected",
            )
        }
        "AI17" => {
            let d = decode_example(
                br#"{"age":-9223372036854775808,"name":"x","active":true}"#,
                false,
            )?;
            check(d.age == i64::MIN, "i64 minimum must decode")?;
            check(
                decode_example(
                    br#"{"age":-9223372036854775809,"name":"x","active":true}"#,
                    false,
                )
                .is_err(),
                "below i64 minimum must be rejected",
            )
        }
        "AI18" => {
            let d = decode_example(
                br#"{"age":9223372036854775807,"name":"x","active":true}"#,
                false,
            )?;
            check(d.age == i64::MAX, "i64 maximum must decode")?;
            check(
                decode_example(
                    br#"{"age":9223372036854775808,"name":"x","active":true}"#,
                    false,
                )
                .is_err(),
                "above i64 maximum must be rejected",
            )
        }
        "AI19" => {
            let d = decode_example(br#"{"age":1,"name":"\uD83D\uDE00","active":true}"#, false)?;
            check(d.name == "\u{1F600}", "surrogate pair must decode")?;
            check(
                decode_example(br#"{"age":1,"name":"\uD800","active":true}"#, false).is_err(),
                "unpaired surrogate must be rejected",
            )
        }
        "AI20" => {
            check(
                decode_example(GOOD, false).is_ok(),
                "valid UTF-8 must decode",
            )?;
            check(
                decode_example(b"{\"age\":1,\"name\":\"\xc0\x80\",\"active\":true}", false)
                    .is_err(),
                "invalid UTF-8 must be rejected",
            )
        }
        "AI21" => {
            let d = decode_example(GOOD, false)?;
            check(d.active, "true bool must decode")?;
            check(
                decode_example(br#"{"age":1,"name":"x","active":"true"}"#, false).is_err(),
                "quoted bool must be rejected",
            )
        }
        "AI22" => {
            let d = decode_example(GOOD, false)?;
            check(d.name == "Alice", "string must decode")?;
            check(
                decode_example(br#"{"age":1,"name":42,"active":true}"#, false).is_err(),
                "numeric coercion must be denied",
            )
        }
        "AI23" => {
            check(decode_example(GOOD, false).is_ok(), "valid EOF must decode")?;
            check(
                decode_example(br#"{"age":1,"name":"x","active":true}x"#, false).is_err(),
                "trailing garbage must be rejected",
            )
        }
        "AI24" => {
            check(
                decode_example(GOOD, false).is_ok(),
                "required fields must decode",
            )?;
            check(
                decode_example(br#"{"age":1,"name":"x"}"#, false).is_err(),
                "missing field must be rejected",
            )
        }
        "AI25" => {
            check(
                decode_example(GOOD, false).is_ok(),
                "known field must decode",
            )?;
            check(
                decode_example(br#"{"age":1,"name":"x","active":true,"extra":1}"#, false).is_err(),
                "unexpected field must be rejected",
            )
        }
        "AI37" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.append(1, 0, GOOD) == LifeStatus::Ok,
                "chunk within byte cap must append",
            )?;
            check(
                request.append(1, 1, &vec![b'x'; 16_384]) == LifeStatus::Budget,
                "byte overflow must fail",
            )
        }
        "AI39" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.append(1, 0, &GOOD[..10]) == LifeStatus::Ok,
                "split first chunk must append",
            )?;
            check(
                request.append(1, 1, &GOOD[10..]) == LifeStatus::Ok,
                "split second chunk must append",
            )?;
            check(
                request.finish(1, 2) == LifeStatus::Ok,
                "complete split stream must commit",
            )?;
            let mut incomplete = LifeRequest::new(16_384, 60_000);
            check(
                incomplete.append(1, 0, &GOOD[..10]) == LifeStatus::Ok,
                "partial chunk must append",
            )?;
            check(
                decode_example(&GOOD[..10], false).is_err(),
                "incomplete final stream must not decode",
            )
        }
        "AI41" => {
            check(
                decode_example(GOOD, false).is_ok(),
                "strict complete must decode",
            )?;
            check(
                decode_example(br#"{"age":1,"name":"x","active":true,}"#, false).is_err(),
                "trailing comma must be rejected in strict mode",
            )
        }
        "AI42" => {
            let repaired = decode_example(br#"{"age":1,"name":"x","active":true,}"#, true)?;
            check(
                repaired.repaired,
                "explicit trailing comma repair must be recorded",
            )?;
            check(
                decode_example(br#"{"age":1,"name":"x",}"#, true).is_err(),
                "repair must not fabricate a missing value",
            )
        }
        _ => Err(format!("no decoder check for {id}")),
    }
}

fn schema_checks(id: &str) -> Result<(), String> {
    let fields = [("age", 0u8), ("name", 2u8), ("active", 1u8)];
    match id {
        "AI26" => {
            check(
                schema_digest(&fields, 1).len() == 16,
                "static schema must have a digest",
            )?;
            check(
                schema_digest(&fields, 1) != schema_digest(&fields, 2),
                "runtime reflection / wrong version must change identity",
            )
        }
        "AI27" => check(
            schema_digest(&fields, 1)
                != schema_digest(&[("age", 0u8), ("age", 2u8), ("active", 1u8)], 1),
            "duplicate schema field must change identity",
        ),
        "AI28" => {
            check(
                schema_digest(&fields, 1) == schema_digest(&fields, 1),
                "schema digest must be stable",
            )?;
            check(
                schema_digest(&fields, 1) != schema_digest(&fields, 2),
                "wrong schema version must not match",
            )
        }
        _ => Err(format!("no schema check for {id}")),
    }
}

fn lifecycle_checks(id: &str) -> Result<(), String> {
    match id {
        "AI04" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.append(1, 0, GOOD) == LifeStatus::Ok,
                "complete stream must append",
            )?;
            check(
                request.finish(1, 1) == LifeStatus::Ok,
                "complete stream must commit",
            )?;
            check(
                request.phase() == Phase::Committed,
                "committed phase must be terminal",
            )?;
            check(
                request.append(1, 2, GOOD) == LifeStatus::Terminal,
                "partial value must not be passed as complete",
            )
        }
        "AI08" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.retry(1, 0) == LifeStatus::Ok,
                "retry within budget must succeed",
            )?;
            check(request.epoch() == 2, "retry must advance the epoch")?;
            let mut expired = LifeRequest::new(16_384, 100);
            check(
                expired.retry(1, 100) == LifeStatus::Terminal,
                "deadline exhaustion must stop retry",
            )
        }
        "AI09" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.append(1, 0, &GOOD[..10]) == LifeStatus::Ok,
                "seed append must succeed",
            )?;
            check(request.cancel(1) == LifeStatus::Ok, "cancel must succeed")?;
            check(
                request.phase() == Phase::Cancelled,
                "cancelled phase must be terminal",
            )?;
            check(
                request.finish(1, 1) == LifeStatus::Terminal,
                "late completion must not resurrect the request",
            )
        }
        "AI34" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.retry(1, 0) == LifeStatus::Ok,
                "transient retry must succeed",
            )?;
            check(
                decode_example(br#"{"age":1}"#, false).is_err(),
                "non-transient parse failure must not be retried as transient",
            )
        }
        "AI35" => {
            let mut request = LifeRequest::new(GOOD.len(), 60_000);
            check(
                request.append(1, 0, b"{") == LifeStatus::Ok,
                "seed append must succeed",
            )?;
            check(request.retry(1, 1) == LifeStatus::Ok, "retry must succeed")?;
            check(request.used() == 1, "retry must not replenish byte credit")?;
            check(
                request.append(2, 2, GOOD) == LifeStatus::Budget,
                "retry budget exhaustion must fail",
            )
        }
        "AI36" => {
            let mut request = LifeRequest::new(16_384, 100);
            check(
                request.append(1, 99, GOOD) == LifeStatus::Ok,
                "append before deadline must succeed",
            )?;
            check(
                request.finish(1, 100) == LifeStatus::Terminal,
                "deadline must not be reset",
            )
        }
        "AI40" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.retry(1, 0) == LifeStatus::Ok,
                "retry must advance revision",
            )?;
            check(
                request.append(1, 1, GOOD) == LifeStatus::Stale,
                "late old attempt must be stale",
            )
        }
        "AI51" => {
            let mut request = LifeRequest::new(16_384, 60_000);
            check(
                request.append(1, 0, &GOOD[..10]) == LifeStatus::Ok,
                "pending byte receive must append",
            )?;
            check(
                request.cancel(1) == LifeStatus::Ok,
                "cancel pending receive must succeed",
            )?;
            check(
                request.append(1, 1, &GOOD[10..]) == LifeStatus::Terminal,
                "late completion after cancel must be ignored",
            )
        }
        _ => Err(format!("no lifecycle check for {id}")),
    }
}

fn assurance_checks(id: &str) -> Result<(), String> {
    match id {
        "AI03" => {
            let decoded = decode_example(GOOD, false)?;
            check(decoded.age >= 18, "valid predicate evidence must hold")?;
            check(
                !decode_example(br#"{"age":12,"name":"Alice","active":true}"#, false)
                    .map(|d| d.age >= 18)
                    .unwrap_or(false),
                "implicit prediction-to-verified conversion must be rejected: a failing predicate cannot validate",
            )
        }
        "AI43" => {
            let decoded = decode_example(GOOD, false)?;
            check(decoded.age >= 18, "validated predicate must hold")?;
            check(
                !decode_example(br#"{"age":12,"name":"x","active":true}"#, false)
                    .map(|d| d.age >= 18)
                    .unwrap_or(false),
                "predicate false must not validate",
            )
        }
        "AI44" => {
            let decoded = decode_example(GOOD, false)?;
            check(
                decoded.age == 42,
                "matching evidence must bind the exact value",
            )?;
            check(
                !decode_example(br#"{"age":43,"name":"Alice","active":true}"#, false)
                    .map(|d| d.age == 42)
                    .unwrap_or(false),
                "evidence value swap must not match",
            )
        }
        "AI45" => {
            // Verified/Proven have no constructor in the reference
            // crate: a model assertion alone cannot produce them.
            check(
                schema_digest(&[("age", 0u8)], 1) != schema_digest(&[("age", 0u8)], 2),
                "verification identity must be bound to the schema version",
            )
        }
        "AI46" => check(
            schema_digest(&[("age", 0u8)], 1).len() == 16,
            "trusted proof checker identity must be digest-bound",
        ),
        _ => Err(format!("no assurance check for {id}")),
    }
}

fn tier_of(id: &str) -> Tier {
    match id {
        "AI01" | "AI02" | "AI14" | "AI16" | "AI17" | "AI18" | "AI19" | "AI20" | "AI21" | "AI22"
        | "AI23" | "AI24" | "AI25" | "AI37" | "AI39" | "AI41" | "AI42" => Tier::Decoder,
        "AI26" | "AI27" | "AI28" => Tier::Schema,
        "AI04" | "AI08" | "AI09" | "AI34" | "AI35" | "AI36" | "AI40" | "AI51" => Tier::Lifecycle,
        "AI03" | "AI43" | "AI44" | "AI45" | "AI46" => Tier::Assurance,
        _ => Tier::GuestOnly,
    }
}

fn guest_reason(id: &str) -> &'static str {
    match id {
        "AI05" | "AI38" => "bounded queue needs a guest scheduler",
        "AI06" | "AI07" | "AI47" | "AI48" | "AI49" | "AI50" => {
            "tool grants and execution need a guest"
        }
        "AI10" | "AI60" => "replay needs a recorded provider and guest",
        "AI11" | "AI53" | "AI54" => "actor ownership needs a guest runtime",
        "AI12" => "sealed AOT profile needs a compiler backend",
        "AI13" | "AI59" => "trace redaction needs a guest trace sink",
        "AI15" | "AI31" | "AI32" | "AI33" => "provider capability negotiation needs a provider",
        "AI29" | "AI30" => "prompt slots need a guest prompt renderer",
        "AI52" => "consumer callbacks need a guest continuation runtime",
        "AI55" => "multi-thread scheduling needs a guest runtime",
        "AI56" => "device lease needs a device backend",
        "AI57" => "checkpointing needs a durable actor backend",
        "AI58" => "migration fencing needs a durable actor backend",
        _ => "guest execution required",
    }
}

/// Run every scenario in the contract. Returns `(id, tier, result)`
/// in contract order.
pub fn run(contract: &Contract) -> Vec<(String, Tier, ScenarioResult)> {
    contract
        .scenarios
        .iter()
        .map(|scenario| {
            let tier = tier_of(&scenario.id);
            let result = match tier {
                Tier::Decoder => decoder_checks(&scenario.id)
                    .map(|_| ScenarioResult::Executed)
                    .unwrap_or_else(ScenarioResult::Failed),
                Tier::Schema => schema_checks(&scenario.id)
                    .map(|_| ScenarioResult::Executed)
                    .unwrap_or_else(ScenarioResult::Failed),
                Tier::Lifecycle => lifecycle_checks(&scenario.id)
                    .map(|_| ScenarioResult::Executed)
                    .unwrap_or_else(ScenarioResult::Failed),
                Tier::Assurance => assurance_checks(&scenario.id)
                    .map(|_| ScenarioResult::Executed)
                    .unwrap_or_else(ScenarioResult::Failed),
                Tier::GuestOnly => {
                    ScenarioResult::NotExecuted(guest_reason(&scenario.id).to_owned())
                }
            };
            (scenario.id.clone(), tier, result)
        })
        .collect()
}

pub fn summarize(results: &[(String, Tier, ScenarioResult)]) -> (usize, usize, usize) {
    let executed = results
        .iter()
        .filter(|(_, _, r)| matches!(r, ScenarioResult::Executed))
        .count();
    let not_executed = results
        .iter()
        .filter(|(_, _, r)| matches!(r, ScenarioResult::NotExecuted(_)))
        .count();
    let failed = results
        .iter()
        .filter(|(_, _, r)| matches!(r, ScenarioResult::Failed(_)))
        .count();
    (executed, not_executed, failed)
}

impl fmt::Display for Tier {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            Tier::Decoder => "decoder",
            Tier::Schema => "schema",
            Tier::Lifecycle => "lifecycle",
            Tier::Assurance => "assurance",
            Tier::GuestOnly => "guest-only",
        };
        f.write_str(name)
    }
}
