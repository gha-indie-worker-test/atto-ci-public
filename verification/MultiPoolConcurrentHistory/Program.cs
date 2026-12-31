using L = Ores.Net.Runtime.MultiPoolReservationLedgerV1;
using V = Ores.Net.Runtime.MultiPoolReservationLedgerV1.ValueReceipt;

// Trusted host ledger only. Each observed history must match a sequential
// execution respecting recorded invocation and response boundaries.
internal static class Program {
    static readonly int[][] Orders = {
        new[]{0,1,2}, new[]{0,2,1}, new[]{1,0,2},
        new[]{1,2,0}, new[]{2,0,1}, new[]{2,1,0}
    };
    readonly record struct Handle(L.Receipt? Object, V Value, bool IsValue, bool Granted);
    static void Need(bool ok) { if(!ok) throw new InvalidOperationException("ledger invariant"); }
    static ulong[] Snapshot(L ledger) { var u=new ulong[2]; Need(ledger.SnapshotInto(u)); return u; }
    static Handle Reserve(L ledger, ulong[] request, bool value) {
        ulong?[] r={request[0],request[1]};
        if(value) { bool ok=ledger.TryReserveValue(r,out var receipt); return new(null,receipt,true,ok); }
        var obj=ledger.Reserve(r); return new(obj,default,false,obj is not null);
    }
    static bool Release(L ledger,Handle h) => h.IsValue
        ? ledger.AcknowledgeReclaimValue(h.Value) : ledger.AcknowledgeReclaim(h.Object);
    static bool Matches(ulong[] cap,ulong[] peer,ulong[][] req,bool[] granted,int[] begin,int[] end,ulong[] observed) {
        foreach(var order in Orders) {
            bool legal=true;
            for(int i=0;i<3;i++) for(int j=i+1;j<3;j++)
                if(end[order[j]]<begin[order[i]]) legal=false;
            if(!legal) continue;
            var u=(ulong[])peer.Clone(); var accepted=new bool[2];
            foreach(int k in order) {
                if(k==2) { u[0]-=peer[0];u[1]-=peer[1];continue; }
                accepted[k]=req[k][0]<=cap[0]-u[0] && req[k][1]<=cap[1]-u[1];
                if(accepted[k]) {u[0]+=req[k][0];u[1]+=req[k][1];}
            }
            if(accepted.SequenceEqual(granted)&&u.SequenceEqual(observed)) return true;
        }
        return false;
    }
    static Task<T> Worker<T>(Func<T> f) => Task.Factory.StartNew(f,CancellationToken.None,
        TaskCreationOptions.LongRunning,TaskScheduler.Default);
    static void Phase(Barrier b) { Need(b.SignalAndWait(TimeSpan.FromSeconds(10))); }
    static void Main() {
        ulong[][] unit={new ulong[]{1,1},new ulong[]{1,1}};
        Need(!Matches(new ulong[]{1,1},new ulong[]{1,1},unit,new[]{true,false},new[]{1,3,5},new[]{2,4,6},new ulong[]{1,1}));
        Need(Matches(new ulong[]{1,1},new ulong[]{1,1},unit,new[]{true,false},new[]{3,5,1},new[]{4,6,2},new ulong[]{1,1}));
        int histories=0,stale=0,duplicate=0;
        // object-only, value-only, and mixed receipt traffic share one ledger.
        for(int mode=0;mode<3;mode++) {
            for(ulong ca=1;ca<=3;ca++) for(ulong cb=1;cb<=3;cb++)
            for(ulong pa=0;pa<=ca;pa++) for(ulong pb=0;pb<=cb;pb++)
            for(ulong a=1;a<=2;a++) for(ulong b=1;b<=2;b++)
            for(ulong x=1;x<=2;x++) for(ulong y=1;y<=2;y++) {
                ulong[] cap={ca,cb},peer={pa,pb}; ulong[][] req={new[]{a,b},new[]{x,y}};
                var ledger=new L(cap,3);
                var old=Reserve(ledger,peer,mode==1); Need(old.Granted);
                var handles=new Handle[2];var begin=new int[3];var end=new int[3];int clock=0;
                using var start=new Barrier(3);
                Task<bool> Run(int k) => Worker(()=>{
                    Phase(start);begin[k]=Interlocked.Increment(ref clock);
                    bool ok=true;
                    if(k==2)ok=Release(ledger,old);
                    else handles[k]=Reserve(ledger,req[k],mode==1||(mode==2&&k==1));
                    end[k]=Interlocked.Increment(ref clock);return ok;
                });
                var jobs=new[]{Run(0),Run(1),Run(2)};
                Need(Task.WaitAll(jobs,TimeSpan.FromSeconds(15)));Need(jobs[2].Result);
                var used=Snapshot(ledger);
                Need(Matches(cap,peer,req,handles.Select(h=>h.Granted).ToArray(),begin,end,used));
                Need(!Release(ledger,old));Need(Snapshot(ledger).SequenceEqual(used));stale++;
                foreach(var h in handles)if(h.Granted)Need(Release(ledger,h));
                Need(Snapshot(ledger).SequenceEqual(new ulong[2]));
                var next=Reserve(ledger,cap,mode!=0);Need(next.Granted);
                Need(!Release(ledger,old));Need(Snapshot(ledger).SequenceEqual(cap));stale++;
                using var race=new Barrier(2);
                var d1=Worker(()=>{Phase(race);return Release(ledger,next);});
                var d2=Worker(()=>{Phase(race);return Release(ledger,next);});
                Need(Task.WaitAll(new Task[]{d1,d2},TimeSpan.FromSeconds(15)));
                Need(d1.Result!=d2.Result);Need(Snapshot(ledger).SequenceEqual(new ulong[2]));
                duplicate++;histories++;
            }
        }
        Need(histories==3888&&stale==7776&&duplicate==3888);
        Console.WriteLine($"NET_LEDGER_HISTORY_PASS histories={histories} stale={stale} duplicate_races={duplicate} receipt_modes=3 ordering_controls=2");
    }
}
