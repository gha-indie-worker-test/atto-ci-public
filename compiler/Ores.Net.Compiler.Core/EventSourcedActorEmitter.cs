using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Compiler;

using Expr = EventSourcedExpr;
using Op = EventSourcedOp;
using Scalar = EventSourcedScalar;
using Stmt = EventSourcedStmt;

/// <summary>
/// Build-time C# for one <see cref="EventSourcedActor"/>: a few native functions that only
/// compute. They allocate nothing and throw nothing, and need no .NET class library.
///
/// <para>The runtime that stores the data and calls them is EventSourcedActorV1.hpp in
/// atto-source.llvm, and <c>Program</c> there is their interface. A value is a row of cells.
/// Cell 0 holds the enum case, counted from 1, or 1 for anything else. The fields follow in
/// stored order. Text points into the inputs or into constants.</para>
/// </summary>
public static class EventSourcedActorEmitter
{
    /// <summary>
    /// Names this compiler in the replay rules. Change it if the same source would ever
    /// compute a different state, so that owners replay and do not trust a stored state.
    /// </summary>
    private const string ReplayVersion = "atto-source.net-replay-v1";

    /// <summary>The actor's functions, for scripts/build-event-sourced-actor.sh.</summary>
    public static string EmitCSharp(EventSourcedActor actor) => Emit(actor, forHost: false);

    /// <summary>
    /// The same functions for a .NET program, with the actor's C# types and an <c>Open</c> that
    /// gives an <c>EventSourcedActorV1</c> of Ores.Net.Runtime.
    /// </summary>
    public static string EmitHostCSharp(EventSourcedActor actor) => Emit(actor, forHost: true);

    private static string Emit(EventSourcedActor actor, bool forHost)
    {
        ArgumentNullException.ThrowIfNull(actor);
        var body = new StringBuilder();
        new Method(actor, body, actor.State, forHost).Initial();
        Define("decide", "Decide", "Cell* state, Cell* command, Cell* to, long* count", actor.Command, actor.Event, actor.Decide);
        Define("apply_event", "ApplyEvent", "Cell* state, Cell* change, Cell* to", actor.Event, actor.State, actor.ApplyEvent);
        if (actor.Effect is { } effect)
            Define("effects", "Effects", "Cell* state, Cell* change, Cell* to, long* count", actor.Event, effect, actor.Effects!);
        return $$"""
            // Generated from a checked .atto actor by oresnet. Do not edit.
            #pragma warning disable CS0162, CS0168, CS0219, CS1718 // All of these are legal in AttoLang.
            namespace Atto.Generated;
            using System.Runtime.InteropServices;
            {{(forHost ? HostClass(actor) : $"public static unsafe class EventSourced_{actor.Name}")}}
            {
                public struct Cell
                {
                    public long Number;
                    public byte* Text;
                }
            {{body}}
                private static long Add(long a, long b, int* failed)
                {
                    long sum = unchecked(a + b);
                    if (((a ^ sum) & (b ^ sum)) < 0) *failed = 1;
                    return sum;
                }
                private static long Sub(long a, long b, int* failed)
                {
                    long difference = unchecked(a - b);
                    if (((a ^ b) & (a ^ difference)) < 0) *failed = 1;
                    return difference;
                }
                private static long Mul(long a, long b, int* failed)
                {
                    // On magnitudes, 32 bits at a time: at most one high half may be nonzero.
                    bool negative = (a ^ b) < 0;
                    ulong x = unchecked(a < 0 ? 0UL - (ulong)a : (ulong)a), y = unchecked(b < 0 ? 0UL - (ulong)b : (ulong)b);
                    ulong x1 = x >> 32, x0 = x & 0xffffffff, y1 = y >> 32, y0 = y & 0xffffffff;
                    ulong high = unchecked(x1 * y0 + y1 * x0), low = unchecked(x0 * y0), product = unchecked(low + (high << 32));
                    if ((x1 != 0 && y1 != 0) || (high >> 32) != 0 || product < low ||
                        product > (negative ? 0x8000000000000000UL : 0x7fffffffffffffffUL)) *failed = 1;
                    return unchecked(negative ? -(long)product : (long)product);
                }
                private static bool Same(Cell a, Cell b)
                {
                    if (a.Number != b.Number) return false;
                    for (long i = 0; i < a.Number; i++)
                        if (a.Text[i] != b.Text[i]) return false;
                    return true;
                }
                // The constant is part of the program, so it stays where it is.
                private static Cell Constant(System.ReadOnlySpan<byte> zeroEnded)
                {
                    Cell cell;
                    cell.Number = zeroEnded.Length - 1;
                    fixed (byte* text = zeroEnded) cell.Text = text;
                    return cell;
                }
            }

            """.Replace("\r\n", "\n", StringComparison.Ordinal);

        void Define(string symbol, string name, string parameters, int second, int result, IReadOnlyList<Stmt> stmts) =>
            new Method(actor, body, result, forHost).Define(symbol, name, parameters, second, stmts);
    }

