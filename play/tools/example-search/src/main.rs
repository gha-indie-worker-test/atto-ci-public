//! Builds the committed search data for the Play example picker.
//!
//!   cargo run --release -- index <play directory>
//!   cargo run --release -- words <play directory> <model directory>
//!
//! `index` reads the picker, the example comments and `search/words.bin`, and
//! writes three vectors per example (name, purpose, comments) to
//! `search/examples.json`. Run it after any
//! change to an example's title or comments.
//!
//! `words` trims minishlab/potion-base-2M (MIT) to common English word pieces
//! and writes `search/words.bin`. It is only needed to change the word table.
//!
//! `src/example-search.js` embeds queries with the same steps in the same
//! order, so both sides produce identical vectors.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::{env, error::Error, fs, path::Path};

type Res<T> = Result<T, Box<dyn Error>>;

const MODEL_SHA256: &str = "f95ffde02ad06f63ae38eb9d400038cd5ccaf8411ec3cb650c6025113f96cbb8";
/// The tokenizer lists ordinary words roughly by frequency.
const COMMON_IDS: u64 = 10_000;
const MAX_WORD: usize = 40;
const STOP: &str = "a an and are as at be by for from how i in into is it its my of on one or so that the then this to use uses using when which with you your";

fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_owned)
        .collect()
}

struct Table {
    dims: usize,
    ids: HashMap<String, usize>,
    scales: Vec<f32>,
    rows: Vec<i8>,
}

impl Table {
    /// Longest-match word pieces, as in the source tokenizer.
    fn pieces(&self, word: &str) -> Vec<usize> {
        let (mut out, mut start) = (Vec::new(), 0);
        if word.len() > MAX_WORD { return out; }
        while start < word.len() {
            let found = (start + 1..=word.len()).rev().find_map(|end| {
                let piece = &word[start..end];
                let key = if start == 0 { piece.to_owned() } else { format!("##{piece}") };
                self.ids.get(&key).map(|id| (*id, end))
            });
            let Some((id, end)) = found else { return Vec::new() };
            out.push(id);
            start = end;
        }
        out
    }

    fn embed(&self, text: &str) -> Vec<i8> {
        let stop: Vec<&str> = STOP.split(' ').collect();
        let mut sum = vec![0f64; self.dims];
        for word in words(text).iter().filter(|w| !stop.contains(&w.as_str())) {
            for id in self.pieces(word) {
                let scale = f64::from(self.scales[id]);
                for (i, total) in sum.iter_mut().enumerate() {
                    *total += scale * f64::from(self.rows[id * self.dims + i]);
                }
            }
        }
        let norm = sum.iter().map(|x| x * x).fold(0f64, |a, b| a + b).sqrt();
        sum.iter().map(|x| if norm == 0.0 { 0 } else { (x / norm * 127.0 + 0.5).floor() as i8 }).collect()
    }

    fn read(path: &Path) -> Res<Self> {
        let bytes = fs::read(path)?;
        let u32_at = |i: usize| -> Res<usize> { Ok(u32::from_le_bytes(bytes[i..i + 4].try_into()?) as usize) };
        if bytes.get(..4) != Some(b"ATW1") { return Err("words.bin has an unknown format".into()); }
        let (count, dims, text) = (u32_at(4)?, u32_at(8)?, u32_at(12)?);
        let scales_at = 16 + text;
        let rows_at = scales_at + 4 * count;
        if bytes.len() != rows_at + count * dims { return Err("words.bin has the wrong length".into()); }
        let ids = std::str::from_utf8(&bytes[16..scales_at])?.split('\n').enumerate().map(|(i, w)| (w.to_owned(), i)).collect();
        let scales = bytes[scales_at..rows_at].chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
        Ok(Self { dims, ids, scales, rows: bytes[rows_at..].iter().map(|b| *b as i8).collect() })
    }
}

fn unescape(text: &str) -> String {
    text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&amp;", "&")
}

fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    tag.split_once(&format!("{name}=\"")).and_then(|(_, rest)| rest.split_once('"')).map(|(value, _)| value)
}

/// (id, title, group) for every option of the example picker, in page order.
fn options(html: &str) -> Res<Vec<(String, String, String)>> {
    let picker = html.split_once("<select id=\"example\">").and_then(|(_, r)| r.split_once("</select>")).ok_or("example picker not found")?.0;
    let (mut out, mut group) = (Vec::new(), String::new());
    for part in picker.split('<').skip(1) {
        let Some((tag, text)) = part.split_once('>') else { continue };
        if tag.starts_with("optgroup") {
            group = unescape(attribute(tag, "label").unwrap_or_default());
        } else if tag.starts_with("option") {
            if let Some(id) = attribute(tag, "value") {
                out.push((id.to_owned(), unescape(text.trim()), group.clone()));
            }
        }
    }
    Ok(out)
}

