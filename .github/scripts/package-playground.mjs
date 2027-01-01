import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Every release asset is capped at 1 MiB, except the Rust->Wasm compiler. The
// compiler grows with each admitted language feature (atto-source.rs main is
// already past 1 MiB raw; ~0.35-0.5 MiB gzip as served). It keeps its own
// explicit, still-bounded budget, and the browser still verifies its exact
// SHA-256 pin before running it.
export const MAX_ASSET_BYTES = 1024 * 1024;
export const MAX_COMPILER_BYTES = 4 * 1024 * 1024;
// Owner-supplied classic marks in atto-lang/atto-static-assets are published at
// their exact source size; seven of the thirteen are between 1 and 1.25 MiB.
export const MAX_CORE_LOGO_BYTES = 2 * 1024 * 1024;
export const COMPILER_ASSET = 'public/atto_compiler.wasm';
export function maxAssetBytes(name) {
  if (name === COMPILER_ASSET || name === 'play/' + COMPILER_ASSET) return MAX_COMPILER_BYTES;
  if (name.startsWith('logos/core/')) return MAX_CORE_LOGO_BYTES;
  return MAX_ASSET_BYTES;
}

export const ASSETS = Object.freeze([
  'index.html',
  'styles.css',
  'editor-themes.css',
  'src/editor-themes.js',
  'showcase/index.html',
  'create/index.html',
  'create/styles.css',
  'create/project.js',
  'create/project-backup.js',
  'create/project-save.js',
  'create/project-zip.js',
  'create/project-paths.js',
  'showcase/styles.css',
  'src/app.js',
  'src/editor.js',
  'src/ui.js',
  'src/program-picker.js',
  'src/example-search.js',
  'search/examples.json',
  'search/words.bin',
  'search/LICENSE-model2vec.txt',
  'src/program-library-idb.js',
  'src/saved-programs.js',
  'src/syntax-highlight.js',
  'src/formatter-worker.js',
  'src/formatter-runtime.js',
  'src/formatter-pin.js',
  'src/compiler-pin.js',
  'src/compiler.js',
  'src/compiler-worker.js',
  'src/runner-worker.js',
  'src/guest-import-abi.js',
  'src/actor-host.js',
  'src/actor-abi-version.js',
  'src/wasm-memory-admission.js',
  'src/actor-worker.js',
  'src/guest.js',
  'src/state-runtime.js',
  'src/state-guest-profile.js',
  'src/worker-task.js',
  'src/ores-vm.js',
  'src/ores-scheduler.js',
  'src/ores-reactor.js',
  'src/ores-mailman.js',
  'src/ores-carrier.js',
  'src/ores-carrier-channel.js',
  'public/atto_compiler.wasm',
  'public/atto_compiler.receipt.json',
  'public/oreslang_format.wasm',
  'public/oreslang_format.receipt.json',
  'docs/COMPILER_CONTRACT.md',
  'examples/patterns/command-interface.atto',
  'examples/patterns/observer-subject.atto',
  'examples/patterns/visitor-multi-element.atto',
  'examples/labs/packed-color.atto',
  'examples/labs/permission-mask.atto',
  'examples/labs/ring-buffer.atto',
  'examples/labs/signed-division.atto',
  'examples/labs/short-circuit.atto',
  'examples/labs/saturating-credit.atto',
  'examples/labs/port-result.atto',
  'examples/labs/optional-index.atto',
  'examples/labs/retry-delay.atto',
  'examples/labs/early-exit.atto',
  'examples/labs/capture.atto',
  'examples/labs/discard.atto',
  'examples/labs/loan-scope.atto',
  'examples/labs/snapshot.atto',
  'examples/labs/handoff.atto',
  'examples/labs/constructor.atto',
  'examples/labs/partition.atto',
  'examples/labs/watermark.atto',
  'examples/labs/arena-generation.atto',
  'examples/labs/arena-drain.atto',
  'examples/labs/byte-budget.atto',
  'examples/labs/byte-range.atto',
  'examples/labs/upload-policy.atto',
  'examples/labs/vec-reserve.atto',
  'examples/labs/file-quota.atto',
  'examples/labs/stream-pressure.atto',
  'examples/labs/sample-period.atto',
  'examples/labs/borrow-ranges.atto',
  'examples/labs/fragmentation.atto',
  'examples/labs/partial-write.atto',
  'examples/labs/http-body.atto',
  'examples/labs/dispatch-window.atto',
  'examples/labs/billable-blocks.atto',
  'examples/labs/meter-readers.atto',
  'examples/labs/freight-volume.atto',
  'examples/labs/earliest-train.atto',
  'examples/labs/sensor-offset.atto',
  'examples/labs/seat-allocation.atto',
  'examples/labs/quote-sandbox.atto',
  'examples/programs/gray-code.atto',
  'examples/programs/hamming-distance.atto',
  'examples/programs/bit-reversal.atto',
  'examples/programs/day-of-week.atto',
  'examples/programs/leap-years.atto',
  'examples/programs/shape-areas.atto',
  'examples/programs/pascal-triangle.atto',
  'examples/programs/modular-power.atto',
  'examples/programs/climbing-stairs.atto',
  'examples/programs/subset-sum.atto',
  'examples/programs/cleanup-order.atto',
  'examples/programs/retry-fallback.atto',
  'examples/programs/validation-pipeline.atto',
  'examples/programs/loan-schedule.atto',
  'examples/programs/mandelbrot.atto',
  'examples/programs/stack-machine.atto',
  'examples/programs/matrix-fibonacci.atto',
  'examples/programs/fizzbuzz.atto',
  'examples/programs/fold-with-recur.atto',
  'examples/programs/collatz.atto',
  'examples/programs/gcd-lcm.atto',
  'examples/programs/perfect-numbers.atto',
  'examples/programs/prime-factors.atto',
  'examples/programs/complex-rotation.atto',
  'examples/programs/rational-numbers.atto',
  'examples/programs/newton-sqrt.atto',
  'examples/programs/simpson-integral.atto',
  'examples/programs/token-bucket.atto',
  'examples/programs/ackermann.atto',
  'examples/programs/hanoi.atto',
  'examples/programs/integer-sqrt.atto',
  'examples/programs/n-queens.atto',
  'examples/programs/cellular-automaton.atto',
  'examples/programs/game-of-life.atto',
  'examples/programs/monte-carlo-pi.atto',
  'examples/programs/random-lcg.atto',
  'examples/programs/circuit-breaker.atto',
  'examples/programs/vending-machine.atto',
  'examples/programs/task-fan-out.atto',
  'examples/programs/binary-text.atto',
  'examples/programs/decimal-text.atto',
  'examples/programs/roman-numerals.atto',
  'examples/programs/crc-8.atto',
  'examples/programs/luhn-check.atto',
  'examples/programs/canary-rollout.atto',
  'examples/programs/fencing-token.atto',
  'examples/programs/lamport-clock.atto',
  'examples/programs/rendezvous-routing.atto',
  'examples/programs/state-migration.atto',
  'examples/programs/utf8-width.atto',
  'examples/programs/varint-encoding.atto',
  'examples/programs/websocket-length.atto',
  'examples/programs/fletcher-checksum.atto',
  'examples/programs/checked-narrowing.atto',
  'examples/programs/binary-search-answer.atto',
  'examples/programs/epoch-days.atto',
  'examples/programs/running-variance.atto',
  'examples/patterns/singleton.atto',
  'examples/patterns/factory-method.atto',
  'examples/patterns/abstract-factory.atto',
  'examples/patterns/builder.atto',
  'examples/patterns/prototype.atto',
  'examples/patterns/adapter.atto',
  'examples/patterns/bridge.atto',
  'examples/patterns/composite.atto',
  'examples/patterns/decorator.atto',
  'examples/patterns/facade.atto',
  'examples/patterns/flyweight.atto',
  'examples/patterns/proxy.atto',
  'examples/patterns/chain-of-responsibility.atto',
  'examples/patterns/command.atto',
  'examples/patterns/interpreter.atto',
  'examples/patterns/iterator.atto',
  'examples/patterns/mediator.atto',
  'examples/patterns/memento.atto',
  'examples/patterns/observer.atto',
  'examples/patterns/state.atto',
  'examples/patterns/strategy.atto',
  'examples/patterns/template-method.atto',
  'examples/patterns/visitor.atto',
  'examples/patterns/function-composition.atto',
  'examples/patterns/higher-order-function.atto',
  'examples/patterns/closure.atto',
  'examples/patterns/currying.atto',
  'examples/patterns/functor.atto',
  'examples/patterns/applicative.atto',
  'examples/patterns/monad.atto',
  'examples/patterns/lens.atto',
  'examples/patterns/continuation.atto',
  'examples/patterns/fold.atto',
  'examples/patterns/unfold.atto',
  'examples/patterns/memoization.atto',
  'examples/patterns/separate-code-data.atto',
  'examples/patterns/immutable-transform.atto',
  'examples/patterns/schema-as-data.atto',
  'examples/patterns/array-of-structs.atto',
  'examples/patterns/struct-of-arrays.atto',
  'examples/patterns/array-of-struct-of-arrays.atto',
  'examples/patterns/entity-component-system.atto',
  'examples/patterns/data-pipeline.atto',
  'examples/patterns/spectator.atto',
  'examples/patterns/regulator.atto',
  'examples/patterns/patch.atto',
  'examples/patterns/extension.atto',
  'examples/patterns/heterarchical-design.atto',
  'examples/patterns/logging-aspect.atto',
  'examples/patterns/transaction-aspect.atto',
  'examples/patterns/authorization-aspect.atto',
  'examples/patterns/caching-aspect.atto',
  'examples/patterns/repository.atto',
  'examples/patterns/unit-of-work.atto',
  'examples/patterns/cqrs.atto',
  'examples/patterns/event-sourcing.atto',
  'examples/patterns/saga.atto',
  'examples/patterns/dependency-injection.atto',
  'examples/patterns/ports-adapters.atto',
  'examples/patterns/publish-subscribe.atto',
  'examples/patterns/producer-consumer.atto',
  'examples/patterns/supervision.atto',
  'examples/patterns/backpressure.atto',
  'examples/patterns/retry.atto',
  'examples/patterns/circuit-breaker.atto',
  'examples/actors.atto',
  'examples/classes.atto',
  'examples/conditions.atto',
  'examples/enums.atto',
  'examples/error.atto',
  'examples/fib.atto',
  'examples/hello.atto',
  'examples/overflow.atto',
  'examples/primes.atto',
  'examples/preview/binary-data.atto',
  'examples/preview/bitwise.atto',
  'examples/preview/pointers.atto',
  'examples/preview/pipe-rpipe.atto',
  'examples/preview/functional-pipelines.atto',
  'examples/preview/channel-operators.atto',
  'examples/preview/collections.atto',
  'examples/preview/supervisor-boundaries.atto',
  'examples/preview/nested-actors.atto',
  'examples/preview/http-fs.atto',
  'examples/preview/permissions.atto',
  'examples/preview/actor-isolation.atto',
  'examples/preview/annotations.atto',
  'examples/preview/ownership.atto',
  'examples/preview/typed-messages.atto',
  'examples/preview/error-propagation.atto',
  'examples/preview/pattern-collections.atto',
  'examples/preview/concurrency.atto',
  'examples/preview/boolean-operators.atto',
  'examples/preview/generators.atto',
  'examples/preview/async-iterators.atto',
  'examples/preview/tasks-async.atto',
  'examples/preview/match-values.atto',
  'examples/preview/fib-match.atto',
  'examples/preview/match-types-is.atto',
  'examples/preview/use-using-with.atto',
  'examples/preview/with-scoped-deadlines.atto',
  'examples/preview/with-refined-integers.atto',
  'examples/preview/with-refined-strings.atto',
  'examples/preview/where-generic-future.atto',
  'examples/preview/where-type-bounds.atto',
  'examples/preview/modules.atto',
  'examples/preview/namespaces.atto',
  'examples/preview/contract-class-struct.atto',
  'examples/preview/contract-actor.atto',
  'examples/preview/contract-module.atto',
  'examples/preview/contract-static-class.atto',
  'examples/preview/contract-namespace.atto',
  'examples/preview/actor-receiver-methods.atto',
  'examples/preview/stdio-channels.atto',
  'examples/preview/traits-interfaces.atto',
  'examples/preview/diamond-inheritance.atto',
  'examples/preview/diamond-override-annotation.atto',
  'examples/preview/classes-deferred-final.atto',
  'examples/preview/data-shapes.atto',
  'examples/preview/effects.atto',
  'examples/preview/lexical-scope-pure.atto',
  'examples/preview/suspends.atto',
  'examples/preview/nio-reactor.atto',
  'examples/preview/mutex-locks.atto',
  'examples/preview/mutable-state.atto',
  'examples/preview/state-containers.atto',
  'examples/preview/borrow-checking.atto',
  'examples/preview/borrow-arc-send-atomic-box.atto',
  'examples/preview/dyn-interfaces.atto',
  'examples/preview/box-ownership.atto',
  'examples/preview/arc-sharing.atto',
  'examples/preview/sends-capabilities.atto',
  'examples/preview/atomic-ordering.atto',
  'examples/preview/weak-pin-lifetimes.atto',
  'examples/preview/borrow-typed.atto',
  'examples/preview/borrow-lifetimes.atto',
  'examples/preview/borrow-mut.atto',
  'examples/preview/borrow-disjoint-fields.atto',
  'examples/preview/borrow-nll-control-flow.atto',
  'examples/preview/borrow-method-effects.atto',
  'examples/preview/borrow-actor-state-projections.atto',
  'examples/preview/borrow-actor-named-receivers.atto',
  'examples/preview/borrow-suspension.atto',
  'examples/preview/sendable-serializable.atto',
  'examples/preview/freeze-share.atto',
  'examples/preview/copy-deep-copy.atto',
  'examples/preview/shared-rwlock.atto',
  'examples/preview/guard.atto',
  'examples/preview/ifnot-unless-guard.atto',
  'examples/preview/lambdas.atto',
  'examples/preview/lambdas-advanced.atto',
  'examples/preview/closures-functors.atto',
  'examples/preview/routine.atto',
  'examples/preview/callable-body-styles.atto',
  'examples/preview/visibility-modifiers.atto',
  'examples/preview/function-pipeline.atto',
  'examples/preview/actor-pipeline.atto',
  'examples/preview/supervisor-mailbox.atto',
  'examples/preview/trap.atto',
  'examples/preview/trap-result.atto',
  'examples/preview/defer-recover.atto',
  'examples/preview/result-option.atto',
  'examples/preview/result-option-end.atto',
  'examples/preview/channel-bounded.atto',
  'examples/preview/channel-probe.atto',
  'examples/preview/channel-unbounded.atto',
  'examples/preview/rx-observable.atto',
  'examples/preview/rx-interop.atto',
  'examples/preview/annotations-override.atto',
  'examples/preview/result-explicit-capture.atto',
  'examples/preview/result-patterns-typed.atto',
  'examples/preview/typed-actor-messaging.atto',
  'examples/preview/unary-actor-replies.atto',
  'examples/preview/caret-return.atto',
  'examples/preview/conditional-return.atto',
  'examples/preview/optional-omittable.atto',
  'examples/preview/susp-shorthand.atto',
  'examples/preview/timers-sleep.atto',
  'examples/preview/symbols.atto',
  'examples/preview/generic-defaults.atto',
  'examples/preview/collection-factories.atto',
  'examples/preview/local-mutability.atto',
  'examples/preview/sealed-classes.atto',
  'examples/preview/typeof-operator.atto',
  'examples/preview/ffi-aot.atto',
  'examples/preview/error-traits.atto',
  'examples/preview/enum-methods.atto',
  'examples/preview/lambda-delimiters.atto',
  'examples/preview/generic-inference-ascription.atto',
  'examples/preview/typed-match-select.atto',
  'examples/preview/static-select-plans.atto',
  'examples/preview/dynamic-select-plans.atto',
  'examples/preview/package-namespace-imports.atto',
  'examples/preview/return-first-signatures.atto',
  'examples/preview/operator-spellings.atto',
  'examples/preview/checked-arithmetic-division.atto',
  'examples/preview/actor-pipeline-bang-aliases.atto',
  'examples/preview/actor-lifecycle-ready.atto',
  'examples/preview/actor-pipe-without-ready.atto',
  'examples/preview/data-oriented-layouts.atto',
  'examples/preview/pkg-import-forms.atto',
  'examples/preview/core-alloc-stdlib.atto',
  'examples/preview/collections-inline-literals.atto',
  'examples/preview/collection-literal-shapes.atto',
  'examples/preview/immutable-vector-const.atto',
  'examples/preview/immutable-vector-updates.atto',
  'examples/preview/immutable-vector-rebinding.atto',
  'examples/preview/immutable-list.atto',
  'examples/preview/immutable-map-set.atto',
  'examples/preview/immutable-collection-pipelines.atto',
  'examples/preview/struct-record-pair-entry.atto',
  'examples/preview/browser-websocket-client.atto',
  'examples/preview/javascript-package-interop.atto',
  'examples/preview/result-question-mark.atto',
  'examples/preview/exception-unwind-hooks.atto',
  'examples/preview/typed-supervisor-notices.atto',
  'examples/preview/ownership-bang-operators.atto',
  'examples/preview/tenantvm-capability-boundaries.atto',
  'examples/preview/async-select-cancellation.atto',
  'examples/preview/gpu-simd-collections.atto',
  'examples/preview/copy-doublebang-flat-guest.atto',
  'examples/preview/return-first-arrow-guest.atto',
  'examples/preview/lambda-delimiters-guest.atto',
  'examples/preview/collection-layout-soa-guest.atto',
  'examples/preview/collection-layout-aos-guest.atto',
  'examples/preview/collection-layout-aosoa-guest.atto',
  'examples/preview/caret-return-guest.atto',
  'examples/preview/result-guard-guest.atto',
  'examples/preview/nested-option-result-guest.atto',
  'examples/preview/borrow-nll-copy-guest.atto',
  // Only six reviewed browser-side architecture files may ship.
  'architecture/index.html',
  'architecture/styles.css',
  'architecture/data.js',
  'architecture/app.js',
  'architecture/receipt.js',
  'architecture/probe-worker.js',
]);

