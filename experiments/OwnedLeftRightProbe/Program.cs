using System;
using System.Threading;
using System.Threading.Tasks;

// HOST_ONLY scalar snapshot probe. SC Interlocked operations, trusted fixed
// slots, detached snapshot identities. No guest or scheduler integration.
internal static class Program
{
    private enum Publish { Published, Foreign, Stale, Exhausted, RepairPending, Busy }
    private enum Step { Idle, Waiting, Repaired, Busy }
    private enum BudgetStep { Idle, Waiting, Pending, Repaired, Busy }
    private sealed class Store
    {
        public sealed class Snapshot
        {
            internal object Owner { get; }
            public ulong Revision { get; }
            public ulong Value { get; }
            internal Snapshot(object owner, ulong revision, ulong value)
            { Owner=owner; Revision=revision; Value=value; }
        }
        private readonly object identity=new();
        private readonly long[] tickets=new long[2], cells=new long[4];
        private int active, gate, old, cursor;
        private bool pending, watching;
        private ulong observed;
        private static ulong Load(ref long p) => unchecked((ulong)Interlocked.Read(ref p));
        private static void Put(ref long p, ulong v) => Interlocked.Exchange(ref p,unchecked((long)v));
        private bool Enter() => Interlocked.CompareExchange(ref gate,1,0)==0;
        private void Leave() => Interlocked.Exchange(ref gate,0);
        public Store(ulong revision=0,ulong value=0)
        { cells[0]=cells[2]=unchecked((long)revision); cells[1]=cells[3]=unchecked((long)value); }
        public Snapshot? Read(int id)
        {
            if(id<0 || id>=tickets.Length)return null;
            ref long slot=ref tickets[id]; ulong t=Load(ref slot);
            if((t&1)!=0 || t>=ulong.MaxValue-1 ||
               unchecked((ulong)Interlocked.CompareExchange(ref slot,unchecked((long)(t+1)),unchecked((long)t)))!=t)return null;
            ulong r,v;
            try{
                int a=Interlocked.CompareExchange(ref active,0,0)*2;
                r=Load(ref cells[a]); v=Load(ref cells[a+1]);
            }finally{Put(ref slot,t+2);}
            return new Snapshot(identity,r,v);
        }
        public Publish TryPublish(Snapshot? token,ulong value)
        {
            if(token==null || !ReferenceEquals(token.Owner,identity))return Publish.Foreign;
            if(!Enter())return Publish.Busy;
            try{
                int a=Interlocked.CompareExchange(ref active,0,0);
                ulong r=Load(ref cells[2*a]);
                if(token.Revision!=r)return Publish.Stale;
                if(r==ulong.MaxValue)return Publish.Exhausted;
                if(pending)return Publish.RepairPending;
                old=a; cursor=0; watching=false;
                Put(ref cells[2*(1-a)],r+1);Put(ref cells[2*(1-a)+1],value);
                pending=true;Interlocked.Exchange(ref active,1-a);
                return Publish.Published;
            }finally{Leave();}
        }
        public Step TryStep() => TryStepBudgeted(tickets.Length) switch
        {
            BudgetStep.Idle => Step.Idle,
            BudgetStep.Waiting => Step.Waiting,
            BudgetStep.Repaired => Step.Repaired,
            BudgetStep.Busy => Step.Busy,
            _ => throw new InvalidOperationException("full scan")
        };
        public BudgetStep TryStepBudgeted(int maxSlots)
        {
            if(maxSlots<0)throw new ArgumentOutOfRangeException(nameof(maxSlots));
            if(!Enter())return BudgetStep.Busy;
            try{
                if(!pending)return BudgetStep.Idle;
                if(maxSlots==0)return BudgetStep.Pending;
                int scanned=0;
                while(cursor<tickets.Length && scanned<maxSlots){
                    scanned++;
                    if(!watching){observed=Load(ref tickets[cursor]);watching=true;}
                    if((observed&1)!=0 && Load(ref tickets[cursor])==observed)return BudgetStep.Waiting;
                    cursor++;watching=false;
                }
                if(cursor<tickets.Length)return BudgetStep.Pending;
                Put(ref cells[2*old],Load(ref cells[2*(1-old)]));
                Put(ref cells[2*old+1],Load(ref cells[2*(1-old)+1]));
                pending=false;return BudgetStep.Repaired;
            }finally{Leave();}
        }
        // Test fixture only: invoked with no concurrent user of this slot.
        internal void SeedTicket(int slot,ulong value)=>Put(ref tickets[slot],value);
    }
    private static void Check(bool ok){if(!ok)throw new InvalidOperationException("regression");}
    private static void Main()
    {
        var a=new Store();var b=new Store();var t=a.Read(0)!;
        Check(b.TryPublish(t,99)==Publish.Foreign && a.TryPublish(null,99)==Publish.Foreign);
        Check(a.TryPublish(t,1)==Publish.Published && a.TryPublish(t,2)==Publish.Stale);
        var f=a.Read(0)!;Check(a.TryPublish(f,0)==Publish.RepairPending);
        Check(a.TryStep()==Step.Repaired && a.TryPublish(f,0)==Publish.Published);
        Check(a.TryStep()==Step.Repaired && a.TryPublish(t,99)==Publish.Stale);
        var retired=new Store().Read(0)!;Check(new Store().TryPublish(retired,8)==Publish.Foreign);
        var e=new Store(ulong.MaxValue-1,7);Check(e.TryPublish(e.Read(0),8)==Publish.Published);
        Check(e.TryStep()==Step.Repaired && e.TryPublish(e.Read(0),9)==Publish.Exhausted && e.Read(0)!.Value==8);
        var h=new Store();var first=h.Read(1)!;h.SeedTicket(0,1);
        Check(h.TryPublish(first,1)==Publish.Published && h.TryStep()==Step.Waiting);
        Check(h.TryPublish(h.Read(1),2)==Publish.RepairPending);
        h.SeedTicket(0,2);Check(h.TryStep()==Step.Repaired);
        h.SeedTicket(0,ulong.MaxValue-3);Check(h.Read(0)!=null && h.Read(0)==null && h.Read(2)==null);
        var bounded=new Store();var initial=bounded.Read(1)!;
        bounded.SeedTicket(0,1);
        Check(bounded.TryPublish(initial,42)==Publish.Published);
        Check(bounded.TryStepBudgeted(0)==BudgetStep.Pending);
        Check(bounded.TryStepBudgeted(1)==BudgetStep.Waiting);
        bounded.SeedTicket(0,2);bounded.SeedTicket(0,3);
        Check(bounded.TryStepBudgeted(1)==BudgetStep.Pending);
        Check(bounded.TryPublish(bounded.Read(1),43)==Publish.RepairPending);
        Check(bounded.TryStepBudgeted(1)==BudgetStep.Repaired);
        bounded.SeedTicket(0,4);
        Check(bounded.Read(0)!.Value==42 && bounded.TryStepBudgeted(0)==BudgetStep.Idle);
        bool negative=false;
        try{bounded.TryStepBudgeted(-1);}catch(ArgumentOutOfRangeException){negative=true;}
        Check(negative);
        var counter=new Store();
        void Work(int slot){
            for(int i=0;i<10000;i++){
                for(;;){
                    var v=counter.Read(slot)!;Check(v!=null && v.Revision==v.Value);
                    var p=counter.TryPublish(v,v!.Value+1);if(p==Publish.Published)break;
                    Check(p==Publish.Stale||p==Publish.RepairPending||p==Publish.Busy);
                    counter.TryStepBudgeted(1);Thread.Yield();
                }counter.TryStepBudgeted(1);
            }
        }
        var tasks=new[]{Task.Run(()=>Work(0)),Task.Run(()=>Work(1))};
        Check(Task.WaitAll(tasks,TimeSpan.FromSeconds(30)));
        counter.TryStep();var end=counter.Read(0)!;
        Check(end.Revision==20000 && end.Value==20000);
        Console.WriteLine("NET_BUDGET_REPAIR_PASS publications=20000");
    }
}
