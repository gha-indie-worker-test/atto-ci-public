using Ores.Net.Runtime;

static class Program
{
    const int Radix = 10, Depth = 5, Capacity = 2;
    // Independent abstract ownership states: pending, executing, retired.
    // A handle's state is never revived even if the implementation reuses a slot.
    private sealed class Entry(SelectContinuationFence.Ticket ticket)
    {
        internal readonly SelectContinuationFence.Ticket Ticket = ticket;
        internal SelectContinuationFence.Execution? Lease;
        internal int State;
    }
    private static void Require(bool ok, string reason)
    {
        if (!ok) throw new Exception("continuation census: " + reason);
    }
    private static void ExternalCreditParity()
    {
        for (int i = 0; i < 256; i++)
        {
            var f = new SelectContinuationFence(maxTickets: 2);
            var pending = f.Register(1);
            Require(f.TryRetainExternal(0) is null, "stale external generation");
            SelectContinuationFence.Execution? physical = null;
            SelectContinuationFence.Ticket? competing = null;
            using var start = new Barrier(2);
            Parallel.Invoke(
                () => { start.SignalAndWait(); physical = f.TryRetainExternal(1); },
                () =>
                {
                    start.SignalAndWait();
                    try { competing = f.Register(1); }
                    catch (InvalidOperationException) {}
                });
            Require((physical is not null) != (competing is not null), "one shared credit winner");
            Require(f.Executing + f.PendingTickets == 2, "combined capacity");
            var claimed = f.TryClaim(pending);
            Require(claimed is not null, "existing pending claim");
            Require(!f.Advance(1), "physical lease blocks rollover");
            Require(f.Close(), "terminal close");
            Require(!f.RetirementReady && f.PendingTickets == 0, "physical retirement remains");
            Require(f.TryRetainExternal(1) is null, "closed external admission");
            Require(competing is null || !competing.Active, "pending revoked");
            Require(claimed!.Close() && !claimed.Close(), "claimed credit once");
            if (physical is not null)
            {
                Require(!f.RetirementReady, "external credit retained after callback");
                Require(physical.Close() && !physical.Close(), "external credit once");
            }
            Require(f.RetirementReady && f.Executing == 0, "retirement");
        }
        var generation = new SelectContinuationFence(maxTickets: 1);
        using (var lease = generation.TryRetainExternal(1))
        {
            Require(lease is not null && lease.Generation == 1, "external generation");
            Require(!generation.Advance(1), "rollover denied");
        }
        Require(generation.Advance(1), "rollover after release");
        Require(generation.TryRetainExternal(1) is null, "old generation rejected");
        using (var lease = generation.TryRetainExternal(2))
            Require(lease is not null && lease.Generation == 2, "new generation");
        Require(generation.Close() && generation.RetirementReady, "new generation retired");
        Console.WriteLine("EXTERNAL_CREDIT_PARITY_PASS races=256 guest_executed=0");
    }

