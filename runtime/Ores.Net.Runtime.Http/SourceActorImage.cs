using System.Diagnostics.CodeAnalysis;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Loader;
using System.Security.Cryptography;

namespace Ores.Net.Runtime.Http;

/// <summary>The general actors and HTTP actors of a second compiled program, loaded into this
/// process. It is trusted code: the digest proves which file it is, not that it
/// is safe. The host needs a JIT, so a NativeAOT host cannot load one.</summary>
public sealed class SourceActorImage
{
    private const int MaximumBytes = 64 * 1024 * 1024;
    private readonly Dictionary<string, SourceActorVersion> _versions;
    private readonly AssemblyLoadContext _context;
    private SourceActorImage(AssemblyLoadContext context, IReadOnlyList<SourceActorVersion> versions, IReadOnlyList<SourceHttpVersion> http)
    {
        HttpVersions = http;
        _context = context;
        _versions = versions.ToDictionary(version => version.Name, StringComparer.Ordinal);
    }

    public IReadOnlyCollection<SourceActorVersion> Versions => _versions.Values;
    public IReadOnlyList<SourceHttpVersion> HttpVersions { get; }
    public SourceActorVersion this[string actor] => _versions[actor];

    /// <summary>Loads exactly the bytes that have this SHA-256 (in hexadecimal).</summary>
    [RequiresUnreferencedCode("Loads compiled guest code that the trimmer did not see.")]
    public static async Task<SourceActorImage> LoadAsync(string path, string sha256)
    {
        ArgumentException.ThrowIfNullOrEmpty(path);
        ArgumentException.ThrowIfNullOrEmpty(sha256);
        if (!RuntimeFeature.IsDynamicCodeSupported)
            throw new PlatformNotSupportedException("E_UPGRADE_IMAGE: this host has no JIT, so it cannot load a compiled program");
        using var file = File.OpenHandle(path);
        long length = RandomAccess.GetLength(file);
        if (length is < 1 or > MaximumBytes) throw new InvalidDataException("E_UPGRADE_IMAGE: the file is empty or too large");
        var bytes = new byte[length];
        for (int at = 0; at < bytes.Length;)
        {
            int read = await RandomAccess.ReadAsync(file, bytes.AsMemory(at), at).ConfigureAwait(false);
            if (read == 0) throw new InvalidDataException("E_UPGRADE_IMAGE: the file became shorter while it was read");
            at += read;
        }
        if (!Convert.ToHexString(SHA256.HashData(bytes)).Equals(sha256, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("E_UPGRADE_IMAGE: the file has another SHA-256");
        var context = new AssemblyLoadContext("atto-actors-" + sha256[..12], isCollectible: true);
        try
        {
            using var stream = new MemoryStream(bytes, writable: false);
            Assembly program = context.LoadFromStream(stream);
            Type? actors = program.GetType("Oreslang.Generated.ProgramActors");
            object? Known(string list) => actors?.GetProperty(list, BindingFlags.Public | BindingFlags.Static)?.GetValue(null);
            return new SourceActorImage(context, Known("Versions") as IReadOnlyList<SourceActorVersion> ??
                throw new InvalidDataException("E_UPGRADE_IMAGE: the file has no general actors or HTTP actors for this runtime"),
                Known("HttpVersions") as IReadOnlyList<SourceHttpVersion> ?? []);
        }
        catch (BadImageFormatException)
        {
            context.Unload();
            throw new InvalidDataException("E_UPGRADE_IMAGE: the file is not a compiled program");
        }
        catch
        {
            context.Unload();
            throw;
        }
    }

    /// <summary>Lets the code go once no actor, suspended receive or caller uses it.</summary>
    public void Unload() => _context.Unload();
}
