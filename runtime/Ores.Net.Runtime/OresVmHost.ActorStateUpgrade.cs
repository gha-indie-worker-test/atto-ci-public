namespace Ores.Net.Runtime;

/// <summary>
/// Actor-memory half of a hot upgrade (atto-spec ch. 27 sections 3.3-3.4,
/// CBC21 HU-M): adopt the state in place when the schema is unchanged, or
/// migrate it into a freshly allocated block when it changes.
///
/// Schemas are named by the canonical state descriptor that every backend
/// hashes into <c>state_schema_id</c>:
/// <c>atto.actor.state.v1|Type|</c> followed by <c>i:name:type:(mut|let)|</c>
/// per field, with types <c>int</c>, <c>bool</c> or <c>String</c>.
///
/// The migration rule matches the LLVM, Rust and Java ports:
/// carry (same name and type, a let/mut flip still carries), initialize (new
/// field with a declared initializer only), drop (removed field with explicit
/// opt-in only). A retype needs a handler and is refused in v1; renames are
/// never inferred. Statuses are the shared AttoActorHeapUpgradeStatus codes.
///
/// A migration either publishes the whole new layout or changes nothing: the
/// new block is allocated and filled first, then the old block is scrubbed and
/// released (its issued capability dies, so a stale one is fenced), and only
/// then are the kinds, block and layout identity swapped, all under the host
/// gate with no turn, loan or scheduler pump live on the actor.
/// </summary>
public sealed partial class OresVmHost
{
    /// <summary>Stable cross-backend status codes; do not renumber.</summary>
    public enum AttoActorStateUpgradeStatus
    {
        Ok = 0,
        Busy = 1,
        Retired = 2,
        Identity = 3,
        Shape = 4,
        /// <summary>Reserved for handler-driven migrations; v1 never returns it.</summary>
        Declined = 5,
        NoMemory = 6,
    }

    private const string AttoActorStateDescriptorPrefix = "atto.actor.state.v1|";

    private readonly record struct AttoStateDescriptorField(string Name, string Type);

    private sealed record AttoStateDescriptor(string ActorType, AttoStateDescriptorField[] Fields)
    {
        public int IndexOf(string name)
        {
            for (var i = 0; i < Fields.Length; ++i)
                if (string.Equals(Fields[i].Name, name, StringComparison.Ordinal)) return i;
            return -1;
        }
    }

    /// <summary>
    /// Parses only canonical descriptor bytes (dense indices, known types and
    /// mutability, unique names, trailing bar); anything else is null.
    /// Mutability is validated but not kept: it never affects the plan.
    /// </summary>
    private static AttoStateDescriptor? ParseAttoStateDescriptor(string? text)
    {
        if (text is null || text.Length > 4096 ||
            !text.StartsWith(AttoActorStateDescriptorPrefix, StringComparison.Ordinal) ||
            !text.EndsWith('|'))
            return null;
        var parts = text.Substring(AttoActorStateDescriptorPrefix.Length,
            text.Length - AttoActorStateDescriptorPrefix.Length - 1).Split('|');
        if (parts.Length < 1 || !IsAttoStateIdentifier(parts[0])) return null;
        var fields = new AttoStateDescriptorField[parts.Length - 1];
        for (var i = 1; i < parts.Length; ++i) {
            var f = parts[i].Split(':');
            if (f.Length != 4 ||
                f[0] != (i - 1).ToString(System.Globalization.CultureInfo.InvariantCulture) ||
                !IsAttoStateIdentifier(f[1]) ||
                f[2] is not ("int" or "bool" or "String") ||
                f[3] is not ("mut" or "let"))
                return null;
            for (var j = 0; j < i - 1; ++j)
                if (string.Equals(fields[j].Name, f[1], StringComparison.Ordinal)) return null;
            fields[i - 1] = new AttoStateDescriptorField(f[1], f[2]);
        }
        return new AttoStateDescriptor(parts[0], fields);
    }

    private static bool IsAttoStateIdentifier(string s)
    {
        if (s.Length is 0 or > 128) return false;
        static bool Start(char ch) =>
            ch == '_' || ch is >= 'A' and <= 'Z' || ch is >= 'a' and <= 'z';
        if (!Start(s[0])) return false;
        for (var i = 1; i < s.Length; ++i)
            if (!(Start(s[i]) || s[i] is >= '0' and <= '9')) return false;
        return true;
    }

    private static ActorStateScalarKind? AttoStateKindOf(string type) => type switch {
        "int" => ActorStateScalarKind.Int64,
        "bool" => ActorStateScalarKind.Boolean,
        _ => null, // String has no .NET scalar-state lowering yet.
    };

    /// <summary>Why one field cannot take part in a derived migration.</summary>
    public enum ActorStateMigrationRefusalKind
    {
        /// <summary>An old field the new version does not declare, and no explicit drop.</summary>
        Removed,
        /// <summary>Same name, different type.</summary>
        Retyped,
        /// <summary>A new field without a constant initializer.</summary>
        Unsourced,
    }

    /// <summary>One refused field, with its types if it was retyped.</summary>
    public sealed record ActorStateMigrationRefusal(
        ActorStateMigrationRefusalKind Kind, string Field, string? OldType = null, string? NewType = null);

