using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Compiler;

/// <summary>Bounded declared-path package graph for structured source linking.
/// This profile accepts ordinary TOML tables with quoted string values and
/// inline path dependencies. Registry locks and other source authorities must
/// be admitted separately before they can grant file access.</summary>
internal sealed class DeclaredPathPackageGraph
{
    private const int MaxManifestBytes = 65_536, MaxPackages = 128;
    private static readonly UTF8Encoding Utf8 = new(false, true);
    internal sealed record Package(string Directory, string Name,
        Dictionary<string, string> Dependencies, Dictionary<string, string> Namespaces,
        Dictionary<string, string> Exports, string[] SourceRoots, SourceUnitIdentity Witness);

    private readonly Dictionary<string, Package> packages = new(StringComparer.Ordinal);
    private readonly StringComparer pathComparer = OperatingSystem.IsWindows()
        ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;

    private DeclaredPathPackageGraph(Package root)
    {
        Visit(root, []);
        Root = root;
    }

    private readonly List<string> cycles = [];
    /// <summary>Every package by the folder it was read from, so that no manifest is read for each dependency on it.</summary>
    private readonly Dictionary<string, Package> read = new(StringComparer.Ordinal);

    internal Package Root { get; }
    /// <summary>One line for each dependency that leads back to a package above
    /// it. Such packages compile, but the registry refuses them.</summary>
    internal IReadOnlyList<string> Warnings => cycles.Select(way => "warning: W_PACKAGE_CYCLE: " + way +
        "; packages that depend on each other cannot be published").ToArray();
    internal IEnumerable<string> DependencyRoots => packages.Values
        .Where(package => package != Root).OrderBy(package => package.Name, StringComparer.Ordinal)
        .Select(package => package.Directory);
    internal IEnumerable<SourceUnitIdentity> ManifestWitnesses => packages.Values.Select(package => package.Witness);

    internal static DeclaredPathPackageGraph? Discover(string entry, string boundary)
    {
        string? directory = Path.GetDirectoryName(entry);
        while (directory is not null)
        {
            string manifest = Path.Combine(directory, ".atto.pkg.toml");
            if (ProjectRootSourceResolver.MarkerExistsNoFollow(manifest))
            {
                if (ProjectRootSourceResolver.MarkerExistsNoFollow(Path.Combine(directory, ".ores.pkg.toml")))
                    throw new FormatException("ambiguous package manifests: canonical and legacy markers coexist");
                byte[] bytes = ReadManifest(manifest);
                string text = Utf8.GetString(bytes);
                if (!text.Contains("[package]", StringComparison.Ordinal) &&
                    !text.Contains("[dependencies]", StringComparison.Ordinal)) return null;
                var sections = ReadTables(text);
                if (!sections.TryGetValue("package", out var package) ||
                    !package.TryGetValue("name", out var rawName) || !Quoted(rawName).StartsWith('@'))
                {
                    if (sections.ContainsKey("dependencies"))
                        throw new FormatException("E_PACKAGE_MANIFEST: declared path dependencies require a scoped package");
                    return null;
                }
                return new DeclaredPathPackageGraph(ParsePackage(directory, bytes, sections));
            }
            if (ProjectRootSourceResolver.MarkerExistsNoFollow(Path.Combine(directory, ".ores.pkg.toml")) ||
                ProjectRootSourceResolver.MarkerExistsNoFollow(Path.Combine(directory, ".oreslangc.cfg.toml")))
                return null;
            if (string.Equals(directory, boundary, OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal))
                return null;
            directory = Path.GetDirectoryName(directory);
        }
        return null;
    }

    /// <summary><paramref name="active"/> holds the packages that the walk is in, from the root down.</summary>
    private void Visit(Package package, List<string> active)
    {
        if (packages.TryGetValue(package.Name, out var existing))
        {
            if (!pathComparer.Equals(existing.Directory, package.Directory))
                throw new FormatException("E_PACKAGE_DUPLICATE: package name resolves to multiple roots");
            int from = active.IndexOf(package.Name);
            if (from >= 0 && from == active.Count - 1)
                throw new FormatException($"E_PACKAGE_CYCLE: '{package.Name}' depends on itself");
            if (from >= 0) cycles.Add(string.Join(" -> ", active.Skip(from).Append(package.Name)));
            return;
        }
        if (packages.Count >= MaxPackages)
            throw new FormatException("E_PACKAGE_LIMIT: too many declared packages");
        packages.Add(package.Name, package);
        active.Add(package.Name);
        foreach (var dependency in package.Dependencies.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            string directory = ResolveDirectory(package.Directory, dependency.Value);
            if (!read.TryGetValue(directory, out Package? target))
            {
                byte[] bytes = ReadManifest(Path.Combine(directory, ".atto.pkg.toml"));
                target = ParsePackage(directory, bytes, ReadTables(Utf8.GetString(bytes)));
                read.Add(directory, target);
            }
            if (target.Name != dependency.Key)
                throw new FormatException("E_PACKAGE_NAME: dependency identity differs from declared package name");
            Visit(target, active);
        }
        active.RemoveAt(active.Count - 1);
    }

