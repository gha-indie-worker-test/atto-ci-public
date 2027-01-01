using System.Threading;
using System.Threading.Tasks;

namespace Ores.Net.Runtime;

// Trusted pull-based periodic host cursor. The injected wait must honor the
// same absolute monotonic clock and cancellation; no actor admission authority.
public readonly record struct IntervalRelease(long Index, long Skipped, long ReleaseNs);

public sealed class PhaseLockedInterval
{
    private readonly long _period, _epoch;
    private readonly Func<long> _sample;
    private readonly Func<long, CancellationToken, ValueTask> _waitUntil;
    private long _last, _observed;
    private int _busy;

    public PhaseLockedInterval(long period, Func<long> sample,
        Func<long, CancellationToken, ValueTask> waitUntil)
    {
        if (period <= 0) throw new ArgumentOutOfRangeException(nameof(period));
        _period = period;
        _sample = sample ?? throw new ArgumentNullException(nameof(sample));
        _waitUntil = waitUntil ?? throw new ArgumentNullException(nameof(waitUntil));
        _epoch = _observed = _sample();
        if (_epoch < 0) throw new InvalidOperationException("InvalidMonotonicClock");
    }

    public long LastIndex => Interlocked.Read(ref _last);

    private long Elapsed()
    {
        long now = _sample();
        if (now < 0) throw new InvalidOperationException("InvalidMonotonicClock");
        if (now < _observed) throw new InvalidOperationException("ClockWentBackwards");
        _observed = now;
        return now - _epoch;
    }

    private PhaseLockedRelease Plan(long elapsed)
    {
        var plan = PhaseLockedReleasePolicy.Next(_period, _last, elapsed);
        if (plan is not { } p || p.Index > (long.MaxValue - _epoch) / _period)
            throw new InvalidOperationException("IntervalOverflow");
        return p;
    }

    public async ValueTask<IntervalRelease> NextAsync(CancellationToken cancellation = default)
    {
        if (Interlocked.CompareExchange(ref _busy, 1, 0) != 0)
            throw new InvalidOperationException("IntervalBusy");
        try
        {
            cancellation.ThrowIfCancellationRequested();
            var initial = Plan(Elapsed());
            long deadline = _epoch + initial.Index * _period;
            cancellation.ThrowIfCancellationRequested();
            await _waitUntil(deadline, cancellation).ConfigureAwait(false);
            cancellation.ThrowIfCancellationRequested();
            long elapsed = Elapsed();
            cancellation.ThrowIfCancellationRequested();
            if (_epoch + elapsed < deadline)
                throw new InvalidOperationException("EarlyIntervalReceipt");
            var p = Plan(elapsed);
            if (p.DelayNs != 0) throw new InvalidOperationException("EarlyIntervalReceipt");
            // This final cancellation observation is the publication boundary;
            // later cancellation does not revoke an already committed release.
            cancellation.ThrowIfCancellationRequested();
            Interlocked.Exchange(ref _last, p.Index);
            return new IntervalRelease(p.Index, p.Skipped, _epoch + p.Index * _period);
        }
        finally { Volatile.Write(ref _busy, 0); }
    }
}