// Only these rendered, reviewed documentation assets may accompany the protected
// playground release. Never package arbitrary Jekyll output or source files.
export function validateBrandSvg(source,name) {
  const reject=()=>{throw new Error("Unsafe Atto brand SVG: "+name)};
  if(!["assets/atto-logo.svg","assets/atto-mark.svg"].includes(name)||
     typeof source!=="string"||source.length>16000||
     !/^\s*<svg\b/.test(source)||!/<\/svg>\s*$/.test(source)||
     /<!|<\?|&|url\s*\(|@import|javascript\s*:|data\s*:/i.test(source))reject();
  const allowed={svg:["xmlns","viewBox","role","aria-labelledby"],title:["id"],desc:["id"],rect:["x","y","width","height","rx","fill"],path:["fill","fill-rule","d"]};
  const opened=[];
  for(const m of source.matchAll(/<\s*(\/?)([a-z][a-z0-9-]*)([^<>]*)>/gi)){
    const closing=m[1]==="/",tag=m[2],raw=m[3];
    if(!Object.hasOwn(allowed,tag))reject();
    if(closing){if(raw.trim())reject();continue;}
    opened.push(tag);
    const attrSrc=raw.replace(/\/\s*$/,""),rx=/\s+([a-z][\w:-]*)="([^"]*)"/gi;
    const attrs=[...attrSrc.matchAll(rx)];
    if(attrSrc.replace(rx,"").trim())reject();
    const seen=new Set();
    for(const a of attrs){
      const key=a[1],value=a[2];
      if(seen.has(key)||!allowed[tag].includes(key)||/[<>&]/.test(value))reject();
      seen.add(key);
      if(key==="fill"&&!["#0b1a34","#7175fb","#fff"].includes(value))reject();
      if(key==="fill-rule"&&value!=="evenodd")reject();
      if(key==="xmlns"&&value!=="http://www.w3.org/2000/svg")reject();
      if(key==="role"&&value!=="img")reject();
      if(key==="d"&&(!value.startsWith("M")||!/^[MZLHVCSQTAmlhvcsqta0-9,.\s+\-]+$/.test(value)))reject();
    }
    if(tag==="svg"&&(!seen.has("xmlns")||!seen.has("viewBox")||!seen.has("role")))reject();
    if(tag==="path"&&(!seen.has("fill")||!seen.has("d")))reject();
  }
  for(const [tag,count] of [["svg",1],["title",1],["desc",1],["rect",name.endsWith("mark.svg")?1:0]]){
    if(opened.filter(x=>x===tag).length!==count)reject();
  }
  if(opened.filter(x=>x==="path").length!==2)reject();
  const rest=source.replace(/<(title|desc)\b[^>]*>[^<]*<\/\1>/g,"").replace(/<\s*\/?[a-z][a-z0-9-]*[^<>]*>/gi,"").trim();
  if(rest)reject();
  const vb=source.match(/\bviewBox="([^"]+)"/)?.[1]?.trim().split(/\s+/).map(Number);
  if(!vb||vb.length!==4||!vb.every(Number.isFinite)||vb[2]<=0||vb[3]<=0)reject();
  if(name.endsWith("mark.svg")&&vb[2]!==vb[3])reject();
  return true;
}


