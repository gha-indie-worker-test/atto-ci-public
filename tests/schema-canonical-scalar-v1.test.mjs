import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { canonicalSchema } from "../reference/schema-ir-scalar-v1.mjs";
const fixture = JSON.parse(readFileSync(new URL("../conformance/schema-ir-scalar-canonical-v1.json", import.meta.url), "utf8"));
for (const item of fixture.cases) {
  const bytes = canonicalSchema(item.input);
  if (bytes !== item.canonical_utf8 || createHash("sha256").update(bytes,"utf8").digest("hex") !== item.sha256) throw Error(item.id);
}
console.log("2 canonical byte/hash vectors passed");
