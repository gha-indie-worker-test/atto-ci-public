using Ores.Net.Runtime.Deploy;

namespace Ores.Net.Runtime.Http;

/// <summary>
/// Runs general actors, declared with <c>receive(ActorMail&lt;T&gt;)</c>, for an
/// <see cref="AttoDurableKeyedActorsV1"/>. It has the carriers that a compiled
/// program has, and no main. Nodes of several versions can share one.
///
/// <code>
/// await using var actors = await AttoDurableActorRuntimeV1.StartAsync();
/// var order = ProgramActors.Versions.Single(version => version.Name == "Order");
/// using var table = new AttoDurableKeyedActorsV1(store, "tenant", "shop", "Order", 64, [actors.Node("v1", order)], sink);
/// </code>
///
/// <para>Close the table first. Host use only.</para>
/// </summary>
public sealed class AttoDurableActorRuntimeV1 : IAsyncDisposable
{
    private readonly TaskCompletionSource<SourceHttpEnvironment> _started = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly TaskCompletionSource _closing = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Task _run;
    private SourceHttpEnvironment _environment = null!;

    private AttoDurableActorRuntimeV1() => _run = SourceHttpEnvironment.RunDurableActorsAsync(environment =>
    {
        _started.TrySetResult(environment);
        return _closing.Task;
    });

    public static async Task<AttoDurableActorRuntimeV1> StartAsync()
    {
        var runtime = new AttoDurableActorRuntimeV1();
        // If it cannot start, its own failure says why.
        await (await Task.WhenAny(runtime._started.Task, runtime._run).ConfigureAwait(false)).ConfigureAwait(false);
        runtime._environment = await runtime._started.Task.ConfigureAwait(false);
        return runtime;
    }

