import { createHash } from 'node:crypto';

const HEX40 = /^[0-9a-f]{40}$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CASE_PREFIX = 'fixtures/full-aot/';

export function gitBlobSha(bytes) {
  const payload = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return createHash('sha1')
    .update(Buffer.from('blob ' + payload.length + '\0'))
    .update(payload).digest('hex');
}

// Version 1 has a fixed corpus. A future corpus change needs an explicit
// version/pin review rather than silently changing the test oracle.
const CASE_PINS = new Map([
  [
    "scalar-42",
    "checked-arithmetic",
    "compiled_guest",
    "fixtures/full-aot/positive/scalar-42.atto",
    "f4019bfe9bd6a14ff909107222aeb356e747527a",
    "42"
  ],
  [
    "recursive-55",
    "static-module-graph",
    "compiled_guest",
    "fixtures/full-aot/positive/recursive-55.atto",
    "25f9488b3cc3f7be7b08cf8fa62076de54054a4a",
    "55"
  ],
  [
    "closure-42",
    "closures-and-llambdas",
    "compiled_guest",
    "fixtures/full-aot/positive/closure-42.atto",
    "6bd62139c8f22a2106665775f55af3acd5c0f3c2",
    "42"
  ],
  [
    "option-55",
    "option-result-adt",
    "compiled_guest",
    "fixtures/full-aot/positive/option-55.atto",
    "1248620260d67264e129a452159605cc8364d0ec",
    "55"
  ],
  [
    "no-runtime-eval",
    "runtime-eval-source-compilation",
    "no_artifact",
    "fixtures/full-aot/negative/runtime-eval.atto",
    "c1ae5624cf87344b2733ae77135b576046fd6389",
    null
  ],
  [
    "no-runtime-source-compiler",
    "runtime-eval-source-compilation",
    "no_artifact",
    "fixtures/full-aot/negative/runtime-source-compile.atto",
    "30c5f0a5ded031339a5a668fe86b9c8bf18d434d",
    null
  ],
  [
    "no-arbitrary-reflection",
    "runtime-reflection-over-arbitrary-types",
    "no_artifact",
    "fixtures/full-aot/negative/reflect-call.atto",
    "541ce9f085950fe0119ea602b325004b4d7a1061",
    null
  ],
  [
    "no-dynamic-native-symbol",
    "unrestricted-runtime-code-loading",
    "no_artifact",
    "fixtures/full-aot/negative/load-symbol.atto",
    "d5256d1e3ec3c03914297c891cbe495b3db34288",
    null
  ],
  [
    "no-runtime-type-construction",
    "runtime-reflection-over-arbitrary-types",
    "no_artifact",
    "fixtures/full-aot/negative/new-type.atto",
    "5d5b5760f65fc91aef1f1811fa20206004e6a4e0",
    null
  ]
].map(row => [row[0], row.slice(1)]));
const EVIDENCE_PINS = ["compiler_source_head_sha","compiler_source_tree_sha","compiler_executable_sha256","fixture_blob_sha","guest_module_sha256","guest_executed","runtime_engine_jit_policy","actual_invocation"];

