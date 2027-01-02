using Ores.Net.Runtime;
using L=Ores.Net.Runtime.MultiPoolReservationLedgerV1;
static void Require(bool ok){if(!ok)throw new InvalidOperationException("slot history mismatch");}
static ulong[] Snapshot(L l){var a=new ulong[3];Require(l.SnapshotInto(a));return a;}
int cases=0,denied=0,stale=0,foreignCount=0;
int[][] orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
for(int slots=1;slots<=3;slots++)foreach(var order in orders)for(int mask=0;mask<64;mask++){
 var l=new L(new ulong[]{2,2,2},slots);var foreign=new L(new ulong[]{2,2,2},slots);
 var handles=new L.ValueReceipt[3];var live=new bool[3];var expected=new ulong[3];int occupied=0;
 foreach(int i in order){
  ulong amount=(ulong)((mask>>(2*i))&3);var req=new ulong?[3];req[i]=amount;
  bool fit=amount<=2&&occupied<slots;live[i]=l.TryReserveValue(req,out handles[i]);Require(live[i]==fit);
  if(fit){occupied++;expected[i]=amount;Require(!foreign.AcknowledgeReclaimValue(handles[i]));foreignCount++;}else denied++;
  Require(Snapshot(l).SequenceEqual(expected)&&Snapshot(foreign).SequenceEqual(new ulong[3]));
 }
 foreach(int i in order.Reverse())if(live[i]){Require(l.AcknowledgeReclaimValue(handles[i]));expected[i]=0;Require(Snapshot(l).SequenceEqual(expected));}
 Require(l.TryReserveValue(new ulong?[]{2,2,2},out var next));
 for(int i=0;i<3;i++)if(live[i]){Require(!l.AcknowledgeReclaimValue(handles[i]));stale++;Require(Snapshot(l).SequenceEqual(new ulong[]{2,2,2}));}
 Require(l.AcknowledgeReclaimValue(next));Require(Snapshot(l).SequenceEqual(new ulong[3]));cases++;
}
Require(cases==1152&&denied>0&&stale>0&&foreignCount==stale);
Console.WriteLine($"POOL_SLOT_PERMUTATION_PASS cases={cases} denied={denied} stale={stale} foreign={foreignCount}");
