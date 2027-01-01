using System;

namespace Ores.Net.Runtime;

// Serialized trusted descriptor owner; transport returns each chunk ticket once.
// Keep this broker until revoke and quiescent. Null bytes mean EOF, empty chunks
// are errors. OS dispatch, scheduler and guest authority are external.
public sealed class StdinDescriptorBroker
{
    public enum Action { Idle, ReadChunk, Published }
    public enum Completion { Accepted, Stale }
    public sealed class Chunk { internal Chunk() {} }
    public readonly record struct DriveResult(Action Action, Chunk? Ticket = null);
    private readonly StdinLeaseHost host;
    private StdinByteFramer? frame;
    private readonly byte[] tail;
    private int pos, end;
    private StdinLeaseHost.Physical? physical;
    private Chunk? chunk;
    private bool eof, revoked;

    public StdinDescriptorBroker(int recordLimit, int chunkLimit)
    {
        if (chunkLimit is < 1 or > 65536) throw new ArgumentOutOfRangeException(nameof(chunkLimit));
        host = new StdinLeaseHost(recordLimit); frame = new StdinByteFramer(recordLimit);
        tail = new byte[chunkLimit];
    }
    public StdinLeaseHost.Claim Acquire(StdinLeaseHost.Kind kind) => host.Acquire(kind);
    public StdinLeaseHost.ReadResult Request(StdinLeaseHost.Lease? token) => host.Request(token);
    public StdinLeaseHost.ReadResult Reserve(StdinLeaseHost.Lease? token)=>host.Reserve(token);
    public StdinLeaseHost.ReadResult Poll(StdinLeaseHost.Lease? token) => host.Poll(token);
    public bool Cancel(StdinLeaseHost.Lease? token) => host.Cancel(token);
    public bool CancelPending(StdinLeaseHost.Lease? token)=>host.CancelPending(token);
    public bool Ready(StdinLeaseHost.Lease? token)=>host.Ready(token);
    public int RetainedBytes => end - pos;
    public bool Quiescent => host.Quiescent && chunk is null;
    private void ClearTail() { Array.Clear(tail, 0, end); pos = end = 0; }
    private void FinishRecord(byte[]? record, bool failed)
    {
        if (host.Complete(physical, record, failed) != StdinLeaseHost.Status.Ok)
            throw new InvalidOperationException("broker physical ownership");
        physical = null;
    }
    private DriveResult Publish(StdinByteFramer.Status status)
    {
        switch (status)
        {
            case StdinByteFramer.Status.Record:
                var f = frame ?? throw new InvalidOperationException("broker frame");
                FinishRecord(f.Record() ?? throw new InvalidOperationException("ready record"), false);
                f.Acknowledge();
                if (!host.State.Staged) { ClearTail(); frame = null; }
                break;
            case StdinByteFramer.Status.Eof: FinishRecord(null, false); break;
            default: ClearTail(); FinishRecord(null, true); frame = null; break;
        }
        return new(Action.Published);
    }
    public DriveResult Drive()
    {
        if (revoked || chunk is not null || !host.State.Pending) return new(Action.Idle);
        if (physical is null)
        {
            var start = host.Start();
            if (start.Status != StdinLeaseHost.Status.Ok) return new(Action.Idle);
            physical = start.Ticket;
        }
        var f = frame ?? throw new InvalidOperationException("broker frame");
        if (pos < end)
        {
            var step = f.Feed(tail.AsSpan(pos, end - pos));
            Array.Clear(tail, pos, step.Consumed); pos += step.Consumed;
            if (pos == end) ClearTail();
            if (step.Status != StdinByteFramer.Status.NeedInput) return Publish(step.Status);
        }
        if (eof) return Publish(f.Finish());
        chunk = new Chunk(); return new(Action.ReadChunk, chunk);
    }
    public Completion CompleteChunk(Chunk? ticket, byte[]? bytes, bool failed = false)
    {
        if (chunk is null || !ReferenceEquals(chunk, ticket)) return Completion.Stale;
        chunk = null;
        if (revoked) { FinishRecord(null, true); return Completion.Accepted; }
        if (failed || (bytes is not null && (bytes.Length == 0 || bytes.Length > tail.Length)))
        {
            Publish(StdinByteFramer.Status.Quota); return Completion.Accepted;
        }
        if (bytes is null) eof = true;
        else { bytes.AsSpan().CopyTo(tail); pos = 0; end = bytes.Length; }
        return Completion.Accepted;
    }
    public void Revoke()
    {
        revoked = true; host.Revoke(); ClearTail(); frame = null;
        if (physical is not null && chunk is null) FinishRecord(null, true);
    }
}

