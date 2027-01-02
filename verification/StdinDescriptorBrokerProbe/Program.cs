using System;
using System.Text;
using Ores.Net.Runtime;
using A = Ores.Net.Runtime.StdinDescriptorBroker.Action;
using C = Ores.Net.Runtime.StdinDescriptorBroker.Completion;
using S = Ores.Net.Runtime.StdinLeaseHost.Status;
using K = Ores.Net.Runtime.StdinLeaseHost.Kind;

static void Check(bool ok) { if (!ok) throw new Exception("broker invariant"); }
static void ActualPipe()
{
    using var pipe=Console.OpenStandardInput();
    var broker=new StdinDescriptorBroker(8,2);var old=broker.Acquire(K.Read).Token;
    Check(broker.Request(old).Status==S.Pending);var first=broker.Drive();Check(first.Action==A.ReadChunk);
    Check(broker.Cancel(old));var active=broker.Acquire(K.Stream).Token;
    Check(broker.Request(active).Status==S.Pending&&broker.Drive().Action==A.Idle);
    byte[] buf=new byte[2];int count=pipe.Read(buf);Check(count>0);
    Check(broker.CompleteChunk(first.Ticket,buf[..count])==C.Accepted);
    string[] expected={"😀","","x\r"};int seen=0;
    for(int i=0;i<32;i++)
    {
        var d=broker.Drive();
        if(d.Action==A.ReadChunk)
        {
            count=pipe.Read(buf);Check(broker.CompleteChunk(d.Ticket,count==0?null:buf[..count])==C.Accepted);continue;
        }
        Check(d.Action==A.Published);var r=broker.Poll(active);
        if(r.Status==S.Eof){Check(seen==3);broker.Revoke();Check(broker.Quiescent);Console.WriteLine("PASS actual broker OS pipe with cancelled first read");return;}
        Check(r.Status==S.Record&&seen<3&&r.Record==expected[seen++]);Check(broker.Request(active).Status==S.Pending);
    }
    throw new Exception("pipe did not finish");
}
if(args.Length>0){ActualPipe();return;}
byte[] input = Encoding.UTF8.GetBytes("😀\r\n\nlast");
for (int cut = 1; cut < 6; cut++)
{
    var b = new StdinDescriptorBroker(8, 16); var a = b.Acquire(K.Stream).Token;
    Check(b.Request(a).Status == S.Pending); var t = b.Drive(); Check(t.Action == A.ReadChunk);
    Check(b.Drive().Action == A.Idle && b.Cancel(a));
    byte[] prefix = input[..cut]; Check(b.CompleteChunk(t.Ticket, prefix) == C.Accepted); Array.Fill(prefix, (byte)99);
    Check(b.Drive().Action == A.Idle && b.RetainedBytes == cut);
    var s = b.Acquire(K.Stream).Token; Check(b.Request(s).Status == S.Pending);
    var u = b.Drive(); Check(u.Action == A.ReadChunk && u.Ticket != t.Ticket);
    Check(b.CompleteChunk(t.Ticket, new byte[]{10}) == C.Stale);
    Check(b.CompleteChunk(u.Ticket, input[cut..]) == C.Accepted);
    Check(b.Drive().Action == A.Published && b.Poll(a).Status == S.StaleLease);
    var r = b.Poll(s); Check(r.Status == S.Record && r.Record == "😀");
    Check(b.Request(s).Status == S.Pending && b.Drive().Action == A.Published);
    r = b.Poll(s); Check(r.Status == S.Record && r.Record == "");
    Check(b.Request(s).Status == S.Pending); var v = b.Drive(); Check(v.Action == A.ReadChunk);
    Check(b.CompleteChunk(v.Ticket, null) == C.Accepted && b.Drive().Action == A.Published);
    r = b.Poll(s); Check(r.Status == S.Record && r.Record == "last");
    Check(b.Request(s).Status == S.Pending && b.Drive().Action == A.Published && b.Poll(s).Status == S.Eof);
    b.Revoke(); Check(b.Quiescent && b.RetainedBytes == 0);
}
var x = new StdinDescriptorBroker(8,4); var y = new StdinDescriptorBroker(8,4);
var lx = x.Acquire(K.Read).Token; var ly = y.Acquire(K.Read).Token;
x.Request(lx); y.Request(ly); var p = x.Drive(); var q = y.Drive(); Check(p.Ticket != q.Ticket);
Check(x.CompleteChunk(q.Ticket,new byte[]{10}) == C.Stale);
x.Revoke(); Check(!x.Quiescent); Check(x.CompleteChunk(p.Ticket,input) == C.Accepted && x.Quiescent);
Check(y.CompleteChunk(q.Ticket,input) == C.Accepted && y.Poll(ly).Status == S.SourceFailure);
y.Revoke(); Check(y.Quiescent);
var z = new StdinDescriptorBroker(8,8); var l = z.Acquire(K.Read).Token; z.Request(l); var c = z.Drive();
Check(z.CompleteChunk(c.Ticket,new byte[]{65}) == C.Accepted); z.Revoke(); Check(z.Quiescent && z.RetainedBytes == 0);
foreach (var (bytes,error) in new (byte[],S)[]{(new byte[]{255,10,115,101,99,114,101,116},S.InvalidRecord),(Array.Empty<byte>(),S.SourceFailure),(new byte[9],S.SourceFailure)})
{
    var bad = new StdinDescriptorBroker(8,8); var k = bad.Acquire(K.Read).Token; bad.Request(k); var w = bad.Drive();
    Check(bad.CompleteChunk(w.Ticket,bytes) == C.Accepted);
    if (error == S.InvalidRecord) Check(bad.Drive().Action == A.Published);
    Check(bad.RetainedBytes==0);
    Check(bad.Poll(k).Status == error && bad.Request(bad.Acquire(K.Read).Token).Status == error);
    bad.Revoke(); Check(bad.Quiescent);
}
Console.WriteLine("PASS 5 split/cancel histories, defensive copies, cross/stale tickets, EOF, revoke, quota, sticky UTF-8");

