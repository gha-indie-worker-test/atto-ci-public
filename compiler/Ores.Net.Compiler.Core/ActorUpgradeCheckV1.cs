using System.Globalization;
using System.Text;
using Ores.Net.Runtime;
using Refusal = Ores.Net.Runtime.OresVmHost.ActorStateMigrationRefusalKind;

namespace Ores.Net.Compiler;

/// <summary>
/// Build-time answer to "can a live actor of the older version become this
/// one?" (atto-cbc21 HU02). It applies the runtime's own field rule,
/// <see cref="OresVmHost.ActorStateMigrationRefusalsV1"/>. The rest of what the
/// runtime refuses cannot reach it from source: the schema has only int and
/// bool fields, and <see cref="ActorGenerationSourceEmitter"/> refuses a layout
/// outside 1..16 fields. The runtime still checks every upgrade.
///
/// <para>HU03, a new field with nothing to start from, cannot be written in
/// this profile: its state grammar requires a literal default for every field,
/// so the parser refuses the source before any comparison. The scalar profile
/// (<see cref="VerifiedScalarActor"/>) can write it, and can write migration
/// blocks, which replace the field rule when they name exactly the older
/// version's fields.</para>
/// </summary>
public static class ActorUpgradeCheckV1
{
    /// <summary>
    /// The canonical state descriptor every backend hashes into its schema id.
    /// State block fields are assignable, so every one is <c>mut</c>.
    /// </summary>
    public static string StateDescriptor(ActorStateSchemaMetadata schema)
    {
        ArgumentNullException.ThrowIfNull(schema);
        var text = new StringBuilder("atto.actor.state.v1|").Append(schema.ActorName).Append('|');
        foreach (var field in schema.Fields)
            text.Append(field.Index.ToString(CultureInfo.InvariantCulture)).Append(':').Append(field.Name)
                .Append(field.Kind == ActorStateFieldKind.Int64 ? ":int:mut|" : ":bool:mut|");
        return text.ToString();
    }

    /// <summary>The same descriptor for the scalar profile, where a <c>val</c> field is <c>let</c>.</summary>
    public static string StateDescriptor(VerifiedScalarActor actor)
    {
        ArgumentNullException.ThrowIfNull(actor);
        return $"atto.actor.state.v1|{actor.ActorName}|" + string.Concat(actor.Fields.Select((field, i) =>
            $"{i.ToString(CultureInfo.InvariantCulture)}:{field.Name}:int:{(field.Mutable ? "mut" : "let")}|"));
    }

    /// <summary>As below, for the scalar profile. A block written for this pair of versions settles it.</summary>
    public static IReadOnlyList<string> Refusals(VerifiedScalarActor older, VerifiedScalarActor newer)
    {
        ArgumentNullException.ThrowIfNull(older);
        ArgumentNullException.ThrowIfNull(newer);
        var name = older.ActorName;
        if (newer.ActorName != name)
            return [$"E_UPGRADE_ACTOR_REMOVED: actor {name}: not defined by this version"];
        if (newer.Blocks.Any(block => !block.Reverse && block.Names(older)) ||
            older.Blocks.Any(block => block.Reverse && block.Names(newer)))
            return [];
        var missing = newer.Blocks.All(block => block.Reverse)
            ? ", which needs an explicit migrator"
            : ", and no 'upgrade from' block names exactly the previous fields";
        var refusals = OresVmHost.ActorStateMigrationRefusalsV1(
            StateDescriptor(older), StateDescriptor(newer), newer.Literals)
            ?? throw new InvalidOperationException("compiler produced a state descriptor the runtime cannot read");
        return refusals.Select(r => r.Kind switch
        {
            Refusal.Removed => $"E_UPGRADE_MIGRATE_MISSING: actor {name}: field '{r.Field}' was removed or renamed{missing}",
            Refusal.Unsourced when newer.Fields.Any(field => field.Name == r.Field && field.Literal is not null) =>
                $"E_UPGRADE_FIELD_UNSOURCED: actor {name}: new field '{r.Field}' is set by on_start, which an upgrade does not run",
            Refusal.Unsourced => $"E_UPGRADE_FIELD_UNSOURCED: actor {name}: new field '{r.Field}' has no literal initializer to start from",
            _ => throw new InvalidOperationException("unknown migration refusal"),
        }).ToList();
    }

    /// <summary>
    /// Every reason the upgrade is refused; empty when it is accepted. The
    /// supervisor contract follows from the actor name in this profile.
    /// </summary>
    public static IReadOnlyList<string> Refusals(VerifiedActorIncrement older, VerifiedActorIncrement newer)
    {
        ArgumentNullException.ThrowIfNull(older);
        ArgumentNullException.ThrowIfNull(newer);
        var name = older.Schema.ActorName;
        if (newer.Schema.ActorName != name)
            return [$"E_UPGRADE_ACTOR_REMOVED: actor {name}: not defined by this version"];
        var reasons = new List<string>();
        if (older.ScalarMailParameter is null != newer.ScalarMailParameter is null)
            reasons.Add($"E_UPGRADE_SEAM_INCOMPATIBLE: actor {name}: message protocol changed");
        var refusals = OresVmHost.ActorStateMigrationRefusalsV1(
            StateDescriptor(older.Schema), StateDescriptor(newer.Schema),
            newer.Schema.Fields.Select(f => f.Name).ToHashSet(StringComparer.Ordinal))
            ?? throw new InvalidOperationException("compiler produced a state descriptor the runtime cannot read");
        reasons.AddRange(refusals.Select(r => r.Kind switch
        {
            Refusal.Removed => $"E_UPGRADE_MIGRATE_MISSING: actor {name}: field '{r.Field}' was removed or renamed, which needs an explicit migrator",
            Refusal.Retyped => $"E_UPGRADE_MIGRATE_MISSING: actor {name}: field '{r.Field}' changed type from {r.OldType} to {r.NewType}, which needs an explicit migrator",
            Refusal.Unsourced => $"E_UPGRADE_FIELD_UNSOURCED: actor {name}: new field '{r.Field}' has no literal initializer to start from",
            _ => throw new InvalidOperationException("unknown migration refusal"),
        }));
        return reasons;
    }
}
