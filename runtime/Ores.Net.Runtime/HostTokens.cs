using System.Buffers.Binary;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

namespace Ores.Net.Runtime;

/// <summary>Unguessable tokens for host continuations, which need several per
/// request. They come from the same system source as <see cref="Guid.NewGuid"/>,
/// but each thread asks it for many at a time.</summary>
internal static class HostTokens
{
    private const int Size = 16, Block = 128 * Size;
    [ThreadStatic] private static byte[]? t_bytes;
    [ThreadStatic] private static int t_left;

    internal static Guid Next()
    {
        byte[] bytes = t_bytes ??= new byte[Block];
        if (t_left == 0)
        {
            RandomNumberGenerator.Fill(bytes);
            t_left = Block;
        }
        t_left -= Size;
        Span<byte> token = bytes.AsSpan(t_left, Size);
        // A random (version 4) identifier, as Guid.NewGuid makes.
        token[6] = (byte)(token[6] & 0x0f | 0x40);
        token[8] = (byte)(token[8] & 0x3f | 0x80);
        var next = new Guid(token, bigEndian: true);
        // No issued token stays behind in the block.
        token.Clear();
        return next;
    }
}