    internal Package? Owner(string source) => packages.Values
        .Where(package => IsDescendant(package.Directory, source))
        .OrderByDescending(package => package.Directory.Length).FirstOrDefault();

    internal string? NamespaceForPath(string source)
    {
        Package? owner = Owner(source);
        if (owner is null) return null;
        foreach (var entry in owner.Namespaces)
            if (pathComparer.Equals(Path.Combine(owner.Directory, entry.Value), source))
                return entry.Key;
        return null;
    }

    internal string Identity(string source, Package package) => "pkg/" + package.Name + "/" +
        Path.GetRelativePath(package.Directory, source).Replace('\\', '/');

    internal void RequireSameOwner(string importer, string target)
    {
        if (!ReferenceEquals(Owner(importer), Owner(target)))
            throw new FormatException("E_PACKAGE_UNDECLARED: relative source import crosses package boundary");
    }

    internal void AdmitSource(string source)
    {
        Package? owner = Owner(source);
        if (owner is null || !owner.SourceRoots.Any(root => IsDescendant(root, source)))
            throw new FormatException("E_PACKAGE_SOURCE_ROOT: source is outside declared roots");
    }

    internal string ResolveExport(string importer, string selector)
    {
        int slash = selector.IndexOf('/');
        if (slash <= 0)
            throw new FormatException("E_PACKAGE_NAMESPACE: module import requires exported subpath");
        string name = selector[..slash], subpath = selector[(slash + 1)..];
        Package? owner = Owner(importer);
        if (owner is null || !ScopedName(name) || !owner.Dependencies.ContainsKey(name))
            throw new FormatException("E_PACKAGE_UNDECLARED: package dependency is not declared");
        RequireRelative(subpath);
        Package target = packages[name];
        if (!target.Exports.TryGetValue(subpath, out string? nameSpace))
            throw new FormatException("E_PACKAGE_NAMESPACE: package subpath is not exported");
        string source = Path.Combine(target.Directory, target.Namespaces[nameSpace]);
        AdmitSource(source);
        return source;
    }