// Trusted serialized one-shot read gate. Scheduler authenticates retirement.
// Dispatch after retirement, accepted transport completion (including failure),
// or Published drive. This is not a guest ABI or a cross-thread scheduler.
public sealed class StdinReadContinuation
{
    public readonly record struct BeginResult(StdinLeaseHost.ReadResult Result, StdinLeaseHost.Lease? Token = null);
    private readonly StdinDescriptorBroker broker;
    private StdinLeaseHost.Lease? wait;
    private bool retired, abandoned;
    public StdinReadContinuation(int recordLimit,int chunkLimit)
    {
        broker=new StdinDescriptorBroker(recordLimit,chunkLimit);
    }
    private void Clear(){wait=null;retired=abandoned=false;}
    private bool Owns(StdinLeaseHost.Lease? token)=>wait is not null&&ReferenceEquals(wait,token);
    public BeginResult Begin()
    {
        if(wait is not null)return new(new(StdinLeaseHost.Status.ReadBusy));
        var claim=broker.Acquire(StdinLeaseHost.Kind.Read);
        if(claim.Status!=StdinLeaseHost.Status.Ok)return new(new(claim.Status));
        var result=broker.Request(claim.Token);
        if(result.Status==StdinLeaseHost.Status.Pending){wait=claim.Token;return new(result,wait);}
        return new(result);
    }
    public bool Retire(StdinLeaseHost.Lease? token)
    {
        if(!Owns(token)||retired)return false;
        retired=true;if(abandoned)Clear();return true;
    }
    public bool Abandon(StdinLeaseHost.Lease? token)
    {
        if(!Owns(token)||abandoned||!broker.Cancel(token))return false;
        abandoned=true;if(retired)Clear();return true;
    }
    // Non-consuming level-triggered token, including terminal outcomes.
    public StdinLeaseHost.Lease? WakeToken=>wait is not null&&retired&&!abandoned&&broker.Ready(wait)?wait:null;
    public StdinLeaseHost.ReadResult Dispatch(StdinLeaseHost.Lease? token)
    {
        if(!Owns(token)||abandoned)return new(StdinLeaseHost.Status.StaleLease);
        if(!retired)return new(StdinLeaseHost.Status.Pending);
        var result=broker.Poll(token);if(result.Status!=StdinLeaseHost.Status.Pending)Clear();return result;
    }
    public StdinDescriptorBroker.DriveResult Drive()=>broker.Drive();
    public StdinDescriptorBroker.Completion CompleteChunk(StdinDescriptorBroker.Chunk? ticket,byte[]? bytes,bool failed=false)
        =>broker.CompleteChunk(ticket,bytes,failed);
    public void Revoke(){broker.Revoke();if(wait is not null){abandoned=true;if(retired)Clear();}}
    public bool Quiescent=>wait is null&&broker.Quiescent;
}

