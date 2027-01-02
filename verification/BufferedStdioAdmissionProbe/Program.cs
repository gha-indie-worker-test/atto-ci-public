using System;
using System.Text;
using Ores.Net.Runtime;
using static Ores.Net.Runtime.BufferedStdioAdmission;
static void Check(bool b) { if (!b) throw new Exception("stdio admission assertion"); }
Owner a = new(1,1), b = new(1,2);
var q = new BufferedStdioAdmission(4,4,4,8);
Check(q.Admit(a,"123",out _) == Result.Accepted);
Check(q.TakeSink(out var s,out var first) && Encoding.UTF8.GetString(first!)=="123");
Check(q.Admit(a,"XX",out var head)==Result.Pending);
Check(q.Admit(b,"Y",out var tail)==Result.Pending);
Check(!q.Cancel(b,head) && q.Cancel(a,head));
Check(q.TakeReady(a,tail)==Result.Stale && q.TakeReady(b,tail)==Result.Accepted);
Check(q.TakeReady(b,tail)==Result.Stale && !q.Cancel(b,tail));
Check(q.AcceptedBytes==4 && q.FinishSink(s,true)==Result.Accepted);
Check(q.TakeSink(out s,out var last) && Encoding.UTF8.GetString(last!)=="Y");
Check(q.FinishSink(s,true)==Result.Accepted && q.Drained);
Console.WriteLine("PASS: FIFO, byte cap, cancellation and generation");
var x = new BufferedStdioAdmission(1,4,1,4);
var y = new BufferedStdioAdmission(1,4,1,4);
Check(x.Admit(a,"éé",out _)==Result.Accepted && y.Admit(a,"éé",out _)==Result.Accepted);
Check(x.Admit(a,"a",out var tx)==Result.Pending); Check(y.Admit(a,"b",out var ty)==Result.Pending);
Check(tx!=ty && !y.Cancel(a,tx) && y.TakeReady(a,tx)==Result.Stale);
Check(x.TakeSink(out var sx,out _)); Check(y.TakeSink(out var sy,out _));
Check(y.FinishSink(sx,true)==Result.Stale && y.FinishSink(sy,true)==Result.Accepted);
Check(y.Admit(b,"z",out _)==Result.Quota);
y.Retire(a); Check(y.TakeReady(a,ty)==Result.Stale);
Check(y.Admit(b,"z",out var next)==Result.Pending);
y.Retire(a); Check(y.TakeReady(b,next)==Result.Pending);
Check(y.TakeSink(out sy,out _) && y.FinishSink(sy,true)==Result.Accepted);
Check(y.TakeReady(b,next)==Result.Accepted);
x.Abort(); Check(x.TakeReady(a,tx)==Result.Failed && x.AcceptedBytes==4 && !x.Drained);
Check(x.FinishSink(sx,true)==Result.Failed && x.Drained && x.AcceptedBytes==0);
Console.WriteLine("PASS: cross-descriptor replay, bounded ready receipts, retirement and abort");
var z = new BufferedStdioAdmission(1,4,2,2);
Check(z.Admit(a,"😀x",out _)==Result.Oversize);
Check(z.Admit(a,new string((char)0xd800,1),out _)==Result.Invalid);
Check(z.Admit(a,"",out _)==Result.Accepted && z.AcceptedRecords==1);
Check(z.Admit(a,"yy",out var pending)==Result.Pending && z.Admit(b,"z",out _)==Result.Quota);
z.Seal(); Check(z.TakeReady(a,pending)==Result.Closed && z.Admit(b,"z",out _)==Result.Closed);
Check(z.TakeSink(out var sz,out var zero) && zero!.Length==0 && z.FinishSink(sz,true)==Result.Accepted);
Console.WriteLine("PASS: strict UTF-8, empty records, seal and quotas");