export function validateContract(manifest) {
  if (manifest?.schema !== 'atto.full-aot-executable-gates.v1' ||
      manifest.version !== 1 || manifest.status !== 'NOT_EXECUTED_ALL_BACKENDS') {
    throw new Error('invalid or promoted full-AOT contract status/schema');
  }
  const expectedProfiles = {
    "rust-source-wasm": [
      "rs",
      "webassembly-module"
    ],
    "llvm-native": [
      "llvm",
      "native-executable"
    ],
    "graal-native-image": [
      "java",
      "native-image"
    ],
    "net-native": [
      "net",
      "native-executable"
    ],
    "forge-native": [
      "forge",
      "native-executable"
    ],
    "wasm-precompiled": [
      "wasm",
      "precompiled-native-wasm"
    ],
    "rust-native": [
      "rs",
      "native-executable"
    ],
    "cranelift-native": [
      "cranelift",
      "native-executable"
    ]
  };
  const profiles = manifest.profiles;
  if (!profiles || typeof profiles !== 'object' || Array.isArray(profiles) ||
      Object.keys(profiles).length !== Object.keys(expectedProfiles).length ||
      !Object.keys(expectedProfiles).every(name => Object.hasOwn(profiles, name))) {
    throw new Error('expected exactly eight declared AOT profile types');
  }
  for (const [name, [backend, artifactKind]] of Object.entries(expectedProfiles)) {
    const profile = profiles[name];
    if (!profile || profile.status !== 'not_executed' || profile.aot_source_lowering !== true ||
        profile.backend !== backend || profile.artifact_kind !== artifactKind) {
      throw new Error('invalid or self-certified profile ' + name);
    }
    if (name === 'rust-source-wasm') {
      if (profile.full_native_aot !== false || profile.runtime_engine_jit !== 'engine-dependent') {
        throw new Error('browser Wasm may use an engine JIT; cannot claim native AOT');
      }
    } else if (profile.full_native_aot !== true || profile.runtime_engine_jit !== 'forbidden') {
      throw new Error(name + ': native AOT requires no runtime JIT dependency');
    }
  }
  if (!Array.isArray(manifest.cases) || manifest.cases.length !== 9) {
    throw new Error('expected four guest and five rejection fixtures');
  }
  const seen = new Set();
  const paths = new Set();
  let positives = 0, negatives = 0;
  for (const c of manifest.cases) {
    if (!c || !ID.test(c.id) || !ID.test(c.feature_id) ||
        seen.has(c.id) || paths.has(c.fixture)) {
      throw new Error('invalid/duplicate AOT case or fixture');
    }
    const pin = CASE_PINS.get(c.id);
    if (!pin || pin[0] !== c.feature_id || pin[1] !== c.kind ||
        pin[2] !== c.fixture || pin[3] !== c.git_blob_sha ||
        pin[4] !== (c.expected_main_i64 ?? null)) {
      throw new Error('AOT case identity/oracle differs from v1 corpus: ' + c.id);
    }
    seen.add(c.id);
    paths.add(c.fixture);
    if (c.status !== 'not_executed') throw new Error('source case cannot self-certify');
    if (!HEX40.test(c.git_blob_sha) || typeof c.fixture !== 'string' ||
        !c.fixture.startsWith(CASE_PREFIX) ||
        c.fixture.includes('..') || c.fixture.includes('\\') ||
        !c.fixture.endsWith('.atto')) {
      throw new Error('non-canonical or unpinned AOT fixture');
    }
    if (c.kind === 'compiled_guest') {
      if (!c.fixture.startsWith(CASE_PREFIX + 'positive/') ||
          !/^-?\d+$/.test(c.expected_main_i64 ?? '') ||
          c.must_have_zero_imports !== true) {
        throw new Error('compiled guest needs exact i64 and no-import expectation');
      }
      const expected = BigInt(c.expected_main_i64);
      if (expected < -(1n << 63n) || expected >= (1n << 63n)) {
        throw new Error('expected result exceeds i64');
      }
      positives++;
    } else if (c.kind === 'no_artifact') {
      if (!c.fixture.startsWith(CASE_PREFIX + 'negative/') ||
          Object.hasOwn(c, 'expected_main_i64')) {
        throw new Error('rejection fixture cannot carry an executable result');
      }
      negatives++;
    } else {
      throw new Error('unknown AOT case execution kind');
    }
  }
  if (positives !== 4 || negatives !== 5 ||
      !Array.isArray(manifest.required_evidence) ||
      manifest.required_evidence.length !== EVIDENCE_PINS.length ||
      !EVIDENCE_PINS.every(k => manifest.required_evidence.includes(k)) ||
      manifest.unsupported_policy !== 'fail_closed_not_executed_no_certification') {
    throw new Error('missing mandatory execution/provenance gates');
  }
  return manifest.cases;
}
