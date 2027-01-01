using System.Text;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

namespace Ores.Net.Runtime.Deploy;

/// <summary>Fills <paramref name="to"/> from <paramref name="from"/>; throws ArithmeticException if it cannot.</summary>
public delegate void ActorStateBlockFunctionV1(ReadOnlySpan<long> from, Span<long> to);

/// <summary>
/// One compiled <c>upgrade from</c> or <c>downgrade to</c> block: the int
/// fields it reads, the int fields it builds, and the code, whose spans follow
/// the order of the two lists.
/// </summary>
public sealed record ActorStateBlockV1(
    IReadOnlyList<string> From, IReadOnlyList<string> To, ActorStateBlockFunctionV1 Compute);

/// <summary>
/// One generated code generation of a source actor: the identities a hot
/// upgrade compares, the layout its generated method expects, and the method
/// itself. Canonical strings are byte-identical to LLVM's
/// AttoActorCodeImageV1.hpp (state_schema_canonical, protocol_canonical,
/// supervisor_protocol_canonical), so FNV-1a-64 ids agree across backends.
/// </summary>
/// <param name="ImageId">Identity of the generated code image (e.g. its SHA-256).</param>
/// <param name="StateDescriptor"><c>atto.actor.state.v1|T|i:name:type:mut|let|</c>.</param>
/// <param name="LayoutIdentity">The host layout identity the method dispatches against.</param>
/// <param name="ProtocolCanonical"><c>atto.actor.protocol.v1|T|on_message(P)-&gt;R</c>.</param>
/// <param name="ControlCanonical">The CONTROL contract with the actor's supervisor.</param>
/// <param name="Dispatch">The generated receive for one admitted message.</param>
/// <param name="Fields">This generation's state fields, defaults = constant initializers.</param>
/// <param name="ConstantInitialized">New-field names whose initializer is a compile-time constant.</param>
/// <param name="UpgradesFrom">This version's <c>upgrade from</c> blocks.</param>
/// <param name="DowngradesTo">This version's <c>downgrade to</c> blocks.</param>
public sealed record ActorCodeGenerationV1(
    string ImageId,
    string StateDescriptor,
    string LayoutIdentity,
    string ProtocolCanonical,
    string ControlCanonical,
    Func<OresVmHost.ActorDispatchScope, long> Dispatch,
    OresVmHost.ActorStateField[] Fields,
    IReadOnlySet<string> ConstantInitialized,
    IReadOnlyList<ActorStateBlockV1>? UpgradesFrom = null,
    IReadOnlyList<ActorStateBlockV1>? DowngradesTo = null) : IAttoDurableCodeV1
{
    /// <summary>LLVM-equal state_schema_id.</summary>
    public ulong StateSchemaId => ActorCodeRouteV1.Fnv1a64(StateDescriptor);
    /// <summary>LLVM-equal protocol_id.</summary>
    public ulong ProtocolId => ActorCodeRouteV1.Fnv1a64(ProtocolCanonical);
    /// <summary>LLVM-equal CONTROL contract id.</summary>
    public ulong ControlId => ActorCodeRouteV1.Fnv1a64(ControlCanonical);

    AttoDurableCodeV1 IAttoDurableCodeV1.DurableCode(string actorType) => new AttoDurableIntCodeV1(this, actorType);
}

/// <summary>Result of one upgrade request; <see cref="Retired"/> is set only on Ok.</summary>
public sealed record ActorCodeUpgradeResultV1(
    Status Status, string Detail, ActorCodeGenerationV1? Retired);

/// <summary>
/// Code route for one hosted source actor (atto-spec ch. 27 sections 3.3-3.4,
/// CBC21): the generation every dispatch runs, and the in-place switch to a
/// new one. The actor keeps its ticket, address, mailbox and supervisor.
///
/// <para>Dispatch and upgrade are serialized by the route, so an upgrade runs
/// only between two dispatches, never inside a turn. The host's own admission
/// still answers Busy for a live turn, loan or pump segment begun elsewhere;
/// retry after the drain. On a switch the state half is the heap session's
/// AdoptActorStateV1 (same descriptor) or MigrateActorStateV1 (carry, constant
/// initializers only, no implicit drop, no retype). A written block that names
/// exactly the other version's fields replaces that rule: the target's
/// <c>upgrade from</c>, or else the running version's <c>downgrade to</c>.</para>
///
/// <para>Refused before any state is touched: a changed DATA protocol or
/// CONTROL contract (<see cref="Status.Identity"/>, the image is not a
/// compatible version of this actor) and a candidate whose layout identity
/// does not describe its own fields.</para>
///
/// <para>The retired generation is returned to the caller, which releases its
/// code lease. A generation loaded by <see cref="ActorImageV1"/> is unloaded
/// once nothing refers to it; one linked into the program stays.</para>
/// </summary>
public sealed class ActorCodeRouteV1
{
    private readonly OresVmHost.ActorScheduler _scheduler;
    private readonly OresVmHost _host;
    private readonly OresVmHost.IsolateHandle _isolate;
    private readonly OresVmHost.ActorTicket _actor;
    private readonly object _route = new();
    private ActorCodeGenerationV1 _current;

    public ActorCodeRouteV1(OresVmHost host, OresVmHost.ActorScheduler scheduler,
        OresVmHost.IsolateHandle isolate, OresVmHost.ActorTicket actor,
        ActorCodeGenerationV1 initial)
    {
        _host = host ?? throw new ArgumentNullException(nameof(host));
        _scheduler = scheduler ?? throw new ArgumentNullException(nameof(scheduler));
        _isolate = isolate;
        _actor = actor;
        _current = initial ?? throw new ArgumentNullException(nameof(initial));
    }

