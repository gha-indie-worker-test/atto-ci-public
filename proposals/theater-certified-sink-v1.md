# Theatre certified journal fencing (candidate integration contract)

Status: draft companion to [keyed identity and placement](theater-keyed-placement-v1.md). No grammar, normative profile, new component repository, or scheduler change.

## Authority boundary

A certificate authorizes installation of one successor placement, not arbitrary invocation, live actor execution, or permission to commit every subsequent effect. The authoritative journal stores the current physical placement and compares identity, owner, epoch, incarnation and exact operation ticket atomically with a mutation. Cached routing is advisory. A certificate for an earlier predecessor must never roll back the installed epoch.

The pilot is per logical actor. Shard-wide authority and multi-key atomic transfer require separate refinement. Production uses the full OAID v1 canonical tuple; the host pilot uses bounded opaque byte keys and does not qualify OAID or tenant authorization.

## Certificate candidate

The fixed-membership pilot uses three pinned Ed25519 public keys, two or three distinct signer indices, and a canonical signed message:

- ASCII domain ATTO_PLACEMENT_CERT_V1 followed by a NUL byte;
- 16-byte cluster identity;
- one-byte key length (1 through 64), followed by opaque logical key bytes;
- seven signed big-endian 64-bit integers: predecessor owner, epoch, incarnation, destination owner, successor epoch, successor incarnation and positive proposal ballot.

The successor epoch and incarnation must each equal their respective predecessor plus one without overflow. This signed-64 pilot encoding is not a ratified ABI or a replacement for the existing unsigned identity and generation contracts. Production must specify versioned membership/configuration identity, canonical OAID, authenticated node identifiers, issuer lifetimes and cross-backend encoding vectors. A majority certificate is valid only under the configured membership; duplicated voter messages never count twice. A signer must durably bind accepted proposals before returning votes; cryptographic verification is not itself consensus.

## Install and commit

Within one transaction at the sink:

1. Read the authoritative predecessor and exact current incarnation.
2. Require sealed admission and zero outstanding operation debt.
3. Validate the certificate against the configured cluster and identity and the exact predecessor and successor.
4. Replace the current owner/epoch/incarnation and enter restoring state.
5. Commit durably before acknowledging installation.

Old owner operations and old certificates fail after installation. A same-host restart still increments epoch and incarnation. Do not admit new operations while restoring. Replay the committed prefix and validate the checkpoint and resulting state before publication. An incomplete or failed transaction must not leave a partial authority update.

Ordinary protected commits require exact incarnation and an admitted ticket, with journal update and ticket settlement in one transaction. This pilot does **not** provide a live quorum/connectivity gate on each commit by the current installed owner. In particular, a majority certificate installed earlier is not evidence of current quorum availability. The existing strict profile's quorum-loss behavior remains unchanged and unqualified: implement the required authoritative connectivity/consensus check with the effect, or explicitly specify a different availability profile. No strict partition-safety claim follows from the pilot alone.

## Retirement and trust

Zero logical debt is necessary but not sufficient for physical retirement. Director must establish physical quiescence (including descendants and independent effect executors) before reusing backing storage; only a trusted retirement receipt can authorize refund of abandoned tickets. A process timeout, lease expiration or certificate does not prove retirement. External effects require their own fenced transaction/outbox or idempotency contract.

No old binary or direct SQL writer may bypass the sink. Updated host constructors reject incompatible database modes, but deployment must exclude older writers and already-open connections. Key material, authenticated transport, quorum reconfiguration and access grants are outside this host reference.

## Evidence and qualification gates

- Conformance #1850: bounded single-slot quorum model, fixed membership.
- Conformance #1852: atomic sink fencing SMT model, authentic majority and exact ticket membership assumed.
- Stage 15 local host pilot: independent Python/Node SQLite sinks with real Ed25519 verification, 24 certified transfers, 192 stale-operation denials, 12 settlement/transfer races and 8 SIGKILL boundaries. Separate reduced loopback pilot: three independent acceptor processes per cluster, two mixed-language configurations, four cross-quorum transfers, four minority prepare denials, sixteen process restarts. Full network matrix not qualified. No production runtime or compiled Atto guest evidence.

Next: wire existing Director lifecycle and actual journal provider to the authority interface. Add durable certificate/installation receipts, production membership and live quorum gate, enforce writer exclusion, and qualify K13-K18 against actual generated guests and runtime fault histories. Do not replace the existing consensus work with a second production authority. All backend production conformance cells remain unqualified.
