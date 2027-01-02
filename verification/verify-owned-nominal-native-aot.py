#!/usr/bin/env python3
"""Native AOT proof for typed same-root Shared identity and ownership."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time


WITNESS = "define class Witness as final int marker = 0; end\n"
TWO = """
    val Shared<Witness> a = share! new Witness();
    val Shared<Witness> b = share! new Witness();
"""
POSITIVE = {
    "directed-mut-formal-borrow": """
        define class Cell as pub let int value = 0; end
        define class Pair as
            pub val mut Cell left;
            pub val mut Cell right;
            pub constructor(take! Cell left, take! Cell right) {
                self.left = take! left;
                self.right = take! right;
            }
            pub change(Cell mut target, int value): void {
                set target.value <- value;
            }
        end
        fnc set_value(mut Cell cell, int value): void {
            set cell.value <- value;
        }
        fnc sum(Cell left, mut Cell right): int {
            set_value(borrow! right, 22);
            return left.value + right.value;
        }
        pub fnc main(): int {
            val pair = new Pair(new Cell(), new Cell());
            val other = new Pair(new Cell(), new Cell());
            other.change(borrow! pair.left, 20);
            return sum(borrow! pair.left, borrow! pair.right);
        }
    """,
    "homogeneous-tuple-projection": """
        fnc selector(): int { return 1; }
        pub fnc main(): int {
            const product = Tuple.of(7, 42, 9);
            const alias = copy! product;
            return alias[selector()];
        }
    """,
    "identity": WITNESS + """
        fnc same(borrow! Shared<Witness> a, borrow! Shared<Witness> b): bool {
            return a is b;
        }
        pub fnc main(): int {
            val Shared<Witness> a = share! new Witness();
            val Shared<Witness> b = share! a;
            val Shared<Witness> c = share! new Witness();
            if same(borrow! a, borrow! b) && !same(borrow! a, borrow! c) do return 42; fi
            return 1;
        }
    """,
    "field-identity": WITNESS + """
        define class Decision as
            val Shared<Witness> witness;
            pub same(borrow! Shared<Witness> expected): bool {
                return self.witness is expected;
            }
        end
        pub fnc main(): int {
    """ + TWO + """
            val Decision decision = new Decision(share! a);
            if decision.same(borrow! a) && !decision.same(borrow! b) do return 42; fi
            return 1;
        }
    """,
    "move-owner": WITNESS + """
        pub fnc main(): int {
            val Shared<Witness> a = share! new Witness();
            val Shared<Witness> alias = share! a;
            val Shared<Witness> moved = take! a;
            if moved is alias do return 42; fi
            return 1;
        }
    """,
    "distinct-dynamic-allocations": WITNESS + """
        fnc make_witness(): Shared<Witness> { return share! new Witness(); }
        pub fnc main(): int {
            val a = make_witness();
            val b = make_witness();
            if !(a is b) do return 42; fi
            return 1;
        }
    """,
    "checked-owned-collection": """
        define class Node as pub let int value = 0; end
        define class Builder as
            val mut Array<Node> nodes = new Array<Node>();
            pub add(mut self)(take! Node node): void {
                self.nodes.add(take! node);
            }
            pub set_value(mut self)(int index, int value): void {
                val node = borrow! mut self.nodes[index];
                set node.value <- value;
            }
            pub total(): int {
                let int result = 0;
                for (const node of self.nodes) {
                    set result <- result + node.value;
                }
                return result;
            }
        end
        pub fnc main(): int {
            val builder = new Builder();
            for (let int i = 0; i < 3; set i++) {
                builder.add(new Node());
                builder.set_value(i, 14);
            }
            return builder.total();
        }
    """,
}
PANIC = """
    fnc fail(): int { panic new Error("guest panic"); }
    pub fnc main(): int {
        try { return fail(); } catch (e) { return 1; }
    }
