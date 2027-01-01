/**
 * Shared harness. Pages are served by play/tools/serve.mjs, so a file that is
 * missing from the release allowlist is missing here too, exactly as it would
 * be after deployment. Nothing in this folder talks to https://atto-lang.org.
 *
 * ATTO_E2E_BROWSERS=chromium,firefox limits the engines (default: all three).
 */
import * as playwright from 'playwright';
import { createDevServer } from '../../play/tools/serve.mjs';
import { ASSETS, PUBLICATION_ASSETS } from '../../.github/scripts/package-playground.mjs';

export const ENGINES = (process.env.ATTO_E2E_BROWSERS ?? 'chromium,firefox,webkit')
  .split(',').map(name => name.trim()).filter(Boolean);

export const PUBLISHED = new Set([
  ...ASSETS.map(name => '/play/' + name),
  ...PUBLICATION_ASSETS.map(name => '/' + name)
]);

// Hand-written HTML in this repository. Blog posts and whitepapers are Markdown
// that Jekyll renders at release time, so they cannot be served from source.
export const PAGES = ['/', '/play/', '/play/create/', '/play/showcase/', '/atto-the-pl/',
  '/comparisons/', '/contributing/', '/deck/', '/slideshow/', '/slideshow-2/',
  '/quiz/', '/survey/', '/logos/'];

export async function startSite() {
  const server = createDevServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    base: 'http://127.0.0.1:' + server.address().port,
    async close() {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  };
}

export function launch(engine) {
  const type = playwright[engine];
  if (!type?.launch) throw new Error('Unknown browser engine: ' + engine);
  return type.launch();
}

/** Record everything a visitor's browser would complain about. */
export function watch(page, base) {
  const problems = [];
  page.on('pageerror', error => problems.push('uncaught: ' + error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    // Browsers ask for /favicon.ico on their own; pages do not reference it.
    // Firefox reports that request in the message text, the others in the location.
    if (message.location().url.endsWith('/favicon.ico') || message.text().includes('/favicon.ico')) return;
    problems.push('console: ' + message.text());
  });
  page.on('response', response => {
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico'))
      problems.push(response.status() + ': ' + response.url());
  });
  page.on('request', request => {
    const url = request.url();
    if (!url.startsWith(base + '/') && !/^(?:data|blob|about):/.test(url))
      problems.push('request left the site: ' + url);
  });
  return problems;
}
