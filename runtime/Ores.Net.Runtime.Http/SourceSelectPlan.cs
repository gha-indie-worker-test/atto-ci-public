using System.Text;

namespace Ores.Net.Runtime.Http;

public sealed class SourceSelectCase
{
    internal object Identity { get; }
    internal Func<CancellationToken, Task<ISourceSelectionReservation>> Reserve { get; }
    internal SourceSelectCase(ISourceLineEndpoint endpoint)
    { Identity = endpoint; Reserve = cancellation => ReserveLine(endpoint, cancellation); }
    /// <summary>One select can wait for the same channel in two arms.</summary>
    internal bool Repeatable { get; private init; }
    private SourceSelectCase(object identity, Func<CancellationToken, Task<ISourceSelectionReservation>> reserve)
    { Identity = identity; Reserve = reserve; }
    public static SourceSelectCase ReadTail(SourceTextTail tail) => new(tail);
    public static SourceSelectCase ReadChannel<T>(SourceChannel<T> channel) => new(channel, channel.SelectReadAsync) { Repeatable = true };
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

/// <summary>The arm that a select looks at first. Every run moves it past the winner.</summary>
internal sealed class SourceSelectCursor
{
    internal int Next;
}

/// <summary>Stable fair read plan. A fresh invocation admits one lease per
/// distinct endpoint. Only its chosen reservation commits a record, and all
/// other admitted reservations are retired before the invocation returns.</summary>
public sealed class SourceSelectPlan : IDisposable
{
    private readonly SourceSelectCase[] _endpoints;
    private readonly SourceSelectCursor _cursor;
    private int _selecting;
    private bool _closed;

    private SourceSelectPlan(SourceSelectCase[] endpoints, SourceSelectCursor cursor)
    { _endpoints = endpoints; _cursor = cursor; }

    public static SourceSelectPlan FromList(params SourceSelectCase[] cases) => ForOneRun(cases, new SourceSelectCursor());

    internal static SourceSelectPlan ForOneRun(SourceSelectCase[] cases, SourceSelectCursor cursor)
    {
        ArgumentNullException.ThrowIfNull(cases);
        if (cases.Length is < 1 or > 32 || cases.Any(one => one is null))
            throw new ArgumentException("Invalid source select plan");
        object[] single = [.. cases.Where(one => !one.Repeatable).Select(one => one.Identity)];
        if (single.Distinct(ReferenceEqualityComparer.Instance).Count() != single.Length)
            throw new ArgumentException("Duplicate endpoint in source read plan");
        return new SourceSelectPlan(cases.ToArray(), cursor);
    }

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
                int candidate = (_cursor.Next + offset) % tasks.Length;
                if (!tasks[candidate].IsCompleted) continue;
                winner = candidate;
                break;
            }
            if (winner < 0) throw new InvalidOperationException("Source selection lost ready outcome");
            _cursor.Next = (winner + 1) % tasks.Length;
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
