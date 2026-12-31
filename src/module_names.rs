//! Dotted module names (atto-spec import-selectors-v1, sections 2 and 4).
//!
//! `define module foo.bar.baz as ... end` declares one flat logical name. It
//! is not nested in `foo.bar`, and no prefix has to exist. Every declared or
//! imported dotted path becomes one identifier token, both in its header and
//! where it qualifies a member. A file without one keeps its exact tokens.
use std::collections::{BTreeMap, BTreeSet};

use crate::diag::{Diagnostic, Pos};
use crate::lexer::{Tok, Token};

type R<T> = Result<T, Diagnostic>;
pub(crate) const MAX_COMPONENTS: usize = 8;

fn word<'a>(tokens: &'a [Token], at: usize) -> Option<&'a str> {
    match tokens.get(at).map(|t| &t.tok) {
        Some(Tok::Ident(name)) => Some(name),
        _ => None,
    }
}
fn dot(tokens: &[Token], at: usize) -> bool {
    tokens.get(at).map(|t| &t.tok) == Some(&Tok::Dot)
}

/// Number of dot-joined identifiers at `at`; zero when there is none.
fn components(tokens: &[Token], at: usize) -> usize {
    if word(tokens, at).is_none() {
        return 0;
    }
    let mut count = 1;
    while dot(tokens, at + 2 * count - 1) && word(tokens, at + 2 * count).is_some() {
        count += 1;
    }
    count
}
fn path(tokens: &[Token], at: usize, count: usize) -> String {
    (0..count).filter_map(|i| word(tokens, at + 2 * i)).collect::<Vec<_>>().join(".")
}

/// Reads a whole module name and returns it with the index after it.
pub(crate) fn header_name(tokens: &[Token], at: usize) -> R<(String, usize)> {
    let count = components(tokens, at);
    if count > MAX_COMPONENTS {
        return Err(Diagnostic::new(tokens[at].pos, "E_SOURCE_LIMIT", "module name exceeds eight components"));
    }
    Ok((path(tokens, at, count), at + (2 * count).saturating_sub(1)))
}

/// The longest known path at `at` that qualifies a member, with its component
/// count. A name after a dot is a member, never the start of a module path.
pub(crate) fn qualifier(tokens: &[Token], at: usize, known: impl Fn(&str) -> bool) -> Option<(String, usize)> {
    if at > 0 && dot(tokens, at - 1) {
        return None;
    }
    (1..=components(tokens, at).min(MAX_COMPONENTS)).rev()
        .filter(|count| dot(tokens, at + 2 * count - 1))
        .map(|count| (path(tokens, at, count), count))
        .find(|(name, _)| known(name))
}

/// Joins the module names of one file. `imported` holds the names its import
/// lines bind, because those lines are not part of `tokens`.
pub(crate) fn join<'a>(tokens: Vec<Token>, imported: impl IntoIterator<Item = &'a str>) -> R<Vec<Token>> {
    let mut known: BTreeSet<String> = imported.into_iter().map(str::to_owned).collect();
    let mut heads = BTreeMap::new();
    for at in 0..tokens.len() {
        let declared = word(&tokens, at) == Some("define")
            || at > 0 && word(&tokens, at) == Some("pub") && word(&tokens, at - 1) == Some("define");
        if !declared || word(&tokens, at + 1) != Some("module") || word(&tokens, at + 2).is_none() {
            continue;
        }
        let (name, end) = header_name(&tokens, at + 2)?;
        heads.insert(at + 2, end);
        known.insert(name);
    }
    if !known.iter().any(|name| name.contains('.')) {
        return Ok(tokens);
    }
    let mut joined = Vec::with_capacity(tokens.len());
    let mut scope = Scope::default();
    let mut at = 0;
    while at < tokens.len() {
        let token = &tokens[at];
        let Some(name) = word(&tokens, at) else {
            joined.push(token.clone());
            at += 1;
            continue;
        };
        if matches!(name, "define" | "class")
            || matches!(name, "fnc" | "routine" | "mtd") && word(&tokens, at + 1).is_some()
        {
            scope.finish()?;
        }
        let end = if let Some(end) = heads.get(&at) {
            *end
        } else if let Some((found, count)) = qualifier(&tokens, at, |name| known.contains(name)) {
            if count > 1 {
                scope.used.push((name.to_owned(), token.pos));
            }
            debug_assert!(known.contains(&found));
            at + 2 * count - 1
        } else {
            if (at == 0 || !dot(&tokens, at - 1)) && !known.contains(name) {
                scope.names.insert(name.to_owned());
            }
            at + 1
        };
        let count = (end - at + 1) / 2;
        joined.push(Token { tok: Tok::Ident(path(&tokens, at, count)), pos: token.pos });
        at = end;
    }
    scope.finish()?;
    Ok(joined)
}

/// A local, parameter or field named like the first component of a used path
/// could also own the path. Neither reading may win silently. A function that
/// does not use the path keeps the name free.
#[derive(Default)]
struct Scope {
    used: Vec<(String, Pos)>,
    names: BTreeSet<String>,
}
impl Scope {
    fn finish(&mut self) -> R<()> {
        for (root, pos) in self.used.drain(..) {
            if self.names.contains(&root) {
                return Err(Diagnostic::new(pos, "E_MODULE_PATH_AMBIGUOUS", format!(
                    "'{root}' starts a dotted module name and is also a name in this scope; \
                     rename it or import the module with 'as'")));
            }
        }
        self.names.clear();
        Ok(())
    }
}