// Serialized persistent stream gate. Object identity is distinct from stream
// lease identity and remains unique while any delayed notification holds it.
public sealed class StdinStreamContinuation
{
    public sealed class Op { internal Op() {} }
    public readonly record struct NextResult(StdinLeaseHost.ReadResult Result, Op? Token = null);
    private readonly StdinDescriptorBroker broker;
    private StdinLeaseHost.Lease? stream;
    private Op? wait;
    private bool retired,abandoned,held,oneShot;
    public StdinStreamContinuation(int recordLimit,int chunkLimit){broker=new(recordLimit,chunkLimit);}
    private void Clear(){wait=null;retired=abandoned=held=oneShot=false;}
    private bool Owns(Op? op)=>wait is not null&&ReferenceEquals(wait,op);
    public StdinLeaseHost.Claim Open()
    {
        if(wait is not null)return new(StdinLeaseHost.Status.ReadBusy,null);
        var c=broker.Acquire(StdinLeaseHost.Kind.Stream);
        if(c.Status==StdinLeaseHost.Status.Ok)stream=c.Token;
        return c;
    }
    // Same broker and lease authority for one-shot reads and persistent streams.
    public NextResult BeginRead()=>AdmitRead(false);
    public NextResult ReserveRead()=>AdmitRead(true);
    private NextResult AdmitRead(bool selected)
    {
        if(wait is not null)return new(new(StdinLeaseHost.Status.ReadBusy));
        if(stream is not null)return new(new(StdinLeaseHost.Status.ConsumerBusy));
        var op=new Op();var c=broker.Acquire(StdinLeaseHost.Kind.Read);
        if(c.Status!=StdinLeaseHost.Status.Ok)return new(new(c.Status));
        var r=broker.Reserve(c.Token);
        if(r.Status!=StdinLeaseHost.Status.Pending){broker.Cancel(c.Token);return new(r);}
        stream=c.Token;wait=op;held=selected;oneShot=true;return new(r,op);
    }
    public NextResult Next(StdinLeaseHost.Lease? lease)=>Admit(lease,false);
    public NextResult ReserveNext(StdinLeaseHost.Lease? lease)=>Admit(lease,true);
    private NextResult Admit(StdinLeaseHost.Lease? lease,bool held)
    {
        if(oneShot||stream is null||!ReferenceEquals(stream,lease))return new(new(StdinLeaseHost.Status.StaleLease));
        if(wait is not null)return new(new(StdinLeaseHost.Status.ReadBusy));
        var op=new Op();
        var result=held?broker.Reserve(lease):broker.Request(lease);
        if(result.Status==StdinLeaseHost.Status.Pending){wait=op;this.held=held;return new(result,op);}
        if(result.Status!=StdinLeaseHost.Status.Record)stream=null;
        return new(result);
    }
    // Trusted serialized owner lane; no external callbacks during commit.
    public readonly record struct Arm(StdinStreamContinuation? Gate,Op? Token);
    public static StdinLeaseHost.ReadResult CommitMany(Arm[]? arms,int winner)
    {
        if(arms is null||arms.Length<2||arms.Length>64||winner<0||winner>=arms.Length)return new(StdinLeaseHost.Status.StaleLease);
        for(int i=0;i<arms.Length;i++){
            var a=arms[i];var g=a.Gate;
            if(g is null||!g.Owns(a.Token)||!g.held||g.abandoned)return new(StdinLeaseHost.Status.StaleLease);
            for(int j=0;j<i;j++)if(ReferenceEquals(arms[j].Gate,g))return new(StdinLeaseHost.Status.StaleLease);
        }
        var w=arms[winner];if(w.Gate!.WakeToken!=w.Token)return new(StdinLeaseHost.Status.Pending);
        var result=w.Gate.Dispatch(w.Token);
        for(int i=0;i<arms.Length;i++)if(i!=winner&&!arms[i].Gate!.Abandon(arms[i].Token))throw new InvalidOperationException("serialized selection invariant");
        return result;
    }
    public static StdinLeaseHost.ReadResult CommitPair(StdinStreamContinuation? winner,Op? w,StdinStreamContinuation? loser,Op? l)
        =>CommitMany(new Arm[]{new(winner,w),new(loser,l)},0);
    public bool Retire(Op? op)
    {
        if(!Owns(op)||retired)return false;
        retired=true;if(abandoned)Clear();return true;
    }
    public Op? WakeToken=>wait is not null&&retired&&!abandoned&&broker.Ready(stream)?wait:null;
    public StdinLeaseHost.ReadResult Dispatch(Op? op)
    {
        if(!Owns(op)||abandoned)return new(StdinLeaseHost.Status.StaleLease);
        if(!retired)return new(StdinLeaseHost.Status.Pending);
        var r=broker.Poll(stream);
        if(r.Status!=StdinLeaseHost.Status.Pending){if(oneShot||r.Status!=StdinLeaseHost.Status.Record)stream=null;Clear();}
        return r;
    }
    public bool Abandon(Op? op)
    {
        if(!Owns(op)||abandoned)return false;
        if(oneShot){if(!broker.Cancel(stream))return false;stream=null;}
        else if(!broker.CancelPending(stream))return false;
        abandoned=true;if(retired)Clear();return true;
    }
    public bool Close(StdinLeaseHost.Lease? lease)
    {
        if(oneShot||stream is null||!ReferenceEquals(stream,lease)||!broker.Cancel(lease))return false;
        stream=null;if(wait is not null){abandoned=true;if(retired)Clear();}return true;
    }
    public StdinDescriptorBroker.DriveResult Drive()=>broker.Drive();
    public StdinDescriptorBroker.Completion CompleteChunk(StdinDescriptorBroker.Chunk? ticket,byte[]? bytes,bool failed=false)
        =>broker.CompleteChunk(ticket,bytes,failed);
    public void Revoke(){broker.Revoke();stream=null;if(wait is not null){abandoned=true;if(retired)Clear();}}
    public bool Quiescent=>wait is null&&broker.Quiescent;
}
