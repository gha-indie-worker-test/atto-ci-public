# Long-lived channel gateways and worker dispatch v1

**Status: DRAFT TARGET / NOT_BACKEND_VERIFIED.** This proposal composes existing Async TCP (spec chapter 26), ActorGroup/Topic/Subscription (actor-pubsub v1), TCP shared-pool capabilities (common-source), and the existing Java/LLVM/.NET/Wasm socket work. It does not replace those contracts, create a new publisher/subscriber actor kind, or claim that every backend can bind a public TCP listener.

## 1. Problem and design objective

A long-lived client connection and a serverless worker have incompatible lifetimes:

- A TCP/WebSocket connection may remain open for hours and must be serviced by a live process that owns its socket.
- A Lambda or function invocation is ephemeral. It cannot own a socket that must survive invocation termination, and it cannot poll a queue while no invocation is running.
- A pull queue cannot wake a process that does not exist. A managed event-source mapping, push subscription, or resident consumer must detect work and arrange invocation.
- A connection gateway must not hold a synchronous request open while waiting for a worker invocation to start or finish.

Separate the **connection plane** from the **work plane**. The connection plane maintains authenticated sessions and bounded protocol state. The work plane durably admits requests, activates short-lived workers, and routes correlated results back to sessions.

## 2. Actor roles

Do not introduce `define publisher`, `define subscriber`, `define listener actor`, or a special queue-actor declaration. Use ordinary actors plus supervisor-owned transport resources and explicit capabilities.

### 2.1 Listener service

A listener service is a supervisor-owned runtime resource, not an actor turn that can independently bind privileged ports. It:
- binds a configured endpoint after network permission, TLS, and deployment policy admission;
- owns the accept loop and transport readiness registration;
- admits connections only within global and tenant budgets;
- moves each accepted socket into exactly one session owner;
- drains the listener on shutdown while allowing admitted sessions to close or expire under policy.

A serverless function is not the listener service for a connection that must outlive that invocation. A long-running Atto process/container is required for an indefinite raw TCP service.

### 2.2 ConnectionSession actor — one per live physical client connection

A session actor owns one affine connection (or the affine reader/writer halves created by `split()`). It is responsible for:
- handshake, peer authentication and authorization;
- framing, parsing and per-connection sequencing;
- ping/heartbeat and idle policy;
- request-ID assignment and response correlation;
- a bounded outbound queue and one ordered writer;
- disconnect, cancellation and reconnect cleanup.

Raw TCP is one ordered byte stream. It is not safe to let unrelated actors read from the same socket, or to let multiple writers race on it. The session actor (or its trusted transport owner) serializes the stream. Application-level multiplexing requires an explicit framed protocol and stream/request IDs.

### 2.3 ChannelActor — one logical owner per tenant/channel or queue partition

A ChannelActor owns logical channel policy, not client socket descriptors. It may:
- maintain a provider subscription/long-poll consumer while its placement is running;
- receive publication events through a typed `Topic<T>` / `Subscription<T>`;
- map authenticated channel messages to a durable work queue;
- forward worker results to registered session references through bounded envelopes;
- enforce per-channel quotas, routing, ordering, retention and fan-out policy.

A channel actor can serve many session actors. It must not hold a session's socket, TLS keys or mutable write buffer. The session actor can subscribe to the channel actor's typed output or receive routed DATA messages. A channel actor's logical identity does not imply one physical broker socket per client; broker connections are pooled only under the existing trusted TCP-pool contract and protocol-specific multiplexing rules.

### 2.4 Worker / Lambda / function

Workers process one bounded request or batch and return a result/event. The connection gateway does not keep a worker execution alive. A worker does not own the client's TCP connection. It receives:
- an immutable request envelope;
- a request/idempotency key;
- an authenticated tenant/principal context minted by the trusted gateway;
- deadline and cancellation metadata;
- a reply route or durable result destination.

The worker publishes a result to a reply topic/queue or result store. The ChannelActor routes it to the still-live session if the session and connection epoch remain valid. If the session disconnected, the result follows an explicit policy: retain for resume, persist for later retrieval, or expire. Never write to a stale connection reference.

## 3. Request and response lifecycle

