namespace Ores.Net.Runtime.Http;

/// <summary>What one compiled program knows about one of its HTTP actors.</summary>
/// <param name="Unary">It returns its answer instead of claiming the exchange.</param>
/// <param name="Bind">Makes the endpoint that runs its code.</param>
public sealed class SourceHttpVersion(string name, ActorKind kind, bool serial, bool unary,
    IReadOnlyList<SourceActorField> fields, Func<ActorHttpEndpoint> bind)
{
    private readonly SourceActorContract _contract = new(name, kind, serial, [], SourceActorContract.Requests(unary), fields, [], []);
    private readonly Lazy<ActorHttpEndpoint> _endpoint = new(bind);
    private int _running;

    public string Name => name;
    /// <summary>The SHA-256 of the code of this actor type, as <c>oresnet print-actor-code-v1</c> prints it.</summary>
    public string? Code { get; init; }
    /// <summary>The same for the code of its program that is outside the actors.</summary>
    public string? ProgramCode { get; init; }
    internal System.Reflection.Module Module => bind.Method.Module;
    internal ActorHttpEndpoint Endpoint => _endpoint.Value;

    /// <summary>Requests that a fresh actor of this version answers.</summary>
    internal bool Running => Volatile.Read(ref _running) != 0;
    internal void Enter() => Interlocked.Increment(ref _running);
    internal void Leave() => Interlocked.Decrement(ref _running);

    /// <summary>Every reason why a live worker of this version cannot become
    /// <paramref name="next"/>. Empty means that it can.</summary>
    internal IReadOnlyList<string> RefusalsTo(SourceHttpVersion next) => _contract.RefusalsTo(next._contract);

    /// <summary>Whether <paramref name="next"/> can take the place of this version before there is any worker.</summary>
    internal bool StartsAs(SourceHttpVersion next) =>
        (_contract with { Fields = [] }).RefusalsTo(next._contract with { Fields = [] }).Count == 0;

    /// <summary>A worker of this version as one of <paramref name="next"/>, with
    /// its state. Runs no guest code.</summary>
    internal ActorHttpEndpoint Move(SourceHttpVersion next, ActorHttpEndpoint worker)
    {
        object?[] values = worker.SourceState?.Invoke() ?? [];
        var stored = new object?[next._contract.Fields.Count];
        for (int to = 0; to < stored.Length; ++to)
            for (int from = 0; from < fields.Count; ++from)
                if (fields[from].Name == next._contract.Fields[to].Name) stored[to] = values[from];
        return next.Endpoint.CreateSourceIncarnation?.Invoke(stored) ?? next.Endpoint;
    }
}
