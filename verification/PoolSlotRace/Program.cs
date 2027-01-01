using L=Ores.Net.Runtime.MultiPoolReservationLedgerV1;
static void Check(bool x){if(!x)throw new Exception("history mismatch");}
static ulong[] Snap(L l){var a=new ulong[2];Check(l.SnapshotInto(a));return a;}
for(int k=0;k<128;k++){
 var l=new L(new ulong[]{2,2},1);Check(l.TryReserveValue(new ulong?[]{1,1},out var old));
 using var gate=new Barrier(4);int clock=-1;var e=new long[4][];var handles=new L.ValueReceipt[2];var live=new bool[2];
 var tasks=Enumerable.Range(0,4).Select(j=>Task.Factory.StartNew(()=>{
  Check(gate.SignalAndWait(TimeSpan.FromSeconds(10)));var start=Interlocked.Increment(ref clock);
  long a=0,b=0;
  if(j==0)a=l.AcknowledgeReclaimValue(old)?1:0;
  else if(j<3){live[j-1]=l.TryReserveValue(j==1?new ulong?[]{2,null}:new ulong?[]{null,2},out handles[j-1]);a=live[j-1]?1:0;}
  else{var v=Snap(l);a=(long)v[0];b=(long)v[1];}
  int end=Interlocked.Increment(ref clock);e[j]=j==3?new long[]{start,end,a,b}:new long[]{start,end,a};
 },CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default)).ToArray();
 Check(Task.WaitAll(tasks,TimeSpan.FromSeconds(15)));
 var final=Snap(l);Check(!l.AcknowledgeReclaimValue(old));Check(Snap(l).SequenceEqual(final));
 for(int j=0;j<2;j++)if(live[j])Check(l.AcknowledgeReclaimValue(handles[j]));
 Check(Snap(l).SequenceEqual(new ulong[2]));
 Console.WriteLine(string.Join(" ",e.SelectMany(x=>x))+" "+final[0]+" "+final[1]);
}
