using Ores.Net.Runtime.Deploy;

namespace Ores.Net.Runtime.Http;

/// <summary>A message type an actor receives, by definition. Two programs that
/// define it alike can exchange it, although their .NET types differ.</summary>
public sealed class SourceActorMessage
{
    public string Definition { get; }
    internal SourceMessageCodec? Codec { get; }
    private SourceActorMessage(string definition, SourceMessageCodec? codec) { Definition = definition; Codec = codec; }

    public static SourceActorMessage Scalar(string name) => new(name, name switch { "String" => SourceTextCodec.Instance, "double" => SourceDoubleCodec.Instance, _ => null });
    public static SourceActorMessage Tag<T>() where T : ISourceFrameTag<T> => new(T.Definition, SourceTagCodec<T>.Instance);
    public static SourceActorMessage Cells<T>() where T : ISourceFrameCells<T> => new(T.Definition, SourceCellsCodec<T>.Instance);
}

/// <summary>One compiled <c>upgrade from</c> or <c>downgrade to</c> block. Fields
/// are those of the other version, in the order of its values. A null result
/// leaves that field at its literal.</summary>
public sealed record SourceActorMigration(IReadOnlyList<SourceActorField> Fields, Func<object?[], object?[]> Run);

/// <summary>What the receives of a version did since a canary began to count.</summary>
internal sealed class SourceActorTally
{
    private long _completed, _failed;
    internal long Completed => Interlocked.Read(ref _completed);
    internal long Failed => Interlocked.Read(ref _failed);
    internal void Complete() => Interlocked.Increment(ref _completed);
    internal void Fail() => Interlocked.Increment(ref _failed);
}

