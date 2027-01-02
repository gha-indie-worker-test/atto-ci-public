// Standalone .NET reference. No production adapter or launch authority.
using System;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text;
using System.Text.RegularExpressions;
class VenvBackendReportV1 {
 static readonly string[] Backends={"rs","java","llvm","forge","wasm","net","cranelift","js"};
 static readonly string[] Keys={"backend","lock_sha256","artifact_sha256","runtime_abi","memory_abi","version","source_commit","host","target","effective_stack_bytes","effective_continuation_bytes","effective_heap32_bytes","guest_aot","guest_zero_gc"};
 static readonly BigInteger Max=(BigInteger.One<<64)-1, Heap=BigInteger.One<<32;
 static bool Token(string s)=>s.Length<=128&&Regex.IsMatch(s,@"\A[a-z0-9](?:[a-z0-9_.+\-]*[a-z0-9])?\z");
 static bool Digest(string s,int n)=>s.Length==n&&Regex.IsMatch(s,@"\A[0-9a-f]+\z")&&s.Any(c=>c!='0');
 static BigInteger? Number(string s)=>s.Length<=20&&Regex.IsMatch(s,@"\A(?:0|[1-9][0-9]*)\z")&&BigInteger.TryParse(s,out var n)&&n<=Max?n:null;
 static string[]? Parse(byte[] bytes){
  if(bytes.Length==0||bytes.Length>2048||bytes[^1]!=10||bytes.Any(b=>b>127||b==13))return null;
  var lines=Encoding.ASCII.GetString(bytes).Split('\n');if(lines.Length!=16||lines[0]!="atto-backend-report-v1"||lines[15]!="")return null;
  var f=new string[14];for(int i=0;i<14;i++){string k=Keys[i]+"=";if(!lines[i+1].StartsWith(k,StringComparison.Ordinal))return null;f[i]=lines[i+1][k.Length..];}
  if(!Backends.Contains(f[0])||!Digest(f[1],64)||!Digest(f[2],64)||!Digest(f[6],40)||!new[]{3,4,5,7,8}.All(i=>Token(f[i])))return null;
  var a=Number(f[9]);var b=Number(f[10]);var c=Number(f[11]);if(!a.HasValue||!b.HasValue||!c.HasValue||c.Value>Heap||a.Value+b.Value+c.Value>Max)return null;
  if(!f.Skip(12).All(s=>s=="true"||s=="false"))return null;return f;
 }
 static string Compare(string[] e,string[] a)=>e.Take(12).SequenceEqual(a.Take(12))&&Enumerable.Range(12,2).All(i=>e[i]!="true"||a[i]=="true")?"MATCH":"MISMATCH";
 static void Require(bool value,string msg){if(!value)throw new InvalidDataException(msg);}
 static void Main(string[] args){Require(args.Length==1,"fixture directory required");int match=0,mismatch=0,invalid=0;
  foreach(var b in Backends){string[]? expected=null;int n=0;foreach(var row in File.ReadLines(Path.Combine(args[0],b+".tsv"))){var cols=row.Split('\t');Require(cols.Length==3,"bad fixture");var actual=Parse(Convert.FromHexString(cols[2]));if(n==0){Require(cols[0]=="exact"&&actual!=null&&actual[0]==b,"invalid baseline");expected=actual;}
    string got=actual==null?"INVALID":Compare(expected!,actual);Require(got==cols[1],b+"/"+cols[0]+": "+got);n++;if(got=="MATCH")match++;else if(got=="MISMATCH")mismatch++;else invalid++;
  }Require(n==34,"fixture count");}Require(match==8&&mismatch==112&&invalid==152,"total mismatch");Console.WriteLine("DOTNET cases=272 match=8 mismatch=112 invalid=152 execution_authority=none");
 }
}
