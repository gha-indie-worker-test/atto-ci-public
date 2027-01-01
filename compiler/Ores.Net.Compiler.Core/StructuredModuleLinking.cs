using System.Collections.ObjectModel;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Compiler;

// `import module a.b as x` binds x only; without an alias the declared name is bound.
// Name is the bound name. ExportedName is the declared name when an alias differs from it.
internal sealed record SourceImport(string Kind, string Name, string Specifier, int Offset,
    string? ExportedName = null, bool Package = false)
{
    internal string Binding => Name;

    /// <summary>The name stands for a file, whose public declarations follow it: `name.member`.</summary>
    internal bool Qualifies => Kind is "module" or "namespace";
}
internal sealed record StructuredLinkedUnit(StructuredProgram Program, string? ModuleName,
    IReadOnlyDictionary<string, StructuredFunction> Exports);
internal sealed record LinkedModuleContext(string UnitIdentity, bool Entry,
    IReadOnlyDictionary<string, StructuredFunction> Bindings,
    IReadOnlyDictionary<string, StructuredFunction> Methods, IReadOnlyList<string> MethodOrder,
    string? ExpectedPackageNamespace = null)
{
    internal bool AllowsHostedText => !UnitIdentity.StartsWith('@') &&
        UnitIdentity.EndsWith(".atto", StringComparison.Ordinal);

    internal string CanonicalName(string local) => "m_" +
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(UnitIdentity + "\0" + local)));
}

public sealed record SourceUnitIdentity(string Path, string Sha256, int Utf8Bytes);

internal sealed record ResolvedSourceImport(SourceImport Import, string TargetIdentity);
internal sealed record ResolvedSourceUnit(string Identity, string Source, bool Entry,
    string? ExpectedNamespace, IReadOnlyList<ResolvedSourceImport> Imports);
