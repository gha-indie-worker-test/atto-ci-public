using System.Collections.ObjectModel;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Compiler;

internal sealed record SourceImport(string Kind, string Name, string Specifier, int Offset);
internal sealed record StructuredLinkedUnit(StructuredProgram Program, string? ModuleName,
    IReadOnlyDictionary<string, StructuredFunction> Exports);
internal sealed record LinkedModuleContext(string UnitIdentity, bool Entry,
    IReadOnlyDictionary<string, StructuredFunction> Bindings,
    IReadOnlyDictionary<string, StructuredFunction> Methods, IReadOnlyList<string> MethodOrder)
{
    internal bool AllowsHostedText => !UnitIdentity.StartsWith('@') &&
        UnitIdentity.EndsWith(".atto", StringComparison.Ordinal);

    internal string CanonicalName(string local) => "m_" +
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(UnitIdentity + "\0" + local)));
}

public sealed record SourceUnitIdentity(string Path, string Sha256, int Utf8Bytes);

/// <summary>Verified static CIL module and identities of the exact admitted bytes.</summary>
public sealed class SourceModuleCompilation
{
    internal SourceModuleCompilation(VerifiedCfgModule module, IReadOnlyList<SourceUnitIdentity> sources,
        string graphSha256)
    { Module = module; Sources = sources; GraphSha256 = graphSha256; }
    public VerifiedCfgModule Module { get; }
    public IReadOnlyList<SourceUnitIdentity> Sources { get; }
    public string GraphSha256 { get; }
}

/// <summary>
/// Build-time local module graph and typed AST linker. Files are parsed in
/// their original scopes; no Oreslang source concatenation or rewriting occurs.
/// Local .atto units support checked int/bool and immutable hosted text.
/// </summary>
public static class OresSourceModuleCompiler
{
    private const int MaxUnits = 64, MaxDepth = 32, MaxFileBytes = 1_048_576;
    private const int MaxGraphBytes = 8 * MaxFileBytes;
    private static readonly UTF8Encoding Utf8 = new(false, true);
    // Compiler-owned authority, never a path under --root or ORESLANG_PATH.
    private const string CoreIdentity = "@atto.core/identity.atto";
    private const string CoreNumeric = "@atto.core/numeric.atto";
    private const string CoreMath = "@atto.core/math.atto";
    private const string CoreHash = "@atto.core/hash.atto";
    private const string CoreCell = "@atto.core/cell.atto";
    private const string CoreResourceName = "Atto.Core.Identity";
    private const string NumericResourceName = "Atto.Core.Numeric";
    private const string MathResourceName = "Atto.Core.Math";
    private const string HashResourceName = "Atto.Core.Hash";
    private const string CellResourceName = "Atto.Core.Cell";
    private const string IdentitySha256 = "d381ecd95c7df1b4efc1a2fb7bb7cd87e050f0a88f72690070feb465930a915a";
    private const string NumericSha256 = "3d1d7b77068dd02b3d60b30b72f29a4537a933134ca79e1e81df096dc56f5f33";
    private const string CoreSlice = "@atto.core/slice.atto";
    private const string SliceResourceName = "Atto.Core.Slice";
    private const string SliceSha256 = "89fef2a3b11542deac9460b129553d5ee7f0d2b74b7f09d69777ed36a14cdaf5";
    private const string CoreIter = "@atto.core/iter.atto";
    private const string IterResourceName = "Atto.Core.Iter";
    private const string IterSha256 = "366d4c5ab75a08290e2063080749e24ad347fdbd0b9dd73b7765f2e50aca02a6";
    private const string MathSha256 = "d4363bc341067dc2830b7d3477f435afb0c3c61a08240f785fb8660dec0f5945";
    private const string HashSha256 = "de35f6da5d9b8793f23212150c1280c280fffd0ec0cee01758a6d455b9f880d1";
    private const string CellSha256 = "ad876ea26e04754e1a62cc85245860876dc8ed512645e30d5150a144e6b96ce3";

