using Mono.Cecil;
using Mono.Cecil.Cil;
using Ores.Net.Compiler;

internal static class DotnetHostImportTests
{
    public static void Run()
    {
        MinForwardPort();
        StructuredCfgMinMax();
        StructuredSourceMinMax();
        StructuredSourceAbs();
        StructuredForeignOverflowRegion();
        StructuredForeignOverflowDifferential();
        SimultaneousCfgEdgeTransfers();
        StructuredOverflowRegions();
        StructuredOverflowDifferential();
        PublishedInteropExamples();
        const string source =
            "import dotnet \"System.Math\" as HostMath; " +
            "pub fnc main() -> int { return HostMath.Abs(-42); }";
        var grant = DotnetHostImportPolicy.MathI64V0;
        Reject(() => OresParser.Parse(source), "host import admitted without capability");
        Reject(() => OresIrLowering.Lower(new DotnetMathAbsI64(new Literal(7))),
            "forged CLR AST admitted without capability");
        var typed = OresIrLowering.Lower(OresParser.Parse(source, grant), policy: grant);
        Check(typed.Instructions.Count(x => x.Opcode == IrOpcode.DotnetMathAbsI64) == 1,
            "exactly one typed CLR call lowered through verified SSA");
        // Advisory static facts v0 intentionally asserts an empty call graph.
        // A verified external CLR call must not be misreported as zero edges.
        Reject(() => StaticFactsV0Exporter.FromCompiledScalarSource(source, grant),
            "CLR host call erased from zero-edge static-facts exporter");
        Reject(() => ManagedSourceEmitter.Emit(typed, ManagedSourceTarget.CSharp),
            "host CLR call silently rewritten into unsupported C# source");
        Reject(() => ManagedSourceEmitter.Emit(typed, ManagedSourceTarget.FSharp),
            "host CLR call silently rewritten into unsupported F# source");

        const string maxSource =
            "import dotnet \"System.Math\" as Math; " +
            "pub fnc main() -> int { return Math.Max(10,42); }";
        Reject(() => OresParser.Parse(maxSource), "Math.Max admitted without capability");
        var maxTyped = OresIrLowering.Lower(OresParser.Parse(maxSource, grant),
            policy: grant);
        Check(maxTyped.Instructions.Count(x => x.Opcode == IrOpcode.DotnetMathMaxI64) == 1,
            "exactly one typed CLR Max(i64,i64) call lowered through verified SSA");
        Reject(() => StaticFactsV0Exporter.FromCompiledScalarSource(maxSource, grant),
            "Max CLR host call erased from zero-edge static facts");

        const string nestedSource =
            "import dotnet \"System.Math\" as Math; " +
            "pub fnc main() -> int { return Math.Max(Math.Abs(-42), 10); }";
        var nestedTyped = OresIrLowering.Lower(OresParser.Parse(nestedSource, grant),
            policy: grant);
        Check(nestedTyped.Instructions.Count(x => x.Opcode == IrOpcode.DotnetMathAbsI64) == 1 &&
              nestedTyped.Instructions.Count(x => x.Opcode == IrOpcode.DotnetMathMaxI64) == 1,
            "nested Math.Abs -> Math.Max must preserve two independently typed host calls");

        string root = Path.Combine(Path.GetTempPath(),
            "atto-dotnet-import-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            string first = Path.Combine(root, "OresGenerated.dll");
            string second = Path.Combine(root, "repeat.dll");
            CilEmitter.EmitLibrary(typed, first);
            CilEmitter.EmitLibrary(typed, second);
            Check(File.ReadAllBytes(first).AsSpan().SequenceEqual(File.ReadAllBytes(second)),
                "CLR host import must emit byte-identical deterministic CIL");
            string maxOutput = Path.Combine(root, "max.dll");
            CilEmitter.EmitLibrary(maxTyped, maxOutput);
            Check(!File.ReadAllBytes(first).AsSpan().SequenceEqual(File.ReadAllBytes(maxOutput)),
                "Distinct CLR methods must affect deterministic generated assembly identity");

            // Mono.Cecil is test-only: the compiler itself must never load or
            // reflect over generated or foreign assemblies at runtime.
            using var assembly = AssemblyDefinition.ReadAssembly(first);
            var run = assembly.MainModule.Types.Single(x =>
                x.FullName == "Oreslang.Generated.OresProgram")
                .Methods.Single(x => x.Name == "Run");
            var calls = run.Body.Instructions
                .Where(x => x.OpCode == OpCodes.Call)
                .Select(x => x.Operand as MethodReference)
                .ToArray();
            Check(calls.Length == 1 && calls[0] is not null,
                "exactly one non-dynamic CLR call expected");
            var method = calls[0]!;
            Check(method.DeclaringType.FullName == "System.Math" &&
                  method.Name == "Abs" &&
                  method.ReturnType.FullName == "System.Int64" &&
                  method.Parameters.Count == 1 &&
                  method.Parameters[0].ParameterType.FullName == "System.Int64",
                "CIL method reference must pin System.Math.Abs(Int64)");
            Check(method.DeclaringType.Scope is AssemblyNameReference reference &&
                  reference.Name == "System.Runtime" &&
                  reference.Version.Major == 10,
                "CLR host call must use pinned .NET 10 framework reference");
            Check(!run.Body.Instructions.Any(x =>
                x.OpCode == OpCodes.Callvirt || x.OpCode == OpCodes.Newobj),
                "host call must not allocate or dispatch through arbitrary CLR objects");

            string nestedOutput = Path.Combine(root, "nested.dll");
            CilEmitter.EmitLibrary(nestedTyped, nestedOutput);
            using (var nestedAssembly = AssemblyDefinition.ReadAssembly(nestedOutput))
            {
                var nestedRun = nestedAssembly.MainModule.Types.Single(x =>
                    x.FullName == "Oreslang.Generated.OresProgram")
                    .Methods.Single(x => x.Name == "Run");
                var nestedCalls = nestedRun.Body.Instructions
                    .Where(x => x.OpCode == OpCodes.Call)
                    .Select(x => x.Operand as MethodReference).ToArray();
                Check(nestedCalls.Length == 2 &&
                      nestedCalls[0]?.Name == "Abs" &&
                      nestedCalls[1]?.Name == "Max" &&
                      nestedCalls.All(x => x?.DeclaringType.FullName == "System.Math" &&
                          x.ReturnType.FullName == "System.Int64"),
                    "nested CIL must call exact Math.Abs then Math.Max without dynamic dispatch");
            }

            using var maxAssembly = AssemblyDefinition.ReadAssembly(maxOutput);
            var maxRun = maxAssembly.MainModule.Types.Single(x =>
                x.FullName == "Oreslang.Generated.OresProgram")
                .Methods.Single(x => x.Name == "Run");
            var maxCalls = maxRun.Body.Instructions.Where(x => x.OpCode == OpCodes.Call)
                .Select(x => x.Operand as MethodReference).ToArray();
            Check(maxCalls.Length == 1 && maxCalls[0] is not null &&
                  maxCalls[0]!.Name == "Max" &&
                  maxCalls[0]!.DeclaringType.FullName == "System.Math" &&
                  maxCalls[0]!.ReturnType.FullName == "System.Int64" &&
                  maxCalls[0]!.Parameters.Count == 2 &&
                  maxCalls[0]!.Parameters.All(p =>
                      p.ParameterType.FullName == "System.Int64"),
                "CIL must statically pin exact Math.Max(Int64,Int64) overload");
            Check(assembly.MainModule.Mvid != maxAssembly.MainModule.Mvid,
                "Distinct CLR method contracts must not reuse the generated module identity");
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }

        foreach (var rejected in new[]
        {
            "import dotnet \"System.Math\"; fnc main():int{return 42;}",
            "import dotnet \"System.Reflection.Assembly\" as Reflect; fnc main():int{return 42;}",
            "import dotnet \"System.IO.File\" as File; fnc main():int{return 42;}",
            "import dotnet \"System.Math\" as Math; fnc main():int{return Math.Pow(2,3);}",
            "import dotnet \"System.Math\" as Math; fnc main():int{return Math.Abs(1,2);}",
            "import dotnet \"System.Math\" as Math; fnc main():int{return Other.Abs(1);}",
            "import dotnet \"System.Math\" as Math; import dotnet \"System.Math\" as Other; fnc main():int{return 1;}",
            "import dotnet \"System.Math\" as Integer; fnc main():int{return Integer.Abs(1);}",
            "import dotnet \"System.Math\" as Math; fnc main():int{return Math.Abs(1).GetType();}",
            "import dotnet \"System.Reflection.Assembly\" as Assembly; fnc main():int{return 1;}",
            "import jvm \"java.lang.Math\" as Math; fnc main():int{return 1;}",
            "import fnc abs from \"dotnet:System.Math\"; fnc main():int{return 1;}",
            "fnc main():int{return Math.Abs(7);}",
            "import dotnet \"System.Math\" as Math; fnc main():int{return Math.Max(1);}",
            "import dotnet \"System.Math\" as Math; fnc main():int{return Math.Max(1,2,3);}",
            "import dotnet \"System.Math\" as Math; fnc main():int{return Math.Max(1.5,2);}",
        })
        {
            Reject(() => OresIrLowering.Lower(OresParser.Parse(rejected, grant),
                policy: grant),
                "unsupported host surface admitted: " + rejected);
        }
        Check(OresParser.Parse("fnc main():int{return 42;} // import dotnet \"System.IO.File\"") is Literal,
            "inert comment text changed host import admission");

        Reject(() => OresIrVerifier.Verify(new IrFunction("main", IrValueType.I64,
            new[]
            {
                new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 42),
                new IrInstruction(1, IrOpcode.DotnetMathAbsI64, IrValueType.I64,
                    Left: 0, Right: 0)
            }, 1), grant), "unverified extra CLR argument allowed");
        Reject(() => OresIrVerifier.Verify(new IrFunction("main", IrValueType.I64,
            new[] { new IrInstruction(0, IrOpcode.DotnetMathAbsI64,
                IrValueType.I64, Left: 99) }, 0), grant), "forged CLR SSA predecessor allowed");

