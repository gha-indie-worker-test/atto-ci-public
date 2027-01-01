using System.Diagnostics;

// Standalone managed host reference. Not production scheduler or zero-GC proof.
public sealed class OwnerCompletionPump
{
    // Typed value handle: no boxing at the reservation/settlement boundary.
    // Assembly is trusted; reflection/unsafe or malicious same-assembly code is out of scope.
    public readonly struct Ticket
    {
        internal readonly object? Identity;
        internal readonly int Slot;
        internal readonly ulong Generation;
        internal Ticket(object identity, int slot, ulong generation)
        { Identity = identity; Slot = slot; Generation = generation; }
    }
    public enum Outcome { Ran, Timeout, Drained, Foreign, Busy }
    private enum Phase : byte { Free, Reserved, Ready, Running }
    private readonly object gate = new(), identity = new();
    private readonly Thread owner = Thread.CurrentThread;
    private readonly Phase[] phases;
    private readonly ulong[] generations, values;
    private readonly int[] free, ready;
    private int freeCount, head, tail, queued, live;
    private bool sealedPump, active;

    public OwnerCompletionPump(int capacity) : this(capacity, 0) {}
    // Test-only seed; never resets an existing pump's identity or generation.
    internal OwnerCompletionPump(int capacity, ulong initialGeneration)
    {
        if (capacity < 1 || capacity > 65536) throw new ArgumentOutOfRangeException(nameof(capacity));
        phases = new Phase[capacity]; generations = new ulong[capacity]; values = new ulong[capacity];
        free = new int[capacity]; ready = new int[capacity];
        for (int i = 0; i < capacity; i++)
        {
            generations[i] = initialGeneration;
            if (initialGeneration != ulong.MaxValue) free[freeCount++] = capacity - 1 - i;
        }
    }
    private int Advance(int i) => i + 1 == phases.Length ? 0 : i + 1;
    private bool Valid(Ticket t) => ReferenceEquals(t.Identity, identity)
        && (uint)t.Slot < (uint)phases.Length && generations[t.Slot] == t.Generation;
    private void Release(int i)
    {
        phases[i] = Phase.Free; values[i] = 0; live--;
        if (generations[i] != ulong.MaxValue) free[freeCount++] = i;
    }
    public Ticket? Reserve()
    {
        lock (gate)
        {
            if (sealedPump || freeCount == 0) return null;
            int i = free[freeCount - 1];
            // Construct checked value before debiting the free stack.
            var ticket = new Ticket(identity, i, checked(generations[i] + 1));
            freeCount--; generations[i] = ticket.Generation; phases[i] = Phase.Reserved; live++;
            return ticket;
        }
    }
    public bool Complete(Ticket? handle, ulong value)
    {
        lock (gate)
        {
            if (handle is not Ticket t || !Valid(t) || phases[t.Slot] != Phase.Reserved) return false;
            values[t.Slot] = value; phases[t.Slot] = Phase.Ready;
            ready[tail] = t.Slot; tail = Advance(tail); queued++;
            Monitor.Pulse(gate); return true;
        }
    }
    public bool Cancel(Ticket? handle)
    {
        lock (gate)
        {
            if (handle is not Ticket t || !Valid(t) || phases[t.Slot] != Phase.Reserved) return false;
            Release(t.Slot); Monitor.Pulse(gate); return true;
        }
    }
    public void Seal() { lock (gate) { sealedPump = true; Monitor.Pulse(gate); } }
    // Stable logical ledger predicate, not physical I/O retirement.
    public bool SealedAndDrained() { lock (gate) return sealedPump && live == 0 && !active; }
    // Coherent diagnostic snapshot; free credits are not admission authority.
    public readonly record struct ResourceSnapshot(int Capacity,int Free,int Reserved,int Ready,int Running,int Retired,bool Sealed,bool Drained);
    public ResourceSnapshot Snapshot()
    {
        lock (gate)
        {
            int running=active?1:0;
            return new(phases.Length,freeCount,live-queued-running,queued,running,
                phases.Length-freeCount-live,sealedPump,sealedPump&&live==0&&!active);
        }
    }
    // Owner-only advisory query, not an execution lease.
    public bool CanDispatchHere()
    {
        if (!ReferenceEquals(Thread.CurrentThread, owner)) return false;
        lock (gate) return !active;
    }
    public Outcome RunOne(int timeoutMillis, Action<ulong> consume)
    {
        if (!ReferenceEquals(Thread.CurrentThread, owner)) return Outcome.Foreign;
        ArgumentOutOfRangeException.ThrowIfNegative(timeoutMillis);
        ArgumentNullException.ThrowIfNull(consume);
        long start = Stopwatch.GetTimestamp();
        int i; ulong value;
        lock (gate)
        {
            if (active) return Outcome.Busy;
            while (queued == 0 && !(sealedPump && live == 0))
            {
                double remaining = timeoutMillis - Stopwatch.GetElapsedTime(start).TotalMilliseconds;
                if (remaining <= 0) return Outcome.Timeout;
                Monitor.Wait(gate, (int)Math.Ceiling(remaining));
            }
            if (queued == 0) return Outcome.Drained;
            i = ready[head]; head = Advance(head); queued--;
            value = values[i]; phases[i] = Phase.Running; active = true;
        }
        try { consume(value); return Outcome.Ran; }
        finally { lock (gate) { Release(i); active = false; Monitor.Pulse(gate); } }
    }
}

