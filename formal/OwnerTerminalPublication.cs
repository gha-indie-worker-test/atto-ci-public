// HOST_ONLY: standalone .NET one-shot terminal publication reference.
// Trusted quiescence and stable object lifetime are caller preconditions.
using System;
using System.Diagnostics;
using System.Threading;

internal static class OwnerTerminalPublication
{
    private readonly record struct Receipt(
        ulong Accepted, ulong Successful, ulong Failed,
        ulong Abandoned, ulong Code, ulong Owner)
    {
        public bool Valid =>
            Owner != 0 && Successful <= Accepted &&
            Failed <= Accepted - Successful &&
            Abandoned == Accepted - Successful - Failed &&
            (Code == 0 || Failed != 0);
    }

    private sealed class Publication
    {
        private const int Empty = 0, Writing = 1, Published = 2;
        private int state;
        private Receipt value;

        public bool Publish(bool quiescent, Receipt receipt)
        {
            if (!quiescent || !receipt.Valid) return false;
            if (Interlocked.CompareExchange(ref state, Writing, Empty) != Empty)
                return false;
            value = receipt;
            Volatile.Write(ref state, Published);
            return true;
        }

        public bool TryRead(out Receipt receipt)
        {
            if (Volatile.Read(ref state) != Published)
            {
                receipt = default;
                return false;
            }
            receipt = value;
            return true;
        }
    }

    private static void Check(bool ok)
    {
        if (!ok) throw new InvalidOperationException("terminal publication invariant");
    }

    private static Thread Launch(ManualResetEventSlim start, Action body, Action<Exception> fail)
    {
        var thread = new Thread(() =>
        {
            try
            {
                start.Wait();
                body();
            }
            catch (Exception e)
            {
                fail(e);
            }
        }) { IsBackground = true };
        thread.Start();
        return thread;
    }

    public static void Main()
    {
        const int rounds = 512, producers = 4, readers = 2;
        for (int round = 0; round < rounds; round++)
        {
            var publication = new Publication();
            var good = new Receipt(1, 1, 0, 0, 0, 1);
            Check(!publication.TryRead(out var unavailable) && unavailable == default);
            Check(!publication.Publish(false, good));
            Check(!publication.Publish(true, good with { Failed = 1 }));
            Check(!publication.Publish(true, good with { Code = 1 }));
            Check(!publication.Publish(true, good with { Owner = 0 }));
            Check(!publication.TryRead(out unavailable) && unavailable == default);

            var inputs = new Receipt[producers];
            var wins = new bool[producers];
            var observed = new Receipt[readers];
            var threads = new Thread[producers + readers];
            using var start = new ManualResetEventSlim(false);
            Exception? failure = null;
            void Fail(Exception e) => Interlocked.CompareExchange(ref failure, e, null);

            for (int i = 0; i < producers; i++)
            {
                int j = i;
                inputs[i] = new Receipt(ulong.MaxValue, ulong.MaxValue - (ulong)i - 1,
                    1, (ulong)i, (ulong)i + 1, (ulong)i + 1);
                threads[i] = Launch(start, () =>
                    wins[j] = publication.Publish(true, inputs[j]), Fail);
            }

            for (int i = 0; i < readers; i++)
            {
                int j = i;
                threads[producers + i] = Launch(start, () =>
                {
                    var deadline = Stopwatch.StartNew();
                    var spin = new SpinWait();
                    Receipt r;
                    while (!publication.TryRead(out r))
                    {
                        Check(Volatile.Read(ref failure) is null);
                        Check(deadline.Elapsed < TimeSpan.FromSeconds(5));
                        spin.SpinOnce();
                    }
                    observed[j] = r;
                    for (int k = 0; k < 32; k++)
                        Check(publication.TryRead(out var again) && again == r);
                }, Fail);
            }

            start.Set();
            foreach (Thread thread in threads)
                Check(thread.Join(TimeSpan.FromSeconds(10)));
            if (failure is not null)
                throw new InvalidOperationException("worker failure", failure);

            int count = 0, winner = -1;
            for (int i = 0; i < producers; i++)
                if (wins[i]) { count++; winner = i; }
            Check(count == 1);
            foreach (Receipt receipt in observed)
                Check(receipt == inputs[winner]);
            foreach (Receipt receipt in inputs)
                Check(!publication.Publish(true, receipt));
            Check(publication.TryRead(out var final) && final == inputs[winner]);
        }

        Console.WriteLine(
            $"TERMINAL_PUBLICATION_PASS rounds={rounds} contenders={rounds * producers} readers={rounds * readers} stable_reads={rounds * readers * 32} late_denials={rounds * producers}");
    }
}
