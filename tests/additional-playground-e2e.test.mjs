import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wasm": "application/wasm", ".md": "text/plain", ".svg": "image/svg+xml", ".png": "image/png", ".atto": "text/plain" };
const CHROME = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function startServer() {
  return new Promise((resolvePromise) => {
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url, "http://localhost");
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith("/")) rel += "index.html";
        const file = resolve(join(ROOT, "." + rel));
        if (!file.startsWith(ROOT + sep)) { res.writeHead(403); res.end(); return; }
        const info = await stat(file);
        if (!info.isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
        res.end(await readFile(file));
      } catch { res.writeHead(404); res.end(); }
    });
    server.listen(0, "127.0.0.1", () => resolvePromise({ server, port: server.address().port }));
  });
}

async function waitFor(fn, timeout = 15000, label = "condition") {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await fn()) return; await new Promise(r => setTimeout(r, 200)); }
  throw new Error(`timed out waiting for ${label}`);
}

test("playground loads in real Chrome: editor, examples and controls render", { timeout: 60000 }, async (t) => {
  const { server, port } = await startServer();
  const profile = await import("node:os").then(m => m.tmpdir()).then(d => join(d, `atto-e2e-${process.pid}`));
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=0`,
    `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "about:blank",
  ], { stdio: "ignore" });
  t.after(async () => { chrome.kill("SIGKILL"); server.close(); });
  // Discover the DevTools port from Chrome's stderr-free channel: poll the
  // well-known file Chrome writes next to the profile.
  let wsUrl;
  await waitFor(async () => {
    try {
      const text = await readFile(join(profile, "DevToolsActivePort"), "utf8");
      const [p] = text.trim().split("\n");
      wsUrl = `http://127.0.0.1:${p}`;
      return true;
    } catch { return false; }
  }, 20000, "DevToolsActivePort");
  let targets;
  await waitFor(async () => {
    try { targets = await (await fetch(`${wsUrl}/json/list`)).json(); return Array.isArray(targets) && targets.length > 0; }
    catch { return false; }
  }, 20000, "DevTools target list");
  const page = targets.find(x => x.type === "page");
  assert.ok(page, "no page target");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${port}/play/index.html` });
  await waitFor(async () => evaluate(`!!document.querySelector('#source') && document.querySelector('#source').value.length > 0`), 20000, "editor populated");
  const summary = await evaluate(`({
    title: document.title,
    examples: document.querySelectorAll('#example option').length,
    hasRun: !!document.querySelector('#run'),
    hasCompile: !!document.querySelector('#compile'),
    hasFormat: !!document.querySelector('#format'),
    sourcePreview: document.querySelector('#source').value.slice(0, 40),
    status: document.querySelector('#status')?.textContent || ''
  })`);
  assert.match(summary.title, /AttoLang|Playground/i, JSON.stringify(summary));
  assert.ok(summary.examples > 20, `expected many examples, got ${summary.examples}`);
  assert.ok(summary.hasRun && summary.hasCompile && summary.hasFormat);
  assert.ok(summary.sourcePreview.length > 0);
  // Selecting another example must repopulate the editor.
  await evaluate(`(() => { const s = document.querySelector('#example'); s.value = 'fib'; s.dispatchEvent(new Event('change', {bubbles:true})); return true; })()`);
  await waitFor(async () => evaluate(`document.querySelector('#source').value.includes('fib')`), 10000, "fib example loaded");
  ws.close();
});