/// <summary>What one compiled program knows about one of its general actors.</summary>
/// <param name="Messages">Null if a message of this actor cannot leave its program.</param>
/// <param name="Initial">The types of the <c>init</c> parameters.</param>
/// <param name="Resume">Builds the behavior around stored state, without any start hook.</param>
/// <param name="Restart">Builds it after a failure, which runs <c>on_start</c> but not <c>init</c>.</param>
/// <param name="Create">The factory for <c>init</c> arguments that another
/// program wrote down, or null if they cannot be written down.</param>
public sealed record SourceActorVersion(string Name, ActorKind Kind, bool Serial, IReadOnlyList<string> Initial,
    IReadOnlyList<SourceActorMessage>? Messages, IReadOnlyList<SourceActorField> Fields,
    Func<SourceLocalActorContext, SourceMailActorBehavior> Resume,
    Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> Restart,
    IReadOnlyList<SourceActorMigration> UpgradesFrom, IReadOnlyList<SourceActorMigration> DowngradesTo,
    Func<string, Func<SourceLocalActorContext, Task<SourceMailActorBehavior>>>? Create = null) : IAttoDurableCodeV1
{
    AttoDurableCodeV1 IAttoDurableCodeV1.DurableCode(string actorType) => new AttoDurableActorRuntimeV1.DurableCode(this, actorType);

    /// <summary>The names of the <c>init</c> parameters, for an operator.</summary>
    public IReadOnlyList<string>? InitialNames { get; init; }
    /// <summary><c>customer:String,count:int</c>, or <c>none</c>. A rollout can use an <c>int</c> or a <c>String</c>.</summary>
    internal string InitialText => InitialNames is null ? "" : Initial.Count == 0 ? "none" :
        string.Join(',', InitialNames.Zip(Initial, (name, type) => $"{name}:{(type is "int" or "String" ? type : "other")}"));
    /// <summary>Declared <c>durable</c>: it runs only where a host stores it, in an <see cref="AttoDurableKeyedActorsV1"/>.</summary>
    public bool Durable { get; init; }
    /// <summary>The SHA-256 of the code of this actor type, as <c>oresnet print-actor-code-v1</c> prints it.</summary>
    public string? Code { get; init; }
    /// <summary>The same for the code of its program that is outside the actors.</summary>
    public string? ProgramCode { get; init; }
    /// <summary>Null unless a canary watches this version, so that other receives count nothing.</summary>
    internal volatile SourceActorTally? Tally;

    /// <summary>Whether an actor that this version was going to start can start as <paramref name="other"/>.</summary>
    internal bool StartsAs(SourceActorVersion other) => other.Create is not null && other.Name == Name && other.Kind == Kind &&
        other.Serial == Serial && other.Durable == Durable && other.Initial.SequenceEqual(Initial);

    /// <summary>What a rollout by start argument chooses an actor by.</summary>
    public static ulong? Key(long value) => (ulong)value;
    public static ulong? Key(string value) => Ores.Net.Runtime.Deploy.AttoDeployRouteV1.TextKey(value);

    /// <summary>Whether this actor receives an <c>int</c> or a <c>bool</c>.</summary>
    internal bool ReadsScalar(bool flag)
    {
        if (Messages is null) return true;
        foreach (SourceActorMessage known in Messages) if (known.Definition == (flag ? "bool" : "int")) return true;
        return false;
    }

    /// <summary>Whether this actor can read a message, possibly made by another
    /// program. Writes the message as <paramref name="text"/> if that is needed to tell.</summary>
    internal bool Reads(object message, SourceMessageCodec? codec, ref string? text)
    {
        if (Messages is null) return true;
        if (message is long or bool) return ReadsScalar(message is bool);
        if (codec is null) return false;
        return SameType(codec) is not null || codec.Variants is not null && Reads(codec, text ??= codec.Encode(message));
    }

    internal bool Reads(SourceMessageCodec codec, ReadOnlySpan<char> text) => CodecFor(codec, text, out _) is not null;

    /// <summary>This program's own codec for a message, or null if it cannot read it.</summary>
    /// <param name="variant">Where this program has the message's variant, if the
    /// two programs define the enum differently; otherwise -1.</param>
    internal SourceMessageCodec? CodecFor(SourceMessageCodec codec, ReadOnlySpan<char> text, out int variant)
    {
        variant = -1;
        if (SameType(codec) is { } same) return same;
        if (codec.Variants is not { } sent) return null;
        string written = sent.Texts[codec.Variant(text)];
        foreach (SourceActorMessage known in Messages!)
        {
            if (known.Codec?.Variants is not { } own || own.Name != sent.Name) continue;
            for (int at = 0; at < own.Texts.Count; ++at)
                if (own.Texts[at] == written) { variant = at; return known.Codec; }
        }
        return null;
    }

    private SourceMessageCodec? SameType(SourceMessageCodec codec)
    {
        if (Messages is null) return codec;
        foreach (SourceActorMessage known in Messages) if (ReferenceEquals(known.Codec, codec)) return codec;
        string definition = codec.Definition;
        if (definition.Length == 0) return null;
        foreach (SourceActorMessage known in Messages) if (known.Codec is not null && known.Definition == definition) return known.Codec;
        return null;
    }

    private SourceActorContract? _contract;
    internal SourceActorContract Contract => _contract ??= new(Name, Kind, Serial, Initial,
        Messages?.Select(message => message.Definition).ToArray(), Fields,
        UpgradesFrom.Select(block => block.Fields).ToArray(), DowngradesTo.Select(block => block.Fields).ToArray());

    /// <summary>Every reason why a live actor of this version cannot become
    /// <paramref name="next"/>. Empty means that it can.</summary>
    public IReadOnlyList<string> RefusalsTo(SourceActorVersion next)
    {
        ArgumentNullException.ThrowIfNull(next);
        return Contract.RefusalsTo(next.Contract);
    }

    /// <summary>The same for an actor that nothing stores.</summary>
    internal IReadOnlyList<string> RefusalsInMemoryTo(SourceActorVersion next) =>
        next.Durable ? [$"E_PERSISTENCE_IO: actor {Name}: the new version is durable, but this actor has no storage", .. RefusalsTo(next)] : RefusalsTo(next);

    /// <summary>The stored values of this version's fields, as
    /// <paramref name="next"/> needs them. Runs guest arithmetic, so it can fail.</summary>
    internal object?[] Migrate(SourceActorVersion next, object?[] values)
    {
        if (Contract.BlockTo(next.Contract) is not var (upgrade, at)) return Ordered(Fields, values, next.Fields);
        // A block reads and builds the other version's fields in its header's order.
        SourceActorMigration block = (upgrade ? next.UpgradesFrom : DowngradesTo)[at];
        return upgrade ? block.Run(Ordered(Fields, values, block.Fields)) : Ordered(block.Fields, block.Run(values), next.Fields);
    }

    private static object?[] Ordered(IReadOnlyList<SourceActorField> from, object?[] values, IReadOnlyList<SourceActorField> to) =>
        to.Select(field =>
        {
            for (int at = 0; at < from.Count; ++at) if (from[at].Name == field.Name) return values[at];
            return null;
        }).ToArray();
}

/// <summary>The version that a rollout chose for a new actor.</summary>
internal sealed record SourceActorStart(Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> Factory, SourceActorVersion Version, SourceActorDrain Drain);

