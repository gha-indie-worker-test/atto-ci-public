/**
 * node tests/cbc-progressive-v1.mjs [adapter-executable]
 * Each adapter invocation receives one JSON request on stdin containing
 * {source, sha256, mode}. Run in a clean build directory per invocation.
 * Return one JSON observation on stdout with the matching sha256 and
 * {kind:"value", value:42}, {kind:"static_accept", artifact:false} or
 * {kind:"reject", phase:"semantic", diagnostic:code, artifact:false}.
 * Only normalize documented diagnostic equivalents. Adapter exits zero
 * for completed observations, nonzero for infrastructure/compiler failures.
 * This compares observations, it cannot attest an adapter or grant parity.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const contract = name => JSON.parse(read('contracts/' + name + '.json'));
const hash = source => createHash('sha256').update(source).digest('hex');

export function targets() {
  const rows = [];
  function add(group, id, source, expected, mode = 'guest') {
    const observation = typeof expected === 'string'
      ? {kind:'reject', phase:'semantic', diagnostic:expected, artifact:false}
      : expected;
    rows.push({group, id, request:{source, sha256:hash(source), mode}, observation});
  }
  const value = n => ({kind:'value', value:n});
  for (const name of ['constructor-definite-final-v1','class-constructor-self-publication-v2']) {
    for (const c of contract(name).cases) {
      add(name, c.id, read(c.path), c.expected_error ?? c.code ?? value(c.expected_exit));
    }
  }
  const brand = contract('cbc-obligations-v1').existingFixturePairs.find(p => p.id === 'CBC-NOM-01');
  add('brand', 'same', read(brand.positive.path), value(brand.positive.value));
  add('brand', 'different', read(brand.negative.path), brand.negative.reason);

  const protocol = contract('actor-protocol-typestate-v1');
  for (const id of ['connection_static_valid','disconnected_query','affine_reuse']) {
    const c = protocol.cases.find(row => row.id === id);
    add('protocol', id, read(protocol.source_root + '/' + c.file),
        c.expected_static === 'PASS' ? {kind:'static_accept', artifact:false} : c.expected_static, 'static');
  }
  // Candidate grammar remains quarantined even when an adapter is supplied.
  for (const c of contract('pattern-enums-v1').cases) {
    if (['sign-zero','missing-zero','dead-wildcard','unknown-guard-coverage'].includes(c.id))
      add('pattern', c.id, c.source, c.reject ?? value(c.exit_or_return), 'proposal');
  }
  if (hash(JSON.stringify(rows)) !== '1a0e31a494f8e7ba171bdf0dda566124139de59df67b19636625596bf3095360')
    throw new Error('Review CBC fixture and expectation drift before updating the pin');
  return rows;
}

export function compare(row, result) {
  if (row.request.mode === 'proposal' || result.error || result.signal || result.status !== 0) return false;
  try {
    return isDeepStrictEqual(JSON.parse(result.stdout),
      {sha256:row.request.sha256, ...row.observation});
  } catch {
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const adapter = process.argv[2];
  for (const row of targets()) {
    const {group,id,request} = row;
    let status = 'NOT_EXECUTED';
    if (adapter && request.mode !== 'proposal') {
      const result = spawnSync(adapter, [], {
        input:JSON.stringify(request), encoding:'utf8', timeout:30000, killSignal:'SIGKILL'
      });
      status = result.error?.code === 'ENOENT' ? 'NOT_EXECUTED' :
        compare(row, result) ? 'MATCH' : 'MISMATCH';
      if (status !== 'MATCH') process.exitCode = 1;
    }
    console.log(JSON.stringify({group,id,mode:request.mode,sha256:request.sha256,status}));
  }
}