"""

NEGATIVE = {
    "borrowed-http-response-future-return": ("""
        fnc escape(mut HttpExchange exchange): Future<void> {
            return exchange.respond(200, "text/plain", "payload");
        }
        pub fnc main(): int { return 42; }
    """, "BORROW"),
    "borrowed-http-response-future-local": ("""
        fnc escape(mut HttpExchange exchange): Future<void> {
            val pending = exchange.respond(200, "text/plain", "payload");
            return take! pending;
        }
        pub fnc main(): int { return 42; }
    """, "BORROW"),
    "borrowed-http-response-future-conditional": ("""
        fnc escape(mut HttpExchange exchange): Future<void> {
            return true ? exchange.respond(200, "text/plain", "payload") : exchange.finish();
        }
        pub fnc main(): int { return 42; }
    """, "BORROW"),
    "directed-borrow-suspended-escape-denied": ("""
        define class Cell as pub let int value = 0; end
        susp fnc delayed(mut Cell cell): int { return cell.value; }
        pub susp fnc main(): int {
            val cell = new Cell();
            val pending = delayed(borrow! cell);
            set cell.value <- 1;
            return await pending;
        }
    """, "BORROW"),
    "bare-mut-callsite": ("""
        define class Cell as pub let int value = 0; end
        fnc write(mut Cell cell): void { set cell.value <- 1; }
        pub fnc main(): int {
            val cell = new Cell();
            write(mut cell);
            return cell.value;
        }
    """, "BORROW"),
    "directed-borrow-readonly": ("""
        define class Cell as pub let int value = 0; end
        fnc write(mut Cell cell): void { set cell.value <- 1; }
        fnc bad(Cell cell): void { write(borrow! cell); }
        pub fnc main(): int { return 42; }
    """, "BORROW"),
    "directed-borrow-overlapping-formals": ("""
        define class Cell as pub let int value = 0; end
        fnc bad(mut Cell left, Cell right): int { return right.value; }
        pub fnc main(): int {
            val cell = new Cell();
            return bad(borrow! cell, borrow! cell);
        }
    """, "BORROW"),
    "directed-borrow-active-read-loan": ("""
        define class Cell as pub let int value = 0; end
        fnc write(mut Cell cell): void { set cell.value <- 1; }
        pub fnc main(): int {
            val cell = new Cell();
            val reader = borrow! cell;
            write(borrow! cell);
            return reader.value;
        }
    """, "BORROW"),
    "directed-borrow-consume-denied": ("""
        define class Cell as pub let int value = 0; end
        fnc escape(mut Cell cell): Cell { return take! cell; }
        pub fnc main(): int { return 42; }
    """, "OWNERSHIP"),
    "heterogeneous-dynamic-tuple": ("pub fnc main(): int { val product = Tuple.of(1, true); return product[0]; }", "TYPE"),
    "scalar-identity": ("pub fnc main(): int { if 1 is 1 do return 42; fi return 0; }", "IDENTITY"),
    "value-equality": (WITNESS + "pub fnc main(): int {" + TWO +
        "if a eq b do return 42; fi return 0;}", "EQUALITY"),
    "raw-handle": (WITNESS + "pub fnc main(): int {" + TWO + "return a + 1;}", "TYPE"),
    "implicit-owner": (WITNESS + "pub fnc main(): int {" + TWO +
        "val Shared<Witness> c = a; return 42;}", "OWNERSHIP"),
    "duplicate-copy": (WITNESS + "pub fnc main(): int {" + TWO +
        "val Shared<Witness> c = copy! a; return 42;}", "COPY"),
    "mutable-payload": ("define class Witness as let int marker=0; end\n"
        "pub fnc main(): int {" + TWO + "return 42;}", "SHARE"),
    "mutable-loan": (WITNESS + "fnc bad(borrow! mut Shared<Witness> a): int {return 42;}"
        "pub fnc main(): int {return 0;}", "BORROW"),
    "nominal-mismatch": (WITNESS + "define class Other as final int marker=0; end\n"
        "pub fnc main(): int {" + TWO + "val Shared<Other> c = share! new Other();"
        "if a is c do return 42; fi return 0;}", "IDENTITY"),
    "moved-owner": (WITNESS + "pub fnc main(): int {" + TWO +
        "val Shared<Witness> c = take! a; if c is a do return 42; fi return 0;}", "MOVED"),
    "unique-alias": (WITNESS + "pub fnc main(): int {val Witness owned_value = new Witness();"
        "val Shared<Witness> a = share! owned_value; return 42;}", "SHARE"),
    "array-temporary-loan-escape": ("""
        define class Node as pub let int value = 0; end
        pub fnc main(): int {
            val loan = Array.of(new Node()).get(0);
            return loan.value;
        }
    """, "BORROW"),
    "conditional-loan-origin-erasure": ("""
        define class Node as pub let int value = 0; end
        pub fnc main(): int {
            val one = Array.of(new Node());
            val two = Array.of(new Node());
            val loan = true ? one.get(0) : two.get(0);
            return loan.value;
        }
    """, "BORROW"),
    "array-grow-through-loan": ("""
        define class Node as pub let int value = 0; end
        pub fnc main(): int {
            val nodes = new Array<Node>();
            nodes.add(new Node());
            val loan = borrow! mut nodes[0];
            nodes.add(new Node());
            set loan.value <- 42;
            return loan.value;
        }
    """, "BORROW"),
    "array-read-loan-write": ("""
        define class Node as pub let int value = 0; end
        pub fnc main(): int {
            val nodes = new Array<Node>();
            nodes.add(new Node());
            val loan = nodes.get(0);
            set loan.value <- 42;
            return loan.value;
        }
    """, "OWNERSHIP"),
    "array-borrow-insertion": ("""
        define class Node as pub let int value = 0; end
        fnc bad(Node borrowed): int {
            val nodes = new Array<Node>();
            nodes.add(borrowed);
            return 42;
        }
        pub fnc main(): int { return 0; }
    """, "OWNERSHIP"),
    "array-implicit-owner-transfer": ("""
        define class Node as pub let int value = 0; end
        pub fnc main(): int {
            val nodes = new Array<Node>();
            val node = new Node();
            nodes.add(node);
            return 42;
        }
    """, "OWNERSHIP"),
    "move-during-call-loan": (WITNESS +
        "fnc bad(borrow! Shared<Witness> a, take! Shared<Witness> b): int {return 0;}"
        "pub fnc main(): int {val Shared<Witness> a = share! new Witness();"
        "return bad(borrow! a, take! a);}", "BORROW"),
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("rid")
    parser.add_argument("--dotnet", default=os.environ.get("DOTNET", "dotnet"))
    parser.add_argument("--router-root", type=Path,
                        help="Execute expected-output guests from the supplied router checkout")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[1]
    compiler = repo / "compiler/Ores.Net.Compiler"
    subprocess.run([args.dotnet, "build", str(compiler), "-c", "Release"], check=True)
    with tempfile.TemporaryDirectory(prefix="atto-net-nominal-") as directory:
        work = Path(directory).resolve()
        guest = work / "guest"
        guest.mkdir()
        project = guest / "NominalGuest.csproj"
        project.write_text("""
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <PublishAot>true</PublishAot>
    <StripSymbols>true</StripSymbols>
  </PropertyGroup>