static void ContinuationGate()
{
    foreach(bool retiredFirst in new[]{false,true})
    {
        var g=new StdinReadContinuation(8,8);var foreign=new StdinReadContinuation(8,8);
        var a=g.Begin();var l=a.Token;var p=g.Drive();
        Check(a.Result.Status==S.Pending&&p.Action==A.ReadChunk);
        var other=foreign.Begin().Token;Check(!g.Retire(other)&&g.Dispatch(other).Status==S.StaleLease);
        Check(g.Begin().Result.Status==S.ReadBusy);
        if(retiredFirst)Check(g.Retire(l)&&g.Dispatch(l).Status==S.Pending);
        Check(g.CompleteChunk(p.Ticket,new byte[]{65,10,66,10})==C.Accepted&&g.Drive().Action==A.Published);
        if(!retiredFirst)Check(g.Dispatch(l).Status==S.Pending&&g.Retire(l));
        var r=g.Dispatch(l);Check(r.Status==S.Record&&r.Record=="A");
        Check(g.Dispatch(l).Status==S.StaleLease&&!g.Retire(l));
        var b=g.Begin();Check(b.Result.Status==S.Pending&&g.Drive().Action==A.Published&&g.Retire(b.Token));
        r=g.Dispatch(b.Token);Check(r.Status==S.Record&&r.Record=="B");
        var e=g.Begin();var q=g.Drive();Check(q.Action==A.ReadChunk&&g.Retire(e.Token));
        Check(g.CompleteChunk(q.Ticket,null)==C.Accepted&&g.Drive().Action==A.Published);
        Check(g.Dispatch(e.Token).Status==S.Eof&&g.Begin().Result.Status==S.Eof);
    }
    foreach(bool published in new[]{false,true})
    {
        var g=new StdinReadContinuation(8,8);var a=g.Begin();var p=g.Drive();
        if(published)Check(g.CompleteChunk(p.Ticket,new byte[]{88,10})==C.Accepted&&g.Drive().Action==A.Published);
        Check(g.Abandon(a.Token)&&g.Dispatch(a.Token).Status==S.StaleLease);
        Check(g.Begin().Result.Status==S.ReadBusy&&g.Retire(a.Token));
        var b=g.Begin();
        if(published)Check(b.Result.Status==S.Record&&b.Result.Record=="X");
        else{
            Check(b.Result.Status==S.Pending&&g.Drive().Action==A.Idle);
            Check(g.CompleteChunk(p.Ticket,new byte[]{88,10})==C.Accepted&&g.Drive().Action==A.Published);
            Check(g.Retire(b.Token));var r=g.Dispatch(b.Token);Check(r.Status==S.Record&&r.Record=="X");
        }
    }
    foreach(bool carrierFirst in new[]{false,true})
    {
        var g=new StdinReadContinuation(8,8);var a=g.Begin();var p=g.Drive();g.Revoke();
        Check(!g.Quiescent&&g.Dispatch(a.Token).Status==S.StaleLease);
        if(carrierFirst)Check(g.Retire(a.Token)&&!g.Quiescent);
        Check(g.CompleteChunk(p.Ticket,new byte[]{65})==C.Accepted);
        if(!carrierFirst)Check(!g.Quiescent&&g.Retire(a.Token));
        Check(g.Quiescent&&g.Begin().Result.Status==S.Revoked);
    }
    {
        var g=new StdinReadContinuation(8,8);var a=g.Begin();var p=g.Drive();
        Check(g.Retire(a.Token)&&g.CompleteChunk(p.Ticket,null,true)==C.Accepted);
        Check(g.Dispatch(a.Token).Status==S.SourceFailure&&g.Dispatch(a.Token).Status==S.StaleLease);
        Check(g.Begin().Result.Status==S.SourceFailure);
    }
    Console.WriteLine("PASS continuation gate: both orders, cross/stale token, abandonment, EOF, transport failure, revoke");
}
ContinuationGate();

