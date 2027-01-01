namespace Ores.Net.Runtime.Http;

/// <summary>A state field: its name, its type with the full definition of an
/// enum, and whether an upgraded actor may start it from its literal.</summary>
public sealed record SourceActorField(string Name, string Type, bool Starts = false);

/// <summary>A message type an actor receives, by definition. Two programs that
/// define it alike can exchange it, although their .NET types differ.</summary>
public sealed class SourceActorMessage
{
    public string Definition { get; }
    internal SourceMessageCodec? Codec { get; }
    private SourceActorMessage(string definition, SourceMessageCodec? codec) { Definition = definition; Codec = codec; }

    public static SourceActorMessage Scalar(string name) => new(name, name == "String" ? SourceTextCodec.Instance : null);
    public static SourceActorMessage Tag<T>() where T : ISourceFrameTag<T> => new(T.Definition, SourceTagCodec<T>.Instance);
    public static SourceActorMessage Cells<T>() where T : ISourceFrameCells<T> => new(T.Definition, SourceCellsCodec<T>.Instance);
}

/// <summary>One compiled <c>upgrade from</c> or <c>downgrade to</c> block. Fields
/// are those of the other version, in the order of its values. A null result
/// leaves that field at its literal.</summary>
public sealed record SourceActorMigration(IReadOnlyList<SourceActorField> Fields, Func<object?[], object?[]> Run);

/// <summary>What one compiled program knows about one of its general actors.</summary>
/// <param name="Messages">Null if a message of this actor cannot leave its program.</param>
/// <param name="Initial">The types of the <c>init</c> parameters.</param>
/// <param name="Resume">Builds the behavior around stored state, without any start hook.</param>
/// <param name="Restart">Builds it after a failure, which runs <c>on_start</c> but not <c>init</c>.</param>
public sealed record SourceActorVersion(string Name, ActorKind Kind, bool Serial, IReadOnlyList<string> Initial,
    IReadOnlyList<SourceActorMessage>? Messages, IReadOnlyList<SourceActorField> Fields,
    Func<SourceLocalActorContext, SourceMailActorBehavior> Resume,
    Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> Restart,
    IReadOnlyList<SourceActorMigration> UpgradesFrom, IReadOnlyList<SourceActorMigration> DowngradesTo)
{
    /// <summary>Whether a message, possibly made by another program, is of a type this actor receives.</summary>
    internal bool Accepts(object message)
    {
        if (Messages is null) return true;
        SourceMessageCodec? codec = message is long or bool ? null : SourceQueuedMessage.CodecOf(message);
        if (codec is not null) return CodecFor(codec) is not null;
        string? scalar = message is long ? "int" : message is bool ? "bool" : null;
        foreach (SourceActorMessage known in Messages) if (known.Definition == scalar) return true;
        return false;
    }

    /// <summary>This program's own codec for a message type that another one defines alike.</summary>
    internal SourceMessageCodec? CodecFor(SourceMessageCodec codec)
    {
        if (Messages is null) return codec;
        foreach (SourceActorMessage known in Messages) if (ReferenceEquals(known.Codec, codec)) return codec;
        string definition = codec.Definition;
        if (definition.Length == 0) return null;
        foreach (SourceActorMessage known in Messages) if (known.Codec is not null && known.Definition == definition) return known.Codec;
        return null;
    }

    /// <summary>Every reason why a live actor of this version cannot become
    /// <paramref name="next"/>. Empty means that it can.</summary>
    public IReadOnlyList<string> RefusalsTo(SourceActorVersion next)
    {
        ArgumentNullException.ThrowIfNull(next);
        var reasons = new List<string>();
        void Refuse(string code, string why) => reasons.Add($"{code}: actor {Name}: {why}");
        if (next.Name != Name) Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "the other version is of actor " + next.Name);
        if (next.Kind != Kind || next.Serial != Serial)
            Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "the actor kind changed");
        if (Messages is null || next.Messages is null)
            Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "it receives a message type that cannot be compared");
        else if (!Messages.Select(message => message.Definition).SequenceEqual(next.Messages.Select(message => message.Definition)))
            Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "message protocol changed");
        // A restart uses the first arguments again.
        if (!Initial.SequenceEqual(next.Initial)) Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "the init parameters changed");
        if (reasons.Count != 0 || Block(next) is not null) return reasons;
        string block = next.UpgradesFrom.Count == 0 ? ", which needs an 'upgrade from' block"
            : ", and no 'upgrade from' block names exactly the previous fields";
        foreach (SourceActorField old in Fields)
            if (next.Fields.FirstOrDefault(field => field.Name == old.Name) is not { } now)
                Refuse("E_UPGRADE_MIGRATE_MISSING", $"field '{old.Name}' was removed or renamed{block}");
            else if (now.Type != old.Type)
                Refuse("E_UPGRADE_MIGRATE_MISSING", $"field '{old.Name}' changed its type{block}");
        foreach (SourceActorField now in next.Fields)
            if (!now.Starts && Fields.All(field => field.Name != now.Name))
                Refuse("E_UPGRADE_FIELD_UNSOURCED", $"new field '{now.Name}' has no literal to start from");
        return reasons;
    }

    /// <summary>The stored values of this version's fields, as
    /// <paramref name="next"/> needs them. Runs guest arithmetic, so it can fail.</summary>
    internal object?[] Migrate(SourceActorVersion next, object?[] values)
    {
        if (Block(next) is not { } block) return Ordered(Fields, values, next.Fields);
        // A block reads and builds the other version's fields in its header's order.
        bool upgrade = next.UpgradesFrom.Contains(block);
        return upgrade ? block.Run(Ordered(Fields, values, block.Fields)) : Ordered(block.Fields, block.Run(values), next.Fields);
    }

    // The order of atto-spec chapter 27: the new version's block, then the old
    // version's way back. Neither is used when the fields are the same.
    private SourceActorMigration? Block(SourceActorVersion next) => SameFields(Fields, next.Fields) ? null :
        next.UpgradesFrom.FirstOrDefault(block => SameFields(block.Fields, Fields)) ??
        DowngradesTo.FirstOrDefault(block => SameFields(block.Fields, next.Fields));

    private static bool SameFields(IReadOnlyList<SourceActorField> first, IReadOnlyList<SourceActorField> second) =>
        first.Count == second.Count && first.All(field =>
            second.Any(other => other.Name == field.Name && other.Type == field.Type));

    private static object?[] Ordered(IReadOnlyList<SourceActorField> from, object?[] values, IReadOnlyList<SourceActorField> to) =>
        to.Select(field =>
        {
            for (int at = 0; at < from.Count; ++at) if (from[at].Name == field.Name) return values[at];
            return null;
        }).ToArray();
}