// Shared valid Unicode vectors, but owned admission is deliberately distinct
// from the noncommitting immediate paths of JS and Rust.
(string Text, int Bytes)[] vectors = [("",0),("a",1),("é",2),("€",3),("😀",4),("a😀",5),("abcdefgh",8)];
int histories = 0, probes = 0, accepted = 0, pendingCount = 0, quota = 0, oversized = 0;
for (int cap = 1; cap <= 8; cap++)
for (int slots = 1; slots <= 3; slots++)
foreach (var v1 in vectors)
foreach (var v2 in vectors)
foreach (var v3 in vectors)
{
    var host = new BufferedStdioAdmission(slots, cap, 2, cap);
    var queued = new System.Collections.Generic.List<(string Text, int Bytes)>();
    var wait = new System.Collections.Generic.List<((string Text, int Bytes) Value, Ticket Ticket)>();
    int used = 0, waitingBytes = 0;
    foreach (var v in new[]{v1,v2,v3})
    {
        Check(Encoding.UTF8.GetByteCount(v.Text) == v.Bytes);
        Result expected;
        if (v.Bytes > cap) expected = Result.Oversize;
        else if (wait.Count == 0 && queued.Count < slots && (long)used + v.Bytes <= cap)
            expected = Result.Accepted;
        else if (wait.Count >= 2 || (long)waitingBytes + v.Bytes > cap)
            expected = Result.Quota;
        else expected = Result.Pending;
        var result = host.Admit(a,v.Text,out var ticket);
        Check(result == expected);
        if (result == Result.Accepted) { queued.Add(v); used += v.Bytes; accepted++; Check(ticket == default); }
        else if (result == Result.Pending) { wait.Add((v,ticket)); waitingBytes += v.Bytes; pendingCount++; Check(host.TakeReady(a,ticket)==Result.Pending); }
        else { Check(ticket == default); if (result == Result.Quota) quota++; else oversized++; }
        Check(host.AcceptedBytes == used && host.AcceptedRecords == queued.Count);
        Check(host.PendingBytes == waitingBytes && host.PendingRecords == wait.Count && host.RetainedReceipts == 0);
        probes++;
    }
    // Seal rejects pending but retains already accepted records and charges.
    host.Seal();
    Check(host.PendingBytes == 0 && host.PendingRecords == 0 && host.RetainedReceipts == wait.Count);
    foreach (var w in wait) { Check(host.TakeReady(b,w.Ticket)==Result.Stale); Check(host.TakeReady(a,w.Ticket)==Result.Closed); Check(host.TakeReady(a,w.Ticket)==Result.Stale); }
    foreach (var v in queued)
    {
        Check(host.TakeSink(out var st,out var data));
        Check(data!.AsSpan().SequenceEqual(Encoding.UTF8.GetBytes(v.Text)));
        Check(host.AcceptedBytes == used);
        Check(!host.TakeSink(out _,out _));
        Check(host.FinishSink(st,true)==Result.Accepted);
        Check(host.FinishSink(st,true)==Result.Stale);
        used -= v.Bytes;
        Check(host.AcceptedBytes == used);
    }
    Check(host.Drained && host.AcceptedBytes==0 && host.PendingBytes==0 && host.RetainedReceipts==0);
    Check(host.Admit(a,"x",out _)==Result.Closed);
    histories++;
}
Check(histories==8232 && probes==24696 && accepted+pendingCount+quota+oversized==probes);
Console.WriteLine($"NET_STDIO_OWNED_CAPACITY_PASS histories={histories} probes={probes} accepted={accepted} pending={pendingCount} quota={quota} oversized={oversized}");

// Empty open and failed-but-retired queues are not successful shutdown drains.
foreach (string payload in new[]{"","é","abc"})
foreach (bool abort in new[]{false,true})
{
    var drain = new BufferedStdioAdmission(1,4,1,4);
    Check(drain.Drained && drain.ShutdownDrainStatus is null);
    Check(drain.Admit(a,payload,out _)==Result.Accepted);
    Check(drain.TakeSink(out var held,out _));
    drain.Seal(); Check(drain.ShutdownDrainStatus is null && !drain.Drained);
    if(abort){drain.Abort(); Check(drain.ShutdownDrainStatus==Result.Failed);}
    Check(!drain.Drained);
    Check(drain.FinishSink(held,true)==(abort?Result.Failed:Result.Accepted));
    Check(drain.Drained && drain.ShutdownDrainStatus==(abort?Result.Failed:Result.Accepted));
    Check(drain.FinishSink(held,true)==Result.Stale);
}
var emptyDrain = new BufferedStdioAdmission(1,4,1,4);
emptyDrain.Seal(); Check(emptyDrain.ShutdownDrainStatus==Result.Accepted);
Console.WriteLine("NET_STDIO_SHUTDOWN_OBSERVATION_PASS");

