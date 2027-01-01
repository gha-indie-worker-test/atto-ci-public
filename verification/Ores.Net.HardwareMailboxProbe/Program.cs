using System.Globalization;
using System.Reflection;
using System.Runtime.Loader;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Ores.Net.Compiler;
byte[] bytes=File.ReadAllBytes("tests/fixtures/hardware-mailbox-predicate-v1.json");
string hash=Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes("blob "+bytes.Length+"\0").Concat(bytes).ToArray())).ToLowerInvariant();
if(hash!="97b232054b6c68675c1fe49a293754ff46f0a0b5")throw new InvalidOperationException("corpus drift");
using var doc=JsonDocument.Parse(bytes);
string root=Path.Combine(Path.GetTempPath(),"atto-hardware-mailbox-"+Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(root);
try {
 int count=0;
 foreach(var row in doc.RootElement.GetProperty("rows").EnumerateArray())
 foreach(var formula in doc.RootElement.GetProperty("formulas").EnumerateObject()){
  string expr=Regex.Replace(formula.Value.GetString()!,@"\b[a-z_]+\b",m=>row.GetProperty("inputs").GetProperty(m.Value).GetInt32().ToString(CultureInfo.InvariantCulture));
  long expected=row.GetProperty("expected").GetProperty(formula.Name).GetInt64();
  long actual=Execute("case"+count,expr);
  if(actual!=expected)throw new InvalidOperationException("wrong result "+count+" "+expr);
  if(count==0&&actual==(expected^1))throw new InvalidOperationException("negative oracle survived");
  count++;
 }
 if(count!=96)throw new InvalidOperationException("missing cases");
 foreach(var (expr,expected) in new (string,long)[]{("1 | 2 ^^ 3 & 4",3),("6 & 1+2",2),("(0 - 1) | 42",-1),("(0 - 9223372036854775807 - 1) | 1",long.MinValue+1)})if(Execute("edge"+count++,expr)!=expected)throw new InvalidOperationException("edge "+expr);
 foreach(string expr in new[]{"true | false","1 | true","1 |","1 | | 2","1 | = 2"}){
  bool denied=false;
  string file=Path.Combine(root,"bad.atto");File.WriteAllText(file,"pub fnc main(): int { return "+expr+"; }");
  try{_ = OresSourceModuleCompiler.Compile(file,new[]{root});}catch(FormatException){denied=true;}
  if(!denied)throw new InvalidOperationException("unexpected admission "+expr);
 }
 Console.WriteLine("HARDWARE_MAILBOX_NET_CIL_PASS cases=96 edges=4 negatives=5 mutant=1");
}finally{Directory.Delete(root,true);}
long Execute(string name,string expr){
 string file=Path.Combine(root,name+".atto"),dll=Path.Combine(root,name+".dll");
 File.WriteAllText(file,"pub fnc main(): int { return "+expr+"; }");
 var result=OresSourceModuleCompiler.Compile(file,new[]{root});
 CilEmitter.EmitLibrary(result.Module,dll);
 var alc=new AssemblyLoadContext(name,true);
 try{using var stream=File.OpenRead(dll);var method=alc.LoadFromStream(stream).GetTypes().Single(t=>t.Name=="OresProgram").GetMethod("Run",BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Static)??throw new InvalidOperationException("missing Run");return Convert.ToInt64(method.Invoke(null,null),CultureInfo.InvariantCulture);}
 finally{alc.Unload();}
}
