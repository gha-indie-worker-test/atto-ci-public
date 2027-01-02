using System.Runtime.CompilerServices;
using Mono.Cecil;
using Ores.Net.Compiler;

internal static class SourceModuleLinkingSelfTest
{
    // The same import must resolve, or fail, identically on every platform.
    private static void PortableImportPaths(string parent)
    {
        string root = Path.Combine(parent, "portable");
        const string library = "pub fnc twice(int n):int { return n * 2; }";
        void Put(string name, string text)
        {
            string path = Path.Combine(root, name);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, text);
        }
        SourceModuleCompilation Link(string source)
        {
            Put("src/main.atto", "import fnc twice from \"" + source +
                "\"; pub fnc main():int { return twice(21); }");
            return OresSourceModuleCompiler.Compile(Path.Combine(root, "src/main.atto"), new[] { root });
        }
        long Run(string source)
        {
            string dll = Path.Combine(root, "portable.dll");
            CilEmitter.EmitLibrary(Link(source).Module, dll);
            using var image = AssemblyDefinition.ReadAssembly(dll);
            return CfgCilTestInterpreter.Evaluate(image.MainModule.Types
                .Single(t => t.Name == "OresProgram").Methods.Single(m => m.Name == "Run"));
        }
        Put("src/lib.atto", library);
        Put("src/deep/lib.atto", library);
        Put("shared/lib.atto", library);
        Reject(() => Link("+shared/lib.atto"), "project-root import without a manifest");
        Put(".atto.pkg.toml", "[package]\nname = \"app\"\nversion = \"1.0.0\"\n");
        foreach (string source in new[] { "./lib.atto", "./lib", "./deep/lib.atto", "../shared/lib.atto",
                     "+shared/lib.atto", "+/shared/lib.atto", "+src/lib" })
            Require(Run(source) == 42, "portable import runs: " + source);
        foreach (string source in new[] { "./Lib.atto", "./Lib", "./Deep/lib.atto", "+Shared/lib.atto",
                     "+shared/../src/lib.atto", "+./shared/lib.atto", "+shared//lib.atto", "+", "+/" })
            Reject(() => Link(source), "nonportable import rejected: " + source);
        Put(".ores.pkg.toml", "schema_version = \"1\"\n");
        Reject(() => Link("+shared/lib.atto"), "ambiguous package manifests");
        File.Delete(Path.Combine(root, ".ores.pkg.toml"));
        Put(".atto.pkg.toml", "[package]\nname = \"app\"\nversion = \"1.0.0\"\n[project]\nroot = \"src\"\n");
        Reject(() => Link("+shared/lib.atto"), "relocated project root is not silently ignored");
    }

    [ModuleInitializer]
    internal static void Run()
    {
        string root = Path.Combine(Path.GetTempPath(), "ores-modules-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        string outside = root + "-outside.ores";
        try
        {
        string policyPath = Path.Combine(root, "core-policy-alias.atto");
        File.WriteAllText(policyPath, """
            import namespace budget_growth_v2 as core_plan from core.budget_growth_v2;
            import module budget_growth_v2 as old_plan from "atto.alloc/budget_growth_v2";
            import namespace html_text_width_v1 as core_width from 'core.html_text_width_v1';
            import module html_text_width_v1 as old_width from "atto.std/html_text_width_v1";
            pub fnc main(): int {
              return core_plan.plan(8,8,1,32,24) + old_plan.plan(8,8,1,32,24)
                + core_width.octet_width(38) + old_width.octet_width(38);
            }
            """);
        var policies = OresSourceModuleCompiler.Compile(policyPath, new[] { root });
        Require(policies.Sources.Count == 3, "former policy selectors share canonical core source identities");
        foreach (string unit in new[] { "budget_growth_v2", "html_text_width_v1" })
        {
            string digest = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(
                File.ReadAllBytes(Path.Combine("stdlib", "core", unit + ".atto"))));
            Require(policies.Sources.Single(source => source.Path == "@atto.core/" + unit + ".atto").Sha256 == digest,
                "policy must resolve the exact pinned shared source: " + unit);
        }
        string policyDll = Path.Combine(root, "core-policy.dll");
        CilEmitter.EmitLibrary(policies.Module, policyDll);
        using (var image = AssemblyDefinition.ReadAssembly(policyDll))
            Require(CfgCilTestInterpreter.Evaluate(image.MainModule.Types.Single(t => t.Name == "OresProgram")
                .Methods.Single(m => m.Name == "Run")) == 42, "both policy aliases execute the shared source");

        // Compile and execute the actual .atto compiler-owned modules through CIL.
        // Native AOT runs the same embedded source and identity-pinned linker.
        string coreSicFixture = File.ReadAllText(Path.Combine("core", "tests", "slice_iter_cmp_smoke.atto"));
        File.WriteAllText(Path.Combine(root, "core-sic-main.atto"), coreSicFixture);
        var sic = OresSourceModuleCompiler.Compile(
            Path.Combine(root, "core-sic-main.atto"), new[] { root });
        Require(sic.Sources.Count == 4, "core slice/iter/cmp are exactly three source-owned imports");
        foreach (string name in new[] { "slice", "iter", "cmp" })
        {
            string identity = "@atto.core/" + name + ".atto";
            Require(sic.Sources.Count(unit => unit.Path == identity) == 1,
                "core slice/iter/cmp module identity is canonical and unique: " + identity);
            string sourceDirectory = name == "cmp" ? Path.Combine("library", "core") : Path.Combine("library", "atto.core");
            byte[] sourceBytes = File.ReadAllBytes(Path.Combine(sourceDirectory, name + ".atto"));
            string expectedHash = Convert.ToHexStringLower(
                System.Security.Cryptography.SHA256.HashData(sourceBytes));
            Require(sic.Sources.Single(unit => unit.Path == identity).Sha256 == expectedHash,
                "runtime linker source digest matches compiler-owned .atto source for " + identity);
        }
        string sicDll = Path.Combine(root, "AttoCoreSliceIterCmp.dll");
        CilEmitter.EmitLibrary(sic.Module, sicDll);
        using (var sicImage = AssemblyDefinition.ReadAssembly(sicDll))
        {
            var sicProgram = sicImage.MainModule.Types.Single(t => t.Name == "OresProgram");
            Require(CfgCilTestInterpreter.Evaluate(
                sicProgram.Methods.Single(m => m.Name == "Run")) == 42,
                "real compiler-owned core slice/iter/cmp CIL executes to 42");
        }
        foreach (string badPath in new[] { "atto.core/../slice", "atto.core/slice.ores",
                     "atto.core/missing", "atto.core//iter" })
        {
            string negative = coreSicFixture.Replace("atto.core/slice", badPath);
            File.WriteAllText(Path.Combine(root, "core-sic-negative.atto"), negative);
            Reject(() => OresSourceModuleCompiler.Compile(
                Path.Combine(root, "core-sic-negative.atto"), new[] { root }),
                "unknown/traversal compiler-owned core paths must fail closed: " + badPath);
        }

            PortableImportPaths(root);

            Write("main.ores", "import module left from \"./left\"; import module right from \"./right\"; pub fnc main():int { return left.value(10) + right.value(11); }");
            Write("left.ores", "import fnc twice from \"./base\"; define module left as pub fnc value(int n) -> int { return twice(n); } end");
            Write("right.ores", "define module right as pub fnc value(int n):int { return n * 2; } fnc hidden():int { return 99; } end");
            Write("base.ores", "pub fnc twice(int n):int { return n * 2; }");
            var compiled = Compile();
            Require(compiled.Sources.Count == 4, "complete reachable graph");
            Require(compiled.Module.Helpers.Count == 4, "distinct scoped methods including private helpers");
            Require(compiled.Module.Helpers.Select(m => m.Name).Distinct().Count() == 4, "canonical method names do not collide");
            string assembly = Path.Combine(root, "OresGenerated.dll");
            CilEmitter.EmitLibrary(compiled.Module, assembly);
            string relocated = Path.Combine(root, "relocated");
            Directory.CreateDirectory(relocated);
            foreach (string file in new[] { "main.ores", "left.ores", "right.ores", "base.ores" })
                File.Copy(Path.Combine(root, file), Path.Combine(relocated, file));
            var movedGraph = OresSourceModuleCompiler.Compile(Path.Combine(relocated, "main.ores"), new[] { relocated });
            Require(movedGraph.GraphSha256 == compiled.GraphSha256, "graph identity does not depend on machine directory");
            string movedAssembly = Path.Combine(relocated, "OresGenerated.dll");
            CilEmitter.EmitLibrary(movedGraph.Module, movedAssembly);
            Require(File.ReadAllBytes(assembly).AsSpan().SequenceEqual(File.ReadAllBytes(movedAssembly)), "relocated graph emits identical CIL");
            using (var image = AssemblyDefinition.ReadAssembly(assembly))
            {
                var program = image.MainModule.Types.Single(t => t.Name == "OresProgram");
                Require(CfgCilTestInterpreter.Evaluate(program.Methods.Single(m => m.Name == "Run")) == 42, "linked CIL executes imported helpers");
                Require(program.Methods.Count == 5, "CIL has main and independent imported methods");
            }
            Write("math.ores",
                "define pub module Math as " +
                "pub fnc abs(int value):int { if value < 0; do return -value; else return value; fi } " +
                "pub fnc neg(int value):int { return -value; } end");
            Write("main.ores",
                "import module Math from \"./math\"; pub fnc main():int { return Math.abs(Math.neg(-42)); }");
            var canonicalMath = Compile();
            string canonicalAssembly = Path.Combine(root, "CanonicalMath.dll");
            CilEmitter.EmitLibrary(canonicalMath.Module, canonicalAssembly);
            using (var image = AssemblyDefinition.ReadAssembly(canonicalAssembly))
                Require(CfgCilTestInterpreter.Evaluate(
                    image.MainModule.Types.Single(t => t.Name == "OresProgram")
                        .Methods.Single(m => m.Name == "Run")) == 42,
                    "canonical define pub module and do/fi Math syntax executes");
            Write("main.ores",
                "import module left from \"./left\"; import module right from \"./right\"; " +
                "pub fnc main():int { return left.value(10) + right.value(11); }");

            string hash = compiled.GraphSha256;
            Write("base.ores", "pub fnc twice(int n):int { return n * 2; } // changed source bytes");
            Require(Compile().GraphSha256 != hash, "transitive source bytes affect graph identity");
            Require(Compile().GraphSha256 == Compile().GraphSha256, "stable graph identity");
            Write("main.ores", "import module right from \"./right\"; import module left from \"./left\"; pub fnc main():int { return left.value(10) + right.value(11); }");
            var reordered = Compile();
            CilEmitter.EmitLibrary(reordered.Module, assembly);
            using (var image = AssemblyDefinition.ReadAssembly(assembly))
                Require(CfgCilTestInterpreter.Evaluate(image.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single(m => m.Name == "Run")) == 42,
                    "reordered imports preserve scoped call resolution");
            Write("main.ores", "import module right from \"./right\"; fnc main():int { return right.hidden(); }");
            Reject(Compile, "private callable cannot cross module scope");
            Write("main.ores", "import module wrong from \"./right\"; fnc main():int { return wrong.value(1); }");
            Reject(Compile, "module name must match declaration");
            Write("main.ores", "import module right from \"./right\"; fnc main():int { val int right = 2; return right.value(1); }");
            Reject(Compile, "local does not silently become an imported namespace");
            Write("main.ores", "import fnc twice from \"./base\"; fnc main():int { return twice(true); }");
            Reject(Compile, "cross-file argument types are checked");

            // Dotted module names (atto-spec import-selectors-v1): one flat
            // logical name, with either body form. No prefix has to exist.
            Write("dotted.atto", """
                define pub module foo.bar.baz as
                  fnc scale(int n, int by): int { return n * by; }
                  pub fnc twice(int n): int { return scale(n, 2); }
                end
                """);
            Write("braced.atto", """
                define pub module foo.bar {
                  pub fnc one(): int { return 1; }
                }
                """);
            Write("plain.atto", "define module foo { pub fnc one(): int { return 10; } }");
            void DottedMain(string source) => Write("dotted-main.atto", source);
            SourceModuleCompilation CompileDotted() => OresSourceModuleCompiler.Compile(
                Path.Combine(root, "dotted-main.atto"), new[] { root });
            const string dottedImports = """
                import module foo.bar.baz from "./dotted.atto";
                import module foo.bar from "./braced.atto";
                import module foo from "./plain.atto";

                """;
            DottedMain(dottedImports +
                "pub fnc main(): int { return foo.bar.baz.twice(15) + foo.bar.one() * 2 + foo.one(); }");
            string dottedAssembly = Path.Combine(root, "DottedGenerated.dll");
            CilEmitter.EmitLibrary(CompileDotted().Module, dottedAssembly);
            using (var image = AssemblyDefinition.ReadAssembly(dottedAssembly))
                Require(CfgCilTestInterpreter.Evaluate(
                    image.MainModule.Types.Single(t => t.Name == "OresProgram")
                        .Methods.Single(m => m.Name == "Run")) == 42,
                    "dotted, braced and overlapping module names execute");
            DottedMain(dottedImports + "pub fnc main(): int { return foo.bar.baz.scale(1, 2); }");
            Reject(CompileDotted, "a dotted module keeps its private members");
            DottedMain(dottedImports + "pub fnc main(): int { return bar.baz.twice(21); }");
            Reject(CompileDotted, "a dotted module has no implicit short name");
            DottedMain("import module foo.bar.baz from \"./dotted.atto\"; pub fnc main(): int { return foo.bar.twice(21); }");
            Reject(CompileDotted, "a prefix of a dotted module is not a module");
            DottedMain("import module foo.bar from \"./dotted.atto\"; pub fnc main(): int { return foo.bar.twice(21); }");
            Reject(CompileDotted, "a dotted import must match the whole declared name", "does not match declared module");
            DottedMain(dottedImports + "pub fnc main(): int { val int foo = 2; return foo.bar.one(); }");
            Reject(CompileDotted, "a local cannot share the first component of a used module path");
            foreach (string body in new[] { "val int foo = 2; return foo.bar.one();", "return foo.bar.one(); val int foo = 2;",
                         "val int foo = 2; return foo + foo.ten();" })
            {
                bool usesPath = body.Contains("foo.bar", StringComparison.Ordinal);
                DottedMain(dottedImports + "pub fnc main(): int { " + body + " }");
                Reject(CompileDotted, "a local shares a module path: " + body, usesPath ? "E_MODULE_PATH_AMBIGUOUS" : "");
            }
            DottedMain(dottedImports + "fnc other(int foo): int { return foo.bar.one(); } pub fnc main(): int { return other(1); }");
            Reject(CompileDotted, "a parameter shares a module path", "E_MODULE_PATH_AMBIGUOUS");
            int RunDotted()
            {
                string assembly = Path.Combine(root, "DottedScopes" + Guid.NewGuid().ToString("N") + ".dll");
                CilEmitter.EmitLibrary(CompileDotted().Module, assembly);
                using var emitted = AssemblyDefinition.ReadAssembly(assembly);
                return (int)CfgCilTestInterpreter.Evaluate(emitted.MainModule.Types.Single(t => t.Name == "OresProgram")
                    .Methods.Single(m => m.Name == "Run"));
            }
            DottedMain(dottedImports + "fnc other(int foo): int { return foo + 1; } pub fnc main(): int { return other(39) + foo.bar.one() * 2; }");
            Require(RunDotted() == 42, "a function that does not use the path keeps the name free");
            DottedMain("import module foo.bar.baz as math from \"./dotted.atto\"; pub fnc main(): int { return math.twice(21); }");
            Require(RunDotted() == 42, "an alias binds a dotted module");
            DottedMain("import module foo.bar.baz as foo from \"./dotted.atto\"; pub fnc main(): int { return foo.twice(21); }");
            Require(RunDotted() == 42, "an alias may equal a prefix of the name");
            DottedMain("import module foo.bar.baz as math from \"./dotted.atto\"; pub fnc main(): int { return foo.bar.baz.twice(21); }");
            Reject(CompileDotted, "an alias hides the declared name");
            DottedMain("import module foo.bar.baz as math from \"./dotted.atto\"; import module foo.bar as math from \"./braced.atto\"; pub fnc main(): int { return 1; }");
            Reject(CompileDotted, "two modules cannot share an alias", "Duplicate import binding");
            foreach (string header in new[] { "foo.", ".foo", "foo..bar", "foo.end", "a.b.c.d.e.f.g.h.i" })
            {
                Write("bad.atto", "define pub module " + header + " as pub fnc one(): int { return 1; } end");
                DottedMain("import module foo from \"./bad.atto\"; pub fnc main(): int { return 1; }");
                Reject(CompileDotted, "malformed module name: " + header);
            }
            foreach (string header in new[] { "class", "trait.foo", "foo.unless", "shared" })
            {
                Write("bad.atto", "define pub module " + header + " as pub fnc one(): int { return 1; } end");
                Reject(CompileDotted, "a reserved word names a module: " + header, "E_RESERVED");
                DottedMain("define module " + header + " as pub fnc one(): int { return 1; } end pub fnc main(): int { return 1; }");
                Reject(CompileDotted, "a reserved word names a local module: " + header, "E_RESERVED");
                DottedMain("import module foo from \"./bad.atto\"; pub fnc main(): int { return 1; }");
            }
            Write("bad.atto", "define pub module foo { pub fnc one(): int { return 1; } end");
            Reject(CompileDotted, "a braced module must close with a brace");
            Write("bad.atto", "define pub module foo as pub fnc one(): int { return 1; } }");
            Reject(CompileDotted, "an `as` module must close with end");

            // Modules beside other declarations of the same file, in either body form.
            void Runs(string source, string reason)
            {
                DottedMain(source);
                Require(RunDotted() == 42, reason);
            }
            void Refuses(string source, string reason, string expected = "")
            {
                DottedMain(source);
                Reject(CompileDotted, reason, expected);
            }
            foreach (var (open, close) in new[] { ("as", "end"), ("{", "}") })
            {
                Runs("define module foo " + open + " pub fnc one(): int { return 41; } " + close +
                    " pub fnc main(): int { return foo.one() + 1; }", "a file-local module, " + open);
                Runs("define module a.b.c.d.e.f.g.h " + open + " fnc half(int n): int { if n == 1 { return 2; } return 21; } pub fnc one(): int { return half(3) * 2; } " +
                    close + " pub fnc main(): int { return a.b.c.d.e.f.g.h.one(); }", "a file-local dotted module, " + open);
            }
            const string local = "define module foo.bar { fnc hidden(): int { return 1; } pub fnc one(): int { return foo.bar.hidden(); } }\n";
            const string plain = "define module foo { pub fnc bar(): int { return 40; } }\n";
            Runs(dottedImports.Replace("import module foo.bar from \"./braced.atto\";", "", StringComparison.Ordinal)
                    .Replace("import module foo from \"./plain.atto\";", "", StringComparison.Ordinal) + local + plain +
                "pub fnc main(): int { return foo.bar() + foo.bar.one() * 2 + foo.bar.baz.twice(0); }",
                "imported, dotted and plain modules with a common prefix");
            Runs("fnc help(): int { return 1; } define module foo { fnc help(): int { return 41; } pub fnc one(): int { return help(); } } " +
                "define module other { pub fnc main(): int { return foo.one(); } } pub fnc main(): int { return other.main() + help(); }",
                "a member comes before an outside function, and a module may call an earlier one");
            Runs(local + "fnc foo(): int { return 41; } pub fnc main(): int { return foo() + foo.bar.one(); }", "a function may share the first component");
            Runs(local + "fnc other(int foo): int { return foo; } pub fnc main(): int { return other(41) + foo.bar.one(); }", "a dotted name is free where its path is unused");
            Runs(plain + "fnc other(int foo): int { return foo; } pub fnc main(): int { return other(2) + foo.bar(); }", "a plain name is free where its path is unused");
            Refuses(local + "pub fnc main(): int { val int foo = 41; return foo + foo.bar.one(); }", "a local shares a used dotted path", "E_MODULE_PATH_AMBIGUOUS");
            Refuses(plain + "fnc other(int foo): int { return foo + foo.bar(); } pub fnc main(): int { return other(2); }", "a parameter shares a used plain path", "E_MODULE_PATH_AMBIGUOUS");
            Refuses(local + "pub fnc main(): int { return foo.bar.hidden(); }", "a file-local module keeps its private members");
            Refuses(local + "pub fnc main(): int { return hidden(); }", "a member needs its module name outside");
            Refuses(local + local + "pub fnc main(): int { return foo.bar.one(); }", "a module is declared once", "Duplicate module");
            Refuses("import module foo from \"./plain.atto\";\n" + plain + "pub fnc main(): int { return foo.bar(); }", "a module is declared or imported", "Duplicate module");
            Refuses("define module foo { define module bar { pub fnc one(): int { return 1; } } } pub fnc main(): int { return 1; }", "modules do not nest", "inside another module");
            Refuses("define module foo { pub fnc one(): int { return 1; } end pub fnc main(): int { return foo.one(); }", "a braced file-local module closes with a brace");
            Refuses("define module foo as pub fnc one(): int { return 1; } } pub fnc main(): int { return foo.one(); }", "an `as` file-local module closes with end");
            Refuses("define module a.b.c.d.e.f.g.h.i { pub fnc one(): int { return 1; } } pub fnc main(): int { return 1; }", "a file-local name has at most eight components", "eight components");
            // A library keeps the modules beside its functions to itself.
            Write("mixed.atto", local + "pub fnc seven(): int { return foo.bar.one() * 7; }");
            Runs("import fnc seven from \"./mixed.atto\"; pub fnc main(): int { return seven() * 6; }", "a library uses its own module");
            Refuses("import module foo.bar from \"./mixed.atto\"; pub fnc main(): int { return foo.bar.one(); }", "a module beside other code is not exported", "does not match declared module");
            Write("whole.atto", "define module app.start as fnc help(): int { return 42; } pub fnc main(): int { return help(); } end");
            Require(OresSourceModuleCompiler.Compile(Path.Combine(root, "whole.atto"), new[] { root }).Module.Helpers.Count == 1, "a module that fills the entry file may hold main");

            // std/env is staged but is NOT yet compiler-linked on .NET.
            // Reserved library roots MUST fail before consulting project files,
            // including a locally planted, same-named shadow module.
            Directory.CreateDirectory(Path.Combine(root, "std"));
            Write("std/env.atto", "define module std_env as " +
                "pub fnc get(String name):Option<String>{return Some(\"SHADOWED\");} end");
            foreach (string alias in new[] {
                "std/env", "std/env.atto", "std/env.ores",
                "ores.std/env", "atto.std/env", "atto.std/env.atto"
            })
            {
                Write("main.ores", "import module std_env from \"" + alias +
                    "\"; pub fnc main():int{return 42;}");
                Reject(Compile, "compiler-owned std/env must fail closed before .NET linker admission",
                    "unsupported compiler-owned AttoLang library namespace");
            }

            // A source actor graph must be denied before even attempting to
            // resolve a missing module dependency or emitting linked CIL.
            Write("main.ores", "import fnc not_found from \"./missing\"; fnc main():int { return 1 pipe 2; }");
            Reject(Compile, "actor pipe denied before module import discovery",
                "E_ACTOR_PIPE_BACKEND_UNSUPPORTED");
            Write("main.ores", "import fnc twice from \"./base\"; import fnc twice from \"./base\"; fnc main():int { return twice(21); }");
            Reject(Compile, "duplicate import bindings");
            Write("base.ores", "import fnc first from \"./main\"; pub fnc twice(int n):int { return n; }");
            Write("main.ores", "import fnc twice from \"./base\"; pub fnc first():int { return 1; } fnc main():int { return twice(21); }");
            Reject(Compile, "cycles do not bypass recursive ABI gate");
            File.WriteAllText(outside, "pub fnc first():int { return 1; }");
            Write("main.ores", "import fnc first from \"../" + Path.GetFileName(outside) + "\"; fnc main():int { return first(); }");
            Reject(Compile, "source root escape", "escapes explicit source roots");
            Write("main.ores", "fnc main():int { return 42; }");
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root, "main.ores"), new[] { root, root + Path.DirectorySeparatorChar }), "duplicate normalized roots");
            Write("main.ores", "import fnc twice from \"./base\"; fnc main():int { return twice(21); }");
            File.WriteAllBytes(Path.Combine(root, "base.ores"), new byte[] { 0xff, 0xfe });
            Reject(Compile, "invalid UTF-8 source cannot enter source identity graph", "strict UTF-8");
            Directory.CreateDirectory(Path.Combine(root, "dependency"));
            Write("dependency/.oreslangc.cfg.toml", "schema_version = \"1\"");
            Write("dependency/helper.ores", "pub fnc twice(int n):int { return n * 2; }");
            Write("main.ores", "import fnc twice from \"./dependency/helper\"; fnc main():int { return twice(21); }");
            Reject(Compile, "nested dependency needs explicit authority");
            Require(OresSourceModuleCompiler.Compile(Path.Combine(root, "main.ores"),
                new[] { root, Path.Combine(root, "dependency") }).Sources.Count == 2, "explicit dependency root admitted");
            if (!OperatingSystem.IsWindows())
            {
                File.Delete(Path.Combine(root, "dependency/.oreslangc.cfg.toml"));
                File.CreateSymbolicLink(Path.Combine(root, "dependency/.oreslangc.cfg.toml"), Path.Combine(root, "dependency/missing.cfg"));
                Reject(Compile, "dangling package marker retains dependency boundary", "explicit dependency source root");
                File.CreateSymbolicLink(Path.Combine(root, "alias.ores"), Path.Combine(root, "dependency/helper.ores"));
                Write("main.ores", "import fnc twice from \"./alias\"; fnc main():int { return twice(21); }");
                Reject(Compile, "reparse aliases rejected");
            }
            // Canonical source files use the SAME real typed linker and CIL
            // emitter, not a parallel snapshot validator or a fallback parser.
            Write("main.atto",
                "import module left from \"./left.atto\"; import module right from \"./right.atto\"; " +
                "pub fnc main():int { return left.value(10) + right.value(11); }");
            Write("left.atto",
                "import fnc twice from \"./base.atto\"; " +
                "define module left as pub fnc value(int n)->int{return twice(n);} end");
            Write("right.atto",
                "define module right as pub fnc value(int n):int{return n * 2;} end");
            Write("base.atto","pub fnc twice(int n):int{return n * 2;}");
            var canonical = OresSourceModuleCompiler.Compile(
                Path.Combine(root,"main.atto"), new[] { root });
            Require(canonical.Sources.Count == 4, "canonical .atto graph has four real parsed units");
            Require(canonical.Sources.All(x => x.Path.EndsWith(".atto", StringComparison.Ordinal)),
                "canonical imports never rewrite into legacy .ores files");
            string attoAssembly = Path.Combine(root, "AttoGenerated.dll");
            CilEmitter.EmitLibrary(canonical.Module, attoAssembly);
            using (var image = AssemblyDefinition.ReadAssembly(attoAssembly))
            {
                var program = image.MainModule.Types.Single(t => t.Name == "OresProgram");
                Require(CfgCilTestInterpreter.Evaluate(program.Methods.Single(m => m.Name == "Run")) == 42,
                    "canonical .atto imported methods execute as typed CIL");
            }
            Write("text.atto", """
                define pub module text as
                  pub fnc route(String segment, String needle, String replacement): String {
                    return "/" + segment.replace_literal(needle, replacement);
                  }
                end
                """);
            Write("text-main.atto", """
                import module text from "./text.atto";
                pub fnc main(): int {
                  return text.route("aa😀", "a", "aa") == "/aaaa😀" ? 42 : 1;
                }
                """);
            SourceModuleCompilation CompileText() => OresSourceModuleCompiler.Compile(
                Path.Combine(root, "text-main.atto"), new[] { root });
            var text = CompileText();
            Require(text.Module.Helpers.Single().ResultType == IrValueType.GuestText,
                "linked String return retains its ABI");
            string textAssembly = Path.Combine(root, "TextGenerated.dll");
            CilEmitter.EmitLibrary(text.Module, textAssembly);
            using (var image = AssemblyDefinition.ReadAssembly(textAssembly))
            {
                var helper = image.MainModule.Types.Single(t => t.Name == "OresProgram")
                    .Methods.Single(m => m.Name.StartsWith("helper_", StringComparison.Ordinal));
                Require(helper.Body.MaxStackSize >= 3, "literal replacement requires three CIL stack slots");
                Require(helper.Body.Instructions.Any(i => i.Operand is MethodReference
                    { Name: "ReplaceLiteralText", Parameters.Count: 3 }), "literal replacement has a typed call");
            }
            Write("text-main.atto", """
                import module text from "./text.atto";
                pub fnc main(): int { return text.route("a", 1, "") == "" ? 42 : 1; }
                """);
            Reject(CompileText, "linked String arguments are not coerced", "Typed helper argument type mismatch");
            Write("text-main.atto", """
                pub fnc main(): int { return "a".replace_literal(1, "") == "" ? 42 : 1; }
                """);
            Reject(CompileText, "literal replacement requires a String needle", "needle must be String");
            var attoHash = canonical.GraphSha256;
            Write("base.atto", "pub fnc twice(int n):int{return n * 2;} // atto body mutation");
            var changedAtto = OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root});
            Require(changedAtto.GraphSha256 != attoHash,"mutated transitive .atto bytes change graph identity");
            // Changing a source comment proves only the graph digest changes.
            // Also mutate executable semantics and insist the REAL typed CIL
            // emitter/interpreter reflects the new transitive module behavior.
            Write("base.atto", "pub fnc twice(int n):int{return n * 3;}");
            var changedBehavior = OresSourceModuleCompiler.Compile(
                Path.Combine(root,"main.atto"),new[]{root});
            Require(changedBehavior.GraphSha256 != attoHash,
                "transitive semantic mutation must change graph identity");
            string changedAssembly = Path.Combine(root, "AttoSemanticMutation.dll");
            CilEmitter.EmitLibrary(changedBehavior.Module, changedAssembly);
            using (var changedImage = AssemblyDefinition.ReadAssembly(changedAssembly))
            {
                var changedProgram = changedImage.MainModule.Types.Single(t => t.Name == "OresProgram");
                Require(CfgCilTestInterpreter.Evaluate(
                    changedProgram.Methods.Single(m => m.Name == "Run")) == 52,
                    "real linked CIL must reflect mutated imported helper rather than stale result 42");
            }
            Require(!File.ReadAllBytes(attoAssembly).AsSpan().SequenceEqual(
                File.ReadAllBytes(changedAssembly)),
                "compiler must not return stale CIL when imported module behavior changes");
            Write("base.atto", "pub fnc twice(int n):int{return n * 2;}");
            Write("main.atto", "import fnc twice from \"./base.txt\"; fnc main():int{return twice(21);}");
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "unknown source extension stays denied", "not .atto/.ores");
            Write("main.atto", "import fnc twice from \"./missing.atto\"; fnc main():int{return twice(21);}");
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "missing canonical source stays denied");
            Write("main.atto", "import fnc twice from \"./base.atto\"; fnc main():int{return twice(21);}");
            File.WriteAllBytes(Path.Combine(root,"base.atto"),new byte[]{0xff,0xfe});
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "invalid canonical UTF-8 stays denied", "strict UTF-8");
            // Canonical source graph negative tests must go through the real
            // compiler linker; no source-text substring-only policy oracle.
            Write("base.atto", "pub fnc twice(int n):int{return n * 2;}");
            Write("main.atto",
                "import fnc twice from \"./base.atto\"; import fnc twice from \"./base.atto\"; " +
                "fnc main():int{return twice(21);}");
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "canonical duplicate imported callable");
            Write("base.atto","fnc hidden(int n):int{return n;}");
            Write("main.atto",
                "import fnc hidden from \"./base.atto\"; fnc main():int{return hidden(42);}");
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "canonical private callable cannot escape module");
            Write("base.atto","pub fnc twice(int n):int{return n * 2;}");
            Write("main.atto",
                "import fnc twice from \"atto.core/numeric\"; fnc main():int{return twice(21);}");
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "canonical registry import cannot silently fall back to local files",
                "does not name a public function in @atto.core/numeric.atto");
            Write("legacy-local.ores","pub fnc twice(int n):int{return n * 2;}");
            Write("main.atto",
                "import fnc twice from \"./legacy-local.ores\"; fnc main():int{return twice(21);}");
            var mixed = OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root});
            Require(mixed.Sources.Count==2 && mixed.Sources.Any(x=>x.Path.EndsWith("legacy-local.ores")),
                "explicit legacy .ores import from canonical .atto graph admitted only by intent");
            string mixedAssembly = Path.Combine(root,"AttoMixedLegacy.dll");
            CilEmitter.EmitLibrary(mixed.Module, mixedAssembly);
            using (var mixedImage = AssemblyDefinition.ReadAssembly(mixedAssembly))
                Require(CfgCilTestInterpreter.Evaluate(
                    mixedImage.MainModule.Types.Single(t => t.Name == "OresProgram")
                        .Methods.Single(m => m.Name == "Run"))==42,
                    "explicit mixed .atto→.ores import must execute through typed CIL");
            Write("main.atto",
                "import fnc twice from \"./base\"; fnc main():int{return twice(21);}");
            Write("base.ores","pub fnc twice(int n):int{return n * 2;}");
            // A canonical importer selects its .atto twin, even if .ores
            // exists beside it. Legacy importers retain their fallback.
            Write("base.ores", "pub fnc twice(int n):int{return 7;}");
            var canonicalTwin = OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root});
            Require(canonicalTwin.Sources.Any(x=>x.Path.EndsWith("base.atto")) &&
                    !canonicalTwin.Sources.Any(x=>x.Path.EndsWith("base.ores")),
                "canonical unsuffixed import must select only .atto");
            string twinAssembly = Path.Combine(root,"AttoCanonicalTwin.dll");
            CilEmitter.EmitLibrary(canonicalTwin.Module, twinAssembly);
            using (var twinImage = AssemblyDefinition.ReadAssembly(twinAssembly))
                Require(CfgCilTestInterpreter.Evaluate(twinImage.MainModule.Types.Single(t => t.Name == "OresProgram")
                    .Methods.Single(m => m.Name == "Run")) == 42, "canonical twin guest result");
            File.Delete(Path.Combine(root,"base.atto"));
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "canonical extensionless import cannot fall back to legacy", "Source import is missing");
            Write("base.ores", "pub fnc twice(int n):int{return n * 2;}");
            Write("legacy-entry.ores", "import fnc twice from \"./base\"; fnc main():int{return twice(21);}");
            var legacySuffix = OresSourceModuleCompiler.Compile(Path.Combine(root,"legacy-entry.ores"),new[]{root});
            Require(legacySuffix.Sources.Any(x=>x.Path.EndsWith("base.ores")), "legacy importer preserves legacy fallback");
            string suffixAssembly = Path.Combine(root,"AttoUnsuffixedLegacy.dll");
            CilEmitter.EmitLibrary(legacySuffix.Module, suffixAssembly);
            using (var suffixImage = AssemblyDefinition.ReadAssembly(suffixAssembly))
                Require(CfgCilTestInterpreter.Evaluate(suffixImage.MainModule.Types.Single(t => t.Name == "OresProgram")
                    .Methods.Single(m => m.Name == "Run")) == 42, "legacy fallback guest result");
            string externalAtto = root+"-outside.atto";
            try
            {
                File.WriteAllText(externalAtto,"pub fnc twice(int n):int{return n;}");
                Write("main.atto",
                    "import fnc twice from \"../"+Path.GetFileName(externalAtto)+
                    "\"; fnc main():int{return twice(42);}");
                Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                    "canonical .atto traversal beyond source root", "escapes explicit source roots");
            }
            finally { File.Delete(externalAtto); }
            string dependencyAtto = Path.Combine(root,"atto-dep");
            Directory.CreateDirectory(dependencyAtto);
            Write("atto-dep/.ores.pkg.toml","schema_version=\"1\"");
            Write("atto-dep/helper.atto","pub fnc twice(int n):int{return n*2;}");
            Write("main.atto",
                "import fnc twice from \"./atto-dep/helper.atto\"; fnc main():int{return twice(21);}");
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "nested canonical package requires explicit dependency root");
            Require(OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),
                new[]{root,dependencyAtto}).Sources.Count==2,
                "explicit atto package dependency root admitted");
            Write("main.atto",
                "import fnc twice from \"./base.atto\"; fnc main():int{return twice(21);}");
            File.WriteAllBytes(Path.Combine(root,"base.atto"),new byte[]{0xef,0xbb,0xbf});
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "canonical BOM source is not admitted", "BOM");
            File.WriteAllBytes(Path.Combine(root,"base.atto"),new byte[1_048_577]);
            Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                "canonical oversized source is not admitted", "1 MiB");
            if (!OperatingSystem.IsWindows())
            {
                File.Delete(Path.Combine(root,"base.atto"));
                File.CreateSymbolicLink(Path.Combine(root,"base.atto"),
                    Path.Combine(root,"legacy-local.ores"));
                Reject(() => OresSourceModuleCompiler.Compile(Path.Combine(root,"main.atto"),new[]{root}),
                    "canonical .atto symlink import must not redirect to legacy source");
            }
            // The compiler-owned atto.core/identity resource is parsed and
            // typed-linked by the same real linker/CIL path as local sources.
            // Canonical and legacy names share one immutable bundled unit.
            var coreAliases = new[] {
                "atto.core/identity", "atto.core/identity.atto", "atto.core/identity.ores",
                "ores.core/identity", "ores.core/identity.atto", "ores.core/identity.ores"
            };
            foreach (var alias in coreAliases)
            {
                Write("core-entry.atto",
                    "import module identity from \"" + alias +
                    "\"; pub fnc main():int{return identity.passthrough(42);}");
                var core = OresSourceModuleCompiler.Compile(
                    Path.Combine(root, "core-entry.atto"), new[] { root });
                Require(core.Sources.Count == 2, "exactly two graph units for " + alias);
                Require(core.Sources.Count(x => x.Path == "@atto.core/identity.atto") == 1,
                    "single compiler-owned canonical source identity for " + alias);
                Require(core.Sources.Single(x => x.Path == "@atto.core/identity.atto").Utf8Bytes > 0,
                    "compiler-owned resource has a real source-byte witness");
                string coreAssembly = Path.Combine(root, "AttoCoreIdentity.dll");
                CilEmitter.EmitLibrary(core.Module, coreAssembly);
                using var coreImage = AssemblyDefinition.ReadAssembly(coreAssembly);
                Require(CfgCilTestInterpreter.Evaluate(
                    coreImage.MainModule.Types.Single(x => x.Name == "OresProgram")
                        .Methods.Single(x => x.Name == "Run")) == 42,
                    "compiler-owned source actually linked and executed via typed CIL");
            }
            Directory.CreateDirectory(Path.Combine(root, "atto.core"));
            File.WriteAllText(Path.Combine(root, "atto.core", "identity.atto"),
                "define module identity as pub fnc passthrough(int value):int{return 99;} end");
            Write("core-entry.atto",
                "import module identity from \"atto.core/identity\"; " +
                "pub fnc main():int{return identity.passthrough(42);}");
            var shadowDenied = OresSourceModuleCompiler.Compile(
                Path.Combine(root, "core-entry.atto"), new[] { root });
            Require(shadowDenied.Sources.All(x => x.Path != "0/atto.core/identity.atto"),
                "ambient Core path must never replace embedded resource");
            string shadowAssembly = Path.Combine(root, "AttoCoreShadowProof.dll");
            CilEmitter.EmitLibrary(shadowDenied.Module, shadowAssembly);
            using (var shadowImage = AssemblyDefinition.ReadAssembly(shadowAssembly))
                Require(CfgCilTestInterpreter.Evaluate(
                    shadowImage.MainModule.Types.Single(x => x.Name == "OresProgram")
                        .Methods.Single(x => x.Name == "Run")) == 42,
                    "project-local Core shadow did not override compiler source");
            foreach (var invalid in new[] {
                "atto.core/missing", "atto.core/identity/",
                "atto.core/../identity", "atto.alloc/identity",
                "atto.std/identity", "atto.runtime.actor/identity"
            })
            {
                Write("core-entry.atto",
                    "import module identity from \"" + invalid +
                    "\"; pub fnc main():int{return identity.passthrough(42);}");
                Reject(() => OresSourceModuleCompiler.Compile(
                    Path.Combine(root, "core-entry.atto"), new[] { root }),
                    "unsupported or malformed canonical namespace " + invalid);
            }
            Write("core-entry.atto",
                "import module counterfeit from \"atto.core/identity\"; " +
                "pub fnc main():int{return counterfeit.passthrough(42);}");
            Reject(() => OresSourceModuleCompiler.Compile(
                Path.Combine(root, "core-entry.atto"), new[] { root }),
                "compiler-owned declared module alias mismatch");
            Console.WriteLine("PASS stage-1 compiler-owned atto.core/identity embedded source, CIL execution and namespace-shadow negatives");
            // Canonical compiler-owned numeric.atto is linked unchanged,
            // including if/; do/fi and early returns. It is NOT rewritten
            // to host C# or silently replaced with built-in min/max methods.
            var numericCases = new (string Expression, long Result)[] {
                ("numeric.min_int(40,42)",40),
                ("numeric.min_int(42,40)",40),
                ("numeric.min_int(42,42)",42),
                ("numeric.max_int(40,42)",42),
                ("numeric.max_int(42,40)",42),
                ("numeric.max_int(42,42)",42),
                ("numeric.clamp_int(50,0,42)",42),
                ("numeric.clamp_int(-10,0,42)",0),
                ("numeric.clamp_int(20,0,42)",20),
                ("numeric.clamp_int(2,10,5)",10),
                ("numeric.clamp_int(5,5,5)",5),
                ("numeric.max_int(-9223372036854775807,9223372036854775807)",
                    9223372036854775807)
            };
            foreach (var (expression, expected) in numericCases)
            {
                Write("numeric-entry.atto",
                    "import module numeric from \"atto.core/numeric\"; " +
                    "pub fnc main():int{return " + expression + ";}");
                var linkedNumeric = OresSourceModuleCompiler.Compile(
                    Path.Combine(root, "numeric-entry.atto"), new[] { root });
                Require(linkedNumeric.Sources.Count == 2 &&
                    linkedNumeric.Sources.Count(x => x.Path=="@atto.core/numeric.atto")==1,
                    "compiler-owned Core numeric source identity is bound to graph");
                string executable = Path.Combine(root, "AttoCoreNumeric.dll");
                CilEmitter.EmitLibrary(linkedNumeric.Module, executable);
                using var image = AssemblyDefinition.ReadAssembly(executable);
                var actual = CfgCilTestInterpreter.Evaluate(
                    image.MainModule.Types.Single(x => x.Name=="OresProgram")
                        .Methods.Single(x => x.Name=="Run"));
                Require(actual==expected,
                    "canonical numeric guest result mismatch: " + expression);
            }
            foreach (string alias in new[] {
                "core.numeric",
                "atto.core/numeric", "atto.core/numeric.atto",
                "atto.core/numeric.ores", "ores.core/numeric",
                "ores.core/numeric.atto", "ores.core/numeric.ores"
            })
            {
                Write("numeric-entry.atto", "import module numeric from \"" + alias +
                    "\"; pub fnc main():int{return numeric.max_int(40,42);}");
                var linked = OresSourceModuleCompiler.Compile(
                    Path.Combine(root, "numeric-entry.atto"), new[] { root });
                Require(linked.Sources.Single(x => x.Path=="@atto.core/numeric.atto").Utf8Bytes > 0,
                    "all canonical and legacy numeric imports bind bundled real source");
            }
            Directory.CreateDirectory(Path.Combine(root,"atto.core"));
            Write("atto.core/numeric.atto",
                "define module numeric as pub fnc max_int(int l,int r):int{return 99;} end");
            Write("numeric-entry.atto",
                "import module numeric from \"atto.core/numeric\"; " +
                "pub fnc main():int{return numeric.max_int(40,42);}");
            var numericShadow=OresSourceModuleCompiler.Compile(
                Path.Combine(root,"numeric-entry.atto"),new[]{root});
            Require(numericShadow.Sources.All(x=>x.Path!="0/atto.core/numeric.atto"),
                "project-local numeric shadow path cannot claim canonical source");
            CilEmitter.EmitLibrary(numericShadow.Module,Path.Combine(root,"NumericShadow.dll"));
            using (var shadowImage = AssemblyDefinition.ReadAssembly(Path.Combine(root,"NumericShadow.dll")))
                Require(CfgCilTestInterpreter.Evaluate(
                    shadowImage.MainModule.Types.Single(x=>x.Name=="OresProgram")
                        .Methods.Single(x=>x.Name=="Run"))==42,
                    "project numeric shadow did not alter compiled Core guest");
            foreach (string invalid in new[] {
                "atto.core/numeric/", "atto.core/../numeric",
                "atto.core/numeric//", "atto.core/unknown",
                "core..numeric", "core.unknown", "core.numeric.", "core/numeric.x",
                "atto.alloc/numeric", "atto.std/numeric",
                "atto.runtime.actor/numeric"
            })
            {
                Write("numeric-entry.atto", "import module numeric from \"" + invalid +
                    "\"; pub fnc main():int{return numeric.max_int(40,42);}");
                Reject(()=>OresSourceModuleCompiler.Compile(
                    Path.Combine(root,"numeric-entry.atto"),new[]{root}),
                    "invalid compiler-owned numeric import "+invalid);
            }
            Write("numeric-entry.atto",
                "import module fake from \"atto.core/numeric\"; " +
                "pub fnc main():int{return fake.max_int(40,42);}");
            Reject(()=>OresSourceModuleCompiler.Compile(
                Path.Combine(root,"numeric-entry.atto"),new[]{root}),
                "numeric module alias mismatch must fail");
            Write("broken-do-fi.atto",
                "pub fnc main():int{if 1>0; do return 42; return 0;}");
            Reject(()=>OresSourceModuleCompiler.Compile(
                Path.Combine(root,"broken-do-fi.atto"),new[]{root}),
                "missing fi cannot escape typed block validation");
            // One canonical imported numeric .atto compile, three *real*
            // compiler-emitted helper MethodDefs, and 30,000 parameterized
            // CIL executions against an independent signed i64 reference.
            Write("numeric-entry.atto",
                "import module numeric from \"atto.core/numeric\"; " +
                "pub fnc main():int{return numeric.clamp_int(50,0,42);}");
            var numericBatch = OresSourceModuleCompiler.Compile(
                Path.Combine(root, "numeric-entry.atto"), new[] { root });
            string numericBatchFile = Path.Combine(root, "AttoCoreNumericBatch.dll");
            CilEmitter.EmitLibrary(numericBatch.Module, numericBatchFile);
            using (var numericImage = AssemblyDefinition.ReadAssembly(numericBatchFile))
            {
                var emitted = numericImage.MainModule.Types.Single(x => x.Name == "OresProgram");
                long[] edges = {
                    long.MinValue, long.MinValue+1, -43, -1, 0, 1, 42,
                    long.MaxValue-1, long.MaxValue
                };
                foreach (string operation in new[] { "min_int", "max_int", "clamp_int" })
                {
                    string canonicalMethodName = "helper_m_" +
                        Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(
                            System.Text.Encoding.UTF8.GetBytes("@atto.core/numeric.atto\0" + operation)));
                    var helper = emitted.Methods.Single(x => x.Name == canonicalMethodName);
                    Require(helper.IsPrivate && helper.IsStatic &&
                        helper.Parameters.Count == (operation == "clamp_int" ? 3 : 2),
                        "exact canonical numeric helper ABI missing: " + operation);
                    ulong rng = 0x6a09e667f3bcc909UL;
                    ulong NextNumericBits()
                    {
                        unchecked
                        {
                            ulong z = (rng += 0x9e3779b97f4a7c15UL);
                            z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9UL;
                            z = (z ^ (z >> 27)) * 0x94d049bb133111ebUL;
                            return z ^ (z >> 31);
                        }
                    }
                    ulong digest = 14695981039346656037UL;
                    for (int i = 0; i < 10_000; i++)
                    {
                        long a, b, c;
                        if (i < edges.Length * edges.Length * edges.Length)
                        {
                            a = edges[(i / (edges.Length * edges.Length)) % edges.Length];
                            b = edges[(i / edges.Length) % edges.Length];
                            c = edges[i % edges.Length];
                        }
                        else
                        {
                            a = unchecked((long)NextNumericBits());
                            b = unchecked((long)NextNumericBits());
                            c = unchecked((long)NextNumericBits());
                        }
                        long expected = operation switch
                        {
                            "min_int" => a < b ? a : b,
                            "max_int" => a > b ? a : b,
                            "clamp_int" => b > c ? b : (a < b ? b : (a > c ? c : a)),
                            _ => throw new FormatException("Invalid numeric differential operation")
                        };
                        var inputs = operation == "clamp_int"
                            ? new[] { a, b, c } : new[] { a, b };
                        long actual = CfgCilTestInterpreter.Evaluate(helper, inputs);
                        Require(actual == expected,
                            "Compiler-emitted CIL numeric differential mismatch for " +
                            operation + ", index " + i);
                        digest = unchecked((digest ^ (ulong)actual) * 1099511628211UL);
                    }
                    string checksum = digest.ToString("x16");
                    string expectedChecksum = operation switch
                    {
                        "min_int" => "a52c659779088c2b",
                        "max_int" => "bb3870b3c10fd615",
                        "clamp_int" => "e71b3e7766936548",
                        _ => throw new FormatException("Invalid numeric differential operation")
                    };
                    Require(checksum == expectedChecksum,
                        "Numeric CIL differential checksum disagrees with independent Forge oracle");
                }
            }
            string packageApp = Path.Combine(root, "declared-app");
            string packageProvider = Path.Combine(root, "declared-provider");
            Directory.CreateDirectory(packageApp);
            Directory.CreateDirectory(packageProvider);
            string packageEntry = Path.Combine(packageApp, "main.atto");
            string providerFile = Path.Combine(packageProvider, "provider.atto");
            File.WriteAllText(Path.Combine(packageApp, ".atto.pkg.toml"), """
                [package]
                name = "@acme.demo.app"
                version = "1.0.0"
                [dependencies]
                "@acme.demo.provider" = { path = "../declared-provider" }
                """);
            string providerManifest = """
                [package]
                name = "@acme.demo.provider"
                version = "1.0.0"
                [namespaces]
                "routing.api" = "provider.atto"
                [exports]
                "public/router" = "routing.api"
                """;
            File.WriteAllText(Path.Combine(packageProvider, ".atto.pkg.toml"), providerManifest);
            const string providerSource = "namespace routing.api; define pub module router as pub fnc twice(int n): int { return n * 2; } fnc hidden(): int { return 1; } end";
            File.WriteAllText(providerFile, providerSource);
            const string packageMain = "import module router as route from pkg '@acme.demo.provider/public/router'; pub fnc main(): int { return route.twice(21); }";
            File.WriteAllText(packageEntry, packageMain);
            SourceModuleCompilation CompilePackage() => OresSourceModuleCompiler.Compile(packageEntry, new[] { packageApp });
            var packageCompiled = CompilePackage();
            Require(packageCompiled.Sources.Count == 4 && packageCompiled.Sources.Any(w => w.Path == "pkg/@acme.demo.provider/.atto.pkg.toml"),
                "declared path package graph records both source and manifest identities");
            string packageAssembly = Path.Combine(packageApp, "OresGenerated.dll");
            CilEmitter.EmitLibrary(packageCompiled.Module, packageAssembly);
            using (var image = AssemblyDefinition.ReadAssembly(packageAssembly))
                Require(CfgCilTestInterpreter.Evaluate(image.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single(m => m.Name == "Run")) == 42,
                    "declared package public module alias executes via linked CIL");
            foreach (var bad in new[] {
                (source: packageMain.Replace("@acme.demo.provider", "@acme.demo.absent"), diagnostic: "E_PACKAGE_UNDECLARED"),
                (source: packageMain.Replace("public/router", "provider.atto"), diagnostic: "E_PACKAGE_NAMESPACE"),
                (source: packageMain.Replace("pkg '@acme.demo.provider/public/router'", "\"../declared-provider/provider.atto\""), diagnostic: "E_PACKAGE_UNDECLARED") })
            {
                File.WriteAllText(packageEntry, bad.source);
                Reject(CompilePackage, "invalid package import", bad.diagnostic);
            }
            File.WriteAllText(packageEntry, packageMain);
            File.WriteAllText(providerFile, providerSource.Replace("pub module", "module"));
            Reject(CompilePackage, "private package module", "E_PACKAGE_NAMESPACE");
            File.WriteAllText(providerFile, providerSource.Replace("namespace routing.api", "namespace routing.other"));
            Reject(CompilePackage, "namespace ownership mismatch", "E_PACKAGE_NAMESPACE");
            File.WriteAllText(providerFile, providerSource);
            Require(packageCompiled.Warnings.Count == 0, "packages without a cycle give no warning");
            void Depend(string name, string folder) => File.WriteAllText(Path.Combine(packageProvider, ".atto.pkg.toml"),
                providerManifest + $"\n[dependencies]\n\"{name}\" = {{ path = \"../{folder}\" }}\n");
            Depend("@acme.demo.app", "declared-app");
            const string wayRound = "warning: W_PACKAGE_CYCLE: @acme.demo.app -> @acme.demo.provider -> @acme.demo.app; packages that depend on each other cannot be published";
            Require(CompilePackage().Warnings.SequenceEqual([wayRound]), "packages that depend on each other compile with one warning");
            Require(OresStructuredParser.EmitOwnedNominalModules(packageEntry, [packageApp]).Warnings.SequenceEqual([wayRound]),
                "the nominal profile gives the same warning");
            // The provider imports a file of the app and has one with the same path itself.
            string appManifest = File.ReadAllText(Path.Combine(packageApp, ".atto.pkg.toml"));
            File.WriteAllText(Path.Combine(packageApp, ".atto.pkg.toml"), appManifest +
                "\n[namespaces]\n\"base.api\" = \"base.atto\"\n[exports]\n\"base\" = \"base.api\"\n");
            const string baseSource = "namespace base.api; define pub module base as pub fnc one(): int { return 1; } end";
            File.WriteAllText(Path.Combine(packageApp, "base.atto"), baseSource);
            File.WriteAllText(Path.Combine(packageProvider, "base.atto"), baseSource.Replace("return 1;", "return 900;"));
            File.WriteAllText(providerFile, providerSource
                .Replace("namespace routing.api;", "namespace routing.api; import module base as app from pkg '@acme.demo.app/base';")
                .Replace("return n * 2;", "return n * 2 + app.one() - 1;"));
            var circle = CompilePackage();
            Require(circle.Warnings.SequenceEqual([wayRound]), "a dependency that imports the root gives one warning");
            string circleAssembly = Path.Combine(packageApp, "OresCircle.dll");
            CilEmitter.EmitLibrary(circle.Module, circleAssembly);
            using (var image = AssemblyDefinition.ReadAssembly(circleAssembly))
                Require(CfgCilTestInterpreter.Evaluate(image.MainModule.Types.Single(t => t.Name == "OresProgram").Methods.Single(m => m.Name == "Run")) == 42,
                    "a dependency that imports the root gets the root's file");
            File.WriteAllText(Path.Combine(packageApp, "base.atto"), baseSource.Replace("pub module", "module"));
            Reject(CompilePackage, "private module of the root", "E_PACKAGE_NAMESPACE");
            File.WriteAllText(Path.Combine(packageApp, ".atto.pkg.toml"), appManifest);
            File.WriteAllText(providerFile, providerSource);
            Depend("@acme.demo.provider", "declared-provider");
            Reject(CompilePackage, "package that depends on itself", "E_PACKAGE_CYCLE");
            // The language asks for 64 packages; 128 is the limit here, also in one long ring.
            // In "all", each of them depends on every other one.
            foreach (var (count, all) in new[] { (64, false), (128, false), (129, false), (64, true) })
            {
                string ring = Path.Combine(root, (all ? "all" : "ring") + count);
                for (int at = 0; at < count; at++)
                {
                    string needs = string.Concat((all ? Enumerable.Range(0, count).Where(other => other != at) : [(at + 1) % count])
                        .Select(other => $"\"@acme.demo.p{other}\" = {{ path = \"../p{other}\" }}\n"));
                    Directory.CreateDirectory(Path.Combine(ring, "p" + at));
                    File.WriteAllText(Path.Combine(ring, "p" + at, ".atto.pkg.toml"),
                        $"[package]\nname = \"@acme.demo.p{at}\"\nversion = \"1.0.0\"\n[dependencies]\n{needs}");
                }
                string ringEntry = Path.Combine(ring, "p0", "main.atto");
                File.WriteAllText(ringEntry, "pub fnc main(): int { return 42; }");
                SourceModuleCompilation CompileRing() => OresSourceModuleCompiler.Compile(ringEntry, new[] { Path.Combine(ring, "p0") });
                if (count > 128) Reject(CompileRing, "more packages than the limit", "E_PACKAGE_LIMIT");
                else Require(CompileRing().Warnings.Count == (all ? count * (count - 1) / 2 : 1), $"a cycle of {count} packages compiles with one warning for each way back");
            }
            Console.WriteLine("PASS declared path package exports, CIL result and negative graph boundaries");
            Console.WriteLine("PASS compiler-emitted canonical numeric CIL: 30000 parameterized signed-i64 differential results");
            Console.WriteLine("PASS canonical numeric.atto compiler-owned 12 CIL results, six aliases, shadowing and negative imports");
            Console.WriteLine("PASS canonical .atto negative imports, nested package authority, witness and path guards");
            Console.WriteLine("PASS AttoLang .atto real module-linking, typed CIL execution, source identity and negatives");
            Console.WriteLine("PASS source module graph, scoped imports, typed calls, CIL, source identity and fail-closed boundaries");
        }
        finally { Directory.Delete(root, true); File.Delete(outside); }

        void Write(string path, string source) => File.WriteAllText(Path.Combine(root, path), source);
        SourceModuleCompilation Compile() => OresSourceModuleCompiler.Compile(Path.Combine(root, "main.ores"), new[] { root });
    }

    private static void Require(bool value, string why)
    { if (!value) throw new Exception("Source module linking: " + why); }
    private static void Reject(Func<SourceModuleCompilation> compile, string why, string? diagnostic = null)
    {
        try { _ = compile(); }
        catch (Exception failure) when (failure is FormatException or IOException)
        {
            if (diagnostic is not null && !failure.Message.Contains(diagnostic, StringComparison.Ordinal))
                throw new Exception("Wrong rejection for " + why + ": " + failure.Message);
            return;
        }
        throw new Exception("Expected module rejection: " + why);
    }
}