    private static string HostClass(EventSourcedActor actor)
    {
        string name = "EventSourced_" + actor.Name, functions = "EventSourcedFunctions_" + actor.Name;
        string Text(int type) => Literal(actor.Types[type].Text);
        string Converts(int type, string role) => $"new({Text(type)}, Write{role}, Read{role})";
        var rules = string.Join(", ", ReplayRules(actor).Select(octet => octet.ToString(CultureInfo.InvariantCulture)));
        var (effect, effects) = actor.Effect is { } type
            ? (Converts(type, "Effect"), $"(nint)(delegate* unmanaged<{functions}.Cell*, {functions}.Cell*, {functions}.Cell*, long*, int>)&{functions}.Effects") : ("null", "0");
        // This class is unsafe only for the addresses here.
        var program = $$"""
            new(
                    ({{Literal(actor.Namespace)}}, {{Literal(actor.StoredType)}}),
                    {{Converts(actor.State, "State")}}, {{Converts(actor.Command, "Command")}},
                    {{Text(actor.Event)}}, {{effect}},
                    [{{rules}}],
                    ((nint)(delegate* unmanaged<{{functions}}.Cell*, int>)&{{functions}}.Initial,
                        (nint)(delegate* unmanaged<{{functions}}.Cell*, {{functions}}.Cell*, {{functions}}.Cell*, long*, int>)&{{functions}}.Decide,
                        (nint)(delegate* unmanaged<{{functions}}.Cell*, {{functions}}.Cell*, {{functions}}.Cell*, int>)&{{functions}}.ApplyEvent,
                        {{effects}}));
            """;
        return $$"""
            using Ores.Net.Runtime.EventSourcing;
            #nullable enable
            public static unsafe class {{name}}
            {
            {{EventSourcedActorTypes.Emit(actor, name, program)}}}
            #nullable disable
            internal static unsafe class {{functions}}
            """.Replace("\r\n", "\n", StringComparison.Ordinal);
    }

