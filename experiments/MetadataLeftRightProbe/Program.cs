using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

// HOST_ONLY four-entry metadata snapshot probe. SC Interlocked operations, trusted fixed
// slots, detached snapshot identities. No guest or scheduler integration.
internal static class Program
{
    private enum Publish { Published, Foreign, Stale, Exhausted, RepairPending, Busy, Invalid }
    private enum Step { Idle, Waiting, Repaired, Busy }
    private readonly record struct Entry(ulong Key,ulong Value);
    private static bool Valid(Entry[] table){
        if(table.Length!=4)return false;
        ulong prev=0;bool ended=false;
        foreach(var e in table){
            if(e.Key==0){if(e.Value!=0)return false;ended=true;}
            else if(ended||e.Key<=prev)return false;else prev=e.Key;
        }
        return true;
    }
    private sealed class Store
    {
        public sealed class Snapshot
        {
            internal object Owner { get; }
            public ulong Revision { get; }
            private readonly Entry[] table;
            public Entry[] CopyTable()=> (Entry[])table.Clone();
            internal Snapshot(object owner, ulong revision, Entry[] table)
            { Owner=owner; Revision=revision; this.table=table; }
        }
        private readonly object identity=new();
        private readonly long[] tickets=new long[2], cells=new long[18];
        private int active, gate, old, cursor;
        private bool pending, watching;
        private ulong observed;
        private static ulong Load(ref long p) => unchecked((ulong)Interlocked.Read(ref p));
        private static void Put(ref long p, ulong v) => Interlocked.Exchange(ref p,unchecked((long)v));
        private bool Enter() => Interlocked.CompareExchange(ref gate,1,0)==0;
        private void Leave() => Interlocked.Exchange(ref gate,0);
        public Store(ulong revision=0,Entry[]? table=null)
        { var copy=table==null?new Entry[4]:(Entry[])table.Clone();if(!Valid(copy))throw new ArgumentException();for(int s=0;s<2;s++){Put(ref cells[s*9],revision);for(int i=0;i<4;i++){Put(ref cells[s*9+1+2*i],copy[i].Key);Put(ref cells[s*9+2+2*i],copy[i].Value);}} }
        public Snapshot? Read(int id)
        {
            if(id<0 || id>=tickets.Length)return null;
            ref long slot=ref tickets[id]; ulong t=Load(ref slot);
            if((t&1)!=0 || t>=ulong.MaxValue-1 ||
               unchecked((ulong)Interlocked.CompareExchange(ref slot,unchecked((long)(t+1)),unchecked((long)t)))!=t)return null;
            ulong r; Entry[] table;
            try{
                // Ensure even a failed snapshot allocation retires the reader ticket.
                table=new Entry[4];
                int a=Interlocked.CompareExchange(ref active,0,0)*9;
                r=Load(ref cells[a]);for(int i=0;i<4;i++)table[i]=new Entry(Load(ref cells[a+1+2*i]),Load(ref cells[a+2+2*i]));
            }finally{Put(ref slot,t+2);}
            return new Snapshot(identity,r,table);
        }
        public Publish TryPublish(Snapshot? token,Entry[]? table)
        {
            if(token==null || !ReferenceEquals(token.Owner,identity))return Publish.Foreign;
            if(table==null||table.Length!=4)return Publish.Invalid;var copy=(Entry[])table.Clone();if(!Valid(copy))return Publish.Invalid;
            if(!Enter())return Publish.Busy;
            try{
                int a=Interlocked.CompareExchange(ref active,0,0);
                ulong r=Load(ref cells[9*a]);
                if(token.Revision!=r)return Publish.Stale;
                if(r==ulong.MaxValue)return Publish.Exhausted;
                if(pending)return Publish.RepairPending;
                old=a; cursor=0; watching=false;
                Put(ref cells[9*(1-a)],r+1);for(int i=0;i<4;i++){Put(ref cells[9*(1-a)+1+2*i],copy[i].Key);Put(ref cells[9*(1-a)+2+2*i],copy[i].Value);}
                pending=true;Interlocked.Exchange(ref active,1-a);
                return Publish.Published;
            }finally{Leave();}
        }
        public Step TryStep()
        {
            if(!Enter())return Step.Busy;
            try{
                if(!pending)return Step.Idle;
                while(cursor<tickets.Length){
                    if(!watching){observed=Load(ref tickets[cursor]);watching=true;}
                    if((observed&1)!=0 && Load(ref tickets[cursor])==observed)return Step.Waiting;
                    cursor++;watching=false;
                }
                for(int i=0;i<9;i++)Put(ref cells[9*old+i],Load(ref cells[9*(1-old)+i]));
                pending=false;return Step.Repaired;
            }finally{Leave();}
        }
        // Test fixture only: invoked with no concurrent user of this slot.
        internal void SeedTicket(int slot,ulong value)=>Put(ref tickets[slot],value);
    }
    private static void Check(bool ok){if(!ok)throw new InvalidOperationException("regression");}
    private static void Main(){
        var empty=new Entry[4];var initial=new Entry[]{new(1,0),new(2,~0UL),new(3,0),new(4,~0UL)};
        var a=new Store();var b=new Store();var t=a.Read(0)!;
        Check(b.TryPublish(t,initial)==Publish.Foreign);
        foreach(var bad in new Entry[][]{new Entry[]{new(1,1),new(1,2),default,default},new Entry[]{new(2,1),new(1,1),default,default},new Entry[]{new(0,1),default,default,default},new Entry[]{default,new(1,1),default,default},new Entry[5]}){
            Check(a.TryPublish(t,bad)==Publish.Invalid&&a.Read(0)!.CopyTable().SequenceEqual(empty));
        }
        var high=new Entry[]{new(1,0),new(1UL<<63,7),new(ulong.MaxValue,9),default};
        var highKeys=new Store();
        Check(highKeys.TryPublish(highKeys.Read(0),high)==Publish.Published);
        Check(highKeys.Read(0)!.CopyTable().SequenceEqual(high));
        Check(highKeys.TryStep()==Step.Repaired);
        Check(highKeys.TryPublish(highKeys.Read(0),new Entry[]{new(ulong.MaxValue,9),new(1UL<<63,7),default,default})==Publish.Invalid);
        var copy=(Entry[])initial.Clone();Check(a.TryPublish(t,copy)==Publish.Published);Array.Clear(copy);
        var fresh=a.Read(0)!;var detached=fresh.CopyTable();Array.Clear(detached);Check(fresh.CopyTable().SequenceEqual(initial));
        Check(a.TryPublish(fresh,empty)==Publish.RepairPending);
        Check(a.TryStep()==Step.Repaired&&a.TryPublish(fresh,empty)==Publish.Published);
        Check(a.TryStep()==Step.Repaired&&a.TryPublish(t,initial)==Publish.Stale);
        var edge=new Store(ulong.MaxValue);Check(edge.TryPublish(edge.Read(0),initial)==Publish.Exhausted);
        var counter=new Store(0,initial);
        void Work(int slot){
            for(int i=0;i<5000;i++){
                for(;;){
                    var v=counter.Read(slot)!;var next=v.CopyTable();
                    Check(next[1].Value==~next[0].Value&&next[3].Value==~next[2].Value);
                    int k=slot*2;ulong n=next[k].Value+1;
                    next[k]=new Entry((ulong)k+1,n);next[k+1]=new Entry((ulong)k+2,~n);
                    var p=counter.TryPublish(v,next);if(p==Publish.Published)break;
                    Check(p==Publish.Stale||p==Publish.RepairPending||p==Publish.Busy);counter.TryStep();Thread.Yield();
                }counter.TryStep();
            }
        }
        Check(Task.WaitAll(new[]{Task.Run(()=>Work(0)),Task.Run(()=>Work(1))},TimeSpan.FromSeconds(30)));
        counter.TryStep();var end=counter.Read(0)!;
        Check(end.Revision==10000&&end.CopyTable().SequenceEqual(new Entry[]{new(1,5000),new(2,~5000UL),new(3,5000),new(4,~5000UL)}));
        Console.WriteLine("PASS: .NET metadata batch, detached immutable input, malformed tables and 10000 updates");
    }
}