internal static class Program
{
    private static void Check(bool ok) { if (!ok) throw new InvalidOperationException("invariant"); }
    private static OwnerCompletionPump.Ticket Reserve(OwnerCompletionPump p) =>
        p.Reserve() ?? throw new InvalidOperationException("unexpected backpressure");
    private static void Unexpected(ulong _) => throw new InvalidOperationException("unexpected callback");
    private static void Lifecycle()
    {
        var p = new OwnerCompletionPump(1); var q = new OwnerCompletionPump(1);
        var a = Reserve(p); Check(p.Reserve() is null);
        Check(!q.Complete(a, 1) && !q.Cancel(a) && !p.Cancel(default(OwnerCompletionPump.Ticket)) && !p.Complete(null, 0));
        Check(p.Cancel(a)); var b = Reserve(p);
        Check(!p.Complete(a, 1) && !p.Cancel(a) && p.Complete(b, 42) && !p.Cancel(b));
        Check(Task.Run(() => p.RunOne(0, Unexpected)).Result == OwnerCompletionPump.Outcome.Foreign);
        Check(p.RunOne(0, v => {
            Check(v == 42 && p.Reserve() is null);
            Check(p.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Busy);
        }) == OwnerCompletionPump.Outcome.Ran);
        var c = Reserve(p); Check(p.Complete(c, 5));
        try { p.RunOne(0, _ => throw new ApplicationException("callback")); throw new InvalidOperationException(); }
        catch (ApplicationException ex) { Check(ex.Message == "callback"); }
        var d = Reserve(p); p.Seal(); Check(p.Reserve() is null);
        Check(p.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Timeout);
        Check(p.Complete(d, 7)); Check(p.RunOne(0, v => Check(v == 7)) == OwnerCompletionPump.Outcome.Ran);
        Check(p.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Drained);
        var wake = new OwnerCompletionPump(1); var e = Reserve(wake); wake.Seal();
        var cancel = Task.Run(() => Check(wake.Cancel(e)));
        Check(wake.RunOne(2000, Unexpected) == OwnerCompletionPump.Outcome.Drained); cancel.Wait();
    }
    private static void BoundariesAndChurn()
    {
        var p = new OwnerCompletionPump(1, (1UL << 63) - 2);
        var a = Reserve(p); Check(p.Cancel(a)); var b = Reserve(p);
        Check(!p.Complete(a, 1) && p.Cancel(b)); var c = Reserve(p); Check(p.Complete(c, 42));
        Check(p.RunOne(0, v => Check(v == 42)) == OwnerCompletionPump.Outcome.Ran);
        var e = new OwnerCompletionPump(2, ulong.MaxValue - 1);
        var x = Reserve(e); var y = Reserve(e); Check(e.Reserve() is null);
        Check(e.Cancel(x) && e.Complete(y, 7) && e.Reserve() is null);
        Check(e.RunOne(0, v => Check(v == 7)) == OwnerCompletionPump.Outcome.Ran);
        Check(e.Reserve() is null && !e.Complete(x, 9) && !e.Cancel(y));
        e.Seal(); Check(e.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Drained);
        var none = new OwnerCompletionPump(2, ulong.MaxValue); Check(none.Reserve() is null);
        none.Seal(); Check(none.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Drained);
        var pump = new OwnerCompletionPump(64);
        OwnerCompletionPump.Ticket[] old = [];
        for (int round = 0; round < 1024; round++)
        {
            var tickets = new OwnerCompletionPump.Ticket[64];
            for (int i = 0; i < 64; i++) tickets[i] = Reserve(pump);
            Check(pump.Reserve() is null);
            foreach (var ticket in old) Check(!pump.Complete(ticket, 99) && !pump.Cancel(ticket));
            for (int i = 0; i < 64; i++)
                Check(i % 2 == 0 ? pump.Cancel(tickets[i]) : pump.Complete(tickets[i], (ulong)i));
            for (int i = 1; i < 64; i += 2)
            {
                ulong expected = (ulong)i;
                Check(pump.RunOne(0, v => Check(v == expected)) == OwnerCompletionPump.Outcome.Ran);
            }
            old = tickets;
        }
        pump.Seal(); Check(pump.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Drained);
    }
    private static void Concurrent()
    {
        for (int i = 0; i < 256; i++)
        {
            var p = new OwnerCompletionPump(1); var ticket = Reserve(p);
            var a = Task.Run(() => p.Complete(ticket, 11)); var b = Task.Run(() => p.Cancel(ticket));
            Task.WaitAll(a, b); Check(a.Result != b.Result); p.Seal();
            var outcome = p.RunOne(0, v => Check(v == 11));
            Check(outcome == (a.Result ? OwnerCompletionPump.Outcome.Ran : OwnerCompletionPump.Outcome.Drained));
            Check(p.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Drained);
        }
        var pump = new OwnerCompletionPump(8);
        var workers = new Task[4];
        for (int p = 0; p < 4; p++)
        {
            int id = p;
            workers[p] = Task.Run(() => {
                for (int n = 1; n <= 5000; n++)
                {
                    OwnerCompletionPump.Ticket? ticket;
                    while ((ticket = pump.Reserve()) is null) Thread.Yield();
                    Check(pump.Complete(ticket, ((ulong)id << 32) | (uint)n));
                }
            });
        }
        var seen = new int[4];
        for (int i = 0; i < 20000; i++)
            Check(pump.RunOne(10000, v => {
                int id = (int)(v >> 32); Check((uint)id < 4 && (v & uint.MaxValue) == (ulong)++seen[id]);
            }) == OwnerCompletionPump.Outcome.Ran);
        Task.WaitAll(workers); foreach (int n in seen) Check(n == 5000);
        pump.Seal(); Check(pump.RunOne(0, Unexpected) == OwnerCompletionPump.Outcome.Drained);
    }
    // Count only the current thread during a warmed single-owner path.
    // No timing assertion or claim about other threads, initialization, contention or exceptions.
    private static void AllocationProbe()
    {
        var pump = new OwnerCompletionPump(1);
        ulong observed = 0;
        Action<ulong> consume = v => observed = v;
        void Batch(int count)
        {
            for (int i=0;i<count;i++)
            {
                var t=Reserve(pump);
                Check(pump.Complete(t,(ulong)i));
                Check(pump.RunOne(0,consume)==OwnerCompletionPump.Outcome.Ran);
                Check(observed==(ulong)i);
                var c=Reserve(pump);
                Check(pump.Cancel(c));
                Check(!pump.Complete(c,0));
            }
        }
        Batch(32768);
        _=GC.GetAllocatedBytesForCurrentThread();
        long before=GC.GetAllocatedBytesForCurrentThread();
        Batch(65536);
        long allocated=GC.GetAllocatedBytesForCurrentThread()-before;
        Check(allocated==0);
        pump.Seal();Check(pump.RunOne(0,Unexpected)==OwnerCompletionPump.Outcome.Drained);
        Console.WriteLine($"DOTNET_OWNER_VALUE_TICKET_PASS reservations=131072 completions=65536 cancellations=65536 thread_allocated_bytes={allocated}");
    }
    private static void SealConservation()
    {
        var p=new OwnerCompletionPump(1);
        Check(!p.SealedAndDrained());
        var t=Reserve(p);p.Seal();
        Check(!p.SealedAndDrained() && p.Reserve() is null);
        Check(p.Complete(t,42) && !p.SealedAndDrained());
        Check(p.RunOne(0,v=>Check(v==42 && !p.SealedAndDrained()))==OwnerCompletionPump.Outcome.Ran);
        Check(p.SealedAndDrained() && !p.Cancel(t) && !p.Complete(t,0));
        for(int round=0;round<128;round++)
        {
            var q=new OwnerCompletionPump(8);var anchor=Reserve(q);
            using var go=new ManualResetEventSlim(false);
            int accepted=0,cancelled=0,published=0;
            var expected=new bool[17];var seen=new bool[17];
            Task Producer(int id)=>Task.Run(()=>{
                go.Wait();
                for(int i=0;i<8;i++)
                {
                    var token=q.Reserve();if(token is null)continue;
                    Interlocked.Increment(ref accepted);
                    if(i%2==0){Check(q.Cancel(token));Interlocked.Increment(ref cancelled);}
                    else
                    {
                        int value=1+id*8+i;
                        Check(q.Complete(token,(ulong)value));
                        expected[value]=true;Interlocked.Increment(ref published);
                    }
                }
            });
            var a=Producer(0);var b=Producer(1);
            var stopper=Task.Run(()=>{go.Wait();q.Seal();});
            go.Set();Task.WaitAll(a,b,stopper);
            Check(!q.SealedAndDrained() && q.Reserve() is null);
            Check(q.Complete(anchor,0));expected[0]=true;
            int received=0;
            while(q.RunOne(0,v=>{
                Check(v<17 && expected[(int)v] && !seen[(int)v] && !q.SealedAndDrained());
                seen[(int)v]=true;
            })==OwnerCompletionPump.Outcome.Ran)received++;
            Check(seen.SequenceEqual(expected) && received==published+1 && accepted==cancelled+published);
            Check(q.SealedAndDrained() && q.Reserve() is null && !q.Cancel(anchor));
            q.Seal();Check(q.SealedAndDrained());
        }
        Console.WriteLine("DOTNET_OWNER_SEAL_PASS rounds=128 attempts=2048");
    }
    private static void SnapshotConservation()
    {
        static void Inv(OwnerCompletionPump.ResourceSnapshot s)
        {
            Check(s.Free>=0&&s.Reserved>=0&&s.Ready>=0&&s.Running>=0&&s.Running<=1&&s.Retired>=0);
            Check(s.Capacity==s.Free+s.Reserved+s.Ready+s.Running+s.Retired);
            Check(s.Drained==(s.Sealed&&s.Reserved+s.Ready+s.Running==0));
        }
        static void Expect(OwnerCompletionPump p,int free,int reserved,int ready,int running,int retired,bool sealedPump,bool drained)
        {
            var s=p.Snapshot();Inv(s);
            Check(s==new OwnerCompletionPump.ResourceSnapshot(s.Capacity,free,reserved,ready,running,retired,sealedPump,drained));
        }
        var p=new OwnerCompletionPump(2,ulong.MaxValue-1);
        Expect(p,2,0,0,0,0,false,false);
        var a=Reserve(p);var b=Reserve(p);
        Expect(p,0,2,0,0,0,false,false);
        Check(p.Cancel(a));Expect(p,0,1,0,0,1,false,false);
        Check(p.Complete(b,7));Expect(p,0,0,1,0,1,false,false);
        p.Seal();Expect(p,0,0,1,0,1,true,false);
        Check(p.RunOne(0,v=>{Check(v==7);Expect(p,0,0,0,1,1,true,false);})==OwnerCompletionPump.Outcome.Ran);
        Expect(p,0,0,0,0,2,true,true);
        Expect(new OwnerCompletionPump(2,ulong.MaxValue),0,0,0,0,2,false,false);
        for(int r=0;r<32;r++)
        {
            var q=new OwnerCompletionPump(8);var anchor=Reserve(q);
            using var start=new ManualResetEventSlim(false);
            Task Producer()=>Task.Run(()=>{
                start.Wait();
                for(int i=0;i<1024;i++){
                    var t=q.Reserve();if(t is not null)Check(q.Cancel(t));Inv(q.Snapshot());
                }
            });
            var x=Producer();var y=Producer();start.Set();
            for(int i=0;i<1024;i++){if(i==512)q.Seal();var s=q.Snapshot();Inv(s);Check(!s.Drained&&s.Reserved>=1);}
            Task.WaitAll(x,y);Expect(q,7,1,0,0,0,true,false);
            Check(q.Complete(anchor,1));
            Check(q.RunOne(0,v=>Expect(q,7,0,0,1,0,true,false))==OwnerCompletionPump.Outcome.Ran);
            Expect(q,8,0,0,0,0,true,true);
        }
        Console.WriteLine("DOTNET_SNAPSHOT_PASS samples=98304 rounds=32");
    }
    private sealed class CallbackFault : Exception { }
    private static void ActiveSnapshotOverlap()
    {
        static void Expect(OwnerCompletionPump p,int f,int r,int q,int a,int x,bool sealedPump)
        {
            var s=p.Snapshot();
            Check(s==new OwnerCompletionPump.ResourceSnapshot(f+r+q+a+x,f,r,q,a,x,sealedPump,sealedPump&&r+q+a==0));
        }
        int cases=0;
        foreach(int n in new[]{1,2,4})foreach(bool last in new[]{false,true})
        foreach(bool fault in new[]{false,true})foreach(bool seal in new[]{false,true})
        for(int round=0;round<64;round++)
        {
            var p=new OwnerCompletionPump(n,last?ulong.MaxValue-1:0);
            var first=Reserve(p);Check(p.Complete(first,7));
            using var entry=new ManualResetEventSlim(false);
            using var done=new ManualResetEventSlim(false);
            var producer=Task.Run(()=>{
                try
                {
                    Check(entry.Wait(TimeSpan.FromSeconds(5)));
                    Expect(p,n-1,0,0,1,0,false);
                    Check(p.RunOne(0,Unexpected)==OwnerCompletionPump.Outcome.Foreign);
                    var others=new List<OwnerCompletionPump.Ticket>();
                    for(int i=1;i<n;i++)others.Add(Reserve(p));
                    Expect(p,0,n-1,0,1,0,false);
                    Check(p.Reserve() is null&&!p.Cancel(first)&&!p.Complete(first,99));
                    if(seal)p.Seal();
                    for(int i=0;i<others.Count;i++)Check(p.Complete(others[i],(ulong)(8+i)));
                    Expect(p,0,0,n-1,1,0,seal);
                }
                finally {done.Set();}
            });
            try
            {
                var result=p.RunOne(0,v=>{
                    Check(v==7);entry.Set();Check(done.Wait(TimeSpan.FromSeconds(5)));
                    Expect(p,0,0,n-1,1,0,seal);
                    Check(p.Reserve() is null);
                    Check(p.RunOne(0,Unexpected)==OwnerCompletionPump.Outcome.Busy);
                    if(fault)throw new CallbackFault();
                });
                Check(!fault&&result==OwnerCompletionPump.Outcome.Ran);
            }
            catch(CallbackFault){Check(fault);}
            finally {entry.Set();}
            Check(producer.Wait(TimeSpan.FromSeconds(5)));
            Expect(p,last?0:1,0,n-1,0,last?1:0,seal);
            Check(!p.Complete(first,99)&&!p.Cancel(first));
            for(int i=1;i<n;i++){ulong expected=(ulong)(7+i);Check(p.RunOne(0,v=>Check(v==expected))==OwnerCompletionPump.Outcome.Ran);}
            p.Seal();Expect(p,last?0:n,0,0,0,last?n:0,true);
            cases++;
        }
        Check(cases==1536);
        Console.WriteLine($"DOTNET_ACTIVE_SNAPSHOT_OVERLAP_PASS cases={cases}");
    }
    private static void Main(string[] args)
    {
        if(args.Length==1&&args[0]=="--benchmark"){OwnerCompletionBenchmark.Run();return;}
        if(args.Length==1&&args[0]=="--contended"){OwnerCompletionContended.Run();return;}
        SnapshotConservation();
        ActiveSnapshotOverlap();
        OwnerCompletionComposedDrain.Run();
        Lifecycle(); BoundariesAndChurn(); Concurrent(); OwnerCompletionDifferential.Run(); AllocationProbe(); SealConservation();
        Console.WriteLine("DOTNET_OWNER_PUMP_PASS completions=20000 races=256 reservations=65536 boundary_cases=3");
    }
}
