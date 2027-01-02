using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Loader;
using System.Text.Json;
using Ores.Net.Compiler;

/// <summary>
/// Shared core/alloc/std v1 guest corpus (tests/atto_libraries, identical in
/// every atto-source.* compiler). Each guest is linked by the real module
/// compiler, emitted as CIL, loaded and executed. Library files that this compiler
/// cannot compile must fail with an error that names them, and are reported as
/// UNSUPPORTED, never as passes.
/// </summary>
internal static class AttoLibrariesV1SelfTest
{
    private static readonly HashSet<string> Required = new(StringComparer.Ordinal)
    {
        "core_num.atto", "core_cmp.atto", "core_option_result.atto", "core_mem.atto",
        "alloc_arena.atto", "std_io.atto", "std_path_posix.atto", "std_path_windows.atto",
        "aliases.atto", "neg_unknown_core.atto", "neg_unknown_std.atto", "neg_unknown_dotted.atto", "neg_traversal.atto",
        "neg_nested.atto", "neg_private.atto", "dotted_selector.atto", "neg_ores_selector.atto",
        "net_core_int_slice.atto", "net_layered_policy.atto", "net_shared_byte_budget.atto",
        "net_shared_fs_text_policy.atto", "net_shared_perf_policy.atto",
        "net_shared_sync.atto", "net_shared_tcp_policy.atto", "net_shared_borrow_ranges.atto",
        "net_shared_borrow_ranges_2.atto", "net_shared_borrow_ranges_3.atto",
        "net_shared_borrow_ranges_4.atto", "net_shared_arena_policy.atto"
    };
    // This scalar compiler refuses these library files; the nominal compiler takes them.
    // There is no std/path, because the file depends on the target's system.
    private static readonly Dictionary<string, string> KnownUnsupported = new(StringComparer.Ordinal)
    {
        ["core_num.atto"] = "@atto.core/option.atto: E_CORE_TYPE_LOWERING_UNSUPPORTED: ",
        ["core_mem.atto"] = "@atto.core/option.atto: E_CORE_TYPE_LOWERING_UNSUPPORTED: ",
        ["core_option_result.atto"] = "@atto.core/option.atto: E_CORE_TYPE_LOWERING_UNSUPPORTED: ",
        ["alloc_arena.atto"] = "@atto.core/option.atto: E_CORE_TYPE_LOWERING_UNSUPPORTED: ",
        ["std_io.atto"] = "@atto.std/io.atto: Undefined local 'stdio'",
        ["std_path_posix.atto"] = "unknown compiler-owned atto.std module 'atto.std/path'",
        ["std_path_windows.atto"] = "unknown compiler-owned atto.std module 'atto.std/path'"
    };

    private static bool ExplicitUnsupported(string name, string error) =>
        KnownUnsupported.TryGetValue(name, out string? reason) && error.StartsWith(reason, StringComparison.Ordinal);

    /// <summary>The digest of each library file, from vendor/atto-stdlib/lock.json.</summary>
    private static readonly Dictionary<string, string> PinnedLayeredSources = ReadPins();

    private static Dictionary<string, string> ReadPins()
    {
        string path = Path.Combine(FindRepositoryRoot(), "vendor", "atto-stdlib", "lock.json");
        using JsonDocument document = JsonDocument.Parse(File.ReadAllText(path));
        return document.RootElement.GetProperty("units").EnumerateArray().ToDictionary(
            unit => "@atto." + unit.GetProperty("source").GetString()!["stdlib/".Length..],
            unit => unit.GetProperty("output_sha256").GetString()!, StringComparer.Ordinal);
    }

