# Cross-browser site tests

Playwright checks for the published pages in Chromium, Firefox and WebKit. The
pages are served locally by `play/tools/serve.mjs`, which only serves files on
the release allowlist. Nothing here contacts atto-lang.org.

    cd tests/e2e-playwright
    npm ci
    npm run install:browsers
    npm test

Set `ATTO_E2E_BROWSERS=chromium` to run one engine. A test marked `todo` records
a known bug: it runs and is reported, and does not fail the suite.
