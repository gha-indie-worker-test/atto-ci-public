import { test } from "node:test";

// The standalone module executes all assertions when loaded. Keep this inside
// the existing spec-lint tests/*.test.mjs discovery; do not bypass admission.
test("CBC transfer reference, boundary and mutation controls", async () => {
  await import("../formal/cbc-transfer-reference-v1.mjs");
});