static void LevelWake()
{
    foreach(bool first in new[]{false,true})foreach(int outcome in new[]{0,1,2,3})
    {
        var g=new StdinReadContinuation(8,8);var a=g.Begin();var p=g.Drive();Check(g.WakeToken is null);
        if(first)Check(g.Retire(a.Token)&&g.WakeToken is null);
        byte[]? data=outcome==0?new byte[]{88,10}:outcome==3?new byte[]{255,10}:null;
        Check(g.CompleteChunk(p.Ticket,data,outcome==2)==C.Accepted);
        if(outcome!=2)Check(g.WakeToken is null&&g.Drive().Action==A.Published);
        if(!first)Check(g.WakeToken is null&&g.Retire(a.Token));
        Check(g.WakeToken==a.Token&&g.WakeToken==a.Token);
        Check(g.CompleteChunk(p.Ticket,null)==C.Stale&&g.WakeToken==a.Token);
        Check(g.Dispatch(a.Token).Status==(outcome==0?S.Record:outcome==1?S.Eof:outcome==2?S.SourceFailure:S.InvalidRecord));
        Check(g.WakeToken is null&&g.Dispatch(a.Token).Status==S.StaleLease);
    }
    var gate=new StdinReadContinuation(8,8);var old=gate.Begin();var ticket=gate.Drive();Check(gate.Retire(old.Token));
    Check(gate.CompleteChunk(ticket.Ticket,new byte[]{88,10})==C.Accepted&&gate.Drive().Action==A.Published&&gate.WakeToken==old.Token);
    Check(gate.Abandon(old.Token)&&gate.WakeToken is null);var next=gate.Begin();Check(next.Result.Status==S.Record&&next.Result.Record=="X");
    Console.WriteLine("PASS level wake token: terminal callbacks, repeated observation, abandonment");
}
LevelWake();

static void QueuedWakeAuthority()
{
    foreach(int outcome in new[]{0,1,2})
    {
        var g=new StdinReadContinuation(8,8);var a=g.Begin();var p=g.Drive();Check(g.Retire(a.Token));
        Check(g.CompleteChunk(p.Ticket,outcome==0?new byte[]{88,10}:null,outcome==2)==C.Accepted);
        if(outcome!=2)Check(g.Drive().Action==A.Published);
        Check(g.WakeToken==a.Token);
        g.Revoke();Check(g.WakeToken is null&&g.Quiescent);
        Check(g.Dispatch(a.Token).Status==S.StaleLease&&!g.Retire(a.Token));
        Check(g.Begin().Result.Status==S.Revoked);
    }
    var gate=new StdinReadContinuation(8,8);var old=gate.Begin();var ticket=gate.Drive();Check(gate.Retire(old.Token));
    Check(gate.CompleteChunk(ticket.Ticket,new byte[]{65,10,66,10})==C.Accepted&&gate.Drive().Action==A.Published);
    Check(gate.WakeToken==old.Token&&gate.Dispatch(old.Token).Record=="A");
    var next=gate.Begin();Check(next.Result.Status==S.Pending&&gate.Drive().Action==A.Published&&gate.Retire(next.Token));
    Check(gate.Dispatch(old.Token).Status==S.StaleLease&&!gate.Retire(old.Token)&&gate.WakeToken==next.Token);
    Check(gate.Dispatch(next.Token).Record=="B");gate.Revoke();Check(gate.Quiescent);
    Console.WriteLine("PASS queued wake revocation and successor authority");
}
QueuedWakeAuthority();

