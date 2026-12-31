import { test } from "node:test";
test("Isolated/untrusted upgrade transition reference", async () => { await import("../formal/check-isolated-untrusted-upgrade-transition-v1.mjs"); });
