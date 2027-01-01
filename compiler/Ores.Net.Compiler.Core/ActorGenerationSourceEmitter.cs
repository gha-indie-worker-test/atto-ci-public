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
/// mail is refused. An actor of the scalar profile
/// (<see cref="VerifiedScalarActor"/>) takes int mail, and carries its
/// migration blocks as compiled code.</para>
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
        if (!IsLabel(label))
            throw new ArgumentException("version label must be 1..32 ASCII letters, digits or '_'", nameof(label));
        var plan = Plan(method, upgradeFrom);
        var schema = method.Schema;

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
        // Everything that decides behaviour, so equal ids mean equal versions.
        var imageId = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n',
            "atto.net.actor.generation.v1", plan.State, plan.Layout, plan.Protocol, plan.Control, plan.Defaults,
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
                    StateDescriptor: "{{plan.State}}",
                    LayoutIdentity: "{{plan.Layout}}",
                    ProtocolCanonical: "{{plan.Protocol}}",
                    ControlCanonical: "{{plan.Control}}",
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

    /// <summary>As above, for an actor of the scalar profile.</summary>
    public static string EmitCSharp(VerifiedScalarActor actor, string label, VerifiedScalarActor? upgradeFrom = null)
    {
        ArgumentNullException.ThrowIfNull(actor);
        if (!IsLabel(label))
            throw new ArgumentException("version label must be 1..32 ASCII letters, digits or '_'", nameof(label));
        var (state, layout, protocol, control, _) = Plan(actor, upgradeFrom);
        var name = actor.ActorName;
        var count = actor.Fields.Count;
        static string Names(IEnumerable<string> names) => string.Join(", ", names.Select(n => '"' + n + '"'));

        // Locals hold the state until the reply exists, so a turn that fails stores nothing.
        var code = new StringBuilder("    private static long Dispatch(OresVmHost.ActorDispatchScope scope)\n    {\n")
            .Append("        long mail = scope.Mail;\n");
        for (var i = 0; i < count; i++) code.Append($"        long f{Invariant(i)} = scope.ReadInt64({Invariant(i)});\n");
        foreach (var (field, value) in actor.Receive) code.Append($"        f{Invariant(field)} = {value.Emit()};\n");
        code.Append($"        long reply = {actor.Reply!.Emit()};\n");
        foreach (var field in actor.Receive.Select(write => write.Field).Distinct().Order())
            code.Append($"        scope.WriteInt64({Invariant(field)}, f{Invariant(field)});\n");
        code.Append("        return reply;\n    }\n");

        IReadOnlyList<string> own = actor.Fields.Select(field => field.Name).ToArray();
        string Blocks(bool reverse)
        {
            var list = new StringBuilder();
            foreach (var (block, index) in actor.Blocks.Select((block, i) => (block, i)).Where(b => b.block.Reverse == reverse))
            {
                var (from, to) = reverse ? (own, block.Header) : (block.Header, own);
                list.Append($"            new(new[] {{ {Names(from)} }}, new[] {{ {Names(to)} }}, Migrate{Invariant(index)}),\n");
                code.Append($"    private static void Migrate{Invariant(index)}(System.ReadOnlySpan<long> from, System.Span<long> to)\n    {{\n");
                for (var i = 0; i < from.Count; i++) code.Append($"        long f{Invariant(i)} = from[{Invariant(i)}];\n");
                for (var i = 0; i < to.Count; i++) code.Append($"        to[{Invariant(i)}] = {block.Values[i].Emit()};\n");
                code.Append("    }\n");
            }
            return list.Length == 0 ? "null" : "new ActorStateBlockV1[]\n        {\n" + list + "        }";
        }
        var upgrades = Blocks(reverse: false);
        var downgrades = Blocks(reverse: true);
        var literals = actor.Fields.Where(field => actor.Literals.Contains(field.Name)).ToArray();
        // Everything that decides behaviour, so equal ids mean equal versions.
        var imageId = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n',
            "atto.net.actor.scalar.v1", state, layout, protocol, control, string.Join(',', actor.Initial.Select(Invariant)),
            Names(literals.Select(field => field.Name)), upgrades, downgrades, code.ToString()))));
        var fields = string.Concat(actor.Initial.Select(word =>
            $"            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: {(word == long.MinValue ? "long.MinValue" : Invariant(word) + "L")}),\n"));
        return $$"""
            // Generated from a verified .atto actor; no runtime code generation.
            #pragma warning disable CS1718 // comparing a field with itself is legal AttoLang
            using Ores.Net.Runtime;
            using Ores.Net.Runtime.Deploy;
            using Int64 = Ores.Net.Runtime.StrictSigned64Arithmetic;
            namespace Atto.Generated;
            public static class {{name}}_{{label}}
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
            {{fields.TrimEnd('\n')}}
                    },
                    ConstantInitialized: new System.Collections.Generic.HashSet<string> { {{Names(literals.Select(field => field.Name))}} },
                    UpgradesFrom: {{upgrades}},
                    DowngradesTo: {{downgrades}});
            {{code.ToString().TrimEnd('\n')}}
            }

            """.Replace("\r\n", "\n", StringComparison.Ordinal);
    }

    /// <summary>
    /// The actor part of a native image a running program can load
    /// (<see cref="ActorImageV1"/>). scripts/build-actor-image.sh compiles it
    /// ahead of time with native/actor-image/System.cs in place of the .NET
    /// class library, so the image contains no .NET runtime.
    /// </summary>
    public static string EmitImageCSharp(VerifiedActorIncrement method, VerifiedActorIncrement? upgradeFrom = null)
    {
        ArgumentNullException.ThrowIfNull(method);
        var field = Invariant(method.FieldIndex);
        return EmitImage(Plan(method, upgradeFrom), method.Schema.Fields.Select(f => f.Name), [], $"""
                    long f{field} = Int64.Add(state[{field}], {Invariant(method.Delta)}L);
                    long answer = f{field};

            """, [method.FieldIndex], "");
    }

    /// <summary>As above, for an actor of the scalar profile.</summary>
    public static string EmitImageCSharp(VerifiedScalarActor actor, VerifiedScalarActor? upgradeFrom = null)
    {
        ArgumentNullException.ThrowIfNull(actor);
        var plan = Plan(actor, upgradeFrom);
        static string Load(string from, int count) => string.Concat(Enumerable.Range(0, count)
            .Select(i => $"        long f{Invariant(i)} = {from}[{Invariant(i)}];\n"));

        var receive = new StringBuilder(Load("state", actor.Fields.Count));
        foreach (var (field, value) in actor.Receive) receive.Append($"        f{Invariant(field)} = {value.Emit()};\n");
        receive.Append($"        long answer = {actor.Reply!.Emit()};\n");

        var own = string.Join(',', actor.Fields.Select(field => field.Name));
        var blocks = new List<string>();
        var migrate = new StringBuilder();
        foreach (var block in actor.Blocks)
        {
            var header = string.Join(',', block.Header);
            migrate.Append($"        if (block == {Invariant(blocks.Count)})\n        {{\n")
                .Append(Load("from", block.Reverse ? actor.Fields.Count : block.Header.Count));
            for (var i = 0; i < block.Values.Count; i++) migrate.Append($"        to[{Invariant(i)}] = {block.Values[i].Emit()};\n");
            migrate.Append("        return Int64.Failure;\n        }\n");
            blocks.Add(block.Reverse ? $"downgrade|{own}|{header}" : $"upgrade|{header}|{own}");
        }
        return EmitImage(plan, actor.Fields.Select(field => field.Name).Where(actor.Literals.Contains), blocks,
            receive.ToString(), actor.Receive.Select(write => write.Field).Distinct().Order(), migrate.ToString());
    }

    /// <summary>
    /// Both functions are pure: state words and mail in, state words and reply
    /// out. <c>Int64</c> is a local that shadows the type the linked-in output
    /// uses, so expressions are the same text in both. It remembers the first
    /// failure, because an image has no exceptions.
    /// </summary>
    private static string EmitImage(ActorPlan plan, IEnumerable<string> literals, IEnumerable<string> blocks,
        string receive, IEnumerable<int> written, string migrate)
    {
        var description = string.Join("\\n", [ActorImageV1.Header, plan.State, plan.Defaults,
            string.Join(',', literals), plan.Protocol, plan.Control, .. blocks]);
        var store = string.Concat(written.Select(i => $"        state[{Invariant(i)}] = f{Invariant(i)};\n"));
        return $$"""
            // Generated from a verified .atto actor, for scripts/build-actor-image.sh.
            using System.Runtime.InteropServices;
            namespace Atto.Generated;
            public static unsafe class ActorImage
            {
                [UnmanagedCallersOnly(EntryPoint = "{{ActorImageV1.DescribeSymbol}}")]
                public static byte* Describe(long* length)
                {
                    var text = "{{description}}"u8;
                    *length = text.Length;
                    return text.Pointer;
                }

                [UnmanagedCallersOnly(EntryPoint = "{{ActorImageV1.ReceiveSymbol}}")]
                public static int Receive(long* state, long mail, long* reply)
                {
                    var Int64 = new CheckedInt64();
            {{receive.TrimEnd('\n')}}
                    if (Int64.Failure != 0) return Int64.Failure;
            {{store.TrimEnd('\n')}}
                    *reply = answer;
                    return 0;
                }

                [UnmanagedCallersOnly(EntryPoint = "{{ActorImageV1.MigrateSymbol}}")]
                public static int Migrate(long block, long* from, long* to)
                {
                    var Int64 = new CheckedInt64();
            {{migrate.TrimEnd('\n')}}
                    return CheckedInt64.NoSuchBlock;
                }
            }

            """.Replace("\r\n", "\n", StringComparison.Ordinal);
    }

    private sealed record ActorPlan(string State, string Layout, string Protocol, string Control, string Defaults);

    /// <summary>What both outputs state about this version, after every check on it.</summary>
    private static ActorPlan Plan(VerifiedActorIncrement method, VerifiedActorIncrement? upgradeFrom)
    {
        if (upgradeFrom is not null && ActorUpgradeCheckV1.Refusals(upgradeFrom, method) is { Count: > 0 } refusals)
            throw new FormatException(string.Join('\n', refusals));
        if (method.ScalarMailParameter is not null)
            throw new NotSupportedException("typed actor mail has no hosted dispatch payload yet");
        var schema = method.Schema;
        if (method.Delta != 1 || method.FieldIndex < 0 || method.FieldIndex >= schema.Fields.Count ||
            schema.Fields[method.FieldIndex].Name != method.FieldName ||
            schema.Fields[method.FieldIndex].Kind != ActorStateFieldKind.Int64)
            throw new InvalidOperationException("Unverified actor increment IR");
        return new ActorPlan(
            ActorUpgradeCheckV1.StateDescriptor(schema),
            ActorStateLayoutPlan.FromSchema(schema).LayoutIdentity,
            $"atto.actor.protocol.v1|{schema.ActorName}|on_message()->int",
            $"atto.actor.control.v1|parent=runtime-root|child={schema.ActorName}"
                + "|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation",
            string.Join(',', schema.Fields.Select(f => f.Kind == ActorStateFieldKind.Int64
                ? Invariant(f.Int64Default) : f.BooleanDefault ? "true" : "false")));
    }

    private static ActorPlan Plan(VerifiedScalarActor actor, VerifiedScalarActor? upgradeFrom)
    {
        if (upgradeFrom is not null && ActorUpgradeCheckV1.Refusals(upgradeFrom, actor) is { Count: > 0 } refusals)
            throw new FormatException(string.Join('\n', refusals));
        if (actor.Reply is null)
            throw new NotSupportedException("hosted dispatch returns the reply, so receive must end with self.send(...)");
        var (name, count) = (actor.ActorName, actor.Fields.Count);
        return new ActorPlan(
            ActorUpgradeCheckV1.StateDescriptor(actor),
            $"{name}|{Invariant(count)}:{new string('I', count)}",
            $"atto.actor.protocol.v1|{name}|on_message(int)->void",
            $"atto.actor.control.v1|parent=runtime-root|child={name}"
                + "|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation",
            string.Join(',', actor.Initial.Select(Invariant)));
    }

    private static bool IsLabel(string label) => label is { Length: >= 1 and <= 32 } &&
        label.All(c => char.IsAsciiLetterOrDigit(c) || c == '_');

    private static string Invariant(long value) => value.ToString(CultureInfo.InvariantCulture);
}