/** Approved PNG derivatives of the Atto wordmark, pinned to exact bytes. */
export function validateBrandPng(bytes, name) {
  const pinned = {
    'assets/atto-logo-blue.png': [384,384,8,'682bd83cbb0a46aba74ae28e540a52620c9f18599cbd605a08c4eeafd5875022'],
    'assets/favicon-32x32.png': [32,32,8,'96b3b3557a6eafc087aac2cb9e542bfc8fd9f78ef1d61638d44bea141b51f116'],
    'assets/apple-touch-icon.png': [180,180,8,'5c8feb054476c0d833bac6c6c37f8ac99dad2b7d7a886f99d120cab9fd891725'],
    'assets/atto-social-preview.png': [1200,630,8,'3d0c25493a41ed2197d9882c3c943b02fba9c27f20a14241c4e6331c334b5af7']
  }[name];
  if (!pinned || !Buffer.isBuffer(bytes) || bytes.length < 70 ||
      bytes.length > 200000 ||
      bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii',12,16) !== 'IHDR' ||
      bytes.readUInt32BE(16) !== pinned[0] || bytes.readUInt32BE(20) !== pinned[1] ||
      bytes.readUInt8(24) !== pinned[2] || ![2,3,6].includes(bytes.readUInt8(25)) ||
      bytes.readUInt32BE(bytes.length-12) !== 0 ||
      bytes.toString('ascii',bytes.length-8,bytes.length-4) !== 'IEND' ||
      createHash('sha256').update(bytes).digest('hex') !== pinned[3]) {
    throw new Error('Invalid or altered Atto brand PNG: ' + name);
  }
}