static void PersistentStreamGate()
{
    var g=new StdinStreamContinuation(8,16);var other=new StdinStreamContinuation(8,16);
    var s=g.Open();Check(s.Status==S.Ok);var a=g.Next(s.Token);Check(a.Result.Status==S.Pending);
    var fo=other.Next(other.Open().Token);Check(!g.Retire(fo.Token)&&g.Dispatch(fo.Token).Status==S.StaleLease);
    var p=g.Drive();Check(p.Action==A.ReadChunk&&g.Next(s.Token).Result.Status==S.ReadBusy);
    Check(g.CompleteChunk(p.Ticket,new byte[]{65,10,66,10,67,10})==C.Accepted&&g.Drive().Action==A.Published);
    Check(g.WakeToken is null&&g.Retire(a.Token)&&g.WakeToken==a.Token);
    Check(g.Dispatch(a.Token).Record=="A");
    var b=g.Next(s.Token);Check(b.Result.Status==S.Pending&&b.Token!=a.Token);
    Check(!g.Retire(a.Token)&&g.Dispatch(a.Token).Status==S.StaleLease);
    Check(g.Retire(b.Token)&&g.Drive().Action==A.Published&&g.WakeToken==b.Token);
    Check(g.Dispatch(a.Token).Status==S.StaleLease&&g.Dispatch(b.Token).Record=="B");
    var c=g.Next(s.Token);Check(c.Result.Status==S.Pending&&g.Drive().Action==A.Published);
    Check(g.Close(s.Token)&&g.Open().Status==S.ReadBusy&&g.Dispatch(c.Token).Status==S.StaleLease);
    Check(g.Retire(c.Token));var next=g.Open();Check(next.Status==S.Ok);
    Check(!g.Close(s.Token)&&g.Next(s.Token).Result.Status==S.StaleLease);
    Check(g.Next(next.Token).Result.Record=="C");
    var e=g.Next(next.Token);Check(e.Result.Status==S.Pending&&g.Retire(e.Token));var q=g.Drive();
    Check(g.CompleteChunk(q.Ticket,null)==C.Accepted&&g.Drive().Action==A.Published);
    Check(g.Dispatch(e.Token).Status==S.Eof&&g.Next(next.Token).Result.Status==S.StaleLease);
    Check(g.Next(g.Open().Token).Result.Status==S.Eof);g.Revoke();Check(g.Quiescent);
    other.Revoke();Check(other.Retire(fo.Token)&&other.Quiescent);
    foreach(bool first in new[]{false,true}){
        var x=new StdinStreamContinuation(8,8);var l=x.Open();var op=x.Next(l.Token);var t=x.Drive();
        x.Revoke();Check(!x.Quiescent&&x.Dispatch(op.Token).Status==S.StaleLease);
        if(first)Check(x.Retire(op.Token)&&!x.Quiescent);
        Check(x.CompleteChunk(t.Ticket,new byte[]{88,10})==C.Accepted);
        if(!first)Check(!x.Quiescent&&x.Retire(op.Token));
        Check(x.Quiescent&&x.Open().Status==S.Revoked);
    }
    foreach(bool first in new[]{false,true}){
        var x=new StdinStreamContinuation(8,8);var l=x.Open();var op=x.Next(l.Token);var t=x.Drive();
        if(first)Check(x.Retire(op.Token));
        Check(x.CompleteChunk(t.Ticket,null,true)==C.Accepted);
        if(!first)Check(x.Retire(op.Token));
        Check(x.WakeToken==op.Token&&x.Dispatch(op.Token).Status==S.SourceFailure);
        Check(x.Next(l.Token).Result.Status==S.StaleLease);x.Revoke();Check(x.Quiescent);
    }
    Console.WriteLine("PASS persistent stream gate: FIFO, exact demand identity, terminal and dual retirement");
}
PersistentStreamGate();

