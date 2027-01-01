using System.Text.Json;
using Ores.Net.Compiler;

/// <summary>
/// A program can import every shared library file as "atto.layer/name". What the files
/// do is checked by the library's guest programs in atto-common-source.
/// </summary>
internal static class SharedLibraryImportTests
{
    /// <summary>These do not compile yet, and the error names the file.</summary>
    private static readonly string[] Unsupported = ["std/env"];

    private static readonly string Folder =
        Directory.CreateTempSubdirectory("atto-shared-imports-").FullName;

    internal static void Run()
    {
        try
        {
            EveryFileCompiles();
            NamesAreReachable();
            UnknownNamesAreRefused();
        }
        finally { Directory.Delete(Folder, true); }
    }

    private static void EveryFileCompiles()
    {
        string root = Root();
        using JsonDocument document = JsonDocument.Parse(File.ReadAllText(Path.Combine(root, "vendor/atto-stdlib/lock.json")));
        var refused = new Dictionary<string, string>();
        int files = 0;
        foreach (JsonElement unit in document.RootElement.GetProperty("units").EnumerateArray())
        {
            string name = unit.GetProperty("source").GetString()!["stdlib/".Length..^".atto".Length];
            string module = ModuleName(Path.Combine(root, unit.GetProperty("output").GetString()!)) ?? name[(name.LastIndexOf('/') + 1)..];
            files++;
            if (Refusal($"import module {module} as library from \"atto.{name}\"; pub fnc main(): int {{ return 42; }}") is { } error)
                refused.Add(name, error);
        }
        if (files < 150) throw new Exception($"FAILED: only {files} files in the lock");
        if (!refused.Keys.Order(StringComparer.Ordinal).SequenceEqual(Unsupported))
            throw new Exception("FAILED: shared library files refused:\n" + string.Join("\n", refused.Select(pair => $"{pair.Key}: {pair.Value}")));
        foreach ((string name, string error) in refused)
            if (!error.Contains(name, StringComparison.Ordinal)) throw new Exception($"FAILED: the error does not name {name}: {error}");
    }

    private static void NamesAreReachable()
    {
        foreach (string source in new[]
        {
            "import module deque from \"atto.alloc/deque\"; pub fnc main(): int { let mut items = deque.new_deque(4); items.push_back(42); return items.pop_back().unwrap(); }",
            "import fnc severity_name from \"atto.std/log\"; pub fnc main(): int { return severity_name(30) == \"INFO\" ? 42 : 1; }",
            // The members of Option come from a library file too. They must stay when the program imports another.
            "import module deque from \"atto.alloc/deque\"; pub fnc main(): int { let mut items = deque.new_deque(4); return items.pop_back().unwrap_or(42); }",
            // Names with dots, with and without quotes, also of a file in a folder.
            "import module deque from alloc.deque; import module tcp_policy from \"core.net.tcp_policy\"; pub fnc main(): int { let mut items = deque.new_deque(4); items.push_back(42); return items.pop_back().unwrap(); }",
            "import fnc severity_name from std.log; pub fnc main(): int { return severity_name(30) == \"INFO\" ? 42 : 1; }",
            // A name from before the file was shared.
            "import module sync from \"atto.std/sync\"; pub fnc main(): int { return 42; }",
        })
            if (Refusal(source) is { } error) throw new Exception($"FAILED: {error}\n{source}");
    }

    private static void UnknownNamesAreRefused()
    {
        foreach (string name in new[] { "atto.core/missing", "atto.alloc/../core/num", "atto.alloc/", "atto.actor/missing", "core.missing", "std.net.missing" })
            if (Refusal($"import module num from \"{name}\"; pub fnc main(): int {{ return 42; }}") is not { } error ||
                !error.Contains("unknown compiler-owned", StringComparison.Ordinal))
                throw new Exception("FAILED: accepted or misreported " + name);
    }

    private static string? Refusal(string source)
    {
        string path = Path.Combine(Folder, "main.atto");
        File.WriteAllText(path, source);
        try { _ = OresStructuredParser.EmitOwnedNominalModules(path, [Folder]); return null; }
        catch (FormatException error) { return error.Message; }
    }

    private static string? ModuleName(string path) => File.ReadLines(path)
        .Select(line => System.Text.RegularExpressions.Regex.Match(line, @"^(?:pub )?define (?:pub )?module (\w+)"))
        .FirstOrDefault(match => match.Success)?.Groups[1].Value;

    private static string Root()
    {
        for (DirectoryInfo? folder = new(AppContext.BaseDirectory); folder is not null; folder = folder.Parent)
            if (File.Exists(Path.Combine(folder.FullName, "vendor/atto-stdlib/lock.json"))) return folder.FullName;
        return Environment.CurrentDirectory;
    }
}
