// Finds Play examples by meaning and by keyword, entirely in the page.
// The committed data comes from tools/example-search; embed() must keep the
// same steps in the same order so that both sides produce identical vectors.

const PARTS = 3, MAX_WORD = 40;
const words = text => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

export function readWordTable(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 16 || view.getUint32(0) !== 0x41545731) throw new Error('Unknown word table format');
  const [count, dims, textBytes] = [4, 8, 12].map(at => view.getUint32(at, true));
  const scalesAt = 16 + textBytes, rowsAt = scalesAt + 4 * count;
  if (buffer.byteLength !== rowsAt + count * dims) throw new Error('Word table has the wrong length');
  const list = new TextDecoder().decode(new Uint8Array(buffer, 16, textBytes)).split('\n');
  return { dims, ids: new Map(list.map((word, id) => [word, id])),
    scales: Float32Array.from({ length: count }, (_, i) => view.getFloat32(scalesAt + 4 * i, true)),
    rows: new Int8Array(buffer, rowsAt, count * dims) };
}

function pieces(table, word) {
  const out = [];
  if (word.length > MAX_WORD) return out;
  for (let start = 0; start < word.length;) {
    let end = word.length, id;
    for (; end > start; end--) {
      id = table.ids.get((start ? '##' : '') + word.slice(start, end));
      if (id !== undefined) break;
    }
    if (id === undefined) return [];
    out.push(id);
    start = end;
  }
  return out;
}

export function embed(table, stop, text) {
  const { dims, scales, rows } = table, sum = new Float64Array(dims);
  for (const word of words(text)) {
    if (stop.has(word)) continue;
    for (const id of pieces(table, word)) for (let i = 0; i < dims; i++) sum[i] += scales[id] * rows[id * dims + i];
  }
  let squares = 0;
  for (const x of sum) squares += x * x;
  const norm = Math.sqrt(squares);
  return Int8Array.from(sum, x => norm === 0 ? 0 : Math.floor(x / norm * 127 + 0.5));
}

export function createSearch(data, wordBuffer) {
  const table = readWordTable(wordBuffer), { examples, dims } = data, stop = new Set(data.stop.split(' '));
  if (table.dims !== dims) throw new Error('Search data and word table disagree');
  // One flat block, three rows per example: name, purpose and comments.
  const vectors = new Int8Array(examples.length * PARTS * dims);
  const counts = examples.map(({ vectors: encoded, name, when, text }, index) => {
    vectors.set(Int8Array.from(atob(encoded), c => c.charCodeAt(0)), index * PARTS * dims);
    const seen = new Map();
    for (const word of words(`${name} ${name} ${when} ${text}`)) seen.set(word, (seen.get(word) ?? 0) + 1);
    return seen;
  });
  const usedBy = new Map();
  for (const seen of counts) for (const word of seen.keys()) usedBy.set(word, (usedBy.get(word) ?? 0) + 1);
  const matches = (query, word) => word === query || (query.length > 2 && word.startsWith(query)) ||
    (word.length > 3 && query.startsWith(word));

  function keywordScores(query) {
    const terms = words(query).filter(word => !stop.has(word));
    return counts.map(seen => {
      let score = 0;
      for (const term of terms) for (const [word, n] of seen)
        if (matches(term, word)) score += Math.log(1 + examples.length / usedBy.get(word)) * n / (n + 1);
      return score;
    });
  }

  return function search(query, limit = 8) {
    const target = embed(table, stop, query), keyword = keywordScores(query), best = Math.max(...keyword);
    if (best === 0 && target.every(x => x === 0)) return [];
    return examples.map((example, index) => {
      let closest = -Infinity;
      for (let row = index * PARTS; row < (index + 1) * PARTS; row++) {
        let dot = 0;
        for (let i = 0; i < dims; i++) dot += vectors[row * dims + i] * target[i];
        closest = Math.max(closest, dot);
      }
      return { example, score: closest / 16129 + (best ? 0.5 * keyword[index] / best : 0) };
    }).sort((a, b) => b.score - a.score).slice(0, limit);
  };
}

/** Search box above the example picker. Nothing loads until it is first used. */
export function installExampleSearch({ input, list, status, onPick, base = new URL('../search/', import.meta.url), load = fetch }) {
  let engine, results = [], active = -1, turn = 0;
  const get = async name => {
    const response = await load(new URL(name, base));
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return response;
  };
  const start = () => engine ??= Promise.all([
    get('examples.json').then(r => r.json()), get('words.bin').then(r => r.arrayBuffer()),
  ]).then(([data, table]) => createSearch(data, table)).catch(error => { engine = undefined; throw error; });

  function close() {
    results = []; active = -1;
    list.hidden = true; list.replaceChildren();
    input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
  }
  function highlight(index) {
    active = index;
    [...list.children].forEach((item, i) => item.setAttribute('aria-selected', String(i === index)));
    if (index < 0) return input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-activedescendant', list.children[index].id);
    list.children[index].scrollIntoView({ block: 'nearest' });
  }
  function pick(index) {
    const { example } = results[index];
    close(); input.value = ''; status.textContent = `Opened ${example.title}`;
    onPick(example.id);
  }
  function show(found) {
    results = found; active = -1;
    list.replaceChildren(...found.map(({ example }, index) => {
      const item = document.createElement('li');
      item.id = `example-result-${index}`;
      item.setAttribute('role', 'option'); item.setAttribute('aria-selected', 'false');
      const title = document.createElement('strong'), group = document.createElement('span');
      title.textContent = example.title; group.textContent = example.group;
      item.append(title, group);
      item.addEventListener('mousedown', event => { event.preventDefault(); pick(index); });
      return item;
    }));
    list.hidden = !found.length;
    input.setAttribute('aria-expanded', String(found.length > 0)); input.removeAttribute('aria-activedescendant');
    status.textContent = found.length ? `${found.length} examples found` : 'No matching examples';
  }
  async function update() {
    const mine = ++turn, query = input.value.trim();
    if (!query) { close(); status.textContent = ''; return; }
    if (!engine) status.textContent = 'Loading search…';
    try {
      const search = await start();
      if (mine === turn) show(search(query));
    } catch {
      if (mine === turn) { close(); status.textContent = 'Search could not load. Type again to retry.'; }
    }
  }
  input.addEventListener('focus', () => { start().catch(() => {}); });
  input.addEventListener('input', update);
  input.addEventListener('blur', () => { turn++; close(); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { turn++; close(); return; }
    if (!results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight(active < 0 ? (step > 0 ? 0 : results.length - 1) : (active + step + results.length) % results.length);
    } else if (event.key === 'Enter') { event.preventDefault(); pick(Math.max(active, 0)); }
  });
}