/// <summary>What actors gave up to change their code in time.</summary>
internal sealed class SourceActorLosses
{
    private long _receives, _messages;
    internal long Receives => Interlocked.Read(ref _receives);
    internal long Messages => Interlocked.Read(ref _messages);
    internal void Add(int receives, int messages) { Interlocked.Add(ref _receives, receives); Interlocked.Add(ref _messages, messages); }
    internal void Clear() { Interlocked.Exchange(ref _receives, 0); Interlocked.Exchange(ref _messages, 0); }
}

/// <summary>What an actor may take to finish its old work.</summary>
/// <param name="Cancel">Null if it keeps its code when the time is over. Otherwise
/// it gives up what is left, which is counted here.</param>
internal readonly record struct SourceActorDrain(TimeSpan Time, SourceActorLosses? Cancel = null);

public enum SourceActorUpgradeOutcome
{
    Committed,
    /// <summary>The versions do not fit. See <see cref="SourceActorVersion.RefusalsTo"/>.</summary>
    Refused,
    /// <summary>The actor changed since the operator last looked.</summary>
    StaleGeneration,
    /// <summary>A suspended receive or its cleanup, or mail that only the old code can
    /// read, did not finish in time. The old code stays and keeps its mail.</summary>
    DrainTimeout,
    /// <summary>The block failed on this actor's values. Code and state are the old ones.</summary>
    MigrationFailed,
    ActorEnded,
    /// <summary>A rollout of the whole type chose other code before this switch was made.</summary>
    Superseded
}

public sealed record SourceActorUpgradeResult(SourceActorUpgradeOutcome Outcome, long Generation, IReadOnlyList<string> Reasons);

/// <summary>A live general actor, as its operator sees it.</summary>
/// <param name="Queued">Accepted messages that no receive has begun.</param>
public sealed record SourceActorStatus(long Id, string Name, long Generation, bool Upgrading, SourceActorVersion? Version, int Queued = 0);

/// <summary>The host's authority to change the code of a running program's
/// general actors. Guest code cannot obtain one.</summary>
public sealed class SourceActorOperator
{
    internal static readonly AsyncLocal<SourceActorOperator?> Installing = new();
    private SourceHttpEnvironment? _environment;

    /// <summary>Lets <c>atto-deploy</c> change the types of this program while it runs.</summary>
    public SourceActorDeploy? Deploy { get; init; }

    /// <summary>Runs a compiled program under this operator.</summary>
    public async Task<long> RunAsync(Func<Task<long>> program)
    {
        ArgumentNullException.ThrowIfNull(program);
        if (Volatile.Read(ref _environment) is not null) throw new InvalidOperationException("This operator already runs a program");
        Installing.Value = this;
        try { return await program().ConfigureAwait(false); }
        finally { Volatile.Write(ref _environment, null); }
    }

    internal void Attach(SourceHttpEnvironment environment)
    {
        if (Interlocked.CompareExchange(ref _environment, environment, null) is not null)
            throw new InvalidOperationException("This operator already runs a program");
    }

    /// <summary>Every live general actor, oldest first. Empty before the program runs and after it ended.</summary>
    public IReadOnlyList<SourceActorStatus> Actors() =>
        Volatile.Read(ref _environment)?.MailActors().Select(actor => actor.Status()).OfType<SourceActorStatus>().ToArray() ?? [];

    /// <summary>Switches one actor to other code between two messages. It keeps
    /// its address, mailbox and state; <c>init</c> and <c>on_start</c> do not run.
    /// Suspended receives finish first, on the code they began with. So does every
    /// message up to the last one that the other code cannot read.</summary>
    /// <param name="generation">What <see cref="Actors"/> last showed for it.</param>
    /// <param name="drain">How long suspended receives and old mail may take.</param>
    /// <param name="cancel">What happens then. False: the actor keeps its code. True: its
    /// receives are cancelled, and mail that only the old code can read is lost. Their
    /// cleanup has the same time once more.</param>
    public Task<SourceActorUpgradeResult> UpgradeAsync(long actor, SourceActorVersion version, long generation, TimeSpan drain, bool cancel = false)
    {
        ArgumentNullException.ThrowIfNull(version);
        SourceMailActorRef? target = Volatile.Read(ref _environment)?.MailActors().FirstOrDefault(known => known.Id == actor);
        return target?.UpgradeAsync(version, generation, new(drain, cancel ? new() : null)) ??
            Task.FromResult(new SourceActorUpgradeResult(SourceActorUpgradeOutcome.ActorEnded, generation, []));
    }
}
