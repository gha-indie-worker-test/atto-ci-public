using System.Globalization;
using System.Text.Json;
using System.Reflection;
using System.Runtime.Loader;
using System.Security.Cryptography;
using System.Text;
using Ores.Net.Compiler;

static void Require(bool valid, string message)
{
    if (!valid) throw new InvalidOperationException(message);
}
static string ReadPinned(string path, string expected)
{
    byte[] bytes=File.ReadAllBytes(path);
    string blob=Convert.ToHexStringLower(SHA1.HashData(
        Encoding.ASCII.GetBytes("blob "+bytes.Length.ToString(CultureInfo.InvariantCulture)+"\0").Concat(bytes).ToArray()));
    Require(blob==expected,"source drift "+path);
    return Encoding.UTF8.GetString(bytes);
}
string[] bodies=new[]{
    ReadPinned("stdlib/policy/core/arena_limits.atto","d0a368c312ed27debf0cefb31b68c16cbcf5266e"),
    ReadPinned("stdlib/policy/alloc/arena_lifecycle.atto","fbd7346de30eecb8b92ec7fe53ea39a5e9907b81"),
    ReadPinned("tests/fixtures/arena-quota-lifecycle-guest.atto","2b1eb28f07b792f2727abe9a5691849f024e304a")
};
string source=string.Join("\n",bodies);
string root=Path.Combine(Path.GetTempPath(),"atto-arena-policy-"+Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(root);
try
{
    const string marker="arena_end_offset(0, 0, 1, 0) != 0";
    Require(source.Split(marker,StringSplitOptions.None).Length==2,"mutation marker");
    Execute("good",source,100);
    Execute("wrong-oracle",source.Replace(marker,"arena_end_offset(0, 0, 1, 0) != 1",StringComparison.Ordinal),1);
    Console.WriteLine("NET_ARENA_POLICY_CIL_PASS assertions=56 wrong_oracle=1");
    if(args.Length!=0)
    {
        Require(args.Length==1,"expected one generated corpus path");
        using var corpus=JsonDocument.Parse(File.ReadAllBytes(args[0]));
        Require(corpus.RootElement.ValueKind==JsonValueKind.Array&&corpus.RootElement.GetArrayLength()==22,"corpus batch count");
        int tested=0;
        foreach(var batch in corpus.RootElement.EnumerateArray())
        {
            Require(batch.GetProperty("start").GetInt32()==tested&&batch.GetProperty("count").GetInt32()==16,"corpus batch order/count");
            string guest=batch.GetProperty("source").GetString()??throw new InvalidOperationException("missing guest");
            Execute("differential-"+tested,string.Join("\n",bodies.Take(2))+"\n"+guest,100);
            tested+=16;
        }
        Require(tested==352,"incomplete generated corpus");
        Console.WriteLine("NET_ARENA_POLICY_DIFFERENTIAL_CIL_PASS cases="+tested);
    }
}
finally { Directory.Delete(root,true); }

void Execute(string name,string text,int expected)
{
    string input=Path.Combine(root,name+".atto");
    File.WriteAllText(input,text);
    var compiled=OresSourceModuleCompiler.Compile(input,new[]{root});
    string output=Path.Combine(root,name+".dll");
    CilEmitter.EmitLibrary(compiled.Module,output);
    var context=new AssemblyLoadContext("arena-policy-"+name,isCollectible:true);
    try
    {
        using var stream=File.OpenRead(output);
        var program=context.LoadFromStream(stream).GetTypes().Single(t=>t.Name=="OresProgram");
        var run=program.GetMethod("Run",BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Static);
        Require(run is not null && Convert.ToInt64(run.Invoke(null,null),CultureInfo.InvariantCulture)==expected,"compiled policy failed: "+name);
    }
    finally {context.Unload();}
}
