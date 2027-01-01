using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Loader;
using System.Text.Json;
using Ores.Net.Compiler;

/// <summary>
/// Shared core/alloc/std v1 guest corpus (tests/atto_libraries, identical in
/// every atto-source.* compiler). Each guest is linked by the real module
/// compiler, emitted as CIL, loaded and executed. Units this backend does not
/// implement yet must fail closed with an explicit "not implemented" error and
/// are reported as UNSUPPORTED, never as passes.
/// </summary>
internal static class AttoLibrariesV1SelfTest
{
    private static readonly HashSet<string> Required = new(StringComparer.Ordinal)
    {
        "core_num.atto", "core_cmp.atto", "core_option_result.atto", "core_mem.atto",
        "alloc_arena.atto", "std_io.atto", "std_path_posix.atto", "std_path_windows.atto",
        "aliases.atto", "neg_unknown_core.atto", "neg_unknown_std.atto", "neg_traversal.atto",
        "neg_nested.atto", "neg_private.atto", "neg_dotted_selector.atto", "neg_ores_selector.atto",
        "net_core_int_slice.atto", "net_layered_policy.atto", "net_shared_byte_budget.atto",
        "net_shared_fs_text_policy.atto", "net_shared_perf_policy.atto",
        "net_shared_sync.atto", "net_shared_tcp_policy.atto", "net_shared_borrow_ranges.atto",
        "net_shared_borrow_ranges_2.atto", "net_shared_borrow_ranges_3.atto",
        "net_shared_borrow_ranges_4.atto", "net_shared_arena_policy.atto"
    };
    private static readonly Dictionary<string, string> KnownUnsupported = new(StringComparer.Ordinal)
    {
        ["core_num.atto"] = "atto.core/option",
        ["core_mem.atto"] = "atto.core/option",
        ["core_option_result.atto"] = "atto.core/option",
        ["alloc_arena.atto"] = "atto.alloc/arena",
        ["std_io.atto"] = "atto.std/io",
        ["std_path_posix.atto"] = "atto.std/path",
        ["std_path_windows.atto"] = "atto.std/path"
    };

    private static bool ExplicitUnsupported(string name, string error)
    {
        if (!KnownUnsupported.TryGetValue(name, out string? unit)) return false;
        string layer = unit.Split('/')[0];
        string expected = $"compiler-owned {layer} module '{unit}' is not implemented by the .NET backend yet";
        if (layer == "atto.std") expected += " (unsupported compiler-owned AttoLang library namespace)";
        return string.Equals(error, expected, StringComparison.Ordinal);
    }

    private static readonly Dictionary<string, string> PinnedLayeredSources = new(StringComparer.Ordinal)
    {
        ["@atto.core/num.atto"] = "f8317646b786a6793a8ea1f284570607a2dbce722595692439aa4793eab45be2",
        ["@atto.core/cmp.atto"] = "9ada8e44b82a199638ed8ed0d591e47a4f62b4a8cfba536de6ad7e3a326d0a8d",
        ["@atto.core/mem.atto"] = "68fc25df29f43c70ba10aead8d30969363ea5f0be2aaf1e98d07db0352c27a83",
        ["@atto.core/perf_policy.atto"] = "425e06f6a10a4f716925947540347aac5d566326a55e93de280c7ece5e2f4e7a",
        ["@atto.core/tcp_policy.atto"] = "0d419feb88f70b98d6d7704a82d982c32cdc8da47806d3c71d285a63aa535a3d",
        ["@atto.std/sync.atto"] = "4a0450ec7c5d2293310dee7ef3f51695f0eaf022e9e94a74439b3c8fd9cd8bb8",
        ["@atto.core/byte_budget.atto"] = "df8cfecf73c5db1271d1274f9ea18b7d796fee70fb3ebd0dbe79a156c33a5876",
        ["@atto.core/borrow_ranges.atto"] = "012d4cf9bcda5c7dc383d8a578116b808fb13a7af982d67a7f8348767c6eae44",
        ["@atto.core/arena_limits.atto"] = "c472fde2c33e6abcd43d62709e1825bb1a1bb22ff13a2669413cf28b3252df5c",
        ["@atto.alloc/arena_lifecycle.atto"] = "6524664ceecad25ff5d61569ef207950b413be4f7712f59dc5e666faf79ce804",
        ["@atto.alloc/capacity_plan.atto"] = "3864bcc57dbca72cc0c3a0031293452cc895ce1b15c994f1264c85014eb7f248",
        ["@atto.std/stream_watermarks.atto"] = "19eb0c17bcba90c38da1aa68289294d4cac883bc7ebb0c35a433c3510a318ca5",
        ["@atto.std/fs_text_policy.atto"] = "38b20ee2f06f4bfa785e17f62e67c41b3ed00f5595ce0fe779a5b55cc280175d"
    };

    private static void VerifyLayeredWitnesses(string name, SourceModuleCompilation compiled)
    {
        string[] required = name switch
        {
            "aliases.atto" => new[] { "@atto.core/num.atto", "@atto.core/cmp.atto" },
            "core_cmp.atto" => new[] { "@atto.core/cmp.atto" },
            "net_core_int_slice.atto" => new[] { "@atto.core/num.atto", "@atto.core/cmp.atto", "@atto.core/mem.atto" },
            "net_shared_perf_policy.atto" => new[] { "@atto.core/perf_policy.atto" },
            "net_shared_tcp_policy.atto" => new[] { "@atto.core/tcp_policy.atto" },
            "net_shared_sync.atto" => new[] { "@atto.std/sync.atto" },
            "net_shared_byte_budget.atto" => new[] { "@atto.core/byte_budget.atto" },
            "net_shared_borrow_ranges.atto" or "net_shared_borrow_ranges_2.atto" or
                "net_shared_borrow_ranges_3.atto" or "net_shared_borrow_ranges_4.atto" =>
                new[] { "@atto.core/borrow_ranges.atto" },
            "net_shared_fs_text_policy.atto" => new[] { "@atto.std/fs_text_policy.atto" },
            "net_shared_arena_policy.atto" => new[] { "@atto.core/arena_limits.atto", "@atto.alloc/arena_lifecycle.atto" },
            "net_layered_policy.atto" => new[] { "@atto.core/cmp.atto", "@atto.alloc/capacity_plan.atto",
                "@atto.std/stream_watermarks.atto" },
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
        string explicitError = "compiler-owned atto.std module 'atto.std/io' is not implemented by the .NET backend yet (unsupported compiler-owned AttoLang library namespace)";
        if (!ExplicitUnsupported("std_io.atto", explicitError) ||
            ExplicitUnsupported("std_io.atto", "arbitrary parser failure") ||
            ExplicitUnsupported("aliases.atto", explicitError) ||
            ExplicitUnsupported("std_path_posix.atto", explicitError) ||
            ExplicitUnsupported("std_io.atto", explicitError + " unrelated failure"))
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