/**
 * Owner-supplied wordmark gallery PNGs. Every file is pinned to exact bytes and
 * dimensions so the gallery cannot silently ship an altered or substituted
 * image, and the public page can only reference reviewed artwork.
 */
export const LOGO_PNGS = Object.freeze({
  'logos/core/atto-1.png': [2172, 724, 'eb15442ca7dc8b7b311abf7f87e1c293f7ecb64912ec13194df42e67fc2053d8'],
  'logos/core/atto-2.png': [2172, 724, 'd45bd9561342148b3c70d5020059063dd5ad33394e870936b88c185589187151'],
  'logos/core/atto-black.png': [1254, 1254, '2ad063b7e8846a860958c98f67515b5c1cf07165349d81fb3729cbc8eee6a6c1'],
  'logos/core/atto-blue.png': [1254, 1254, 'f5e3222bcc961da54c88dce1e3db0ddbb514ac5b712199dedd38b6e9793728ea'],
  'logos/core/atto-bluewhite.png': [2172, 724, '0641a630219c7607140681de0e1a04c1373db9383f2f1189b2545dac8b461298'],
  'logos/core/atto-gray-images.png': [1254, 1254, 'b596600098c1572350acb03da369699c0a909a341361c89658fe4027ec9cab19'],
  'logos/core/atto-gray.png': [1254, 1254, 'e285b6c99b1299ed7963512c6a65af5567e56330aa15154fdb5f5ec10e35f743'],
  'logos/core/atto-grr.png': [2172, 724, '9e91f713e7dfbd4d175d092949772b4e35959633b2f6579aa03f5ccf808ab4a0'],
  'logos/core/atto-red-blue.png': [1254, 1254, '6927670f51afd5fdb0250df93a4e6035e7fafcf646cadd99ed9dda340e746fde'],
  'logos/core/atto-red.png': [1536, 1024, 'd1e94e8fb7dfc5b8dc0b0a8ae737ef915323fa5e9d653f95dc8381a9cf5ace3b'],
  'logos/core/atto-white-red.png': [1254, 1254, 'bbce589c12112b75dde48a27b6ba7cb54c1a335adf1bd071e6c60ccd5e36c5d0'],
  'logos/core/atto-y.png': [2172, 724, 'eb4d5740b2266bba2145053cb11b05f882a9a7bbcd8f90b127ccb725d5fe2853'],
  'logos/core/atto.png': [1254, 1254, '2ab46525be6fe642908588e24c27ac3b9dc9c9a4c9d3dd6b6740153fcb6a139e'],
  'logos/landscape/atto-audiowide-lilac-lime.png': [1920, 768, '2858e2e8e2567d767c3bef0cb4d3d2ddff87e3a0059183493ee077929d34eb92'],
  'logos/landscape/atto-baloo-2-forest-apricot.png': [1920, 768, '736579c45990b25d3d29425f944068c24980191b22cc5215e1ba75a40cdfe735'],
  'logos/landscape/atto-barlow-condensed-coral-peach.png': [1920, 768, 'ddda51b282678cbb3b8b442549d93591f6184b2681828400587faee9fceba070'],
  'logos/landscape/atto-bricolage-grotesque-lagoon-copper.png': [1920, 768, '9321fe26a9cd6caee5abd74dd642da46d741874abc5bfb9bfcaa1af4e57ac890'],
  'logos/landscape/atto-dela-gothic-one-gold-steel-blue.png': [1920, 768, 'a6e1f5e83d558ac0590773070d2f63e952dcfcf2333fc5f8a2525c86005304a2'],
  'logos/landscape/atto-fraunces-plum-orange.png': [1920, 768, '4afc6a7ad6491bdbea0d564742e503592ec6ee51ddbacafba7bd01b2213887c3'],
  'logos/landscape/atto-kanit-orchid-pink.png': [1920, 768, 'afc5f789374f7617b5e637e220ae0757c0a6fa76fc71d8501884404fd2223d16'],
  'logos/landscape/atto-lilita-one-raspberry-violet.png': [1920, 768, '6c56b8fb5d918f6819639140159bef3f36938bc9b834cfba4f8f945bc0a5435b'],
  'logos/landscape/atto-orbitron-aqua-rose.png': [1920, 768, '7710467d5687e5a9e9aa0129807ec230a6be2f03b36bb36d2cf5b08d3d654ea4'],
  'logos/landscape/atto-rajdhani-cobalt-tangerine.png': [1920, 768, '5e8799db98400ad0a62fad16f96a73ebe85a44ef505cb68d64b26e6120eca1eb'],
  'logos/landscape/atto-roboto-slab-oxblood-mauve.png': [1920, 768, 'e1b474b5e8cb5a9e500781569e1df70c38b631fddeb687342ae7a49f2a158cfe'],
  'logos/landscape/atto-rowdies-amethyst-fuchsia.png': [1920, 768, 'c77e103a5dd0ba2c16a35415d32020f28ea4026e359bb7778b8fc9d4df7b3913'],
  'logos/landscape/atto-rubik-ink-vermilion.png': [1920, 768, 'c94a7ae06400cc6f6629eb29dd1d00ab92f2d4e8ffe23febf8a73db018d4be5d'],
  'logos/landscape/atto-saira-stencil-one-silver-cyan.png': [1920, 768, '00d205f75bac4377473792f6f73b8637dc7f8547dbe53f1e4f9f570152e8946d'],
  'logos/landscape/atto-space-mono-pistachio-lemon.png': [1920, 768, 'bfabdd6eb0cbd556d69366fca5e6c83a5809c1cad26d59f29c6fb70e62c9d2eb'],
  'logos/landscape/atto-unbounded-ember-amber.png': [1920, 768, 'e7668df2fd16fa533b547f68413288b9bf2e77eddfa16521d8d557a0160b99b5'],
  'logos/square/atto-audiowide-lilac-lime.png': [1280, 1280, 'a22a9f77d858bfd27e104a03e965c79f30250565e4ae04ed416e6fbe5967b4f2'],
  'logos/square/atto-baloo-2-forest-apricot.png': [1280, 1280, '489735f6bb95a0df322804e3d2090e07b77c0c3b23354817e26f9a3fadc6e68a'],
  'logos/square/atto-barlow-condensed-coral-peach.png': [1280, 1280, '512a1771caa13d61bc01c34fd0ce53cd9804b11a4d29093cc701e18d5d521782'],
  'logos/square/atto-bricolage-grotesque-lagoon-copper.png': [1280, 1280, '966b67e583ade19a90f488105337aab83da112947088acd1c911e09a8b6733d6'],
  'logos/square/atto-dela-gothic-one-gold-steel-blue.png': [1280, 1280, '0e15224305e3e64404ecc2c115bd94e7be4a72019424a7cf446c8c20edfed206'],
  'logos/square/atto-fraunces-plum-orange.png': [1280, 1280, '2d506d810c32f9d344023d84bc12e8fb887c7f1768e2e396d8a1e9ac65946199'],
  'logos/square/atto-kanit-orchid-pink.png': [1280, 1280, 'f2f93311bc169e0923669842bf94d97368507bf2545eebb2099dae7cb874a0f4'],
  'logos/square/atto-lilita-one-raspberry-violet.png': [1280, 1280, 'e0ee92accfb269dfdd22743f46052822e093158565ed09355e5fe27e4bb2c594'],
  'logos/square/atto-orbitron-aqua-rose.png': [1280, 1280, 'f88c7d028db85721b3a1f0a2074d45e3df543d39a0d224ea4c6be15ce9f32861'],
  'logos/square/atto-rajdhani-cobalt-tangerine.png': [1280, 1280, '0c61f393f019a84ea5cf6a2b1c44cb7bacb77736772d5e28aae17345e882fd07'],
  'logos/square/atto-roboto-slab-oxblood-mauve.png': [1280, 1280, '85696aa4a620378cdd9f333c4f6429f58749ee730068a2d1bb2756ea9770c989'],
  'logos/square/atto-rowdies-amethyst-fuchsia.png': [1280, 1280, '5966536ee265cdeacb828c40b2625d763255eaa4463b7c8743e851cb5b18f2c5'],
  'logos/square/atto-rubik-ink-vermilion.png': [1280, 1280, 'cc140ccd78bc1db5d14a76b4d526ff14a0f3a87c7f573f4f69589b177a212b6d'],
  'logos/square/atto-saira-stencil-one-silver-cyan.png': [1280, 1280, 'f2d33318c1a729272b312b3d70b9cb98aee4874580a3fec3b8382f3789691183'],
  'logos/square/atto-space-mono-pistachio-lemon.png': [1280, 1280, 'b7ff2050329c1c58dfdc3f59b9b683633857e3b2400f55f102b8ab2daf87c416'],
  'logos/square/atto-unbounded-ember-amber.png': [1280, 1280, '59ab39cd4659626fb4aece733809fb8c6567ed926ed481435700f3b79ad04faf'],
});

