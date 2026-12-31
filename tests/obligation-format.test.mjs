import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";

const root = new URL("..", import.meta.url).pathname;
const conformance = join(root, "conformance");

// Obligation-format files only: schema_version 1 + contract <name>-v<N> +
// cases with id/obligation/status. conformance/ also holds heterogeneous
// legacy contracts (vectors, profiles, host models) that are not this format.
function obligationFiles() {
  return readdirSync(conformance)
    .filter((f) => /-v\d+\.json$/.test(f) && f !== "obligation.schema.json")
    .filter((f) => {
      try {
        const doc = JSON.parse(readFileSync(join(conformance, f), "utf8"));
        return doc.schema_version === 1 &&
          typeof doc.contract === "string" &&
          /^[a-z0-9]+(-[a-z0-9]+)*-v[0-9]+$/.test(doc.contract) &&
          Array.isArray(doc.cases) && doc.cases.length > 0 &&
          doc.cases.every((c) => c && typeof c.id === "string" && typeof c.obligation === "string" && typeof c.status === "string");
      } catch { return false; }
    });
}

test("all obligation files validate", () => {
  const out = execFileSync("node", ["tools/validate-obligations.mjs"], {cwd: root, encoding: "utf8"});
  assert.match(out, /ATTOXP_OBLIGATIONS_PASS/);
});

test("promoted contracts exist and are NOT_EXECUTED (no overclaim)", () => {
  for (const name of ["theater-v1", "event-sourced-actors-v1", "actor-hot-upgrade-v1"]) {
    const doc = JSON.parse(readFileSync(join(conformance, `${name}.json`), "utf8"));
    assert.equal(doc.contract, name);
    assert.equal(doc.status, "NOT_EXECUTED");
    assert.ok(doc.cases.length >= 4, `${name} needs at least 4 cases`);
    assert.ok(doc.cases.some((c) => c.kind === "negative"), `${name} needs a negative case`);
  }
});

test("every obligation-format file has unique case ids and a real source", () => {
  const files = obligationFiles();
  assert.ok(files.length >= 4, `expected at least 4 obligation-format files, found ${files.length}`);
  for (const file of files) {
    const doc = JSON.parse(readFileSync(join(conformance, file), "utf8"));
    const ids = doc.cases.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, `${file} has duplicate ids`);
    assert.ok(doc.source, `${file} missing source`);
  }
});