fn comments(source: &str) -> Vec<&str> {
    source.lines().map(str::trim).filter(|line| line.starts_with("//")).collect()
}

/// Comment prose without the exercise line, file banner or inline code.
fn prose(source: &str) -> String {
    comments(source).iter()
        .map(|line| line.trim_start_matches('/').trim())
        .filter(|line| !line.starts_with("Expect") && !line.starts_with("DESIGN PATTERN"))
        .take(6)
        .map(|line| line.split('`').step_by(2).collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join(" ")
}

fn index(play: &Path) -> Res<()> {
    let table = Table::read(&play.join("search/words.bin"))?;
    let use_when: Map<String, Value> = serde_json::from_slice(&fs::read(play.join("search/use-when.json"))?)?;
    let options = options(&fs::read_to_string(play.join("index.html"))?)?;
    for id in use_when.keys() {
        if !options.iter().any(|o| &o.0 == id) { return Err(format!("use-when.json names a missing example: {id}").into()); }
    }
    let mut lines = Vec::new();
    for (id, title, group) in &options {
        let path = play.join("examples").join(format!("{id}.atto"));
        if !path.exists() { continue; }
        let source = fs::read_to_string(&path)?;
        let when = use_when.get(id).and_then(Value::as_str).unwrap_or_default();
        let name = id.rsplit('/').next().unwrap_or(id).replace('-', " ");
        let prose = prose(&source);
        // Separate vectors keep a short, precise purpose from being averaged
        // away by longer comments.
        let name = format!("{title} {name}");
        let vectors: Vec<u8> = [name.as_str(), when, &prose].iter().flat_map(|part| table.embed(part)).map(|x| x as u8).collect();
        lines.push(serde_json::to_string(&json!({
            "id": id, "title": title, "group": group, "name": name, "when": when, "text": prose,
            "comments": format!("{:x}", Sha256::digest(comments(&source).join("\n"))),
            "vectors": STANDARD.encode(vectors),
        }))?);
    }
    let head = serde_json::to_string(&json!({
        "model": "minishlab/potion-base-2M", "license": "MIT", "dims": table.dims,
        "words": format!("{:x}", Sha256::digest(fs::read(play.join("search/words.bin"))?)), "stop": STOP,
    }))?;
    let body = format!("{},\"examples\":[\n{}\n]}}\n", head.trim_end_matches('}'), lines.join(",\n"));
    fs::write(play.join("search/examples.json"), body)?;
    println!("indexed {} examples", lines.len());
    Ok(())
}

fn word_table(play: &Path, model: &Path) -> Res<()> {
    let weights = fs::read(model.join("model.safetensors"))?;
    let actual = format!("{:x}", Sha256::digest(&weights));
    if actual != MODEL_SHA256 { return Err(format!("unexpected model digest {actual}").into()); }
    let header_len = u64::from_le_bytes(weights[..8].try_into()?) as usize;
    let header: Value = serde_json::from_slice(&weights[8..8 + header_len])?;
    let dims = header["embeddings"]["shape"][1].as_u64().ok_or("missing model shape")? as usize;
    let data = &weights[8 + header_len..];
    let tokenizer: Value = serde_json::from_slice(&fs::read(model.join("tokenizer.json"))?)?;
    let kept: BTreeMap<u64, &str> = tokenizer["model"]["vocab"].as_object().ok_or("missing vocabulary")?.iter()
        .filter_map(|(word, id)| {
            let id = id.as_u64()?;
            let body = word.strip_prefix("##").unwrap_or(word);
            let plain = !body.is_empty() && body.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
            (plain && (id < COMMON_IDS || body.len() == 1)).then_some((id, word.as_str()))
        })
        .collect();
    let text = kept.values().copied().collect::<Vec<_>>().join("\n");
    let mut out = b"ATW1".to_vec();
    for n in [kept.len(), dims, text.len()] { out.extend(u32::try_from(n)?.to_le_bytes()); }
    out.extend(text.as_bytes());
    let row = |id: u64| data[id as usize * dims * 4..][..dims * 4].chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let scale = |id: u64| row(id).fold(0f32, |m, x| m.max(x.abs())) / 127.0;
    for id in kept.keys() { out.extend(scale(*id).to_le_bytes()); }
    for id in kept.keys() {
        let s = scale(*id);
        out.extend(row(*id).map(|x| if s == 0.0 { 0 } else { (x / s).round() as i8 as u8 }));
    }
    println!("kept {} word pieces, {} bytes", kept.len(), out.len());
    fs::write(play.join("search/words.bin"), out)?;
    Ok(())
}

fn main() -> Res<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["index", play] => index(Path::new(play)),
        ["words", play, model] => word_table(Path::new(play), Path::new(model)),
        _ => Err("usage: index <play directory> | words <play directory> <model directory>".into()),
    }
}