static void StreamDemandCancellation()
{
    for(int order=0;order<3;order++)for(int outcome=0;outcome<4;outcome++){
        var g=new StdinStreamContinuation(8,16);var other=new StdinStreamContinuation(8,8);
        var l=g.Open();var op=g.Next(l.Token);var p=g.Drive();var foreign=other.Next(other.Open().Token);
        Check(!g.Abandon(foreign.Token)&&!g.Abandon(null));
        byte[]? bytes=outcome==0?new byte[]{88,10,89,10}:outcome==3?new byte[]{255,10}:null;
        if(order!=0){Check(g.CompleteChunk(p.Ticket,bytes,outcome==2)==C.Accepted);
            if(outcome!=2)Check(g.Drive().Action==A.Published);}
        if(order==2)Check(g.Retire(op.Token)&&g.WakeToken==op.Token);
        Check(g.Abandon(op.Token)&&!g.Abandon(op.Token)&&g.WakeToken is null);
        Check(g.Dispatch(op.Token).Status==S.StaleLease);
        if(order!=2)Check(g.Next(l.Token).Result.Status==S.ReadBusy&&g.Retire(op.Token));
        Check(g.Open().Status==S.ConsumerBusy);
        if(order==0)Check(g.Drive().Action==A.Idle&&g.CompleteChunk(p.Ticket,bytes,outcome==2)==C.Accepted);
        var next=g.Next(l.Token);var result=next.Result;
        if(result.Status==S.Pending){
            Check(next.Token!=op.Token&&g.Retire(next.Token)&&g.Drive().Action==A.Published);
            Check(g.WakeToken==next.Token&&!g.Abandon(op.Token));
            result=g.Dispatch(next.Token);Check(!g.Abandon(next.Token));
        }
        Check(result.Status==(outcome==0?S.Record:outcome==1?S.Eof:outcome==2?S.SourceFailure:S.InvalidRecord));
        if(outcome==0){
            Check(result.Record=="X");var tail=g.Next(l.Token);
            Check(tail.Result.Status==S.Pending&&g.Retire(tail.Token)&&g.Drive().Action==A.Published);
            Check(g.Dispatch(tail.Token).Record=="Y"&&g.Close(l.Token));
        }else Check(g.Next(l.Token).Result.Status==S.StaleLease);
        Check(g.CompleteChunk(p.Ticket,null)==C.Stale);g.Revoke();Check(g.Quiescent);
        other.Revoke();Check(other.Retire(foreign.Token)&&other.Quiescent);
    }
    foreach(bool revoke in new[]{false,true}){
        var g=new StdinStreamContinuation(8,8);var l=g.Open();var op=g.Next(l.Token);var p=g.Drive();Check(g.Abandon(op.Token));
        if(revoke)g.Revoke();else Check(g.Close(l.Token));
        Check(!g.Quiescent&&g.Open().Status==S.ReadBusy&&g.Retire(op.Token));
        Check(g.CompleteChunk(p.Ticket,new byte[]{88,10})==C.Accepted);
        if(!revoke){var n=g.Next(g.Open().Token);Check(n.Result.Status==S.Pending&&g.Retire(n.Token));
            Check(g.Drive().Action==A.Published&&g.Dispatch(n.Token).Record=="X");g.Revoke();}
        Check(g.Quiescent);
    }
    Console.WriteLine("PASS per-demand stream cancellation: 12 outcome/order cases and close/revoke fences");
}
StreamDemandCancellation();

static void HeldStreamSelection()
{
    for(int outcome=0;outcome<4;outcome++){
        var g=new StdinStreamContinuation(8,16);var l=g.Open();
        var a=g.ReserveNext(l.Token);Check(a.Result.Status==S.Pending&&a.Token is not null);
        var p=g.Drive();Check(p.Action==A.ReadChunk);
        byte[]? bytes=outcome==0?new byte[]{88,10,89,10}:outcome==3?new byte[]{255,10}:null;
        Check(g.CompleteChunk(p.Ticket,bytes,outcome==2)==C.Accepted);
        if(outcome!=2)Check(g.Drive().Action==A.Published);
        Check(g.Retire(a.Token)&&g.WakeToken==a.Token&&g.Abandon(a.Token));
        var b=g.ReserveNext(l.Token);Check(b.Result.Status==S.Pending&&b.Token!=a.Token&&g.WakeToken is null);
        Check(g.Dispatch(b.Token).Status==S.Pending&&g.Drive().Action==A.Idle);
        Check(g.Next(l.Token).Result.Status==S.ReadBusy&&g.ReserveNext(l.Token).Result.Status==S.ReadBusy);
        Check(g.Retire(b.Token)&&g.WakeToken==b.Token&&g.Abandon(b.Token));
        Check(g.Dispatch(b.Token).Status==S.StaleLease);
        var c=g.ReserveNext(l.Token);Check(c.Result.Status==S.Pending&&c.Token!=b.Token);
        Check(!g.Abandon(a.Token)&&!g.Retire(b.Token)&&g.Retire(c.Token));
        Check(g.WakeToken==c.Token&&g.Dispatch(b.Token).Status==S.StaleLease);
        var r=g.Dispatch(c.Token);Check(r.Status==(outcome==0?S.Record:outcome==1?S.Eof:outcome==2?S.SourceFailure:S.InvalidRecord));
        Check(g.Dispatch(c.Token).Status==S.StaleLease);
        if(outcome==0){Check(r.Record=="X");var d=g.Next(l.Token);
            Check(d.Result.Status==S.Pending&&g.Retire(d.Token)&&g.Drive().Action==A.Published);
            Check(g.Dispatch(d.Token).Record=="Y"&&g.Close(l.Token));
        }else Check(g.ReserveNext(l.Token).Result.Status==S.StaleLease);
        g.Revoke();Check(g.Quiescent);
    }
    Console.WriteLine("PASS held stream selection: staged record and terminal outcomes remain unconsumed until commit");
}
HeldStreamSelection();

