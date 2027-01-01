using System.Text;

namespace Ores.Net.Runtime.Http;

public sealed class SourceSelectCase
{
    internal object Identity { get; }
    internal Func<CancellationToken, Task<ISourceSelectionReservation>> Reserve { get; }
    internal SourceSelectCase(ISourceLineEndpoint endpoint)
    { Identity = endpoint; Reserve = cancellation => ReserveLine(endpoint, cancellation); }
    private SourceSelectCase(object identity, Func<CancellationToken, Task<ISourceSelectionReservation>> reserve)
    { Identity = identity; Reserve = reserve; }
    public static SourceSelectCase ReadTail(SourceTextTail tail) => new(tail);
    public static SourceSelectCase ReadChannel<T>(SourceChannel<T> channel) => new(channel, channel.SelectReadAsync);
    public static SourceSelectCase AwaitTask<T>(SourceTaskReady<T> task) => new(task, task.ReserveAsync);

    private static async Task<ISourceSelectionReservation> ReserveLine(ISourceLineEndpoint endpoint, CancellationToken cancellation)
    {
        try
        {
            ISourceLineReservation lease = await endpoint.ReserveLineAsync(cancellation);
            return new SourceSelectionReservation(() =>
            {
                try { return new SourceLineOutcome(lease.Commit(), null); }
                catch (OperationCanceledException error) { return new SourceLineOutcome(null, new SourceIoError(2, error.Message)); }
            }, lease.Dispose);
        }
        catch (OperationCanceledException error) { return LineFailure(2, error); }
        catch (DecoderFallbackException error) { return LineFailure(1, error); }
        catch (UnauthorizedAccessException error) { return LineFailure(5, error); }
        catch (IOException error) { return LineFailure(3, error); }
        catch (InvalidOperationException error) { return LineFailure(4, error); }
    }

    private static SourceSelectionReservation LineFailure(long code, Exception error) =>
        new(() => new SourceLineOutcome(null, new SourceIoError(code, error.Message)), () => { });
}

public sealed record SourceSelectedLine(long Index, SourceLineOutcome Outcome);
public sealed record SourceSelectedValue(long Index, object Value);

internal interface ISourceSelectionReservation : IDisposable
{
    object Commit();
}

internal sealed class SourceSelectionReservation(Func<object> commit, Action release) : ISourceSelectionReservation
{
    private int _released;
    public object Commit()
    {
        if (Volatile.Read(ref _released) != 0) throw new InvalidOperationException("Selection reservation retired");
        try { return commit(); }
        finally { Dispose(); }
    }
    public void Dispose() { if (Interlocked.Exchange(ref _released, 1) == 0) release(); }
}

/// <summary>Stable fair read plan. A fresh invocation admits one lease per
/// distinct endpoint. Only its chosen reservation commits a record, and all
/// other admitted reservations are retired before the invocation returns.</summary>
public sealed class SourceSelectPlan : IDisposable
{
    private readonly SourceSelectCase[] _endpoints;
    private int _cursor, _selecting;
    private bool _closed;

    private SourceSelectPlan(SourceSelectCase[] endpoints) => _endpoints = endpoints;

    public static SourceSelectPlan FromList(params SourceSelectCase[] cases)
    {
        ArgumentNullException.ThrowIfNull(cases);
        if (cases.Length is < 1 or > 32 || cases.Any(one => one is null))
            throw new ArgumentException("Invalid source select plan");
        if (cases.Select(one => one.Identity).Distinct(ReferenceEqualityComparer.Instance).Count() != cases.Length)
            throw new ArgumentException("Duplicate endpoint in source read plan");
        return new SourceSelectPlan(cases.ToArray());
    }

    internal bool Matches(SourceSelectCase[] cases) => cases.Length == _endpoints.Length &&
        cases.Select(one => one.Identity).SequenceEqual(_endpoints.Select(one => one.Identity), ReferenceEqualityComparer.Instance);

    internal async Task<SourceSelectedLine> SelectAsync(CancellationToken cancellation)
    {
        SourceSelectedValue selected = await SelectValueAsync(cancellation);
        return new SourceSelectedLine(selected.Index, (SourceLineOutcome)selected.Value);
    }

    internal async Task<SourceSelectedValue> SelectValueAsync(CancellationToken cancellation)
    {
        if (_closed || Interlocked.CompareExchange(ref _selecting, 1, 0) != 0)
            throw new InvalidOperationException("Source select plan is closed or already active");
        CancellationTokenSource[] tokens = _endpoints.Select(_ => CancellationTokenSource.CreateLinkedTokenSource(cancellation)).ToArray();
        var tasks = new Task<ISourceSelectionReservation>[_endpoints.Length];
        int started = 0, winner = -1;
        try
        {
            for (; started < tasks.Length; started++)
                tasks[started] = _endpoints[started].Reserve(tokens[started].Token);
            await Task.WhenAny(tasks);
            for (int offset = 0; offset < tasks.Length; offset++)
            {
                int candidate = (_cursor + offset) % tasks.Length;
                if (!tasks[candidate].IsCompleted) continue;
                winner = candidate;
                break;
            }
            if (winner < 0) throw new InvalidOperationException("Source selection lost ready outcome");
            _cursor = (winner + 1) % tasks.Length;
            for (int index = 0; index < tasks.Length; index++)
                if (index != winner) tokens[index].Cancel();
            using ISourceSelectionReservation reservation = await tasks[winner];
            return new SourceSelectedValue(winner, reservation.Commit());
        }
        finally
        {
            for (int index = 0; index < started; index++)
                if (index != winner) tokens[index].Cancel();
            for (int index = 0; index < started; index++)
            {
                if (index == winner) continue;
                try { (await tasks[index]).Dispose(); }
                catch (Exception) { /* A losing read has no committed outcome. */ }
            }
            foreach (CancellationTokenSource token in tokens) token.Dispose();
            Volatile.Write(ref _selecting, 0);
        }
    }

    public void Close()
    {
        if (Volatile.Read(ref _selecting) != 0) throw new InvalidOperationException("Source select plan has a live invocation");
        _closed = true;
    }

    public void Dispose() => Close();
}