1. Listener accepts a connection and creates a new session identity and non-reusable connection epoch.
2. Session authenticates the peer and authorizes a tenant/channel. Client-supplied tenant IDs are hints only; authority comes from verified credentials or a trusted upstream identity.
3. Session decodes a bounded frame and forwards a request to its ChannelActor.
4. ChannelActor admits the request to a durable work queue or durable outbox. **Queue admission is the request-accepted point**, not worker completion.
5. A provider-managed event source (AWS SQS event source mapping, or GCP Pub/Sub push) or a resident puller invokes a worker. No sleeping process is expected to poll.
6. Worker commits its idempotent effect and emits a correlated result/receipt to the reply channel.
7. ChannelActor looks up the session ID and current connection epoch, checks the session is still live, then sends a bounded reply envelope.
8. Session's single writer serializes the frame to the client. A slow client consumes bounded credits; the system stops pulling/forwarding, spills to an explicitly durable store, or disconnects according to policy.
9. On disconnect/restart, the physical socket is gone. A reconnect authenticates again and optionally resumes from a server-issued resume token and sequence cursor. Do not promise transparent TCP migration between instances.

Queue acceptance, worker start, worker completion, reply publication, and client delivery are distinct acknowledgements. Do not collapse them into one "success" bit.

## 4. Envelope and identity requirements

The portable contract in common-source defines the exact encoding. At minimum the logical envelope binds:

- protocol version and message kind;
- server-minted tenant/principal scope (never authority from an untrusted payload);
- logical channel ID and partition/ordering key;
- session ID and non-wrapping connection epoch;
- request ID and idempotency key;
- per-session/client sequence where ordering or resume requires it;
- deadline and cancellation generation;
- bounded payload length and immutable payload bytes;
- correlation ID / reply route.

Credentials, raw socket FDs, TLS key objects, process pointers, callback references, and host runtime objects are never serialized into the envelope.

A session reference is a revocable capability: session ID + generation/epoch + rights + tenant scope. It is not a process address or an arbitrary caller-supplied string. A result from an earlier connection epoch must be rejected after reconnect.

## 5. Delivery, ordering and idempotency

- Baseline durable worker dispatch is at-least-once. Lambda/function invocations and queue deliveries may repeat.
- Use a stable idempotency key per logical request. Workers must make effects idempotent or write a durable effect receipt/outbox atomically with their state transition.
- Distinguish queue-admission receipt, worker-effect receipt, and client-write completion.
- Ordering is scoped and explicit: per channel partition, per session, per request, or unordered. Do not imply a total order across workers.
- A timeout while the worker may still be running is an **uncertain outcome**, not proof of failure. Reconcile by idempotency key before replaying a side effect.
- A reconnect never replays a command by default. Resume cursors may replay results/events only with explicit sequence and deduplication semantics.

## 6. Backpressure and resource budgets

All paths are bounded before allocation. Budgets include:
- physical connections and TLS handshakes globally and per tenant;
- sessions, subscriptions, channel actors and active worker dispatches;
- inbound/outbound bytes, queued frames, outstanding requests and reply backlog;
- broker pull batch, provider push concurrency and retry backlog;
- worker concurrency, deadlines and maximum execution/result size.

TCP flow control is not application backpressure. A successful socket write only means the local transport accepted bytes, not that the client application processed them. A queue acknowledgement only means the message was durably admitted/settled according to that queue's contract.

When a session is slow, stop granting it additional channel credits. Never buffer an unbounded number of worker results in an actor heap. A channel actor must not pull more work than it can route to bounded session/output capacity. For push providers, do not acknowledge a pushed event until it is durably accepted by the next hop; otherwise allow provider redelivery.

## 7. Heartbeats, timeouts, reconnect and drain

- TCP keepalive is a transport liveness mechanism, not an application heartbeat or user-visible ping. It may refresh some network idle tracking but does not prove that the application is healthy.
- Application heartbeats/ping-pong have bounded interval, response deadline and per-tenant/session budget.
- Choose keepalive/heartbeat intervals below the smallest relevant NAT, proxy, load balancer and firewall idle timeout.
- Reconnect uses exponential backoff with jitter and a bounded retry budget; clients must tolerate a connection ending at a configured maximum lifetime.
- Graceful drain stops new accepts, advertises retry/reconnect, stops new queue admissions as configured, drains or persists in-flight work, and waits for physical I/O and buffer pins to quiesce before releasing handles.
- A reconnect may land on a different instance. Session ownership must be restored from a shared registry/store or resume protocol, never inferred from best-effort sticky routing alone.