export function validateLogoPng(bytes, name) {
  const pinned = LOGO_PNGS[name];
  if (!pinned || !Buffer.isBuffer(bytes) || bytes.length < 70 ||
      bytes.length > maxAssetBytes(name) ||
      bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii',12,16) !== 'IHDR' ||
      bytes.readUInt32BE(16) !== pinned[0] || bytes.readUInt32BE(20) !== pinned[1] ||
      ![2,3,6].includes(bytes.readUInt8(25)) ||
      bytes.readUInt32BE(bytes.length-12) !== 0 ||
      bytes.toString('ascii',bytes.length-8,bytes.length-4) !== 'IEND' ||
      createHash('sha256').update(bytes).digest('hex') !== pinned[2]) {
    throw new Error('Invalid or altered Atto wordmark PNG: ' + name);
  }
}

export const PUBLICATION_ASSETS = Object.freeze([
  'index.html',
  'blog/index.html',
  'blog/five-benefits-of-actors.html',
  'atto-the-pl/index.html',
  'comparisons/index.html',
  'comparisons/comparisons.css',
  'contributing/index.html',
  // Reviewed presentation assets, never an entire directory wildcard.
  'deck/index.html',
  'deck/deck.css',
  'deck/deck.js',
  'slideshow/index.html',
  'slideshow/slideshow.css',
  'slideshow/slideshow.js',
  'slideshow/logo-atto-1.png',
  'slideshow/logo-atto-2.png',
  'slideshow/logo-atto-red-blue.png',
  'slideshow/logo-atto-bluewhite.png',
  'slideshow-2/index.html',
  'slideshow-2/slideshow.css',
  'slideshow-2/slideshow.js',
  'quiz/index.html',
  'quiz/quiz.css',
  'quiz/quiz.js',
  'quiz/actor-execution.svg',
  'quiz/rebind.svg',
  'quiz/tenant-security.svg',
  'survey/index.html',
  'survey/survey.css',
  'survey/survey.js',
  'assets/site.css',
  'assets/contributing.css',
  'assets/contributing-search.js',
  'assets/atto-logo-blue.png',
  'assets/atto-logo.svg',
  'assets/atto-mark.svg',
  'assets/favicon-32x32.png',
  'assets/apple-touch-icon.png',
  'assets/atto-social-preview.png',
  'whitepapers/index.html',
  'whitepapers/README.html',
  'whitepapers/STATUS.html',
  'whitepapers/AUDIT.html',
  'whitepapers/assets/css/whitepapers.css',
  'whitepapers/01-language-design.html',
  'whitepapers/02-compiler-architecture.html',
  'whitepapers/03-memory-ownership-and-zero-gc.html',
  'whitepapers/04-actor-runtime-and-concurrency.html',
  'whitepapers/05-portable-aot-and-backends.html',
  'whitepapers/06-type-system-and-static-guarantees.html',
  'whitepapers/07-execution-context-and-scheduling.html',
  'whitepapers/08-durable-actors-and-hot-upgrades.html',
  'whitepapers/09-multi-tenant-isolation-and-security.html',
  'whitepapers/10-performance-and-conformance.html',
  'whitepapers/11-async-programming-and-structured-concurrency.html',
  'whitepapers/assets/01-semantic-layers.svg',
  'whitepapers/assets/02-compiler-pipeline.svg',
  'whitepapers/assets/03-memory-ownership.svg',
  'whitepapers/assets/04-actor-runtime.svg',
  'whitepapers/assets/05-backend-conformance.svg',
  'whitepapers/assets/06-type-guarantees.svg',
  'whitepapers/assets/07-execution-context.svg',
  'whitepapers/assets/08-hot-upgrade.svg',
  'whitepapers/assets/09-tenant-security.svg',
  'whitepapers/assets/10-performance-evidence.svg',
  'whitepapers/assets/11-structured-concurrency.svg',
  'whitepapers/12-standard-library.html',
  'whitepapers/13-compile-time-programming.html',
  'whitepapers/14-browser-execution.html',
  'whitepapers/15-mobile-desktop.html',
  'whitepapers/16-distributed-actor-services.html',
  'whitepapers/17-atto-theatre.html',
  'whitepapers/18-distributed-state.html',
  'whitepapers/19-event-sourcing-cqrs.html',
  'whitepapers/20-location-transparent-actors.html',
  'whitepapers/21-fault-tolerance.html',
  'whitepapers/22-actor-modular-monolith.html',
  'whitepapers/23-cpu-cache-locality.html',
  'whitepapers/24-data-oriented-layouts.html',
  'whitepapers/25-deterministic-reclamation.html',
  'whitepapers/26-numa-affinity.html',
  'whitepapers/27-flattened-value-types.html',
  'whitepapers/28-tail-latency.html',
  'whitepapers/29-escape-analysis.html',
  'whitepapers/30-correct-by-construction.html',
  'whitepapers/31-ownership-verification.html',
  'whitepapers/32-verified-scheduling.html',
  'whitepapers/33-deadlock-concurrency.html',
  'whitepapers/34-safe-arithmetic.html',
  'whitepapers/35-translation-validation.html',
  'whitepapers/36-safety-critical.html',
  'whitepapers/37-platform-engineering.html',
  'whitepapers/38-actor-orchestration.html',
  'whitepapers/39-actor-observability.html',
  'whitepapers/40-serverless-actors.html',
  'whitepapers/41-backpressure.html',
  'whitepapers/42-resource-accounting.html',
  'whitepapers/43-rolling-upgrades.html',
  'whitepapers/44-ai-assisted-engineering.html',
  'whitepapers/45-semantic-indexing.html',
  'whitepapers/46-polyglot-proxy-actors.html',
  'whitepapers/47-durable-ai-agents.html',
  'whitepapers/48-incremental-compilation.html',
  'whitepapers/49-financial-systems.html',
  'whitepapers/50-embedded-state.html',
  'whitepapers/51-avoid-cpu-cache-thrashing.html',
  'whitepapers/52-custom-heap-allocations.html',
  'whitepapers/53-atto-index-rs.html',
  'whitepapers/54-vs-rust.html',
  'whitepapers/55-vs-go.html',
  'whitepapers/56-vs-java.html',
  'whitepapers/57-vs-erlang.html',
  'whitepapers/58-vs-elixir.html',
  'whitepapers/59-vs-pony.html',
  'whitepapers/60-vs-zig.html',
  'whitepapers/61-vs-cpp.html',
  'whitepapers/62-vs-akka.html',
  'whitepapers/63-vs-vertx.html',
  'whitepapers/64-vs-orleans.html',
  'whitepapers/65-vs-kubernetes.html',
  'whitepapers/66-vs-seastar.html',
  'whitepapers/67-vs-temporal.html',
  'whitepapers/68-vs-ray.html',
  'whitepapers/69-rapid-actor-deployment.html',
  'whitepapers/70-par-inspired-actor-protocols.html',
  'whitepapers/71-actor-boundary-law.html',
  'whitepapers/assets/12-standard-library.svg',
  'whitepapers/assets/13-compile-time-programming.svg',
  'whitepapers/assets/14-browser-execution.svg',
  'whitepapers/assets/15-mobile-desktop.svg',
  'whitepapers/assets/17-atto-theatre.svg',
  'whitepapers/assets/18-distributed-state.svg',
  'whitepapers/assets/19-event-sourcing-cqrs.svg',
  'whitepapers/assets/20-location-transparent-actors.svg',
  'whitepapers/assets/21-fault-tolerance.svg',
  'whitepapers/assets/22-actor-modular-monolith.svg',
  'whitepapers/assets/23-cpu-cache-locality.svg',
  'whitepapers/assets/24-data-oriented-layouts.svg',
  'whitepapers/assets/25-deterministic-reclamation.svg',
  'whitepapers/assets/26-numa-affinity.svg',
  'whitepapers/assets/27-flattened-value-types.svg',
  'whitepapers/assets/28-tail-latency.svg',
  'whitepapers/assets/29-escape-analysis.svg',
  'whitepapers/assets/30-correct-by-construction.svg',
  'whitepapers/assets/31-ownership-verification.svg',
  'whitepapers/assets/32-verified-scheduling.svg',
  'whitepapers/assets/33-deadlock-concurrency.svg',
  'whitepapers/assets/34-safe-arithmetic.svg',
  'whitepapers/assets/35-translation-validation.svg',
  'whitepapers/assets/36-safety-critical.svg',
  'whitepapers/assets/37-platform-engineering.svg',
  'whitepapers/assets/38-actor-orchestration.svg',
  'whitepapers/assets/39-actor-observability.svg',
  'whitepapers/assets/40-serverless-actors.svg',
  'whitepapers/assets/41-backpressure.svg',
  'whitepapers/assets/42-resource-accounting.svg',
  'whitepapers/assets/43-rolling-upgrades.svg',
  'whitepapers/assets/44-ai-assisted-engineering.svg',
  'whitepapers/assets/45-semantic-indexing.svg',
  'whitepapers/assets/46-polyglot-proxy-actors.svg',
  'whitepapers/assets/47-durable-ai-agents.svg',
  'whitepapers/assets/48-incremental-compilation.svg',
  'whitepapers/assets/49-financial-systems.svg',
  'whitepapers/assets/50-embedded-state.svg',
  'whitepapers/assets/51-avoid-cpu-cache-thrashing.svg',
  'whitepapers/assets/52-custom-heap-allocations.svg',
  'whitepapers/assets/53-atto-index-rs.svg',
  'whitepapers/assets/54-vs-rust.svg',
  'whitepapers/assets/55-vs-go.svg',
  'whitepapers/assets/56-vs-java.svg',
  'whitepapers/assets/57-vs-erlang.svg',
  'whitepapers/assets/58-vs-elixir.svg',
  'whitepapers/assets/59-vs-pony.svg',
  'whitepapers/assets/60-vs-zig.svg',
  'whitepapers/assets/61-vs-cpp.svg',
  'whitepapers/assets/62-vs-akka.svg',
  'whitepapers/assets/63-vs-vertx.svg',
  'whitepapers/assets/64-vs-orleans.svg',
  'whitepapers/assets/65-vs-kubernetes.svg',
  'whitepapers/assets/66-vs-seastar.svg',
  'whitepapers/assets/67-vs-temporal.svg',
  'whitepapers/assets/68-vs-ray.svg',
  'whitepapers/assets/69-rapid-actor-deployment.svg',
  'whitepapers/assets/70-par-inspired-actor-protocols.svg',
  'whitepapers/assets/70-par-progress-boundary.svg',
  'whitepapers/assets/71-actor-boundary-law.svg',
  'whitepapers/assets/71-invalidation-boundaries.svg',
  'whitepapers/assets/71-verification-boundary.svg',
  // Owner-supplied wordmark gallery: one reviewed index, one stylesheet and the
  // 16 square + 16 landscape PNGs, each pinned by validateLogoPng.
  'logos/index.html',
  'logos/logos.css',
  'logos/core/atto-1.png',
  'logos/core/atto-2.png',
  'logos/core/atto-black.png',
  'logos/core/atto-blue.png',
  'logos/core/atto-bluewhite.png',
  'logos/core/atto-gray-images.png',
  'logos/core/atto-gray.png',
  'logos/core/atto-grr.png',
  'logos/core/atto-red-blue.png',
  'logos/core/atto-red.png',
  'logos/core/atto-white-red.png',
  'logos/core/atto-y.png',
  'logos/core/atto.png',
  'logos/landscape/atto-audiowide-lilac-lime.png',
  'logos/landscape/atto-baloo-2-forest-apricot.png',
  'logos/landscape/atto-barlow-condensed-coral-peach.png',
  'logos/landscape/atto-bricolage-grotesque-lagoon-copper.png',
  'logos/landscape/atto-dela-gothic-one-gold-steel-blue.png',
  'logos/landscape/atto-fraunces-plum-orange.png',
  'logos/landscape/atto-kanit-orchid-pink.png',
  'logos/landscape/atto-lilita-one-raspberry-violet.png',
  'logos/landscape/atto-orbitron-aqua-rose.png',
  'logos/landscape/atto-rajdhani-cobalt-tangerine.png',
  'logos/landscape/atto-roboto-slab-oxblood-mauve.png',
  'logos/landscape/atto-rowdies-amethyst-fuchsia.png',
  'logos/landscape/atto-rubik-ink-vermilion.png',
  'logos/landscape/atto-saira-stencil-one-silver-cyan.png',
  'logos/landscape/atto-space-mono-pistachio-lemon.png',
  'logos/landscape/atto-unbounded-ember-amber.png',
  'logos/square/atto-audiowide-lilac-lime.png',
  'logos/square/atto-baloo-2-forest-apricot.png',
  'logos/square/atto-barlow-condensed-coral-peach.png',
  'logos/square/atto-bricolage-grotesque-lagoon-copper.png',
  'logos/square/atto-dela-gothic-one-gold-steel-blue.png',
  'logos/square/atto-fraunces-plum-orange.png',
  'logos/square/atto-kanit-orchid-pink.png',
  'logos/square/atto-lilita-one-raspberry-violet.png',
  'logos/square/atto-orbitron-aqua-rose.png',
  'logos/square/atto-rajdhani-cobalt-tangerine.png',
  'logos/square/atto-roboto-slab-oxblood-mauve.png',
  'logos/square/atto-rowdies-amethyst-fuchsia.png',
  'logos/square/atto-rubik-ink-vermilion.png',
  'logos/square/atto-saira-stencil-one-silver-cyan.png',
  'logos/square/atto-space-mono-pistachio-lemon.png',
  'logos/square/atto-unbounded-ember-amber.png',
]);

