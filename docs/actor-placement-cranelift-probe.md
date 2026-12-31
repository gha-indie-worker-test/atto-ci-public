# Cranelift actor lifecycle frontend probe

Scope is parser diagnostics only. Source revision 4c8c739efb03e76d3cffbe6f4caf4e3e41305329 in atto-lang/atto-source.cranelift. Rust 1.101.0, edition 2024. The full build was killed while compiling cranelift-codegen. An isolated frontend probe removed only the scalar_library module declaration from a temporary copy of frontend.rs, leaving parse and parse_verified_strict_i64 unchanged. No compiler executable was qualified.

| Fixture | parse | parse_verified_strict_i64 | Guest |
| --- | --- | --- | --- |
| ordinary-lifecycle.atto | DECL_KIND_UNSUPPORTED, actor requires nominal/ownership lowering | unexpected token at byte 93 | NOT_EXECUTED |
| serial-lifecycle.atto | source actor hierarchy, traits and mailbox runtime unsupported | unexpected token at byte 94 | NOT_EXECUTED |
| Refined scalar control | accepted | accepted | NOT_EXECUTED |

Both input blobs matched the fixture manifest. Control source follows.

```atto
type Bounded = int where self >= 1 and self <= 42;
pub fnc main()->int {return 40+2;}
```

Reproduce from the pinned compiler root with the conformance checkout in CONF. The temporary tree retains the source and standard library layout. The probe prints observations without treating a diagnostic as a passing actor test.

```sh
set -eu
test "$(git rev-parse HEAD)" = 4c8c739efb03e76d3cffbe6f4caf4e3e41305329
test "$(git hash-object src/frontend.rs)" = e8eca125f6a39edcbe72efaf275117c07563ebb6
fixtures="$CONF/fixtures/actor-execution-durability/v1"
test "$(git hash-object "$fixtures/ordinary-lifecycle.atto")" = 397c490145fbfa93f5a63587ffcc22488d489c46
test "$(git hash-object "$fixtures/serial-lifecycle.atto")" = 639263486210e33c0e0fad529271a0579b1cba5c
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R src stdlib "$tmp/"
sed '7659,7660d' src/frontend.rs > "$tmp/src/parser.rs"
echo 'type Bounded = int where self >= 1 and self <= 42; pub fnc main()->int {return 40+2;}' > "$tmp/refined.atto"
cat > "$tmp/src/probe.rs" <<'RS'
#![allow(dead_code)]
#[path="parser.rs"] mod frontend;
fn main() {
    for p in std::env::args().skip(1) {
        let s = std::fs::read_to_string(&p).unwrap();
        println!("{p} regular {:?} strict {:?}", frontend::parse(&s).map(|_| ()),
                 frontend::parse_verified_strict_i64(&s).map(|_| ()));
    }
}
RS
rustc --edition 2024 "$tmp/src/probe.rs" -o "$tmp/probe"
"$tmp/probe" "$tmp/refined.atto" "$fixtures/ordinary-lifecycle.atto" "$fixtures/serial-lifecycle.atto"
```

Next run the unmodified compiler after actor lowering is implemented. Require actual AOT output, ready/send/output/done ordering, expected reply and exit code from the manifest. A single reply cannot demonstrate overlap or isolation.

## Supervised profile follow-up

The historical parser inputs above omit a supervisor. Preserve them for reproduction. The separate `fixtures/supervised-actor-v1` cases use explicit supervision and the opt-in compiler path at atto-lang/atto-source.cranelift commit 62d3bb789ec3c43dc7d30c2de3831bd8623c0e4d. The adapter receives an absolute source path. It must report exactly the program output on stdout and lifecycle events on stderr. Rejections exit 1 with a diagnostic and no actor events or output.

Run from the conformance checkout with CRANELIFT set to the absolute compiler checkout.

```sh
suite=fixtures/supervised-actor-v1/check.sh
adapter="$CRANELIFT/actor-aot/run.sh"
ACTOR_BACKEND=rust sh "$suite" "$adapter"
ACTOR_BACKEND=llvm17 sh "$suite" "$adapter"
ACTOR_BACKEND=cranelift ATTO_COMPILER="$CRANELIFT/target/debug/orescranelift" sh "$suite" "$adapter"
```

| Path | Supervised profile evidence | Production guest |
| --- | --- | --- |
| Rust host receive | 5 native executions and 5 expected rejections passed locally | NOT_EXECUTED |
| LLVM 17 receive linked with the Rust host | 5 native executions and 5 expected rejections passed locally | NOT_EXECUTED |
| Cranelift compiler bundle | Earlier isolated frontend checks covered the two single-stage functions. The complete CLI and object path still require a successful build and execution. | NOT_EXECUTED |

The two local paths share a parser and lifecycle host. Each ordinary, serial and sibling run of the compiler repository's test.sh also passed 52 host tests including direct SHARED and ISOLATED mail delivery after unrelated tenant revocation, sibling heap separation within a tenant and denial of unqualified untrusted admission. The fixture driver alone does not prove these properties. No result qualifies a TenantVM sandbox or general actor lowering.

The sibling fixture starts two supervised children of the same type. The main routine copies a scalar reply from the first into the second mailbox. Both stages add 7 to give 42 from 28. A serial variant adds 9 twice to produce 46. The harness also rejects an unsupervised second actor, a forward reference to a future reply and an overflow at the second stage. These cases execute in dependency order. The separate host test retires the first actor after the second has accepted the message and checks the copied value remains readable.

## Independent host admission cases

Run `sh fixtures/host-admission-v1/check.sh "$COMMON"` with COMMON pointing to atto-lang/atto-common-source #546 at 729bb70c3209422c361dbd03afa19f58b0c1a455. The script verifies both header blobs and builds C11 and C++17 at O0 and O3 with assertions disabled. It checks 1,944 combinations in each build. Only a live trusted direct grant with no tenant record and a live trusted hosted grant with its exact current domain pass in this matrix. The host has no qualified untrusted profile. This predicate has no dispatch-mode input. Direct SHARED and ISOLATED execution remain separate lifecycle tests.

To test an independent host implementation, compile matrix.c with a declaration header for the adapter and `-DADMISSION_PREDICATE=your_adapter`. Match the reference predicate signature and return 1 for admission and 0 for denial. The public turn ABI uses a different return convention. Report reference and adapter results separately.
