cat > .github/workflows/actor-code.yml <<E
name: actor-code
on: push
permissions: { contents: read }
jobs:
  unit:
    strategy: { fail-fast: false, matrix: { part: [llvm, cranelift] } }
    runs-on: ubuntu-24.04
    timeout-minutes: 50
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with: { repository: "atto-lang/atto-source.\${{ matrix.part }}", ref: "\${{ matrix.part == 'llvm' && '$1' || '$2' }}", persist-credentials: false }
      - run: sudo apt-get update -qq; sudo apt-get install -y clang libsqlite3-dev >/dev/null
      - run: |
          set -o pipefail
          if [ \${{ matrix.part }} = llvm ]; then m=nominal-compiler/Cargo.toml; else m=Cargo.toml; cargo fmt --check | sed -n '1,40p'; fi
          cargo test --locked --manifest-path \$m --bin \${{ matrix.part == 'llvm' && 'atto-llvm' || 'orescranelift' }} \${{ matrix.part == 'llvm' && '--tests' || '--test "*nominal*"' }} --no-fail-fast 2>&1 | grep -vE "^ +(Compiling|Downloaded|Downloading)|\.\.\. ok$" | tail -400
  launcher:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with: { repository: atto-lang/atto-cli, ref: "$4", persist-credentials: false }
      - run: cargo fmt --check
      - run: cargo test --locked -p oreslang-cli --no-fail-fast
  deploy:
    strategy: { fail-fast: false, matrix: { os: [ubuntu-24.04, ubuntu-24.04-arm], sanitize: [0, 1] } }
    runs-on: \${{ matrix.os }}
    timeout-minutes: 50
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with: { repository: atto-lang/atto-source.llvm, ref: $1, persist-credentials: false }
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with: { repository: atto-lang/atto-source.cranelift, ref: $2, persist-credentials: false, path: _crane }
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with: { repository: atto-lang/atto-deploy.rs, ref: $3, persist-credentials: false, path: _deploy }
      - run: |
          set -eo pipefail
          sudo apt-get update -qq; sudo apt-get install -y clang libsqlite3-dev >/dev/null
          q() { grep -E "^(error|warning)|-->|Finished" -A7 | sed -n '1,80p'; }
          cargo build --locked --workspace --manifest-path _deploy/Cargo.toml --target-dir "\$RUNNER_TEMP/deploy" 2>&1 | q
          cargo build --release --locked --manifest-path nominal-compiler/Cargo.toml --bin atto-llvm 2>&1 | q
          cargo build --locked --manifest-path _crane/Cargo.toml --bin attoc-cranelift 2>&1 | q
      - run: |
          for f in crew shop; do for c in "nominal-compiler/target/release/atto-llvm --print-actor-code-v1" "_crane/target/debug/attoc-cranelift print-actor-code-v1"; do echo "DIGESTS \$f \$c"; \$c tests/fixtures/general-actor-upgrade-v1/\$f.atto; done; done
      - run: |
          export SAN=\${{ matrix.sanitize }}
          one=(node tests/atto_deploy_general_actors_v1.mjs --deploy "\$RUNNER_TEMP/deploy/debug/atto-deploy" --sanitize \$SAN)
          llvm=nominal-compiler/target/release/atto-llvm; crane=_crane/target/debug/attoc-cranelift; mode=emit-hosted-nominal-object-v1
          fail=0
          "\${one[@]}" --compiler \$llvm --carriers 1 --rounds 1 --only "new source changes" || fail=1
          "\${one[@]}" --compiler \$crane --emit \$mode --carriers 1 --rounds 1 --only "new source changes" || fail=1
          "\${one[@]}" --compiler \$llvm --image-compiler \$crane --image-emit \$mode --carriers 1 --rounds 1 --only "new source changes" || fail=1
          "\${one[@]}" --compiler \$llvm --carriers 1,4 --rounds 1 || fail=1
          node tests/atto_deploy_release_v1.mjs --deploy "\$RUNNER_TEMP/deploy/debug/atto-deploy" --compiler \$crane --emit \$mode --sanitize \$SAN || { echo "MORE_FAILED release"; fail=1; }
          for t in general_actor_upgrade_v1 general_actor_upgrade_trial_v1 general_actor_mailbox_v1 general_actor_heap_v1 loop_rounds_v1 actor_retirement_v1 actor_events_v1 actor_events_upgrade_v1; do echo "== \$t"; node tests/\$t.mjs --compiler \$llvm --sanitize \$SAN > "\$RUNNER_TEMP/out.txt" 2>&1 || { echo "MORE_FAILED \$t"; fail=1; }; tail -25 "\$RUNNER_TEMP/out.txt"; done
          exit \$fail
E