// Noncommitting immediate path must agree with owned admission on valid
// immediate records and must not acquire a ticket or mutate on pressure.
int fastHistories=0, fastProbes=0;
for (int cap=1;cap<=8;cap++)
for (int slots=1;slots<=3;slots++)
foreach (var v1 in vectors)
foreach (var v2 in vectors)
foreach (var v3 in vectors)
{
    var fast=new BufferedStdioAdmission(slots,cap,2,cap);
    var owned=new BufferedStdioAdmission(slots,cap,2,cap);
    foreach(var v in new[]{v1,v2,v3})
    {
        var before=(fast.AcceptedBytes,fast.AcceptedRecords,fast.PendingBytes,fast.PendingRecords,fast.RetainedReceipts);
        var expected=v.Bytes>cap?Result.Oversize:before.AcceptedRecords<slots && v.Bytes<=cap-before.AcceptedBytes?Result.Accepted:Result.Pending;
        Check(fast.TryAdmitImmediate(a,v.Text)==expected);
        if(expected==Result.Accepted) Check(owned.Admit(a,v.Text,out var noTicket)==Result.Accepted && noTicket==default);
        else Check(before==(fast.AcceptedBytes,fast.AcceptedRecords,fast.PendingBytes,fast.PendingRecords,fast.RetainedReceipts));
        Check(fast.AcceptedBytes==owned.AcceptedBytes && fast.AcceptedRecords==owned.AcceptedRecords);
        fastProbes++;
    }
    fast.Seal();owned.Seal();
    while(fast.TakeSink(out var ft,out var fb))
    {
        Check(owned.TakeSink(out var ot,out var ob));Check(ft.Id==ot.Id && fb!.AsSpan().SequenceEqual(ob!));
        Check(fast.FinishSink(ft,true)==Result.Accepted && owned.FinishSink(ot,true)==Result.Accepted);
    }
    Check(fast.ShutdownDrainStatus==Result.Accepted && owned.ShutdownDrainStatus==Result.Accepted);
    fastHistories++;
}
Check(fastHistories==8232 && fastProbes==24696);
Console.WriteLine($"NET_STDIO_IMMEDIATE_PASS histories={fastHistories} probes={fastProbes}");
foreach(string blockedPayload in new[]{"","é","😀","full"})
{
    var stdoutQueue=new BufferedStdioAdmission(1,8,2,8);
    var stderrQueue=new BufferedStdioAdmission(1,8,2,8);
    Check(stdoutQueue.TryAdmitImmediate(a,blockedPayload)==Result.Accepted);
    Check(stdoutQueue.TakeSink(out var blocked,out var payload));
    Check(payload!.AsSpan().SequenceEqual(Encoding.UTF8.GetBytes(blockedPayload)));
    Check(stdoutQueue.TryAdmitImmediate(b,"tail")==Result.Pending);
    Check(stdoutQueue.PendingRecords==0 && stdoutQueue.RetainedReceipts==0);
    Check(stdoutQueue.Admit(b,"tail",out var waitTicket)==Result.Pending);
    Check(stderrQueue.TryAdmitImmediate(a,"diag\n")==Result.Accepted);
    Check(stderrQueue.TakeSink(out var diagnostic,out var diag));
    Check(diag!.AsSpan().SequenceEqual(Encoding.UTF8.GetBytes("diag\n")));
    Check(stderrQueue.FinishSink(blocked,true)==Result.Stale);
    Check(stderrQueue.FinishSink(diagnostic,true)==Result.Accepted);
    Check(stderrQueue.Drained && !stdoutQueue.Drained && stdoutQueue.TakeReady(b,waitTicket)==Result.Pending);
    stdoutQueue.Abort();
    Check(stdoutQueue.TakeReady(b,waitTicket)==Result.Failed);
    Check(stdoutQueue.AcceptedBytes==Encoding.UTF8.GetByteCount(blockedPayload) && stdoutQueue.AcceptedRecords==1);
    Check(stderrQueue.TryAdmitImmediate(a,"after\n")==Result.Accepted);
    stderrQueue.Seal();
    Check(stderrQueue.TakeSink(out var after,out _) && stderrQueue.FinishSink(after,true)==Result.Accepted);
    Check(stderrQueue.ShutdownDrainStatus==Result.Accepted);
    Check(stdoutQueue.FinishSink(blocked,true)==Result.Failed && stdoutQueue.Drained);
    Check(stdoutQueue.AcceptedBytes==0);
    Check(stdoutQueue.ShutdownDrainStatus==Result.Failed);
    Check(stdoutQueue.TryAdmitImmediate(a,"late")==Result.Failed);
    Check(stderrQueue.TryAdmitImmediate(a,"late")==Result.Closed);
}
Console.WriteLine("NET_STDIO_INDEPENDENT_DESCRIPTOR_PASS cases=4");

