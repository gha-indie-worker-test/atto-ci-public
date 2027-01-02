using Ores.Net.Runtime;

internal static class ScalarEdgeStackScratchChecks
{
    private static void Require(bool ok)
    {
        if (!ok) throw new InvalidOperationException("scalar edge scratch invariant");
    }

    internal static void Run(ActorContext ctx)
    {
        var frame = ActorScalarFrameAbiV1.Push(ctx, new byte[] {1,1,1}, 1);
        try
        {
            int histories = 0;
            long[] initial = { long.MinValue, 42, long.MaxValue };
            // All sources may repeat; destinations must be distinct.
            // Independent snapshot oracle enumerates all lengths 0..3.
            for (int count = 0, combinations = 1; count <= 3; count++, combinations *= 3)
                for (int sc = 0; sc < combinations; sc++)
                    for (int dc = 0; dc < combinations; dc++)
                    {
                        int[] sources = new int[count], targets = new int[count];
                        byte[] kinds = new byte[count];
                        int s = sc, d = dc, seen = 0;
                        bool valid = true;
                        for (int i = 0; i < count; i++, s /= 3, d /= 3)
                        {
                            sources[i] = s % 3; targets[i] = d % 3; kinds[i] = 1;
                            int bit = 1 << targets[i];
                            if ((seen & bit) != 0) valid = false;
                            seen |= bit;
                        }
                        if (!valid) continue;
                        long[] expected = (long[])initial.Clone();
                        for (int i = 0; i < 3; i++)
                            ActorScalarFrameAbiV1.WriteI64(ctx, frame, i, initial[i]);
                        for (int i = 0; i < count; i++)
                            expected[targets[i]] = initial[sources[i]];
                        ActorScalarFrameAbiV1.TransferParallel(ctx, frame, sources, targets, kinds);
                        for (int i = 0; i < 3; i++)
                            Require(ActorScalarFrameAbiV1.ReadI64(ctx, frame, i) == expected[i]);
                        histories++;
                    }
            Require(histories == 226);
            for (int i = 0; i < 3; i++)
                ActorScalarFrameAbiV1.WriteI64(ctx, frame, i, initial[i]);
            void Deny(int[] sources, int[] targets, byte[] kinds)
            {
                bool rejected = false;
                try { ActorScalarFrameAbiV1.TransferParallel(ctx, frame, sources, targets, kinds); }
                catch (Exception e) when (e is FormatException or InvalidOperationException or ArgumentOutOfRangeException)
                { rejected = true; }
                Require(rejected);
                for (int i = 0; i < 3; i++)
                    Require(ActorScalarFrameAbiV1.ReadI64(ctx, frame, i) == initial[i]);
            }
            Deny(new[]{1,0}, new[]{0,0}, new byte[]{1,1});
            Deny(new[]{1,3}, new[]{0,1}, new byte[]{1,1});
            Deny(new[]{1,0}, new[]{0,3}, new byte[]{1,1});
            Deny(new[]{1,0}, new[]{0,1}, new byte[]{1,2});
            Deny(new int[257], new int[257], new byte[257]);

            int[] swapSources = {1,0}, swapTargets = {0,1};
            byte[] swapKinds = {1,1};
            // Same callsite for warmup and measurement. Frame and caller-owned
            // arrays are allocated outside the measured transfer loop.
            void Swaps(int count)
            {
                for (int i = 0; i < count; i++)
                    ActorScalarFrameAbiV1.TransferParallel(ctx, frame, swapSources, swapTargets, swapKinds);
            }
            Swaps(4096);
            long before = GC.GetAllocatedBytesForCurrentThread();
            Swaps(8192);
            long delta = GC.GetAllocatedBytesForCurrentThread() - before;
            Require(delta == 0);
            for (int i = 0; i < 3; i++)
                Require(ActorScalarFrameAbiV1.ReadI64(ctx, frame, i) == initial[i]);
            Console.WriteLine("SCALAR_EDGE_STACK_SCRATCH_PASS histories=226 negative=5 measured_swaps=8192 managed_bytes=0");
        }
        finally { ActorScalarFrameAbiV1.Pop(ctx, frame); }
    }
}
