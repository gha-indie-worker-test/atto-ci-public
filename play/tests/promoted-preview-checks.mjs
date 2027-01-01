// Shared checks for a preview that the pinned compiler runs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCompiler } from '../src/compiler.js';
import { executeProgram } from './program-harness.mjs';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
export const pinned = await createCompiler(await readFile(new URL('../public/atto_compiler.wasm', import.meta.url)));
const [app, html, profile] = [await read('src/app.js'), await read('index.html'),
  JSON.parse(await read('example-backend-profile.json'))];
const executable = JSON.parse(app.match(/const EXECUTABLE_PREVIEWS = new Set\((\[[^\n]+\])\)/)[1]);
const showcase = html.match(/<optgroup label="Language showcase — executable in browser">([\s\S]*?)<\/optgroup>/)[1];

/** The preview is offered as runnable, and running it gives its recorded result. */
export async function checkRuns(name) {
  const source = await read('examples/preview/' + name + '.atto');
  assert.match(source, /^\/\/ LANGUAGE PREVIEW — compiles and runs in this browser playground\./, name);
  const oracle = profile.preview.find(entry => entry.name === name);
  assert.equal(oracle.expect, 'exec', name);
  assert.ok(executable.includes('preview/' + name), name + ' can be run from a link');
  assert.ok(showcase.includes('value="preview/' + name + '"'), name + ' is in the executable menu group');
  const result = pinned.compile(source);
  assert.ok(result.ok, name + ': ' + JSON.stringify(result.diagnostics));
  const run = await executeProgram(result.wasm);
  assert.deepEqual({ return: run.return, stdout: run.stdout }, { return: oracle.return, stdout: oracle.stdout }, name);
  return source;
}

/** Every "// INVALID: code;" line is refused once it is real code. */
export function checkInvalidLines(name, source, expected) {
  const lines = [...source.matchAll(/\/\/ INVALID: (.*;.*)/g)].map(match => match[1]);
  assert.equal(lines.length, expected, name + ': documented invalid lines');
  const end = source.lastIndexOf('return');
  for (const line of lines) {
    const result = pinned.compile(source.slice(0, end) + line + '\n  ' + source.slice(end));
    assert.equal(result.ok, false, name + ' accepted: ' + line);
    assert.equal(Object.hasOwn(result, 'wasm'), false, name + ' emitted a guest for: ' + line);
    assert.match(result.diagnostics[0].message, /^E_[A-Z0-9_]+:/, line);
  }
}