    /// <summary>The constant in C that tells the runtime about the actor and its functions.</summary>
    public static string EmitProgram(EventSourcedActor actor)
    {
        ArgumentNullException.ThrowIfNull(actor);
        string?[] texts =
        [
            actor.Namespace, actor.StoredType, actor.Types[actor.State].Text, actor.Types[actor.Command].Text,
            actor.Types[actor.Event].Text, actor.Effect is { } effect ? actor.Types[effect].Text : null,
        ];
        var rules = string.Join(", ", ReplayRules(actor).Select(octet => octet.ToString(CultureInfo.InvariantCulture)));
        // Names are ASCII letters, digits and underscores, so only line ends need an escape.
        var strings = string.Join(",\n    ", texts.Select(text => text is null ? "0" : $"\"{text.Replace("\n", "\\n", StringComparison.Ordinal)}\""));
        var effects = actor.Effect is null ? "0" : "atto_event_sourced_effects";
        return $$"""
            // Generated from a checked .atto actor by oresnet. Do not edit.
            // `Program` in EventSourcedActorV1.hpp of atto-source.llvm has the same layout.
            #include <stdint.h>
            struct cell;
            int32_t atto_event_sourced_initial(struct cell *);
            int32_t atto_event_sourced_decide(const struct cell *, const struct cell *, struct cell *, int64_t *);
            int32_t atto_event_sourced_apply_event(const struct cell *, const struct cell *, struct cell *);
            int32_t atto_event_sourced_effects(const struct cell *, const struct cell *, struct cell *, int64_t *);
            static const uint8_t rules[32] = {{{rules}}};
            const struct {
                int64_t version;
                const char *name_space, *actor_type, *state_type, *command_type, *event_type, *effect_type;
                const uint8_t *replay_rules;
                int32_t (*initial)(struct cell *);
                int32_t (*decide)(const struct cell *, const struct cell *, struct cell *, int64_t *);
                int32_t (*apply_event)(const struct cell *, const struct cell *, struct cell *);
                int32_t (*effects)(const struct cell *, const struct cell *, struct cell *, int64_t *);
            } atto_event_sourced_program_v1 = {2,
                {{strings}},
                rules, atto_event_sourced_initial, atto_event_sourced_decide, atto_event_sourced_apply_event, {{effects}}};

            """.Replace("\r\n", "\n", StringComparison.Ordinal);
    }

    /// <summary>An owner only uses a saved state that was written under the same rules.</summary>
    public static byte[] ReplayRules(EventSourcedActor actor)
    {
        ArgumentNullException.ThrowIfNull(actor);
        return SHA256.HashData(Encoding.UTF8.GetBytes($"{ReplayVersion}\n{actor.ReplayText()}"));
    }

    private static string Literal(string value)
    {
        var literal = new StringBuilder("\"");
        foreach (var unit in value)
        {
            if (unit is >= ' ' and <= '~' and not ('"' or '\\')) literal.Append(unit);
            else literal.Append(CultureInfo.InvariantCulture, $"\\u{(int)unit:x4}");
        }
        return literal.Append('"').ToString();
    }

    /// <summary>What an expression is in the C# code. The strings are C# expressions without effects.</summary>
    private abstract record Value
    {
        /// <summary>A <c>long</c>, a <c>bool</c>, or a <c>Cell</c> with text.</summary>
        public sealed record Of(Scalar Kind, string Code) : Value;
        /// <summary>A record or enum built here. It has no cells until it is returned.</summary>
        public sealed record Made(int Case, IReadOnlyList<Of> Fields) : Value;
        /// <summary>A record or enum in the cells of a parameter.</summary>
        public sealed record At(int Type, string Cells) : Value;
    }

    private sealed class Method(EventSourcedActor actor, StringBuilder text, int result, bool forHost)
    {
        private readonly Dictionary<int, Value> _locals = [];
        private int _names;
        private int _depth = 2;

        private void Line(string line) => text.Append(' ', 4 * _depth).Append(line).Append('\n');
        private static string N(long number) => number.ToString(CultureInfo.InvariantCulture);

        private void Open(string symbol, string name, string parameters)
        {
            // A .NET program can have several actors, so their functions have no global names there.
            text.Append(forHost ? "\n    [UnmanagedCallersOnly]\n" : $"\n    [UnmanagedCallersOnly(EntryPoint = \"atto_event_sourced_{symbol}\")]\n")
                .Append($"    public static int {name}({parameters})\n    {{\n");
            // A failed calculation goes on with a wrong number, and then the result is not used.
            Line("int failed = 0;");
        }

