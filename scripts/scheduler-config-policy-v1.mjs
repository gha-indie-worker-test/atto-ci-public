// Source-free typed request oracle. Inputs are ordered, explicitly provided
// flag/value pairs from the canonical parser, NOT raw argv or environment.
// This is not a runtime admission authority or a production CLI parser.
const modes = new Map([
  ["0", "auto"], ["auto", "auto"], ["1", "fifo"], ["fifo", "fifo"],
  ["2", "round-robin"], ["round-robin", "round-robin"],
  ["3", "work-stealing"], ["work-stealing", "work-stealing"],
  ["11", "deterministic"], ["deterministic", "deterministic"], ["edf", "edf"],
]);
const clocks = ["wall-clock", "virtual", "accelerated", "step", "event-driven", "replay"];
const positive = ["scheduler-threads", "scheduler-quantum", "scheduler-queue-bound"];
const known = new Set(["scheduler-mode", "clock-mode", ...positive, "scheduler-seed",
  "time-scale", "deadline-miss", "scheduler-backlog", "scheduler-max-catch-up"]);
function fail(message) { throw new RangeError(message); }
function uint(text, min, max) {
  if (typeof text !== "string" || text.length > 19 || !/^(0|[1-9][0-9]*)$/.test(text))
    fail("invalid canonical integer");
  const n = BigInt(text);
  if (n < min || n > max) fail("integer outside allowed range");
  return n;
}
function scale(text) {
  if (typeof text !== "string" || text.length > 39) fail("invalid time scale");
  const parts = text.split("/");
  if (parts.length > 2) fail("invalid time scale");
  const max = 9223372036854775807n;
  let a = uint(parts[0], 1n, max), b = uint(parts[1] ?? "1", 1n, max);
  let x = a, y = b;
  while (y) [x, y] = [y, x % y];
  return Object.freeze({ numerator: String(a / x), denominator: String(b / x) });
}
function choice(value, choices) {
  if (!choices.includes(value)) fail("unknown policy value");
  return value;
}
export function normalizeSchedule(entries) {
  if (!Array.isArray(entries) || entries.length > known.size) fail("invalid flag list");
  const seen = new Set(), config = {};
  for (const pair of entries) {
    if (!Array.isArray(pair) || pair.length !== 2) fail("invalid flag entry");
    const [name, value] = pair;
    if (!known.has(name) || seen.has(name) || typeof value !== "string")
      fail("unknown, duplicate, or invalid flag");
    seen.add(name);
    if (name === "scheduler-mode") {
      if (!modes.has(value)) fail("unknown scheduler mode");
      config.mode = modes.get(value);
    } else if (name === "clock-mode") config.clock = choice(value, clocks);
    else if (positive.includes(name)) config[name] = Number(uint(value, 1n, 4294967295n));
    else if (name === "scheduler-seed") config.seed = Number(uint(value, 0n, 4294967295n));
    else if (name === "time-scale") config.scale = scale(value);
    else if (name === "deadline-miss") config.deadlineMiss = choice(value, ["warn", "panic", "stop"]);
    else if (name === "scheduler-backlog") config.backlog = choice(value, ["catch-up", "skip", "coalesce", "stop"]);
    else config.maxCatchUp = Number(uint(value, 1n, 1024n));
  }
  if ((config.clock === "accelerated") !== (config.scale !== undefined))
    fail("accelerated clock requires an explicit scale, and vice versa");
  if (config.seed !== undefined && config.mode !== "deterministic")
    fail("seed requires deterministic mode");
  if (config.mode === "deterministic" &&
      (config["scheduler-threads"] !== undefined && config["scheduler-threads"] !== 1 ||
       config.clock !== undefined && !["virtual", "step", "event-driven", "replay"].includes(config.clock)))
    fail("initial deterministic profile requires one carrier and a controlled clock");
  // Defaults are enforceable requirements, not a silent fallback to the host clock.
  if (config.mode === "deterministic") {
    config["scheduler-threads"] ??= 1;
    config.clock ??= "virtual";
  }
  if (config.maxCatchUp !== undefined && config.backlog !== "catch-up")
    fail("catch-up cap requires catch-up policy");
  if (config.backlog === "catch-up" && config.maxCatchUp === undefined)
    fail("catch-up policy requires an explicit bounded cap");
  return Object.freeze(config);
}
// Host-only admission oracle: the capabilities and ceilings MUST be trusted
// runtime inputs in a production implementation, never guest/env claims.
export function admitSchedule(entries, capabilities) {
  const cfg = normalizeSchedule(entries);
  if (entries.length === 0) return cfg; // legacy launch unchanged
  if (!capabilities || !Array.isArray(capabilities.modes) ||
      !Array.isArray(capabilities.clocks) || !Array.isArray(capabilities.options))
    fail("runtime capabilities unavailable");
  if (cfg.mode !== undefined && !capabilities.modes.includes(cfg.mode))
    fail("scheduler mode unsupported");
  if (cfg.clock !== undefined && !capabilities.clocks.includes(cfg.clock))
    fail("clock mode unsupported");
  const requiredOptions = new Set(entries.map(([name]) => name));
  if (cfg.mode === "deterministic") {
    requiredOptions.add("scheduler-threads");
    requiredOptions.add("clock-mode");
  }
  for (const name of requiredOptions) {
    if (!capabilities.options.includes(name)) fail("runtime option unsupported");
  }
  for (const name of positive) {
    if (cfg[name] !== undefined &&
        (!Number.isSafeInteger(capabilities.ceilings?.[name]) ||
         cfg[name] > capabilities.ceilings[name])) fail("host ceiling unavailable or exceeded");
  }
  return cfg;
}
