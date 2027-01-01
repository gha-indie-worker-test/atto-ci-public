using Atto.Net.ActorRuntime;
using Location = Atto.Net.ActorRuntime.CarrierTopologyPlan.Location;
static void Check(bool ok) { if (!ok) throw new InvalidOperationException("NUMA rank contract"); }
Location[] l = [new(0,0,10,20,30,0),new(1,0,10,20,30,0),new(2,0,11,20,30,0),
 new(3,0,12,21,30,0),new(4,0,13,22,31,0),new(16,1,10,20,30,1),Location.Unknown];
int[] expected=[0,0,1,2,3,4,4];
for(int i=0;i<l.Length;i++) Check(CarrierTopologyPlan.Tier(l[0],l[i])==expected[i]);
Check(CarrierTopologyPlan.Build([])==null);
Check(CarrierTopologyPlan.Build([new(-1,0,-1,-1,-1,-1)])==null);
Check(CarrierTopologyPlan.Build([new(0,-1,1,-1,-1,-1)])==null);
Check(CarrierTopologyPlan.Build(new Location[513])==null);
Check(CarrierTopologyPlan.Build([Location.Unknown])!.Victim(0,0,0)==null);
long cases=0;
for(int n=2;n<=64;n++){
 var loc=new Location[n];
 for(int i=0;i<n;i++) loc[i]=new(i,i/32,i/2,i/4,i/16,i/32);
 var p=CarrierTopologyPlan.Build(loc)!;
 for(int thief=0;thief<n;thief++)
 foreach(int r in new[]{int.MinValue,int.MinValue+1,-1,0,1,int.MaxValue-1,int.MaxValue})
 foreach(bool global in new[]{false,true}){
  var seen=new bool[n];
  for(int k=0;k<n-1;k++){
   int v=(global?p.GlobalVictim(thief,k,r):p.Victim(thief,k,r))!.Value;
   Check(v>=0&&v<n&&v!=thief&&!seen[v]);seen[v]=true;cases++;
  }
 }
}
for(int n=2;n<=128;n++){
 var loc=new Location[n];Array.Fill(loc,Location.Unknown);
 var p=CarrierTopologyPlan.Build(loc)!;
 for(int thief=0;thief<n;thief++){
  var seen=new bool[n];
  for(int sweep=0;sweep<n;sweep++)
   for(int rank=0;rank<Math.Min(n-1,8);rank++) seen[p.GlobalVictim(thief,rank,sweep)!.Value]=true;
  for(int v=0;v<n;v++) Check(seen[v]==(v!=thief));
 }
}
Console.WriteLine($"NUMA_HOST_PLAN_PASS {cases} rank selections");
// Max-size and signed rotation boundaries: independent BigInteger oracle.
var maxLocations = new Location[512];
Array.Fill(maxLocations, Location.Unknown);
var maxPlan = CarrierTopologyPlan.Build(maxLocations)!;
foreach (int thief in new[]{0,1,255,510,511})
foreach (int rotation in new[]{int.MinValue,-512,-511,-1,0,1,511,512,int.MaxValue})
for(int rank=0;rank<511;rank++) {
    var sum = (System.Numerics.BigInteger)rotation + rank;
    int k = (int)((sum % 511 + 511) % 511);
    int victim = k >= thief ? k+1 : k;
    Check(maxPlan.GlobalVictim(thief,rank,rotation)==victim);
    Check(maxPlan.Victim(thief,rank,rotation)==victim);
}
Check(maxPlan.GlobalVictim(-1,0,0)==null);
Check(maxPlan.Victim(512,0,0)==null);
Check(maxPlan.GlobalVictim(0,511,0)==null);
Check(maxPlan.Victim(0,-1,0)==null);
Console.WriteLine("NUMA_MAX_BOUNDARY_PASS 45990 oracle comparisons");

// Check exact tier ordering, not merely uniqueness, on mixed known/unknown topology.
// Rotate each tier by slicing, independently of the implementation's rotation+rank.
long orderCases=0;
for(int n=2;n<=64;n++){
 var loc=new Location[n];
 for(int i=0;i<n;i++) loc[i]=l[i%l.Length];
 var p=CarrierTopologyPlan.Build(loc)!;
 for(int thief=0;thief<n;thief++){
  var groups=Enumerable.Range(0,5).Select(t=>Enumerable.Range(0,n)
   .Where(j=>j!=thief&&CarrierTopologyPlan.Tier(loc[thief],loc[j])==t).ToArray()).ToArray();
  foreach(int rotation in new[]{int.MinValue,int.MinValue+1,-1,0,1,int.MaxValue-1,int.MaxValue}){
   var oracle=new List<int>();
   foreach(var group in groups){
    if(group.Length==0)continue;
    int start=rotation%group.Length;
    if(start<0)start+=group.Length;
    oracle.AddRange(group.Skip(start));oracle.AddRange(group.Take(start));
   }
   Check(oracle.Count==n-1);
   for(int k=0;k<n-1;k++){Check(p.Victim(thief,k,rotation)==oracle[k]);orderCases++;}
  }
 }
}
Check(orderCases==611520);
var wrapProbe=CarrierTopologyPlan.Build(new[]{l[0],l[1],l[2],l[3]})!;
Check(wrapProbe.Victim(3,2,int.MaxValue-1)==2);
Console.WriteLine($"NUMA_TIER_ORDER_PASS {orderCases} rank selections");