static void HeldSelectTwoDescriptorLoserRetirement()
{
    for(int outcome=0;outcome<4;outcome++)foreach(bool retireFirst in new[]{false,true}){
        var winner=new StdinStreamContinuation(8,16);var loser=new StdinStreamContinuation(8,16);
        var wl=winner.Open();var ll=loser.Open();
        var w=winner.ReserveNext(wl.Token);var old=loser.ReserveNext(ll.Token);
        Check(w.Result.Status==S.Pending&&old.Result.Status==S.Pending);
        var wp=winner.Drive();var lp=loser.Drive();
        Check(wp.Action==A.ReadChunk&&lp.Action==A.ReadChunk);
        Check(loser.CompleteChunk(wp.Ticket,null)==C.Stale);
        Check(winner.Dispatch(old.Token).Status==S.StaleLease);
        Check(winner.Retire(w.Token));
        Check(winner.CompleteChunk(wp.Ticket,new byte[]{87,10})==C.Accepted&&winner.Drive().Action==A.Published);
        Check(winner.Dispatch(w.Token).Record=="W");
        Check(loser.Abandon(old.Token)&&loser.Dispatch(old.Token).Status==S.StaleLease);
        Check(loser.ReserveNext(ll.Token).Result.Status==S.ReadBusy);
        byte[]? bytes=outcome==0?new byte[]{88,10}:outcome==3?new byte[]{255,10}:null;
        if(retireFirst)Check(loser.Retire(old.Token));
        else{Check(loser.CompleteChunk(lp.Ticket,bytes,outcome==2)==C.Accepted);Check(loser.Drive().Action==A.Idle);
            Check(loser.ReserveNext(ll.Token).Result.Status==S.ReadBusy&&loser.Retire(old.Token));}
        var next=loser.ReserveNext(ll.Token);Check(next.Result.Status==S.Pending&&next.Token!=old.Token);
        if(retireFirst){Check(loser.Drive().Action==A.Idle);Check(loser.CompleteChunk(lp.Ticket,bytes,outcome==2)==C.Accepted);}
        Check(loser.WakeToken is null&&loser.Dispatch(next.Token).Status==S.Pending);
        Check(!loser.Retire(old.Token)&&!loser.Abandon(old.Token));
        if(outcome!=2)Check(loser.Drive().Action==A.Published);
        Check(loser.Retire(next.Token)&&loser.WakeToken==next.Token);
        var result=loser.Dispatch(next.Token);
        Check(result.Status==(outcome==0?S.Record:outcome==1?S.Eof:outcome==2?S.SourceFailure:S.InvalidRecord));
        if(outcome==0)Check(result.Record=="X");
        Check(loser.Dispatch(next.Token).Status==S.StaleLease&&loser.CompleteChunk(lp.Ticket,null)==C.Stale);
        winner.Revoke();loser.Revoke();Check(winner.Quiescent&&loser.Quiescent);
    }
    foreach(bool carrierFirst in new[]{false,true}){
        var g=new StdinStreamContinuation(8,8);var l=g.Open();var op=g.ReserveNext(l.Token);var p=g.Drive();
        Check(op.Result.Status==S.Pending&&p.Action==A.ReadChunk);
        g.Revoke();Check(g.Dispatch(op.Token).Status==S.StaleLease&&!g.Quiescent);
        if(carrierFirst){Check(g.Retire(op.Token));Check(!g.Quiescent);}
        Check(g.CompleteChunk(p.Ticket,new byte[]{88,10})==C.Accepted);
        if(!carrierFirst){Check(!g.Quiescent);Check(g.Retire(op.Token));}
        Check(g.Quiescent&&g.Open().Status==S.Revoked);
    }
    Console.WriteLine("PASS held select: eight loser outcome/order cases and two revoke retirement orders");
}
HeldSelectTwoDescriptorLoserRetirement();

