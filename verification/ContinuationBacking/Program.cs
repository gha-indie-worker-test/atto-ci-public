using System;
using System.Threading.Tasks;
using Ores.Net.Runtime;
static class Program {
 static void Need(bool b){if(!b)throw new Exception("continuation backing");}
 static void Debt(MultiPoolReservationLedgerV1 l,ulong a,ulong b){Span<ulong> x=stackalloc ulong[2];Need(l.SnapshotInto(x)&&x[0]==a&&x[1]==b);}
 static async Task Main(){
  var l=new MultiPoolReservationLedgerV1(new ulong[]{16,8},2);
  int cancelled=0,resumed=0;
  for(int n=0;n<256;n++){
   using var a=ContinuationBackingV1.TryOpen(l,new ulong?[]{16,null})??throw new Exception();
   using var b=ContinuationBackingV1.TryOpen(l,new ulong?[]{null,8})??throw new Exception();
   var started=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
   var gate=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
   ContinuationBackingV1.IExecutionView? escaped=null;
   bool fail=n%2==0;
   var run=a.TryInvoke(async view=>{
    escaped=view;Need(view.Read(0,0)==0);view.Write(0,0,42);started.SetResult();
    await gate.Task.ConfigureAwait(false);Need(view.Read(0,0)==42);
    if(fail)throw new OperationCanceledException();view.Write(0,15,91);
   });
   await started.Task;Need(!run.IsCompleted&&a.TryRead() is null&&!await a.TryInvoke(_=>Task.CompletedTask));
   Need(a.Stop()&&!a.Retired&&!a.Stop());Debt(l,16,8);Need(ContinuationBackingV1.TryOpen(l,new ulong?[]{1,null}) is null);
   Need(b.Stop()&&b.Retired);Debt(l,16,0);
   using(var peer=ContinuationBackingV1.TryOpen(l,new ulong?[]{null,8})??throw new Exception()){Need(peer.Stop());}
   gate.SetResult();
   try{Need(await run&&!fail);resumed++;}catch(OperationCanceledException){Need(fail);cancelled++;}
   Need(a.Retired);Debt(l,0,0);
   try{escaped!.Read(0,0);throw new Exception("stale");}catch(ObjectDisposedException){}
   using var c=ContinuationBackingV1.TryOpen(l,new ulong?[]{16,8})??throw new Exception();
   Need(await c.TryInvoke(v=>{Need(v.Read(0,0)==0);v.Write(0,0,23);return Task.CompletedTask;}));
   var r=c.TryRead()??throw new Exception();var s=c.TryRead()??throw new Exception();
   Need(!await c.TryInvoke(_=>Task.CompletedTask)&&c.Stop()&&!c.Retired&&c.TryRead() is null);
   await Task.Run(()=>{Need(r.Read(0,0)==23);r.Dispose();r.Dispose();});
   Debt(l,16,8);Need(s.Read(0,0)==23);s.Dispose();Need(c.Retired);Debt(l,0,0);
  }
  Need(cancelled==128&&resumed==128);
  Console.WriteLine("NET_CONTINUATION_BACKING_PASS histories=256 cancelled=128 resumed=128 borrow_pairs=256");
 }
}