    // Layered core/alloc/std v1 units (atto-spec core-alloc-std-libraries-v1).
    // Canonical selector "<layer>/<unit>"; "atto.<layer>/" and ".atto" are
    // aliases. Only units this backend lowers today are registered; the rest
    // of the catalog fails closed with an explicit "not implemented" error.
    private static readonly IReadOnlyDictionary<string, (string Layer, string Resource, string Sha256)> V1Units =
        new Dictionary<string, (string, string, string)>(StringComparer.Ordinal)
        {
            ["core/num"] = ("core", "Atto.Lib.Core.Num", "42b0adc66e34c44918538e71b3b6de935ee2c48e0b047ac443191db35614e1e3"),
            ["core/cmp"] = ("core", "Atto.Lib.Core.Cmp", "798cc7fd12f6e679ed4c7bf6876c8685bd8c59f0168c06d8fdb0883a3b05dafe"),
            ["core/mem"] = ("core", "Atto.Lib.Core.Mem", "8450235b9d7194f44910423738dfb395ab15753860e78bb7abee36d51b094fe4"),
            ["core/byte_budget"] = ("core", "Atto.Lib.Core.ByteBudget", "862f0393fab9df148f376cc84ed27e10cf68082a8899e2ba67e600d561e3b31a"),
            ["alloc/capacity_plan"] = ("alloc", "Atto.Lib.Alloc.CapacityPlan", "1091afb10d0438ff19cbdde38c1a643543f45fe6dec275819063a12f09a2e428"),
            ["std/stream_watermarks"] = ("std", "Atto.Lib.Std.StreamWatermarks", "e68572c4e9af518416894bcdae6cad20bed7f9d464793f84be795e8901f60eae"),
            ["core/utf8_width_v1"] = ("core", "Atto.Lib.Core.Utf8WidthV1", "77e2b3fc4dc2ef41b261d63dddc92a8ebb8c309f8faca691d6dc78e26deabdbd"),
            ["alloc/budget_growth_v2"] = ("alloc", "Atto.Lib.Alloc.BudgetGrowthV2", "bfcdc8e8a3facab39f4812f9806095c6b468ee21f5ef759e7abf6418c9ef86cc"),
            ["std/html_text_width_v1"] = ("std", "Atto.Lib.Std.HtmlTextWidthV1", "86c8419a6d9c9f96fb2939acb8a7e5a92adf0cc1ed59b31d082384778cab34e0"),
        };
    private static readonly HashSet<string> V1Catalog = new(StringComparer.Ordinal)
    {
        "core/num", "core/cmp", "core/option", "core/result", "core/mem",
        "alloc/arena", "alloc/vec", "std/io", "std/path",
    };

    private static bool IsBundled(string path) => path.StartsWith("@atto.", StringComparison.Ordinal);

    private static int LayerRank(string layer) => layer switch { "core" => 0, "alloc" => 1, _ => 2 };

    private static string LayerOfIdentity(string identity) =>
        identity.StartsWith("@atto.alloc/", StringComparison.Ordinal) ? "alloc"
        : identity.StartsWith("@atto.std/", StringComparison.Ordinal) ? "std" : "core";

    /// <summary>Resolve a layered selector to a bundled identity, or null when not layered.</summary>
    internal static string? ResolveLayered(string specifier)
    {
        string[] v1Roots = { "core/", "alloc/", "atto.core/", "atto.alloc/", "atto.std/", "std/" };
        string? root = v1Roots.FirstOrDefault(r => specifier.StartsWith(r, StringComparison.Ordinal));
        if (root is null) return null;
        string layer = root.Replace("atto.", "", StringComparison.Ordinal).TrimEnd('/');
        string unit = specifier[root.Length..];
        if (unit.EndsWith(".atto", StringComparison.Ordinal)) unit = unit[..^5];
        bool valid = unit.Length is > 0 and <= 64 && unit[0] is >= 'a' and <= 'z' &&
            unit.All(c => c is >= 'a' and <= 'z' or >= '0' and <= '9' or '_');
        string key = layer + "/" + unit;
        if (valid && V1Units.ContainsKey(key)) return "@atto." + key + ".atto";
        // Hosted std keeps its historical diagnostic phrase on every root.
        string legacy = layer == "std" ? " (unsupported compiler-owned AttoLang library namespace)" : "";
        if (valid && V1Catalog.Contains(key))
            throw new FormatException($"compiler-owned atto.{layer} module '{specifier}' is not implemented by the .NET backend yet{legacy}");
        throw new FormatException($"unknown compiler-owned atto.{layer} module '{specifier}'{legacy}");
    }

