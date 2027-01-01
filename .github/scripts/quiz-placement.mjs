// Run with Playwright against the repository root or the staged site.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const cases = [
  // Prompt prefix, tier, correct choices, explanation selector, expected content, optional hint.
  ['What are the basic differences between an Atto actor', 'Easy', 2, '#placement-tables', 'Price lookup'],
  ['A client imports a proposed', 'Advanced', 3, '#text-diagram', 'ownership contract'],
  ['An Atto library exports', 'Advanced', 1, '#placement-tables', 'Stale access'],
  ['In the ML proposal, which roles', 'Advanced', 2, '#text-diagram', 'kernel inputs'],
  ['Acme and Globex', 'Intermediate', 4, '#supervision-tree', 'Globex TenantVM'],
  ['How do packages, namespaces', 'Intermediate', 4, '#supervision-tree', 'Taxes module', 'define module Taxes'],
  ['You start an Atto actor named JobRunner', 'Intermediate', 4, '#placement-tables', 'Starting seed', 'mailbox_capacity = 100'],
  ['A host cannot enforce', 'Advanced', 1, '#placement-tables', 'Reject'],
  ['One server hosts', 'Intermediate', 1, '#placement-tables', 'Cart contents'],
  ['You change how', 'Intermediate', 4, '#placement-tables', 'Inlined'],
  ['Suppose OresVM worker threads', 'Intermediate', 4, '#placement-tables', 'Readers see A'],
  ['In Cart::new', 'Intermediate', 1, '#placement-tables', 'new C()', 'Point::make(2, 3)'],
  ['A function finishes using', 'Easy', 1, '#placement-tables', 'Tracing GC'],
  ['How can Atto prevent invalid state', 'Intermediate', 1, '#state-map', 'PaidOrder'],
  ['An Atto photo app needs', 'Intermediate', 1, '#infra-map', 'durable queue'],
  ['An Atto ML job needs', 'Intermediate', 1, '#memory-map', '4 GiB'],
  ['Can OresVM load a new actor', 'Intermediate', 1, '#loading-map', 'compiled handler'],
  ['Your compiled Atto app', 'Intermediate', 1, '#guest-host-map', 'Host mailbox I/O'],
  ['Which Atto compilers could power', 'Intermediate', 4, '#native-app-map', 'GraalVM Native Image'],
];

const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  for (const width of [360,1200]) {
    const page = await browser.newPage({viewport:{width,height:840}});
    const errors = [];
    page.on('pageerror', err=>errors.push(err.message));
    await page.goto(new URL('/quiz/',process.env.QUIZ_ORIGIN || 'http://127.0.0.1:8173').href);
    const count = await page.evaluate(()=>questions.length);
    assert.ok(count>=237);
    assert.ok((await page.innerText('#welcome > p:not(.eyebrow)')).startsWith(count+' questions'));
    await page.click('#start');
    for (const [prefix,level,total,selector,expected,hint] of cases) {
      // Keep the real shuffled choices and identify correct answers by text.
      const answers = await page.evaluate(prefix=>{
        i = questions.findIndex(q=>q.prompt.startsWith(prefix));
        if (i<0) throw Error(prefix);
        history.delete(i);
        show();
        return questions[i].correct;
      },prefix);
      assert.equal(answers.length,total,prefix);
      assert.ok((await page.innerText('#difficulty')).includes(level),prefix);
      assert.equal(await page.locator('#options input[type=checkbox]').count(),total>1?await page.locator('#options input').count():0);
      assert.equal(await page.isVisible('#hint'),total===1);
      const legend=page.locator('#options legend');
      assert.equal(await legend.innerText(),total>1?'Choose your answer Select all that apply.':'Choose your answer');
      assert.ok(await legend.evaluate(el=>el.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(el).lineHeight))+1),prefix+' legend');
      await page.click('#hint-box summary');
      if (hint) assert.ok((await page.innerText('#hint-code')).includes(hint),prefix);
      assert.equal(await page.isVisible('#explanation-box'),false);
      const labels=await page.locator('#options .choice-text').allTextContents();
      for (const answer of answers) {
        const index=labels.indexOf(answer);
        assert.ok(index>=0,prefix);
        await page.locator('#options input').nth(index).check();
      }
      await page.click('#check');
      assert.equal(await page.textContent('#feedback'),'Correct!',prefix);
      await page.click('#explanation-box summary');
      const diagram=page.locator(selector);
      assert.ok(await diagram.isVisible(),prefix);
      assert.ok((await diagram.innerText()).includes(expected),prefix);
      assert.ok(await diagram.evaluate(el=>el.scrollWidth<=el.clientWidth+1),prefix+' diagram width');
      assert.equal(await page.locator('#explanation-box .concept-map:visible').count(),selector.endsWith('-map')?1:0);
      if (prefix.startsWith('How do packages')) {
        assert.equal(await diagram.getAttribute('aria-label'),'Shop package structure');
        assert.deepEqual(await diagram.locator('ul ul ul span').allTextContents(),['Invoices module','Taxes module']);
      }
      if (prefix.startsWith('Acme and Globex')) {
        assert.deepEqual(await diagram.locator(':scope > li > ul > li > span').allTextContents(),
          ['Shared by both tenants','Acme TenantVM · generation 7','Globex TenantVM · generation 4']);
      }
      if (prefix.startsWith('Your compiled')) assert.equal(await diagram.locator('.flow-line').count(),3);
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Passed',cases.length,'quiz scenarios at',width);
  }
} finally { await browser.close(); }
