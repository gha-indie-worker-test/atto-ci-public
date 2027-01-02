using Ores.Net.Compiler;
using System.Text;
using System.Globalization;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

// Exact default-runtime check transport. This only selects the existing
// checked compiler lane, never a runtime capability or output mode.
bool launcherCheck = args.Length > 0 && args[0] == "--permission-check=runtime";
if (launcherCheck)
{
    if (args.Length != 3 || args[1] != "--check" ||
        args[2].StartsWith("-", StringComparison.Ordinal) ||
        !string.Equals(Path.GetExtension(args[2]), ".atto", StringComparison.Ordinal))
    {
        Console.Error.WriteLine("E_ARGS: check transport requires exactly one .atto input");
        return 2;
    }
    args = new[] { "check", args[2] };
}

if (args.Length > 0 && args[0] == "--machine-v1")
    return MachineV1.Run(args);

// Diagnostic export uses the same checked nominal source entry point.
if (args.Length > 0 && args[0] == "--emit-borrow-report")
{
    try
    {
        if (args.Length != 6 || args[2] != "--out" || args[4] != "--compiler-git-sha" ||
            Path.GetExtension(args[1]) != ".atto")
            throw new FormatException("usage: oresnet --emit-borrow-report SOURCE.atto --out REPORT.jsonl --compiler-git-sha SHA");
        string report = OresStructuredParser.EmitOwnedNominalBorrowReport(
            ReadBoundedSource(args[1], rejectBom: true), args[1], args[5]);
        WriteAtomicSource(args[3], report);
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

if (args.Length > 0 && args[0] == "emit-finite-ontology-v1")
{
    try
    {
        if (args.Length != 3 || args[1].StartsWith("-", StringComparison.Ordinal) ||
            Path.GetExtension(args[1]) != ".atto")
            throw new FormatException("usage: oresnet emit-finite-ontology-v1 SOURCE.atto ONTOLOGY");
        byte[] bytes = FrozenPackageArchive.ReadBounded(args[1], FiniteOntologySource.MaximumSourceBytes);
        string source = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true)
            .GetString(bytes);
        var emitted = FiniteOntologySource.Compile(source, args[2]);
        Console.Write(emitted.FiniteIr);
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

// Event-sourced durable actors: C# for a .NET program or, with --program, for
// scripts/build-event-sourced-actor.sh, which makes an object file without .NET.
if (args.Length > 0 && args[0] == "emit-event-sourced-actor-v1")
{
    try
    {
        bool native = args.Length == 6 && args[4] == "--program" && Path.GetExtension(args[5]) == ".c";
        if ((args.Length != 4 && !native) || args[2] != "--out" || Path.GetExtension(args[1]) != ".atto" || Path.GetExtension(args[3]) != ".cs")
            throw new FormatException("usage: oresnet emit-event-sourced-actor-v1 ACTOR.atto --out Actor.cs [--program program.c]");
        var actor = EventSourcedActor.Parse(ReadBoundedSource(args[1], rejectBom: true));
        WriteAtomicSource(args[3], native ? EventSourcedActorEmitter.EmitCSharp(actor) : EventSourcedActorEmitter.EmitHostCSharp(actor));
        if (native) WriteAtomicSource(args[5], EventSourcedActorEmitter.EmitProgram(actor));
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

// Explicit bounded Array source emission; no default-mode fallback.
if (args.Length > 0 && args[0] == "emit-growing-array-host-backed-v1")
{
    try
    {
        if (args.Length != 4 || args[2] != "--out" || Path.GetExtension(args[1]) != ".atto" || Path.GetExtension(args[3]) != ".cs")
            throw new FormatException("E_GROWING_ARRAY_PROFILE: expected input.atto --out GuestN.cs");
        string code = GrowingArrayGuestEmitterV1.Emit(ReadBoundedSource(args[1], rejectBom: true), Path.GetFileNameWithoutExtension(args[3]));
        WriteAtomicSource(args[3], code);
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

// Host-side tool-hook capability manifest; compiles nothing.
if (args.Length > 0 && args[0] == "--instrument-capabilities")
{
    if (args.Length != 1)
    {
        Console.Error.WriteLine("usage: oresnet --instrument-capabilities");
        return 2;
    }
    Console.Write(ToolHooksCapabilitiesV1.Manifest());
    return 0;
}

// Ahead-of-time coverage: counters in the CIL and an atto-coverage v1 map.
if (args.Length > 0 && args[0] == "compile-coverage-v1")
{
    try
    {
        if (args.Length != 7 || args[3] != "--map" || args[5] != "--out" || Path.GetExtension(args[1]) != ".atto" ||
            Path.GetFileName(args[6]) != "OresGenerated.dll")
            throw new ArgumentException("usage: oresnet compile-coverage-v1 SOURCE.atto LOGICAL_UNIT --map MAP.json --out path/OresGenerated.dll");
        // A failed or repeated build must not leave a map beside another build's guest.
        if (Path.Exists(args[4]) || Path.Exists(args[6]))
            throw new ArgumentException("compile-coverage-v1 does not overwrite its map or its output");
        string self = Path.Combine(AppContext.BaseDirectory, "Ores.Net.Compiler.Core.dll");
        if (!File.Exists(self)) self = Environment.ProcessPath ?? throw new IOException("the compiler cannot find its own binary");
        string compiler = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(self))).ToLowerInvariant();
        var (assembly, map) = CoverageCilV1.Compile(ReadBoundedSource(args[1], rejectBom: true), args[2], compiler);
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(args[6]))!);
        using (var output = new FileStream(args[6], FileMode.CreateNew)) output.Write(assembly);
        using (var output = new FileStream(args[4], FileMode.CreateNew)) output.Write(new UTF8Encoding(false).GetBytes(map));
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

// Text Lambda: one public invoke(String): String, run by the worker host.
if (args.Length > 0 && args[0] is "check-lambda" or "compile-lambda")
{
    try
    {
        bool emit = args[0] == "compile-lambda";
        if (args.Length != (emit ? 4 : 2) || (emit && (args[2] != "--out" || Path.GetFileName(args[3]) != "OresGenerated.dll")))
            throw new ArgumentException("usage: oresnet check-lambda input.atto | compile-lambda input.atto --out path/OresGenerated.dll");
        var lambda = OresLambdaTextParser.Parse(ReadBoundedSource(args[1]));
        if (emit) LambdaTextCilEmitter.EmitLibrary(lambda, args[3]);
        Console.WriteLine(emit ? $"Emitted Lambda CIL: {Path.GetFullPath(args[3])}" : "Atto text Lambda syntax: OK");
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

// Canonical compiler-checked declaration projection; no guest execution.
if (args.Length > 0 && args[0] == "--index-cfg-v1")
{
    try
    {
        if (args.Length != 3 || Path.GetExtension(args[1]) != ".atto")
            throw new ArgumentException("usage: oresnet --index-cfg-v1 SOURCE.atto LOGICAL_UNIT");
        Console.WriteLine(IndexCfgV1.Emit(ReadBoundedSource(args[1], rejectBom: true), args[2]));
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

if (args.Length > 0 && (args[0] == "--index-facts-v1" || args[0] == "--ssa-evidence-v1"))
{
    try
    {
        if (args.Length != 3 || args[1].StartsWith("-", StringComparison.Ordinal) ||
            Path.GetExtension(args[1]) != ".atto")
            throw new FormatException("usage: oresnet " + args[0] + " SOURCE.atto LOGICAL_UNIT");
        string sourceText = ReadBoundedSource(args[1], rejectBom: true);
        string facts = args[0] == "--ssa-evidence-v1"
            ? SsaEvidenceV1.Emit(sourceText,args[2]) : IndexDeclarationsV1.Emit(sourceText,args[2]);
        Console.Write(facts);
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

// Linkage is an explicit build choice, not an execution-profile switch.
// The bounded module and frozen-package compiler paths produce a single
// source-linked CIL assembly. NativeAOT linking is a separate host step.
// Refuse unsupported requests before reading any package or source.
string? packageLinkage = null;
var linkageArgs = new List<string>();
foreach (string arg in args)
{
    if (arg == "--link" || arg.StartsWith("--link=", StringComparison.Ordinal))
    {
        if (packageLinkage is not null || arg == "--link")
        {
            Console.Error.WriteLine("E_LINK_MODE: expected one --link=static|dynamic|hybrid");
            return 2;
        }
        packageLinkage = arg["--link=".Length..];
        if (packageLinkage is "dynamic" or "hybrid")
        {
            Console.Error.WriteLine("E_LINK_MODE_UNSUPPORTED: separate package ABI is not admitted");
            return 2;
        }
        if (packageLinkage != "static")
        {
            Console.Error.WriteLine("E_LINK_MODE: expected static|dynamic|hybrid");
            return 2;
        }
    }
    else linkageArgs.Add(arg);
}
args = linkageArgs.ToArray();
if (packageLinkage is not null &&
    (args.Length == 0 || args[0] is not ("compile-modules" or "compile-frozen" or "compile")))
{
    Console.Error.WriteLine("E_LINK_MODE: explicit linkage is supported only for source-linked compilation");
    return 2;
}


if (args.Length > 0 && args[0] == "emit-readonly-reference-csharp")
{
    try
    {
        if (args.Length != 4 || args[2] != "--out" || Path.GetExtension(args[1]) != ".atto" || Path.GetExtension(args[3]) != ".cs")
            throw new ArgumentException("usage: oresnet emit-readonly-reference-csharp guest.atto --out Guest.cs");
        string code = ReadonlyReferenceV1.Emit(ReadBoundedSource(args[1], rejectBom: true));
        WriteAtomicSource(args[3], code);
        return 0;
    }
    catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
    {
        Console.Error.WriteLine("oresnet: " + ex.Message);
        return 1;
    }
}

if(args.Length>0 && args[0] is "check-frozen" or "compile-frozen")
{
    try { return FrozenPackageCommand.Run(args); }
    catch(Exception ex) when(ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException or System.IO.InvalidDataException)
    {
        Console.Error.WriteLine("oresnet: "+ex.Message);
        return 1;
    }
}

// Only the scalar check/compile lane may select the preview v1/v2
// callable-body contract.
int? explicitLanguageVersion = null;
var retainedArgs = new List<string>();
for (int index = 0; index < args.Length; index++)
{
    string item = args[index];
    if (item == "--language-version" || item.StartsWith("--language-version=", StringComparison.Ordinal))
    {
        if (explicitLanguageVersion.HasValue)
        {
            Console.Error.WriteLine("E_LANGUAGE_VERSION: duplicate version selection");
            return 2;
        }
        string? value = item == "--language-version"
            ? index + 1 < args.Length ? args[++index] : null
            : item["--language-version=".Length..];
        if (value is not ("1" or "2"))
        {
            Console.Error.WriteLine("E_LANGUAGE_VERSION: expected 1 or 2");
            return 2;
        }
        explicitLanguageVersion = int.Parse(value, CultureInfo.InvariantCulture);
    }
    else retainedArgs.Add(item);
}
args = retainedArgs.ToArray();
if (explicitLanguageVersion.HasValue &&
    (args.Length == 0 || args[0] is not ("check" or "compile")))
{
    Console.Error.WriteLine("E_LANGUAGE_VERSION: only scalar check/compile support versioned grammar");
    return 2;
}

// The bootstrap CLR capability is a deliberate compiler invocation grant,
// not an authority inferred from host type names or environment variables.
// Valid for scalar or explicit structured check/compile, never module/facts paths.
bool mathI64Granted = args.Length >= 4 &&
    args[^2] == "--capability" && args[^1] == "interop.dotnet.math-i64";
if (mathI64Granted) args = args[..^2];
bool deferredStdoutGranted = args.Length >= 4 &&
    args[^2] == "--capability" && args[^1] == "stdio.out.write";
if (deferredStdoutGranted) args = args[..^2];
var dotnetPolicy = mathI64Granted
    ? DotnetHostImportPolicy.MathI64V0
    : DotnetHostImportPolicy.DenyAll;

// Reject invalid shapes before indexing args[3]. Previously "compile file.ores"
// passed validation then crashed with IndexOutOfRangeException instead of usage.
bool validOwnedUnwind = args.Length == 4 && args[0] == "emit-owned-unwind-v1" && args[2] == "--out";
bool validCheck = args.Length == 2 && args[0] == "check";
bool validAsyncRun = args.Length == 2 && args[0] == "run-async";
bool validDeclaredReceiveSyntax = args.Length == 2 &&
    args[0] == "check-declared-receive-syntax";
// FULL_GUEST_AOT_TODO (platform-conformance #321): These commands emit
// verified scalar/structured CIL or managed-source artifacts, not yet a
// closed-world native guest executable for arbitrary AttoLang programs.
// Keep them intact; a strict build must close module/method/generic/actor,
// exception/cleanup and suspension edges before NativeAOT publish, and forbid
// interpreter/Reflection.Emit/runtime codegen fallback in the sealed profile.
// ZERO_TRACING_GC_TODO: CIL and .NET NativeAOT still use CLR-managed object
// lifetimes by default. NativeAOT != no GC. Lower guest class/actor data into
// actor-owned unmanaged regions with checked 32-bit offsets and generation
// authority; prove deterministic disposal at return, cancellation, restart,
// FFI pins and hot swap, plus transitive native/PInvoke allocation closure.
bool validCompile = args.Length == 4 && args[0] == "compile" && args[2] == "--out";
bool validStrictCompile = args.Length == 4 && args[0] == "compile-strict-i64" && args[2] == "--out";
bool validScalarClassCompile = args.Length == 4 && args[0] == "compile-class-scalar-v1" && args[2] == "--out";
bool validUdpCheck = args.Length == 2 && args[0] == "check-udp-task-i64";
bool validUdpCompile = args.Length == 4 && args[0] == "compile-udp-task-i64" && args[2] == "--out";
bool validIteratorCheck = args.Length == 2 && args[0] == "check-async-iterator-i64";
bool validIteratorCompile = args.Length == 4 && args[0] == "compile-async-iterator-i64" && args[2] == "--out";
bool validChannelTaskCheck = args.Length == 2 && args[0] == "check-channel-task-i64";
bool validChannelTaskCompile = args.Length == 4 && args[0] == "compile-channel-task-i64" && args[2] == "--out";
bool validCriticalTaskCheck = args.Length == 2 && args[0] == "check-critical-task-i64";
bool validCriticalTaskCompile = args.Length == 4 && args[0] == "compile-critical-task-i64" && args[2] == "--out";
bool validTaskCheck = args.Length == 2 && args[0] == "check-task-i64";
bool validTaskCompile = args.Length == 4 && args[0] == "compile-task-i64" && args[2] == "--out";
// Nominal enums are a separate opt-in guest compiler slice. Normal
// check/compile only admit guards via the verified standalone CFG profile.
bool validEnumCheck = args.Length == 2 && args[0] == "check-enum-v1";
bool validEnumCompile = args.Length == 4 &&
    args[0] == "compile-enum-v1" && args[2] == "--out";
bool validStructuredCheck = args.Length == 2 && args[0] == "check-structured";
bool validStructuredCompile = args.Length == 4 &&
    (args[0] == "compile-structured" || args[0] == "compile-projected-wrapper-v1") && args[2] == "--out";
bool scalarCodec = args.Length == 4 && args[0] == "emit-durable-scalar-codec-v1" && args[2] == "--out";
bool validDurableCounter = scalarCodec || (args.Length == 4 && args[0] == "emit-durable-counter-v1" && args[2] == "--out");
bool validEmitActorAwait = args.Length == 4 && args[0] == "emit-actor-await-csharp" && args[2] == "--out";
bool validEmitActorSource = args.Length == 4 && args[0] == "emit-actor-csharp" && args[2] == "--out";
// One prelinked version of an actor for in-place hot upgrade.
// With --upgrade-from, only if a live actor of the older version can become this one.
bool validEmitActorImage = (args.Length == 4 || (args.Length == 6 && args[4] == "--upgrade-from")) &&
    args[0] == "emit-actor-image-csharp" && args[2] == "--out";
bool validEmitActorGeneration = (args.Length == 6 || (args.Length == 8 && args[6] == "--upgrade-from")) &&
    args[0] == "emit-actor-generation-csharp" && args[2] == "--label" && args[4] == "--out";
bool validEmitHttpActors = args.Length == 4 && args[0] == "emit-http-actors-csharp" && args[2] == "--out";
bool validEmitOwnedNominal = args.Length == 4 && args[0] == "emit-owned-nominal-csharp" && args[2] == "--out";
// This separate mode only binds the verified external receive slice of the
// Counter v2 package; it never claims compiled async main or general actors.
bool validExternalReceive = args.Length == 4 && args[0] == "emit-external-counter-csharp" && args[2] == "--out";
bool validCounterMain = args.Length == 4 && args[0] == "emit-counter-main-csharp" && args[2] == "--out";
bool validEmitSource = args.Length == 4 && args[2] == "--out" &&
    (args[0] == "emit-csharp" || args[0] == "emit-fsharp");
bool validStaticFacts = args.Length == 2 &&
    (args[0] == "static-facts" || args[0] == "static-facts-structured");
// Both actor pipe entry points require the bounded, typed graph profile.
bool validActorPipePlan = args.Length == 2 && args[0] == "plan-actor-pipe";
bool validActorPipeCompile = args.Length == 4 && args[0] == "compile-actor-pipe" && args[2] == "--out";
// Whether live actors of a running program can become those of another version.
bool validActorUpgradeCheck = args.Length == 3 && args[0] == "check-actor-upgrade";
bool validActorCode = args.Length == 2 && args[0] == "print-actor-code-v1";
bool validProgramImage = args.Length == 3 && args[0] == "build-actor-image-v1";
bool nominalModuleCheck = args.Length >= 1 && args[0] == "check-owned-nominal-modules";
bool nominalModuleCommand = args.Length >= 1 && args[0] == "emit-owned-nominal-modules-csharp";
bool moduleCommand = args.Length >= 1 && args[0] is "check-modules" or "compile-modules" or "emit-owned-nominal-modules-csharp" or "check-owned-nominal-modules";
if ((deferredStdoutGranted && (mathI64Granted || explicitLanguageVersion.HasValue ||
        (!validCheck && !validCompile) || !string.Equals(Path.GetExtension(args[1]), ".atto", StringComparison.OrdinalIgnoreCase))) ||
    (mathI64Granted && !validCheck && !validCompile && !validStructuredCheck &&
        !(validStructuredCompile && args[0] == "compile-structured")) ||
    (!validEmitActorImage && !validEmitActorGeneration && !validScalarClassCompile && !validOwnedUnwind && !validCheck && !validAsyncRun && !validEnumCheck && !validEnumCompile && !validDeclaredReceiveSyntax && !validCompile && !validStrictCompile && !validStructuredCheck && !validStructuredCompile &&
     !validStaticFacts && !validTaskCheck && !validTaskCompile && !validChannelTaskCheck && !validChannelTaskCompile &&
     !validCriticalTaskCheck && !validCriticalTaskCompile && !validIteratorCheck && !validIteratorCompile && !validUdpCheck && !validUdpCompile && !validActorPipePlan && !validActorPipeCompile && !validDurableCounter && !validEmitActorAwait && !validEmitActorSource && !validEmitHttpActors && !validEmitOwnedNominal && !validExternalReceive && !validCounterMain && !validEmitSource && !validActorUpgradeCheck && !validActorCode && !validProgramImage && !moduleCommand))
{
    Console.Error.WriteLine("       oresnet compile-class-scalar-v1 input.atto --out path/OresGenerated.dll");
    Console.Error.WriteLine("       oresnet plan-actor-pipe input.atto | oresnet compile-actor-pipe input.atto --out path/OresGenerated.dll");
    Console.Error.WriteLine("       oresnet check-lambda input.atto | oresnet compile-lambda input.atto --out path/OresGenerated.dll");
    Console.Error.WriteLine("       oresnet emit-http-actors-csharp input.atto --out path/HttpActors.g.cs");
    Console.Error.WriteLine("       oresnet emit-owned-nominal-csharp input.atto --out path/NominalProgram.g.cs");
    Console.Error.WriteLine("       oresnet check-owned-nominal-modules input.atto --root ROOT");
    Console.Error.WriteLine("       oresnet emit-owned-nominal-modules-csharp input.atto --root ROOT --out path/NominalProgram.g.cs");
    Console.Error.WriteLine("       oresnet check-actor-upgrade OLDER.atto NEWER.atto");
    Console.Error.WriteLine("       oresnet print-actor-code-v1 input.atto | oresnet build-actor-image-v1 input.atto OUTPUT");
    Console.Error.WriteLine("       oresnet emit-actor-await-csharp AwaitCounter.atto --out path/AwaitActor_Counter.g.cs");
    Console.Error.WriteLine("       oresnet check-udp-task-i64 input.atto | oresnet compile-udp-task-i64 input.atto --out path/OresGenerated.dll");
    Console.Error.WriteLine("       oresnet check-async-iterator-i64 input.atto | oresnet compile-async-iterator-i64 input.atto --out path/OresGenerated.dll");
    Console.Error.WriteLine("       oresnet check-critical-task-i64 input.atto | oresnet compile-critical-task-i64 input.atto --out path/OresGenerated.dll");
    Console.Error.WriteLine("usage: oresnet check-channel-task-i64 FILE.atto | oresnet compile-channel-task-i64 FILE.atto --out path/OresGenerated.dll | oresnet check-enum-v1 FILE.atto | oresnet compile-enum-v1 FILE.atto --out path/OresGenerated.dll | oresnet check input.atto|input.ores | oresnet run-async input.ores | oresnet compile input.atto|input.ores --out path/OresGenerated.dll | oresnet check-task-i64 input.ores | oresnet compile-task-i64 input.ores --out path/OresGenerated.dll | oresnet check-structured input.atto|input.ores | oresnet compile-structured input.atto|input.ores --out path/OresGenerated.dll | oresnet emit-csharp input.atto|input.ores --out path/OresProgram.cs | oresnet emit-fsharp input.atto|input.ores --out path/OresProgram.fs | oresnet static-facts input.atto|input.ores | oresnet static-facts-structured input.atto|input.ores | oresnet plan-actor-pipe input.atto (typed plan only, not executable actors) | oresnet emit-actor-csharp Counter.atto --out path/Actor_Counter.g.cs | oresnet emit-actor-generation-csharp Counter.atto --label V1 --out path/Counter_V1.g.cs [--upgrade-from OLDER.atto] | oresnet emit-actor-image-csharp Counter.atto --out path/Actor.cs [--upgrade-from OLDER.atto] | oresnet emit-external-counter-csharp ROOT --out path/DeclaredActor_Counter.g.cs | oresnet emit-counter-main-csharp ROOT --out path/GeneratedCounterMainV2.g.cs | oresnet check-declared-receive-syntax receive.atto (syntax only, NOT guest execution)");
    return 2;
}

try
{
    if (validProgramImage)
    {
        Console.WriteLine(ActorProgramImage.Build(args[1], args[2]));
        return 0;
    }
    if (validActorCode)
    {
        var program = OresStructuredParser.EmitOwnedNominalModules(args[1], [Path.GetDirectoryName(Path.GetFullPath(args[1]))!]);
        foreach (string warning in program.Warnings) Console.Error.WriteLine(warning);
        Console.Write(program.ActorCode);
        return 0;
    }
    if (validActorUpgradeCheck)
    {
        // Imports are looked up next to each program.
        OresStructuredParser.OwnedNominalModuleCompilation Compile(string path) => OresStructuredParser.EmitOwnedNominalModules(path,
            [Path.GetDirectoryName(Path.GetFullPath(path))!], allowLibrary: true);
        var (before, after) = (Compile(args[1]), Compile(args[2]));
        // Two versions of one program mostly have the same warnings.
        foreach (string warning in before.Warnings.Union(after.Warnings)) Console.Error.WriteLine(warning);
        IReadOnlyList<SourceActorContract> older = before.Actors, newer = after.Actors;
        if (older.Count == 0) throw new FormatException("E_UPGRADE_NO_ACTORS: " + args[1] + " has no actors with receive(ActorMail<T>)");
        int refused = 0;
        foreach (SourceActorContract old in older)
        {
            SourceActorContract? next = newer.FirstOrDefault(actor => actor.Name == old.Name);
            IReadOnlyList<string> refusals = next is null
                ? [$"E_UPGRADE_ACTOR_REMOVED: actor {old.Name}: not defined by this version"] : old.RefusalsTo(next);
            foreach (string reason in refusals) Console.Error.WriteLine(reason);
            refused += refusals.Count;
            if (next is null || refusals.Count != 0) continue;
            Console.WriteLine($"actor {old.Name}: can be upgraded while it runs");
            foreach (string message in old.MessagesLostBy(next))
                Console.WriteLine($"actor {old.Name}: the old code finishes queued {message} messages; later ones are refused with CLOSED, so upgrade their senders too");
            foreach (string message in next.MessagesLostBy(old))
                Console.WriteLine($"actor {old.Name}: {message} messages are refused until it has switched, so upgrade it before their senders");
        }
        return refused == 0 ? 0 : 1;
    }
    if (moduleCommand)
    {
        if (args.Length < 4 || args.Length % 2 != 0)
            throw new ArgumentException("usage: oresnet check-modules INPUT --root ROOT [--dependency-root ROOT] | compile-modules INPUT --root ROOT [--dependency-root ROOT] --out OresGenerated.dll");
        string? root = null, output = null;
        var dependencies = new List<string>();
        for (int i = 2; i < args.Length; i += 2)
        {
            if (args[i] == "--root" && root is null) root = args[i + 1];
            else if (args[i] == "--dependency-root") dependencies.Add(args[i + 1]);
            else if (args[i] == "--out" && output is null) output = args[i + 1];
            else throw new ArgumentException("Unknown or duplicate module option");
        }
        if (root is null || (args[0] == "compile-modules" || nominalModuleCommand) != (output is not null))
            throw new ArgumentException("Module command requires one --root and an emission command requires --out");
        if (nominalModuleCheck || nominalModuleCommand)
        {
            if (nominalModuleCommand && Path.GetExtension(output) != ".cs")
                throw new ArgumentException("Nominal module source output must have .cs extension");
            var nominal = OresStructuredParser.EmitOwnedNominalModules(args[1],
                new[] { root }.Concat(dependencies).ToArray(), allowLibrary: nominalModuleCheck);
            foreach (string warning in nominal.Warnings) Console.Error.WriteLine(warning);
            if (nominalModuleCommand) WriteAtomicSource(output!, nominal.CSharp);
            WriteModuleReceipt(nominalModuleCheck ? "typed-nominal-source-check" : "typed-nominal-static-source",
                nominal.GraphSha256, nominal.Sources);
            return 0;
        }
        if (output is not null && Path.GetFileName(output) != "OresGenerated.dll")
            throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
        var compilation = OresSourceModuleCompiler.Compile(args[1], new[] { root }.Concat(dependencies).ToArray());
        foreach (string warning in compilation.Warnings) Console.Error.WriteLine(warning);
        if (output is not null) CilEmitter.EmitLibrary(compilation.Module, output);
        bool usesText = compilation.Module.Helpers.Append(compilation.Module.Main).Any(method =>
            method.ResultType == IrValueType.GuestText || method.Parameters.Contains(IrValueType.GuestText) ||
            method.Blocks.Any(block => block.Instructions.Any(operation => operation.Type == IrValueType.GuestText)));
        WriteModuleReceipt(usesText
            ? "verified-int-bool-text-modules-not-full-Spin"
            : "verified-int-bool-modules-not-full-Spin", compilation.GraphSha256, compilation.Sources);
        return 0;
    }
    if (validExternalReceive || validCounterMain)
    {
        if (!string.Equals(Path.GetExtension(args[3]), ".cs", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("External receive source output requires .cs");
        string root = Path.GetFullPath(args[1]);
        string src = Path.Combine(root, "src");
        string counter = Path.Combine(src, "counter");
        // Never follow package/actor source symlinks while certifying a
        // single locally materialized, SHA-verified canonical source corpus.
        foreach (string directory in new[] { root, src, counter })
        {
            if (!Directory.Exists(directory) ||
                (File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0)
                throw new FormatException("External receive package directory must be real");
        }
        string manifestPath = Path.Combine(root, ".atto.pkg.toml");
        if ((File.GetAttributes(manifestPath) & FileAttributes.ReparsePoint) != 0)
            throw new FormatException("External receive manifest cannot be a symlink");
        const string expectedManifest = "schema_version = \"1\"\n[project]\nname = \"counter-v2\"\nversion = \"0.2.0\"\nroot = \".\"\n[source]\nroots = [\"src\"]\n";
        if (ReadBoundedSource(manifestPath, rejectBom: true) != expectedManifest)
            throw new FormatException("External receive v2 requires the canonical package manifest");
        var sourceUnits = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (string file in new[] { "actor.atto", "contract.atto",
                     "method.atto", "receive.atto", "state.atto" })
        {
            string path = Path.Combine(counter, file);
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new FormatException("External receive source cannot be a symlink");
            sourceUnits.Add("src/counter/" + file, ReadBoundedSource(path, rejectBom: true));
        }
        if (validCounterMain)
        {
            string mainPath = Path.Combine(counter, "main.atto");
            if ((File.GetAttributes(mainPath) & FileAttributes.ReparsePoint) != 0)
                throw new FormatException("Counter main source cannot be a symlink");
            sourceUnits.Add("src/counter/main.atto", ReadBoundedSource(mainPath, rejectBom: true));
            var verifiedMain = OresParser.InspectCounterMainV2(sourceUnits);
            WriteAtomicSource(args[3], CounterMainV2Emitter.EmitCSharp(verifiedMain));
            Console.WriteLine("VERIFIED_COUNTER_MAIN_V2 async_root=true bounded_profile=true");
            return 0;
        }
        var verifiedReceive = OresParser.InspectExternalCounterV2(sourceUnits);
        if (verifiedReceive.Namespace != "counter")
            throw new FormatException("External receive namespace does not match source root");
        WriteAtomicSource(args[3], DeclaredActorCounterV2Emitter.EmitCSharp(verifiedReceive));
        Console.WriteLine("VERIFIED_EXTERNAL_RECEIVE_V2 actor_handler_only=true async_main_not_compiled=true");
        return 0;
    }
    if (validStaticFacts &&
        !string.Equals(Path.GetExtension(args[1]), ".atto", StringComparison.OrdinalIgnoreCase) &&
        !string.Equals(Path.GetExtension(args[1]), ".ores", StringComparison.OrdinalIgnoreCase))
        throw new FormatException("Static-facts export requires a .atto or .ores source file");
    var source = ReadBoundedSource(args[1], rejectBom: validStaticFacts || validDurableCounter);
    if (validOwnedUnwind)
    {
        if (Path.GetExtension(args[1]) != ".atto" || Path.GetExtension(args[3]) != ".cs")
            throw new ArgumentException("usage: oresnet emit-owned-unwind-v1 input.atto --out Guest.g.cs");
        WriteAtomicSource(args[3], OresStructuredParser.EmitOwnedUnwindV1(source));
        return 0;
    }
    if (validDurableCounter)
    {
        if (Path.GetExtension(args[1]) != ".atto" || Path.GetExtension(args[3]) != ".cs")
            throw new ArgumentException("usage: oresnet "+args[0]+" input.atto --out path/Codec.g.cs");
        // Unlike normal managed-source publication, require a fresh output
        // path: a rejected source must not leave a previously admitted guest.
        if (File.Exists(args[3]) || Directory.Exists(args[3]))
            throw new FormatException("E_DURABLE_COUNTER_ACTOR_ABI: output must not exist");
        WriteAtomicSource(args[3], scalarCodec ? OresParser.EmitDurableScalarV1(source) : OresParser.EmitDurableCounterV1(source));
        return 0;
    }
    if (validEmitOwnedNominal)
    {
        if (Path.GetExtension(args[1]) != ".atto" || Path.GetExtension(args[3]) != ".cs")
            throw new ArgumentException("usage: oresnet emit-owned-nominal-csharp input.atto --out path/NominalProgram.g.cs");
        WriteAtomicSource(args[3], OresStructuredParser.EmitOwnedNominalCSharp(source));
        return 0;
    }
    if (validEmitHttpActors)
    {
        if (Path.GetExtension(args[1]) != ".atto" || Path.GetExtension(args[3]) != ".cs")
            throw new ArgumentException("usage: oresnet emit-http-actors-csharp input.atto --out path/HttpActors.g.cs");
        WriteAtomicSource(args[3], OresParser.EmitHttpActorHandlers(source));
        return 0;
    }
    if (validUdpCheck || validUdpCompile)
    {
        var program = UdpTaskI64Source.Check(source);
        if (validUdpCompile)
        {
            if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
            CilEmitter.EmitUdpTaskI64Library(program, args[3]);
            Console.WriteLine("Emitted UDP Task-i64 CIL; pass UdpTaskI64=true to the TaskI64 native host");
        }
        else Console.WriteLine("Closed UDP Task-i64 socket and child verified: OK");
        return 0;
    }
    if (validIteratorCheck || validIteratorCompile)
    {
        var program = AsyncIteratorI64Source.Check(source);
        if (validIteratorCompile)
        {
            if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
            CilEmitter.EmitAsyncIteratorI64Library(program, args[3]);
            Console.WriteLine("Emitted async iterator i64 CIL; pass AsyncIteratorI64=true to the TaskI64 native host");
        }
        else Console.WriteLine("Closed async iterator i64 producer and consumer verified: OK");
        return 0;
    }
    if (validChannelTaskCheck || validChannelTaskCompile)
    {
        var program = ChannelTaskI64Source.Check(source);
        if (validChannelTaskCompile)
        {
            if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
            CilEmitter.EmitChannelTaskI64Library(program, args[3]);
            Console.WriteLine("Emitted closed channel Task-i64 CIL; pass ChannelTaskI64=true to the TaskI64 native host");
        }
        else Console.WriteLine("Closed channel Task-i64 frame and channel flow verified: OK");
        return 0;
    }
    if (validCriticalTaskCheck || validCriticalTaskCompile)
    {
        var program = CriticalTaskI64Source.Check(source);
        if (validCriticalTaskCompile)
        {
            if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
            CilEmitter.EmitCriticalTaskI64Library(program, args[3]);
            Console.WriteLine("Emitted critical Task-i64 CIL; pass CriticalTaskI64=true to the TaskI64 native host");
        }
        else Console.WriteLine("Closed critical Task-i64 gate and guarded effects verified: OK");
        return 0;
    }
    if (validTaskCheck || validTaskCompile)
    {
        var taskProgram = TaskI64Source.Check(source);
        if (validTaskCompile)
        {
            if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
            CilEmitter.EmitTaskI64Library(taskProgram, args[3]);
            Console.WriteLine(taskProgram.TimerHandoffs > 0
                ? "Emitted timed Task-i64 step CIL; pass TimedTaskI64=true to the TaskI64 native host"
                : taskProgram.CooperativeHandoffs > 0
                    ? "Emitted scheduled Task-i64 step CIL; pass ScheduledTaskI64=true to the TaskI64 native host"
                    : "Emitted closed Task-i64 producer CIL; requires TaskI64 native host");
        }
        else Console.WriteLine("Closed root Task-i64 profile and verified producer IR: OK");
        return 0;
    }
    if (validDeclaredReceiveSyntax)
    {
        if (!string.Equals(Path.GetExtension(args[1]), ".atto",
                StringComparison.OrdinalIgnoreCase))
            throw new FormatException("Declared receive syntax check requires a .atto source file");
        var admitted = OresParser.InspectDeclaredActorReceive(source);
        Console.WriteLine(
            $"NET_DECLARED_COUNTER_RECEIVE_SYNTAX_PASS|namespace={admitted.Namespace}" +
            $"|actor={admitted.ActorName}|field={admitted.StateField}" +
            $"|stop={admitted.StopOnMailValue}|guest_not_executed");
        return 0;
    }
    if (validActorPipeCompile)
    {
        if (!string.Equals(Path.GetExtension(args[1]), ".atto", StringComparison.OrdinalIgnoreCase))
            throw new FormatException("Actor pipe compilation requires an .atto source file");
        if (Path.GetFileName(args[3]) != "OresGenerated.dll")
            throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
        CilEmitter.EmitActorPipeLibrary(source, args[3]);
        return 0;
    }
    if (validActorPipePlan)
    {
        string extension = Path.GetExtension(args[1]);
        if (!string.Equals(extension, ".atto", StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(extension, ".ores", StringComparison.OrdinalIgnoreCase))
            throw new FormatException("Actor pipe plan requires an .atto or legacy .ores source file");
        var plan = OresStructuredParser.PlanActorPipeV1(source);
        // Full-AOT: no reflection-based JsonSerializer (IL2026/IL3050). Write the same
        // compact object, in the same field order, with Utf8JsonWriter.
        var planJson = new MemoryStream();
        using (var json = new System.Text.Json.Utf8JsonWriter(planJson))
        {
            json.WriteStartObject();
            json.WriteString("status", ActorPipeGraphV1.Evidence);
            json.WriteBoolean("executable_actor_guest", false);
            json.WriteBoolean("native_aot_verified", false);
            json.WriteNumber("stage_count", plan.Stages.Count);
            json.WriteStartObject("edge");
            json.WriteString("source", plan.Edge.ProducerBinding);
            json.WriteString("destination", plan.Edge.ConsumerBinding);
            json.WriteEndObject();
            json.WriteNumber("message", plan.InputMessage);
            json.WriteEndObject();
        }
        Console.WriteLine(System.Text.Encoding.UTF8.GetString(planJson.ToArray()));
        return 0;
    }
    if (validStaticFacts)
    {
        // The production command uses the exact verified scalar IR gate.
        // The structured command is a separately labelled parser-only
        // experiment and is NOT a Native AOT or executable CFG proof.
        Console.WriteLine(args[0] == "static-facts"
            ? StaticFactsV0Exporter.FromCompiledScalarSource(source)
            : StaticFactsV0Exporter.FromStructuredSource(source));
        return 0;
    }
    if (validAsyncRun)
    {
        // Explicit interpreter-only NativeAOT source slice. No generated CIL or
        // arbitrary guest callbacks; never route this through scalar Run().
        var guest = OresAsyncSourceSlice.Parse(source);
        await using var scope = new OresTaskScope(maxProducers: 1, maxObservers: 2);
        var producer = scope.Start(_ => ValueTask.FromResult(guest.LiteralValue));
        var future = scope.FromTask(producer);
        var observed = await future.AwaitAsync();
        var retired = await producer.Retirement;
        if (observed != guest.LiteralValue || retired.ProducerId != producer.ProducerId ||
            retired.TerminalState != "succeeded" || scope.ProducerInvocations != 1 ||
            scope.ActiveProducers != 0 || scope.ActiveObservers != 0)
            throw new FormatException("Async source producer/observer retirement invariant failed");
        Console.WriteLine(observed.ToString(CultureInfo.InvariantCulture));
        return 0;
    }
    if (validEnumCheck || validEnumCompile)
    {
        if (!string.Equals(Path.GetExtension(args[1]), ".atto",
            StringComparison.OrdinalIgnoreCase))
            throw new FormatException("Nominal enum v1 requires canonical .atto source");
        var module = OresNominalEnumV1.LowerModule(source);
        if (validEnumCompile)
        {
            if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll",
                StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
            CilEmitter.EmitLibrary(module, args[3]);
            Console.WriteLine("Emitted verified nominal enum v1 CIL: " +
                Path.GetFullPath(args[3]));
        }
        else Console.WriteLine("Verified nominal enum v1 source and CFG: OK");
        return 0;
    }
    if (validEmitActorAwait)
    {
        if (!string.Equals(Path.GetExtension(args[3]), ".cs", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Actor await output requires a .cs file");
        var plan = OresParser.InspectActorAwait(source);
        WriteAtomicSource(args[3], ActorAwaitSourceEmitter.EmitCSharp(plan));
        Console.WriteLine("Emitted experimental verified actor-await C#");
        return 0;
    }
    if (validEmitActorGeneration)
    {
        if (!string.Equals(Path.GetExtension(args[5]), ".cs", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Actor generation output requires a .cs file");
        if (args.Length == 8 && !string.Equals(Path.GetExtension(args[7]), ".atto", StringComparison.Ordinal))
            throw new ArgumentException("--upgrade-from requires an .atto source");
        var older = args.Length == 8 ? ReadBoundedSource(args[7]) : null;
        WriteAtomicSource(args[5], OresParser.IsScalarActor(source)
            ? ActorGenerationSourceEmitter.EmitCSharp(OresParser.InspectScalarActor(source), args[3],
                older is null ? null : OresParser.InspectScalarActor(older))
            : ActorGenerationSourceEmitter.EmitCSharp(OresParser.InspectSynchronousActorIncrement(source), args[3],
                older is null ? null : OresParser.InspectSynchronousActorIncrement(older)));
        Console.WriteLine($"Emitted prelinked actor generation C#: {Path.GetFullPath(args[5])}");
        return 0;
    }
    if (validEmitActorImage)
    {
        if (!string.Equals(Path.GetExtension(args[3]), ".cs", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Actor image output requires a .cs file");
        if (args.Length == 6 && !string.Equals(Path.GetExtension(args[5]), ".atto", StringComparison.Ordinal))
            throw new ArgumentException("--upgrade-from requires an .atto source");
        var older = args.Length == 6 ? ReadBoundedSource(args[5]) : null;
        WriteAtomicSource(args[3], OresParser.IsScalarActor(source)
            ? ActorGenerationSourceEmitter.EmitImageCSharp(OresParser.InspectScalarActor(source),
                older is null ? null : OresParser.InspectScalarActor(older))
            : ActorGenerationSourceEmitter.EmitImageCSharp(OresParser.InspectSynchronousActorIncrement(source),
                older is null ? null : OresParser.InspectSynchronousActorIncrement(older)));
        Console.WriteLine($"Emitted actor image C#: {Path.GetFullPath(args[3])}");
        return 0;
    }
    if (validEmitActorSource)
    {
        if (!string.Equals(Path.GetExtension(args[3]), ".cs",
            StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Actor C# source output requires a .cs file");
        var startup = OresActorDeclarationParser.TryEmitStartup(source);
        if (startup is not null)
        {
            WriteAtomicSource(args[3], startup);
            Console.WriteLine("Emitted verified integer actor startup C#");
            return 0;
        }
        var protocolActorSource = OresParser.TryEmitVerifiedProtocolActors(source);
        var generated = protocolActorSource ?? ActorIncrementSourceEmitter.EmitCSharp(
            OresParser.InspectSynchronousActorIncrement(source));
        WriteAtomicSource(args[3], generated);
        string actorProfile = protocolActorSource is null ? "increment IR" : "protocol bindings";
        Console.WriteLine($"Emitted experimental static actor C# from verified {actorProfile}: {Path.GetFullPath(args[3])}");
        return 0;
    }
    if ((validEmitSource && args[0] == "emit-csharp") || validCheck || validStructuredCheck)
    {
        if (!validStructuredCheck && Path.GetExtension(args[1]) == ".atto" &&
            OresParser.TryEmitActorLifecycle(source) is { } lifecycle)
        {
            if (validEmitSource)
            {
                if (!string.Equals(Path.GetExtension(args[3]), ".cs", StringComparison.OrdinalIgnoreCase))
                    throw new ArgumentException("Actor lifecycle source output requires .cs extension");
                WriteAtomicSource(args[3], lifecycle);
            }
            Console.WriteLine("Verified single-turn actor lifecycle");
            return 0;
        }
        var guest = OresParser.TryEmitVerifiedProtocolGuest(source);
        if (guest is not null)
        {
            if (validEmitSource)
            {
                if (!string.Equals(Path.GetExtension(args[3]), ".cs", StringComparison.OrdinalIgnoreCase))
                    throw new ArgumentException("Protocol guest source output requires .cs extension");
                WriteAtomicSource(args[3], guest);
            }
            Console.WriteLine("Verified protocol guest: OK");
            return 0;
        }
    }
    if (validStrictCompile)
    {
        if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll", StringComparison.Ordinal))
            throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
        // Refuse an existing artifact instead of allowing a failed proof to
        // leave stale bytes that could be mistaken for this invocation's output.
        if (File.Exists(args[3]) || Directory.Exists(args[3]))
            throw new ArgumentException("Strict output path must not exist");
        var checkedModule = OresParser.LowerVerifiedStrict(source);
        CilEmitter.EmitLibrary(checkedModule, args[3]);
        Console.WriteLine("Emitted strict verified signed-i64 CIL");
        return 0;
    }
    if (validScalarClassCompile)
    {
        if (!string.Equals(Path.GetExtension(args[1]), ".atto", StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Scalar class profile requires .atto input and OresGenerated.dll output");
        var verifiedClass = OresStructuredCfgLowering.LowerScalarClassConstructor(source);
        CilEmitter.EmitLibrary(verifiedClass, args[3]);
        Console.WriteLine("Emitted verified scalar-class constructor CFG CIL (restricted profile)");
        return 0;
    }
    bool normalStructuredEntry = (validCheck || validCompile) && !mathI64Granted &&
        !explicitLanguageVersion.HasValue &&
        string.Equals(Path.GetExtension(args[1]), ".atto", StringComparison.OrdinalIgnoreCase);
    // The verified refinement profile is shape-gated and takes precedence
    // when the source carries its prefix; otherwise fall through to the
    // structured/projected-wrapper or production-module profiles.
    var verifiedRefinement = validCheck || validCompile || validStructuredCheck || validStructuredCompile
        ? OresParser.TryLowerVerifiedRefinementModule(source) : null;
    var verifiedCfg = verifiedRefinement ??
        (validStructuredCheck || validStructuredCompile
            ? (args[0] == "compile-projected-wrapper-v1" ? OresStructuredCfgLowering.LowerProjectedWrapperModule(source).Module : OresStructuredCfgLowering.LowerModule(source, dotnetPolicy))
            : normalStructuredEntry ? OresStructuredCfgLowering.TryLowerProductionModule(source, deferredStdoutGranted) : null);
    if (verifiedCfg is not null)
    {
        if (validCompile || validStructuredCompile)
        {
            if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll",
                StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
            CilEmitter.EmitLibrary(verifiedCfg, args[3]);
            Console.WriteLine($"Emitted verified CFG CIL: {Path.GetFullPath(args[3])}");
        }
        else Console.WriteLine("AttoLang source and verified CFG: OK");
        return 0;
    }
    var expression = OresParser.Parse(source, dotnetPolicy, explicitLanguageVersion);
    // Both check and compile require successfully verified typed IR.
    // Production CIL must not bypass SSA/type validation.
    var verified = OresIrLowering.Lower(expression, policy: dotnetPolicy);
    if (args[0] == "compile")
    {
        if (!string.Equals(Path.GetFileName(args[3]), "OresGenerated.dll",
            StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Generated assembly must be named OresGenerated.dll");
        CilEmitter.EmitLibrary(verified, args[3]);
        Console.WriteLine($"Emitted CIL: {Path.GetFullPath(args[3])}");
    }
    else if (validEmitSource)
    {
        var target = args[0] == "emit-csharp"
            ? ManagedSourceTarget.CSharp : ManagedSourceTarget.FSharp;
        var extension = target == ManagedSourceTarget.CSharp ? ".cs" : ".fs";
        if (!string.Equals(Path.GetExtension(args[3]), extension,
            StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException($"Managed source output requires {extension} extension");
        var generatedSource = ManagedSourceEmitter.Emit(verified, target);
        WriteAtomicSource(args[3], generatedSource);
        Console.WriteLine($"Emitted {target} from verified OresIR: {Path.GetFullPath(args[3])}");
    }
    else Console.WriteLine("Oreslang subset syntax and typed OresIR: OK");
    return 0;
}
catch (Exception ex) when (ex is FormatException or IOException or UnauthorizedAccessException or ArgumentException)
{
    Console.Error.WriteLine($"oresnet: {ex.Message}");
    // Legacy exceptions conflate unsupported profiles, IO and source errors.
    // Do not claim a semantic rejection without a typed diagnostic witness.
    return launcherCheck ? 2 : 1;
}


// Bound disk reads before allocation or parsing. File.ReadAllText first loads
// the entire input and would allow a huge file to exhaust compiler memory.
static string ReadBoundedSource(string path, bool rejectBom = false)
{
    const int maxBytes = 1024 * 1024;
    var buffer = new byte[maxBytes + 1];
    using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
    // The advisory digest must describe the bytes actually admitted to
    // parsing, not a concurrent writer's mix of two file generations.
    var beforeWrite = rejectBom ? File.GetLastWriteTimeUtc(path) : DateTime.MinValue;
    int read = 0;
    while (read < buffer.Length)
    {
        var n = stream.Read(buffer, read, buffer.Length - read);
        if (n == 0) break;
        read += n;
    }
    if (read > maxBytes)
        throw new FormatException("Source exceeds 1 MiB bootstrap limit");
    if (rejectBom)
    {
        if (!stream.CanSeek || stream.Length != read)
            throw new FormatException("Static-facts source length changed during snapshot");
        var second = new byte[read];
        stream.Seek(0, SeekOrigin.Begin);
        var again = 0;
        while (again < second.Length)
        {
            var n = stream.Read(second, again, second.Length - again);
            if (n == 0) break;
            again += n;
        }
        if (again != read || !buffer.AsSpan(0, read).SequenceEqual(second) ||
            stream.Length != read || File.GetLastWriteTimeUtc(path) != beforeWrite)
            throw new FormatException("Static-facts source changed during snapshot");
    }
    var start = read >= 3 && buffer[0] == 0xef && buffer[1] == 0xbb && buffer[2] == 0xbf ? 3 : 0;
    // Never sign source *after* silently discarding bytes from an input.
    if (rejectBom && start != 0)
        throw new FormatException("Static-facts export rejects BOM to preserve exact byte identity");
    // All CLI modes share this authenticated UTF-8 source boundary.
    // Reject text-reordering characters before any parser or codegen sees them.
    string decoded = new UTF8Encoding(false, true).GetString(buffer, start, read - start);
    foreach (char c in decoded)
    {
        if (c == 0x061c || c == 0x200e || c == 0x200f ||
            (c >= 0x202a && c <= 0x202e) ||
            (c >= 0x2066 && c <= 0x2069))
            throw new FormatException("Source contains bidirectional Unicode control");
    }
    return decoded;
}


// Publish a complete UTF-8 (no BOM) source file only after admission succeeds.
// Temporary files are not discoverable as successful compiler outputs.
static void WriteModuleReceipt(string scope, string graphSha256, IReadOnlyList<SourceUnitIdentity> units)
{
    using var witness = new MemoryStream();
    using (var json = new System.Text.Json.Utf8JsonWriter(witness))
    {
        json.WriteStartObject();
        json.WriteString("scope", scope);
        json.WriteString("graph_sha256", graphSha256);
        json.WriteStartArray("sources");
        foreach (var unit in units)
        {
            json.WriteStartObject();
            json.WriteString("path", unit.Path);
            json.WriteString("sha256", unit.Sha256);
            json.WriteNumber("utf8_bytes", unit.Utf8Bytes);
            json.WriteEndObject();
        }
        json.WriteEndArray();
        json.WriteEndObject();
    }
    Console.WriteLine(Encoding.UTF8.GetString(witness.ToArray()));
}

static void WriteAtomicSource(string path, string content)
{
    if (Encoding.UTF8.GetByteCount(content) > 2 * 1024 * 1024)
        throw new FormatException("Generated source exceeds 2 MiB limit");
    var fullPath = Path.GetFullPath(path);
    Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
    var tempPath = fullPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
    try
    {
        File.WriteAllText(tempPath, content, new UTF8Encoding(false));
        File.Move(tempPath, fullPath, overwrite: true);
    }
    finally
    {
        if (File.Exists(tempPath)) File.Delete(tempPath);
    }
}
