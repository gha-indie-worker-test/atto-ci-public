"use strict";
// AttoLang team slideshow: navigation plus a tiny offline syntax highlighter.
// Local only: no network access, no eval, no innerHTML.

const ATTO_KEYWORDS = new Set(("define actor class struct inverted interface trait module namespace as end state receive " +
  "let val mut const pub private static spawn return match on do over if ifnot unless else elif while for in loop " +
  "gpu cpu async await suspends self super fnc fn mtd type guard defer recover requires ensures invariant " +
  "throws raises panics try catch select supervisor deploy migrate from to with where implements extends " +
  "true false void critical-read critical-write").split(" "));
const ATTO_TYPES = new Set("int i32 i64 u8 u32 u64 f32 f64 bool string bytes".split(" "));

function token(cls, text) {
  const s = document.createElement("span");
  s.className = cls;
  s.textContent = text;
  return s;
}

function highlightAtto(text) {
  const out = [];
  const re = /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*")|(\b\d[\d_]*(?:\.\d+)?\b)|(#[a-z_][a-z0-9_]*)|([A-Za-z_][A-Za-z0-9_]*(?:-(?:read|write))?!{0,2})|(\|>|->|<-|::|=>|\^)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
    const [all, com, str, num, sym, word, op] = m;
    if (com) out.push(token(com.includes("✗") ? "tk-com tk-err" : "tk-com", com));
    else if (str) out.push(token("tk-str", str));
    else if (num) out.push(token("tk-num", num));
    else if (sym) out.push(token("tk-sym", sym));
    else if (word) {
      const next = text.charAt(m.index + all.length);
      if (word.endsWith("!") || ATTO_KEYWORDS.has(word)) out.push(token("tk-kw", word));
      else if (ATTO_TYPES.has(word) || /^[A-Z]/.test(word)) out.push(token("tk-ty", word));
      else if (next === "(") out.push(token("tk-fn", word));
      else out.push(document.createTextNode(word));
    } else if (op) out.push(token("tk-op", op));
    last = m.index + all.length;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}

function highlightShell(text) {
  const out = [];
  text.split("\n").forEach((line, i) => {
    if (i) out.push(document.createTextNode("\n"));
    let m;
    if ((m = line.match(/^(\$ )(\S+)(.*)$/))) {
      out.push(token("tk-prompt", m[1]), token("tk-cmd", m[2]), token("tk-cmd", m[3]));
    } else if ((m = line.match(/^(\s*)(✓)(\s+)(\S+)(.*)$/))) {
      out.push(document.createTextNode(m[1]), token("tk-ok", m[2]), document.createTextNode(m[3]),
        token("tk-step", m[4]), document.createTextNode(m[5]));
    } else if (/^\s*#/.test(line)) {
      out.push(token("tk-com", line));
    } else {
      out.push(document.createTextNode(line));
    }
  });
  return out;
}

function highlightAll() {
  document.querySelectorAll("pre.code[data-lang] > code, td code, code.hl").forEach(el => {
    const pre = el.closest("pre[data-lang]");
    const lang = pre ? pre.dataset.lang : "atto";
    const nodes = lang === "shell" ? highlightShell(el.textContent) : highlightAtto(el.textContent);
    el.replaceChildren(...nodes);
  });
}

const slides = [...document.querySelectorAll("main section")];
const prev = document.getElementById("prev");
const next = document.getElementById("next");
const count = document.getElementById("count");
const progress = document.getElementById("progress");
const full = document.getElementById("full");
let current = 0;

function show(i, focus = false) {
  current = Math.max(0, Math.min(slides.length - 1, i));
  slides.forEach((s, j) => { s.hidden = j !== current; });
  prev.disabled = current === 0;
  next.disabled = current === slides.length - 1;
  count.textContent = (current + 1) + " / " + slides.length;
  progress.max = slides.length;
  progress.value = current + 1;
  history.replaceState(null, "", "#slide-" + (current + 1));
  window.scrollTo(0, 0);
  if (focus) slides[current].querySelector("h1").focus();
}

function fromHash() {
  const m = location.hash.match(/^#slide-(\d+)$/);
  show(m ? Number(m[1]) - 1 : 0);
}

prev.addEventListener("click", () => show(current - 1, true));
next.addEventListener("click", () => show(current + 1, true));
window.addEventListener("hashchange", fromHash);
document.addEventListener("keydown", e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest("a,button,input,textarea,select")) return;
  const keys = { ArrowRight: current + 1, ArrowLeft: current - 1, PageDown: current + 1, PageUp: current - 1, Home: 0, End: slides.length - 1, " ": current + 1 };
  if (Object.hasOwn(keys, e.key)) { e.preventDefault(); show(keys[e.key], true); }
});
full.hidden = !document.fullscreenEnabled;
full.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { full.textContent = "Fullscreen unavailable"; }
});
document.addEventListener("fullscreenchange", () => {
  full.textContent = document.fullscreenElement ? "Exit fullscreen" : "Fullscreen";
});
highlightAll();
fromHash();