</Project>
""")
        (guest / "Program.cs").write_text("return checked((int)Oreslang.Generated.NominalProgram.Run());\n")
        generated = guest / "NominalProgram.g.cs"

        def compile_source(name, source):
            source_path = work / (name + ".atto")
            source_path.write_text(source)
            return subprocess.run(
                [args.dotnet, "run", "--project", str(compiler), "-c", "Release",
                 "--no-build", "--", "emit-owned-nominal-csharp", str(source_path),
                 "--out", str(generated)],
                capture_output=True, text=True, timeout=45)

        def publish_guest(name, expected_output="", expected_exit=42):
            native = work / name
            subprocess.run([args.dotnet, "publish", str(project), "-c", "Release",
                            "-r", args.rid, "-o", str(native)],
                           check=True, timeout=180)
            binary = native / ("NominalGuest.exe" if args.rid.startswith("win-") else "NominalGuest")
            start = time.monotonic()
            published = subprocess.run([str(binary)], capture_output=True, text=True, timeout=10)
            elapsed = time.monotonic() - start
            if expected_exit is None:
                # An uncaught panic: a failing exit with the message on stderr.
                assert published.returncode not in (0, 1, 42) and "guest panic" in published.stderr, (name, published)
            else:
                assert (published.returncode, published.stdout, published.stderr) == (
                    expected_exit, expected_output, ""), (name, published)
            generated.unlink()
            return elapsed

        if args.router_root:
            router = args.router_root.resolve()
            fixtures = [(source, source.with_suffix(".expected"))
                        for source in sorted((router / "tests").glob("guest_*.atto"))
                        if source.with_suffix(".expected").is_file()]
            main = router / "tests/router_semantics.atto"
            expected_main = router / "tests/expected.txt"
            if main.is_file() and expected_main.is_file():
                fixtures.insert(0, (main, expected_main))
            if not fixtures:
                raise SystemExit("No router expected-output guests found")
            passed = 0
            failed = []
            for fixture, expected in fixtures:
                command = [args.dotnet, "run", "--project", str(compiler), "-c", "Release",
                           "--no-build", "--", "emit-owned-nominal-modules-csharp", str(fixture),
                           "--root", str(router), "--out", str(generated)]
                compiled = subprocess.run(command, capture_output=True, text=True, timeout=45)
                if compiled.returncode != 0:
                    failed.append(fixture.name)
                    print(f"ROUTER_COMPILE_FAILED {fixture.name}: {compiled.stderr.strip()}", flush=True)
                    continue
                receipt = json.loads(compiled.stdout)
                try:
                    elapsed = publish_guest(fixture.stem, expected.read_text(), 0)
                except (AssertionError, subprocess.SubprocessError) as error:
                    failed.append(fixture.name)
                    print(f"ROUTER_EXECUTION_FAILED {fixture.name}: {error}", flush=True)
                    generated.unlink(missing_ok=True)
                    continue
                passed += 1
                print(f"ROUTER_NATIVE_AOT_PASS {fixture.name} graph={receipt['graph_sha256']} "
                      f"elapsed_seconds={elapsed:.6f}", flush=True)
            print(f"ATTO_NET_ROUTER_NATIVE_AOT passed={passed}/{len(fixtures)} failures={failed}", flush=True)
            if failed:
                raise SystemExit(1)
            return

        for name, source in POSITIVE.items():
            result = compile_source(name, source)
            assert result.returncode == 0, (name, result.stderr)
            publish_guest(name)

        result = compile_source("panic-bypasses-catch", PANIC)
        assert result.returncode == 0, result.stderr
        # Panic and catch use the runtime's failure types, as every guest that
        # build-native-source.py publishes does. The guests above need none.
        standalone = project.read_text()
        runtime = repo / "runtime/Ores.Net.Runtime.Http/Ores.Net.Runtime.Http.csproj"
        project.write_text(standalone.replace("</Project>", f"""  <ItemGroup>
    <ProjectReference Include="{runtime}" />
  </ItemGroup>