    /// <summary>
    /// The field rule of <see cref="MigrateActorStateV1"/> on its own, without
    /// an actor: carry, removal, retype and initializer. Empty means it finds
    /// nothing to refuse. The live call also refuses what .NET cannot lay out,
    /// a String field or a layout outside 1..16 fields; this does not check
    /// that. Null means there is nothing to compare: a descriptor is not
    /// canonical, or they name different actor types.
    /// </summary>
    public static IReadOnlyList<ActorStateMigrationRefusal>? ActorStateMigrationRefusalsV1(
        string oldDescriptor, string newDescriptor, IReadOnlySet<string> initializable)
    {
        ArgumentNullException.ThrowIfNull(initializable);
        var oldState = ParseAttoStateDescriptor(oldDescriptor);
        var newState = ParseAttoStateDescriptor(newDescriptor);
        if (oldState is null || newState is null ||
            !string.Equals(oldState.ActorType, newState.ActorType, StringComparison.Ordinal))
            return null;
        return MigrationRefusals(oldState, newState, initializable, new HashSet<string>());
    }

    /// <summary>Old fields first, so a rename names the field it removed.</summary>
    private static List<ActorStateMigrationRefusal> MigrationRefusals(
        AttoStateDescriptor oldState, AttoStateDescriptor newState,
        IReadOnlySet<string> initializable, IReadOnlySet<string> explicitDrops)
    {
        var refusals = new List<ActorStateMigrationRefusal>();
        foreach (var old in oldState.Fields) {
            var to = newState.IndexOf(old.Name);
            if (to < 0) {
                if (!explicitDrops.Contains(old.Name))
                    refusals.Add(new(ActorStateMigrationRefusalKind.Removed, old.Name));
            }
            else if (!string.Equals(old.Type, newState.Fields[to].Type, StringComparison.Ordinal))
                refusals.Add(new(ActorStateMigrationRefusalKind.Retyped, old.Name, old.Type, newState.Fields[to].Type));
        }
        foreach (var field in newState.Fields)
            if (oldState.IndexOf(field.Name) < 0 && !initializable.Contains(field.Name))
                refusals.Add(new(ActorStateMigrationRefusalKind.Unsourced, field.Name));
        return refusals;
    }

    /// <summary>
    /// Common admission for adopt and migrate, under <c>_gate</c>. Order is
    /// fixed so every backend reports the same first failure.
    /// </summary>
    private AttoActorStateUpgradeStatus CheckActorStateUpgradeAdmission(
        IsolateHandle handle, ActorTicket actor, string oldDescriptor,
        out AttoStateDescriptor? oldState)
    {
        oldState = null;
        var tenant = Check(handle);
        if (actor is null || !ReferenceEquals(actor.Isolate, tenant.Handle) ||
            !tenant.Actors.TryGetValue(actor.Id, out var current) ||
            !ReferenceEquals(current, actor) || tenant.Phase != Phase.Running ||
            actor.StateKinds is null || actor.StateBlock is null)
            return AttoActorStateUpgradeStatus.Retired;
        if (actor.ActiveTurn is not null || actor.LiveTurns.Count != 0 ||
            actor.PumpOwner is not null)
            return AttoActorStateUpgradeStatus.Busy;
        oldState = ParseAttoStateDescriptor(oldDescriptor);
        if (oldState is null) return AttoActorStateUpgradeStatus.Shape;
        if (actor.StateLayoutIdentity is { } identity &&
            !identity.StartsWith(oldState.ActorType + "|", StringComparison.Ordinal))
            return AttoActorStateUpgradeStatus.Identity;
        var kinds = actor.StateKinds;
        if (kinds.Length != oldState.Fields.Length) return AttoActorStateUpgradeStatus.Shape;
        for (var i = 0; i < kinds.Length; ++i)
            if (AttoStateKindOf(oldState.Fields[i].Type) != kinds[i])
                return AttoActorStateUpgradeStatus.Shape;
        return AttoActorStateUpgradeStatus.Ok;
    }

    /// <summary>
    /// Same schema: keep the installed block and its values. Only byte-equal
    /// descriptors adopt; any difference must go through migration.
    /// </summary>
    public AttoActorStateUpgradeStatus AdoptActorStateV1(
        IsolateHandle handle, ActorTicket actor, string oldDescriptor, string newDescriptor)
    {
        lock (_gate) {
            var status = CheckActorStateUpgradeAdmission(handle, actor, oldDescriptor, out var oldState);
            if (status != AttoActorStateUpgradeStatus.Ok) return status;
            var newState = ParseAttoStateDescriptor(newDescriptor);
            if (newState is null) return AttoActorStateUpgradeStatus.Shape;
            if (!string.Equals(oldState!.ActorType, newState.ActorType, StringComparison.Ordinal))
                return AttoActorStateUpgradeStatus.Identity;
            return string.Equals(oldDescriptor, newDescriptor, StringComparison.Ordinal)
                ? AttoActorStateUpgradeStatus.Ok
                : AttoActorStateUpgradeStatus.Shape;
        }
    }

