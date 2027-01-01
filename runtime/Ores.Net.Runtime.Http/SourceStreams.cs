namespace Ores.Net.Runtime.Http;

/// <summary>A single owned pull result. End-of-stream is distinct from a value.</summary>
public readonly record struct SourcePullItem<T>(bool HasValue, T Value)
{
    public static SourcePullItem<T> End => new(false, default!);
    public static SourcePullItem<T> Item(T value) => new(true, value);
}

/// <summary>Cold, linear pull graph. Transforms transfer the upstream pull
/// capability; no data is produced until the receiving sink asks for it.</summary>
public sealed class SourcePullStream<T>(Func<Task<SourcePullItem<T>>> next)
{
    private Func<Task<SourcePullItem<T>>>? _next = next;

    internal Func<Task<SourcePullItem<T>>> Transfer() => Interlocked.Exchange(ref _next, null)
        ?? throw new InvalidOperationException("Stream already connected or consumed");

    public SourcePullStream<U> Map<U>(Func<T, U> map)
    {
        var pull = Transfer();
        return new(async () =>
        {
            var input = await pull();
            return input.HasValue ? SourcePullItem<U>.Item(map(input.Value)) : SourcePullItem<U>.End;
        });
    }

    public SourcePullStream<U> MapAsync<U>(Func<T, Task<U>> map)
    {
        var pull = Transfer();
        return new(async () =>
        {
            var input = await pull();
            return input.HasValue ? SourcePullItem<U>.Item(await map(input.Value)) : SourcePullItem<U>.End;
        });
    }

    public SourcePullStream<T> Filter(Func<T, bool> predicate)
    {
        var pull = Transfer();
        return new(async () =>
        {
            while (true)
            {
                SourceHttpEnvironment.CurrentSourceCancellation().ThrowIfCancellationRequested();
                var input = await pull();
                if (!input.HasValue || predicate(input.Value)) return input;
            }
        });
    }

    public async Task DrainAsync(Func<T, Task> sink)
    {
        var pull = Transfer();
        while (true)
        {
            SourceHttpEnvironment.CurrentSourceCancellation().ThrowIfCancellationRequested();
            var item = await pull();
            if (!item.HasValue) return;
            await sink(item.Value);
        }
    }
}

/// <summary>Exclusive reliable cold observable. Concat-map retains one active
/// asynchronous row and the sink replenishes its demand after admission.</summary>
public sealed class SourceObservable<T>(SourcePullStream<T> stream)
{
    private SourcePullStream<T>? _stream = stream;
    private SourcePullStream<T> Transfer() => Interlocked.Exchange(ref _stream, null)
        ?? throw new InvalidOperationException("Observable already subscribed or transformed");

    public SourceObservable<U> Map<U>(Func<T, U> map) => new(Transfer().Map(map));
    public SourceObservable<T> Filter(Func<T, bool> predicate) => new(Transfer().Filter(predicate));
    public SourceObservable<U> ConcatMapAsync<U>(Func<T, Task<U>> map, long maximumInFlight)
    {
        if (maximumInFlight != 1) throw new ArgumentOutOfRangeException(nameof(maximumInFlight));
        return new(Transfer().MapAsync(map));
    }
    public async Task WriteToAsync(Func<T, Task> sink, long demand, bool flushOnComplete)
    {
        if (demand != 1 || !flushOnComplete) throw new ArgumentException("Reliable sink requires one credit and terminal flush");
        await Transfer().DrainAsync(sink);
        await SourceHttpEnvironment.FlushStdoutAsync();
    }
}

/// <summary>Explicit Flow demand. A subscription holds one credit and at most
/// one active next operation; zero demand never reads the upstream descriptor.</summary>
public sealed class SourceFlow<T>(SourcePullStream<T> stream)
{
    public SourceFlowSubscription<T> Subscribe() => new(stream.Transfer());
}

public sealed class SourceFlowSubscription<T>(Func<Task<SourcePullItem<T>>> pull)
{
    private readonly object _gate = new();
    private bool _credit, _active, _closed, _ended;

    public SourceOperation<bool, SourceIoError> Request(long count)
    {
        lock (_gate)
        {
            if (count != 1 || _closed || _ended || _credit || _active)
                return SourceOperation<bool, SourceIoError>.Failure(new(4, "Flow credit admission failed"));
            _credit = true;
            return SourceOperation<bool, SourceIoError>.Success(true);
        }
    }

    public async Task<SourceOperation<SourcePullItem<T>, SourceIoError>> NextAsync()
    {
        lock (_gate)
        {
            if (_closed || !_credit || _active)
                return SourceOperation<SourcePullItem<T>, SourceIoError>.Failure(new(4, "Flow has no available credit"));
            _credit = false;
            _active = true;
        }
        try
        {
            var item = await pull();
            lock (_gate) _ended = !item.HasValue;
            return SourceOperation<SourcePullItem<T>, SourceIoError>.Success(item);
        }
        catch (GuestThrowSignal failure)
        {
            return SourceOperation<SourcePullItem<T>, SourceIoError>.Failure(new(3, failure.Error.Message));
        }
        finally { lock (_gate) _active = false; }
    }

    public Task CloseAsync()
    {
        lock (_gate)
        {
            if (_active) throw new InvalidOperationException("Flow close requires an inactive next receive");
            _closed = true;
            _credit = false;
        }
        return Task.CompletedTask;
    }
}
