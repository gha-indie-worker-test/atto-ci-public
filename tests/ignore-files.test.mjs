// Host-only reference model of the ignore patterns; not tool evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const registry = JSON.parse(read('conformance/ignore-files-v1.json'));
const spec = read('language/ignore-files-v1.md');

/** One line as { regex, foldersOnly, keep }, or null for a comment or blank line. */
function pattern(line) {
  let text = line.replace(/(?<!\\)\s+$/, '');
  if (!text || text.startsWith('#')) return null;
  const keep = text.startsWith('!');
  if (keep) text = text.slice(1);
  const foldersOnly = text.endsWith('/');
  if (foldersOnly) text = text.slice(0, -1);
  const rooted = text.includes('/');
  if (text.startsWith('/')) text = text.slice(1);
  let out = rooted ? '' : '(?:.*/)?';
  for (let i = 0; i < text.length; i += 1) {
    const rest = text.slice(i), atStart = i === 0 || text[i - 1] === '/';
    const set = /^\[(!?)([^\]]+)\]/.exec(rest);
    if (atStart && rest.startsWith('**/')) { out += '(?:.*/)?'; i += 2; }
    else if (atStart && rest === '**') { out += '.+'; i += 1; }
    else if (rest[0] === '*') out += '[^/]*';
    else if (rest[0] === '?') out += '[^/]';
    else if (set) { out += `(?!/)[${set[1] ? '^' : ''}${set[2].replace(/[\\^]/g, '\\$&')}]`; i += set[0].length - 1; }
    else {
      if (rest[0] === '\\' && rest.length > 1) i += 1;
      out += text[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return { regex: new RegExp(`^${out}$`), foldersOnly, keep };
}

function ignored(lines, file) {
  const patterns = lines.map(pattern).filter(Boolean), levels = file.split('/');
  // Walk down from the root: nothing below an ignored folder comes back.
  return levels.some((_, i) => {
    const path = levels.slice(0, i + 1).join('/'), isFolder = i < levels.length - 1;
    const last = patterns.findLast((p) => (isFolder || !p.foldersOnly) && p.regex.test(path));
    return last !== undefined && !last.keep;
  });
}

for (const c of registry.cases) {
  test(`ignore: ${c.id}`, () => {
    for (const file of c.ignored) assert.equal(ignored(c.lines, file), true, file);
    for (const file of c.kept) assert.equal(ignored(c.lines, file), false, file);
  });
}

const hasGit = spawnSync('git', ['--version']).status === 0;
test('Git gives the same answers', { skip: !hasGit }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'atto-ignore-'));
  try {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    execFileSync('git', ['init', '-q', folder], { env });
    execFileSync('git', ['-C', folder, 'config', 'core.ignorecase', 'false'], { env });
    for (const c of registry.cases) {
      writeFileSync(join(folder, '.gitignore'), `${c.lines.join('\n')}\n`);
      const files = [...c.ignored, ...c.kept];
      const run = spawnSync('git', ['-C', folder, 'check-ignore', '--no-index', '-z', '--stdin'], { env, input: files.join('\0') });
      assert.ok(run.status === 0 || run.status === 1, String(run.stderr));
      assert.deepEqual(String(run.stdout).split('\0').filter(Boolean), c.ignored, c.id);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('ids are unique and the document names both files', () => {
  assert.equal(new Set(registry.cases.map((c) => c.id)).size, registry.cases.length);
  for (const name of registry.names) assert.ok(spec.includes(`\`${name}\``), name);
  assert.match(spec, /\*\*Status: TARGET/);
  assert.equal(registry.status, 'target-not-backend-proof');
});