static void PairSelectionCommit()
{
    foreach(bool reverse in new[]{false,true})foreach(bool loserRetired in new[]{false,true})for(int outcome=0;outcome<4;outcome++){
        var a=new StdinStreamContinuation(8,16);var b=new StdinStreamContinuation(8,16);
        var al=a.Open();var bl=b.Open();var ao=a.ReserveNext(al.Token);var bo=b.ReserveNext(bl.Token);
        var w=reverse?b:a;var l=reverse?a:b;var wt=reverse?bo.Token:ao.Token;var lt=reverse?ao.Token:bo.Token;
        var ll=reverse?al.Token:bl.Token;var wp=w.Drive();var lp=l.Drive();
        Check(StdinStreamContinuation.CommitPair(w,wt,l,lt).Status==S.Pending);
        Check(w.CompleteChunk(wp.Ticket,new byte[]{88,10})==C.Accepted&&w.Drive().Action==A.Published);
        byte[]? bytes=outcome==0?new byte[]{89,10}:outcome==3?new byte[]{255,10}:null;
        Check(l.CompleteChunk(lp.Ticket,bytes,outcome==2)==C.Accepted);
        if(outcome!=2)Check(l.Drive().Action==A.Published);
        Check(StdinStreamContinuation.CommitPair(w,wt,l,lt).Status==S.Pending);
        Check(w.Retire(wt));if(loserRetired)Check(l.Retire(lt));
        Check(StdinStreamContinuation.CommitPair(w,wt,w,wt).Status==S.StaleLease);
        Check(StdinStreamContinuation.CommitPair(w,wt,l,wt).Status==S.StaleLease&&w.WakeToken==wt);
        Check(StdinStreamContinuation.CommitPair(w,wt,l,lt).Record=="X");
        Check(StdinStreamContinuation.CommitPair(w,wt,l,lt).Status==S.StaleLease);
        Check(l.Dispatch(lt).Status==S.StaleLease);
        if(!loserRetired)Check(l.ReserveNext(ll).Result.Status==S.ReadBusy&&l.Retire(lt));
        var n=l.ReserveNext(ll);Check(n.Result.Status==S.Pending&&n.Token!=lt&&l.Retire(n.Token));
        Check(l.WakeToken==n.Token);var r=l.Dispatch(n.Token);
        Check(r.Status==(outcome==0?S.Record:outcome==1?S.Eof:outcome==2?S.SourceFailure:S.InvalidRecord));
        if(outcome==0)Check(r.Record=="Y");
        w.Revoke();l.Revoke();Check(w.Quiescent&&l.Quiescent);
    }
    var x=new StdinStreamContinuation(8,8);var y=new StdinStreamContinuation(8,8);
    var xl=x.Open();var yl=y.Open();var xo=x.ReserveNext(xl.Token);var yo=y.Next(yl.Token);
    var p=x.Drive();Check(x.CompleteChunk(p.Ticket,new byte[]{88,10})==C.Accepted&&x.Drive().Action==A.Published&&x.Retire(xo.Token));
    Check(StdinStreamContinuation.CommitPair(x,xo.Token,y,yo.Token).Status==S.StaleLease&&x.WakeToken==xo.Token);
    Check(y.Abandon(yo.Token)&&y.Retire(yo.Token));var fresh=y.ReserveNext(yl.Token);
    Check(StdinStreamContinuation.CommitPair(x,xo.Token,y,yo.Token).Status==S.StaleLease);
    Check(StdinStreamContinuation.CommitPair(x,xo.Token,y,fresh.Token).Record=="X");
    Check(y.Retire(fresh.Token));x.Revoke();y.Revoke();Check(x.Quiescent&&y.Quiescent);
    Console.WriteLine("PASS pair selection commit: 16 histories, exact held tokens, retirement and loser replay");
}
PairSelectionCommit();

