# Experimental integer actor initialization

## Backend integration

The existing emit-actor-csharp command now compiles the snapshot fixture and an isolated variant directly through the actor lexer. The generated .NET 10 programs ran locally, including checked integer expressions, private state and startup before DATA. This profile accepts a fixed go message and one reply per actor. NativeAOT qualification is pending.

Run from the checkout root.

```sh
bash compiler/actor-init/native.sh
```

## Initial experimental runner

Generated C# uses ActorRuntime, a bootstrap turn, a readiness task and ActorNativeScalarState. The isolated variant selects ActorKind.Private.

From the repository root, run these commands with Node.js.

```sh
node compiler/actor-init/check.mjs
node compiler/actor-init/compile.mjs compiler/actor-init/snapshot.atto /tmp/worker-output
```

The output must be a new path. This emits intermediate source. Use the parity runner to compile, link and execute it. For restart.atto supply a third path containing a supervisor snapshot such as `{"seed":"40"}`.

The opt-in frontend accepts one schema with 1–256 required int fields, one immutable startup take, a single scalar assignment with up to 64 projections and up to 16 closed spawn sites. The caller supplies integer literals or statically known locals. The String message is unobserved. The second supported shape is the linked counter in restart.atto. No ambient inheritance, general closures, arbitrary handlers or production isolation guarantees. The default compiler entry point is unchanged.

See [the proposed contract](https://github.com/atto-lang/atto-spec/pull/1181) and [shared cases](https://github.com/atto-lang/atto-spec/pull/1182). The matching branch in atto-lang/atto-compilers-parity-testing is `feature/actor-init-int-v1`. Run `python3 actor-init/verify.py --targets net` from that checkout with sibling repositories. The runner checks shared files for drift.
