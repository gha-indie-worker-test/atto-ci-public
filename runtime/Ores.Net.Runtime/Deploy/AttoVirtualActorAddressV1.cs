using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// Canonical address of one keyed actor, and its shard. Byte-equal to Java's
/// VirtualActorAddressV1 and TheatreShardIndexV1, so every backend puts a key
/// in the same shard. An address locates an actor; it authorizes nothing.
/// </summary>
public static class AttoVirtualActorAddressV1
{
    private static readonly UTF8Encoding Utf8 = new(false, throwOnInvalidBytes: true);
    /// <summary>False under InvariantGlobalization, where IsNormalized cannot be trusted.</summary>
    private static readonly bool CanCheckNfc = DetectsDenormalized();

    public static string Encode(string domain, string actorType, string key) =>
        $"atto-va1.{Part(domain, "domain", 128)}.{Part(actorType, "actor type", 128)}.{Part(key, "key", 256)}";

    /// <summary>SHA-256 of the address, as an unsigned big-endian number, modulo the shard count.</summary>
    public static int ShardOf(string address, int shardCount)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(shardCount, 1);
        return ShardIndex(SHA256.HashData(Utf8.GetBytes(address)), shardCount);
    }

    internal static int ShardIndex(ReadOnlySpan<byte> digest, int shardCount)
    {
        long remainder = 0;
        foreach (var octet in digest) remainder = (remainder * 256 + octet) % shardCount;
        return (int)remainder;
    }

    private static string Part(string value, string kind, int maxUtf8Bytes)
    {
        ArgumentNullException.ThrowIfNull(value, kind);
        if (value.Length > maxUtf8Bytes || value.All(IsBlank)) throw Invalid(kind);
        if (value.Any(char.IsControl)) throw Invalid(kind);
        byte[] bytes;
        try { bytes = Utf8.GetBytes(value); }
        catch (EncoderFallbackException) { throw Invalid(kind); } // an unpaired surrogate
        if (bytes.Length > maxUtf8Bytes) throw Invalid(kind);
        if (!Ascii.IsValid(value) && !(CanCheckNfc && value.IsNormalized(NormalizationForm.FormC)))
            throw new ArgumentException($"virtual actor {kind} is not NFC-normalized");
        return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    /// <summary>Java's Character.isWhitespace, less the control characters: no-break spaces do not count.</summary>
    private static bool IsBlank(char ch) => ch is not ('\u00A0' or '\u2007' or '\u202F')
        && char.GetUnicodeCategory(ch) is UnicodeCategory.SpaceSeparator
            or UnicodeCategory.LineSeparator or UnicodeCategory.ParagraphSeparator;

    private static bool DetectsDenormalized()
    {
        try { return !"e\u0301".IsNormalized(NormalizationForm.FormC); }
        catch (PlatformNotSupportedException) { return false; }
    }

    private static ArgumentException Invalid(string kind) => new($"invalid virtual actor {kind}");
}