## 8. Provider deployment profiles

These are deployment choices, not language guarantees.

### AWS

**Raw long-lived TCP:** deploy the Atto listener as a continuously running ECS/Fargate or EKS service behind a Network Load Balancer (NLB). NLB is a TCP front door, not a Lambda process host. Set the TCP idle timeout to the application/network requirement (AWS documents 60–6000 seconds, default 350 seconds) and align the target ENI TCP-established timeout. Use socket/application heartbeats and reconnect regardless.

**Queue-to-worker:** the Atto ChannelActor writes durable work to SQS; an AWS-managed SQS event source mapping invokes Lambda. The listener remains alive independently of Lambda. Worker results go to a reply queue/topic or durable result store, then the channel router delivers them to live sessions.

**Managed WebSocket alternative:** API Gateway WebSocket APIs can remove the need to own the edge socket server, but their documented connection lifetime is at most 2 hours and idle timeout 10 minutes (32 KiB frame, 128 KiB message quotas). Design client reconnect and resume; do not label it an unlimited TCP connection.

### Google Cloud

**Raw long-lived TCP:** use an Atto listener on GKE or Compute Engine behind a suitable external TCP load balancer when arbitrary raw TCP and long-lived sessions are required. Keep a minimum serving capacity; a process scaled to zero cannot accept a socket.

**Bounded WebSocket alternative:** Cloud Run supports WebSockets as long-running HTTP requests, but they remain subject to the service request timeout (currently up to 60 minutes). Session affinity is best-effort and reconnect is required. Google recommends external pub/sub such as Redis Pub/Sub or Firestore realtime updates for cross-instance fanout; do not depend on an in-memory subscription on another Cloud Run instance.

**Queue-to-worker:** the Atto ChannelActor publishes to Pub/Sub. A push subscription can invoke a Cloud Run service/function over HTTPS; successful HTTP response codes acknowledge delivery, while failures/deadline expiry can cause redelivery. Alternatively, a resident consumer can pull, but that consumer must actually be running.

### Platform-neutral profile

Any provider may be used if it supplies an authenticated listener/front door, durable queue, bounded worker invocation, reply route/store, and an observable reconnect/drain policy. Report provider semantics (ordering, retry, retention, max connection age, idle timeout, payload limits) explicitly.

### Queue consumption modes: provider-managed or Atto-resident

There are two valid queue-to-worker paths. They are alternatives for a given subscription/consumer group unless an explicit fanout/competing-consumer design says otherwise.

**Provider-managed activation (preferred for scale-to-zero workers):**
- AWS: ChannelActor publishes to SQS; SQS event source mapping polls and invokes Lambda.
- GCP: ChannelActor publishes to Pub/Sub; authenticated push subscription invokes Cloud Run over HTTPS.
- The Atto ChannelActor need not remain awake to consume that worker queue. It owns the logical routing/request path and reply correlation only.

**Atto-resident pull dispatcher (the specialized listener pattern):**
- Run one long-lived ChannelActor per configured queue/channel/partition or consumer group. It is mostly a bounded passthrough: pull a batch, validate the server-configured route, attach request/idempotency context, dispatch to the worker, and route the result/retry receipt.
- The dispatcher must have an actual running placement while it pulls. A suspended or scale-to-zero actor cannot poll. Deployment policy must keep at least one dispatcher replica, bound the pull batch/in-flight count, and extend the provider visibility/ack lease while forwarding.
- AWS: the ChannelActor long-polls SQS and invokes Lambda asynchronously or dispatches to a worker service. Delete/ack the SQS message only after the next hop has durably accepted it; do not wait synchronously while holding a session socket operation.
- GCP: the ChannelActor pulls Pub/Sub, then dispatches to Cloud Run using an authenticated service identity. ACK the Pub/Sub message only after the durable worker/request handoff succeeds; on known failure, NACK or let the ack deadline expire. Extend ack deadlines only within the bounded in-flight lease budget.
- If the handoff outcome is uncertain, keep/reconcile the idempotency receipt; do not both ACK and blindly replay a potentially committed non-idempotent effect.

The per-channel pull actor may serve many sessions and many requests. It must not create a physical TCP socket per message, own client sockets, or create an unbounded in-memory backlog. A provider-managed trigger and an Atto puller must not independently consume the same subscription unless deliberate competing-consumer semantics are configured.

