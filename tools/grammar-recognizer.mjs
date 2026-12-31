// Runs grammar/grammar.ebnf: decides whether a source fragment can be derived
// from a production. Used by tests/grammar-acceptance.test.mjs, so that the
// grammar is checked against examples in the spec and not only for
// well-formedness. This is NOT an AttoLang parser and no backend uses it.
//
// Limits: a string is one token, so an interpolation inside it is not checked.
// Comments are skipped.
import {readFileSync} from "node:fs";

const EBNF_TOKEN = /\s+|"(?:\\"|[^"])*"|'[^']*'|\?[^?]*\?|\.\.|[A-Za-z_]\w*|[=|;(){}[\],]/y;

export function parseEbnf(text) {
  const source = text.replace(/\(\*[\s\S]*?\*\)/g, " ");
  const tokens = [];
  for (let at = 0; at < source.length; at = EBNF_TOKEN.lastIndex) {
    EBNF_TOKEN.lastIndex = at;
    const m = EBNF_TOKEN.exec(source);
    if (!m) throw new Error(`cannot read the grammar at: ${source.slice(at, at + 60)}`);
    if (m[0].trim()) tokens.push(m[0]);
  }
  let i = 0;
  const expect = (t) => {
    if (tokens[i] !== t) throw new Error(`expected ${t}, found ${tokens[i]} near ${tokens.slice(i - 5, i + 5).join(" ")}`);
    i++;
  };
  const alternatives = () => {
    const out = [sequence()];
    while (tokens[i] === "|") { i++; out.push(sequence()); }
    return {kind: "alt", items: out};
  };
  const sequence = () => {
    const items = [];
    while (!["|", ";", ")", "]", "}", undefined].includes(tokens[i])) {
      const t = tokens[i++];
      const close = {"(": ")", "[": "]", "{": "}"}[t];
      if (close) {
        const inner = alternatives();
        expect(close);
        items.push({kind: {"(": "alt", "[": "opt", "{": "rep"}[t], items: inner.items});
      } else if (/^["']/.test(t)) items.push({kind: "term", text: t.slice(1, -1).replaceAll('\\"', '"')});
      else if (t[0] === "?" || t === "..") items.push({kind: "special", text: t});
      else items.push({kind: "ref", name: t});
    }
    return {kind: "seq", items};
  };
  const productions = new Map();
  while (i < tokens.length) {
    const name = tokens[i++];
    expect("=");
    if (productions.has(name)) throw new Error(`duplicate production ${name}`);
    productions.set(name, alternatives());
    expect(";");
  }
  return productions;
}

const collect = (node, kind, out = []) => {
  if (node.kind === kind) out.push(node);
  for (const child of node.items ?? []) collect(child, kind, out);
  return out;
};

// Productions matched by one source token instead of by their definition.
const LEXICAL = {
  identifier: (t, g) => t.kind === "word" && !g.reserved.has(t.text),
  member_name: (t, g) => t.kind === "word" && !g.reserved.has(t.text) && !g.virtual.has(t.text),
  integer_literal: (t) => t.kind === "int",
  float_literal: (t) => t.kind === "float",
  duration_literal: (t) => t.kind === "duration",
  string_literal: (t) => t.kind === "string",
  template_fence: (t) => t.kind === "fence",
  symbol_literal: (t) => t.kind === "symbol",
  semicolon: (t) => t.text === "\u003b" && t.kind === "punct",
};

export class Grammar {
  constructor(text) {
    this.productions = parseEbnf(text);
    for (const [name, body] of this.productions) {
      for (const {name: ref} of collect(body, "ref")) {
        if (!this.productions.has(ref)) throw new Error(`${name}: undefined nonterminal ${ref}`);
      }
    }
    const words = (name) => collect(this.productions.get(name), "term").map((t) => t.text);
    this.reserved = new Set(words("keyword"));
    this.virtual = new Set([...words("virtual_name"), "ref", "do", "call"]);
    const terminals = new Set([...this.productions.values()].flatMap((p) => collect(p, "term").map((t) => t.text)));
    const longest = (list) => list.sort((a, b) => b.length - a.length);
    this.compoundWords = longest([...terminals].filter((t) => /^[A-Za-z_]/.test(t) && /\W/.test(t)));
    // Operators such as `>>` are read as single `>` tokens, each marked when it
    // touches the one before, so that `Array<Array<int>>` closes twice.
    this.punctuation = longest([...terminals, ";"].filter((t) => /^[^\w\s"]/.test(t) && !/^>>/.test(t)));
    this.rules = new Map();
    this.helpers = 0;
    for (const [name, body] of this.productions) this.rules.set(name, this.#flatten(body));
    this.nullable = new Set();
    for (let size = -1; size !== this.nullable.size;) {
      size = this.nullable.size;
      for (const [name, alts] of this.rules) {
        if (alts.some((alt) => alt.every((s) => s.ref && this.nullable.has(s.ref)))) this.nullable.add(name);
      }
    }
  }

  static load(url = new URL("../grammar/grammar.ebnf", import.meta.url)) {
    return new Grammar(readFileSync(url, "utf8"));
  }

  #flatten(node) {
    return node.items.map((seq) => seq.items.flatMap((item) => {
      if (item.kind === "term" && /^>>/.test(item.text)) {
        return item.text.match(/>=|>/g).map((text, i) => ({text, glued: i > 0}));
      }
      if (item.kind === "term") return {text: item.text};
      if (item.kind === "special") return {never: true};
      if (item.kind === "ref") return {ref: item.name};
      const name = `#${++this.helpers}`;
      const alts = this.#flatten(item);
      if (item.kind === "rep") this.rules.set(name, [[], ...alts.map((alt) => [{ref: name}, ...alt])]);
      else this.rules.set(name, item.kind === "opt" ? [[], ...alts] : alts);
      return {ref: name};
    }));
  }

  tokenize(source) {
    const tokens = [];
    const simple = [
      ["skip", /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/y],
      ["fence", /\|'[\s\S]*?'\|/y],
      ["string", /"[^"\n]*"|'[^'\n]*'/y],
      ["symbol", /#(?:"[^"\n]*"|[A-Za-z_]\w*)/y],
      ["duration", /\d+(?:ns|us|ms|s|m|h)\b/y],
      ["float", /\d+\.\d+(?:[eE][+-]?\d+)?\b/y],
      ["int", /\d+(?:_\d+)*(?!\w)/y],
      ["word", /[\p{L}_][\p{L}\w]*/uy],
    ];
    for (let at = 0; at < source.length;) {
      let kind, text;
      for (const [k, re] of simple) {
        re.lastIndex = at;
        const m = re.exec(source);
        if (m) { kind = k; text = m[0]; break; }
      }
      if (kind === "word") {
        // `take! x` is one word; `take != x` and `takes` are not.
        const compound = this.compoundWords.find((w) => w.length > text.length && source.startsWith(w, at)
          && w.startsWith(text) && !(w.endsWith("!") && source[at + w.length] === "="));
        if (compound) { text = compound; kind = "punct"; } // never an identifier
      } else if (!kind) {
        kind = "punct";
        text = this.punctuation.find((p) => source.startsWith(p, at));
        if (!text) return {tokens, error: `cannot lex at: ${source.slice(at, at + 20)}`};
      }
      if (kind !== "skip") tokens.push({kind, text, glued: at > 0 && source[at - 1] === ">"});
      at += text.length;
    }
    // Grammar note on contextual_keyword: `set` before a name, `++` or `--`
    // always starts a set_expr.
    tokens.forEach((t, i) => {
      const next = tokens[i + 1];
      t.commits = t.text === "set" && tokens[i - 1]?.text !== "."
        && (next?.kind === "word" || next?.text === "++" || next?.text === "--");
    });
    return {tokens};
  }

  // Earley recognition; handles the grammar's left recursion and ambiguity.
  accepts(start, source) {
    return this.recognize(start, source).accepted;
  }

  // `reached` is the number of tokens that some derivation can still match.
  recognize(start, source) {
    if (!this.productions.has(start)) throw new Error(`unknown production ${start}`);
    const {tokens, error} = this.tokenize(source);
    if (error) return {accepted: false, reached: tokens.length, tokens, error};
    const matches = (symbol, token) => {
      if (symbol.text !== undefined) return ["word", "punct"].includes(token.kind) && token.text === symbol.text
        && (!symbol.glued || token.glued);
      return !token.commits && LEXICAL[symbol.ref](token, this);
    };
    const columns = [];
    const column = () => ({items: [], seen: new Set(), waiting: new Map()});
    const add = (col, name, alt, dot, from) => {
      const rule = this.rules.get(name)[alt];
      const key = `${name}/${alt}/${dot}/${from}`;
      if (col.seen.has(key)) return;
      col.seen.add(key);
      col.items.push({name, alt, dot, from, rule});
    };
    const predict = (col, name, at) => this.rules.get(name).forEach((_, alt) => add(col, name, alt, 0, at));
    columns.push(column());
    predict(columns[0], start, 0);
    for (let at = 0; at <= tokens.length; at++) {
      const col = columns[at];
      const next = column();
      for (let k = 0; k < col.items.length; k++) {
        const item = col.items[k];
        const symbol = item.rule[item.dot];
        if (!symbol) {
          for (const w of columns[item.from].waiting.get(item.name) ?? []) add(col, w.name, w.alt, w.dot + 1, w.from);
        } else if (symbol.never) {
          continue;
        } else if (symbol.ref && !(symbol.ref in LEXICAL)) {
          if (!col.waiting.has(symbol.ref)) { col.waiting.set(symbol.ref, []); predict(col, symbol.ref, at); }
          col.waiting.get(symbol.ref).push(item);
          if (this.nullable.has(symbol.ref)) add(col, item.name, item.alt, item.dot + 1, item.from);
        } else if (at < tokens.length && matches(symbol, tokens[at])) {
          add(next, item.name, item.alt, item.dot + 1, item.from);
        }
      }
      if (at === tokens.length) {
        const accepted = col.items.some((x) => x.name === start && x.from === 0 && x.dot === x.rule.length);
        return {accepted, reached: at, tokens};
      }
      if (next.items.length === 0) return {accepted: false, reached: at, tokens};
      columns.push(next);
    }
  }
}
