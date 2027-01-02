using L=Ores.Net.Runtime.MultiPoolReservationLedgerV1;
for(int r=0;r<192;r++){
 var a=new L([8UL,8UL],2);var b=new L([8UL,8UL],2);
 if(!a.TryReserveValue([1,0],out var old)||!a.TryReserveValue([0,2],out _)||!b.TryReserveValue([3,0],out _)||!b.TryReserveValue([0,4],out _))throw new InvalidOperationException();
 int pre=r%3==1?0:r%3==2?3:-1;
 using var gate=new Barrier(pre<0?5:4);int clock=0;
 var events=new (int start,int end,int ok,ulong x,ulong y)[5];
 void Call(int op){
  int start=Interlocked.Increment(ref clock);
  if(op!=pre)gate.SignalAndWait();
  bool ok;ulong x=0,y=0;
  if(op<2)ok=a.AcknowledgeReclaimValue(old);
  else if(op==2)ok=b.AcknowledgeReclaimValue(old);
  else if(op==3)ok=a.TryReserveValue([2,1],out _);
  else{var s=new ulong[2];ok=a.SnapshotInto(s);x=s[0];y=s[1];}
  events[op]=(start,Interlocked.Increment(ref clock),ok?1:0,x,y);
 }
 if(pre>=0)Call(pre);
 var threads=new List<Thread>();
 for(int i=0;i<5;i++)if(i!=pre){int op=i;var t=new Thread(()=>Call(op));threads.Add(t);t.Start();}
 foreach(var t in threads)t.Join();
 for(int i=0;i<5;i++){var e=events[i];Console.WriteLine($"{r} {i} {e.start} {e.end} {e.ok} {e.x} {e.y}");}
 var ax=new ulong[2];var bx=new ulong[2];if(!a.SnapshotInto(ax)||!b.SnapshotInto(bx))throw new InvalidOperationException();
 Console.WriteLine($"F {r} {ax[0]} {ax[1]} {bx[0]} {bx[1]}");
}
