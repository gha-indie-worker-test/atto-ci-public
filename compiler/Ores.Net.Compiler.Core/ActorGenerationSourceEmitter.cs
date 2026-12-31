using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;

namespace Ores.Net.Compiler;

/// <summary>
/// Build-time C# for one version of a source actor, for in-place hot upgrade
/// between versions linked into the same program (atto-spec ch. 24, sealed
/// mode: only prelinked choices). Nothing is compiled or loaded at run time,
/// so the output works under NativeAOT and with the JIT disabled.
///
/// <para>It takes the same checked IR as <see cref="ActorIncrementSourceEmitter"/>
/// in its zero-argument form. Hosted dispatch carries no payload yet, so typed
/// mail is refused.</para>
/// </summary>
public static class ActorGenerationSourceEmitter
{
    /// <param name="method">The verified actor method.</param>
    /// <param name="label">
    /// Names this version's class, <c>Actor</c>_<c>label</c>, so several versions
    /// can be linked together. It is not part of the version's identity.
    /// </param>
    /// <param name="upgradeFrom">
    /// The version a live actor may be running. If its state cannot become this
    /// version's, nothing is emitted and the FormatException gives every reason.
    /// </param>
    public static string EmitCSharp(VerifiedActorIncrement method, string label,
        VerifiedActorIncrement? upgradeFrom = null)
    {
        ArgumentNullException.ThrowIfNull(method);
        if (upgradeFrom is not null && ActorUpgradeCheckV1.Refusals(upgradeFrom, method) is { Count: > 0 } refusals)
            throw new FormatException(string.Join('\n', refusals));
        if (!IsLabel(label))
            throw new ArgumentException("version label must be 1..32 ASCII letters, digits or '_'", nameof(label));
        if (method.ScalarMailParameter is not null)
            throw new NotSupportedException("typed actor mail has no hosted dispatch payload yet");
        var schema = method.Schema;
        if (method.Delta != 1 || method.FieldIndex < 0 || method.FieldIndex >= schema.Fields.Count ||
            schema.Fields[method.FieldIndex].Name != method.FieldName ||
            schema.Fields[method.FieldIndex].Kind != ActorStateFieldKind.Int64)
            throw new InvalidOperationException("Unverified actor increment IR");
        var layout = ActorStateLayoutPlan.FromSchema(schema).LayoutIdentity;

        var state = ActorUpgradeCheckV1.StateDescriptor(schema);
        var fields = new StringBuilder();
        foreach (var field in schema.Fields)
        {
            var isInt = field.Kind == ActorStateFieldKind.Int64;
            fields.Append("            new(OresVmHost.ActorStateScalarKind.");
            if (isInt)
                fields.Append("Int64, Int64Default: ").Append(field.Int64Default == long.MinValue
                    ? "long.MinValue" : Invariant(field.Int64Default) + "L");
            else
                fields.Append("Boolean, BooleanDefault: ").Append(field.BooleanDefault ? "true" : "false");
            fields.Append("),\n");
        }
        var protocol = $"atto.actor.protocol.v1|{schema.ActorName}|on_message()->int";
        var control = $"atto.actor.control.v1|parent=runtime-root|child={schema.ActorName}"
            + "|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation";
        var defaults = string.Join(',', schema.Fields.Select(f => f.Kind == ActorStateFieldKind.Int64
            ? Invariant(f.Int64Default) : f.BooleanDefault ? "true" : "false"));
        // Everything that decides behaviour, so equal ids mean equal versions.
        var imageId = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n',
            "atto.net.actor.generation.v1", state, layout, protocol, control, defaults,
            $"add:{Invariant(method.FieldIndex)}:{Invariant(method.Delta)}"))));
        var names = string.Join(", ", schema.Fields.Select(f => '"' + f.Name + '"'));

        return $$"""
            // Generated from verified isolated actor IR; no runtime code generation.
            using Ores.Net.Runtime;
            using Ores.Net.Runtime.Deploy;
            namespace Atto.Generated;
            public static class {{schema.ActorName}}_{{label}}
            {
                public static readonly ActorCodeGenerationV1 Generation = new(
                    ImageId: "{{imageId}}",
                    StateDescriptor: "{{state}}",
                    LayoutIdentity: "{{layout}}",
                    ProtocolCanonical: "{{protocol}}",
                    ControlCanonical: "{{control}}",
                    Dispatch: Dispatch,
                    Fields: new OresVmHost.ActorStateField[]
                    {
            {{fields.ToString().TrimEnd('\n')}}
                    },
                    ConstantInitialized: new System.Collections.Generic.HashSet<string> { {{names}} });
                private static long Dispatch(OresVmHost.ActorDispatchScope scope)
                {
                    return scope.AddInt64({{Invariant(method.FieldIndex)}}, {{Invariant(method.Delta)}}L);
                }
            }

            """.Replace("\r\n", "\n", StringComparison.Ordinal);
    }

    private static bool IsLabel(string label) => label is { Length: >= 1 and <= 32 } &&
        label.All(c => char.IsAsciiLetterOrDigit(c) || c == '_');

    private static string Invariant(long value) => value.ToString(CultureInfo.InvariantCulture);
}