    static int Main()
    {
        int histories = 1;
        for (int i=0;i<Depth;i++) histories *= Radix;
        long transitions=0, admitted=0, denied=0;
        for (int history=0;history<histories;history++)
        {
            var fence = new SelectContinuationFence(maxTickets:Capacity);
            var entries = new List<Entry>();
            ulong generation=1;
            bool closed=false;
            Entry? lastClaim=null;
            int trace=history;
            for(int step=0;step<Depth;step++,trace/=Radix)
            {
                int op=trace%Radix;
                int pending=entries.Count(e=>e.State==0);
                int executing=entries.Count(e=>e.State==1);
                Entry? newest=entries.Count==0?null:entries[^1];
                Entry? oldest=entries.Count==0?null:entries[0];
                bool expected, actual;
                switch(op)
                {
                    case 0: case 1:
                        expected=op==0&&!closed&&pending+executing<Capacity;
                        actual=false;
                        try
                        {
                            var t=fence.Register(op==0?generation:generation-1);
                            actual=true;
                            entries.Add(new Entry(t));
                            Require(t.Generation==generation,"registration generation");
                        }
                        catch(InvalidOperationException) {}
                        break;
                    case 2: case 5:
                        var selected=op==2?newest:oldest;
                        expected=!closed&&selected is {State:0};
                        var lease=fence.TryClaim(selected?.Ticket);
                        actual=lease is not null;
                        if(actual)
                        {
                            Require(selected is not null&&lease!.Generation==generation,"claim identity");
                            selected!.Lease=lease;
                            selected.State=1;
                            lastClaim=selected;
                        }
                        break;
                    case 3:
                        expected=newest is {State:0};
                        actual=newest?.Ticket.Close()??false;
                        if(actual)newest!.State=2;
                        break;
                    case 4: case 9:
                        var consumed=op==4?newest:oldest;
                        expected=consumed is {State:0};
                        actual=fence.TryConsume(consumed?.Ticket);
                        if(actual)consumed!.State=2;
                        break;
                    case 6:
                        expected=lastClaim is {State:1};
                        actual=lastClaim?.Lease?.Close()??false;
                        if(actual)lastClaim!.State=2;
                        break;
                    case 7:
                        expected=!closed&&executing==0;
                        actual=fence.Advance(generation);
                        if(actual)
                        {
                            generation++;
                            foreach(var e in entries)if(e.State==0)e.State=2;
                        }
                        break;
                    default:
                        expected=!closed;
                        actual=fence.Close();
                        if(actual)
                        {
                            closed=true;
                            foreach(var e in entries)if(e.State==0)e.State=2;
                        }
                        break;
                }
                Require(expected==actual,$"operation {op} history {history} step {step}");
                if(actual)admitted++;else denied++;
                transitions++;
                pending=entries.Count(e=>e.State==0);
                executing=entries.Count(e=>e.State==1);
                Require(fence.PendingTickets==pending&&fence.Executing==executing&&pending+executing<=Capacity,"credit conservation");
                Require(fence.Generation==generation&&fence.Closed==closed,"generation and terminal state");
                Require(fence.RetirementReady==(closed&&pending==0&&executing==0),"retirement gate");
                foreach(var e in entries)
                {
                    Require(e.Ticket.Active==(e.State==0),"stale ticket reactivation");
                    if(e.Lease is not null)Require(e.Lease.Active==(e.State==1),"lease authority");
                }
            }
            fence.Close();
            foreach(var e in entries)e.Lease?.Dispose();
            Require(fence.RetirementReady,"final drain");
        }
        Require(transitions==500000,"census coverage");
        // Cancellation of a genuinely suspended asynchronous callback is
        // distinct from synchronous failure. Physical credit survives STOP.
        for(int i=0;i<64;i++)
        {
            var f=new SelectContinuationFence(maxTickets:1);
            var t=f.Register(1);
            var gate=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            using var cancel=new CancellationTokenSource();
            var invocation=f.TryInvokeAsync(t,async()=>{await gate.Task.ConfigureAwait(false);}).AsTask();
            Require(!invocation.IsCompleted&&f.Executing==1&&f.Close()&&!f.RetirementReady,"suspended STOP");
            cancel.Cancel();
            gate.SetCanceled(cancel.Token);
            bool cancelled=false;
            try{invocation.GetAwaiter().GetResult();}
            catch(OperationCanceledException e){cancelled=e.CancellationToken==cancel.Token;}
            Require(cancelled&&f.RetirementReady&&f.Executing==0&&!t.Active,"cancelled lease retires exactly once");
        }
        ExternalCreditParity();
        Console.WriteLine($"CONTINUATION_CREDIT_CENSUS_PASS histories={histories} transitions={transitions} admitted={admitted} denied={denied} async_cancellations=64 guest_executed=0");
        return 0;
    }
}
