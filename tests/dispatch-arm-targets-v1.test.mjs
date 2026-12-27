import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

test("dispatch source candidates remain unexecuted and classified", () => {
    const registry = JSON.parse(readFileSync(new URL("../contracts/dispatch-arm-targets-v1.json", import.meta.url), "utf8"));
    assert.equal(registry.status, "not_executed");
    assert.equal(Object.keys(registry.backend_evidence).length, 11);
    assert.ok(Object.values(registry.backend_evidence).every(v => v === "not_executed"));
    assert.equal(new Set(registry.cases.map(c => c.id)).size, registry.cases.length);
    const count = {positive: 0, negative: 0, pending: 0};
    for (const c of registry.cases) {
        assert.match(c.id, /^[a-z0-9-]+$/);
        assert.ok(c.source.endsWith("\n"));
        assert.match(c.source, /main\(\)/);
        const flags = [Object.hasOwn(c.expect, "exit"), Object.hasOwn(c.expect, "reject"), Object.hasOwn(c.expect, "proposal_pending")];
        assert.equal(flags.filter(Boolean).length, 1, c.id);
        if (flags[0]) {
            assert.ok(Number.isSafeInteger(c.expect.exit), c.id);
            count.positive++;
        } else if (flags[1]) {
            assert.equal(typeof c.expect.reject, "string", c.id);
            assert.ok(c.expect.reject.length > 0, c.id);
            count.negative++;
        } else {
            assert.ok(c.expect.proposal_pending.transparent_do);
            assert.ok(c.expect.proposal_pending.force_callable);
            count.pending++;
        }
    }
    assert.deepEqual(count, {positive:51, negative:42, pending:1});
    const byId = new Map(registry.cases.map(c => [c.id, c]));
    const paired = registry.cases.filter(c => c.paired_control);
    assert.equal(paired.length, 25);
    for (const c of paired) {
        assert.ok(Object.hasOwn(c.expect, "reject"), c.id);
        const control = byId.get(c.paired_control);
        assert.ok(control, c.id + ": missing positive control");
        assert.equal(control.expect.exit, 42, c.id);
        assert.equal(control.form, c.form, c.id);
        assert.notEqual(control.source, c.source, c.id);
    }
    const select = registry.cases.filter(c => c.profile === "select-default-head-result-target-v1");
    assert.equal(select.length, 10);
    assert.equal(select.filter(c => Object.hasOwn(c.expect, "exit")).length, 5);
    assert.equal(select.filter(c => c.paired_control).length, 5);
    assert.ok(select.some(c => c.expect.reject === "Future-to-value"));
    assert.ok(select.some(c => c.expect.reject === "value-result-clause-in-procedural-context"));
    const leading = registry.cases.filter(c => c.profile === "leading-lambda-scalar-target-v1");
    assert.equal(leading.length, 16);
    assert.equal(leading.filter(c => Object.hasOwn(c.expect, "exit")).length, 6);
    assert.equal(leading.filter(c => c.paired_control).length, 10);
    for (const prefix of ["angle", "bullet"]) {
        assert.equal(leading.filter(c => c.id.startsWith("leading-lambda-" + prefix)).length, 8);
    }
    const switches = registry.cases.filter(c => c.profile === "scalar-switch-result-target-v1");
    assert.equal(switches.length, 9);
    assert.equal(switches.filter(c => Object.hasOwn(c.expect, "exit")).length, 5);
    assert.equal(switches.filter(c => c.paired_control).length, 4);
    assert.ok(switches.some(c => c.expect.reject === "duplicate-switch-label"));
    assert.ok(switches.some(c => c.expect.reject === "missing-default"));
});

test("bounded lexical target and cleanup differential model detects all four mutations", () => {
    const model = new URL("./dispatch-return-target-model-v1.mjs", import.meta.url);
    const output = JSON.parse(execFileSync(process.execPath, [fileURLToPath(model)], {encoding:"utf8", timeout:60000}));
    assert.equal(output.checked, 597870);
    assert.equal(output.accepted + output.rejected, output.checked);
    assert.equal(output.maxNestedRegions, 5);
    assert.deepEqual(output.mutationCounts, {
        "do-local": 133965,
        "skip-value": 205593,
        "reverse-cleanup": 88572,
        "caller-cleanup": 195195
    });
});

test("bounded selection lifecycle preserves commit and cleanup with four mutation controls", () => {
    const model = new URL("./dispatch-select-return-lifecycle-model-v1.mjs", import.meta.url);
    const output = JSON.parse(execFileSync(process.execPath, [fileURLToPath(model)], {encoding:"utf8", timeout:60000}));
    assert.deepEqual(output.none, {transitions:335922, violations:0, states:8});
    for (const mutant of ["double-commit", "undo-commit", "stale-resume", "double-cleanup"]) {
        assert.ok(output[mutant].violations > 0, mutant);
    }
});


test("abstract normalized result clauses preserve type, destination and select carrier", () => {
    const model = new URL("./result-clause-normalization-model-v1.mjs", import.meta.url);
    const output = JSON.parse(execFileSync(process.execPath, [fileURLToPath(model)], {encoding:"utf8", timeout:60000}));
    assert.deepEqual(output, {
        checked: 3240, admitted: 471, rejected: 2769,
        mutationCounts: {
            "drop-declared-type": 432,
            "allow-duplicate": 471,
            "redirect-arm": 314,
            "unwrap-future": 157,
            "skip-fallthrough": 162
        }
    });
});


test("homogeneous scalar multi-arm joins preserve result type, carrier and destination", () => {
    const model = new URL("./result-clause-join-model-v1.mjs", import.meta.url);
    const output = JSON.parse(execFileSync(process.execPath, [fileURLToPath(model)], {encoding:"utf8", timeout:60000}));
    assert.deepEqual(output, {
        checked: 1301120, admitted: 2100, rejected: 1299020,
        outside: 11680, reversalChecks: 1301120,
        mutationCounts: {
            "skip-last":15480, "ignore-annotation":12900,
            "ignore-duplicate":12900, "allow-fallthrough":5055,
            "first-type-wins":83580, "unwrap-future":420,
            "wrap-await":420, "unwrap-option":420, "redirect-return":2100
        }
    });
});
