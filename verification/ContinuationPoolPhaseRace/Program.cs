using Ores.Net.Runtime;
internal static class Program {
    static void Require(bool ok,string message) { if(!ok) throw new Exception(message); }
    static async Task Run(bool fail) {
        var p=new MultiPoolReservationLedgerV1([ulong.MaxValue,ulong.MaxValue],3);
        var a=new SelectContinuationFence(1,1);var b=new SelectContinuationFence(1,1);
        Require(p.TryReserveValue([ulong.MaxValue-1,2],out var ra),"reserve A");
        Require(p.TryReserveValue([1,ulong.MaxValue-2],out var rb),"reserve B");
        var ta=a.Register(1);var tb=b.Register(1);
        static TaskCompletionSource Gate()=>new(TaskCreationOptions.RunContinuationsAsynchronously);
        var aClaim=Gate();var bClaim=Gate();var release=Gate();var peerDone=Gate();var subjectRelease=Gate();
        async Task<bool> ActorA(){
            using var e=a.TryClaim(ta)??throw new Exception("claim A");
            aClaim.SetResult();await release.Task;
            Require(e.Close(),"release A");await peerDone.Task;await subjectRelease.Task;
            Require(a.RetirementReady,"A ready");
            return !fail&&p.AcknowledgeReclaimValue(ra);
        }
        async Task<bool> ActorB(){
            using var e=b.TryClaim(tb)??throw new Exception("claim B");
            bClaim.SetResult();await release.Task;
            Require(e.Close(),"release B");Require(b.RetirementReady,"B ready");
            bool result=p.AcknowledgeReclaimValue(rb);peerDone.SetResult();return result;
        }
        var x=Task.Run(ActorA);var y=Task.Run(ActorB);
        await Task.WhenAll(aClaim.Task,bClaim.Task).WaitAsync(TimeSpan.FromSeconds(5));
        Require(a.Close()&&b.Close(),"STOP");
        Require(!a.RetirementReady&&!b.RetirementReady,"early readiness");
        ulong[] used=[0,0];Require(p.SnapshotInto(used)&&used.SequenceEqual(new[]{ulong.MaxValue,ulong.MaxValue}),"STOP lost charge");
        Require(!p.TryReserveValue([1,null],out _)&&!p.TryReserveValue([null,1],out _),"premature capacity");
        release.SetResult();
        await peerDone.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Require(p.SnapshotInto(used)&&used.SequenceEqual(new ulong[]{ulong.MaxValue-1,2}),"peer-only refund vector");
        Require(!p.AcknowledgeReclaimValue(rb),"peer replay before A reclaim");
        Require(p.TryReserveValue([1,ulong.MaxValue-2],out var intermediate),"peer capacity before A reclaim");
        Require(p.SnapshotInto(used)&&used.SequenceEqual(new[]{ulong.MaxValue,ulong.MaxValue}),"peer probe vector");
        Require(p.AcknowledgeReclaimValue(intermediate),"peer probe reclaim");
        Require(p.SnapshotInto(used)&&used.SequenceEqual(new ulong[]{ulong.MaxValue-1,2}),"peer probe restored A charge");
        subjectRelease.SetResult();
        var results=await Task.WhenAll(x,y).WaitAsync(TimeSpan.FromSeconds(5));
        Require(results[0]==!fail&&results[1],"refund outcomes");
        Require(a.RetirementReady&&b.RetirementReady,"final fences");
        Require(!p.AcknowledgeReclaimValue(rb),"peer replay");
        if(!fail)Require(!p.AcknowledgeReclaimValue(ra),"subject replay");
        ulong[] expected=fail?[ulong.MaxValue-1,2]:[0,0];
        Require(p.SnapshotInto(used)&&used.SequenceEqual(expected),"quarantine vector");
        Require(p.TryReserveValue([1,ulong.MaxValue-2],out var probe),"peer capacity");
        Require(!p.AcknowledgeReclaimValue(rb),"recycled identity");
        Require(p.AcknowledgeReclaimValue(probe),"probe reclaim");
        Require(p.SnapshotInto(used)&&used.SequenceEqual(expected),"final charge");
    }
    static async Task Main(){
        for(int i=0;i<128;i++){await Run(false);await Run(true);}
        Console.WriteLine("MANAGED_POOL_PHASE_RACE_PASS histories=256 successful=128 quarantined=128 actors=512 peer_only_observations=256");
    }
}