public enum SourceActorUpgradeOutcome
{
    Committed,
    /// <summary>The versions do not fit. See <see cref="SourceActorVersion.RefusalsTo"/>.</summary>
    Refused,
    /// <summary>The actor changed since the operator last looked.</summary>
    StaleGeneration,
    /// <summary>A suspended receive did not finish in time. Nothing changed.</summary>
    DrainTimeout,
    /// <summary>The block failed on this actor's values. Code and state are the old ones.</summary>
    MigrationFailed,
    ActorEnded
}

public sealed record SourceActorUpgradeResult(SourceActorUpgradeOutcome Outcome, long Generation, IReadOnlyList<string> Reasons);

/// <summary>A live general actor, as its operator sees it.</summary>
public sealed record SourceActorStatus(long Id, string Name, long Generation, bool Upgrading, SourceActorVersion? Version);

/// <summary>The host's authority to change the code of a running program's
/// general actors. Guest code cannot obtain one.</summary>
public sealed class SourceActorOperator
{
    internal static readonly AsyncLocal<SourceActorOperator?> Installing = new();
    private SourceHttpEnvironment? _environment;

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
    /// Suspended receives finish first, on the code they began with.</summary>
    /// <param name="generation">What <see cref="Actors"/> last showed for it.</param>
    /// <param name="drain">How long suspended receives may take.</param>
    public Task<SourceActorUpgradeResult> UpgradeAsync(long actor, SourceActorVersion version, long generation, TimeSpan drain)
    {
        ArgumentNullException.ThrowIfNull(version);
        SourceMailActorRef? target = Volatile.Read(ref _environment)?.MailActors().FirstOrDefault(known => known.Id == actor);
        return target?.UpgradeAsync(version, generation, drain) ??
            Task.FromResult(new SourceActorUpgradeResult(SourceActorUpgradeOutcome.ActorEnded, generation, []));
    }
}
