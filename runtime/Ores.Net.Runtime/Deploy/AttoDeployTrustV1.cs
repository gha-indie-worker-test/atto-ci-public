using System.Globalization;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Runtime.Deploy;

/// <summary>Who may put an image into this process: the signed images of
/// atto-common-source contracts/v1/hot-deploy/README.md. ECDSA on P-256 with
/// SHA-256.</summary>
internal sealed class AttoDeployTrustV1
{
    internal const int MaximumKeys = 16;
    private const int MaximumFile = 65535;
    private const string Start = "p256 04";

    // y^2 = x^3 - 3x + B modulo P. The leading zero keeps the numbers positive.
    private static readonly BigInteger P = Number("ffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
        B = Number("5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b");
    private readonly List<ECParameters> _keys = [];

    internal int Count => _keys.Count;

    /// <summary>Reads a file with one <c>p256 KEY NAME</c> in each line.</summary>
    /// <exception cref="InvalidOperationException">It cannot be used. The program must not go on without the check.</exception>
    internal static async Task<AttoDeployTrustV1> ReadAsync(string path)
    {
        InvalidOperationException Unusable(string why, Exception? inner = null) =>
            new($"the file with the trusted deploy keys needs 1 to {MaximumKeys} lines \"p256 KEY NAME\": {path}{why}", inner);
        var text = new byte[MaximumFile + 1];
        int used = 0;
        try
        {
            // A pipe would make the open wait for its writer.
            if (AttoDeployEndpointV1.FileOf(path, follow: true) is not (AttoDeployEndpointV1.FileKind.Regular, _, var access)) throw Unusable(" is not a file");
            if ((access & 0x12) != 0) throw Unusable(" can be written by its group or others");
            using var file = File.OpenHandle(path, options: FileOptions.Asynchronous);
            for (int count; used < text.Length && (count = await RandomAccess.ReadAsync(file, text.AsMemory(used), used).ConfigureAwait(false)) != 0;) used += count;
        }
        catch (Exception failure) when (failure is IOException or UnauthorizedAccessException or ArgumentException) { throw Unusable(" cannot be read", failure); }
        if (used == text.Length) throw Unusable(" is too large");
        var trust = new AttoDeployTrustV1();
        string[] lines = Encoding.Latin1.GetString(text, 0, used).Split('\n');
        for (int at = 0; at < lines.Length; at++)
        {
            if (lines[at].Length == 0 || lines[at][0] == '#') continue;
            if (Key(lines[at]) is not { } key) throw Unusable($", line {at + 1} is not one");
            if (trust.Count == MaximumKeys) throw Unusable($", line {at + 1} is one too many");
            trust._keys.Add(key);
        }
        return trust.Count == 0 ? throw Unusable(" has no key") : trust;
    }

    private static ECParameters? Key(string line)
    {
        int name = Start.Length + 128 + 1;
        if (line.Length <= name || !line.StartsWith(Start, StringComparison.Ordinal) || line[name - 1] != ' ' || line[name..].Any(letter => letter < ' ' || letter == 127)) return null;
        string x = line[Start.Length..(Start.Length + 64)], y = line[(Start.Length + 64)..(name - 1)];
        if (!AttoDeployEndpointV1.Digest(x) || !AttoDeployEndpointV1.Digest(y)) return null;
        // Not every platform checks this when it takes a key.
        BigInteger a = Number(x), b = Number(y);
        if (a >= P || b >= P || (b * b - a * a * a + 3 * a - B) % P != 0) return null;
        return new() { Curve = ECCurve.NamedCurves.nistP256, Q = new() { X = Convert.FromHexString(x), Y = Convert.FromHexString(y) } };
    }

    private static BigInteger Number(string hex) => BigInteger.Parse("0" + hex, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture);

    /// <summary>Whether one of the keys signed this image for this cohort. A
    /// signature is 128 lower-case hex digits; anything else is not one.</summary>
    internal bool Signed(string cohort, string sha256, string signature)
    {
        if (signature.Length != 128 || !signature.All(char.IsAsciiHexDigitLower)) return false;
        byte[] text = Encoding.UTF8.GetBytes($"atto-actor-image/1\nsha256\t{sha256}\ncohort\t{cohort}\n"), bytes = Convert.FromHexString(signature);
        foreach (ECParameters key in _keys)
            try
            {
                using ECDsa check = ECDsa.Create(key);
                if (check.VerifyData(text, bytes, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation)) return true;
            }
            catch (CryptographicException) { } // some platforms say this of a number out of range
        return false;
    }
}