    /// <summary>A node for a table. Its actors can wait, so the table needs
    /// <c>TellAsync</c>, <c>DispatchNextAsync</c> and <c>ConvertIdleAsync</c>.</summary>
    public IAttoDurableNodeV1 Node(string name, SourceActorVersion code)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(name);
        ArgumentNullException.ThrowIfNull(code);
        return new NodeOf(name, code, _environment);
    }

    public async ValueTask DisposeAsync()
    {
        _closing.TrySetResult();
        await _run.ConfigureAwait(false);
    }

    private sealed record NodeOf(string Name, SourceActorVersion Code, SourceHttpEnvironment Environment) : IAttoDurableNodeV1
    {
        AttoDurableNodeV1 IAttoDurableNodeV1.DurableNode(string actorType) => new DurableNode(new DurableCode(Code, actorType), Environment);
    }

    internal sealed class DurableCode : AttoDurableCodeV1
    {
        internal readonly SourceActorVersion Version;
        private readonly HashSet<string> _messages;
        private readonly Dictionary<string, AttoDurableTypeV1> _types = new(StringComparer.Ordinal);
        /// <summary>The types of the fields as a descriptor has them.</summary>
        private readonly string[] _fieldTypes;
        internal override string Descriptor { get; }
        internal override IReadOnlyDictionary<string, AttoDurableTypeV1> Types => _types;

        internal DurableCode(SourceActorVersion version, string actorType)
        {
            if (version.Name != actorType) throw Refuse("the code is not for actor type " + actorType);
            if (version.Initial.Count != 0 || version.Create is null) throw Refuse("init has parameters, and a key has no values for them");
            if (version.Messages is null || version.Messages.Any(message => !Scalar(message.Definition)))
                throw Refuse("it receives a type that cannot be saved yet: only int, bool and String can");
            if (version.Fields.FirstOrDefault(field => TypeName(field.Type) is null) is { } other)
                throw Refuse($"state field {other.Name} cannot be saved yet: only int, double, bool, String, enums of these, and arrays can, if their elements have no array or payload");
            Version = version;
            _fieldTypes = [.. version.Fields.Select(field => TypeName(field.Type)!)];
            // A block may read an enum that no field of this version has.
            foreach (SourceActorField field in version.UpgradesFrom.Concat(version.DowngradesTo).SelectMany(block => block.Fields)) TypeName(field.Type);
            _messages = [.. version.Messages.Select(message => message.Definition)];
            Descriptor = $"atto.actor.state.v1|{actorType}|" + string.Concat(version.Fields.Select((field, i) =>
                $"{i}:{field.Name}:{_fieldTypes[i]}:{(field.Fixed ? "let" : "mut")}|"));

            ArgumentException Refuse(string why) => new($"actor {version.Name}: {why}", nameof(version));
        }

        private static bool Scalar(string type) => type is "int" or "bool" or "String";

        /// <summary>A type as a descriptor has it, or null if its values cannot be saved.</summary>
        private string? TypeName(string definition)
        {
            if (definition == "double" || Scalar(definition)) return definition;
            if (AttoDurableTypeV1.Of(definition) is not { } known) return null;
            return _types.TryAdd(known.Name, known) || _types[known.Name].Definition == known.Definition ? known.Name : null;
        }

        internal override bool SameAs(AttoDurableCodeV1 other) => other is DurableCode { Version: var version } && ReferenceEquals(Version, version);

        internal override string? MessageProblem(AttoDurableCodeV1 to) => to is not DurableCode next ? "it is another kind of actor"
            : _messages.SetEquals(next._messages) ? null : "it receives other messages";

        internal override string? SwitchProblem(AttoDurableCodeV1 to) =>
            MessageProblem(to) ?? Reasons(Version.RefusalsTo(((DurableCode)to).Version));

        internal override string? MailProblem(object mail)
        {
            string type = AttoDurableBytesV1.TypeOf(mail);
            return _messages.Contains(type) ? null : $"this version does not receive {type}";
        }

        internal override string? StateProblem(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions) =>
            saved.Schema == Schema ? null : Reasons(Saver(saved, versions).RefusalsTo(Version));

        private static string? Reasons(IReadOnlyList<string> refusals) =>
            refusals.Count == 0 ? null : "saved by a version with another state schema: " + string.Join("; ", refusals);

        /// <summary>The version that saved this state, as far as an upgrade needs to know it.</summary>
        internal SourceActorVersion Saver(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions) =>
            versions.OfType<DurableCode>().FirstOrDefault(code => code.Schema == saved.Schema)?.Version is { } known ? known
            // Not `with`: that would copy what the version has already worked out about its own fields.
            : new(Version.Name, Version.Kind, Version.Serial, Version.Initial, Version.Messages,
                // A type that this version does not have differs from every one that it has.
                saved.Fields(this).Select(field => new SourceActorField(field.Name, _types.GetValueOrDefault(field.Type)?.Definition ?? field.Type)).ToArray(),
                Version.Resume, Version.Restart, [], []);

        internal AttoDurableFieldV1[] FieldsOf(object?[] values) => values.Select((value, i) => new AttoDurableFieldV1(Version.Fields[i].Name,
            _types.TryGetValue(_fieldTypes[i], out var known) ? known.Value(value!) : _fieldTypes[i] switch {
                "bool" => (long)value! != 0, "double" => BitConverter.Int64BitsToDouble((long)value!), _ => value!
            })).ToArray();

        internal object?[] Kept(AttoDurableFieldV1[] fields) => fields.Select(field => field.Value switch {
            bool flag => flag ? 1L : 0L,
            double number => BitConverter.DoubleToInt64Bits(number),
            AttoDurableEnumV1 one => one.Type.Kept(one),
            AttoDurableArrayV1 array => array.Type.Kept(array),
            _ => field.Value
        }).ToArray();
    }

    private sealed class DurableNode(DurableCode code, SourceHttpEnvironment environment) : AttoDurableNodeV1
    {
        internal override AttoDurableCodeV1 Code => code;

        // The actors run on the runtime's carriers.
        internal override bool Waits => true;

        /// <summary>Runs <c>init</c> and <c>on_start</c>, once in the key's life.</summary>
        internal override async ValueTask<AttoDurableFieldV1[]> Initial()
        {
            SourceMailActorRef actor = await ReadyAsync(code.Version.Create!("")).ConfigureAwait(false);
            try { return await Snapshot(actor).ConfigureAwait(false); }
            finally { actor.Abandon(); }
        }

        internal override async ValueTask<object> Start(AttoDurableSavedV1 saved, IReadOnlyList<AttoDurableCodeV1> versions)
        {
            object?[] values = code.Kept(code.Read(saved, versions));
            return await ReadyAsync(start =>
            {
                // On the new actor's own turn, because a migration block is guest code.
                if (saved.Schema != code.Schema) values = code.Saver(saved, versions).Migrate(code.Version, values);
                return Task.FromResult(code.Version.Resume(new SourceLocalActorContext(start.Actor) { Stored = values }));
            }).ConfigureAwait(false);
        }

        private async Task<SourceMailActorRef> ReadyAsync(Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> factory)
        {
            SourceMailActorRef actor = environment.SpawnDurableActor(code.Version, factory);
            await actor.Ready.ConfigureAwait(false);
            return actor;
        }

        internal override async ValueTask<(AttoDurableFieldV1[] State, IReadOnlyList<object> Outputs)> Run(object actor, object mail)
        {
            var (state, outputs) = await ((SourceMailActorRef)actor).RunDurableAsync(mail).ConfigureAwait(false);
            return (code.FieldsOf(state), outputs);
        }

        internal override async ValueTask<AttoDurableFieldV1[]> Snapshot(object actor) =>
            code.FieldsOf(await ((SourceMailActorRef)actor).SnapshotAsync().ConfigureAwait(false));
        internal override void Abandon(object actor) => ((SourceMailActorRef)actor).Abandon();
        internal override void Retire(object actor, bool faulted) => ((SourceMailActorRef)actor).Abandon();
    }
}