static void SharedDescriptorGate()
{
    foreach(bool retireFirst in new[]{false,true}){
        var g=new StdinStreamContinuation(8,16);var a=g.BeginRead();
        Check(a.Result.Status==S.Pending&&g.Open().Status==S.ReadBusy&&g.BeginRead().Result.Status==S.ReadBusy);
        var physical=g.Drive();Check(physical.Action==A.ReadChunk);
        if(retireFirst)Check(g.Retire(a.Token));
        Check(g.Abandon(a.Token)&&g.Dispatch(a.Token).Status==S.StaleLease);
        if(!retireFirst)Check(g.Open().Status==S.ReadBusy&&g.Retire(a.Token));
        var s=g.Open();Check(s.Status==S.Ok&&g.BeginRead().Result.Status==S.ConsumerBusy);
        var b=g.ReserveNext(s.Token);Check(b.Result.Status==S.Pending&&b.Token!=a.Token);
        Check(g.Drive().Action==A.Idle&&!g.Retire(a.Token));
        Check(g.CompleteChunk(physical.Ticket,new byte[]{97,10,98,10,99,10})==C.Accepted);
        Check(g.Drive().Action==A.Published&&g.Retire(b.Token)&&g.Dispatch(b.Token).Record=="a");
        Check(g.BeginRead().Result.Status==S.ConsumerBusy&&g.Close(s.Token));
        var c=g.BeginRead();Check(c.Result.Status==S.Pending&&g.Retire(c.Token));
        Check(g.Drive().Action==A.Published&&g.Dispatch(c.Token).Record=="b");
        var t=g.Open();var d=g.Next(t.Token);Check(d.Result.Status==S.Pending&&g.Retire(d.Token));
        Check(g.Drive().Action==A.Published&&g.Dispatch(d.Token).Record=="c"&&g.Close(t.Token));
        var e=g.ReserveRead();Check(e.Result.Status==S.Pending&&g.Retire(e.Token));var q=g.Drive();
        Check(q.Action==A.ReadChunk&&g.CompleteChunk(q.Ticket,null)==C.Accepted);
        Check(g.Drive().Action==A.Published&&g.Dispatch(e.Token).Status==S.Eof);
        var f=g.BeginRead();Check(f.Result.Status==S.Pending&&g.Retire(f.Token)&&g.Dispatch(f.Token).Status==S.Eof);
        g.Revoke();Check(g.Quiescent);
    }
    var xg=new StdinStreamContinuation(8,8);var yg=new StdinStreamContinuation(8,8);
    var x=xg.ReserveRead();var y=yg.ReserveRead();var ap=xg.Drive();var bp=yg.Drive();
    Check(xg.CompleteChunk(ap.Ticket,new byte[]{120,10})==C.Accepted&&xg.Drive().Action==A.Published&&xg.Retire(x.Token));
    Check(yg.CompleteChunk(bp.Ticket,new byte[]{121,10})==C.Accepted&&yg.Drive().Action==A.Published);
    Check(StdinStreamContinuation.CommitPair(xg,x.Token,yg,y.Token).Record=="x");
    Check(yg.Open().Status==S.ReadBusy&&yg.Retire(y.Token));var sl=yg.Open();var z=yg.ReserveNext(sl.Token);
    Check(yg.Retire(z.Token)&&yg.Dispatch(z.Token).Record=="y"&&yg.Close(sl.Token));
    xg.Revoke();yg.Revoke();Check(xg.Quiescent&&yg.Quiescent);
    Console.WriteLine("PASS shared descriptor gate: one-shot/stream handoff, physical replay and selection");
}
SharedDescriptorGate();

static void MultiSelectionCommit()
{
    for(int winner=0;winner<3;winner++){
        var a=new StdinStreamContinuation(8,8);var b=new StdinStreamContinuation(8,8);var c=new StdinStreamContinuation(8,8);
        var gates=new[]{a,b,c};var bl=b.Open();
        var arms=new StdinStreamContinuation.Arm[]{new(a,a.ReserveRead().Token),new(b,b.ReserveNext(bl.Token).Token),new(c,c.ReserveRead().Token)};
        for(int i=0;i<3;i++){var q=gates[i].Drive();Check(gates[i].CompleteChunk(q.Ticket,new byte[]{(byte)(97+i),10})==C.Accepted&&gates[i].Drive().Action==A.Published);}
        Check(StdinStreamContinuation.CommitMany(arms,winner).Status==S.Pending);
        Check(gates[winner].Retire(arms[winner].Token));var last=arms[2];arms[2]=default;
        Check(StdinStreamContinuation.CommitMany(arms,winner).Status==S.StaleLease);
        arms[2]=arms[0];Check(StdinStreamContinuation.CommitMany(arms,winner).Status==S.StaleLease);
        arms[2]=last;Check(StdinStreamContinuation.CommitMany(arms,3).Status==S.StaleLease);
        Check(StdinStreamContinuation.CommitMany(new StdinStreamContinuation.Arm[65],0).Status==S.StaleLease);
        Check(gates[winner].WakeToken==arms[winner].Token);
        Check(StdinStreamContinuation.CommitMany(arms,winner).Record==((char)(97+winner)).ToString());
        Check(StdinStreamContinuation.CommitMany(arms,winner).Status==S.StaleLease);
        for(int i=0;i<3;i++)if(i!=winner){
            Check(gates[i].Dispatch(arms[i].Token).Status==S.StaleLease&&gates[i].Retire(arms[i].Token));
            var n=i==1?b.ReserveNext(bl.Token):gates[i].BeginRead();
            Check(gates[i].Retire(n.Token)&&gates[i].Dispatch(n.Token).Record==((char)(97+i)).ToString());
        }
        Check(b.Close(bl.Token));foreach(var g in gates){g.Revoke();Check(g.Quiescent);}
    }
    Console.WriteLine("PASS multi selection commit: mixed arms, all winners, preflight and loser replay");
}
MultiSelectionCommit();