        public void Initial()
        {
            Open("initial", "Initial", "Cell* to");
            Body([new Stmt.Return(actor.Initial)]);
            text.Append("    }\n");
        }

        public void Define(string symbol, string name, string parameters, int second, IReadOnlyList<Stmt> body)
        {
            Open(symbol, name, parameters);
            var names = parameters.Split(", ").Select(parameter => parameter.Split(' ')[1]).ToArray();
            _locals[0] = Parameter(actor.State, names[0]);
            _locals[1] = Parameter(second, names[1]);
            Body(body);
            text.Append("    }\n");
        }

        private Value Parameter(int type, string cells) =>
            actor.Types[type].Scalar is { } kind ? Load(cells, 1, kind) : new Value.At(type, cells);

        private static Value.Of Load(string cells, int cell, Scalar kind) => new(kind, kind switch
        {
            Scalar.Int => $"{cells}[{N(cell)}].Number",
            Scalar.Bool => $"({cells}[{N(cell)}].Number != 0)",
            _ => $"{cells}[{N(cell)}]",
        });

        /// <summary>Gives a value a C# name, so that it is calculated once.</summary>
        private Value.Of Named(Value.Of value)
        {
            var name = $"v{N(_names++)}";
            Line($"{value.Kind switch { Scalar.Int => "long", Scalar.Bool => "bool", _ => "Cell" }} {name} = {value.Code};");
            return value with { Code = name };
        }

        private void Body(IReadOnlyList<Stmt> body)
        {
            foreach (var stmt in body)
            {
                switch (stmt)
                {
                    case Stmt.Const(var local, var value):
                        _locals[local] = Eval(value) switch
                        {
                            Value.Of scalar => Named(scalar),
                            Value.Made(var made, var fields) => new Value.Made(made, [.. fields.Select(Named)]),
                            var cells => cells,
                        };
                        break;
                    case Stmt.Return(var value):
                        Store(Eval(value), 0);
                        Line("return failed;");
                        break;
                    case Stmt.Refuse(var reason):
                        Store(Eval(reason), 0);
                        Line("return failed != 0 ? failed : 3;");
                        break;
                    case Stmt.List(var items):
                        var width = Width(result);
                        for (var i = 0; i < items.Count; i++) Store(Eval(items[i]), i * width);
                        Line("if (failed != 0) return failed;");
                        Line($"*count = {N(items.Count)};");
                        Line("return 0;");
                        break;
                    case Stmt.If(var branches, var otherwise):
                        var word = "if";
                        foreach (var (condition, then) in branches)
                        {
                            Line($"{word} ({Code(condition)})");
                            Block(then);
                            word = "else if";
                        }
                        if (otherwise.Count == 0) break;
                        Line("else");
                        Block(otherwise);
                        break;
                    case Stmt.Match match:
                        Match(match);
                        break;
                    default:
                        throw new InvalidOperationException("unknown statement");
                }
            }
        }

        private void Block(IReadOnlyList<Stmt> body, Action? before = null, string? after = null)
        {
            Line("{");
            _depth++;
            before?.Invoke();
            Body(body);
            if (after is not null) Line(after);
            _depth--;
            Line("}");
        }

        private void Match(Stmt.Match match)
        {
            var subject = Eval(match.Subject);
            if (subject is Value.Made(var made, var fields))
            {
                // Its case is known, so the other arms never run.
                var arm = match.Arms.First(arm => arm.Case is null || arm.Case == made);
                foreach (var (field, local) in arm.Binds) _locals[local] = fields[field];
                Block(arm.Body);
                return;
            }
            var cells = ((Value.At)subject).Cells;
            Line($"switch ({cells}[0].Number)");
            Line("{");
            _depth++;
            foreach (var arm in match.Arms)
            {
                Line(arm.Case is { } covered ? $"case {N(covered + 1)}:" : "default:");
                Block(arm.Body, () =>
                {
                    foreach (var (field, local) in arm.Binds)
                        _locals[local] = Load(cells, 1 + field, actor.Types[match.Type].Cases[arm.Case!.Value].Fields[field].Kind);
                }, "break;");
            }
            if (match.Arms[^1].Case is not null)
            {
                Line("default:");
                Line("    return failed != 0 ? failed : 2;");
            }
            _depth--;
            Line("}");
        }