// Pressure must not consume IDs or bypass a larger FIFO head even when the
// tail itself would fit. Cancellation promotes the existing tail only.
foreach(string heldText in new[]{"abc","éa"})
{
    var fifo=new BufferedStdioAdmission(4,4,2,8);
    Check(fifo.TryAdmitImmediate(a,heldText)==Result.Accepted);
    Check(fifo.TakeSink(out var heldId,out _));
    Check(fifo.Admit(a,"XX",out var headId)==Result.Pending);
    for(int attempt=0;attempt<128;attempt++)
        Check(fifo.TryAdmitImmediate(b,"Y")==Result.Pending);
    Check(fifo.PendingRecords==1 && fifo.PendingBytes==2 && fifo.AcceptedBytes==3);
    Check(fifo.Admit(b,"Y",out var tailId)==Result.Pending);
    Check(headId.Id==heldId.Id+1 && tailId.Id==headId.Id+1);
    Check(fifo.TakeReady(b,tailId)==Result.Pending);
    Check(!fifo.Cancel(b,headId) && fifo.Cancel(a,headId));
    Check(fifo.TakeReady(b,tailId)==Result.Accepted && fifo.TakeReady(b,tailId)==Result.Stale);
    Check(fifo.AcceptedBytes==4 && fifo.PendingRecords==0);
    Check(fifo.FinishSink(heldId,true)==Result.Accepted);
    Check(fifo.TakeSink(out var tailSink,out var tailData));
    Check(tailSink.Id==tailId.Id && Encoding.UTF8.GetString(tailData!)=="Y");
    Check(fifo.FinishSink(tailSink,true)==Result.Accepted);
    Check(fifo.TryAdmitImmediate(b,"")==Result.Accepted);
    fifo.Seal();
    Check(fifo.TakeSink(out var emptyId,out var emptyData));
    Check(emptyId.Id==tailId.Id+1 && emptyData!.Length==0);
    Check(fifo.FinishSink(emptyId,true)==Result.Accepted && fifo.ShutdownDrainStatus==Result.Accepted);
}
Console.WriteLine("NET_STDIO_PRESSURE_FIFO_IDENTITY_PASS cases=2 probes=256");

 // Three independent trusted descriptor lanes; rotate the blocked lane.
