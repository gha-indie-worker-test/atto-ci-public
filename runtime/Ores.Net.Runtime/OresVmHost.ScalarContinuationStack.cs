namespace Ores.Net.Runtime;

public sealed partial class OresVmHost
{
    // One bounded native scalar activation slot per live receive. The actor
    // owns the stack arena; the logical turn owns its slot until retirement.
    // All calls occur under the VM host gate. Only authenticated dispatch
    // scopes can access slots, and the scheduler retires abandoned ones.
    internal sealed class ScalarContinuationStack : IDisposable
    {
        internal const int Words = 3;
        internal const int FrameBytes = Words * sizeof(long);
        private readonly ActorNativeArena _arena;
        private readonly ulong _backing;
        private readonly bool[] _used;
        internal int LiveFrames { get; private set; }

        internal ScalarContinuationStack(int capacity, ActorArenaBudget budget)
        {
            _used = new bool[capacity];
            _arena = new ActorNativeArena(checked(capacity * FrameBytes), 1, budget);
            try
            {
                _backing = _arena.Allocate(_arena.CapacityBytes);
                if (_backing == ActorNativeArena.InvalidHandle)
                    throw new InvalidOperationException("scalar continuation stack allocation denied");
            }
            catch { _arena.Dispose(); throw; }
        }

        internal int Acquire(long saved)
        {
            int slot = Array.IndexOf(_used, false);
            if (slot < 0) throw new InvalidOperationException("scalar continuation stack capacity exhausted");
            _used[slot] = true;
            LiveFrames++;
            try
            {
                Write(slot, 0, 1); // first await PC
                Write(slot, 1, saved);
                return slot;
            }
            catch { Release(slot); throw; }
        }

        private int Offset(int slot, int word)
        {
            if ((uint)slot >= (uint)_used.Length || !_used[slot] || (uint)word >= Words)
                throw new InvalidOperationException("stale scalar continuation slot or word");
            return slot * FrameBytes + word * sizeof(long);
        }

        internal long Read(int slot, int word) => _arena.ReadInt64(_backing, Offset(slot, word));

        internal void Write(int slot, int word, long value)
        {
            if (!_arena.WriteInt64(_backing, Offset(slot, word), value))
                throw new InvalidOperationException("scalar continuation storage unavailable");
        }

        internal void Release(int slot)
        {
            for (int word = 0; word < Words; word++) Write(slot, word, 0);
            _used[slot] = false;
            LiveFrames--;
        }

        public void Dispose()
        {
            if (LiveFrames != 0) throw new InvalidOperationException("scalar continuation stack is still live");
            _arena.Dispose();
        }
    }
}
