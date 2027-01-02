using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Http;

/// <summary>Move-only immutable bytes. The source compiler checks moves and
/// loans; the runtime also fences closed or transferred storage.</summary>
public sealed class SourceBytes
{
    public const int MaxLength = 1024 * 1024;
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private byte[]? _bytes;

    private SourceBytes(byte[] bytes) => _bytes = bytes;
    internal static SourceBytes FromOwned(byte[] bytes)
    {
        if (bytes.Length > MaxLength)
            throw GuestResults.Throw(new GuestError("ResourceLimitError", "Bytes value exceeds quota"));
        return new SourceBytes(bytes);
    }

    private byte[] Live => Volatile.Read(ref _bytes) ??
        throw GuestResults.Throw(new GuestError("ResourceClosedError", "Bytes owner was moved or closed"));

    public static SourceBytes Empty() => new([]);
    public static SourceBytes FromList(IEnumerable<long> values)
    {
        if (!values.TryGetNonEnumeratedCount(out int count) || count > MaxLength)
            throw GuestResults.Throw(new GuestError("ResourceLimitError", "Bytes value exceeds quota"));
        byte[] result = new byte[count];
        int index = 0;
        try
        {
            foreach (long value in values)
            {
                if (value is < 0 or > 255)
                    throw GuestResults.Throw(new GuestError("BoundsError", "Invalid byte value"));
                if (index >= count)
                    throw GuestResults.Throw(new GuestError("ResourceLimitError", "Bytes input changed during conversion"));
                result[index++] = (byte)value;
            }
            if (index != count)
                throw GuestResults.Throw(new GuestError("ResourceLimitError", "Bytes input changed during conversion"));
            return new SourceBytes(result);
        }
        catch
        {
            CryptographicOperations.ZeroMemory(result);
            throw;
        }
    }

    public static SourceBytes FromString(string text)
    {
        try
        {
            if (Utf8.GetByteCount(text) > MaxLength)
                throw GuestResults.Throw(new GuestError("ResourceLimitError", "Bytes value exceeds quota"));
            return new SourceBytes(Utf8.GetBytes(text));
        }
        catch (EncoderFallbackException error)
        { throw GuestResults.Throw(new GuestError("EncodingError", error.Message)); }
    }

    public long Size => Live.Length;

    public long ByteAt(long index)
    {
        byte[] bytes = Live;
        if (index < 0 || index >= bytes.Length)
            throw GuestResults.Throw(new GuestError("BoundsError", "Byte index is outside the value"));
        return bytes[(int)index];
    }

    public long IndexOf(long value, long from)
    {
        byte[] bytes = Live;
        if (value is < 0 or > 255 || from < 0 || from > bytes.Length)
            throw GuestResults.Throw(new GuestError("BoundsError", "Invalid byte search"));
        int found = bytes.AsSpan((int)from).IndexOf((byte)value);
        return found < 0 ? -1 : from + found;
    }

    public SourceBytes Slice(long start, long end)
    {
        byte[] bytes = Live;
        if (start < 0 || end < start || end > bytes.Length)
            throw GuestResults.Throw(new GuestError("BoundsError", "Invalid byte slice"));
        return new SourceBytes(bytes.AsSpan((int)start, (int)(end - start)).ToArray());
    }

    public SourceBytes Concat(SourceBytes other)
    {
        byte[] left = Live, right = other.Live;
        if (right.Length > MaxLength - left.Length)
            throw GuestResults.Throw(new GuestError("ResourceLimitError", "Concatenated Bytes exceeds quota"));
        byte[] result = new byte[left.Length + right.Length];
        left.CopyTo(result, 0);
        right.CopyTo(result, left.Length);
        return new SourceBytes(result);
    }

    public bool ContentEquals(SourceBytes other) => Live.AsSpan().SequenceEqual(other.Live);
    public SourceBytes Copy() => new(Live.ToArray());

    public string? ToUtf8()
    {
        try { return Utf8.GetString(Live); }
        catch (DecoderFallbackException) { return null; }
    }

    internal byte[] TakeBuffer() => Interlocked.Exchange(ref _bytes, null) ??
        throw GuestResults.Throw(new GuestError("ResourceClosedError", "Bytes owner was moved or closed"));

    public void Close() => CryptographicOperations.ZeroMemory(TakeBuffer());
}
