using Atto.Cil.Compiler;
using System.Security.Cryptography;
using System.Text.Json;
using static Atto.Cil.Compiler.ActorScalarSignatureWitness;

static void Require(bool ok,string reason){if(!ok)throw new InvalidOperationException(reason);}
static void Reject(Action f){try{f();}catch(CompilerError){return;}throw new InvalidOperationException("expected header rejection");}
const string a="namespace billing; declare pub actor Worker implements Api;";
const string c="namespace billing; define pub contract Api for actor as mtd ping(int mut x,bool y): int; end";
const string m="namespace billing; pub mtd (Worker self) ping(int mut a,bool b): int { return true; }";
Require(Verify(a,c,m)==Admission.MetadataOnly,"opaque body");
Require(Verify(a,c,m.Replace("int mut a","int a"))==Admission.SignatureMismatch,"mutability");
Require(Verify(a,c,m.Replace("int mut a,bool b","bool b,int mut a"))==Admission.SignatureMismatch,"order");
foreach(var bad in new[]{m.Replace("Worker self","Other self"),m.Replace("namespace billing","namespace other"),
    m.Replace("int mut a","take! int a"),m.Replace("bool b","bool a"),m.Replace("pub mtd","private mtd"),m+" extra",m[..^1]})
    Reject(()=>Verify(a,c,bad));
Reject(()=>Verify(a.Replace("declare pub","define pub"),c,m));
Reject(()=>Verify(a,c.Replace("contract Api","contract Other"),m));
// Token text retains quotes: a quoted keyword or brace cannot act as syntax.
Reject(()=>Verify(a.Replace("declare","\"declare\""),c,m));
Reject(()=>Verify(a,c,m.Replace("ping(","\"ping\"(")));
Require(Verify(a,c,m.Replace("return true;","\"}\"; \"{\"; return true;"))==Admission.MetadataOnly,"quoted braces opaque");
foreach(var reserved in new[]{"set","drop","pin","susp","stdio","spawn","module","pipe","rpipe","sync","task","yield","ref","deref","unref","float"})
    Reject(()=>Verify(a,c.Replace("ping(",reserved+"("),m.Replace("ping(",reserved+"(")));
string Parameters(int n)=>string.Join(",",Enumerable.Range(0,n).Select(i=>"int p"+i));
string Contract(int n)=>"namespace billing; define pub contract Api for actor as mtd ping("+Parameters(n)+"): int; end";
string Method(int n)=>"namespace billing; pub mtd (Worker self) ping("+Parameters(n)+"): int { return 1; }";
Require(Verify(a,Contract(32),Method(32))==Admission.MetadataOnly,"arity 32 accepted");
Reject(()=>Verify(a,Contract(33),Method(33)));
string Nested(int depth)=>m.Replace("return true;",new string('{',depth-1)+"return true;"+new string('}',depth-1));
Require(Verify(a,c,Nested(128))==Admission.MetadataOnly,"depth 128 accepted");
Reject(()=>Verify(a,c,Nested(129)));
Reject(()=>Verify(a,c,m+"\u202e"));
Reject(()=>Verify(a,c,m+new string(' ',65537)));
Reject(()=>Verify(a,c,m.Replace("return true;",new string('+',8193))));
Console.WriteLine("NET_ACTOR_HEADER_ADVERSARIAL_PASS");
Require(args.Length==2,"corpus path and SHA256 required");
Require(args[1]=="bfb3a90c4e369f08d800390c26a42971cb83fc338d8801d02418e86452237b66","canonical corpus digest required");
Require(new FileInfo(args[0]).Length<=16*1024*1024,"corpus byte budget");
byte[] bytes=File.ReadAllBytes(args[0]);
var digest=Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
Require(digest==args[1],"corpus digest mismatch");
var utf8=new System.Text.UTF8Encoding(false,true);
string input=utf8.GetString(bytes);Require(input.EndsWith('\n'),"missing newline");
string[] rows=input[..^1].Split('\n');Require(rows.Length==3969,"case inventory");
int accepted=0,rejected=0;
for(int i=0;i<rows.Length;i++)
{
    using var doc=JsonDocument.Parse(rows[i]);
    var row=doc.RootElement;
    Require(row.GetProperty("id").GetString()==$"scalar-signature-{i/63:00}-{i%63:00}","case id");
    Require(row.GetProperty("stage").GetString()=="static_signature"&&!row.GetProperty("bodyCertified").GetBoolean()&&!row.GetProperty("runtimeAuthority").GetBoolean(),"scope");
    var units=row.GetProperty("sourceUnits");Require(units.EnumerateObject().Count()==3,"unit inventory");
    var result=Verify(units.GetProperty("src/actor.atto").GetString()!,units.GetProperty("src/contract.atto").GetString()!,units.GetProperty("src/method.atto").GetString()!);
    string expected=row.GetProperty("expect").GetString()!;
    if(expected=="accept_metadata_only"){Require(result==Admission.MetadataOnly,$"case {i}");accepted++;}
    else{Require(expected=="reject"&&result==Admission.SignatureMismatch,$"case {i}");rejected++;}
}
Require(accepted==63&&rejected==3906,"outcome totals");
Console.WriteLine($"NET_ACTOR_SHARED_CORPUS sha256={digest} cases=3969 accepted={accepted} rejected={rejected} scope=header_only");
