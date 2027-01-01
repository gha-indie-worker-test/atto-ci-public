// Contract for the push-to-deploy public site workflow: every push to main
// builds and runs the full test suite, then deploys the staged site to Pages.
// There are no approvals, rulesets or manual release inputs by design.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const workflow = await readFile(new URL('../workflows/approved-playground-pages.yml', import.meta.url), 'utf8');
const job = name => {
  const start = workflow.indexOf('\n  ' + name + ':\n');
  assert.ok(start > 0, 'missing job ' + name);
  const next = workflow.slice(start + 1).search(/\n  [a-z-]+:\n/);
  return next < 0 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
};

test('only canonical main can build or deploy, even from a manual dispatch', () => {
  const guard = "    if: github.ref == 'refs/heads/main' && github.repository == 'atto-lang/atto-lang.github.io'";
  assert.ok(job('deploy').includes(guard), 'deploy job must be main-only');
  assert.ok(job('build-and-test').includes(guard), 'build job must be main-only');
  assert.equal((workflow.match(/uses: actions\/deploy-pages@/g) || []).length, 1);
});

test('every push to main builds, tests and deploys; no manual release inputs', () => {
  const on = workflow.match(/^on:\n([\s\S]*?)^permissions:/m)?.[1];
  assert.ok(on);
  assert.match(on, /^  push:\n    branches: \[main\]$/m);
  assert.match(on, /^  workflow_dispatch:$/m);
  assert.doesNotMatch(on, /approved_compiler_sha256|confirm_public_disclosure|pull_request/);
  assert.match(job('deploy'), /needs: build-and-test/);
  assert.match(workflow, /cancel-in-progress: false/);
});

test('deploy only happens after the full test suite and staged-release verification', () => {
  const build = job('build-and-test');
  for (const step of [
    'node --test .github/scripts/*.test.mjs',
    'node --test play/architecture/tests/*.test.mjs',
    'npm --prefix play test',
    'npm --prefix play run test:browser',
    'npm --prefix play run test:e2e',
    'node scripts/check-whitepapers.mjs',
    'node scripts/check-whitepapers-build.mjs',
    'node .github/scripts/package-playground.mjs',
    'ATTO_STATIC_ROOT="$PWD/_site/play" npm --prefix play run test:e2e',
    'node .github/scripts/verify-staged-release.mjs',
  ]) assert.ok(build.includes(step), 'missing pre-deploy step: ' + step);
  assert.ok(build.indexOf('node .github/scripts/verify-staged-release.mjs') <
    build.indexOf('actions/upload-pages-artifact'), 'verify staged release before upload');
  assert.match(build, /uses: actions\/upload-pages-artifact@[0-9a-f]{40}[\s\S]*path: _site/);
  assert.doesNotMatch(build, /(pages|id-token|contents): write/);
});

test('the committed compiler receipt is the release pin for staging and live checks', () => {
  const pin = 'jq -r .compiler_sha256 play/public/atto_compiler.receipt.json';
  assert.match(job('build-and-test'), /export APPROVED_COMPILER_SHA256="\$\(jq -r \.compiler_sha256 play\/public\/atto_compiler\.receipt\.json\)"/);
  assert.ok(job('deploy').includes(pin));
  assert.doesNotMatch(workflow, /vars\.ATTO_PUBLIC_COMPILER_SHA256/);
});

test('Pages write and identity token are confined to the deploy job, followed by a live check', () => {
  const deploy = job('deploy');
  assert.match(deploy, /permissions:\n      contents: read\n      actions: read\n      pages: write\n      id-token: write/);
  assert.match(deploy, /environment:\n      name: github-pages/);
  assert.equal((workflow.match(/uses: actions\/deploy-pages@/g) || []).length, 1);
  const d = deploy.indexOf('uses: actions/deploy-pages@'), a = deploy.indexOf('node .github/scripts/audit-live-playground.mjs');
  assert.ok(d > 0 && a > d, 'live HTTPS check runs after deploy-pages');
  assert.match(deploy, /for attempt in 1 2 3 4 5 6 7 8/);
  assert.match(deploy, /\n          exit 1\n?$/);
  assert.ok(!workflow.includes('continue-on-error: true'));
});

test('PR validation and browser smoke still run for every change', async () => {
  const pr = await readFile(new URL('../workflows/pr-build-test-security.yml', import.meta.url), 'utf8');
  const smoke = await readFile(new URL('../workflows/playground-smoke.yml', import.meta.url), 'utf8');
  for (const [name, text] of [['validation', pr], ['smoke', smoke]]) {
    const trigger = text.match(/^  pull_request:\s*$/m);
    assert.ok(trigger, name + ' must use an unconditional pull_request trigger');
    assert.doesNotMatch(text.slice(trigger.index + trigger[0].length), /^\s+paths(?:-ignore)?:/m);
  }
  assert.doesNotMatch(pr, /actions\/deploy-pages|pages: write/);
});
