using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

using Scalar = EventSourcedScalar;

/// <summary>
/// The C# types of one <see cref="EventSourcedActor"/> for a .NET program, and the functions that
/// turn them into stored values and back. Runs at build time.
///
/// <para>The names are the ones in the .atto file. A name that C# does not allow in its place
/// gets an underscore at the end.</para>
/// </summary>
internal static class EventSourcedActorTypes
{
    // Every C# class has these, or every record.
    private static readonly string[] InClass = ["Equals", "ReferenceEquals", "GetHashCode", "GetType", "ToString", "MemberwiseClone", "Finalize"];
    private static readonly string[] InRecord = [.. InClass, "EqualityContract", "PrintMembers", "Clone"];

    /// <summary>The members of <c>EventSourced_NAME</c>.</summary>
    public static string Emit(EventSourcedActor actor, string className, string program)
    {
        List<(string Role, int Type)> roles = [("State", actor.State), ("Command", actor.Command)];
        if (actor.Effect is { } effect) roles.Add(("Effect", effect));
        string[] taken = [.. InClass, className, "Program", "Open", "OpenAsync", .. roles.SelectMany(role => new[] { "Write" + role.Role, "Read" + role.Role })];
        var names = actor.Types.Select(type => type.Scalar is { } kind ? Word(kind) : "@" + Free(type.Name, taken, actor.Types.Select(other => other.Name))).ToArray();
        var types = string.Join(", ", roles.Select(role => names[role.Type]));

        var text = new StringBuilder();
        text.Append(CultureInfo.InvariantCulture, $$"""
                public static EventSourcedProgramV1<{{types}}> Program { get; } = {{program}}

                /// <summary>Takes the actor from its last owner and recovers its state.</summary>
                public static EventSourcedActorV1<{{types}}> Open(EventSourcedStoreV1 store, string key) => new(store, Program, key);

                /// <summary>The same for an actor that never blocks its caller.</summary>
                public static global::System.Threading.Tasks.Task<EventSourcedAsyncActorV1<{{types}}>> OpenAsync(EventSourcedServiceV1 service, string key) =>
                    service.OpenAsync(Program, key);

            """);
        foreach (var type in roles.Select(role => role.Type).Distinct().Where(type => actor.Types[type].Scalar is null))
            Declare(text, actor.Types[type], names[type]);
        foreach (var (role, type) in roles) Convert(text, role, actor.Types[type], names[type]);
        return text.ToString();
    }

    private static string Word(Scalar kind) => kind switch { Scalar.Int => "long", Scalar.Bool => "bool", _ => "string" };

    private static string Free(string name, IReadOnlyCollection<string> taken, IEnumerable<string> siblings)
    {
        if (!taken.Contains(name)) return name;
        var others = siblings.ToHashSet(StringComparer.Ordinal);
        do name += "_"; while (taken.Contains(name) || others.Contains(name));
        return name;
    }

    private static string[] Cases(EventSourcedType type, string typeName) =>
        [.. type.Cases.Select(one => "@" + Free(one.Name, [.. InRecord, typeName[1..]], type.Cases.Select(other => other.Name)))];

    private static string[] Fields(EventSourcedCase one, string recordName) =>
        [.. one.Fields.Select(field => "@" + Free(field.Name, [.. InRecord, recordName[1..]], one.Fields.Select(other => other.Name)))];

    private static void Declare(StringBuilder text, EventSourcedType type, string name)
    {
        string Body(EventSourcedCase one, string recordName)
        {
            if (one.Fields.Count == 0) return ";";
            var fields = Fields(one, recordName);
            return " { " + string.Concat(one.Fields.Select((field, i) => $"public required {Word(field.Kind)} {fields[i]} {{ get; init; }} ")) + "}";
        }
        if (type.IsRecord)
        {
            text.Append(CultureInfo.InvariantCulture, $"\n    public sealed record {name}{Body(type.Cases[0], name)}\n");
            return;
        }
        text.Append(CultureInfo.InvariantCulture, $"\n    public abstract record {name}\n    {{\n        private {name}() {{ }}\n");
        var cases = Cases(type, name);
        for (var i = 0; i < cases.Length; i++)
            text.Append(CultureInfo.InvariantCulture, $"        public sealed record {cases[i]} : {name}{Body(type.Cases[i], cases[i])}\n");
        text.Append("    }\n");
    }

    private static void Convert(StringBuilder text, string role, EventSourcedType type, string name)
    {
        text.Append(CultureInfo.InvariantCulture, $"\n    private static void Write{role}(EventSourcedWriterV1 to, {name} value)");
        if (type.Scalar is { } kind)
        {
            text.Append(CultureInfo.InvariantCulture, $" => to.{kind}(value);\n    private static {name} Read{role}(ref EventSourcedReaderV1 from) => from.{kind}();\n");
            return;
        }
        string Write(EventSourcedCase one, string recordName, string value)
        {
            var fields = Fields(one, recordName);
            return string.Concat(one.Fields.Select((field, i) => $" to.{field.Kind}({value}.{fields[i]});"));
        }
        // C# evaluates these from left to right, which is the stored order.
        string Read(EventSourcedCase one, string recordName)
        {
            var fields = Fields(one, recordName);
            return one.Fields.Count == 0 ? "()" : " { " + string.Join(", ", one.Fields.Select((field, i) => $"{fields[i]} = from.{field.Kind}()")) + " }";
        }
        if (type.IsRecord)
        {
            text.Append(CultureInfo.InvariantCulture, $$"""

                    {{{Write(type.Cases[0], name, "value")}} }
                    private static {{name}} Read{{role}}(ref EventSourcedReaderV1 from) => new {{name}}{{Read(type.Cases[0], name)}};

                """);
            return;
        }
        var cases = Cases(type, name);
        text.Append("\n    {\n        switch (value)\n        {\n");
        for (var i = 0; i < cases.Length; i++)
            text.Append(CultureInfo.InvariantCulture, $"            case {name}.{cases[i]} one: to.Case({i + 1});{Write(type.Cases[i], cases[i], "one")} break;\n");
        text.Append(CultureInfo.InvariantCulture, $"            default: throw new global::System.ArgumentException(\"not a value of this enum\", nameof(value));\n        }}\n    }}\n    private static {name} Read{role}(ref EventSourcedReaderV1 from) => from.Case() switch\n    {{\n");
        for (var i = 0; i < cases.Length; i++)
            text.Append(CultureInfo.InvariantCulture, $"        {i + 1} => new {name}.{cases[i]}{Read(type.Cases[i], cases[i])},\n");
        text.Append("        _ => throw EventSourcedReaderV1.Corrupt(),\n    };\n");
    }
}
