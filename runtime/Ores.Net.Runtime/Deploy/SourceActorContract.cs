// Shared by the compiler, which checks an upgrade before it is shipped, and by
// the host in Ores.Net.Runtime.Http, which checks it again on the live actor.
namespace Ores.Net.Runtime.Http;

/// <summary>A state field: its name, its type with the full definition of an
/// enum, and whether an upgraded actor may start it from its literal.</summary>
public sealed record SourceActorField(string Name, string Type, bool Starts = false)
{
    /// <summary>A <c>val</c> field. An upgrade does not compare this, but the identity of saved state has it.</summary>
    public bool Fixed { get; init; }
}

/// <summary>What an upgrade compares of one version of a general actor.</summary>
/// <param name="Initial">The types of the <c>init</c> parameters.</param>
/// <param name="Messages">The definition of each message type, or null if a
/// message of this actor cannot leave its program.</param>
/// <param name="UpgradesFrom">The fields each <c>upgrade from</c> header lists.</param>
/// <param name="DowngradesTo">The fields each <c>downgrade to</c> header lists.</param>
public sealed record SourceActorContract(string Name, ActorKind Kind, bool Serial, IReadOnlyList<string> Initial,
    IReadOnlyList<string>? Messages, IReadOnlyList<SourceActorField> Fields,
    IReadOnlyList<IReadOnlyList<SourceActorField>> UpgradesFrom, IReadOnlyList<IReadOnlyList<SourceActorField>> DowngradesTo)
{
    /// <summary>What an HTTP actor has for <see cref="Messages"/>: a unary one returns its answer, another claims the exchange.</summary>
    public static IReadOnlyList<string> Requests(bool unary) => [unary ? "HttpRequest" : "HttpExchange"];
    private string Work => Messages is ["HttpRequest" or "HttpExchange"] ? Messages[0] : "";

    /// <summary>Every reason why a live actor of this version cannot become
    /// <paramref name="next"/>. Empty means that it can.</summary>
    public IReadOnlyList<string> RefusalsTo(SourceActorContract next)
    {
        ArgumentNullException.ThrowIfNull(next);
        var reasons = new List<string>();
        void Refuse(string code, string why) => reasons.Add($"{code}: actor {Name}: {why}");
        if (next.Name != Name) Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "the other version is of actor " + next.Name);
        if (next.Kind != Kind || next.Serial != Serial)
            Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "the actor kind changed");
        if (Messages is null || next.Messages is null)
            Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "it receives a message type that cannot be compared");
        if (next.Work != Work) Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "it handles requests in another way");
        // A restart uses the first arguments again.
        if (!Initial.SequenceEqual(next.Initial)) Refuse("E_UPGRADE_SEAM_INCOMPATIBLE", "the init parameters changed");
        if (reasons.Count != 0 || BlockTo(next) is not null) return reasons;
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

    /// <summary>The block that makes the state of <paramref name="next"/>, or null
    /// if none is used. The order is that of atto-spec chapter 27: the new
    /// version's block, then the old version's way back. Neither is used when
    /// the fields are the same.</summary>
    public (bool Upgrade, int Index)? BlockTo(SourceActorContract next)
    {
        ArgumentNullException.ThrowIfNull(next);
        if (SameFields(Fields, next.Fields)) return null;
        for (int at = 0; at < next.UpgradesFrom.Count; ++at) if (SameFields(next.UpgradesFrom[at], Fields)) return (true, at);
        for (int at = 0; at < DowngradesTo.Count; ++at) if (SameFields(DowngradesTo[at], next.Fields)) return (false, at);
        return null;
    }

    /// <summary>The messages, by type or enum variant, that this version reads
    /// and <paramref name="next"/> does not. A live upgrade lets the old code
    /// finish them and refuses them from then on.</summary>
    public IReadOnlyList<string> MessagesLostBy(SourceActorContract next)
    {
        ArgumentNullException.ThrowIfNull(next);
        var lost = new List<string>();
        foreach (string definition in Messages ?? [])
        {
            if (next.Messages is null || next.Messages.Contains(definition)) continue;
            if (SourceEnumVariants.Of(definition) is not { } sent) { lost.Add(NameOf(definition)); continue; }
            var kept = next.Messages.Select(SourceEnumVariants.Of).OfType<SourceEnumVariants>()
                .Where(known => known.Name == sent.Name).SelectMany(known => known.Texts).ToHashSet(StringComparer.Ordinal);
            lost.AddRange(sent.Texts.Where(text => !kept.Contains(text)).Select(text => NameOf(definition) + "." + text[..text.IndexOf('(')]));
        }
        return lost;
    }

    private static string NameOf(string definition)
    {
        int end = definition.IndexOf('{');
        string name = end < 0 ? definition : definition[..end];
        return name[(name.IndexOf(' ') + 1)..];
    }

    private static bool SameFields(IReadOnlyList<SourceActorField> first, IReadOnlyList<SourceActorField> second) =>
        first.Count == second.Count && first.All(field =>
            second.Any(other => other.Name == field.Name && other.Type == field.Type));
}

/// <summary>The variants of an enum message, each with the full definition of
/// its payload. Two programs share the variants that are written alike,
/// wherever they stand.</summary>
public sealed class SourceEnumVariants
{
    public string Name { get; }
    public IReadOnlyList<string> Texts { get; }

    /// <summary>Null unless the definition is of an enum.</summary>
    public static SourceEnumVariants? Of(string definition) =>
        definition.StartsWith("enum ", StringComparison.Ordinal) ? new(definition) : null;

    private SourceEnumVariants(string definition)
    {
        int open = definition.IndexOf('{');
        Name = definition[..open];
        var texts = new List<string>();
        int start = open + 1, depth = 0;
        for (int at = start; at < definition.Length - 1; ++at)
            switch (definition[at])
            {
                case '{' or '(' or '<': ++depth; break;
                case '}' or ')' or '>': --depth; break;
                case ';' when depth == 0:
                    texts.Add(definition[start..at]);
                    start = at + 1;
                    break;
            }
        Texts = texts;
    }
}