internal sealed record ResolvedSourceGraph(IReadOnlyList<ResolvedSourceUnit> Units,
    IReadOnlyList<SourceUnitIdentity> Witnesses, string GraphSha256);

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
    private const string MathSha256 = "43b5098ebd9e5ab9a9ec7fee47518852cbc4c50df7e15aee4cc39dc5ade35b8a";
    private const string HashSha256 = "8f1627965e1f1459d508efa041f8f9eb784419506bb8b31daf37d5bbcd22718c";
    private const string CellSha256 = "ad35ecf72ce0898cee0e406363281bd602c1fb788fb3c2fd579ee8f25420b1f4";

    // Layered core/alloc/std v1 units (atto-spec core-alloc-std-libraries-v1).
    // Canonical selector "<layer>/<unit>"; "atto.<layer>/" and ".atto" are
    // aliases. Only units this backend lowers today are registered; the rest
    // of the catalog fails closed with an explicit "not implemented" error.
    private static readonly IReadOnlyDictionary<string, (string Layer, string Resource, string Sha256)> V1Units =
        new Dictionary<string, (string, string, string)>(StringComparer.Ordinal)
        {
            ["core/num"] = ("core", "Atto.Lib.Core.Num", "b24ac2dc8edf162176d80ca9fea293afc1c991ef2652bc245c8b96380ee94c7c"),
            ["core/cmp"] = ("core", "Atto.Lib.Core.Cmp", "9ada8e44b82a199638ed8ed0d591e47a4f62b4a8cfba536de6ad7e3a326d0a8d"),
            ["core/mem"] = ("core", "Atto.Lib.Core.Mem", "68fc25df29f43c70ba10aead8d30969363ea5f0be2aaf1e98d07db0352c27a83"),
            ["core/perf_policy"] = ("core", "Atto.Lib.Core.PerfPolicy", "1cf878b640000b4668e18f24d0033cbd9321c896cf2edf493a5c0f9c5ff416ee"),
            ["core/tcp_policy"] = ("core", "Atto.Lib.Core.TcpPolicy", "bf20d1603dd6323a23ec911c5c7fa1ad25efee18f1126b7ab86ab5288a05cce0"),
            ["std/sync"] = ("std", "Atto.Lib.Std.Sync", "4a0450ec7c5d2293310dee7ef3f51695f0eaf022e9e94a74439b3c8fd9cd8bb8"),
            ["core/byte_budget"] = ("core", "Atto.Lib.Core.ByteBudget", "df8cfecf73c5db1271d1274f9ea18b7d796fee70fb3ebd0dbe79a156c33a5876"),
            ["core/borrow_ranges"] = ("core", "Atto.Lib.Core.BorrowRanges", "012d4cf9bcda5c7dc383d8a578116b808fb13a7af982d67a7f8348767c6eae44"),
            ["core/arena_limits"] = ("core", "Atto.Lib.Core.ArenaLimits", "c472fde2c33e6abcd43d62709e1825bb1a1bb22ff13a2669413cf28b3252df5c"),
            ["alloc/arena_lifecycle"] = ("alloc", "Atto.Lib.Alloc.ArenaLifecycle", "6524664ceecad25ff5d61569ef207950b413be4f7712f59dc5e666faf79ce804"),
            ["alloc/capacity_plan"] = ("alloc", "Atto.Lib.Alloc.CapacityPlan", "3864bcc57dbca72cc0c3a0031293452cc895ce1b15c994f1264c85014eb7f248"),
            ["std/stream_watermarks"] = ("std", "Atto.Lib.Std.StreamWatermarks", "19eb0c17bcba90c38da1aa68289294d4cac883bc7ebb0c35a433c3510a318ca5"),
            ["std/fs_text_policy"] = ("std", "Atto.Lib.Std.FsTextPolicy", "38b20ee2f06f4bfa785e17f62e67c41b3ed00f5595ce0fe779a5b55cc280175d"),
            ["core/utf8_width_v1"] = ("core", "Atto.Lib.Core.Utf8WidthV1", "eb6ec2e83eac3d07a798fb49e4e6c8dd09e2af104d1d9ea733d2ef17b67683bf"),
            ["core/budget_growth_v2"] = ("core", "Atto.Lib.Core.BudgetGrowthV2", "5d5d6baf82a03f6f46864f3bd461ed24a00b854d0f349606b817af7f3f86eba7"),
            // Exact atto-common-source 3b237f16 allocation String source.
            ["alloc/string"] = ("alloc", "Atto.Lib.Alloc.String", "dc3b21bf5d1e6feb30ef3a8c44f8d121f95d31889b2f75ff05da7e06b4856cf5"),
            ["core/html_text_width_v1"] = ("core", "Atto.Lib.Core.HtmlTextWidthV1", "5269bef3fc9214df54da131d68ca681ec1f531f0aeb4c4d0eb56d4d1ee5d0459"),
            // Exact atto-common-source 3b237f16 text-object JSON source.
            ["std/json_text_object"] = ("std", "Atto.Lib.Std.JsonTextObject", "516179782750b1966d66ec48f2fb07441a6537eb859a6c86dc24a3d060b3a731"),
            // Exact atto-common-source ded0f155 text-object JSON source.
            ["std/stream"] = ("std", "Atto.Lib.Std.NativeStream", "ff048925228490045d1979582bc1d591ecef3f0e8b8ccdae8336dec7a1f2cc8f"),
            ["std/rx"] = ("std", "Atto.Lib.Std.NativeRx", "468bef841546327fc6772ec622e06f10d35c11428a8411a0a7e2614b4b99cfba"),
            ["std/flow"] = ("std", "Atto.Lib.Std.NativeFlow", "6aa0456f69f2285c00f4e7d3ee72c1e5ea5f3a30334d30abc6aafcaac009ec72"),
            ["std/http"] = ("std", "Atto.Lib.Std.NativeHttp", "0a950fa32297169c49fc59c666c738cff202f1ac0f360947738682b948a25cae"),
            ["std/fs"] = ("std", "Atto.Lib.Std.NativeFs", "900fa1ad8244dd24a13208a0b0fcbd9e1f87aa86fd4d11af9fb0157748d01b70"),
            ["std/db/sqlite"] = ("std", "Atto.Lib.Std.NativeSqlite", "9dd8934d6b0366e7d49eec36d5677da7d998c602abe3c0ef6502c581b2b474ba"),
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
        bool valid = layer == "std" && unit == "db/sqlite" ||
            unit.Length is > 0 and <= 64 && unit[0] is >= 'a' and <= 'z' &&
            unit.All(c => c is >= 'a' and <= 'z' or >= '0' and <= '9' or '_');
        string key = layer + "/" + unit;
        if (key is "alloc/budget_growth_v2" or "std/html_text_width_v1") key = "core/" + unit;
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
        ResolvedSourceGraph graph = LoadGraph(entrypoint, sourceRoots, ownedNominal: false);
        var methods = new Dictionary<string, StructuredFunction>(StringComparer.Ordinal);
        var order = new List<string>();
        var parsed = new Dictionary<string, StructuredLinkedUnit>(StringComparer.Ordinal);
        StructuredProgram? rootProgram = null;
        foreach (var unit in graph.Units)
        {
            var bindings = new Dictionary<string, StructuredFunction>(StringComparer.Ordinal);
            var importedNames = new HashSet<string>(StringComparer.Ordinal);
            foreach (var resolved in unit.Imports)
            {
                SourceImport import = resolved.Import;
                if (!importedNames.Add(import.Name)) throw new FormatException($"Duplicate import binding '{import.Name}' in {unit.Identity}");
                string targetPath = resolved.TargetIdentity;
                var target = parsed[targetPath];
                if (import.Kind == "fnc")
                {
                    if (!target.Exports.TryGetValue(import.ExportedName ?? import.Name, out var declaration))
                        throw new FormatException($"Import '{import.Name}' does not name a public function in {targetPath}");
                    if (!bindings.TryAdd(import.Name, declaration)) throw new FormatException("Duplicate imported callable");
                }
                else
                {
                    // Legacy 'import module' requires identical exported module
                    // name. A canonical builtin 'import * as alias' may choose
                    // a local alias but can only target the authenticated pinned
                    // Core namespace identities resolved below.
                    if (import.Kind != "builtin_namespace" && target.ModuleName != (import.ExportedName ?? import.Name))
                        throw new FormatException($"Module import '{import.Name}' does not match declared module in {targetPath}");
                    if (import.Kind == "builtin_namespace" &&
                        targetPath is not (CoreMath or CoreHash or CoreCell))
                        throw new FormatException("Core namespace wildcard importer lost canonical builtin identity");
                    foreach (var exported in target.Exports)
                        if (!bindings.TryAdd(import.Binding + "." + exported.Key, exported.Value))
                            throw new FormatException("Duplicate qualified imported callable");
                }
            }
            StructuredLinkedUnit linked;
            try
            {
                linked = OresStructuredParser.ParseLinked(unit.Source,
                    new LinkedModuleContext(unit.Identity, unit.Entry,
                        bindings, methods, order, unit.ExpectedNamespace));
            }
            catch (FormatException failure)
            { throw new FormatException($"{unit.Identity}: {failure.Message}", failure); }
            parsed.Add(unit.Identity, linked);
            methods = new Dictionary<string, StructuredFunction>(linked.Program.Functions!, StringComparer.Ordinal);
            order = new List<string>(linked.Program.FunctionOrder!);
            if (unit.Entry) rootProgram = linked.Program;
        }
        return new SourceModuleCompilation(OresStructuredCfgLowering.LowerModule(rootProgram!),
            graph.Witnesses, graph.GraphSha256);
    }

    internal static ResolvedSourceGraph LoadGraph(string entrypoint, IReadOnlyList<string> sourceRoots,
        bool ownedNominal)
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
        string entryPath = Path.GetFullPath(entrypoint);
        int entryRoot = RootIndex(entryPath);
        if (entryRoot < 0) throw new FormatException("Source import escapes explicit source roots");
        DeclaredPathPackageGraph? packageGraph = DeclaredPathPackageGraph.Discover(entryPath, roots[entryRoot]);
        if (packageGraph is not null)
        {
            roots = roots.Concat(packageGraph.DependencyRoots).Distinct(comparer).ToArray();
        }
        var units = new Dictionary<string, Unit>(comparer);
        var states = new Dictionary<string, int>(comparer);
        var ordered = new List<Unit>();
        int totalBytes = 0;
        string entry = AdmitPath(entryPath);
        Visit(entry, 0);

        var witnesses = ordered.Select(unit => unit.Witness)
            .Concat(packageGraph?.ManifestWitnesses ?? Enumerable.Empty<SourceUnitIdentity>())
            .OrderBy(witness => witness.Path, StringComparer.Ordinal).ToArray();
        var graphText = string.Concat(witnesses.Select(witness => witness.Path + "\0" + witness.Sha256 + "\n"));
        var resolvedUnits = ordered.Select(unit => new ResolvedSourceUnit(unit.Identity, unit.Source,
            comparer.Equals(unit.PhysicalPath, entry), PackageNamespace(unit.PhysicalPath),
            Array.AsReadOnly(unit.Imports.Select(import =>
                new ResolvedSourceImport(import, units[Resolve(unit.PhysicalPath, import)].Identity)).ToArray())))
            .ToArray();
        return new ResolvedSourceGraph(Array.AsReadOnly(resolvedUnits),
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
                ownedNominal
                    ? OresStructuredParser.ReadNominalImportHeader(source, PackageNamespace(path), path is CoreMath or CoreHash or CoreCell)
                    : PackageNamespace(path) is { } expectedNamespace
                        ? OresStructuredParser.ReadPackageLinkedImports(source, expectedNamespace)
                        : OresStructuredParser.ReadLinkedImports(source, path is CoreMath or CoreHash or CoreCell));
            units.Add(path, unit);
            states.Add(path, 1);
            foreach (var import in unit.Imports) Visit(Resolve(path, import), depth + 1);
            states[path] = 2;
            ordered.Add(unit);
        }

        string? PackageNamespace(string path) => IsBundled(path) || comparer.Equals(path, entry)
            ? null : packageGraph?.NamespaceForPath(path);

        string Resolve(string importer, SourceImport import)
        {
            string specifier = import.Specifier;
            if (import.Package)
            {
                if (packageGraph is null || IsBundled(importer))
                    throw new FormatException("E_PACKAGE_UNDECLARED: no declared package dependency graph");
                return AdmitPath(packageGraph.ResolveExport(importer, specifier));
            }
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
            bool fromRoot = specifier.StartsWith('+');
            if (!(fromRoot || specifier.StartsWith("./", StringComparison.Ordinal) || specifier.StartsWith("../", StringComparison.Ordinal)) ||
                specifier.Length > 4096 || specifier.EndsWith('/') || specifier.Contains("//", StringComparison.Ordinal) ||
                specifier.Any(c => char.IsControl(c) || c is '\\' or ':'))
                throw new FormatException("Module imports require an explicit ./, ../ or project-root + source path");
            string path = fromRoot
                ? ProjectRootPath(importer, specifier)
                : Path.GetFullPath(Path.Combine(Path.GetDirectoryName(importer)!, specifier));
            if (Path.GetExtension(path).Length == 0)
            {
                // An unsuffixed canonical import selects only .atto. The
                // legacy importer retains its existing explicit ambiguity
                // and migration fallback policy.
                if (RootIndex(path) < 0)
                    throw new FormatException("Source import escapes explicit source roots");
                string canonical = path + ".atto";
                string legacy = path + ".ores";
                // A dangling symlink is still a source identity candidate;
                // File.Exists alone can silently ignore one and choose the
                // other suffix. Probe without following the candidate.
                if (Path.GetExtension(importer) == ".atto")
                    path = canonical;
                else
                {
                    bool hasCanonical = ProjectRootSourceResolver.MarkerExistsNoFollow(canonical);
                    bool hasLegacy = ProjectRootSourceResolver.MarkerExistsNoFollow(legacy);
                    if (hasCanonical && hasLegacy)
                        throw new FormatException("Ambiguous AttoLang source import: use an explicit .atto or .ores suffix");
                    path = hasCanonical ? canonical : legacy;
                }
            }
            packageGraph?.RequireSameOwner(importer, path);
            return AdmitPath(path);
        }

        // "+src/x" is canonical; "+/src/x" is the older spelling of the same path.
        string ProjectRootPath(string importer, string specifier)
        {
            string suffix = specifier[(specifier.StartsWith("+/", StringComparison.Ordinal) ? 2 : 1)..];
            if (suffix.Split('/').Any(part => part is "" or "." or ".."))
                throw new FormatException("Project-root import has an empty, dot or parent component");
            if (packageGraph?.Owner(importer) is { } declaredPackage)
                return Path.GetFullPath(Path.Combine(declaredPackage.Directory, suffix));
            string root = roots[RootIndex(importer)];
            string[] manifests = new[] { ".atto.pkg.toml", ".ores.pkg.toml" }
                .Select(name => Path.Combine(root, name))
                .Where(ProjectRootSourceResolver.MarkerExistsNoFollow).ToArray();
            if (manifests.Length != 1)
                throw new FormatException("Project-root imports require exactly one package manifest in the source root");
            RejectReparse(manifests[0]);
            if (new FileInfo(manifests[0]).Length > 65_536)
                throw new FormatException("project manifest exceeds 64 KiB");
            // A relocated root is not implemented here. Refuse it instead of
            // resolving the import against the wrong folder.
            if (File.ReadLines(manifests[0]).Any(line =>
                    line.TrimStart().TrimStart('[').TrimStart().TrimStart('"', '\'')
                        .StartsWith("project", StringComparison.Ordinal)))
                throw new FormatException("[project] settings are not supported for project-root imports");
            return Path.GetFullPath(Path.Combine(root, suffix));
        }

        string AdmitPath(string path)
        {
            packageGraph?.AdmitSource(path);
            string extension = Path.GetExtension(path);
            if ((extension != ".atto" && extension != ".ores") || !File.Exists(path))
                throw new FormatException("Source import is missing or not .atto/.ores");
            int owner = RootIndex(path);
            if (owner < 0) throw new FormatException("Source import escapes explicit source roots");
            string cursor = roots[owner];
            foreach (string component in Path.GetRelativePath(cursor, path).Split(Path.DirectorySeparatorChar))
            {
                ProjectRootSourceResolver.RequireExactSpelling(cursor, component);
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
            if (packageGraph?.Owner(path) is { } package)
                return packageGraph.Identity(path, package);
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