    /// <summary>The generation the next dispatch runs.</summary>
    public ActorCodeGenerationV1 Current { get { lock (_route) return _current; } }

    /// <summary>Dispatch the next queued message on the current generation.</summary>
    public long DispatchNext()
    {
        lock (_route)
            return _scheduler.DispatchNext(_isolate, _actor, _current.LayoutIdentity, _current.Dispatch);
    }

    /// <summary>
    /// Switch this actor to <paramref name="candidate"/> at the boundary between
    /// two dispatches. Nothing changes unless the result is Ok.
    /// </summary>
    public ActorCodeUpgradeResultV1 Upgrade(ActorCodeGenerationV1 candidate,
        long budgetBytes = long.MaxValue)
    {
        ArgumentNullException.ThrowIfNull(candidate);
        lock (_route) {
            var current = _current;
            if (ReferenceEquals(candidate, current) ||
                string.Equals(candidate.ImageId, current.ImageId, StringComparison.Ordinal))
                return Refuse(Status.Identity, "candidate is the installed image");
            if (!string.Equals(candidate.ProtocolCanonical, current.ProtocolCanonical, StringComparison.Ordinal))
                return Refuse(Status.Identity, "DATA protocol changed");
            if (!string.Equals(candidate.ControlCanonical, current.ControlCanonical, StringComparison.Ordinal))
                return Refuse(Status.Identity, "CONTROL contract changed");
            var expectedLayout = LayoutIdentityOf(candidate.StateDescriptor, candidate.Fields);
            if (expectedLayout is null ||
                !string.Equals(expectedLayout, candidate.LayoutIdentity, StringComparison.Ordinal))
                return Refuse(Status.Shape, "candidate layout identity does not describe its fields");

            bool sameSchema = string.Equals(candidate.StateDescriptor, current.StateDescriptor,
                StringComparison.Ordinal);
            var status = sameSchema
                ? _host.AdoptActorStateV1(_isolate, _actor, current.StateDescriptor, candidate.StateDescriptor)
                : ConvertState(_host, _isolate, _actor, current.StateDescriptor, current.DowngradesTo, candidate, budgetBytes);
            if (status != Status.Ok)
                return Refuse(status, sameSchema ? "adopt refused"
                    : status == Status.Declined ? "migration block failed" : "migration refused");
            _current = candidate;
            return new ActorCodeUpgradeResultV1(Status.Ok, sameSchema ? "adopted" : "migrated", current);
        }
    }

    /// <summary>Turn the actor's state, which another version left, into that of <paramref name="to"/>.</summary>
    /// <param name="fromDowngrades">The other version's <c>downgrade to</c> blocks, if they are known.</param>
    internal static Status ConvertState(OresVmHost host, OresVmHost.IsolateHandle isolate, OresVmHost.ActorTicket actor,
        string fromDescriptor, IReadOnlyList<ActorStateBlockV1>? fromDowngrades, ActorCodeGenerationV1 to,
        long budgetBytes = long.MaxValue) =>
        BlockBetween(fromDescriptor, fromDowngrades, to) is { } block
            ? host.MigrateActorStateWithBlockV1(isolate, actor, fromDescriptor, to.StateDescriptor, to.Fields, block, budgetBytes)
            : host.MigrateActorStateV1(isolate, actor, fromDescriptor, to.StateDescriptor, to.Fields, to.ConstantInitialized,
                new HashSet<string>(), budgetBytes);

    /// <summary>The block written for this switch, if either version has one.</summary>
    internal static ActorStateBlockV1? BlockBetween(ActorCodeGenerationV1 from, ActorCodeGenerationV1 to) =>
        BlockBetween(from.StateDescriptor, from.DowngradesTo, to);

    internal static ActorStateBlockV1? BlockBetween(
        string fromDescriptor, IReadOnlyList<ActorStateBlockV1>? fromDowngrades, ActorCodeGenerationV1 to) =>
        to.UpgradesFrom?.FirstOrDefault(block => OresVmHost.ActorStateHasExactlyV1(fromDescriptor, block.From))
        ?? fromDowngrades?.FirstOrDefault(block => OresVmHost.ActorStateHasExactlyV1(to.StateDescriptor, block.To));

    private static ActorCodeUpgradeResultV1 Refuse(Status status, string detail)
        => new(status, detail, null);

    /// <summary>
    /// The host layout identity a generation's fields produce:
    /// <c>Type|N:kinds</c>, with I for int and B for bool.
    /// </summary>
    public static string? LayoutIdentityOf(string stateDescriptor, OresVmHost.ActorStateField[] fields)
    {
        const string prefix = "atto.actor.state.v1|";
        if (stateDescriptor is null || fields is null || !stateDescriptor.StartsWith(prefix, StringComparison.Ordinal))
            return null;
        var rest = stateDescriptor[prefix.Length..];
        var bar = rest.IndexOf('|');
        if (bar <= 0) return null;
        var kinds = new StringBuilder();
        foreach (var field in fields) {
            kinds.Append(field.Kind switch {
                OresVmHost.ActorStateScalarKind.Int64 => 'I',
                OresVmHost.ActorStateScalarKind.Boolean => 'B',
                _ => '?'
            });
        }
        return $"{rest[..bar]}|{fields.Length}:{kinds}";
    }

    /// <summary>FNV-1a-64 (offset 0xcbf29ce484222325, prime 0x100000001b3) over UTF-8.</summary>
    public static ulong Fnv1a64(string canonical)
    {
        ArgumentNullException.ThrowIfNull(canonical);
        ulong hash = 0xcbf29ce484222325UL;
        foreach (var b in Encoding.UTF8.GetBytes(canonical)) {
            hash ^= b;
            hash *= 0x100000001b3UL;
        }
        return hash;
    }
}
