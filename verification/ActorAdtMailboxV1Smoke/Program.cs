using System;
using System.Threading.Tasks;
using System.Threading;
using Ores.Net.Runtime;
using Wire = Ores.Net.Runtime.ActorAdtDataWireV1;

static void Check(bool ok, string reason) { if (!ok) throw new Exception(reason); }
static void Deny<T>(Action action) where T : Exception
{
    try { action(); } catch (T) { return; }
    throw new Exception("expected rejection");
}
using var box = new ActorAdtMailboxV1(1, 3, 37);
using var other = new ActorAdtMailboxV1(1, 3, 37);
var r = box.CurrentRef;
Wire.Value a = new Wire.SomeOk(42), b = new Wire.SomeOk(-1), none = new Wire.None();
box.SendBatchAtomic(r, new[] { a, b, none });
Check(box.QueuedMessages == 3, "batch count");
Deny<InvalidOperationException>(() => box.Send(r, none));
Deny<InvalidOperationException>(() => box.Send(other.CurrentRef, none));
Check(box.TryReceive(out var first) && first == a, "first");
Check(box.TryReceive(out var second) && second == b, "second");
Check(box.TryReceive(out var third) && third == none, "None not empty");
Check(!box.TryReceive(out _), "empty");
Deny<ArgumentException>(() => box.SendBatchAtomic(r, new Wire.Value[] { a, new Wire.SomeErr(new string('x',257)) }));
Check(box.QueuedMessages == 0, "invalid batch published prefix");
box.Send(r, a);
Deny<InvalidOperationException>(() => box.SendBatchAtomic(r, new[] {a,b}));
Check(box.QueuedMessages == 1, "overbudget batch published prefix");
box.Stop();
Check(!box.TryReceive(out _) && box.QueuedMessages == 0, "stop discard");
Deny<InvalidOperationException>(() => box.Send(r, none));
var fresh = box.Restart();
Deny<InvalidOperationException>(() => box.Send(r, none));
box.Send(fresh, new Wire.SomeErr("é"));
Check(box.TryReceive(out var err) && err == new Wire.SomeErr("é"), "fresh delivery");
using (var typed = new ActorAdtMailboxV1(7, 2, 30))
using (var foreign = new ActorAdtMailboxV1(7, 2, 30))
{
    var old = typed.CurrentRef;
    Check(typed.Poll(old, out var item) == ActorMailbox.PollStatus.OpenEmpty && item is null, "open empty");
    typed.Send(old, none);
    Check(typed.Poll(foreign.CurrentRef, out item) == ActorMailbox.PollStatus.Stale && item is null, "foreign poll");
    Check(typed.QueuedMessages == 1, "foreign poll changed queue");
    Check(typed.Poll(old, out item) == ActorMailbox.PollStatus.Message && item == none, "typed None");
    typed.Send(old, a);
    typed.Stop();
    Check(typed.Poll(old, out item) == ActorMailbox.PollStatus.Closed && item is null, "closed");
    var next = typed.Restart();
    typed.Send(next, b);
    Check(typed.Poll(old, out item) == ActorMailbox.PollStatus.Stale && item is null, "stale poll");
    Check(typed.Poll(next, out item) == ActorMailbox.PollStatus.Message && item == b, "replacement delivery");
    Check(typed.Poll(next, out item) == ActorMailbox.PollStatus.OpenEmpty && item is null, "replacement empty");
}
using var raced = new ActorAdtMailboxV1(2,128,1920);
var rr = raced.CurrentRef;
int admitted = 0;
Parallel.For(0,256,i=>{
    try { raced.Send(rr,new Wire.SomeOk(i)); Interlocked.Increment(ref admitted); }
    catch (InvalidOperationException) { }
});
Check(admitted==128 && raced.QueuedMessages==128,"concurrent capacity");
var seen = new bool[256]; int received=0;
while(raced.TryReceive(out var item)){
    long n = ((Wire.SomeOk)item!).Number;
    Check(n>=0 && n<256 && !seen[(int)n],"duplicate delivery");
    seen[(int)n]=true; received++;
}
Check(received==128 && raced.QueuedMessages==0,"delivery accounting");
box.Dispose(); Deny<ObjectDisposedException>(()=>box.Restart());
Console.WriteLine("NET_ADT_NATIVE_MAILBOX_PASS|batch_atomic=yes|attempts=256|admitted=128|guest=no");

using (var scoped = new ActorAdtScopedReplayMailboxV1(2,2,14,3))
{
    var aId=new ActorAdtScopedReplayMailboxV1.Id(1,1,1,2,1);
    var bId=aId with { Sequence=2 };
    var cId=aId with { Sequence=3 };
    scoped.Send(bId,none); scoped.Send(aId,none);
    Deny<InvalidOperationException>(()=>scoped.Send(cId,none));
    foreach(var wrong in new[]{aId,bId with {Sender=9},bId with {SenderIncarnation=9},bId with {Receiver=9},bId with {ReceiverIncarnation=9}})
    {
        Check(!scoped.ReplayPoll(new(wrong,none),out _) && scoped.QueuedMessages==2,"wrong identity consumed");
    }
    Check(!scoped.ReplayPoll(new(bId,a),out _),"wrong value consumed");
    Check(scoped.ReplayPoll(new(bId,none),out var got)&&got==none,"commit order");
    Deny<InvalidOperationException>(()=>scoped.Send(bId,none));
    scoped.Send(cId,none);
    Check(scoped.ReplayPoll(new(aId,none),out _),"second");
    scoped.Stop();Check(!scoped.ReplayPoll(new(cId,none),out _),"stopped replay");
    scoped.RestartStopped();
    Deny<InvalidOperationException>(()=>scoped.Send(aId,none));
    var freshId=aId with {ReceiverIncarnation=2};scoped.Send(freshId,none);
    Check(scoped.ReplayPoll(new(freshId,none),out _),"replacement");
}
for(int cycle=0;cycle<128;cycle++)
{
    using var scoped=new ActorAdtScopedReplayMailboxV1(2,1,7,1);
    var id=new ActorAdtScopedReplayMailboxV1.Id(1,1,1,2,1);
    scoped.Send(id,none);var expected=scoped.ReplayHead()!;
    int count=0;
    Parallel.Invoke(()=>{if(scoped.ReplayPoll(expected,out _))Interlocked.Increment(ref count);},
                    ()=>{if(scoped.ReplayPoll(expected,out _))Interlocked.Increment(ref count);});
    Check(count==1&&scoped.QueuedMessages==0,"competing replay");
    Deny<InvalidOperationException>(()=>scoped.Send(id with {Sequence=2},none));
}
Console.WriteLine("NET_SCOPED_REPLAY_PASS races=128");
