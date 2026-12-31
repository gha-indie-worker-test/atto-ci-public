# Hosted HTTP/1.1 byte response and bounded origin pool v1

**Status: proposed additive target for review.** This specifies the byte-stream
and explicit pooling surface left open by
[hosted asynchronous std.http](hosted-async-http-fs-v1.md). The initial
executable profile is plain HTTP/1.1 bodyless GET to an explicitly granted
numeric loopback origin. Existing TLS, DNS and redirect contracts are separate.
Points listed under [open questions](#open-questions) are not decided here.
This document certifies no backend.

## Source surface

```atto
import namespace http as client from std.http;

pub susp fnc main(): int {
  val configured = client.configure_pool("http://127.0.0.1:18081",
    8, 32, 5000, 60000, 10000);
  if configured.is_err() do return 2; fi
  val response = await client.request("GET", "http://127.0.0.1:18081/blob",
    Array.of(Tuple.of("Accept-Encoding", "identity")));
  val body = response.take_body();
  let int received = 0;
  do match await body.read_chunk(8192) over
    on Some(chunk) -> { set received <- chunk.size(); }
    on None -> { set received <- 0; }
  end
  await body.close();
  await response.close();
  return received;
}
```

The explicit namespace import resolves the hosted built-in selector.
`configure_pool(String origin, int max_connections, int max_waiters, int
idle_ms, int max_age_ms, int timeout_ms) -> Result<void, Error>` is an
ordinary checked root operation before the first request. It atomically
installs one immutable per-origin policy, opens no socket, rejects invalid
bounds or duplicate configuration and does not grant network authority.
The tenant is the one the host authenticates for the calling root; it is
never a guest argument.

`request(String method, String url, Array<(String,String)> headers)` is
a suspending ordinary throwing operation returning an owned `HttpResponse`.
It may be called from any suspending root or actor that holds the authority,
as `http.get` may in the parent contract. A backend that admits fewer callers
must reject the others at compile time and report a partial profile.
It does not follow redirects or automatically retry. A valid non-success
status is a response. Header tuples are validated before I/O with checked
ownership of the request data during suspension. The provider owns authority,
framing and hop-by-hop fields. It must reject these guest-supplied names,
compared case-insensitively, before any I/O: `Host`, `Content-Length`,
`Transfer-Encoding`, `Connection`, `Keep-Alive`, `Proxy-Connection`, `TE`,
`Trailer` and `Upgrade`.

A response exposes its actual final `status`.
`header_values(String name) -> Array<String>` returns an owned,
case-insensitive-name, ordered snapshot retaining duplicates. The response
owns its body until the one successful `take_body() -> HttpBodyStream`
transition. A second extraction fails with a typed consumed-body error.
`response.text()` from the parent contract and `take_body()` consume the same
body, so whichever runs second fails with that error.

`await stream.read_chunk(int maximum) -> Option<Bytes>` requires a positive
maximum at most 8192 in this bounded profile. As for `FileStream.read_chunk`,
`Some(chunk)` holds an owned, non-empty [`Bytes`](../spec/26-bytes-and-async-tcp.md)
value and `None` means EOF only. For a declared length or chunked body, `None`
means that the framing was verified complete. For an EOF-delimited body it
means only that the peer closed, so truncation cannot be detected.
No UTF-8 decode, normalization or decompression occurs in this byte path.
A stream admits one outstanding read. The deadline below covers body reads.

The native candidate lanes currently return `Array<int>`, one integer 0
through 255 per byte, with an empty array at EOF. That is a transitional form,
like the legacy `List<int>` forms in chapter 26. A backend offering it must
report it as such and must not claim this stream contract.

Both stream and response have suspending idempotent `close()` operations.
Closing an unextracted response retires its body lease. What closing the
response does to an already extracted stream is open; portable source closes
the stream first. Leaving scope on any path, including a throw, retires an
unclosed response or stream under structured cleanup. Closing an incomplete
body discards the connection; a completed body may release a clean reusable
lease. Old capabilities must not act on a new connection incarnation.

A binary downstream `HttpExchange.respond_bytes(status, media, bytes)`
uses the existing checked exchange and the exact bytes of an owned `Bytes`
operand, which is moved. The transitional form takes the `Array<int>` above
and must validate each element. The provider must own or synchronously copy a
bounded body before the caller may suspend; no writable loan to caller storage
escapes the call. Failure after commitment aborts the exchange without
inventing a successful complete response.

## Pool and admission

- The root policy is per exact origin and tenant. Connections have exclusive,
  generation-fenced leases, and at most the configured total live connections
  (leased, opening or idle). A pending connection attempt reserves a slot;
  failed opening releases exactly that reservation.
- Bound queued admissions by `max_waiters`. Full admission returns a typed
  ordinary resource-limit failure before allocating another waiter. Waiting
  is FIFO within the origin. Deadline or cancellation removes the waiter
  and reserves no later connection.
- A request timeout is elapsed time from the `request` call. It spans
  admission, all transport operations and every body read until the lease
  closes, including time the guest spends between reads. Expiry retires the
  lease and fails the pending or next operation with a typed ordinary error.
- Idle and connection age use a monotonic clock; time or generation expiry is
  checked before reuse. Expired idle leases close, and expired leased connections
  retire when returned. Revocation retires affected entries.
- Reuse requires verified complete framing and no transport failure,
  cancellation, connection-close instruction, unexplained extra bytes or
  stale generation. EOF-delimited bodies are not reusable. An unexpected
  stale socket fails that request without retry.
- Timers and readiness use the root VM carrier scheduler. Network connect,
  read and write park the owning continuation when needed. There is no
  dedicated reactor/mailman thread or per-connection blocking worker.
  Stop/cancel physically retires active operations and socket leases before
  actor/tenant authority is released.

## Framing and capabilities

The narrow profile accepts explicitly granted numeric loopback HTTP authority.
Unsupported schemes or authorities fail before socket admission. Verify
connect authority before socket creation and on lease checkout, including
pooled sockets; revocation prevents later reuse.

[Hosted permission policy](host-permissions-v1.md) governs the grants.
`--allow-net=HOST:PORT` is the network grant and authorizes outbound connects
to that scope. A launcher must not reinterpret it as listen-only. `--deny-net`
overrides every network allow, including the narrower forms below.

This document proposes two narrower allow flags for that surface:
`--allow-net-connect=HOST:PORT` grants only outbound connects and
`--allow-net-listen=HOST:PORT` grants only listening. Neither implies the
other. They are not yet part of the permission policy's flag list, under which
an unknown flag fails closed; until they are added there, only a launcher that
declares this proposed profile may accept them.

Validate HTTP/1.1 request/response grammar and finite header count/byte limits
before publishing metadata. Reject ambiguous framing (conflicting or duplicate
content lengths, unsupported transfer encodings, simultaneous length and
transfer encoding); enforce exact length or verified chunked terminator and
trailers with bounded buffers. Premature EOF of a declared length or chunked
body is a typed transport failure. Never reuse a connection whose remaining
framing is ambiguous. Enforce independent bounded total body/metadata work
and checked resource quotas. Source can enforce a smaller logical limit before
downstream commitment. Application-specific route, status-acceptance and media
policy belong in guest code.

Ordinary recoverable admission/I/O/framing failures belong to the existing
typed `Error` subclasses and may be observed through `trap! await`.
Cancellation, panic and security traps preserve their existing effects and
structured-retirement contracts.

## Open questions

1. **Closing the response after `take_body()`.** Either the response closes only
   its metadata and the stream stays usable, or it retires the shared lease and
   the next `read_chunk` fails. Both native candidates do the second. The two
   agree when the stream is closed first, so portable source must do that.
2. **Pool bounds.** The permitted ranges are not fixed. The candidates agree on
   1 to 64 connections, 0 to 128 waiters, `timeout_ms` from 1 to 120000,
   `idle_ms` of at least 1 and `max_age_ms` not below `idle_ms`. They differ on
   the largest `idle_ms` (600000 in .NET, 3600000 in LLVM), the largest
   `max_age_ms` (3600000 and 86400000) and the number of origins (8 and 64).
3. **Body and header bounds.** Finite bounds are required, but their values are
   not fixed. LLVM caps a response body at 8 MiB and the response head at 64 KiB;
   .NET caps the head at 8 KiB and has no total body cap, which does not meet
   the requirement above.
4. **Unconfigured origins.** Whether `request` fails for an origin with no
   configured pool, or uses a default policy, is not fixed.
5. **Configuration shape.** `configure_pool` takes five positional integers and
   returns a `Result`, while the parent contract's operations throw. A record
   or named arguments, and one failure style, remain to be chosen.

## Executed conformance obligations

Require actual compiled native source, real numeric loopback sockets and
explicit grants. Cover duplicate-preserving headers, exact binary and empty
bodies, single extraction, extraction after `text()`, close/cancel, response timeout, missing connect
permission with zero origin accepts, each rejected request header, valid length and chunked framing,
ambiguous/truncated responses, stale socket handling without retry, actual
connection reuse and idle retirement, bounded opening/waiting and physical
drain. Record exact compiler, specification, demo and provider identities and
carrier counts. Model/reference evidence supports the contract; execution
requires actual compiled guests.
