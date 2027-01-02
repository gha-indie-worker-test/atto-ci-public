using System.Collections.Frozen;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;

namespace Ores.Net.Compiler;

/// <summary>
/// The library files that a program can import. They are embedded in the compiler
/// under their path in this repository. Nearly all are copies from atto-common-source;
/// vendor/atto-stdlib/lock.json names them and gives their digests, so a new shared
/// file needs no change here.
/// </summary>
internal static partial class SharedLibraryUnits
{
    private const string LockResource = "Atto.Library.Lock";
    private const string FilePrefix = "Atto.Library/";

    // Names that this compiler had before the files were shared.
    private static readonly FrozenDictionary<string, string> Aliases = new Dictionary<string, string>
    {
        ["alloc/arena_lifecycle"] = "alloc/policy/arena_lifecycle",
        ["alloc/budget_growth_v2"] = "core/budget_growth_v2",
        ["alloc/capacity_plan"] = "core/capacity_plan",
        ["core/arena_limits"] = "core/policy/arena_limits",
        ["core/tcp_policy"] = "core/net/tcp_policy",
        ["std/html_text_width_v1"] = "core/html_text_width_v1",
        ["std/stream_watermarks"] = "core/stream_watermarks",
        ["std/sync"] = "core/policy/sync",
        // Java, Graal and the specification call it std.task.
        ["std/task"] = "alloc/task",
    }.ToFrozenDictionary(StringComparer.Ordinal);

    // Files that bind this compiler's runtime. In programs they hide shared files of
    // the same name. Library files still get the shared one, under this folder.
    private const string Hidden = "std/shared/";

    private static readonly FrozenDictionary<string, (string File, string Sha256)> Native =
        new Dictionary<string, (string, string)>
        {
            ["std/stream"] = ("library/std/stream.atto", "ff048925228490045d1979582bc1d591ecef3f0e8b8ccdae8336dec7a1f2cc8f"),
            ["std/rx"] = ("library/std/rx.atto", "468bef841546327fc6772ec622e06f10d35c11428a8411a0a7e2614b4b99cfba"),
            ["std/flow"] = ("library/std/flow.atto", "6aa0456f69f2285c00f4e7d3ee72c1e5ea5f3a30334d30abc6aafcaac009ec72"),
            ["std/http"] = ("library/std/http.atto", "0a950fa32297169c49fc59c666c738cff202f1ac0f360947738682b948a25cae"),
            ["std/db/sqlite"] = ("library/std/db/sqlite.atto", "9dd8934d6b0366e7d49eec36d5677da7d998c602abe3c0ef6502c581b2b474ba"),
        }.ToFrozenDictionary(StringComparer.Ordinal);

    // It reads the process environment through a runtime operation that this compiler
    // does not have, and a program must not get that access by accident.
    private const string Unbound = "std/env";

    private static readonly Lazy<FrozenDictionary<string, (string File, string Sha256)>> Locked = new(ReadLock);

    /// <summary>
    /// The name of the library file for "core/num", or null. An alias gives the name of its file.
    /// </summary>
    internal static string? Find(string name, bool fromLibrary)
    {
        if (Native.ContainsKey(name))
            return fromLibrary && Locked.Value.ContainsKey(name) ? Hidden + name["std/".Length..] : name;
        name = Aliases.GetValueOrDefault(name, name);
        return name != Unbound && Locked.Value.ContainsKey(name) ? name : null;
    }

    /// <summary>
    /// The module that `import x from std.x;` stands for. Most library files have one module
    /// of their own name or none. std.task calls its module task_api, and a few others differ too.
    /// </summary>
    internal static string ModuleName(string unit, string selected)
    {
        string[] modules = [.. ModuleHeader().Matches(System.Text.Encoding.UTF8.GetString(Read(unit)))
            .Select(header => header.Groups[1].Value)];
        return modules.Length == 0 || modules.Contains(selected) ? selected : modules[0];
    }

    [System.Text.RegularExpressions.GeneratedRegex(@"^\s*(?:pub\s+)?define\s+(?:pub\s+)?module\s+([A-Za-z0-9_.]+)",
        System.Text.RegularExpressions.RegexOptions.Multiline)]
    private static partial System.Text.RegularExpressions.Regex ModuleHeader();

    /// <summary>The checked bytes of a file that <see cref="Find"/> returned.</summary>
    internal static byte[] Read(string name)
    {
        (string file, string sha256) = Native.TryGetValue(name, out var native) ? native
            : Locked.Value[name.StartsWith(Hidden, StringComparison.Ordinal) ? "std/" + name[Hidden.Length..] : name];
        byte[] bytes = Resource(FilePrefix + file);
        if (Convert.ToHexStringLower(SHA256.HashData(bytes)) != sha256)
            throw new FormatException("compiler-owned atto library module source digest mismatch");
        return bytes;
    }

    private static FrozenDictionary<string, (string, string)> ReadLock()
    {
        using JsonDocument document = JsonDocument.Parse(Resource(LockResource));
        return document.RootElement.GetProperty("units").EnumerateArray().ToFrozenDictionary(
            unit => unit.GetProperty("source").GetString()!["stdlib/".Length..^".atto".Length],
            unit => (unit.GetProperty("output").GetString()!, unit.GetProperty("output_sha256").GetString()!),
            StringComparer.Ordinal);
    }

    private static byte[] Resource(string name)
    {
        Assembly assembly = typeof(SharedLibraryUnits).Assembly;
        // A compiler built on Windows has backslashes in these names.
        string? found = Array.Find(assembly.GetManifestResourceNames(), known => known.Replace('\\', '/') == name);
        using Stream stream = (found is null ? null : assembly.GetManifestResourceStream(found))
            ?? throw new FormatException("compiler-owned library module source resource is missing: " + name);
        using var bytes = new MemoryStream();
        stream.CopyTo(bytes);
        return bytes.ToArray();
    }
}