</Project>"""))
        publish_guest("panic-bypasses-catch", expected_exit=None)
        project.write_text(standalone)

        package = work / "package"
        (package / "src").mkdir(parents=True)
        dependency = package / "dependencies/witness"
        (dependency / "src").mkdir(parents=True)
        manifest = package / ".atto.pkg.toml"
        manifest.write_text("""schema_version = "1"
[package]
name = "@demo.test.root"
version = "0.1.0"
[dependencies]
"@demo.test.witness" = { path = "dependencies/witness" }
[source]
roots = ["src"]
""")
        (dependency / ".atto.pkg.toml").write_text("""schema_version = "1"
[package]
name = "@demo.test.witness"
version = "0.1.0"
[source]
roots = ["src"]
[namespaces]
witness = "src/witness.atto"
[exports]
witness = "witness"
""")
        provider = dependency / "src/witness.atto"
        provider.write_text("""namespace witness;
define pub module witness as
    pub define class Witness as final int marker = 0; end
    define class PrivateWitness as final int marker = 0; end
    pub fnc make_witness(): Shared<Witness> { return share! new Witness(); }
    pub fnc same(borrow! Shared<Witness> a, borrow! Shared<Witness> b): bool { return a is b; }
end
""")
        entry = package / "src/main.atto"
        entry.write_text("""import module witness as gen from pkg "@demo.test.witness/witness";
pub fnc main(): int {
    val Shared<gen.Witness> a = gen.make_witness();
    val Shared<gen.Witness> b = share! a;
    val Shared<gen.Witness> c = gen.make_witness();
    if gen.same(borrow! a, borrow! b) && !gen.same(borrow! a, borrow! c) do return 42; fi
    return 1;
}
""")

        def compile_modules():
            return subprocess.run(
                [args.dotnet, "run", "--project", str(compiler), "-c", "Release",
                 "--no-build", "--", "emit-owned-nominal-modules-csharp", str(entry),
                 "--root", str(package), "--out", str(generated)],
                capture_output=True, text=True, timeout=45)

        result = compile_modules()
        assert result.returncode == 0, result.stderr
        receipt = json.loads(result.stdout)
        hashes = {record["sha256"] for record in receipt["sources"]}
        for source_file in [entry, provider, manifest, dependency / ".atto.pkg.toml"]:
            assert hashlib.sha256(source_file.read_bytes()).hexdigest() in hashes, source_file
        publish_guest("declared-package-identity")

        entry.write_text("""import module witness as gen from pkg "@demo.test.witness/witness";
pub fnc main(): int {
    val shared = share! new gen.PrivateWitness();
    return 42;
}
""")
        result = compile_modules()
        assert result.returncode != 0 and "NET_NOMINAL_VISIBILITY" in result.stderr, result.stderr
        assert not generated.exists()
        manifest.write_text(manifest.read_text().replace(
            '"@demo.test.witness" = { path = "dependencies/witness" }', ""))
        result = compile_modules()
        assert result.returncode != 0 and "E_PACKAGE_UNDECLARED" in result.stderr, result.stderr
        assert not generated.exists()

        for name, (source, diagnostic) in NEGATIVE.items():
            result = compile_source(name, source)
            assert result.returncode != 0 and f"NET_NOMINAL_{diagnostic}" in result.stderr, (name, result.stderr)
            if name == "bare-mut-callsite":
                assert "E_CALLSITE_MUT_REQUIRES_BORROW" in result.stderr, result.stderr
            assert not generated.exists(), name
    print(f"ATTO_NET_OWNED_NOMINAL_NATIVE_AOT_PASS positives={len(POSITIVE) + 1} negatives={len(NEGATIVE) + 2}")


if __name__ == "__main__":
    main()
