using System;
using System.Threading.Tasks;
namespace Ores.Net.Runtime;

// Trusted host continuation backing. Scope may migrate between threads;
// monitor serializes access and lease retirement. STOP is not forced Task cancellation.
public sealed class ContinuationBackingV1 : IDisposable {
    private readonly object gate=new();
    private MultiPoolScopedAllocationV1? scope;
    private bool stopped,writer,quarantined;
    private int readers;
    private ContinuationBackingV1(){}
    public static ContinuationBackingV1? TryOpen(MultiPoolReservationLedgerV1 ledger,ReadOnlySpan<ulong?> request){
        var owner=new ContinuationBackingV1();
        owner.scope=MultiPoolScopedAllocationV1.TryOpen(ledger,request);
        return owner.scope is null?null:owner;
    }
    private void Drain(){
        if(!stopped||writer||readers!=0||scope is null||quarantined)return;
        try{scope.Dispose();scope=null;}catch{quarantined=true;throw;}
    }
    public bool Stop(){lock(gate){if(stopped)return false;stopped=true;Drain();return true;}}
    public bool Retired{get{lock(gate)return scope is null;}}
    public bool Quarantined{get{lock(gate)return quarantined;}}
    public void Dispose()=>Stop();
    public IReadLease? TryRead(){
        lock(gate){if(stopped||writer||readers>=4096)return null;var l=new ReadLease(this);readers++;return l;}
    }
    public async Task<bool> TryInvoke(Func<IExecutionView,Task> callback){
        ArgumentNullException.ThrowIfNull(callback);
        ExecutionView view;
        lock(gate){if(stopped||writer||readers!=0)return false;view=new ExecutionView(this);writer=true;}
        try{await callback(view).ConfigureAwait(false);return true;}
        finally{view.Retire();}
    }
    public interface IReadLease : IDisposable { byte Read(int p,nuint i); }
    public interface IExecutionView { byte Read(int p,nuint i); void Write(int p,nuint i,byte v); }
    private sealed class ReadLease : IReadLease {
        private readonly ContinuationBackingV1 owner;
        private bool active=true;
        internal ReadLease(ContinuationBackingV1 owner){this.owner=owner;}
        public byte Read(int p,nuint i){lock(owner.gate){if(!active)throw new ObjectDisposedException(nameof(ReadLease));return owner.scope!.Read(p,i);}}
        public void Dispose(){lock(owner.gate){if(!active)return;active=false;owner.readers--;owner.Drain();}}
    }
    private sealed class ExecutionView : IExecutionView {
        private readonly ContinuationBackingV1 owner;
        private bool active=true;
        internal ExecutionView(ContinuationBackingV1 owner){this.owner=owner;}
        public byte Read(int p,nuint i){lock(owner.gate){if(!active)throw new ObjectDisposedException(nameof(ExecutionView));return owner.scope!.Read(p,i);}}
        public void Write(int p,nuint i,byte v){lock(owner.gate){if(!active)throw new ObjectDisposedException(nameof(ExecutionView));owner.scope!.Write(p,i,v);}}
        internal void Retire(){lock(owner.gate){if(!active)return;active=false;owner.writer=false;owner.Drain();}}
    }
}
