using L=Ores.Net.Runtime.MultiPoolReservationLedgerV1;
using S=Ores.Net.Runtime.MultiPoolScopedAllocationV1;

// Actual host scope: read, write, dispose and ledger snapshot against a
// sequential oracle. No raw addresses escape and no guest execution claim.
internal static class DisposeHistory {
    private readonly record struct Event(int Kind, int Start, int End, int Result);
    private static void Require(bool ok) { if(!ok) throw new InvalidOperationException("dispose history mismatch"); }
    // Result: -1 closed; read returns byte; write/dispose return 1;
    // snapshot returns 5 (scope+peer) or 1 (peer only).
    private static bool Linearizable(Event[] history) {
        bool Visit(int mask, bool open, int value) {
            if(mask==15) return !open;
            for(int i=0;i<4;i++) {
                if((mask&(1<<i))!=0) continue;
                var e=history[i];
                bool ready=true;
                for(int j=0;j<4;j++)
                    if((mask&(1<<j))==0 && history[j].End<e.Start) ready=false;
                if(!ready) continue;
                int expected=e.Kind switch {0=>open?value:-1,1=>open?1:-1,2=>1,3=>open?5:1,_=>throw new InvalidOperationException()};
                if(e.Result!=expected) continue;
                if(Visit(mask|(1<<i),open&&e.Kind!=2,e.Kind==1&&open?42:value))return true;
            }
            return false;
        }
        return Visit(0,true,0);
    }
    public static void Run() {
        // Impossible torn or stale observations must not pass the oracle.
        Require(!Linearizable(new[]{new Event(0,5,6,42),new Event(1,1,2,1),new Event(2,3,4,1),new Event(3,7,8,1)}));
        Require(!Linearizable(new[]{new Event(0,1,2,0),new Event(1,3,4,1),new Event(2,5,6,1),new Event(3,7,8,5)}));
        Require(Linearizable(new[]{new Event(0,1,8,42),new Event(1,2,7,1),new Event(2,3,6,1),new Event(3,4,5,1)}));
        for(int round=0;round<128;round++) {
            var ledger=new L(new ulong[]{5,5},2);
            Require(ledger.TryReserveValue(new ulong?[]{1,1},out var peer));
            using var scope=S.TryOpen(ledger,new ulong?[]{4,4})??throw new InvalidOperationException("denied");
            var events=new Event[4]; int clock=0;
            using var gate=new Barrier(4);
            var jobs=new Task[4];
            for(int i=0;i<4;i++){
                int kind=i;
                jobs[i]=Task.Factory.StartNew(()=>{
                    if(!gate.SignalAndWait(TimeSpan.FromSeconds(10)))throw new TimeoutException();
                    int start=Interlocked.Increment(ref clock), result;
                    try {
                        switch(kind) {
                            case 0: result=scope.Read(0,0);break;
                            case 1: scope.Write(0,0,42);result=1;break;
                            case 2: scope.Dispose();result=1;break;
                            case 3:
                                var counts=new ulong[2];Require(ledger.SnapshotInto(counts));
                                Require(counts[0]==counts[1]&&(counts[0]==1||counts[0]==5));
                                result=(int)counts[0];break;
                            default: throw new InvalidOperationException();
                        }
                    }catch(ObjectDisposedException) when(kind==0||kind==1){result=-1;}
                    int end=Interlocked.Increment(ref clock);events[kind]=new Event(kind,start,end,result);
                },CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);
            }
            Require(Task.WaitAll(jobs,TimeSpan.FromSeconds(20)));
            Require(Linearizable(events));
            var final=new ulong[2];Require(ledger.SnapshotInto(final)&&final.SequenceEqual(new ulong[]{1,1}));
            Require(ledger.AcknowledgeReclaimValue(peer));
            Require(ledger.SnapshotInto(final)&&final.SequenceEqual(new ulong[2]));
        }
        Console.WriteLine("NET_DISPOSE_HISTORY_PASS rounds=128 operations=512 oracle_controls=3");
    }
}
