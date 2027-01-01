using System.Buffers.Binary;
using System.Text;

namespace Ores.Net.Compiler;

/// <summary>Shared incremental declaration encoding v1, not resolution or cache admission.</summary>
public static class IncrementalDeclarationIdentity
{
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private const int Limit = 65536;

    private static byte[] Component(string value, int max = 4096)
    {
        if (string.IsNullOrEmpty(value) || value.Length > max ||
            value.Any(c => c < 32 || c == 127))
            throw new FormatException("Invalid declaration component");
        try
        {
            byte[] bytes = Utf8.GetBytes(value);
            if (bytes.Length > max) throw new FormatException("Declaration byte bound");
            return bytes;
        }
        catch (EncoderFallbackException ex)
        {
            throw new FormatException("Invalid declaration Unicode", ex);
        }
    }

    private static bool Alpha(char c) => c is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or '_';
    private static bool NamespacePart(string s) => s.Length != 0 && Alpha(s[0]) &&
        s.Skip(1).All(c => Alpha(c) || c is >= '0' and <= '9');

    public static byte[] Encode(string packageInstance, string scopeKind, string scope,
        IReadOnlyList<string> enclosing, string kind, string name, IReadOnlyList<string> overload)
    {
        byte[] package = Component(packageInstance, 512);
        byte[] scopeBytes = Component(scope);
        byte[] nameBytes = Component(name, 512);
        byte tag = scopeKind switch
        {
            "namespace" when scope.Split('.').All(NamespacePart) => (byte)'N',
            "file" when scope.EndsWith(".atto", StringComparison.Ordinal) &&
                !scope.Contains('\\') && !scope.Contains(':') &&
                scope.Split('/').All(s => s.Length != 0 && s != "." && s != "..") => (byte)'F',
            _ => throw new FormatException("Invalid declaration scope")
        };
        if (kind is not ("function" or "method" or "constructor" or "type" or "field" or "actor" or "constant"))
            throw new FormatException("Invalid declaration kind");
        using var output = new MemoryStream();
        void Append(byte[] bytes)
        {
            if (output.Length + bytes.Length > Limit) throw new FormatException("Declaration identity bound");
            output.Write(bytes);
        }
        void Number(int n)
        {
            var bytes = new byte[4];
            BinaryPrimitives.WriteUInt32BigEndian(bytes, checked((uint)n));
            Append(bytes);
        }
        void Frame(byte[] bytes)
        {
            Number(bytes.Length);
            Append(bytes);
        }
        void Sequence(IReadOnlyList<string> items)
        {
            if (items is null || items.Count > 128) throw new FormatException("Declaration sequence bound");
            // Caller owns stable resolver facts; snapshot the bounded sequence.
            var copy = items.ToArray();
            if (copy.Length > 128) throw new FormatException("Declaration sequence bound");
            Number(copy.Length);
            foreach (string item in copy) Frame(Component(item));
        }
        Append(Utf8.GetBytes("atto.incremental.decl-id.v1\0"));
        Frame(package); Append(new[] { tag }); Frame(scopeBytes);
        Sequence(enclosing); Frame(Component(kind)); Frame(nameBytes); Sequence(overload);
        return output.ToArray();
    }
}