    private static Package ParsePackage(string directory, byte[] bytes,
        Dictionary<string, Dictionary<string, string>> sections)
    {
        if (!sections.TryGetValue("package", out var package) || !package.TryGetValue("name", out var rawName) ||
            !package.TryGetValue("version", out var rawVersion))
            throw new FormatException("E_PACKAGE_MANIFEST: scoped package identity and version are required");
        string name = Quoted(rawName), version = Quoted(rawVersion);
        if (!ScopedName(name) || !ExactVersion(version) || package.Count != 2)
            throw new FormatException("E_PACKAGE_MANIFEST: invalid package name or version");
        if (sections.Keys.Any(key => key is not ("" or "package" or "project" or "source" or "entrypoints" or "dependencies" or "namespaces" or "exports")))
            throw new FormatException("E_PACKAGE_MANIFEST: unsupported manifest table");
        var dependencies = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var dependency in Table("dependencies"))
        {
            if (!ScopedName(dependency.Key)) throw new FormatException("E_PACKAGE_MANIFEST: invalid dependency name");
            string raw = dependency.Value;
            if (!raw.StartsWith('{') || !raw.EndsWith('}'))
                throw new FormatException("E_PACKAGE_VERSION_UNSUPPORTED: only explicit path dependencies are implemented");
            var pair = SplitAssignment(raw[1..^1]);
            if (pair.Key != "path") throw new FormatException("E_PACKAGE_MANIFEST: expected inline path dependency");
            string path = Quoted(pair.Value);
            _ = ResolveDirectory(directory, path);
            dependencies.Add(dependency.Key, path);
        }
        var namespaces = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var entry in Table("namespaces"))
        {
            if (!entry.Key.Split('.').All(Identifier)) throw new FormatException("E_PACKAGE_NAMESPACE: invalid namespace name");
            string path = Quoted(entry.Value);
            if (path.EndsWith('/')) path += "namespace.atto";
            RequireRelative(path);
            if (!path.EndsWith(".atto", StringComparison.Ordinal) || namespaces.ContainsValue(path))
                throw new FormatException("E_PACKAGE_NAMESPACE: expected distinct .atto namespace entry");
            namespaces.Add(entry.Key, path);
        }
        var exports = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var entry in Table("exports"))
        {
            RequireRelative(entry.Key);
            string target = Quoted(entry.Value);
            if (target == "default" || !namespaces.ContainsKey(target))
                throw new FormatException("E_PACKAGE_NAMESPACE: export has no declared namespace");
            exports.Add(entry.Key, target);
        }
        var sourceRoots = new List<string>();
        var source = Table("source");
        if (source.Keys.Any(key => key is not ("roots" or "import_paths")) ||
            source.TryGetValue("import_paths", out var paths) && ReadArray(paths).Length != 0)
            throw new FormatException("E_PACKAGE_MANIFEST: ambient import paths are unsupported in declared packages");
        if (source.TryGetValue("roots", out var roots))
            foreach (string root in ReadArray(roots))
            {
                if (root != ".") RequireRelative(root);
                sourceRoots.Add(Path.GetFullPath(Path.Combine(directory, root)));
            }
        if (sourceRoots.Count == 0) sourceRoots.Add(directory);
        return new Package(directory, name, dependencies, namespaces, exports, sourceRoots.ToArray(),
            new SourceUnitIdentity("pkg/" + name + "/.atto.pkg.toml", Convert.ToHexStringLower(SHA256.HashData(bytes)), bytes.Length));

        Dictionary<string, string> Table(string key) => sections.TryGetValue(key, out var table)
            ? table : new Dictionary<string, string>(StringComparer.Ordinal);
    }

    private static byte[] ReadManifest(string manifest)
    {
        RequireRealPath(manifest);
        using var file = new FileStream(manifest, FileMode.Open, FileAccess.Read, FileShare.Read);
        if (file.Length > MaxManifestBytes) throw new FormatException("E_PACKAGE_MANIFEST: manifest exceeds byte budget");
        byte[] bytes = new byte[MaxManifestBytes + 1];
        int count = file.ReadAtLeast(bytes, (int)file.Length, false);
        if (count > MaxManifestBytes || count != file.Length) throw new FormatException("E_PACKAGE_MANIFEST: unstable manifest bytes");
        return bytes.AsSpan(0, count).ToArray();
    }

    // A deliberately closed TOML syntax profile: no coercion, interpolation,
    // arrays of tables, dotted assignment or implicit source authorities.
    private static Dictionary<string, Dictionary<string, string>> ReadTables(string manifest)
    {
        var tables = new Dictionary<string, Dictionary<string, string>>(StringComparer.Ordinal);
        var table = new Dictionary<string, string>(StringComparer.Ordinal);
        tables.Add("", table);
        foreach (string raw in manifest.Split('\n'))
        {
            string line = StripComment(raw).Trim();
            if (line.Length == 0) continue;
            if (line.StartsWith('[') && line.EndsWith(']'))
            {
                string section = line[1..^1];
                if (!Identifier(section) || tables.ContainsKey(section))
                    throw new FormatException("E_PACKAGE_MANIFEST: invalid or duplicate table");
                table = new Dictionary<string, string>(StringComparer.Ordinal);
                tables.Add(section, table);
                continue;
            }
            var entry = SplitAssignment(line);
            if (!table.TryAdd(entry.Key, entry.Value))
                throw new FormatException("E_PACKAGE_MANIFEST: duplicate key");
        }
        return tables;
    }

    private static KeyValuePair<string, string> SplitAssignment(string line)
    {
        int split = line.IndexOf('=');
        if (split <= 0) throw new FormatException("E_PACKAGE_MANIFEST: expected key assignment");
        string key = line[..split].Trim(), value = line[(split + 1)..].Trim();
        if (key.StartsWith('"') || key.StartsWith('\'')) key = Quoted(key);
        else if (!Identifier(key)) throw new FormatException("E_PACKAGE_MANIFEST: unsafe unquoted key");
        if (value.Length == 0) throw new FormatException("E_PACKAGE_MANIFEST: missing value");
        return new(key, value);
    }

    private static string StripComment(string line)
    {
        char quote = '\0';
        for (int i = 0; i < line.Length; i++)
        {
            char c = line[i];
            if (char.IsControl(c) && c is not ('\r' or '\t')) throw new FormatException("E_PACKAGE_MANIFEST: control character");
            if (quote != '\0')
            {
                if (c == quote) quote = '\0';
                else if (c == '\\') throw new FormatException("E_PACKAGE_MANIFEST: escaped manifest strings are unsupported");
            }
            else if (c is '"' or '\'') quote = c;
            else if (c == '#') return line[..i];
        }
        if (quote != '\0') throw new FormatException("E_PACKAGE_MANIFEST: unterminated string");
        return line;
    }

    private static string Quoted(string text)
    {
        if (text.Length < 2 || text[0] is not ('"' or '\'') || text[^1] != text[0] ||
            text.AsSpan(1, text.Length - 2).ContainsAny(text[0], '\\'))
            throw new FormatException("E_PACKAGE_MANIFEST: expected unescaped quoted string");
        return text[1..^1];
    }

    private static string[] ReadArray(string text)
    {
        if (!text.StartsWith('[') || !text.EndsWith(']')) throw new FormatException("E_PACKAGE_MANIFEST: expected string array");
        string content = text[1..^1].Trim();
        return content.Length == 0 ? Array.Empty<string>() : content.Split(',').Select(part => Quoted(part.Trim())).ToArray();
    }

    private static bool Identifier(string name) => name.Length > 0 &&
        (char.IsAsciiLetter(name[0]) || name[0] == '_') && name.All(c => char.IsAsciiLetterOrDigit(c) || c == '_');

    private static bool ScopedName(string name) => name.StartsWith('@') && name[1..].Split('.') is { Length: 3 } parts &&
        parts.All(part => part.Length is > 0 and <= 64 && (char.IsAsciiDigit(part[0]) || part[0] is >= 'a' and <= 'z') &&
            part.All(c => char.IsAsciiDigit(c) || c is >= 'a' and <= 'z' or '-' or '_'));

    private static bool ExactVersion(string version) => version.Split('.') is { Length: 3 } parts &&
        parts.All(part => part.Length is > 0 and <= 9 && part.All(char.IsAsciiDigit) && (part.Length == 1 || part[0] != '0'));

    private static void RequireRelative(string path)
    {
        if (path.Length is 0 or > 4096 || path.Split('/').Any(part => part is "" or "." or ".." ||
            !part.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-' or '.')))
            throw new FormatException("E_PACKAGE_PATH: invalid relative package path");
    }

    private static string ResolveDirectory(string directory, string path)
    {
        if (path.StartsWith("./", StringComparison.Ordinal)) path = path[2..];
        while (path.StartsWith("../", StringComparison.Ordinal))
        {
            directory = Path.GetDirectoryName(directory) ?? throw new FormatException("E_PACKAGE_PATH: path escapes filesystem root");
            path = path[3..];
        }
        RequireRelative(path);
        foreach (string component in path.Split('/'))
        {
            ProjectRootSourceResolver.RequireExactSpelling(directory, component);
            directory = Path.Combine(directory, component);
            if (Directory.Exists(directory) && (File.GetAttributes(directory) & FileAttributes.ReparsePoint) != 0)
                throw new FormatException("E_PACKAGE_PATH: reparse-point dependency directory is denied");
        }
        return directory;
    }

    private static bool IsDescendant(string root, string path)
    {
        string relative = Path.GetRelativePath(root, path);
        return relative != "." && relative != ".." && !Path.IsPathRooted(relative) &&
            !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal);
    }

    private static void RequireRealPath(string path)
    {
        // Reject reparse points within the declared dependency path. The
        // surrounding explicit source root remains the existing host trust
        // boundary, as in StructuredModuleLinking's relative source resolver.
        if (!File.Exists(path)) throw new FormatException("E_PACKAGE_MISSING: package manifest is missing");
        ProjectRootSourceResolver.RequireExactSpelling(Path.GetDirectoryName(path)!, Path.GetFileName(path));
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0 ||
            (File.GetAttributes(Path.GetDirectoryName(path)!) & FileAttributes.ReparsePoint) != 0)
            throw new FormatException("E_PACKAGE_PATH: reparse-point package manifest path is denied");
    }
}
