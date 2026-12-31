import test from "node:test";
import assert from "node:assert/strict";
import { buildCorpus, auditCorpus } from "../fixtures/named-i64-arithmetic-v1.mjs";

test("shared signed arithmetic source oracle and negative controls", () => {
  const corpus = buildCorpus();
  assert.deepEqual(auditCorpus(corpus), {"cases":288,"values":264,"errors":24,"omit":43,"wrongSign":24,"overflow":2});
  const altered = structuredClone(corpus);
  altered[0].status = "passed";
  assert.throws(() => auditCorpus(altered), /fabricated execution status/);
  const wrong = structuredClone(corpus);
  wrong.find(c => c.expected.kind === "value").expected.value = "9223372036854775808";
  assert.throws(() => auditCorpus(wrong), /oracle disagreement/);
});
