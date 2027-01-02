using System.Globalization;

namespace Ores.Net.Runtime.Http;

/// <summary>An immutable list of distinct actors, in the order they were added.</summary>
public sealed class SourceActorTargets
{
    public const int Maximum = 256;
    private const long Duplicate = 0, Invalid = 1, TooMany = 2;
    private readonly SourceMailActorRef[] _actors;
    private SourceActorTargets(SourceMailActorRef[] actors) => _actors = actors;

    public static (SourceActorTargets? List, long Error) Of(params SourceMailActorRef[] actors) => Check(actors, Maximum);

    internal static (SourceActorTargets? List, long Error) Check(IReadOnlyList<SourceMailActorRef> actors, long limit)
    {
        if (limit is < 0 or > Maximum) return (null, TooMany);
        var known = new HashSet<SourceMailActorRef>(ReferenceEqualityComparer.Instance);
        foreach (SourceMailActorRef actor in actors)
        {
            if (actor is null) return (null, Invalid);
            if (!known.Add(actor)) return (null, Duplicate);
            if (known.Count > limit) return (null, TooMany);
        }
        return (new SourceActorTargets([.. actors]), 0);
    }

    /// <summary>Tries every target in order and reports each outcome.</summary>
    public SourceDeliveryReport Broadcast<T>(T message) where T : notnull
    {
        object payload = message;
        var statuses = new byte[_actors.Length];
        for (int at = 0; at < statuses.Length; ++at)
            statuses[at] = _actors[at].Admit(payload).Error is { } refused ? (byte)refused.Code : (byte)0;
        return new SourceDeliveryReport(statuses);
    }

    internal string Encode() => string.Join(',', _actors.Select(actor => actor.Id.ToString(CultureInfo.InvariantCulture)));
    internal static SourceActorTargets Decode(string text) => new(text.Length == 0 ? [] : text.Split(',')
        .Select(id => SourceHttpEnvironment.MailActor(long.Parse(id, CultureInfo.InvariantCulture))).ToArray());
}

/// <summary>Collects targets; the whole list is checked by Build.</summary>
public sealed class SourceActorTargetsBuilder(long limit)
{
    private readonly List<SourceMailActorRef> _actors = [];
    public void Add(SourceMailActorRef actor)
    {
        // One actor past the largest list is enough to fail Build.
        if (_actors.Count <= SourceActorTargets.Maximum) _actors.Add(actor);
    }
    public (SourceActorTargets? List, long Error) Build() => SourceActorTargets.Check(_actors, limit);
}

/// <summary>One status per target: 0 admitted, 1 full, 2 closed, 3 terminated, 4 denied.</summary>
public sealed class SourceDeliveryReport
{
    private readonly byte[] _statuses;
    internal SourceDeliveryReport(byte[] statuses)
    {
        _statuses = statuses;
        AdmittedCount = statuses.Count(status => status == 0);
    }
    public long Count => _statuses.Length;
    public long AdmittedCount { get; }
    public long StatusAt(long index) => index >= 0 && index < _statuses.Length ? _statuses[index]
        : throw new IndexOutOfRangeException("delivery report index out of bounds");
}

/// <summary>A reserved actor. Mail sent before Spawn waits.</summary>
public sealed class SourceMailActorSlot
{
    public SourceMailActorRef Actor { get; }
    internal SourceMailActorSlot(SourceMailActorRef actor) => Actor = actor;
    /// <param name="initial">Writes the <c>init</c> arguments down, for a version in another program.</param>
    /// <param name="key">The key of the argument at a position that is counted from 1, or null.</param>
    public void Spawn(Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> factory, SourceActorVersion? version = null,
        Func<string>? initial = null, Func<int, ulong?>? key = null) => SourceHttpEnvironment.StartReserved(Actor, factory, version, initial, key);
    public Lifetime Scope() => new(Actor);

    /// <summary>Ends the actor when its scope is left without a spawn.</summary>
    public readonly struct Lifetime(SourceMailActorRef actor) : IDisposable
    {
        public void Dispose() => actor.DropReserved();
    }
}
