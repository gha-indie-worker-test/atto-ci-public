// Actual concurrent managed fence; independent finite sequential oracle.
// This proves only checked recorded histories, not arbitrary executions.
using System;
using System.Threading;
using System.Threading.Tasks;
using Ores.Net.Runtime;

static class Program
{
    enum Op { Claim0, Claim1, Cancel0, Cancel1, Close, Advance, Release, Ready }
    readonly record struct Event(Op Op, int Begin, int End, bool Result);
    readonly record struct State(bool P0, bool P1, int Running, ulong Generation, bool Closed, bool OriginalActive=false);
    static void Require(bool ok) { if (!ok) throw new InvalidOperationException("fence history mismatch"); }
    static (State, bool) Step(State s, Op op)
    {
        switch (op)
        {
            case Op.Claim0: return s.P0 ? (s with { P0=false, Running=s.Running+1 }, true) : (s,false);
            case Op.Claim1: return s.P1 ? (s with { P1=false, Running=s.Running+1 }, true) : (s,false);
            case Op.Cancel0: return s.P0 ? (s with { P0=false },true) : (s,false);
            case Op.Cancel1: return s.P1 ? (s with { P1=false },true) : (s,false);
            case Op.Close: return s.Closed ? (s,false) : (s with { Closed=true,P0=false,P1=false },true);
            case Op.Advance: return s.Closed || s.Generation!=1 || s.Running!=0 ? (s,false) : (s with { Generation=2,P0=false,P1=false },true);
            case Op.Release: return !s.OriginalActive ? (s,false) : (s with { Running=s.Running-1, OriginalActive=false },true);
            case Op.Ready: return (s,s.Closed && s.Running==0 && !s.P0 && !s.P1);
            default: throw new InvalidOperationException();
        }
    }
    static bool Check(State initial, Event[] events, State final)
    {
        bool Visit(State s, int done)
        {
            if(done==7) return s==final;
            for(int i=0;i<3;i++)
            {
                if((done&(1<<i))!=0) continue;
                bool blocked=false;
                for(int j=0;j<3;j++) if((done&(1<<j))==0 && events[j].End<events[i].Begin) blocked=true;
                if(blocked) continue;
                var (next,result)=Step(s,events[i].Op);
                if(result==events[i].Result && Visit(next,done|(1<<i))) return true;
            }
            return false;
        }
        return Visit(initial,0);
    }
    static void EmitReceipt(bool preclaim, Event[] events, State final)
    {
        var path=Environment.GetEnvironmentVariable("ATTO_COMPLETION_RECEIPTS");
        if(string.IsNullOrEmpty(path)) return;
        var receipt=new {
            schema="atto.completion.history.v1", preclaim,
            events=System.Linq.Enumerable.ToArray(System.Linq.Enumerable.Select(events,e=>new {
                op=e.Op.ToString().ToLowerInvariant(), begin=e.Begin-1, end=e.End-1, result=e.Result
            })),
            final=new {pending=new[]{final.P0,final.P1}, running=final.Running,
                generation=final.Generation, closed=final.Closed, original_active=final.OriginalActive}
        };
        System.IO.File.AppendAllText(path,System.Text.Json.JsonSerializer.Serialize(receipt)+"\n");
    }
    static int Run(bool preclaim, Op[] ops, int round, int[]? ordered = null, bool rendezvous = false)
    {
        var f=new SelectContinuationFence(1,2);
        var tickets=new[]{f.Register(1),f.Register(1)};
        var original=preclaim?f.TryClaim(tickets[0]):null;
        Require(!preclaim || original is not null);
        var initial=new State(!preclaim,true,preclaim?1:0,1,false,preclaim);
        var leases=new SelectContinuationFence.Execution?[3];
        var events=new Event[3];
        int clock=0;
        using var barrier=new Barrier(3);
        using var invoked=new Barrier(3);
        Require(!rendezvous || ordered is null);
        void Invoke(int k)
        {
                for(int j=0;j<(round+k*7)%11;j++) Thread.Yield();
                int begin=Interlocked.Increment(ref clock);
                // Align invocation intervals, not internal lock acquisition. Each actual
                // runtime call occurs after all three invocations have begun.
                if(rendezvous && !invoked.SignalAndWait(TimeSpan.FromSeconds(10)))
                    throw new TimeoutException("identity invocation rendezvous");
                if((round+k)%3==0) Thread.Yield();
                bool result=ops[k] switch {
                    Op.Claim0 => (leases[k]=f.TryClaim(tickets[0])) is not null,
                    Op.Claim1 => (leases[k]=f.TryClaim(tickets[1])) is not null,
                    Op.Cancel0 => tickets[0].Close(),
                    Op.Cancel1 => tickets[1].Close(),
                    Op.Close => f.Close(),
                    Op.Advance => f.Advance(1),
                    Op.Release => original?.Close()??false,
                    Op.Ready => f.RetirementReady,
                    _ => throw new InvalidOperationException()
                };
                events[k]=new Event(ops[k],begin,Interlocked.Increment(ref clock),result);
        }
        if(ordered is not null)
        {
            // Execute on separate threads, but join each response before invoking the next.
            foreach(int k in ordered)
                Task.Factory.StartNew(()=>Invoke(k),CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default).GetAwaiter().GetResult();
        }
        else
        {
            var tasks=new Task[3];
            for(int i=0;i<3;i++)
            {
                int k=i;
                tasks[i]=Task.Factory.StartNew(()=>{barrier.SignalAndWait(); Invoke(k);},CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);
            }
            Task.WaitAll(tasks);
        }
        var final=new State(tickets[0].Active,tickets[1].Active,f.Executing,f.Generation,f.Closed,original?.Active==true);
        Require(f.PendingTickets==(final.P0?1:0)+(final.P1?1:0));
        int held=original?.Active==true?1:0;
        foreach(var lease in leases) if(lease?.Active==true) held++;
        Require(held==final.Running);
        Require(f.RetirementReady==(final.Closed && held==0 && !final.P0 && !final.P1));
        Require(Check(initial,events,final));
        EmitReceipt(preclaim,events,final);
        int overlaps=0;
        for(int i=0;i<3;i++)for(int j=i+1;j<3;j++)
            if(events[i].Begin<events[j].End && events[j].Begin<events[i].End) overlaps++;
        f.Close(); original?.Close(); foreach(var lease in leases) lease?.Close();
        Require(f.RetirementReady);
        return overlaps;
    }
    static void Main()
    {
        var initial=new State(true,true,0,1,false);
        var final=new State(false,false,1,1,true);
        Require(!Check(initial,new[]{new Event(Op.Claim0,0,4,true),new Event(Op.Cancel0,1,5,true),new Event(Op.Close,2,3,true)},final));
        Require(!Check(initial,new[]{new Event(Op.Close,0,1,true),new Event(Op.Claim0,2,3,true),new Event(Op.Cancel1,4,5,false)},final));
        Require(Check(initial,new[]{new Event(Op.Close,2,3,true),new Event(Op.Claim0,0,1,true),new Event(Op.Cancel1,4,5,false)},final));
        Require(!Check(new State(false,true,1,1,false,true),new[]{new Event(Op.Close,0,1,true),new Event(Op.Ready,2,3,true),new Event(Op.Release,4,5,true)},new State(false,false,0,1,true)));
        // Both releases name the same original physical lease, not any running lease.
        var twoRunning = new State(false,false,2,1,false,true);
        var oneRunning = new State(false,false,1,1,false,false);
        Require(Check(twoRunning,new[]{new Event(Op.Release,0,1,true),new Event(Op.Release,2,3,false),new Event(Op.Ready,4,5,false)},oneRunning));
        Require(!Check(twoRunning,new[]{new Event(Op.Release,0,1,true),new Event(Op.Release,2,3,true),new Event(Op.Ready,4,5,false)},new State(false,false,0,1,false)));
        // A claim-generated lease cannot be closed via the original-release operation.
        Require(!Check(new State(false,false,1,1,false),new[]{new Event(Op.Release,0,1,true),new Event(Op.Ready,2,3,false),new Event(Op.Ready,4,5,false)},new State(false,false,0,1,false)));
        (bool,Op[])[] scenarios={
            (false,new[]{Op.Claim0,Op.Cancel0,Op.Close}),
            (false,new[]{Op.Claim0,Op.Claim0,Op.Advance}),
            (false,new[]{Op.Claim0,Op.Claim1,Op.Close}),
            (false,new[]{Op.Claim0,Op.Advance,Op.Close}),
            (false,new[]{Op.Advance,Op.Advance,Op.Cancel1}),
            (false,new[]{Op.Cancel0,Op.Cancel1,Op.Advance}),
            (true,new[]{Op.Release,Op.Close,Op.Ready}),
            (true,new[]{Op.Release,Op.Advance,Op.Claim1}),
            (true,new[]{Op.Release,Op.Advance,Op.Close}),
            (true,new[]{Op.Close,Op.Ready,Op.Claim1}),
            (false,new[]{Op.Close,Op.Close,Op.Ready}),
            (true,new[]{Op.Release,Op.Cancel1,Op.Claim1})
        };
        // Retain the original twelve race scenarios and add identity-specific ones.
        (bool,Op[])[] identityScenarios={
            (true,new[]{Op.Claim1,Op.Release,Op.Release}),
            (false,new[]{Op.Claim0,Op.Release,Op.Close}),
            (true,new[]{Op.Release,Op.Release,Op.Advance})
        };
        int histories=0, overlaps=0;
        foreach(var (preclaim,ops) in scenarios) for(int r=0;r<256;r++) { overlaps+=Run(preclaim,ops,r); histories++; }
        Require(histories==3072 && overlaps>0);
        Console.WriteLine($"MANAGED_COMPLETION_LINEARIZABILITY_PASS histories={histories} operations={histories*3} overlapping_pairs={overlaps} mutation_controls=3 positive_controls=1");
        int identityHistories=0, identityOverlaps=0, orderedHistories=0;
        foreach(var (preclaim,ops) in identityScenarios) for(int r=0;r<256;r++)
        { int observed=Run(preclaim,ops,r,rendezvous:true);
          Require(observed==3); identityOverlaps+=observed; identityHistories++; }
        int[][] orders={new[]{0,1,2},new[]{0,2,1},new[]{1,0,2},new[]{1,2,0},new[]{2,0,1},new[]{2,1,0}};
        foreach(var (preclaim,ops) in System.Linq.Enumerable.Concat(scenarios,identityScenarios))
          foreach(var order in orders)
          { Require(Run(preclaim,ops,0,order)==0); orderedHistories++; }
        Require(identityHistories==768 && identityOverlaps==2304 && orderedHistories==90);
        Console.WriteLine($"MANAGED_RELEASE_IDENTITY_PASS overlapping_scenarios={identityHistories} overlapping_pairs={identityOverlaps} ordered_histories={orderedHistories} additional_operations={(identityHistories+orderedHistories)*3} identity_negative_controls=2 identity_positive_controls=1");
    }
}
