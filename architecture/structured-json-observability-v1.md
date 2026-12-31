# Structured JSON observability v1

Status: proposed release target, not implementation certification. Companion to [compiler diagnostics v1](../language/compiler-diagnostics-v1.md), [source identity and tracing](../spec/27-telemetry-source-identity-and-tracing.md), existing actor trace context and actor trace v2 contracts, and [crash diagnostics proposal #548](https://github.com/atto-lang/atto-spec/pull/548). This is an export profile, not a replacement for those formats, CONTROL messages, typed guest errors, or complete crash bundles.

## Output interfaces

- Compiler: retain the diagnostic JSONL profile from the companion document and its stable codes/spans; never mix runtime events into that stream.
- Runtime: proposed opt-in `atto run --log-format=jsonl --trace=on`, with independent trace sampling and sink authorization. stderr or an explicitly selected telemetry sink; stdout stays application-owned. No interleaved text banners or ANSI; each record is a single UTF-8 JSON object followed by LF (strict profile excludes CRLF separators). A JSON array is suitable for offline export, not the live stream. OTLP export is a separate adapter, not a claim that this JSON is OTLP.
- Error construction (Result/Err, throw, raise, panic) remains independent of telemetry. Recoverable errors may be exported explicitly; do not log every Err automatically. Logging failure never changes a guest result, scheduling, CONTROL admission or supervisor action.
- Use a bounded, preallocated binary/event buffer on zero-GC actor paths; serialize JSON in a collector outside the critical path. Nonblocking offer, bounded loss accounting, no guest allocation, blocking I/O, callbacks or stack walking in emergency capture. Fatal-signal paths cannot promise JSON emission or durability; serialize safe captured evidence later when possible.

## Runtime record profile

Schema identifier `atto.observability.v1`. Required common fields: schema, kind, runtime_id, boot_id, build_id, code_generation_id, seq, trace_id, span_id, routine_id, site_id, actor_id, actor_generation. Use explicit null for unavailable optional identity, and never manufacture context. Sequence is a canonical unsigned 64-bit decimal string (no leading zeroes except zero), scoped to one runtime/boot stream; no wrap or cross-machine ordering. IDs are opaque ASCII tokens matching [A-Za-z0-9_.-]{1,128} except build_id (64 lowercase hex SHA-256), trace_id (32 nonzero lowercase hex), span_id (16 nonzero lowercase hex), routine_id (rid_ plus 32 lowercase hex) and site_id (sid_ plus 32 lowercase hex). Static identities never substitute for runtime trace/span IDs. Trace/span and actor/generation are paired; actor generation is a positive uint64 decimal string. A new boot or generation never inherits stale identity.

First interoperable subset:
- `error`: code (registered runtime code; candidate ATTO-R-ACTOR-PANIC or ATTO-R-IO), severity=error, message (bounded sanitized human text), frames (max 32), frames_complete (boolean). Each frame contains routine_id and site_id (nullable) and code_generation_id. Symbolization requires exact build and generation mapping. A missing frame is not evidence that no caller exists. Host addresses/raw stack dumps are excluded.
- `span_start` / `span_end`: name (max 256 UTF-8 bytes, sanitized), parent_span_id (nullable; same trace only, never self), links (max 32 trace/span pairs; actor message fanout defaults to links), and for end, outcome=ok/error/cancelled/unknown. A span end without a start may reflect loss; never invent an outcome. Parent/link context is correlation, not authorization.
- `loss`: dropped (positive uint64 decimal string); signals incomplete observations. A stream gap, missing end, interrupted write or loss record forbids a completeness claim. Loss counters cannot wrap silently; saturation must be explicit in a later version or the stream must terminate as incomplete.
- Timestamp, metrics, arbitrary attributes, message IDs, causal error chains and richer spans are extension gates; never smuggle them into free-form text or treat wall time as happens-before. The initial strict profile rejects unknown fields; negotiate a new version/profile before adding fields.

Example error record (formatted for readability; wire is one line):
```json
{"schema":"atto.observability.v1","kind":"error","runtime_id":"runtime-1","boot_id":"boot-1","build_id":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","code_generation_id":"1","seq":"42","trace_id":"0123456789abcdef0123456789abcdef","span_id":"0123456789abcdef","routine_id":null,"site_id":null,"actor_id":"worker-12","actor_generation":"3","code":"ATTO-R-ACTOR-PANIC","severity":"error","message":"Actor failed.","frames":[],"frames_complete":false}
```

## Limits and trust

Reject duplicate keys, malformed UTF-8, BOM, unsupported schema, truncated records, unknown fields in this strict subset, nonfinite numbers and ambiguous IDs. The shared v1 wire grammar accepts only canonical nonnegative safe-integer JSON numbers; counters use decimal strings, so exponent/fractional/rounding aliases are rejected. Maximum record 64 KiB excluding LF; maximum JSON nesting depth 16; message 4096 UTF-8 bytes; no terminal controls or unpaired surrogates. A bounded offline test chunk is max 1 MiB and 256 records; long-running collectors use incremental framing with independently bounded queues, not unbounded accumulation. Validate before forwarding; malformed input is not evidence. JSON escaping prevents line injection but does not redact secrets.

Default metadata-only export; names/messages must come from approved templates or policy-sanitized fields. Do not include payloads, credentials, environment, absolute source paths or arbitrary actor state. Local tenant authorization, export destination, retention and sampling policy govern export independently of incoming trace flags. Do not join identities across unauthorized tenants. Trace context is immutable through suspension, copied across actors, and propagated using the existing W3C context profile; no trace ID grants capabilities. Collector/export policy must be tested separately.

## Conformance and evidence

Host tests exercise strict raw JSON framing, duplicate keys, UTF-8, identity domains, numeric boundaries, loss and unknown fields. Runtime conformance must additionally execute paired real guest scenarios (successful span, error, recovery, actor restart, hot upgrade, mailbox fan-out, slow exporter, overflow, denied export, crash truncation), bind exact source/executable/build/generation, and separately prove bounded recording and no allocation/blocking on actor paths. Compare normalized records and causality, not host stack text or scheduling order. Every backend remains NOT_EXECUTED until qualified. The existing actor trace v2 complete-run receipt is a different evidence format; telemetry loss cannot certify its invariants.

## Shared machine-readable diagnostic registry

The proposed [diagnostic registry v1](../contracts/diagnostic-registry-v1.json) is the canonical code/domain/phase/source-rejection mapping for these companion contracts. The conformance repository pins identical registry bytes (Git blob `357476343e5cabaef04a254c5506fa6c2077e3e4`). A code's domain and phase cannot be inferred from localized text. Registry changes must update the pin and compatibility mappings together; a runtime, capability, internal or I/O failure never qualifies as a source rejection. The registry is a proposed contract, not evidence of implemented backend support.
