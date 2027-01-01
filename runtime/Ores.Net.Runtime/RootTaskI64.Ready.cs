namespace Ores.Net.Runtime;

public static partial class RootTaskI64
{
    private const int MaxLocalClaims = 4;
    private static ReadyLane[]? workerReady;
    private static long stolenTurns;

    public static long StolenTurnCount => Volatile.Read(ref stolenTurns);

    // The ready rings, cursor and frame claims all belong to Gate. A steal
    // removes and claims one frame before releasing Gate. It never executes
    // guest code in the scheduler lock or takes work from another domain.
    private static Owner? ClaimWorkerReadyLocked(ReadyLane[] lanes, Carrier carrier)
    {
        var local = lanes[carrier.Index];
        if (carrier.LocalClaims < MaxLocalClaims && local.Take() is { } first)
        {
            carrier.LocalClaims++;
            return first;
        }

        int victim = carrier.NextVictim % lanes.Length;
        for (int visited = 0; visited < lanes.Length; visited++)
        {
            if (victim != carrier.Index && lanes[victim].Take() is { } stolen)
            {
                carrier.NextVictim = (victim + 1) % lanes.Length;
                carrier.LocalClaims = 0;
                Interlocked.Increment(ref stolenTurns);
                return stolen;
            }
            victim = (victim + 1) % lanes.Length;
        }

        // Once the local burst is spent, keep looking for foreign work on
        // each turn while this lane stays busy.
        return local.Take();
    }

    private sealed class ReadyLane
    {
        // The pool's 64 live-frame credits bound the total number of entries.
        // Each lane can hold that full bound even with a skewed workload.
        private readonly Owner?[] entries = new Owner[Capacity];
        private int head, size;

        internal void Append(Owner owner)
        {
            entries[(head + size) % Capacity] = owner;
            size++;
        }

        internal Owner? Take(int rotationCursor = -1)
        {
            int selected = -1, closest = Capacity;
            for (int offset = 0; offset < size; offset++)
            {
                Owner owner = entries[(head + offset) % Capacity]!;
                if (owner.DispatchClaim.DispatchClaimed) continue;
                if (rotationCursor < 0)
                {
                    selected = offset;
                    break;
                }
                // Visit every eligible group before returning to the current
                // one. Ties retain order in the ring.
                int distance = (owner.ReadyGroup - rotationCursor + Capacity - 1) % Capacity;
                if (distance < closest)
                {
                    selected = offset;
                    closest = distance;
                }
            }
            if (selected < 0) return null;

            Owner result = entries[(head + selected) % Capacity]!;
            if (selected == 0)
            {
                entries[head] = null;
                head = (head + 1) % Capacity;
                size--;
            }
            else
            {
                for (int offset = selected + 1; offset < size; offset++)
                    entries[(head + offset - 1) % Capacity] = entries[(head + offset) % Capacity];
                entries[(head + --size) % Capacity] = null;
            }
            return result;
        }
    }
}
