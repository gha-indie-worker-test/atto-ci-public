using System;
using System.Collections.Generic;

namespace Ores.Net.Runtime;

// HOST_ONLY. Exclusive pool and debt ownership; no guest or scheduler authority.
// Synchronous Span callbacks cannot retain a managed buffer alias in safe code.
// Dropping references is not a GC or executable-image reclamation receipt.
public sealed class PoolRetirementRegistryV1
{
    public sealed class PoolToken
    {
        internal readonly object Identity;
        internal readonly int Index;
        internal PoolToken(object identity,int index){Identity=identity;Index=index;}
    }
    // Trusted host observer confirms physical exit before settlement.
    public sealed class PhysicalTicket
    {
        internal readonly object Identity;
        internal readonly int Index;
        internal readonly ulong Generation;
        internal PhysicalTicket(object identity,int index,ulong generation)
        {Identity=identity;Index=index;Generation=generation;}
    }
    private enum PhysicalPhase { Free,Live,Cancelled,Quarantine }
    private struct PhysicalSlot { internal ulong Generation; internal PhysicalPhase Phase; }
    public sealed class Handler
    {
        internal Handler(){}
    }
    public delegate void Operation(Span<byte> buffer);
    public delegate void Callback(Span<byte> buffer,Exception? error);
    public readonly record struct PoolSnapshot(int Capacity,int Available,int Leased,int Quarantined,long StorageBytes);
    public sealed record Snapshot(bool Closed,bool Retired,long ReservedBytes,PoolSnapshot[] Pools,int Handlers,int Work,long IoBytes)
    {
        public int PhysicalLive {get;init;}
        public int PhysicalCancelled {get;init;}
        public int PhysicalQuarantine {get;init;}
        public bool PhysicalFailed {get;init;}
    }
    private sealed class Pool
    {
        internal readonly int Capacity,Extent;
        internal readonly Stack<byte[]> Free;
        internal int Leased,Quarantined;
        internal bool Released;
        internal Pool(int slots,int extent)
        {
            Capacity=slots;Extent=extent;Free=new Stack<byte[]>(slots);
            for(int i=0;i<slots;i++)Free.Push(new byte[extent]);
        }
    }
    private readonly object gate=new(),identity=new();
    private readonly int maxPools,obligations;
    private readonly long maxStorage,ioLimit;
    private readonly List<Pool> pools;
    private readonly HashSet<Handler> handlers;
    private long reserved,ioBytes;
    private int work;
    private bool closed,retired,physicalFailed;
    private readonly PhysicalSlot[] physical;
    public PoolRetirementRegistryV1(int maxPools,long maxStorage,int obligations,long ioLimit)
        :this(maxPools,maxStorage,obligations,ioLimit,0){}
    public PoolRetirementRegistryV1(int maxPools,long maxStorage,int obligations,long ioLimit,int physicalCapacity)
    {
        if(physicalCapacity<0||physicalCapacity>4096)throw new ArgumentOutOfRangeException(nameof(physicalCapacity));
        physical=new PhysicalSlot[physicalCapacity];
        if(maxPools<1||maxPools>4096||maxStorage<1||obligations<1||obligations>4096||ioLimit<0)
            throw new ArgumentOutOfRangeException(nameof(maxPools),"registry bounds");
        this.maxPools=maxPools;this.maxStorage=maxStorage;this.obligations=obligations;this.ioLimit=ioLimit;
        pools=new List<Pool>(maxPools);handlers=new HashSet<Handler>(obligations);
    }
    public PoolToken Register(int slots,int extent)
    {
        lock(gate){
            if(closed)throw new InvalidOperationException("registry closed");
            if(pools.Count==maxPools)throw new InvalidOperationException("registry full");
            if(slots<1||slots>4096||extent<1||extent>(maxStorage-reserved)/slots)throw new ArgumentOutOfRangeException(nameof(extent),"storage budget");
            var pool=new Pool(slots,extent);var token=new PoolToken(identity,pools.Count);
            pools.Add(pool);reserved+=(long)slots*extent;return token;
        }
    }
    public Handler BeginHandler()
    {
        lock(gate){
            if(closed)throw new InvalidOperationException("registry closed");
            if(handlers.Count+work==obligations)throw new InvalidOperationException("obligation full");
            var h=new Handler();handlers.Add(h);return h;
        }
    }
    public void FinishHandler(Handler h){lock(gate){if(!handlers.Remove(h))throw new InvalidOperationException("obligation");}}
    public WorkHandle Launch(PoolToken token,Handler h)
    {
        lock(gate){
            if(closed)throw new InvalidOperationException("registry closed");
            if(!ReferenceEquals(token.Identity,identity)||token.Index<0||token.Index>=pools.Count)throw new InvalidOperationException("foreign pool");
            if(!handlers.Contains(h))throw new InvalidOperationException("obligation");
            var p=pools[token.Index];
            if(handlers.Count+work==obligations||p.Free.Count==0||p.Extent>ioLimit-ioBytes)throw new InvalidOperationException("full");
            var result=new WorkHandle(this,token.Index,p.Free.Peek());
            p.Free.Pop();p.Leased++;work++;ioBytes+=p.Extent;return result;
        }
    }
    public PhysicalTicket? EnrollPhysical()
    {
        lock(gate){
            if(closed||physicalFailed)return null;
            for(int i=0;i<physical.Length;i++){
                ref var slot=ref physical[i];
                if(slot.Phase!=PhysicalPhase.Free||slot.Generation==ulong.MaxValue)continue;
                // Allocate identity before committing charge, even on OOM.
                var ticket=new PhysicalTicket(identity,i,slot.Generation+1);
                slot.Generation=ticket.Generation;slot.Phase=PhysicalPhase.Live;
                return ticket;
            }
            return null;
        }
    }
    private bool Exact(PhysicalTicket ticket)=>ReferenceEquals(ticket.Identity,identity)
        &&ticket.Index>=0&&ticket.Index<physical.Length&&physical[ticket.Index].Generation==ticket.Generation;
    private static bool Pending(PhysicalPhase phase)=>phase is PhysicalPhase.Live or PhysicalPhase.Cancelled;
    public bool CancelPhysical(PhysicalTicket ticket)
    {
        ArgumentNullException.ThrowIfNull(ticket);
        lock(gate){
            if(physicalFailed||!Exact(ticket)||physical[ticket.Index].Phase!=PhysicalPhase.Live)return false;
            physical[ticket.Index].Phase=PhysicalPhase.Cancelled;return true;
        }
    }
    public bool SettlePhysical(PhysicalTicket ticket)
    {
        ArgumentNullException.ThrowIfNull(ticket);
        lock(gate){
            if(physicalFailed||!Exact(ticket)||!Pending(physical[ticket.Index].Phase))return false;
            physical[ticket.Index].Phase=PhysicalPhase.Free;return true;
        }
    }
    public bool QuarantinePhysical(PhysicalTicket ticket)
    {
        ArgumentNullException.ThrowIfNull(ticket);
        lock(gate){
            if(!Exact(ticket)||!Pending(physical[ticket.Index].Phase))return false;
            physical[ticket.Index].Phase=PhysicalPhase.Quarantine;physicalFailed=true;return true;
        }
    }
    public bool Close(){lock(gate){if(closed)return false;closed=true;return true;}}
    public bool TryRetire()
    {
        lock(gate){
            if(!closed)return false;if(retired)return true;
            bool clean=true;
            foreach(var p in pools){if(p.Leased==0&&p.Quarantined==0){p.Free.Clear();p.Released=true;}else clean=false;}
            if(!clean||work!=0||ioBytes!=0||handlers.Count!=0||physicalFailed)return false;
            foreach(var slot in physical)if(slot.Phase!=PhysicalPhase.Free)return false;
            retired=true;return true;
        }
    }
    public Snapshot Observe()
    {
        lock(gate){
            var result=new PoolSnapshot[pools.Count];
            for(int i=0;i<pools.Count;i++){
                var p=pools[i];result[i]=new(p.Capacity,p.Released?p.Capacity:p.Free.Count,p.Leased,p.Quarantined,p.Released?0:(long)(p.Capacity-p.Quarantined)*p.Extent);
            }
            int live=0,cancelled=0,quarantine=0;
            foreach(var slot in physical)switch(slot.Phase){
                case PhysicalPhase.Live:live++;break;
                case PhysicalPhase.Cancelled:cancelled++;break;
                case PhysicalPhase.Quarantine:quarantine++;break;
            }
            return new(closed,retired,reserved,result,handlers.Count,work,ioBytes){
                PhysicalLive=live,PhysicalCancelled=cancelled,PhysicalQuarantine=quarantine,PhysicalFailed=physicalFailed};
        }
    }
    private void Settle(int index,byte[] buffer)
    {
        Array.Clear(buffer);
        lock(gate){var p=pools[index];p.Free.Push(buffer);p.Leased--;work--;ioBytes-=p.Extent;}
    }
    private void Quarantine(int index){lock(gate){var p=pools[index];p.Leased--;p.Quarantined++;}}
    // Work retains the registry and its buffer. Dispose without settlement
    // permanently quarantines the slot and keeps debt; no finalizer refund.
    public sealed class WorkHandle : IDisposable
    {
        private enum Phase { Ready,Running,Callback,Settling,Settled,Abandoned }
        private readonly object gate=new();
        private readonly PoolRetirementRegistryV1 owner;
        private readonly int index;
        private byte[]? buffer;
        private Phase phase;
        private bool cancel;
        private Exception? outcome;
        internal WorkHandle(PoolRetirementRegistryV1 owner,int index,byte[] buffer){this.owner=owner;this.index=index;this.buffer=buffer;}
        public bool RequestCancel()
        {
            lock(gate){
                if(phase!=Phase.Ready&&phase!=Phase.Running)throw new InvalidOperationException("stage");
                if(cancel)return false;cancel=true;return true;
            }
        }
        public void Run(Operation operation)
        {
            ArgumentNullException.ThrowIfNull(operation);
            byte[] current;
            lock(gate){if(phase!=Phase.Ready)throw new InvalidOperationException("stage");phase=Phase.Running;current=buffer!;}
            Exception? error=null;
            try{operation(current);}catch(Exception e){error=e;}
            lock(gate){outcome=error;phase=Phase.Callback;}
        }
        public Exception? Settle(Callback callback)
        {
            ArgumentNullException.ThrowIfNull(callback);
            byte[] current;Exception? error;
            lock(gate){if(phase!=Phase.Callback)throw new InvalidOperationException("stage");phase=Phase.Settling;current=buffer!;error=outcome;}
            Exception? failure=null;
            try{callback(current,error);}catch(Exception e){failure=e;}
            lock(gate){owner.Settle(index,current);buffer=null;outcome=null;phase=Phase.Settled;}
            return failure;
        }
        public void Dispose()
        {
            lock(gate){
                if(phase==Phase.Settled||phase==Phase.Abandoned)return;
                if(phase==Phase.Running||phase==Phase.Settling)throw new InvalidOperationException("active work");
                buffer=null;outcome=null;phase=Phase.Abandoned;owner.Quarantine(index);
            }
        }
    }
}
