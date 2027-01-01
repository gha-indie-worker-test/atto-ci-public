import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createSearch, embed, readWordTable } from '../src/example-search.js';

const root = new URL('../', import.meta.url);
const rebuild = 'run: cargo run --release --manifest-path play/tools/example-search/Cargo.toml -- index play';
const [data, wordFile, html, app] = await Promise.all([
  readFile(new URL('search/examples.json', root), 'utf8').then(JSON.parse), readFile(new URL('search/words.bin', root)),
  readFile(new URL('index.html', root), 'utf8'), readFile(new URL('src/app.js', root), 'utf8')]);
const wordBuffer = wordFile.buffer.slice(wordFile.byteOffset, wordFile.byteOffset + wordFile.length);
const sha = value => createHash('sha256').update(value).digest('hex');
const search = createSearch(data, wordBuffer);
const top = (query, n = 3) => search(query, n).map(result => result.example.id);

test('the committed index covers every example and matches its current comments', async () => {
  assert.equal(data.words, sha(wordFile), rebuild);
  const picker = html.split('<select id="example">')[1].split('</select>')[0];
  const options = [...picker.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]).filter(id => !id.startsWith('custom:'));
  assert.deepEqual(data.examples.map(example => example.id), options, rebuild);
  for (const example of data.examples) {
    const source = await readFile(new URL(`examples/${example.id}.atto`, root), 'utf8');
    const comments = source.split('\n').map(line => line.trim()).filter(line => line.startsWith('//')).join('\n');
    assert.equal(example.comments, sha(comments), `${example.id} changed; ${rebuild}`);
  }
});

test('the browser reproduces every committed vector exactly', () => {
  const table = readWordTable(wordBuffer), stop = new Set(data.stop.split(' '));
  for (const example of data.examples) {
    const expected = Buffer.concat([example.name, example.when, example.text].map(part => Buffer.from(embed(table, stop, part).buffer)));
    assert.equal(expected.toString('base64'), example.vectors, example.id);
  }
});

test('plain-language queries find the relevant example', () => {
  for (const [query, id] of [['undo a change', 'patterns/command'], ['stop calling a failing service', 'programs/circuit-breaker'],
    ['chess queens puzzle', 'programs/n-queens'], ['tree of nested parts', 'patterns/composite'], ['mortgage', 'programs/loan-schedule'],
    ['wrap an incompatible interface', 'patterns/adapter'], ['conway', 'programs/game-of-life']])
    assert.ok(top(query).includes(id), `${query}: ${top(query)}`);
});

test('unusual input is safe', () => {
  for (const query of ['', '   ', '!!!', 'the of and']) assert.deepEqual(search(query), [], JSON.stringify(query));
  for (const query of ['constructor', '__proto__', '日本語 observer', 'x'.repeat(5000)]) assert.ok(search(query).length <= 8);
  assert.throws(() => readWordTable(wordBuffer.slice(0, 5000)), /wrong length/);
  assert.throws(() => readWordTable(new ArrayBuffer(4)), /unknown word table/i);
});

test('search data is loaded on first use, not with the page', () => {
  assert.doesNotMatch(html, /search\/(examples\.json|words\.bin)/);
  assert.doesNotMatch(app, /search\/(examples\.json|words\.bin)/);
});