Control-plane intent distinguishes `aws_sqs_event_source_lambda` / `gcp_pubsub_push_cloud_run` from `aws_sqs_pull_lambda` / `gcp_pubsub_pull_cloud_run`. The latter require `queue_dispatcher_min_replicas >= 1`; provider-managed modes set it to zero. Raw TCP listener replicas are a separate resource budget from queue-dispatcher replicas.

## 9. Backend portability and support reporting

The language contract is portable; capabilities are not identical:
- Java, LLVM, .NET and Forge may provide native server listener profiles after their own accept/readiness/TLS/retirement gates pass.
- Wasm/browser is normally a client/session endpoint or host-mediated WebSocket worker; it cannot pretend to bind an unrestricted public TCP listener.
- Cranelift, Rust and Wasmtime profiles must state which host transport adapter is available. A host adapter is not proof of compiler guest parity.
- Embedded targets need fixed connection counts, static memory, bounded frames and a separately qualified socket/TLS provider; cloud serverless is not an embedded profile.

Unsupported listener binding must fail closed or use an explicitly supplied host listener capability. Do not silently emulate an Internet TCP listener with loopback-only or host-simulated tests.

## 10. Security boundaries

- TLS terminates at an explicitly trusted listener/proxy and the authenticated peer identity is propagated in a verifiable, bounded context. No trust in arbitrary forwarded headers.
- Enforce origin/host allowlists for WebSocket upgrades, mTLS or signed tokens as appropriate, channel authorization and per-tenant quotas.
- Prevent cross-tenant socket, session, reply, resume-token and queue partition reuse.
- Resume tokens are unguessable, short-lived, audience-bound, scope-bound and revocable. Never make them equivalent to actor IDs or tenant IDs.
- Validate lengths before allocation, poison/close on malformed framing, and quarantine ambiguous partial writes.
- No arbitrary worker URL, queue name, channel or destination supplied by untrusted clients. Resolve to supervisor-configured capabilities.

## 11. Verification gates

The shared 20-case registry is in atto-platform-conformance. Every supported backend/provider profile must execute real positive and negative tests for:
- persistent connection across many sequential requests;
- full-duplex read/write ordering without concurrent raw-stream writers;
- worker cold-start and delayed result correlation;
- duplicate delivery / idempotency and uncertain outcomes;
- session reconnect, stale epoch and old reply rejection;
- queue saturation / slow client backpressure;
- idle timeout, keepalive, max connection age and drain;
- cross-tenant isolation and forged session/tenant denial;
- process crash with pending work and recovery;
- real provider-specific deployment semantics.

A source audit, host-only TCP pool test, model, synthetic receipt, or zero-step Actions job is not compiled guest evidence. Publish exact source commit/tree, compiler binary, runtime/provider version, test names, actual stepful receipts and explicit unsupported profiles.

## AttoCo deployment/control-plane companions

- [Control-plane deployment intent v1 — atto-co/atto-cloud-control-plane.rs #10](https://github.com/atto-co/atto-cloud-control-plane.rs/pull/10).
- [Network ingress and drain contract — atto-co/atto-network.rs #5](https://github.com/atto-co/atto-network.rs/pull/5).
- [AWS/GCP IaC deployment blueprints — atto-co/atto-infra #3](https://github.com/atto-co/atto-infra/pull/3).

These are hosted/deployment-layer companions. The portable AttoLang runtime remains locally usable and does not depend on AttoCo cloud control plane to execute.

## 12. Dependencies / non-goals

Composes with:
- [Spec chapter 26: Bytes and Async TCP](../spec/26-bytes-and-async-tcp.md)
- [ActorGroup and typed pub/sub v1](actor-pubsub-v1.md)
- [Common TCP shared-pool capabilities](https://github.com/atto-lang/atto-common-source/blob/main/contracts/v1/TCP_SHARED_POOL_CAPABILITIES_V1.md)
- [Durable activation and mailbox contracts](https://github.com/atto-lang/atto-spec/pull/574)

This proposal does not define a new TCP wire protocol, TLS implementation, provider Terraform module, protocol-specific broker parser, unlimited connection lifetime, exactly-once side effects, or universal socket listener support. Provider adapters and guest execution are follow-up implementation work.