for(int blockedLane=0;blockedLane<3;blockedLane++)
foreach(bool abort in new[]{false,true})
{
    var lanes=new[]{new BufferedStdioAdmission(1,4,2,8),new BufferedStdioAdmission(1,4,2,8),new BufferedStdioAdmission(1,4,2,8)};
    var blocked=lanes[blockedLane];
    Check(blocked.TryAdmitImmediate(a,"😀")==Result.Accepted);
    Check(blocked.TakeSink(out var physical,out var data));
    Check(Encoding.UTF8.GetString(data!)=="😀");
    Check(blocked.Admit(a,"X",out var drop)==Result.Pending);
    Check(blocked.Admit(b,"é",out var keep)==Result.Pending);
    Check(blocked.Cancel(a,drop));
    for(int i=0;i<3;i++)if(i!=blockedLane)
    {
        var peer=lanes[i];
        Check(peer.TakeReady(b,keep)==Result.Stale && !peer.Cancel(b,keep));
        Check(peer.TryAdmitImmediate(a,"peer")==Result.Accepted);
        Check(peer.TakeSink(out var item,out var bytes));
        Check(Encoding.UTF8.GetString(bytes!)=="peer");
        Check(peer.FinishSink(physical,true)==Result.Stale);
        peer.Seal();Check(peer.FinishSink(item,true)==Result.Accepted);
        Check(peer.ShutdownDrainStatus==Result.Accepted && peer.Drained);
    }
    Check(blocked.AcceptedBytes==4 && blocked.PendingBytes==2);
    if(abort)
    {
        blocked.Abort();Check(blocked.TakeReady(b,keep)==Result.Failed);
        Check(blocked.AcceptedBytes==4 && !blocked.Drained);
        Check(blocked.FinishSink(physical,true)==Result.Failed);
        Check(blocked.ShutdownDrainStatus==Result.Failed);
    }
    else
    {
        Check(blocked.FinishSink(physical,true)==Result.Accepted);
        Check(blocked.TakeReady(b,keep)==Result.Accepted);
        blocked.Seal();Check(blocked.TakeSink(out var lastTicket,out var lastBytes));
        Check(Encoding.UTF8.GetString(lastBytes!)=="é");
        Check(blocked.FinishSink(lastTicket,true)==Result.Accepted);
        Check(blocked.ShutdownDrainStatus==Result.Accepted);
    }
    Check(blocked.Drained && blocked.AcceptedBytes==0 && blocked.PendingBytes==0);
}
Console.WriteLine("NET_STDMETA_THREE_LANE_PASS cases=6");

foreach(bool dedicated in new[]{false,true})
{
    var router=new BufferedStdioOutputs(dedicated,1,4,2,8);
    var output=router.Queue(BufferedStdioOutputs.Endpoint.Out);
    var error=router.Queue(BufferedStdioOutputs.Endpoint.Err);
    var metadata=router.Queue(BufferedStdioOutputs.Endpoint.Meta);
    Check(ReferenceEquals(error,metadata)==!dedicated);
    Check(metadata.TryAdmitImmediate(a,"😀")==Result.Accepted);
    Check(metadata.TakeSink(out var active,out _));
    Check(output.TryAdmitImmediate(a,"out")==Result.Accepted);
    Check(error.Admit(b,"é",out var waiting)==(dedicated?Result.Accepted:Result.Pending));
    if(!dedicated)
    {
        Check(metadata.TryAdmitImmediate(a,"x")==Result.Pending);
        Check(error.AcceptedBytes==4 && error.PendingBytes==2);
        Check(output.TakeReady(b,waiting)==Result.Stale && !output.Cancel(b,waiting));
        Check(metadata.FinishSink(active,true)==Result.Accepted);
        Check(error.TakeReady(b,waiting)==Result.Accepted);
    }
    else
    {
        metadata.Abort();Check(metadata.AcceptedBytes==4 && !metadata.Drained);
        Check(error.FinishSink(active,true)==Result.Stale);
        Check(metadata.FinishSink(active,true)==Result.Failed);
    }
    Check(error.TakeSink(out var item,out var bytes) && Encoding.UTF8.GetString(bytes!)=="é");
    Check(error.FinishSink(item,true)==Result.Accepted);
    Check(output.TakeSink(out var ordinary,out var plain) && Encoding.UTF8.GetString(plain!)=="out");
    Check(output.FinishSink(ordinary,true)==Result.Accepted);
    int physical=0;router.EachPhysical(_=>physical++);Check(physical==(dedicated?3:2));
    router.Seal();
    Check(output.ShutdownDrainStatus==Result.Accepted && error.ShutdownDrainStatus==Result.Accepted);
    Check(metadata.ShutdownDrainStatus==(dedicated?Result.Failed:Result.Accepted));
    Check(metadata.TryAdmitImmediate(a,"late")== (dedicated?Result.Failed:Result.Closed));
}
Console.WriteLine("NET_STDMETA_ROUTER_PASS cases=2");
