"use strict";
// AttoLang team slideshow: navigation plus a tiny offline syntax highlighter.
// Local only: no network access, no eval, no innerHTML.

const ATTO_KEYWORDS = new Set(("define actor class struct inverted interface trait module namespace as end state receive " +
  "let val mut const pub private static spawn return match on do over if ifnot unless else elif while for in loop " +
  "gpu cpu async await suspends self super fnc fn mtd type guard defer recover requires ensures invariant " +
  "throws raises panics try catch select supervisor deploy migrate from to with where implements extends " +
  "true false void critical-read critical-write ontology service relation").split(" "));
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
  if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest("input,textarea,select,[contenteditable]:not([contenteditable=\"false\"])")) return;
  const arrow = e.key === "ArrowRight" || e.key === "ArrowLeft";
  if (!arrow && target?.closest("a,button")) return;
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
// Slide 2 trend chart: drawn from the data-* markup in #trend-chart. Names appear only for the clicked
// (selected) trend; event labels appear for the hovered, focused or selected trend.
const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs = {}, parent = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (parent) parent.appendChild(el);
  return el;
}

// Monotone cubic (Fritsch–Carlson) interpolation: smooth, no overshoot.
function monotoneSpline(pts) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), n = pts.length;
  const d = [], m = new Array(n).fill(0);
  for (let k = 0; k < n - 1; k++) d.push((ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]));
  m[0] = d[0] ?? 0; m[n - 1] = d[n - 2] ?? 0;
  for (let k = 1; k < n - 1; k++) m[k] = d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2;
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) { m[k] = m[k + 1] = 0; continue; }
    const a = m[k] / d[k], b = m[k + 1] / d[k], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[k] = t * a * d[k]; m[k + 1] = t * b * d[k]; }
  }
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let k = 0; while (x > xs[k + 1]) k++;
    const h = xs[k + 1] - xs[k], t = (x - xs[k]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] +
      (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
  };
}