    private static void VerifyLayeredWitnesses(string name, SourceModuleCompilation compiled)
    {
        string[] required = name switch
        {
            "aliases.atto" => new[] { "@atto.core/num.atto", "@atto.core/cmp.atto" },
            "core_cmp.atto" => new[] { "@atto.core/cmp.atto" },
            "net_core_int_slice.atto" => new[] { "@atto.core/num.atto", "@atto.core/cmp.atto", "@atto.core/mem.atto" },
            "net_shared_perf_policy.atto" => new[] { "@atto.core/perf_policy.atto" },
            "net_shared_tcp_policy.atto" => new[] { "@atto.core/net/tcp_policy.atto" },
            "net_shared_sync.atto" => new[] { "@atto.core/policy/sync.atto" },
            "net_shared_byte_budget.atto" => new[] { "@atto.core/byte_budget.atto" },
            "net_shared_borrow_ranges.atto" or "net_shared_borrow_ranges_2.atto" or
                "net_shared_borrow_ranges_3.atto" or "net_shared_borrow_ranges_4.atto" =>
                new[] { "@atto.core/borrow_ranges.atto" },
            "net_shared_fs_text_policy.atto" => new[] { "@atto.std/fs_text_policy.atto" },
            "net_shared_arena_policy.atto" => new[] { "@atto.core/policy/arena_limits.atto", "@atto.alloc/policy/arena_lifecycle.atto" },
            "net_layered_policy.atto" => new[] { "@atto.core/cmp.atto", "@atto.core/capacity_plan.atto",
                "@atto.core/stream_watermarks.atto" },
            _ => Array.Empty<string>()
        };
        foreach (string identity in required)
        {
            var witnesses = compiled.Sources.Where(w => w.Path == identity).ToArray();
            if (witnesses.Length != 1 || witnesses[0].Sha256 != PinnedLayeredSources[identity])
                throw new Exception($"FAILED: {name}: missing or drifted layered source identity {identity}");
        }
    }

    private static void RequireCorpus(IEnumerable<string> cases)
    {
        var names = cases.Select(p => Path.GetFileName(p)).ToHashSet(StringComparer.Ordinal);
        if (!Required.IsSubsetOf(names))
            throw new Exception("FAILED: missing library cases " + string.Join(", ", Required.Except(names).Order()));
    }

    private static void GuardControls()
    {
        RequireCorpus(Required);
        foreach (var missing in Required)
        {
            bool denied = false;
            try { RequireCorpus(Required.Where(n => n != missing)); }
            catch (Exception error) when (error.Message.StartsWith("FAILED: missing library cases", StringComparison.Ordinal)) { denied = true; }
            if (!denied) throw new Exception("FAILED: missing-case control " + missing);
        }
        string explicitError = "@atto.std/io.atto: Undefined local 'stdio' at offset 122";
        if (!ExplicitUnsupported("std_io.atto", explicitError) ||
            ExplicitUnsupported("std_io.atto", "arbitrary parser failure") ||
            ExplicitUnsupported("aliases.atto", explicitError) ||
            ExplicitUnsupported("std_path_posix.atto", explicitError))
            throw new Exception("FAILED: unsupported classification controls");
    }

