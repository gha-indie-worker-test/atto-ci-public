using System.Buffers.Binary;
using System.Security.Cryptography;
using Ores.Net.Compiler;

const string expectedDigest = "1ef719c495e56107c7d0179c7b9cb530d566a7feca1d4ac1850cb227addf19ff";
var seen = new HashSet<string>(StringComparer.Ordinal);
using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
string[][] paths = [[], ["a"], ["a","bc"], ["ab","c"]];
string[][] overloads = [[], ["int"], ["x","yz"], ["xy","z"]];
var length = new byte[4];
foreach (var pkg in new[] {"workspace:shop", "p_"+new string('a',64), "p_"+new string('b',64)})
foreach (var (sk,scope) in new[] {("namespace","a"),("namespace","a.b"),("file","a.atto"),("file","a/b.atto")})
foreach (var enclosing in paths)
foreach (var kind in new[] {"function","method","constructor","type","field","actor","constant"})
foreach (var name in new[] {"f","ab","a:b","é","e\u0301"})
foreach (var overload in overloads)
{
    var bytes = IncrementalDeclarationIdentity.Encode(pkg,sk,scope,enclosing,kind,name,overload);
    Check(seen.Add(Convert.ToHexString(bytes)));
    BinaryPrimitives.WriteUInt32BigEndian(length,(uint)bytes.Length);
    hash.AppendData(length); hash.AppendData(bytes);
}
Check(seen.Count==6720);
var digest=Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant();
Check(digest==expectedDigest);
Console.WriteLine($"NET_SHARED_CENSUS={seen.Count} SHA256={digest}");

int controls=0;
foreach(var c in Enumerable.Range(0,32).Append(127))
{
    string s="a"+(char)c+"b";
    Deny(()=>Enc(pkg:s)); Deny(()=>Enc(scope:s)); Deny(()=>Enc(name:s));
    Deny(()=>Enc(enclosing:[s])); Deny(()=>Enc(overload:[s])); Deny(()=>Enc(kind:s));
    controls+=6;
}
Check(controls==198);
string good=new('é',256),bad=new('é',257);
Enc(pkg:good); Enc(name:good); Deny(()=>Enc(pkg:bad)); Deny(()=>Enc(name:bad));
var atLimit=Enumerable.Repeat("x",128).ToArray();
var aboveLimit=Enumerable.Repeat("x",129).ToArray();
Enc(enclosing:atLimit); Enc(overload:atLimit);
Deny(()=>Enc(enclosing:aboveLimit)); Deny(()=>Enc(overload:aboveLimit));
good=new('é',2048);bad=new('é',2049);
Enc(enclosing:[good]); Enc(overload:[good]);
Deny(()=>Enc(enclosing:[bad])); Deny(()=>Enc(overload:[bad]));
var tail=Enumerable.Repeat(new string('x',4096),15).Append("x").ToArray();
int n=65536-Enc(overload:tail).Length+1;
Check(n>0&&n<4096);
tail[15]=new string('x',n); Check(Enc(overload:tail).Length==65536);
tail[15]=new string('x',n+1); Deny(()=>Enc(overload:tail));
Deny(()=>Enc(name:"\ud800")); Deny(()=>Enc(name:"\udc00"));
Console.WriteLine($"NET_NEGATIVE_CENSUS controls={controls} boundaries=16 PASS");

static byte[] Enc(string pkg="workspace:shop",string scope="net.http",string kind="function",
    string name="send",string[]? enclosing=null,string[]? overload=null)
    => IncrementalDeclarationIdentity.Encode(pkg,"namespace",scope,enclosing??[],kind,name,overload??[]);
static void Check(bool ok){if(!ok)throw new Exception("identity conformance mismatch");}
static void Deny(Action f){try{f();}catch(FormatException){return;}throw new Exception("invalid identity admitted");}
