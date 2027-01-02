using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Security.Cryptography;

// Reference for one closed static signature only. Never loads the fixture assembly.
static void Require(bool ok, string why)
{
    if (!ok) throw new InvalidOperationException(why);
}
static byte[] Snapshot(string path)
{
    using var input = File.OpenRead(path);
    Require(input.Length is > 0 and <= 16 * 1024 * 1024, "fixture size");
    var bytes = new byte[(int)input.Length];
    input.ReadExactly(bytes);
    Require(input.ReadByte() == -1, "file changed size");
    return bytes;
}
static bool Resolve(byte[] bytes, byte[] expectedHash, string ns, string type, string method, byte[] signature)
{
    if (!CryptographicOperations.FixedTimeEquals(SHA256.HashData(bytes), expectedHash)) return false;
    using var stream = new MemoryStream(bytes, writable: false);
    using var pe = new PEReader(stream);
    if (!pe.HasMetadata) return false;
    MetadataReader md = pe.GetMetadataReader();
    if (!md.IsAssembly) return false;
    int matches = 0;
    foreach (var h in md.TypeDefinitions)
    {
        var t = md.GetTypeDefinition(h);
        if (md.GetString(t.Namespace) != ns || md.GetString(t.Name) != type ||
            (t.Attributes & TypeAttributes.VisibilityMask) != TypeAttributes.Public ||
            t.GetGenericParameters().Count != 0) continue;
        foreach (var mh in t.GetMethods())
        {
            var m = md.GetMethodDefinition(mh);
            if (md.GetString(m.Name) != method ||
                (m.Attributes & MethodAttributes.MemberAccessMask) != MethodAttributes.Public ||
                (m.Attributes & MethodAttributes.Static) == 0 ||
                m.GetGenericParameters().Count != 0 || m.RelativeVirtualAddress == 0) continue;
            if (md.GetBlobBytes(m.Signature).AsSpan().SequenceEqual(signature)) matches++;
        }
    }
    return matches == 1;
}
Require(args.Length == 2, "usage: Reader fixture.dll expected-sha256");
byte[] bytes = Snapshot(args[0]);
byte[] pin = Convert.FromHexString(args[1]);
const string ns = "Atto.Interop.Fixture", type = "ForeignMath";
byte[] i64 = [0x00, 0x02, 0x0a, 0x0a, 0x0a];
byte[] i32 = [0x00, 0x02, 0x08, 0x08, 0x08];
Require(Environment.GetEnvironmentVariable("ATTO_METADATA_FIXTURE_INITIALIZED") is null, "initial state");
Require(Resolve(bytes, pin, ns, type, "Combine", i64), "i64 overload");
Require(Resolve(bytes, pin, ns, type, "Combine", i32), "i32 overload");
Require(!Resolve(bytes, pin, ns, type, "Combine", [0x00,0x01,0x0a,0x0a]), "wrong arity");
Require(!Resolve(bytes, pin, ns, type, "Instance", i64), "instance member");
Require(!Resolve(bytes, pin, ns, type, "Absent", i64), "missing member");
Require(!Resolve(bytes, pin, "Other", type, "Combine", i64), "missing type");
var wrongPin = (byte[])pin.Clone(); wrongPin[0] ^= 1;
Require(!Resolve(bytes, wrongPin, ns, type, "Combine", i64), "wrong artifact");
Require(Environment.GetEnvironmentVariable("ATTO_METADATA_FIXTURE_INITIALIZED") is null, "fixture initialized");
Console.WriteLine("FOREIGN_METADATA_NET_PASS overloads=2 negative=5 inert_discovery=true");
