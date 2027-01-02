using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Ores.Net.Compiler;

static void Require(bool ok, string why) { if (!ok) throw new Exception(why); }
static JsonElement Read(string s) { using var d = JsonDocument.Parse(s); return d.RootElement.Clone(); }
static void Reject(string source) {
    try { _ = IndexCfgV1.EmitCallSites(source, "main.atto"); }
    catch (FormatException) { return; }
    throw new Exception("Unsupported source was accepted");
}
const string source = "fnc id(int x):int{return x;} fnc add(int a,int b):int{return a+b;} fnc main():int{return add(id(20),id(22));}";
string receipt = IndexCfgV1.EmitCallSites(source,"main.atto");
var r = Read(receipt);
Require(r.GetProperty("version").GetString()=="atto-static-call-sites/v1","schema");
Require(r.GetProperty("unit").GetString()=="sha256:"+Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(source))).ToLowerInvariant(),"source digest");
Require(r.GetProperty("scope").GetString()=="verified-scalar-cfg","scope");
Require(r.GetProperty("call_sites_complete").GetBoolean()&&!r.GetProperty("communication_complete").GetBoolean(),"coverage boundary");
Require(r.GetProperty("procedures").EnumerateArray().Select(x=>x.GetString()).SequenceEqual(new[]{"__root__.add/2","__root__.id/1","__root__.main/0"}),"procedures");
var sites = r.GetProperty("sites").EnumerateArray().ToArray();
Require(sites.Select(x=>x.GetProperty("callee").GetString()).SequenceEqual(new[]{"__root__.id/1","__root__.id/1","__root__.add/2"}),"verified CFG call order");
Require(sites.Select(x=>x.GetProperty("ordinal").GetInt32()).SequenceEqual(new[]{0,1,2}),"ordinals");
Require(sites.All(x=>x.GetProperty("caller").GetString()=="__root__.main/0"&&x.GetProperty("relation").GetString()=="call"&&x.GetProperty("guard").GetString()=="unproved"),"typed relations");
Require(r.GetProperty("site_count").GetInt32()==3&&r.GetProperty("distinct_edge_count").GetInt32()==2,"counts");
Require(r.GetProperty("distinct_call_edges").EnumerateArray().Select(x=>x.GetProperty("callee").GetString()).SequenceEqual(new[]{"__root__.add/2","__root__.id/1"}),"distinct edges");
Require(receipt==IndexCfgV1.EmitCallSites(source,"main.atto"),"determinism");
Require(Read(IndexCfgV1.EmitCallSites(source+" ","main.atto")).GetProperty("unit").GetString()!=r.GetProperty("unit").GetString(),"exact-byte identity");
var empty=Read(IndexCfgV1.EmitCallSites("fnc main():int{return 42;}","main.atto"));
Require(empty.GetProperty("site_count").GetInt32()==0&&!empty.GetProperty("communication_complete").GetBoolean(),"empty scalar does not prove no communication");
Reject("fnc main():int{return missing();}");
Reject("define actor A as end");
Reject("\uFEFFfnc main():int{return 42;}");
Reject("fnc main():int{return 42;}\0");
Console.WriteLine("NET_CHECKED_CFG_CALL_SITE_PASS sites=3 edges=2 scope=verified-scalar-cfg");