    /// <summary>
    /// Bytes the migration holds at its peak: the new block while the old one
    /// is still live. Zero for invalid counts.
    /// </summary>
    public static long ActorStateMigrateStagedBytesV1(int oldFieldCount, int newFieldCount)
        => oldFieldCount is < 1 or > 16 || newFieldCount is < 1 or > 16
            ? 0
            : (long)(oldFieldCount + newFieldCount) * AttoActorStateHeap.WordBytes;

    /// <summary>
    /// Schema change: build the new layout in a fresh block, then scrub and
    /// release the old one. <paramref name="newFields"/> gives each new
    /// field's kind and initializer value; a field absent from the old schema
    /// is initialized only if named in <paramref name="initializable"/>, and
    /// an old field absent from the new schema is dropped only if named in
    /// <paramref name="explicitDrops"/>. Over <paramref name="budgetBytes"/>,
    /// or when the heap cannot stage the block, nothing is allocated or
    /// changed and the result is NoMemory.
    /// </summary>
    public AttoActorStateUpgradeStatus MigrateActorStateV1(
        IsolateHandle handle, ActorTicket actor, string oldDescriptor, string newDescriptor,
        ReadOnlySpan<ActorStateField> newFields, IReadOnlySet<string> initializable,
        IReadOnlySet<string> explicitDrops, long budgetBytes = long.MaxValue)
    {
        ArgumentNullException.ThrowIfNull(initializable);
        ArgumentNullException.ThrowIfNull(explicitDrops);
        lock (_gate) {
            var status = CheckActorStateUpgradeAdmission(handle, actor, oldDescriptor, out var oldState);
            if (status != AttoActorStateUpgradeStatus.Ok) return status;
            var newState = ParseAttoStateDescriptor(newDescriptor);
            if (newState is null) return AttoActorStateUpgradeStatus.Shape;
            if (!string.Equals(oldState!.ActorType, newState.ActorType, StringComparison.Ordinal))
                return AttoActorStateUpgradeStatus.Identity;
            if (newFields.Length != newState.Fields.Length || newFields.Length is < 1 or > 16)
                return AttoActorStateUpgradeStatus.Shape;

            // Plan: for each new field, the old index it carries from, or -1.
            var carryFrom = new int[newFields.Length];
            var kinds = new ActorStateScalarKind[newFields.Length];
            for (var i = 0; i < newFields.Length; ++i) {
                var field = newState.Fields[i];
                var kind = AttoStateKindOf(field.Type);
                if (kind is null || newFields[i].Kind != kind ||
                    (kind == ActorStateScalarKind.Int64 && newFields[i].BooleanDefault) ||
                    (kind == ActorStateScalarKind.Boolean && newFields[i].Int64Default != 0))
                    return AttoActorStateUpgradeStatus.Shape;
                kinds[i] = kind.Value;
                carryFrom[i] = oldState.IndexOf(field.Name);
            }
            if (MigrationRefusals(oldState, newState, initializable, explicitDrops).Count != 0)
                return AttoActorStateUpgradeStatus.Shape;
            foreach (var name in explicitDrops)
                if (oldState.IndexOf(name) < 0 || newState.IndexOf(name) >= 0)
                    return AttoActorStateUpgradeStatus.Shape; // not a removed field

            if (ActorStateMigrateStagedBytesV1(oldState.Fields.Length, newFields.Length) > budgetBytes)
                return AttoActorStateUpgradeStatus.NoMemory;

            var oldBlock = actor.StateBlock!;
            AttoActorStateHeap.Block block;
            try { block = actor.Heap.Allocate(newFields.Length); }
            catch (InvalidOperationException) {
                // Defensive: both blocks always fit the actor's one page today,
                // but a refusal must still change nothing.
                return AttoActorStateUpgradeStatus.NoMemory;
            }
            for (var i = 0; i < newFields.Length; ++i)
                actor.Heap.Store(block, i, carryFrom[i] >= 0
                    ? actor.Heap.Load(oldBlock, carryFrom[i])
                    : ActorStateDefaultWord(newFields[i]));
            // Scalar drops have no destructor; release scrubs the words and
            // kills the old block's capability.
            actor.Heap.Release(oldBlock);
            actor.StateBlock = block;
            actor.StateKinds = kinds;
            if (actor.StateLayoutIdentity is not null)
                actor.StateLayoutIdentity = BuildActorStateLayoutIdentity(newState.ActorType, newFields);
            return AttoActorStateUpgradeStatus.Ok;
        }
    }

    /// <summary>Test seam: the current state block, to prove stale-handle fencing.</summary>
    internal AttoActorStateHeap.Block? ActorStateBlockForTest(ActorTicket actor)
    {
        lock (_gate) return actor.StateBlock;
    }

    /// <summary>Test seam: read through an arbitrary (possibly stale) handle.</summary>
    internal bool TryReadActorStateBlockForTest(ActorTicket actor, AttoActorStateHeap.Block block)
    {
        lock (_gate) {
            try {
                _ = actor.Heap.Load(block, 0);
                return true;
            }
            catch (InvalidOperationException) { return false; }
        }
    }
}
