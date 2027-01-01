using Ores.Net.Runtime;
static void Check(bool ok) { if (!ok) throw new Exception("payload charge invariant"); }
static void Denied(Action f) { try { f(); } catch (InvalidOperationException) { return; } throw new Exception("unexpected admission"); }
for (int n = 1; n <= 64; ++n) {
    foreach (bool reverse in new[]{false,true}) {
        using var h = new ActorSlabTemporalHeap(new ActorSlabHeapConfig(65536,65536){HandleCapacity=3},3,3);
        var a=h.Allocate(n); var b=h.Allocate(n+1); _=h.Allocate(n+2);
        var r1=h.Acquire(a,ActorSlabTemporalHeap.Mode.Read);
        var r2=h.Acquire(a,ActorSlabTemporalHeap.Mode.Read);
        var w=h.Acquire(b,ActorSlabTemporalHeap.Mode.Write); w.Write(new byte[]{42});
        void Snapshot(bool open,int live,int retiring,int loans) {
            var m=h.GetMemoryUsage();
            Check(m==new ActorSlabTemporalHeap.PayloadUsage(open,(nuint)live,(nuint)retiring,(nuint)(live+retiring),loans));
        }
        Snapshot(true,3*n+3,0,3);
        h.Destroy(a); Snapshot(true,2*n+3,n,3);
        h.Dispose(); Snapshot(false,0,2*n+1,3);
        Denied(()=>h.Acquire(b,ActorSlabTemporalHeap.Mode.Read)); Snapshot(false,0,2*n+1,3);
        var buf=new byte[1];
        if(reverse){
            w.Read(buf); Check(buf[0]==42); w.Dispose(); Snapshot(false,0,n,2);
            r2.Dispose(); r2.Dispose(); Snapshot(false,0,n,1); r1.Dispose();
        } else {
            r1.Dispose(); r1.Dispose(); Snapshot(false,0,2*n+1,2);
            r2.Read(buf); Check(buf[0]==0); r2.Dispose(); Snapshot(false,0,n+1,1);
            w.Read(buf); Check(buf[0]==42); w.Dispose();
        }
        Snapshot(false,0,0,0);
        Denied(()=>r1.Read(buf)); Denied(()=>w.Write(buf));
    }
}
Console.WriteLine("PINNED_PAYLOAD_CHARGE_PASS cases=128");
