// Standalone logical layout reference, not CIL lowering or NativeAOT frame proof.
using System;
using System.Linq;
using System.Collections.Generic;
record struct Life(int B,int E,int N,int A);
record Layout(int[] Offsets,int Bytes,int Align);
static class Program {
 static int Up(int n,int a)=>checked((n+a-1)&-a);
 static bool Live(Life x,Life y)=>x.B<y.E&&y.B<x.E;
 static void Check(bool ok){if(!ok)throw new Exception("layout mismatch");}
 static Layout? Plan(Life[] v,int budget){
  if(budget<0||budget>65536||v.Length>256||v.Any(x=>x.B<0||x.E<=x.B||x.N<=0||x.N>65536||x.A<=0||x.A>64||(x.A&(x.A-1))!=0))return null;
  int a=v.Select(x=>x.A).DefaultIfEmpty(1).Max(),peak=0;
  var offsets=Enumerable.Repeat(-1,v.Length).ToArray();var active=new List<int>();
  foreach(int i in Enumerable.Range(0,v.Length).OrderBy(i=>v[i].B).ThenBy(i=>i)){
   var x=v[i];active.RemoveAll(j=>v[j].E<=x.B);active.Sort((i,j)=>offsets[i].CompareTo(offsets[j]));int p=0;
   foreach(int j in active){p=Up(p,x.A);if(p<=offsets[j]&&x.N<=offsets[j]-p)break;p=Math.Max(p,offsets[j]+v[j].N);}
   p=Up(p,x.A);if(p>budget||x.N>budget-p)return null;peak=Math.Max(peak,p+x.N);
   if(Up(peak,a)>budget)return null;offsets[i]=p;active.Add(i);
  }return new Layout(offsets,Up(peak,a),a);
 }
 static Layout? Oracle(Life[] v,int budget){
  int a=v.Select(x=>x.A).DefaultIfEmpty(1).Max(),peak=0;
  var offsets=Enumerable.Repeat(-1,v.Length).ToArray();
  foreach(int i in Enumerable.Range(0,v.Length).OrderBy(i=>v[i].B).ThenBy(i=>i)){
   var x=v[i];int found=-1;
   for(int p=0;p+x.N<=budget;p++){
    if(p%x.A!=0)continue;bool ok=true;
    for(int j=0;j<v.Length;j++)if(offsets[j]>=0&&Live(x,v[j])&&p<offsets[j]+v[j].N&&offsets[j]<p+x.N){ok=false;break;}
    if(ok){found=p;break;}
   }
   if(found<0)return null;offsets[i]=found;peak=Math.Max(peak,found+x.N);
   if((peak+a-1)/a*a>budget)return null;
  }return new Layout(offsets,(peak+a-1)/a*a,a);
 }
 static void Main(){
  var options=new List<Life>();for(int b=0;b<3;b++)for(int e=b+1;e<=3;e++)foreach(int n in new[]{1,3,8})foreach(int a in new[]{1,2,4})options.Add(new Life(b,e,n,a));
  int cases=0,accepted=0,rejected=0;
  foreach(var x in options)foreach(var y in options)foreach(var z in options)foreach(int budget in new[]{0,8,16,32}){
   var v=new[]{x,y,z};var p=Plan(v,budget);var o=Oracle(v,budget);cases++;
   Check((p==null)==(o==null));if(p==null){rejected++;continue;}accepted++;
   Check(o!=null&&p.Bytes==o.Bytes&&p.Align==o.Align&&p.Offsets.SequenceEqual(o.Offsets));
   for(int i=0;i<3;i++){Check(p.Offsets[i]%v[i].A==0&&p.Offsets[i]+v[i].N<=p.Bytes);
    for(int j=0;j<i;j++)if(Live(v[i],v[j]))Check(p.Offsets[i]+v[i].N<=p.Offsets[j]||p.Offsets[j]+v[j].N<=p.Offsets[i]);}
  }
  Check(Plan(new[]{new Life(0,1,65536,64)},65536)?.Bytes==65536);
  Check(Plan(new[]{new Life(0,1,32,16),new Life(1,2,32,16)},32)?.Bytes==32);
  Check(Plan(new[]{new Life(0,2,32,16),new Life(1,2,32,16)},32)==null);
  foreach(var x in new[]{new Life(0,0,1,1),new Life(-1,1,1,1),new Life(0,1,0,1),new Life(0,1,1,3),new Life(0,1,int.MaxValue,1)})Check(Plan(new[]{x},65536)==null);
  Check(Plan(new[]{new Life(0,1,1,64)},63)==null);Check(Plan(Array.Empty<Life>(),65537)==null);
  Check(cases==629856&&accepted==340722&&rejected==289134);
  Console.WriteLine($"AGGREGATE_STACK_LAYOUT_PASS cases={cases} accepted={accepted} rejected={rejected} negatives=8");
 }
}
