using Ores.Net.Runtime;
using Ledger = Ores.Net.Runtime.MultiPoolReservationLedgerV1;
using Receipt = Ores.Net.Runtime.MultiPoolReservationLedgerV1.Receipt;
using ValueReceipt = Ores.Net.Runtime.MultiPoolReservationLedgerV1.ValueReceipt;

static void Need(bool ok) { if (!ok) throw new InvalidOperationException("ledger mismatch"); }
static void Phase(Barrier b) => Need(b.SignalAndWait(TimeSpan.FromSeconds(15)));
static void Usage(Ledger l, ulong a, ulong b) {
    Span<ulong> actual = stackalloc ulong[2];
    Need(l.SnapshotInto(actual) && actual[0]==a && actual[1]==b);
}
int cases=0, attempts=0, grants=0, denies=0;
foreach(int n in new[]{4,8,16,32}) foreach(int a in new[]{0,1,8,32})
foreach(int b in new[]{0,1,8,32}) foreach(int mode in new[]{0,1,2}) {
    var l=new Ledger(new ulong[]{(ulong)(8*a),(ulong)(16*b)},16);
    var foreign=new Ledger(new ulong[]{128,256},16);
    ulong?[] request={8,16};
    var foreignReceipts=new Receipt?[8];var foreignValues=new ValueReceipt[8];
    for(int i=0;i<8;i++){foreignReceipts[i]=foreign.Reserve(request);Need(foreignReceipts[i]!=null&&foreign.TryReserveValue(request,out foreignValues[i]));}
    using var phase=new Barrier(n+1);
    var admitted=new bool[n];var tasks=new Task[n];
    for(int i=0;i<n;i++) {
        int k=i;
        tasks[k]=Task.Factory.StartNew(()=>{
            Phase(phase);
            bool value=mode==1||(mode==2&&(k&1)==1);
            Receipt? r=null;ValueReceipt v=default;
            admitted[k]=value?l.TryReserveValue(request,out v):(r=l.Reserve(request))!=null;
            Phase(phase);Phase(phase);
            if(admitted[k]) {
                if(value){Need(!foreign.AcknowledgeReclaimValue(v));Need(l.AcknowledgeReclaimValue(v));}
                else{Need(!foreign.AcknowledgeReclaim(r));Need(l.AcknowledgeReclaim(r));}
            }
            Phase(phase);Phase(phase);
            if(admitted[k])Need(value?!l.AcknowledgeReclaimValue(v):!l.AcknowledgeReclaim(r));
            Phase(phase);
        },CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);
    }
    Phase(phase);Phase(phase);
    int count=admitted.Count(x=>x);Need(count==Math.Min(Math.Min(n,16),Math.Min(a,b)));
    Usage(l,(ulong)(8*count),(ulong)(16*count));
    Phase(phase);Phase(phase);Usage(l,0,0);
    bool next=l.TryReserveValue(request,out var successor);Need(next==(count>0));
    Phase(phase);Phase(phase);Need(Task.WaitAll(tasks,TimeSpan.FromSeconds(15)));
    Usage(l,next?8UL:0UL,next?16UL:0UL);if(next)Need(l.AcknowledgeReclaimValue(successor));
    Usage(l,0,0);Usage(foreign,128,256);
    for(int i=0;i<8;i++){Need(foreign.AcknowledgeReclaim(foreignReceipts[i]));Need(foreign.AcknowledgeReclaimValue(foreignValues[i]));}
    Usage(foreign,0,0);cases++;attempts+=n;grants+=count;denies+=n-count;
}
var max=new Ledger(new[]{ulong.MaxValue,ulong.MaxValue},2);
Need(max.TryReserveValue(new ulong?[]{ulong.MaxValue,ulong.MaxValue},out var full));
Need(max.Reserve(new ulong?[]{1,null})==null&&!max.TryReserveValue(new ulong?[]{null,1},out _));
Need(max.AcknowledgeReclaimValue(full)&&!max.AcknowledgeReclaimValue(full));Usage(max,0,0);
Need((cases,attempts,grants,denies)==(192,2880,444,2436));
Console.WriteLine($"NET_MANY_OWNER_PASS cases={cases} attempts={attempts} grants={grants} denied={denies} stale={grants} foreign={grants} max=1");