/**
 * Defense in depth: the allowlist is reviewed source, but never let an accidental
 * traversal, private source path or duplicate name turn it into a file-copy
 * primitive. Validate BEFORE reading inputs or removing the prior destination.
 */
export function validateReleasePaths(playAssets = ASSETS, publicationAssets = PUBLICATION_ASSETS) {
  for (const [scope, names] of [['play', playAssets], ['publication', publicationAssets]]) {
    if (!Array.isArray(names) || new Set(names).size !== names.length) {
      throw new Error('Duplicate or malformed release allowlist: ' + scope);
    }
    for (const name of names) {
      if (typeof name !== 'string' ||
          !name.split('/').every(part => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part)) ||
          /(?:^|\/)(?:tests|tools|scripts|node_modules)(?:\/|$)/.test(name) ||
          /(?:^|\/)(?:package(?:-lock)?\.json|BUILD_RECEIPT\.md)$/.test(name) ||
          (scope === 'publication' && (name === 'play' || name.startsWith('play/') ||
            name === 'release-manifest.json'))) {
        throw new Error('Unsafe release asset path: ' + String(name));
      }
    }
  }
}

export async function packagePlayground({
  root = fileURLToPath(new URL('../../play/', import.meta.url)),
  outputRoot = fileURLToPath(new URL('../../', import.meta.url)),
  approvedSha256 = null,
  sourceCommit = null,
  renderedSiteRoot = null
} = {}) {
  validateReleasePaths();
  const source = resolve(root), workspace = resolve(outputRoot), destination = join(workspace, '_site');
  if (source !== join(workspace, 'play')) throw new Error('Unexpected public source directory');
  if (sourceCommit !== null && !/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error('Invalid release commit');
  // An allowlisted child may appear regular when a symlinked source root is
  // followed by lstat/readFile. Refuse the root before reading any asset.
  const sourceStat = await lstat(source);
  if (!sourceStat.isDirectory() || sourceStat.isSymbolicLink()) {
    throw new Error('Release source root must be a real directory');
  }
  if (typeof renderedSiteRoot !== 'string' || !renderedSiteRoot) {
    throw new Error('Reviewed Jekyll publication build is required');
  }
  const rendered = resolve(renderedSiteRoot);
  if (!rendered.startsWith(workspace + '/') || rendered === destination || rendered.startsWith(destination + '/')) {
    throw new Error('Rendered publication root must be a separate workspace directory');
  }
  const renderedStat = await lstat(rendered);
  if (!renderedStat.isDirectory() || renderedStat.isSymbolicLink()) {
    throw new Error('Rendered publication root must be a real directory');
  }
  const entries = [];
  for (const name of ASSETS) {
    let current = source;
    const segments = name.split('/');
    for (let i = 0; i < segments.length; i++) {
      current = join(current, segments[i]);
      const stat = await lstat(current);
      if (stat.isSymbolicLink()) throw new Error('Refusing symlink in release asset: ' + name);
      if (i === segments.length-1 ? !stat.isFile() : !stat.isDirectory()) throw new Error('Not a regular asset: ' + name);
    }
    const bytes = await readFile(current);
    if (!bytes.length || bytes.length > maxAssetBytes(name)) throw new Error('Invalid asset size: ' + name);
    entries.push({name, bytes});
  }
  const publicationEntries = [];
  for (const name of PUBLICATION_ASSETS) {
    let current = rendered;
    const segments = name.split('/');
    for (let i = 0; i < segments.length; i++) {
      current = join(current, segments[i]);
      const stat = await lstat(current);
      if (stat.isSymbolicLink()) throw new Error('Refusing publication symlink: ' + name);
      if (i === segments.length - 1 ? !stat.isFile() : !stat.isDirectory()) {
        throw new Error('Not a regular publication asset: ' + name);
      }
    }
    const bytes = await readFile(current);
    if (!bytes.length || bytes.length > maxAssetBytes(name)) throw new Error('Invalid publication asset size: ' + name);
    if (name.startsWith('assets/') && name.endsWith('.png')) validateBrandPng(bytes,name);
    if (name.startsWith('logos/') && name.endsWith('.png')) validateLogoPng(bytes,name);
    const content = bytes.toString('utf8');
    let releaseBytes = bytes;
    if (name.endsWith('.html')) {
      // The default Jekyll theme adds AnchorJS plus an inline initializer to
      // the rendered root page. The protected release serves a static homepage:
      // remove every script element from root HTML, then assert no executable
      // HTML remains. Never strip scripts from the white-paper pages; reject
      // unexpected active markup there instead.
      let inspected = content;
      if (name === 'index.html') {
        inspected = inspected.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_tag, attrs, payload) => {
          if (/\btype\s*=\s*["']application\/ld\+json["']/i.test(attrs)) JSON.parse(payload);
          return '';
        });
        // Jekyll's theme stylesheet is not part of the separate protected
        // playground artifact. Use the allowlisted local marketing CSS
        // instead of allowing broken or remote stylesheet references.
        inspected = inspected.replace(/<link\b[^>]*\brel\s*=\s*["']stylesheet["'][^>]*>/gi, '');
        if (!/<\/head\s*>/i.test(inspected)) {
          throw new Error('Publication root must contain a head element');
        }
        inspected = inspected.replace(/<\/head\s*>/i,
          '<link rel="stylesheet" href="/assets/site.css">\n</head>');
      }
      // Preserve exactly one reviewed local script for slide navigation.
      // All other publication pages remain strictly script-free.
      let validationHtml = inspected;
      if (name === 'deck/index.html') {
        const trustedTag = '<script src="./deck.js" defer></script>';
        if (inspected.split(trustedTag).length !== 2) {
          throw new Error('Missing or duplicate deck entry script');
        }
        validationHtml = inspected.replace(trustedTag, '');
      }
      if (name === 'slideshow/index.html') {
        const trustedTag = '<script src="./slideshow.js" defer></script>';
        if (inspected.split(trustedTag).length !== 2) throw new Error('Missing or duplicate slideshow entry script');
        validationHtml = inspected.replace(trustedTag, '');
      }
      if (name === 'slideshow-2/index.html') {
        const trustedTag = '<script src="./slideshow.js" defer></script>';
        if (inspected.split(trustedTag).length !== 2) throw new Error('Missing or duplicate slideshow-2 entry script');
        validationHtml = inspected.replace(trustedTag, '');
      }
      if (name === 'quiz/index.html') {
        const trustedTag = '<script defer src="quiz.js"></script>';
        if (inspected.split(trustedTag).length !== 2) throw new Error('Missing or duplicate quiz entry script');
        validationHtml = inspected.replace(trustedTag, '');
      }
      if (name === 'survey/index.html') {
        const trustedTag = '<script src="./survey.js" defer></script>';
        if (inspected.split(trustedTag).length !== 2) throw new Error('Missing or duplicate survey entry script');
        validationHtml = inspected.replace(trustedTag, '');
      }
      if (name === 'contributing/index.html') {
        const trustedTag = '<script src="../assets/contributing-search.js" defer></script>';
        if (inspected.split(trustedTag).length !== 2) throw new Error('Missing or duplicate contributing entry script');
        validationHtml = inspected.replace(trustedTag, '');
      }
      if (!/^<!doctype html>/i.test(validationHtml.trimStart()) ||
          /<script\b|<iframe\b|<object\b|<embed\b/i.test(validationHtml) ||
          /<[^>]+\bon[a-z]+\s*=/i.test(validationHtml) ||
          /javascript\s*:/i.test(validationHtml)) {
        throw new Error('Unsafe or malformed static publication HTML: ' + name);
      }
      releaseBytes = Buffer.from(inspected, 'utf8');
    } else if (name.endsWith('.svg')) {
      if (name === 'assets/atto-logo.svg' || name === 'assets/atto-mark.svg') {
        validateBrandSvg(content, name);
      }
      if (!/<svg\b/.test(content) || !/<title\b/.test(content) || !/<desc\b/.test(content) ||
          /<script\b|<foreignObject\b|(?:href|xlink:href)\s*=|<iframe\b|<[^>]+\bon[a-z]+\s*=|javascript\s*:/i.test(content)) {
        throw new Error('Unsafe publication SVG: ' + name);
      }
    } else if (name.endsWith('.css')) {
      if (/@import\b|url\s*\(/i.test(content)) throw new Error('External CSS dependency is forbidden: ' + name);
    } else if (name.endsWith('.js')) {
      // Restrict executable website JS to this audited, small, offline-only file.
      if (!['deck/deck.js','slideshow/slideshow.js','slideshow-2/slideshow.js','survey/survey.js','assets/contributing-search.js','quiz/quiz.js'].includes(name) || bytes.length > (name === 'quiz/quiz.js' ? 288 * 1024 : 16384) ||
          /\b(?:eval|Function)\s*\(|document\.write\s*\(|\.innerHTML\s*=|\bfetch\s*\(|XMLHttpRequest|WebSocket|\bimport\s*\(/.test(content)) {
        throw new Error('Unsafe publication script: ' + name);
      }
    }
    publicationEntries.push({name, bytes: releaseBytes});
  }
  const byName = n => entries.find(e => e.name === n).bytes;
  const wasm = byName('public/atto_compiler.wasm');
  const receipt = JSON.parse(byName('public/atto_compiler.receipt.json').toString('utf8'));
  const actual = createHash('sha256').update(wasm).digest('hex');
  const pin = byName('src/compiler-pin.js').toString('utf8');
  if (receipt.schema !== 'atto.browser.compiler.vendor.v1' ||
      receipt.compiler_sha256 !== actual || receipt.compiler_bytes !== wasm.length ||
      !pin.includes("COMPILER_SHA256 = '" + actual + "'") ||
      !pin.includes('COMPILER_BYTES = ' + wasm.length) ||
      !WebAssembly.validate(wasm)) throw new Error('Compiler binary/receipt/pin verification failed');
  const mod = new WebAssembly.Module(wasm);
  if (WebAssembly.Module.imports(mod).length) throw new Error('Public compiler must have no imports');
  const formatter=byName('public/oreslang_format.wasm');
  const fmtReceipt=JSON.parse(byName('public/oreslang_format.receipt.json').toString('utf8'));
  const fmtHash=createHash('sha256').update(formatter).digest('hex');
  const fmtPin=byName('src/formatter-pin.js').toString('utf8');
  if (!WebAssembly.validate(formatter) ||
      fmtReceipt.schema!=='atto.browser.formatter.vendor.v1' ||
      fmtReceipt.wasm_sha256!==fmtHash ||
      fmtReceipt.wasm_bytes!==formatter.length ||
      !fmtPin.includes("FORMATTER_SHA256 = '" + fmtHash + "'") ||
      !fmtPin.includes('FORMATTER_BYTES = ' + formatter.length) ||
      !fmtPin.includes("FORMATTER_SOURCE_COMMIT = '" + fmtReceipt.source_head + "'")) {
    throw new Error('Formatter binary/receipt/pin verification failed');
  }
  const formatterMod=new WebAssembly.Module(formatter);
  if(WebAssembly.Module.imports(formatterMod).length) throw new Error('Formatter must have no imports');
  for(const name of ['memory','oresfmt_alloc','oresfmt_free','oresfmt_format']) {
    if(!WebAssembly.Module.exports(formatterMod).some(x=>x.name===name))
      throw new Error('Formatter export missing: '+name);
  }
  if (approvedSha256 !== null && (
      !/^[a-f0-9]{64}$/.test(approvedSha256) || approvedSha256 !== actual)) {
    throw new Error('Public compiler SHA-256 has not been approved');
  }
  const prior = await lstat(destination).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  if (prior?.isSymbolicLink()) throw new Error('Release destination must not be a symlink');
  await rm(destination, { recursive: true, force: true });
  const paths = {};
  for (const entry of entries) {
    const relative = 'play/' + entry.name;
    const target = join(destination, relative);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, entry.bytes, {flag:'wx'});
    paths[relative] = {size:entry.bytes.length, sha256:createHash('sha256').update(entry.bytes).digest('hex')};
  }
  for (const entry of publicationEntries) {
    const relative = entry.name;
    const target = join(destination, relative);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, entry.bytes, {flag:'wx'});
    paths[relative] = {size:entry.bytes.length, sha256:createHash('sha256').update(entry.bytes).digest('hex')};
  }
  const manifest = {schema:1, source_commit:sourceCommit, compiler_sha256:actual, assets:paths};
  await writeFile(join(destination,'release-manifest.json'), JSON.stringify(manifest,null,2)+'\n', {flag:'wx'});
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = await packagePlayground({
    sourceCommit:process.env.SOURCE_COMMIT || null,
    approvedSha256:process.env.APPROVED_COMPILER_SHA256 || null,
    renderedSiteRoot:process.env.ATTO_RENDERED_SITE_ROOT || null
  });
  console.log('PASS: staged ' + Object.keys(manifest.assets).length + ' allowlisted assets, digest ' + manifest.compiler_sha256);
}