    private sealed record Unit(string PhysicalPath, string Identity, string Source,
        SourceUnitIdentity Witness, IReadOnlyList<SourceImport> Imports);

    public static SourceModuleCompilation Compile(string entrypoint, IReadOnlyList<string> sourceRoots)
    {
        ArgumentNullException.ThrowIfNull(entrypoint);
        ArgumentNullException.ThrowIfNull(sourceRoots);
        if (sourceRoots.Count is < 1 or > 16) throw new FormatException("Explicit source roots required (maximum 16)");
        var comparer = OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        var roots = sourceRoots.Select(root => Path.TrimEndingDirectorySeparator(Path.GetFullPath(root))).ToArray();
        if (roots.Distinct(comparer).Count() != roots.Length) throw new FormatException("Duplicate source root");
        foreach (string root in roots)
        {
            if (!Directory.Exists(root)) throw new FormatException("Source root does not exist");
            RejectReparse(root);
        }
        var units = new Dictionary<string, Unit>(comparer);
        var states = new Dictionary<string, int>(comparer);
        var ordered = new List<Unit>();
        int totalBytes = 0;
        string entry = AdmitPath(Path.GetFullPath(entrypoint));
        Visit(entry, 0);

        var methods = new Dictionary<string, StructuredFunction>(StringComparer.Ordinal);
        var order = new List<string>();
        var parsed = new Dictionary<string, StructuredLinkedUnit>(comparer);
        StructuredProgram? rootProgram = null;
        foreach (var unit in ordered)
        {
            var bindings = new Dictionary<string, StructuredFunction>(StringComparer.Ordinal);
            var importedNames = new HashSet<string>(StringComparer.Ordinal);
            foreach (var import in unit.Imports)
            {
                if (!importedNames.Add(import.Name)) throw new FormatException($"Duplicate import binding '{import.Name}' in {unit.Identity}");
                string targetPath = Resolve(unit.PhysicalPath, import.Specifier);
                var target = parsed[targetPath];
                if (import.Kind == "fnc")
                {
                    if (!target.Exports.TryGetValue(import.Name, out var declaration))
                        throw new FormatException($"Import '{import.Name}' does not name a public function in {units[targetPath].Identity}");
                    if (!bindings.TryAdd(import.Name, declaration)) throw new FormatException("Duplicate imported callable");
                }
                else
                {
                    // Legacy 'import module' requires identical exported module
                    // name. A canonical builtin 'import * as alias' may choose
                    // a local alias but can only target the authenticated pinned
                    // Core namespace identities resolved below.
                    if (import.Kind != "builtin_namespace" && target.ModuleName != import.Name)
                        throw new FormatException($"Module import '{import.Name}' does not match declared module in {units[targetPath].Identity}");
                    if (import.Kind == "builtin_namespace" &&
                        targetPath is not (CoreMath or CoreHash or CoreCell))
                        throw new FormatException("Core namespace wildcard importer lost canonical builtin identity");
                    foreach (var exported in target.Exports)
                        if (!bindings.TryAdd(import.Name + "." + exported.Key, exported.Value))
                            throw new FormatException("Duplicate qualified imported callable");
                }
            }
            StructuredLinkedUnit linked;
            try
            {
                linked = OresStructuredParser.ParseLinked(unit.Source,
                    new LinkedModuleContext(unit.Identity, comparer.Equals(unit.PhysicalPath, entry),
                        bindings, methods, order));
            }
            catch (FormatException failure)
            { throw new FormatException($"{unit.Identity}: {failure.Message}", failure); }
            parsed.Add(unit.PhysicalPath, linked);
            methods = new Dictionary<string, StructuredFunction>(linked.Program.Functions!, StringComparer.Ordinal);
            order = new List<string>(linked.Program.FunctionOrder!);
            if (comparer.Equals(unit.PhysicalPath, entry)) rootProgram = linked.Program;
        }
        var witnesses = ordered.Select(u => u.Witness).OrderBy(w => w.Path, StringComparer.Ordinal).ToArray();
        var graphText = string.Concat(witnesses.Select(w => w.Path + "\0" + w.Sha256 + "\n"));
        return new SourceModuleCompilation(OresStructuredCfgLowering.LowerModule(rootProgram!),
            Array.AsReadOnly(witnesses), Convert.ToHexStringLower(SHA256.HashData(Utf8.GetBytes(graphText))));

        void Visit(string path, int depth)
        {
            if (depth > MaxDepth) throw new FormatException("Source graph depth exceeds 32");
            if (states.TryGetValue(path, out int state))
            {
                if (state == 1) throw new FormatException("Cyclic typed module linking requires recursive ABI lowering");
                return;
            }
            if (units.Count >= MaxUnits) throw new FormatException("Source graph exceeds 64 units");
            byte[] bytes = path is CoreIdentity or CoreNumeric or CoreMath or CoreHash or CoreCell or CoreSlice or CoreIter
                ? ReadBundledCore(path)
                : IsBundled(path) ? ReadBundledLibrary(path) : ReadBounded(path);
            totalBytes = checked(totalBytes + bytes.Length);
            if (totalBytes > MaxGraphBytes) throw new FormatException("Source graph exceeds 8 MiB");
            string source;
            try { source = Utf8.GetString(bytes); }
            catch (DecoderFallbackException failure) { throw new FormatException("Source is not strict UTF-8", failure); }
            if (source.Contains('\0') || source.StartsWith('\uFEFF')) throw new FormatException("Source NUL/BOM is not admitted");
            string identity = path is CoreIdentity or CoreNumeric or CoreMath or CoreHash or CoreCell or CoreSlice or CoreIter || IsBundled(path)
                ? path
                : Identity(path);
            var unit = new Unit(path, identity, source,
                new SourceUnitIdentity(identity, Convert.ToHexStringLower(SHA256.HashData(bytes)), bytes.Length),
                OresStructuredParser.ReadLinkedImports(source,
                    path is CoreMath or CoreHash or CoreCell));
            units.Add(path, unit);
            states.Add(path, 1);
            foreach (var import in unit.Imports) Visit(Resolve(path, import.Specifier), depth + 1);
            states[path] = 2;
            ordered.Add(unit);
        }

        string Resolve(string importer, string specifier)
        {
            if (specifier is "atto.core/identity" or "atto.core/identity.atto" or
                "atto.core/identity.ores" or "ores.core/identity" or
                "ores.core/identity.atto" or "ores.core/identity.ores")
                return CoreIdentity;
            if (specifier is "atto.core/numeric" or "atto.core/numeric.atto" or
                "atto.core/numeric.ores" or "ores.core/numeric" or
                "ores.core/numeric.atto" or "ores.core/numeric.ores")
                return CoreNumeric;
            if (specifier is "atto.core/slice" or "atto.core/slice.atto" or "core/slice" or "core/slice.atto") return CoreSlice;
            if (specifier is "atto.core/iter" or "atto.core/iter.atto" or "core/iter" or "core/iter.atto") return CoreIter;
            // SHA-pinned core units (atto.core/<unit> or core/<unit>; never ores.* or dotted).
            if (specifier is "atto.core/math" or "atto.core/math.atto" or "core/math" or "core/math.atto") return CoreMath;
            if (specifier is "atto.core/hash" or "atto.core/hash.atto" or "core/hash" or "core/hash.atto") return CoreHash;
            if (specifier is "atto.core/cell" or "atto.core/cell.atto" or "core/cell" or "core/cell.atto") return CoreCell;
            if (ResolveLayered(specifier) is string layered)
            {
                if (IsBundled(importer) && LayerRank(LayerOfIdentity(layered)) > LayerRank(LayerOfIdentity(importer)))
                    throw new FormatException($"compiler-owned atto.{LayerOfIdentity(importer)} modules may not depend on atto.{LayerOfIdentity(layered)}/*");
                return layered;
            }
            if (specifier is "atto.core" or "ores.core" ||
                specifier.StartsWith("atto.core/", StringComparison.Ordinal) ||
                specifier.StartsWith("ores.core/", StringComparison.Ordinal))
                throw new FormatException("unknown compiler-owned atto.core module");
            if (specifier is "atto.alloc" or "atto.std" or "atto.runtime.actor" or "ores.std" or "std" ||
                specifier.StartsWith("atto.alloc/", StringComparison.Ordinal) ||
                specifier.StartsWith("atto.std/", StringComparison.Ordinal) ||
                specifier.StartsWith("atto.runtime.actor/", StringComparison.Ordinal) ||
                specifier.StartsWith("ores.std/", StringComparison.Ordinal) ||
                specifier.StartsWith("std/", StringComparison.Ordinal))
                throw new FormatException("unsupported compiler-owned AttoLang library namespace");
            if (importer is CoreIdentity or CoreNumeric or CoreMath or CoreHash or CoreCell or CoreSlice or CoreIter || IsBundled(importer))
                throw new FormatException("compiler-owned Core module cannot import ambient source files");
            if (!(specifier.StartsWith("./", StringComparison.Ordinal) || specifier.StartsWith("../", StringComparison.Ordinal)) ||
                specifier.Length > 4096 || specifier.EndsWith('/') || specifier.Contains("//", StringComparison.Ordinal) ||
                specifier.Any(c => char.IsControl(c) || c is '\\' or ':'))
                throw new FormatException("Module imports require explicit local ./ or ../ source paths");
            string path = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(importer)!, specifier));
            if (Path.GetExtension(path).Length == 0)
            {
                // .atto is canonical, .ores is legacy-compatible. Do not let
                // directory contents silently choose between two existing
                // files of the same logical import name.
                if (RootIndex(path) < 0)
                    throw new FormatException("Source import escapes explicit source roots");
                string canonical = path + ".atto";
                string legacy = path + ".ores";
                // A dangling symlink is still a source identity candidate;
                // File.Exists alone can silently ignore one and choose the
                // other suffix. Probe without following the candidate.
                bool hasCanonical = ProjectRootSourceResolver.MarkerExistsNoFollow(canonical);
                bool hasLegacy = ProjectRootSourceResolver.MarkerExistsNoFollow(legacy);
                if (hasCanonical && hasLegacy)
                    throw new FormatException("Ambiguous AttoLang source import: use an explicit .atto or .ores suffix");
                path = hasCanonical ? canonical : legacy;
            }
            return AdmitPath(path);
        }

        string AdmitPath(string path)
        {
            string extension = Path.GetExtension(path);
            if ((extension != ".atto" && extension != ".ores") || !File.Exists(path))
                throw new FormatException("Source import is missing or not .atto/.ores");
            int owner = RootIndex(path);
            if (owner < 0) throw new FormatException("Source import escapes explicit source roots");
            string cursor = roots[owner];
            foreach (string component in Path.GetRelativePath(cursor, path).Split(Path.DirectorySeparatorChar))
            {
                cursor = Path.Combine(cursor, component);
                RejectReparse(cursor);
                if (Directory.Exists(cursor) &&
                    (ProjectRootSourceResolver.MarkerExistsNoFollow(Path.Combine(cursor, ".atto.pkg.toml")) ||
                     ProjectRootSourceResolver.MarkerExistsNoFollow(Path.Combine(cursor, ".ores.pkg.toml")) ||
                     ProjectRootSourceResolver.MarkerExistsNoFollow(Path.Combine(cursor, ".oreslangc.cfg.toml"))))
                    throw new FormatException("Nested package requires an explicit dependency source root");
            }
            return path;
        }

        int RootIndex(string path)
        {
            int selected = -1;
            for (int i = 0; i < roots.Length; i++)
            {
                string relative = Path.GetRelativePath(roots[i], path);
                if (relative == "." || relative == ".." || Path.IsPathRooted(relative) ||
                    relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal)) continue;
                if (selected < 0 || roots[i].Length > roots[selected].Length) selected = i;
            }
            return selected;
        }

        string Identity(string path)
        {
            int owner = RootIndex(path);
            return owner.ToString(System.Globalization.CultureInfo.InvariantCulture) + "/" +
                Path.GetRelativePath(roots[owner], path).Replace('\\', '/');
        }
    }

    // Read the exact compiler-embedded canonical source, not a file resolved
    // from the current project, a user-controlled root, or the environment.
    private static byte[] ReadBundledCore(string unit)
    {
        string name = unit switch
        {
            CoreIdentity => CoreResourceName,
            CoreNumeric => NumericResourceName,
            CoreMath => MathResourceName,
            CoreHash => HashResourceName,
            CoreCell => CellResourceName,
            CoreSlice => SliceResourceName,
            CoreIter => IterResourceName,
            _ => throw new FormatException("unknown compiler-owned Core resource")
        };
        using var stream = typeof(OresSourceModuleCompiler).Assembly
            .GetManifestResourceStream(name);
        if (stream is null)
            throw new FormatException("compiler-owned atto.core module source resource is missing");
        var data = new byte[MaxFileBytes + 1];
        int count = 0;
        while (count < data.Length)
        {
            int n = stream.Read(data, count, data.Length - count);
            if (n == 0) break;
            count += n;
        }
        if (count > MaxFileBytes)
            throw new FormatException("compiler-owned Core resource exceeds 1 MiB");
        byte[] bytes = data.AsSpan(0, count).ToArray();
        // Pin the embedded bytes before parsing: a drifted source tree must
        // fail the build-time import, never silently change the Core module.
        // numeric.atto is the same blob as main's library/ores.core/numeric.ores.
        string expected = unit switch
        {
            CoreIdentity => IdentitySha256,
            CoreNumeric => NumericSha256,
            CoreMath => MathSha256,
            CoreHash => HashSha256,
            CoreCell => CellSha256,
            CoreSlice => SliceSha256,
            CoreIter => IterSha256,
            _ => throw new FormatException("unknown compiler-owned Core resource")
        };
        if (!string.Equals(Convert.ToHexStringLower(SHA256.HashData(bytes)), expected, StringComparison.Ordinal))
            throw new FormatException("compiler-owned atto.core module source digest mismatch");
        return bytes;
    }

    // Layered v1 units are compiler-embedded resources; never project files.
    private static byte[] ReadBundledLibrary(string identity)
    {
        string key = identity["@atto.".Length..^".atto".Length];
        if (!V1Units.TryGetValue(key, out var entry))
            throw new FormatException("unknown compiler-owned library resource");
        using var stream = typeof(OresSourceModuleCompiler).Assembly.GetManifestResourceStream(entry.Resource)
            ?? throw new FormatException("compiler-owned library module source resource is missing");
        var data = new byte[MaxFileBytes + 1];
        int count = 0;
        while (count < data.Length)
        {
            int n = stream.Read(data, count, data.Length - count);
            if (n == 0) break;
            count += n;
        }
        if (count > MaxFileBytes)
            throw new FormatException("compiler-owned library resource exceeds 1 MiB");
        byte[] bytes = data.AsSpan(0, count).ToArray();
        if (!string.Equals(Convert.ToHexStringLower(SHA256.HashData(bytes)), entry.Sha256, StringComparison.Ordinal))
            throw new FormatException("compiler-owned atto library module source digest mismatch");
        return bytes;
    }

    private static void RejectReparse(string path)
    {
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new FormatException("Symlink/reparse source paths are not admitted");
    }

    private static byte[] ReadBounded(string path)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
        byte[] bytes = new byte[MaxFileBytes + 1];
        int count = 0;
        while (count < bytes.Length)
        {
            int read = stream.Read(bytes, count, bytes.Length - count);
            if (read == 0) break;
            count += read;
        }
        if (count > MaxFileBytes) throw new FormatException("Source exceeds 1 MiB UTF-8 parser limit");
        return bytes.AsSpan(0, count).ToArray();
    }
}