        Reject(() => OresIrVerifier.Verify(new IrFunction("main", IrValueType.I64,
            new[] {
                new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 2),
                new IrInstruction(1, IrOpcode.DotnetMathAbsI64, IrValueType.I64, Left: 0)
            }, 1)), "direct untrusted SSA CLR call bypassed capability");
        Reject(() => OresIrVerifier.Verify(new IrFunction("main", IrValueType.I64,
            new[] {
                new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 1),
                new IrInstruction(1, IrOpcode.ConstantI64, IrValueType.I64, Constant: 2),
                new IrInstruction(2, IrOpcode.DotnetMathMaxI64, IrValueType.I64,
                    Left: 0, Right: 1)
            }, 2)), "direct untrusted SSA Max call bypassed capability");
        Reject(() => OresIrVerifier.Verify(new IrFunction("main", IrValueType.I64,
            new[] {
                new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 2),
                new IrInstruction(1, IrOpcode.DotnetMathMaxI64, IrValueType.I64,
                    Left: 0)
            }, 1), grant), "malformed CLR Max arity allowed");
        Reject(() => OresIrVerifier.Verify(new IrFunction("main", IrValueType.I64,
            new[] {
                new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 2),
                new IrInstruction(1, IrOpcode.DotnetMathMaxI64, IrValueType.I64,
                    Left: 0, Right: 4)
            }, 1), grant), "forged forward SSA Max argument allowed");
    }

    private static void MinForwardPort()
    {
        const string prefix = "import dotnet \"System.Math\" as Math; pub fnc main() -> int { return ";
        const string min = prefix + "Math.Min(10,42); }";
        const string max = prefix + "Math.Max(10,42); }";
        var grant = DotnetHostImportPolicy.MathI64V0;
        Reject(() => OresParser.Parse(min), "Min requires explicit capability");
        Reject(() => OresParser.Parse(prefix + "Math.Min(1); }", grant), "Min wrong arity");
        Reject(() => OresParser.Parse(prefix + "Math.Min(1,2,3); }", grant), "Min extra operand");
        Reject(() => OresIrLowering.Lower(new DotnetMathMinI64(new Literal(1), new Literal(2))), "Min forged AST requires capability");
        var minIr = OresIrLowering.Lower(OresParser.Parse(min, grant), policy: grant);
        var maxIr = OresIrLowering.Lower(OresParser.Parse(max, grant), policy: grant);
        Check(minIr.Instructions.Count(x => x.Opcode == IrOpcode.DotnetMathMinI64) == 1, "Min exact SSA opcode");
        Reject(() => StaticFactsV0Exporter.FromCompiledScalarSource(min, grant), "Min omitted from external call facts");
        Reject(() => ManagedSourceEmitter.Emit(minIr, ManagedSourceTarget.CSharp), "Min unsupported managed source emission");
        Reject(() => ManagedSourceEmitter.Emit(minIr, ManagedSourceTarget.FSharp), "Min unsupported managed source emission");
        Reject(() => OresIrVerifier.Verify(new IrFunction("main", IrValueType.I64,
            new[] { new IrInstruction(0, IrOpcode.ConstantI64, IrValueType.I64, Constant: 1),
                    new IrInstruction(1, IrOpcode.DotnetMathMinI64, IrValueType.I64, Left: 0, Right: 1) }, 1), grant), "Min forward SSA reference");
        string dir = Path.Combine(Path.GetTempPath(), "atto-min-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            string minPath = Path.Combine(dir, "min.dll"), maxPath = Path.Combine(dir, "max.dll"), repeat = Path.Combine(dir, "repeat.dll");
            CilEmitter.EmitLibrary(minIr, minPath);
            CilEmitter.EmitLibrary(maxIr, maxPath);
            CilEmitter.EmitLibrary(minIr, repeat);
            Check(File.ReadAllBytes(minPath).AsSpan().SequenceEqual(File.ReadAllBytes(repeat)), "Min deterministic CIL");
            using var minAssembly = AssemblyDefinition.ReadAssembly(minPath);
            using var maxAssembly = AssemblyDefinition.ReadAssembly(maxPath);
            Check(minAssembly.MainModule.Mvid != maxAssembly.MainModule.Mvid, "Min/Max must have distinct MVIDs");
            var call = minAssembly.MainModule.Types.Single(x => x.FullName == "Oreslang.Generated.OresProgram")
                .Methods.Single(x => x.Name == "Run").Body.Instructions.Single(x => x.OpCode == OpCodes.Call);
            var method = (MethodReference)call.Operand;
            Check(method.Name == "Min" && method.DeclaringType.FullName == "System.Math" && !method.HasThis &&
                  method.ReturnType.FullName == "System.Int64" && method.Parameters.Count == 2 &&
                  method.Parameters.All(p => p.ParameterType.FullName == "System.Int64"), "Min exact static CLR signature");
        }
        finally { Directory.Delete(dir, recursive: true); }
    }

    private static void StructuredCfgMinMax()
    {
        var grant = DotnetHostImportPolicy.MathI64V0;
        CfgFunction Make(CfgInstruction call, bool leftBool = false) => new("main", IrValueType.I64,
            "entry", new[]
            {
                new CfgBlock("entry", Array.Empty<CfgParameter>(), new[]
                {
                    leftBool ? new CfgInstruction(0, CfgOpcode.ConstantBool, IrValueType.Bool, BoolConstant: true)
                             : new CfgInstruction(0, CfgOpcode.ConstantI64, IrValueType.I64, I64Constant: 10),
                    new CfgInstruction(1, CfgOpcode.ConstantI64, IrValueType.I64, I64Constant: 42),
                    call
                }, new CfgReturn(2))
            });
        var min = new CfgInstruction(2, CfgOpcode.DotnetMathMinI64, IrValueType.I64, Left: 0, Right: 1);
        var max = min with { Opcode = CfgOpcode.DotnetMathMaxI64 };
        Reject(() => OresCfgVerifier.Verify(Make(min)), "CFG Min requires capability");
        Reject(() => OresCfgVerifier.Verify(Make(max)), "CFG Max requires capability");
        Reject(() => OresCfgVerifier.Verify(Make(min with { Right = null }), hostPolicy: grant), "CFG host call missing operand");
        Reject(() => OresCfgVerifier.Verify(Make(min with { Right = 2 }), hostPolicy: grant), "CFG host call self use");
        Reject(() => OresCfgVerifier.Verify(Make(min with { Right = 99 }), hostPolicy: grant), "CFG host call undefined operand");
        Reject(() => OresCfgVerifier.Verify(Make(min, leftBool: true), hostPolicy: grant), "CFG host call bool operand");
        Reject(() => OresCfgVerifier.Verify(Make(min with { Target = "Other" }), hostPolicy: grant), "CFG forged host target");
        Reject(() => OresCfgVerifier.Verify(Make(min with { TextOperand = "Other" }), hostPolicy: grant), "CFG forged host text");
        Reject(() => OresCfgVerifier.Verify(Make(min with { Arguments = new[] { 0, 1 } }), hostPolicy: grant), "CFG forged host arguments");
        Reject(() => OresCfgVerifier.Verify(Make(min with { I64Constant = 7 }), hostPolicy: grant), "CFG forged host literal");
        var verifiedMin = OresCfgVerifier.Verify(Make(min), hostPolicy: grant);
        var verifiedMax = OresCfgVerifier.Verify(Make(max), hostPolicy: grant);
        string dir = Path.Combine(Path.GetTempPath(), "atto-cfg-math-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            string minPath = Path.Combine(dir, "min.dll"), maxPath = Path.Combine(dir, "max.dll"), repeat = Path.Combine(dir, "repeat.dll");
            CilEmitter.EmitLibrary(verifiedMin, minPath);
            CilEmitter.EmitLibrary(verifiedMax, maxPath);
            CilEmitter.EmitLibrary(verifiedMin, repeat);
            Check(File.ReadAllBytes(minPath).AsSpan().SequenceEqual(File.ReadAllBytes(repeat)), "CFG Math deterministic bytes");
            using var minAsm = AssemblyDefinition.ReadAssembly(minPath);
            using var maxAsm = AssemblyDefinition.ReadAssembly(maxPath);
            Check(minAsm.MainModule.Mvid != maxAsm.MainModule.Mvid, "CFG Min/Max MVID distinction");
            foreach (var pair in new[] { (minAsm, "Min"), (maxAsm, "Max") })
            {
                var run = pair.Item1.MainModule.Types.Single(x => x.FullName == "Oreslang.Generated.OresProgram")
                    .Methods.Single(x => x.Name == "Run");
                var call = (MethodReference)run.Body.Instructions.Single(x => x.OpCode == OpCodes.Call).Operand;
                Check(call.Name == pair.Item2 && call.DeclaringType.FullName == "System.Math" && !call.HasThis &&
                    call.ReturnType.FullName == "System.Int64" && call.Parameters.Count == 2 &&
                    call.Parameters.All(p => p.ParameterType.FullName == "System.Int64") &&
                    call.DeclaringType.Scope is AssemblyNameReference reference &&
                    reference.Name == "System.Runtime" && reference.Version.Major == 10,
                    "CFG exact static Math signature");
            }
        }
        finally { Directory.Delete(dir, recursive: true); }
    }

    private static void StructuredSourceMinMax()
    {
        const string prefix = "import dotnet \"System.Math\" as Math; ";
        var grant = DotnetHostImportPolicy.MathI64V0;
        string[] guests = {
            "pub fnc main():int{return Math.Max(Math.Min(42,70),9);}",
            "fnc cap(int x):int{return Math.Min(x,42);} pub fnc main():int{if true{return cap(99);}else{return 0;}}",
            "pub fnc main():int{let int i=0;while i<42{set i <- Math.Min(i+1,42);}return Math.Max(i,0);}",
        };
        foreach (var guest in guests)
        {
            Reject(() => OresStructuredCfgLowering.LowerModule(prefix + guest), "structured host grant required");
            var module = OresStructuredCfgLowering.LowerModule(prefix + guest, grant);
            var bytes = CilEmitter.BuildLibrary(module);
            Check(bytes.AsSpan().SequenceEqual(CilEmitter.BuildLibrary(module)), "structured source deterministic CIL");
            using var stream = new MemoryStream(bytes);
            using var asm = AssemblyDefinition.ReadAssembly(stream);
            var calls = asm.MainModule.Types.Single(x => x.FullName == "Oreslang.Generated.OresProgram")
                .Methods.SelectMany(m => m.Body.Instructions)
                .Where(i => i.OpCode == OpCodes.Call).Select(i => (MethodReference)i.Operand)
                .Where(m => m.DeclaringType.FullName == "System.Math").ToArray();
            Check(calls.Length > 0 && calls.All(m => m.Name is "Min" or "Max" && !m.HasThis &&
                m.ReturnType.FullName == "System.Int64" && m.Parameters.Count == 2 &&
                m.Parameters.All(p => p.ParameterType.FullName == "System.Int64")), "structured exact Math call");
        }
        foreach (var guest in new[] {
            "fnc main():int{return Math.Min(1);}",
            "fnc main():int{return Math.Max(1,2,3);}",
            "fnc main():int{return Math.Min(true,2);}",
            "fnc main():int{return Math.Pow(1,2);}",
            "fnc main():int{let int Math=1;return Math;}",
            "fnc Math(int x):int{return x;} fnc main():int{return Math(42);}",
            "fnc main():int{return Math;}",
            "import dotnet \"System.Math\" as Other; fnc main():int{return 42;}"
        })
            Reject(() => OresStructuredCfgLowering.LowerModule(prefix + guest, grant), "unsupported structured import " + guest);
        Reject(() => OresStructuredCfgLowering.LowerModule("import dotnet \"System.IO.File\" as File; fnc main():int{return 42;}", grant),
            "structured unauthorized class");
    }

    private static void StructuredSourceAbs()
    {
        const string prefix = "import dotnet \"System.Math\" as Math; ";
        var grant = DotnetHostImportPolicy.MathI64V0;
        const string nested = "pub fnc main():int{return Math.Max(Math.Abs(-42),Math.Min(Math.Abs(-7),9));}";
        Reject(() => OresStructuredCfgLowering.LowerModule(prefix + nested), "structured Abs requires grant");
        foreach (var body in new[] {
            "fnc main():int{return Math.Abs();}",
            "fnc main():int{return Math.Abs(1,2);}",
            "fnc main():int{return Math.Abs(true);}",
            "fnc main():int{return Math.Abs(-42).GetType();}",
            "fnc main():int{return trap Math.Abs(-1);}",
            "fnc helper(int x):int{return Math.Abs(x);} fnc main():int{return trap helper(-1);}"
        })
            Reject(() => OresStructuredCfgLowering.LowerModule(prefix + body, grant), "structured Abs negative " + body);

        CfgFunction Make(CfgInstruction op) => new("main", IrValueType.I64, "entry",
            new[] { new CfgBlock("entry", Array.Empty<CfgParameter>(), new[] {
                new CfgInstruction(0, CfgOpcode.ConstantI64, IrValueType.I64, I64Constant: -42), op
            }, new CfgReturn(1)) });
        var abs = new CfgInstruction(1, CfgOpcode.DotnetMathAbsI64, IrValueType.I64, Left: 0);
        Reject(() => OresCfgVerifier.Verify(Make(abs)), "CFG Abs grant required");
        Reject(() => OresCfgVerifier.Verify(Make(abs with { Right = 0 }), hostPolicy: grant), "CFG Abs wrong arity");
        Reject(() => OresCfgVerifier.Verify(Make(abs with { Left = 1 }), hostPolicy: grant), "CFG Abs self reference");
        Reject(() => OresCfgVerifier.Verify(Make(abs with { Left = 99 }), hostPolicy: grant), "CFG Abs undefined");
        Reject(() => OresCfgVerifier.Verify(Make(abs with { Target = "Other" }), hostPolicy: grant), "CFG Abs forged target");
        _ = OresCfgVerifier.Verify(Make(abs), hostPolicy: grant);

        foreach (var body in new[] { nested,
            "fnc main():int{return Math.Abs(-9223372036854775808);}",
            "fnc main():int{return Math.Abs(-9223372036854775807);}" })
        {
            var module = OresStructuredCfgLowering.LowerModule(prefix + body, grant);
            var bytes = CilEmitter.BuildLibrary(module);
            Check(bytes.AsSpan().SequenceEqual(CilEmitter.BuildLibrary(module)), "Abs deterministic CIL");
            using var stream = new MemoryStream(bytes);
            using var assembly = AssemblyDefinition.ReadAssembly(stream);
            var calls = assembly.MainModule.Types.Single(x => x.FullName == "Oreslang.Generated.OresProgram")
                .Methods.Single(x => x.Name == "Run").Body.Instructions
                .Where(i => i.OpCode == OpCodes.Call).Select(i => (MethodReference)i.Operand).ToArray();
            Check(calls.Any(m => m.Name == "Abs") && calls.Where(m => m.Name == "Abs").All(m =>
                m.DeclaringType.FullName == "System.Math" && !m.HasThis &&
                m.ReturnType.FullName == "System.Int64" && m.Parameters.Count == 1 &&
                m.Parameters[0].ParameterType.FullName == "System.Int64"), "exact Abs(Int64)");
            if (body == nested)
                Check(calls.Select(m => m.Name).SequenceEqual(new[] { "Abs", "Abs", "Min", "Max" }),
                    "foreign calls preserve left-to-right order");
        }
    }

    private static void StructuredForeignOverflowRegion()
    {
        const string prefix = "import dotnet \"System.Math\" as Math; ";
        var grant = DotnetHostImportPolicy.MathI64V0;
        const string start = "pub fnc main():int{try{return ";
        const string end = ";}catch(e){return 42;}finally{}}";
        foreach (var test in new[] {
            (prefix + start + "Math.Abs(-7)" + end, 7L),
            (prefix + start + "Math.Abs(-9223372036854775808)" + end, 42L),
            (prefix + "fnc helper(int x):int{return Math.Abs(x);} " + start + "helper(-9223372036854775808)" + end, 42L),
            (prefix + start + "Math.Max(Math.Abs(-9223372036854775808),Math.Abs(-1))" + end, 42L),
            (prefix + start + "Math.Max(Math.Abs(-1),Math.Abs(-9223372036854775808))" + end, 42L),
            (prefix + "fnc helper(int x):int{return Math.Abs(x);} " + start + "helper(-7)" + end, 7L),
            (prefix + "fnc inner(int x):int{return Math.Abs(x);} fnc outer(int x):int{return inner(x);} " +
                start + "outer(-9223372036854775808)" + end, 42L),
            (prefix + start + "Math.Abs(-9223372036854775808)" +
                ";}catch(e){if e is type ArithmeticOverflowError{return 42;}else{throw! e;}fi}finally{}}", 42L),
            (prefix + start + "Math.Abs(-9223372036854775808)" +
                ";}catch(e){return -17;}finally{}}", -17L),
            (prefix + start + "Math.Abs(-9223372036854775808)" +
                ";}catch(e){return -9223372036854775807;}finally{}}", long.MinValue + 1),
            (prefix + start + "Math.Abs(-9223372036854775808)" +
                ";}catch(e){return -9223372036854775808;}finally{}}", long.MinValue),
            (prefix + start + "Math.Abs(-9223372036854775808)" +
                ";}catch(e){if e is type ArithmeticOverflowError{return -17;}else{throw! e;}fi}finally{}}", -17L)
        })
        {
            var graph = OresStructuredCfgLowering.LowerModule(test.Item1, grant);
            byte[] bytes = CilEmitter.BuildLibrary(graph);
            Check(bytes.AsSpan().SequenceEqual(CilEmitter.BuildLibrary(graph)), "overflow region deterministic CIL");
            using var stream = new MemoryStream(bytes);
            using var assembly = AssemblyDefinition.ReadAssembly(stream);
            var run = assembly.MainModule.Types.Single(x => x.FullName == "Oreslang.Generated.OresProgram")
                .Methods.Single(x => x.Name == "Run");
            var eh = run.Body.ExceptionHandlers.Single();
            Check(eh.HandlerType == ExceptionHandlerType.Catch && eh.CatchType.FullName == "System.OverflowException" &&
                eh.HandlerStart.OpCode == OpCodes.Pop && eh.TryEnd == eh.HandlerStart &&
                run.Body.Instructions.Count(x => x.OpCode == OpCodes.Leave || x.OpCode == OpCodes.Leave_S) == 2,
                "exact typed overflow region and empty-stack leaves");
            var instructions = run.Body.Instructions;
            int tryStart = instructions.IndexOf(eh.TryStart), tryEnd = instructions.IndexOf(eh.TryEnd);
            int handlerEnd = instructions.IndexOf(eh.HandlerEnd);
            Check(tryStart > 0 && tryStart < tryEnd && tryEnd < handlerEnd &&
                instructions[tryStart - 1].OpCode == OpCodes.Nop,
                "protected entry follows ordinary-branch landing nop");
            var leaves = instructions.Where(i => i.OpCode == OpCodes.Leave || i.OpCode == OpCodes.Leave_S).ToArray();
            Check(instructions.IndexOf(leaves[0]) >= tryStart && instructions.IndexOf(leaves[0]) < tryEnd &&
                instructions.IndexOf(leaves[1]) >= tryEnd && instructions.IndexOf(leaves[1]) < handlerEnd &&
                leaves[0].Operand is Instruction normalJoin && leaves[1].Operand is Instruction catchJoin &&
                normalJoin == catchJoin && instructions.IndexOf(normalJoin) >= handlerEnd,
                "both normal and catch exits leave to the same unprotected join");
            Check(instructions.Skip(tryStart).Take(tryEnd - tryStart).Any(i => i.OpCode == OpCodes.Call),
                "protected range includes the fallible call");
            Check(eh.CatchType.Scope is AssemblyNameReference reference && reference.Name == "System.Runtime",
                "overflow transport uses pinned framework type");
            var context = new System.Runtime.Loader.AssemblyLoadContext("overflow-region-test", isCollectible: true);
            try
            {
                using var executable = new MemoryStream(bytes);
                var loaded = context.LoadFromStream(executable);
                var result = loaded.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
                    .GetMethod("Run")!.Invoke(null, null);
                Check(result is long actual && actual == test.Item2, "actual emitted CIL overflow recovery result");
            }
            finally { context.Unload(); }
        }
        foreach (string invalid in new[] { "1+2", "--1", "-(-9223372036854775808)", "-9223372036854775809" })
            Reject(() => OresStructuredCfgLowering.LowerModule(prefix + start +
                "Math.Abs(-9223372036854775808);}catch(e){return " + invalid + ";}finally{}}", grant),
                "nonliteral or unrepresentable catch return: " + invalid);
        Reject(() => OresStructuredCfgLowering.LowerModule(prefix + start +
            "Math.Abs(-7);}catch(e){if e is type ArithmeticOverflowError{return 42;}else{return -1;}fi}finally{}}", grant),
            "typed mismatch cannot swallow non-overflow errors");
        foreach (string invalidType in new[] { "Error", "DivisionByZeroError", "Option", "CustomError" })
            Reject(() => OresStructuredCfgLowering.LowerModule(prefix + start +
                "Math.Abs(-9223372036854775808);}catch(e){if e is type " + invalidType +
                "{return 42;}else{throw! e;}fi}finally{}}", grant),
                "unsupported nominal overflow catch type: " + invalidType);
        // A distinct CLR arithmetic exception must bypass the overflow-only handler.
        string otherFailure = prefix + "fnc div(int x):int{return Integer.div_trunc(7, x);} " +
            start + "div(Math.Abs(0))" + end;
        var otherGraph = OresStructuredCfgLowering.LowerModule(otherFailure, grant);
        var otherBytes = CilEmitter.BuildLibrary(otherGraph);
        var otherContext = new System.Runtime.Loader.AssemblyLoadContext("overflow-type-isolation", isCollectible: true);
        try
        {
            using var executable = new MemoryStream(otherBytes);
            var loaded = otherContext.LoadFromStream(executable);
            var entry = loaded.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!.GetMethod("Run")!;
            bool escaped = false;
            try { entry.Invoke(null, null); }
            catch (System.Reflection.TargetInvocationException ex) when (ex.InnerException is DivideByZeroException)
            { escaped = true; }
            Check(escaped, "non-overflow exception bypasses typed overflow handler");
        }
        finally { otherContext.Unload(); }
        Reject(() => OresStructuredCfgLowering.LowerModule(prefix + start + "Math.Abs(-7)" + end), "catch requires host grant");
        // Exceptional paths may not observe a protected result which was never produced.
        var valid = OresStructuredCfgLowering.LowerModule(prefix + start + "Math.Abs(-7)" + end, grant).Main;
        var region = valid.Blocks.Single(b => b.OverflowTarget is not null);
        var jump = (CfgJump)region.Terminator;
        var badBlocks = valid.Blocks.Select(b => b.Name == jump.Target
            ? b with { Terminator = new CfgReturn(jump.Arguments[0]) } : b).ToArray();
        Reject(() => OresCfgVerifier.Verify(new CfgFunction(valid.Name, valid.ResultType, valid.Entry, badBlocks), hostPolicy: grant),
            "protected SSA result cannot escape via exceptional join");
        var bypass = valid.Blocks.Select(b => b.Name == valid.Entry
            ? b with { Terminator = new CfgJump(region.OverflowTarget!, Array.Empty<int>()) } : b).ToArray();
        Reject(() => OresCfgVerifier.Verify(new CfgFunction(valid.Name, valid.ResultType, valid.Entry, bypass), hostPolicy: grant),
            "ordinary edge cannot enter handler");
    }

    private static void StructuredForeignOverflowDifferential()
    {
        const string source = "import dotnet \"System.Math\" as Math; " +
            "fnc eval(int a,int b,int c):int{try{return Math.Max(Math.Abs(a),Math.Min(Math.Abs(b),c));}" +
            "catch(e){return -17;}finally{}} pub fnc main():int{return eval(-42,-7,9);}";
        var graph = OresStructuredCfgLowering.LowerModule(source, DotnetHostImportPolicy.MathI64V0);
        byte[] bytes = CilEmitter.BuildLibrary(graph);
        Check(bytes.AsSpan().SequenceEqual(CilEmitter.BuildLibrary(graph)), "differential CIL deterministic bytes");
        var context = new System.Runtime.Loader.AssemblyLoadContext("overflow-differential", isCollectible: true);
        try
        {
            using var executable = new MemoryStream(bytes);
            var loaded = context.LoadFromStream(executable);
            var helper = loaded.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
                .GetMethod("helper_eval", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static)!;
            Check(helper is not null && helper.GetParameters().Length == 3, "compiled helper boundary");
            long[] values = { long.MinValue, long.MinValue + 1, -42, -1, 0, 1, 42, long.MaxValue - 1, long.MaxValue };
            int successes = 0, caught = 0;
            foreach (long a in values)
            foreach (long b in values)
            foreach (long c in values)
            {
                // Independent wider arithmetic oracle: never uses System.Math.Abs(long),
                // Min or Max; checks range before converting to the guest result.
                System.Numerics.BigInteger wideA = a, wideB = b;
                if (wideA.Sign < 0) wideA = -wideA;
                if (wideB.Sign < 0) wideB = -wideB;
                long expected;
                if (wideA > long.MaxValue || wideB > long.MaxValue)
                {
                    expected = -17;
                    caught++;
                }
                else
                {
                    long x = (long)wideA, y = (long)wideB;
                    long min = y < c ? y : c;
                    expected = x > min ? x : min;
                    successes++;
                }
                object? result = helper!.Invoke(null, new object[] { a, b, c });
                Check(result is long actual && actual == expected,
                    $"generated CIL differential mismatch: {a},{b},{c}");
            }
            Check(successes == 576 && caught == 153, "complete signed-boundary differential corpus");
            Console.WriteLine($"NET_FOREIGN_OVERFLOW_DIFFERENTIAL_PASS cases={successes + caught} success={successes} recovery={caught}");
        }
        finally { context.Unload(); }
    }

    // Exercise the real verified CFG -> CIL emitter and execution engine.
    // Source arguments may alias destination locals on a loop back edge.
    private static void SimultaneousCfgEdgeTransfers()
    {
        const IrValueType i64 = IrValueType.I64;
        CfgInstruction Literal(int id, long value) =>
            new(id, CfgOpcode.ConstantI64, i64, I64Constant: value);
        CfgInstruction Binary(int id, CfgOpcode opcode, int left, int right,
            IrValueType type = IrValueType.I64) =>
            new(id, opcode, type, Left: left, Right: right);
        string dir = Path.Combine(Path.GetTempPath(), "atto-edge-copy-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            int cases = 0;
            foreach (int turns in new[] { 0, 1, 3 })
            for (int a = 0; a < 3; a++)
            for (int b = 0; b < 3; b++)
            for (int c = 0; c < 3; c++)
            {
                int[] mapping = { a, b, c };
                var blocks = new[]
                {
                    new CfgBlock("entry", Array.Empty<CfgParameter>(),
                        new[] { Literal(0, 1), Literal(1, 2), Literal(2, 3), Literal(3, 0) },
                        new CfgJump("loop", new[] { 0, 1, 2, 3 })),
                    new CfgBlock("loop",
                        new[] { new CfgParameter(4, i64), new CfgParameter(5, i64),
                                new CfgParameter(6, i64), new CfgParameter(7, i64) },
                        new[] { Literal(8, turns), Literal(9, 1),
                            Binary(10, CfgOpcode.LessThanI64, 7, 8, IrValueType.Bool),
                            Binary(11, CfgOpcode.CheckedAdd, 7, 9) },
                        new CfgBranch(10, "loop", new[] { 4 + a, 4 + b, 4 + c, 11 },
                            "done", new[] { 4, 5, 6 })),
                    new CfgBlock("done",
                        new[] { new CfgParameter(12, i64), new CfgParameter(13, i64),
                                new CfgParameter(14, i64) },
                        new[] { Literal(15, 100), Literal(16, 10),
                            Binary(17, CfgOpcode.CheckedMultiply, 12, 15),
                            Binary(18, CfgOpcode.CheckedMultiply, 13, 16),
                            Binary(19, CfgOpcode.CheckedAdd, 17, 18),
                            Binary(20, CfgOpcode.CheckedAdd, 19, 14) },
                        new CfgReturn(20))
                };
                var verified = OresCfgVerifier.Verify(new CfgFunction("main", i64, "entry", blocks));
                string path = Path.Combine(dir, "edge-" + cases + ".dll");
                CilEmitter.EmitLibrary(verified, path);
                byte[] bytes = File.ReadAllBytes(path);
                using (var stream = new MemoryStream(bytes))
                using (var assembly = AssemblyDefinition.ReadAssembly(stream))
                {
                    var run = assembly.MainModule.Types.Single(t => t.FullName == "Oreslang.Generated.OresProgram")
                        .Methods.Single(m => m.Name == "Run");
                    // 21 dense SSA IDs and 7 distinct target-typed scratch slots.
                    Check(run.Body.Variables.Count == 28, "edge scratch layout size");
                    Check(run.Body.Variables.Skip(21).All(v => v.VariableType.FullName == "System.Int64"),
                        "edge scratch slots preserve destination types");
                }
                // Independent snapshot oracle: each iteration reads the old array only.
                long[] expected = { 1, 2, 3 };
                for (int step = 0; step < turns; step++)
                    expected = mapping.Select(index => expected[index]).ToArray();
                long packed = 100 * expected[0] + 10 * expected[1] + expected[2];
                var context = new System.Runtime.Loader.AssemblyLoadContext("cfg-edge-transfer", isCollectible: true);
                try
                {
                    using var executable = new MemoryStream(bytes);
                    var loaded = context.LoadFromStream(executable);
                    var result = loaded.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
                        .GetMethod("Run")!.Invoke(null, null);
                    Check(result is long actual && actual == packed,
                        $"simultaneous CFG transfer mismatch: {a},{b},{c} turns={turns}");
                }
                finally { context.Unload(); }
                cases++;
            }
            Check(cases == 81, "complete simultaneous CFG transfer corpus");
            Console.WriteLine("NET_CFG_EDGE_TRANSFER_PASS cases=81");
        }
        finally { Directory.Delete(dir, recursive: true); }
    }

    private static void StructuredOverflowRegions()
    {
        const string prefix = "import dotnet \"System.Math\" as Math; ";
        const string handler = " } catch(err){if err is type ArithmeticOverflowError{return 73;}else{throw! err;}fi} finally{} }";
        var grant = DotnetHostImportPolicy.MathI64V0;
        var guests = new[] {
            (prefix + "pub fnc main():int{try{return Math.Abs(-42);" + handler, 42L),
            (prefix + "pub fnc main():int{try{return Math.Abs(-9223372036854775808);" + handler, 73L),
            (prefix + "fnc inner(int x):int{return Math.Abs(x);} fnc outer(int x):int{return inner(x);} pub fnc main():int{try{return outer(-9223372036854775808);" + handler, 73L),
            ("fnc add(int x):int{return x+1;} pub fnc main():int{try{return add(9223372036854775807);" + handler, 73L),
            ("pub fnc main():int{try{return 9223372036854775807+1;" + handler.Replace("return 73;", "return -91;"), -91L),
            ("pub fnc main():int{try{return 9223372036854775807+1;" + handler.Replace("return 73;", "return -9223372036854775808;"), long.MinValue),
            ("pub fnc main():int{try{return 9223372036854775807+1;}catch(err){return -91;}finally{}}", -91L),
        };
        foreach (var (source, expected) in guests)
        {
            var module = OresStructuredCfgLowering.LowerModule(source, grant);
            var bytes = CilEmitter.BuildLibrary(module);
            Check(bytes.AsSpan().SequenceEqual(CilEmitter.BuildLibrary(module)), "overflow region deterministic CIL");
            using var stream = new MemoryStream(bytes);
            using var assembly = AssemblyDefinition.ReadAssembly(stream);
            var run = assembly.MainModule.Types.Single(t => t.FullName == "Oreslang.Generated.OresProgram")
                .Methods.Single(m => m.Name == "Run");
            var clause = run.Body.ExceptionHandlers.Single();
            Check(clause.HandlerType == ExceptionHandlerType.Catch &&
                clause.CatchType.FullName == "System.OverflowException" &&
                clause.HandlerStart.OpCode == OpCodes.Pop &&
                run.Body.Instructions.Count(i => i.OpCode == OpCodes.Leave || i.OpCode == OpCodes.Leave_S) == 2,
                "typed catch and two leave transfers");
            var runtime = System.Reflection.Assembly.Load(bytes);
            var result = runtime.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
                .GetMethod("Run")!.Invoke(null, null);
            Check(result is long value && value == expected, "executed guest overflow result");
        }

        // A handler returns one signed literal. It is not an expression.
        foreach (string invalid in new[] { "1+2", "-(1+2)", "--1", "-(-9223372036854775808)", "9223372036854775808" })
            Reject(() => OresStructuredCfgLowering.LowerModule(
                "pub fnc main():int{try{return 1+2;" + handler.Replace("return 73;", "return " + invalid + ";"), grant),
                "handler return is not one signed literal: " + invalid);

        // The other branch has to throw the caught error again.
        foreach (string wrong in new[] { "return 99;", "return -99;", "throw! other;" })
            Reject(() => OresStructuredCfgLowering.LowerModule(
                "pub fnc main():int{try{return 1+2;" + handler.Replace("throw! err;", wrong), grant),
                "a handler for one error type has to rethrow the others: " + wrong);

        // A typed overflow catch must not consume a different CLR exception.
        var differentError = OresStructuredCfgLowering.LowerModule(
            prefix + "fnc divide(int x,int y):int{return Integer.div_trunc(Math.Abs(x), y);} pub fnc main():int{try{return divide(-42,0);" + handler, grant);
        var differentAssembly = System.Reflection.Assembly.Load(CilEmitter.BuildLibrary(differentError));
        bool dividedByZero = false;
        try
        {
            _ = differentAssembly.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
                .GetMethod("Run")!.Invoke(null, null);
        }
        catch (System.Reflection.TargetInvocationException ex) when (ex.InnerException is DivideByZeroException)
        {
            dividedByZero = true;
        }
        Check(dividedByZero, "overflow catch must propagate divide-by-zero");

        // The exception edge must not pretend all protected instructions ran.
        CfgFunction Make(bool ordinaryHandlerEdge, bool escapingProtectedValue) => new("main", IrValueType.I64, "entry",
            new[] {
                new CfgBlock("entry", Array.Empty<CfgParameter>(), Array.Empty<CfgInstruction>(),
                    new CfgJump(ordinaryHandlerEdge ? "handler" : "body", Array.Empty<int>())),
                new CfgBlock("body", Array.Empty<CfgParameter>(), new[] {
                    new CfgInstruction(0, CfgOpcode.ConstantI64, IrValueType.I64, I64Constant: long.MinValue),
                    new CfgInstruction(1, CfgOpcode.DotnetMathAbsI64, IrValueType.I64, Left: 0)
                }, new CfgJump("join", new[] { 1 }), OverflowTarget: "handler"),
                new CfgBlock("handler", Array.Empty<CfgParameter>(), new[] {
                    new CfgInstruction(2, CfgOpcode.ConstantI64, IrValueType.I64, I64Constant: 73)
                }, new CfgJump("join", new[] { 2 })),
                new CfgBlock("join", new[] { new CfgParameter(3, IrValueType.I64) },
                    Array.Empty<CfgInstruction>(), new CfgReturn(escapingProtectedValue ? 1 : 3))
            });
        _ = OresCfgVerifier.Verify(Make(false, false), hostPolicy: grant);
        Reject(() => OresCfgVerifier.Verify(Make(false, false)), "overflow region cannot bypass foreign grant");
        Reject(() => OresCfgVerifier.Verify(Make(true, false), hostPolicy: grant), "ordinary branch into catch");
        Reject(() => OresCfgVerifier.Verify(Make(false, true), hostPolicy: grant), "protected SSA use after catch");
    }

    // Independent wide-integer oracle; run production-generated CIL, not a
    // handwritten implementation of the emitted operations.
    private static void StructuredOverflowDifferential()
    {
        const string prefix = "import dotnet \"System.Math\" as Math; ";
        const string handler = " } catch(err){if err is type ArithmeticOverflowError{return -9223372036854775808;}else{throw! err;}fi} finally{} }";
        var values = new List<long> {
            long.MinValue, long.MinValue + 1, long.MinValue + 2,
            -4294967296L, -2147483649L, -2147483648L, -129L, -128L,
            -73L, -2L, -1L, 0L, 1L, 2L, 73L, 127L, 128L,
            2147483647L, 2147483648L, 4294967296L, long.MaxValue - 1, long.MaxValue
        };
        ulong seed = 0xD1B54A32D192ED03UL;
        for (int i = 0; i < 32; i++)
        {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            values.Add(unchecked((long)seed));
        }

        foreach (long input in values)
        {
            var wide = new System.Numerics.BigInteger(input);
            var magnitude = wide.Sign < 0 ? -wide : wide;
            bool overflow = magnitude > long.MaxValue;
            string literal = input.ToString(System.Globalization.CultureInfo.InvariantCulture);
            for (int mode = 0; mode < 2; mode++)
            {
                // Catch sentinel is negative and cannot alias a normal result.
                // The second shape also exercises nested foreign Min/Max and
                // the exceptional return across two separately emitted methods.
                var bounded = magnitude < 97 ? magnitude : new System.Numerics.BigInteger(97);
                bounded = bounded > 11 ? bounded : new System.Numerics.BigInteger(11);
                long expected = overflow ? long.MinValue : (long)(mode == 0 ? magnitude : bounded);
                string source = mode == 0
                    ? prefix + "pub fnc main():int{try{return Math.Abs(" + literal + ");" + handler
                    : prefix + "fnc inner(int x):int{return Math.Abs(x);} fnc outer(int x):int{return Math.Max(11,Math.Min(97,inner(x)));} pub fnc main():int{try{return outer(" + literal + ");" + handler;
                var module = OresStructuredCfgLowering.LowerModule(source, DotnetHostImportPolicy.MathI64V0);
                var bytes = CilEmitter.BuildLibrary(module);
                // Collectible context avoids retaining every generated assembly.
                var context = new System.Runtime.Loader.AssemblyLoadContext("overflow-oracle", isCollectible: true);
                try
                {
                    using var stream = new MemoryStream(bytes);
                    var assembly = context.LoadFromStream(stream);
                    var actual = assembly.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
                        .GetMethod("Run")!.Invoke(null, null);
                    Check(actual is long result && result == expected,
                        "structured overflow differential mode=" + mode + " input=" + literal + " expected=" + expected);
                }
                finally
                {
                    context.Unload();
                }
            }
        }
        Console.WriteLine("NET_STRUCTURED_OVERFLOW_DIFFERENTIAL_PASS cases=" + values.Count * 2);
    }

    private static void PublishedInteropExamples()
    {
        static string Example(string name) =>
            File.ReadAllText(Path.Combine("examples", "interop", name + ".atto"));
        foreach (var name in new[] { "dotnet-math-abs", "dotnet-math-nested" })
        {
            var module = OresStructuredCfgLowering.LowerModule(Example(name), DotnetHostImportPolicy.MathI64V0);
            var result = System.Reflection.Assembly.Load(CilEmitter.BuildLibrary(module))
                .GetType("Oreslang.Generated.OresProgram", throwOnError: true)!.GetMethod("Run")!.Invoke(null, null);
            Check(result is 42L, "example " + name + " gives 42");
            Reject(() => OresStructuredCfgLowering.LowerModule(Example(name)), "example " + name + " without the grant");
        }
        foreach (var name in new[] { "reject-alias-shadow", "reject-math-overload", "reject-unauthorized-file" })
            Reject(() => OresStructuredCfgLowering.LowerModule(Example(name), DotnetHostImportPolicy.MathI64V0), "example " + name);
    }

    private static void Check(bool ok, string description)
    {
        if (!ok) throw new Exception("Dotnet import failure: " + description);
    }

    private static void Reject(Action check, string description)
    {
        try { check(); }
        catch (FormatException) { return; }
        throw new Exception("Dotnet import negative test failed: " + description);
    }
}