        /// <summary>Writes a value to the row of result cells that starts at <paramref name="first"/>.</summary>
        private void Store(Value value, int first)
        {
            switch (value)
            {
                case Value.At(var type, var cells):
                    // Cells of another case hold zero, so copying every cell is safe.
                    for (var i = 0; i < Width(type); i++) Line($"to[{N(first + i)}] = {cells}[{N(i)}];");
                    break;
                case Value.Made(var made, var fields):
                    Line($"to[{N(first)}].Number = {N(made + 1)};");
                    for (var i = 0; i < fields.Count; i++) StoreField(fields[i], first + 1 + i);
                    break;
                case Value.Of scalar:
                    Line($"to[{N(first)}].Number = 1;");
                    StoreField(scalar, first + 1);
                    break;
            }
        }
        private void StoreField(Value.Of value, int cell)
        {
            var target = $"to[{N(cell)}]";
            Line(value.Kind switch
            {
                Scalar.Int => $"{target}.Number = {value.Code};",
                Scalar.Bool => $"{target}.Number = {value.Code} ? 1 : 0;",
                _ => $"{target} = {value.Code};",
            });
        }

        /// <summary>Cells in a row that can hold any value of this type. The runtime computes the same.</summary>
        private int Width(int type) => 1 + (actor.Types[type].Scalar is null ? actor.Types[type].Cases.Max(one => one.Fields.Count) : 1);

        private string Code(Expr expr) => ((Value.Of)Eval(expr)).Code;

        private Value Eval(Expr expr)
        {
            static Value.Of Int(string code) => new(Scalar.Int, code);
            static Value.Of Bool(string code) => new(Scalar.Bool, code);
            switch (expr)
            {
                case Expr.Int(var number): return Int(number == long.MinValue ? "(-9223372036854775807L - 1L)" : number < 0 ? $"({N(number)}L)" : N(number) + "L");
                case Expr.Bool(var flag): return Bool(flag ? "true" : "false");
                case Expr.Text(var value): return new Value.Of(Scalar.Text, $"Constant({Literal(value + '\0')}u8)");
                case Expr.Local(var local): return _locals[local];
                case Expr.Field(var of, var field):
                    return Eval(of) switch
                    {
                        Value.At(var type, var cells) => Load(cells, 1 + field, actor.Types[type].Cases[0].Fields[field].Kind),
                        Value.Made(_, var fields) => fields[field],
                        _ => throw new InvalidOperationException("only a record has fields"),
                    };
                case Expr.Make(_, var made, var values): return new Value.Made(made, [.. values.Select(value => (Value.Of)Eval(value))]);
                case Expr.Negate(var of): return Int($"Sub(0L, {Code(of)}, &failed)");
                case Expr.Not(var of): return Bool($"(!{Code(of)})");
                case Expr.Binary(var op, var operands, var left, var right):
                    var (a, b) = (Code(left), Code(right));
                    if (op is Op.Add or Op.Sub or Op.Mul) return Int($"{op}({a}, {b}, &failed)");
                    if (operands == (int)Scalar.Text) return Bool($"({(op == Op.Ne ? "!" : "")}Same({a}, {b}))");
                    var sign = op switch
                    {
                        Op.Eq => "==", Op.Ne => "!=", Op.Lt => "<", Op.Le => "<=", Op.Gt => ">", Op.Ge => ">=", Op.And => "&&", _ => "||",
                    };
                    return Bool($"({a} {sign} {b})");
                default: throw new InvalidOperationException("unknown expression");
            }
        }
    }
}