    [ModuleInitializer]
    internal static void Run()
    {
        GuardControls();
        string root = FindRepositoryRoot();
        string corpus = Path.Combine(root, "tests", "atto_libraries");
        string scratch = Path.Combine(Path.GetTempPath(), "atto-libs-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(scratch);
        int executed = 0, rejected = 0, unsupported = 0;
        var failures = new List<string>();
        try
        {
            var cases = Directory.GetFiles(corpus, "*.atto").OrderBy(p => p, StringComparer.Ordinal).ToArray();
            RequireCorpus(cases);
            foreach (string path in cases)
            {
                string name = Path.GetFileName(path);
                var meta = Headers(path);
                if (Required.Contains(name) && meta.Reject != name.StartsWith("neg_", StringComparison.Ordinal))
                {
                    failures.Add($"{name}: invalid fixture polarity");
                    continue;
                }
                if (!meta.Reject && meta.Exit is null)
                {
                    failures.Add($"{name}: missing explicit expected exit");
                    continue;
                }
                SourceModuleCompilation? compiled = null;
                string? error = null;
                try { compiled = OresSourceModuleCompiler.Compile(path, new[] { corpus }); }
                catch (FormatException failure) { error = failure.Message; }

                if (meta.Reject)
                {
                    string? missing = meta.Errors.FirstOrDefault(e => error is null || !error.Contains(e, StringComparison.Ordinal));
                    if (error is null) failures.Add($"{name}: expected rejection, compiled");
                    else if (missing is not null) failures.Add($"{name}: diagnostic lacks '{missing}': {error}");
                    else if (string.IsNullOrWhiteSpace(error)) failures.Add($"{name}: rejection lacked diagnostic");
                    else { rejected++; Console.WriteLine($"REJECTED {name}"); }
                    continue;
                }
                if (error is not null)
                {
                    if (ExplicitUnsupported(name, error))
                    {
                        unsupported++;
                        Console.WriteLine($"UNSUPPORTED {name}: {error}");
                        continue;
                    }
                    failures.Add($"{name}: compile failed: {error}");
                    continue;
                }
                if (meta.Flags.Count > 0)
                {
                    failures.Add($"{name}: runner must implement required target flags before claiming execution");
                    continue;
                }
                VerifyLayeredWitnesses(name, compiled!);
                string assembly = Path.Combine(scratch, Path.GetFileNameWithoutExtension(name), "OresGenerated.dll");
                Directory.CreateDirectory(Path.GetDirectoryName(assembly)!);
                CilEmitter.EmitLibrary(compiled!.Module, assembly);
                var originalOut = Console.Out;
                using var captured = new StringWriter();
                long result;
                try { Console.SetOut(captured); result = Execute(assembly); }
                finally { Console.SetOut(originalOut); }
                if (result != meta.Exit) failures.Add($"{name}: main returned {result}, expected {meta.Exit}");
                else if (meta.Stdout is not null && captured.ToString() != meta.Stdout)
                    failures.Add($"{name}: stdout mismatch");
                else { executed++; Console.WriteLine($"EXECUTED {name}"); }
            }
        }
        finally
        {
            try { Directory.Delete(scratch, true); } catch (IOException) { }
        }
        Console.WriteLine($"ATTO_LIBRARIES_V1 net guest_passed={executed} executed={executed} rejected={rejected} unsupported={unsupported} failed={failures.Count}");
        if (failures.Count > 0) throw new Exception("FAILED: " + string.Join("; ", failures));
        if (executed < 4 || rejected < 7) throw new Exception($"FAILED: insufficient positive/rejection coverage {executed}/{rejected}");
    }

    private static long Execute(string assemblyPath)
    {
        var context = new AssemblyLoadContext("atto-libs-" + Guid.NewGuid().ToString("N"), isCollectible: true);
        try
        {
            using var stream = File.OpenRead(assemblyPath);
            Assembly loaded = context.LoadFromStream(stream);
            Type program = loaded.GetTypes().Single(t => t.Name == "OresProgram");
            MethodInfo run = program.GetMethod("Run", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static)
                ?? throw new Exception("FAILED: generated OresProgram.Run is missing");
            return Convert.ToInt64(run.Invoke(null, null));
        }
        finally { context.Unload(); }
    }

    private sealed record Meta(List<string> Flags, long? Exit, string? Stdout, bool Reject, List<string> Errors);

    private static Meta Headers(string path)
    {
        var flags = new List<string>(); var errors = new List<string>();
        long? exit = null; string? stdout = null; bool reject = false;
        foreach (string line in File.ReadLines(path))
        {
            if (!line.StartsWith("//", StringComparison.Ordinal)) break;
            string body = line[2..].Trim();
            if (body == "expect-reject") reject = true;
            else if (body.StartsWith("flags:", StringComparison.Ordinal))
                flags.AddRange(body[6..].Split(' ', StringSplitOptions.RemoveEmptyEntries));
            else if (body.StartsWith("expect-exit:", StringComparison.Ordinal)) exit = long.Parse(body[12..].Trim());
            else if (body.StartsWith("expect-stdout-json:", StringComparison.Ordinal))
                stdout = JsonSerializer.Deserialize<string>(body[19..].Trim());
            else if (body.StartsWith("expect-error:", StringComparison.Ordinal)) errors.Add(body[13..].Trim());
            else if (body.StartsWith("expect-error-net:", StringComparison.Ordinal)) errors.Add(body[17..].Trim());
        }
        return new Meta(flags, exit, stdout, reject, errors);
    }

    private static string FindRepositoryRoot()
    {
        foreach (string origin in new[] { Environment.CurrentDirectory, AppContext.BaseDirectory })
        {
            var dir = new DirectoryInfo(Path.GetFullPath(origin));
            for (int depth = 0; dir is not null && depth < 16; depth++, dir = dir.Parent)
                if (Directory.Exists(Path.Combine(dir.FullName, "tests", "atto_libraries")) &&
                    File.Exists(Path.Combine(dir.FullName, "global.json")))
                    return dir.FullName;
        }
        throw new Exception("FAILED: could not locate .NET repository root for library corpus");
    }
}
