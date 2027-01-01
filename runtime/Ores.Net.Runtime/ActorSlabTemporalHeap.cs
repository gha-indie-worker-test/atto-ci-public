namespace Ores.Net.Runtime;

// Trusted host adapter; every copy re-resolves under lock, so slab relocation
// cannot invalidate a retained native pointer. No span escapes.
public sealed class ActorSlabTemporalHeap : IDisposable
{
    public enum Mode { Read, Write }
    internal sealed class Slot
    {
        internal ActorSlabHeap.ScopedHandle Handle;
        internal int Extent, Readers;
        internal bool Writer, Draining;
    }
    public sealed class Lease : IDisposable
    {
        private readonly ActorSlabTemporalHeap _owner;
        private readonly Slot _slot;
        private readonly Mode _mode;
        private bool _active = true;
        internal Lease(ActorSlabTemporalHeap owner, Slot slot, Mode mode) { _owner=owner; _slot=slot; _mode=mode; }
        public void Read(Span<byte> destination)
        {
            lock (_owner._gate) {
                Check(_active && destination.Length<=_slot.Extent,"lease/bounds");
                Ok(_owner._slab.Bytes(_owner.Resolve(_slot),destination.Length,out var view));
                view.CopyTo(destination);
            }
        }
        public void Write(ReadOnlySpan<byte> source)
        {
            lock (_owner._gate) {
                Check(_active && _mode==Mode.Write && source.Length<=_slot.Extent,"lease/mode/bounds");
                Ok(_owner._slab.Bytes(_owner.Resolve(_slot),source.Length,out var view));
                source.CopyTo(view);
            }
        }
        public void Dispose()
        {
            lock (_owner._gate) {
                if (!_active) return;
                _active=false;
                if (_mode==Mode.Write) _slot.Writer=false; else _slot.Readers--;
                _owner._loans--; _owner.Settle(_slot);
            }
        }
    }
    private readonly object _gate=new();
    private readonly ActorSlabHeap _slab;
    private readonly Slot?[] _slots;
    private readonly int _loanCap;
    private int _loans;
    private bool _open=true;
    public ActorSlabTemporalHeap(ActorSlabHeapConfig config, int slotCap, int loanCap)
    {
        Check(slotCap>0 && config.HandleCapacity>0 && config.HandleCapacity<=(uint)slotCap && loanCap>0,"config");
        _slots=new Slot?[(int)config.HandleCapacity]; _loanCap=loanCap; _slab=new ActorSlabHeap(config);
    }
    private static void Check(bool b,string message){if(!b)throw new InvalidOperationException("E_TEMPORAL "+message);}
    private static void Ok(SlabStatus status)=>Check(status==SlabStatus.Ok,status.ToString());
    private int Index(ActorSlabHeap.ScopedHandle h)=>(int)((h.Word & ((1u<<(int)_slab.HandleSlotBits)-1))-1);
    private uint Resolve(Slot s){Ok(_slab.ResolveScopedHandle(s.Handle,out uint word));return word;}
    private Slot Live(ActorSlabHeap.ScopedHandle h)
    {
        Ok(_slab.ResolveScopedHandle(h,out _)); var slot=_slots[Index(h)];
        if(slot is null || slot.Handle.Word!=h.Word || slot.Draining)throw new InvalidOperationException("E_TEMPORAL authority/draining");
        return slot;
    }
    public ActorSlabHeap.ScopedHandle Allocate(int bytes)
    {
        lock(_gate){
            Check(_open && bytes>0,"closed/size"); var s=new Slot();
            Ok(_slab.AllocateScopedHandle((nuint)bytes,8,out var h)); int i=Index(h);
            Check(_slots[i] is null,"occupied"); s.Handle=h;s.Extent=bytes;_slots[i]=s;return h;
        }
    }

    // Trusted host copy-and-consume of a caller-owned array reference. The
    // caller must exclude aliases and concurrent source mutation. This does
    // not enforce uniqueness of managed arrays or physical stack residency.
    public ActorSlabHeap.ScopedHandle PromoteBytes(ref byte[]? source)
    {
        lock(_gate){
            Check(_open && source is { Length: >0 },"closed/source/size");
            var input=source!;
            var s=new Slot();
            Ok(_slab.AllocateScopedHandle((nuint)input.Length,8,out var h));
            int i=Index(h);
            Check(_slots[i] is null,"occupied");
            var status=_slab.ResolveScopedHandle(h,out uint word);
            if(status!=SlabStatus.Ok){Ok(_slab.FreeScopedHandle(h));Ok(status);}
            status=_slab.Bytes(word,input.Length,out var view);
            if(status!=SlabStatus.Ok){Ok(_slab.FreeScopedHandle(h));Ok(status);}
            input.AsSpan().CopyTo(view);
            s.Handle=h;s.Extent=input.Length;_slots[i]=s;
            source=null;return h;
        }
    }
    public Lease Acquire(ActorSlabHeap.ScopedHandle h,Mode mode)
    {
        lock(_gate){
            Check(_open && (mode==Mode.Read || mode==Mode.Write) && _loans<_loanCap,"closed/mode/cap");
            var s=Live(h);Check(!s.Writer && (mode==Mode.Read || s.Readers==0),"conflict");
            var l=new Lease(this,s,mode);if(mode==Mode.Write)s.Writer=true;else s.Readers++;_loans++;return l;
        }
    }
    // Trusted synchronous host scope. A retained view cannot keep the lease
    // alive or use it after return/unwind. No async completion contract.
    public sealed class LoanView
    {
        private readonly Lease _lease;
        internal LoanView(Lease lease) { _lease=lease; }
        public void Read(Span<byte> destination) => _lease.Read(destination);
        public void Write(ReadOnlySpan<byte> source) => _lease.Write(source);
    }
    public T WithLoan<T>(ActorSlabHeap.ScopedHandle h,Mode mode,Func<LoanView,T> body)
    {
        ArgumentNullException.ThrowIfNull(body);
        using var lease=Acquire(h,mode);
        return body(new LoanView(lease));
    }
    public void Destroy(ActorSlabHeap.ScopedHandle h){lock(_gate){Check(_open,"closed");var s=Live(h);s.Draining=true;Settle(s);}}
    private void Settle(Slot s)
    {
        if(s.Draining && s.Readers==0 && !s.Writer){Ok(_slab.FreeScopedHandle(s.Handle));_slots[Index(s.Handle)]=null;}
        if(!_open && _slab.Stats.LiveObjects==0)_slab.Dispose();
    }
    public void Dispose(){lock(_gate){if(!_open)return;_open=false;foreach(var s in _slots)if(s is not null){s.Draining=true;Settle(s);}if(_slab.Stats.LiveObjects==0)_slab.Dispose();}}
    // Logical payload accounting, not RSS or backing allocator capacity.
    public readonly record struct PayloadUsage(bool Open, nuint LivePayloadBytes,
        nuint RetiringPayloadBytes, nuint ChargedPayloadBytes, int ActiveLoans);
    public PayloadUsage GetMemoryUsage()
    {
        lock (_gate) {
            nuint live = 0, retiring = 0;
            foreach (var slot in _slots) {
                if (slot is null) continue;
                if (slot.Draining) retiring = checked(retiring + (nuint)slot.Extent);
                else live = checked(live + (nuint)slot.Extent);
            }
            return new PayloadUsage(_open, live, retiring, checked(live + retiring), _loans);
        }
    }
    public (nuint Live,int Loans) Counts(){lock(_gate)return (_slab.Stats.LiveObjects,_loans);}
}