function initTrendChart() {
  const svg = document.getElementById("trend-chart");
  const src = svg?.querySelector(".trend-data");
  if (!src) return;
  // Trend data lives in the SVG markup as data-* attributes (publication pages allow one script).
  const data = {
    projectFrom: Number(src.dataset.projectFrom),
    trends: [...src.children].map(g => ({
      name: g.dataset.trend, color: g.dataset.color, hypothetical: g.hasAttribute("data-hypothetical"),
      points: g.dataset.points.split(",").map(p => p.trim().split(/\s+/).map(Number)),
      milestones: [...g.children].map(m => ({ t: Number(m.dataset.t), when: m.dataset.when,
        label: m.dataset.label, detail: m.textContent.trim() })),
    })),
  };
  const X = yr => 70 + (yr - 2016) * 53, Y = v => 310 - v * 2.6;
  const PLOT = { left: 72, right: 866, top: 42, bottom: 306 };
  const caption = svg.querySelector(".trend-caption");
  const hint = caption.querySelector(".trend-hint");
  const linesLayer = svg.appendChild(svgEl("g", { class: "trend-lines" }));
  const hitLayer = svg.appendChild(svgEl("g", { class: "trend-hits" }));
  const eventLayer = svg.appendChild(svgEl("g", { class: "trend-events", "aria-hidden": "true" }));
  const dotLayer = svg.appendChild(svgEl("g", { class: "trend-dots" }));
  const trends = data.trends.map((tr, i) => ({ ...tr, i, f: monotoneSpline(tr.points) }));
  let hovered = null, selected = null, leaveTimer = 0;

  const samples = (f, a, b) => {
    const pts = [];
    for (let x = a; ; x = Math.min(b, x + 0.05)) { pts.push([X(x), Y(f(x))]); if (x >= b) break; }
    return pts;
  };
  const pathFor = (f, a, b) => samples(f, a, b).map((q, k) => (k ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1)).join(" ");

  for (const tr of trends) {
    const first = tr.points[0][0], last = tr.points[tr.points.length - 1][0];
    const cut = tr.hypothetical ? first : Math.max(first, data.projectFrom);
    const width = tr.hypothetical ? 5 : 3.5;
    tr.lines = [];
    if (cut > first) tr.lines.push(svgEl("path", { class: "trend-line", d: pathFor(tr.f, first, cut),
      stroke: tr.color, "stroke-width": width, fill: "none", "stroke-linejoin": "round", "stroke-linecap": "round" }, linesLayer));
    tr.lines.push(svgEl("path", { class: "trend-line", d: pathFor(tr.f, cut, last), stroke: tr.color,
      "stroke-width": width, "stroke-dasharray": tr.hypothetical ? "1 8" : "1 7", "stroke-linecap": "round", fill: "none" }, linesLayer));
    tr.samples = samples(tr.f, first, last);
    // Keyboard target only; pointer hits use the nearest line (see nearestTrend).
    tr.hit = svgEl("path", { class: "trend-hit", d: pathFor(tr.f, first, last), stroke: "transparent",
      "stroke-width": 16, fill: "none", "pointer-events": "none", tabindex: 0, role: "button",
      "aria-pressed": "false", "aria-label": tr.name + " trend: show name and milestones" }, hitLayer);
    tr.dots = tr.milestones.map(ms => {
      const g = svgEl("g", { class: "trend-milestone", role: "img", "aria-label": ms.detail }, dotLayer);
      svgEl("title", {}, g).textContent = ms.detail;
      const cx = X(ms.t), cy = Y(tr.f(ms.t));
      svgEl("circle", { cx, cy, r: 11, fill: "transparent" }, g);
      svgEl("circle", { class: "milestone-dot", cx, cy, r: 6, fill: tr.color, stroke: "#fff", "stroke-width": 2 }, g);
      g.addEventListener("pointerenter", () => setHover(tr));
      g.addEventListener("pointerleave", () => clearHoverSoon());
      g.addEventListener("click", e => { e.stopPropagation(); toggleSelect(tr); });
      return { g, cx, cy, ms };
    });
    tr.hit.addEventListener("focus", () => setHover(tr));
    tr.hit.addEventListener("blur", () => clearHoverSoon());
    tr.hit.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSelect(tr); }
    });
  }

  function setHover(tr) { clearTimeout(leaveTimer); if (hovered !== tr) { hovered = tr; render(); } }
  function clearHoverSoon() {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { hovered = null; render(); }, 120);
  }
  function toggleSelect(tr) { selected = selected === tr ? null : tr; render(); }
  // Pick the line closest to the pointer (within ~14 screen px), not the topmost one.
  function nearestTrend(e) {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const limit = 14 / ctm.a;
    let best = null, bestD = limit * limit;
    for (const tr of trends) {
      for (const [x, y] of tr.samples) {
        if (Math.abs(x - pt.x) > limit) continue;
        const d = (x - pt.x) ** 2 + (y - pt.y) ** 2;
        if (d < bestD) { bestD = d; best = tr; }
      }
    }
    return best;
  }
  svg.addEventListener("pointermove", e => {
    if (e.target.closest(".trend-milestone")) return;
    const tr = nearestTrend(e);
    svg.classList.toggle("is-near", !!tr);
    if (tr) setHover(tr); else if (hovered) clearHoverSoon();
  });
  svg.addEventListener("pointerleave", () => { svg.classList.remove("is-near"); clearHoverSoon(); });
  svg.addEventListener("click", e => {
    const tr = nearestTrend(e);
    if (tr) toggleSelect(tr);
    else if (selected) { selected = null; render(); }
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && selected && !svg.closest("section").hidden) { selected = null; render(); }
  });

  function overlaps(a, b) {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  }

  function drawEvents(tr) {
    eventLayer.replaceChildren();
    const placed = tr.dots.map(d => ({ x: d.cx - 7, y: d.cy - 7, width: 14, height: 14 }));
    for (const { cx, cy, ms } of tr.dots) {
      const g = svgEl("g", { class: "trend-event" }, eventLayer);
      const bg = svgEl("rect", { class: "trend-event-bg", rx: 4, stroke: tr.color }, g);
      const text = svgEl("text", { class: "trend-event-label" }, g);
      svgEl("tspan", { class: "trend-event-when", fill: tr.color }, text).textContent = ms.when + " · ";
      text.appendChild(document.createTextNode(ms.label));
      const w = text.getComputedTextLength() + 10;
      let x = Math.min(Math.max(cx - w / 2, PLOT.left), PLOT.right - w);
      let box = null;
      for (const dy of [-26, 12, -44, 30, -62, 48, -80, 66]) {
        const cand = { x, y: cy + dy, width: w, height: 17 };
        const inside = cand.y >= PLOT.top && cand.y + cand.height <= PLOT.bottom;
        if (inside && !placed.some(p => overlaps(p, cand))) { box = cand; break; }
      }
      box ??= { x, y: Math.max(PLOT.top, cy - 26), width: w, height: 17 };
      placed.push(box);
      text.setAttribute("x", (box.x + 5).toFixed(1));
      text.setAttribute("y", (box.y + 12.5).toFixed(1));
      for (const [k, v] of Object.entries({ x: box.x, y: box.y, width: w, height: 17 })) bg.setAttribute(k, v.toFixed(1));
      const edge = box.y > cy ? box.y : box.y + 17;
      if (Math.abs(edge - cy) > 9) {
        g.insertBefore(svgEl("path", { class: "trend-event-leader", d: `M${cx} ${cy} V${edge}`, stroke: tr.color }), bg);
      }
    }
  }

  function render() {
    const focus = hovered ?? selected;
    svg.classList.toggle("has-focus", !!focus);
    for (const tr of trends) {
      const on = tr === focus;
      tr.lines.forEach(l => l.classList.toggle("is-focus", on));
      tr.hit.setAttribute("aria-pressed", String(tr === selected));
      tr.dots.forEach(d => d.g.classList.toggle("is-shown", on));
    }
    if (focus) drawEvents(focus); else eventLayer.replaceChildren();
    // Raise the focused trend so its line and dots sit above the others.
    if (focus) { focus.lines.forEach(l => linesLayer.appendChild(l)); focus.dots.forEach(d => dotLayer.appendChild(d.g)); }
    caption.replaceChildren();
    if (selected && focus === selected) {
      svgEl("circle", { cx: 76, cy: 21, r: 6, fill: selected.color }, caption);
      const t = svgEl("text", { x: 89, y: 26, class: "trend-name", fill: selected.color }, caption);
      t.textContent = selected.name;
      const sub = svgEl("text", { x: 89 + t.getComputedTextLength() + 10, y: 26, class: "trend-hint" }, caption);
      sub.textContent = "click again or press Esc to clear";
    } else if (!focus) caption.appendChild(hint);
  }
}

highlightAll();
initTrendChart();
fromHash();
