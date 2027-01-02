using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

/// <summary>
/// Event-sourced durable actors: the checked program and its stored type text.
///
/// <para>One file holds a namespace, records, enums and one
/// <c>define durable actor Name implements EventSourced&lt;State, Command, Event&gt;</c>. The
/// actor can also implement <c>Publishes&lt;State, Event, Effect&gt;</c> to send messages
/// after an event is stored. The methods have <c>const</c>, <c>if</c>, <c>match</c>,
/// <c>return</c>, record and enum values, field reads, checked <c>int</c> arithmetic,
/// comparisons and boolean operators. They have no calls, so they can only return a value.</para>
///
/// <para>All compilers must accept the same programs, because an actor can move from one to
/// another with its data. The Rust form is frontend/src/event_sourced.rs in atto-source.llvm.
/// The type text is stored with the data: see "Event-sourced actor storage v2" in atto-spec
/// before changing <see cref="EventSourcedType.Text"/>.</para>
/// </summary>
public sealed record EventSourcedActor(
    string Namespace, string Name, string Field, IReadOnlyList<EventSourcedType> Types,
    int State, int Command, int Event, EventSourcedExpr Initial,
    // Locals 0 and 1 are the state, and the command or the event. Every path returns.
    IReadOnlyList<EventSourcedStmt> Decide, IReadOnlyList<EventSourcedStmt> ApplyEvent,
    // For `effects`, the state is the one after the event.
    int? Effect, IReadOnlyList<EventSourcedStmt>? Effects)
{
    /// <summary>Reads and checks one file.</summary>
    /// <exception cref="FormatException">Why the program is refused.</exception>
    public static EventSourcedActor Parse(string source) => new EventSourcedActorReader(source).File();

    /// <summary>Names the actor and its state field, so another actor cannot read its data.</summary>
    public string StoredType => $"{Name}.{Field}";

    /// <summary>
    /// Everything that replay depends on: the state and event types, the initial state and
    /// <c>apply_event</c>. Names of locals and source layout are left out.
    /// </summary>
    public string ReplayText()
    {
        var text = new StringBuilder($"{Types[State].Text}\n{Types[Event].Text}\n");
        Write(text, Initial);
        text.Append('\n');
        Write(text, ApplyEvent);
        return text.ToString();
    }

    private void Write(StringBuilder text, IReadOnlyList<EventSourcedStmt> body)
    {
        foreach (var stmt in body)
        {
            switch (stmt)
            {
                case EventSourcedStmt.Const(var local, var value):
                    text.Append(CultureInfo.InvariantCulture, $"(const {local} ");
                    Write(text, value);
                    break;
                case EventSourcedStmt.If(var branches, var otherwise):
                    text.Append("(if");
                    foreach (var (condition, then) in branches)
                    {
                        text.Append(" (");
                        Write(text, condition);
                        text.Append(' ');
                        Write(text, then);
                        text.Append(')');
                    }
                    text.Append(" else ");
                    Write(text, otherwise);
                    break;
                case EventSourcedStmt.Match(var subject, var type, var arms):
                    text.Append("(match ");
                    Write(text, subject);
                    foreach (var arm in arms)
                    {
                        text.Append(" (").Append(arm.Case is { } covered ? Types[type].Cases[covered].Name : "_");
                        foreach (var (field, local) in arm.Binds)
                            text.Append(CultureInfo.InvariantCulture, $" {Types[type].Cases[arm.Case!.Value].Fields[field].Name}={local}");
                        text.Append(' ');
                        Write(text, arm.Body);
                        text.Append(')');
                    }
                    break;
                case EventSourcedStmt.Return(var value):
                    text.Append("(return ");
                    Write(text, value);
                    break;
                default:
                    throw new InvalidOperationException("apply_event returns one value");
            }
            text.Append(')');
        }
    }

    private void Write(StringBuilder text, EventSourcedExpr expr)
    {
        void Parts(string name, params IEnumerable<EventSourcedExpr> parts)
        {
            text.Append('(').Append(name);
            foreach (var part in parts)
            {
                text.Append(' ');
                Write(text, part);
            }
            text.Append(')');
        }
        switch (expr)
        {
            case EventSourcedExpr.Int(var number): text.Append(CultureInfo.InvariantCulture, $"{number}"); break;
            case EventSourcedExpr.Bool(var flag): text.Append(flag ? "true" : "false"); break;
            case EventSourcedExpr.Text(var value):
                text.Append('"').Append(Convert.ToHexStringLower(Encoding.UTF8.GetBytes(value))).Append('"');
                break;
            case EventSourcedExpr.Local(var local): text.Append(CultureInfo.InvariantCulture, $"v{local}"); break;
            case EventSourcedExpr.Field(var of, var field): Parts(string.Create(CultureInfo.InvariantCulture, $"field {field}"), of); break;
            case EventSourcedExpr.Make(var type, var made, var values): Parts("new " + Types[type].Cases[made].Name, values); break;
            case EventSourcedExpr.Negate(var of): Parts("negate", of); break;
            case EventSourcedExpr.Not(var of): Parts("not", of); break;
            case EventSourcedExpr.Binary(var op, _, var left, var right): Parts(op.ToString(), left, right); break;
            default: throw new InvalidOperationException("unknown expression");
        }
    }
}

// The first three types of a program have the same numbers as their kinds.
public enum EventSourcedScalar { Int, Bool, Text }

/// <summary>An enum case, or the only "case" of a record. Fields are in stored order.</summary>
public sealed record EventSourcedCase(string Name, IReadOnlyList<(string Name, EventSourcedScalar Kind)> Fields);

/// <summary>A scalar has no cases, and a record has one without a name.</summary>
public sealed record EventSourcedType(string Name, EventSourcedScalar? Scalar, bool IsRecord, IReadOnlyList<EventSourcedCase> Cases)
{
    /// <summary>The stored form of the type. It must never change.</summary>
    public string Text => Scalar is { } kind ? Word(kind)
        : IsRecord ? $"record\n{Fields(Cases[0])}\n"
        : "enum\n" + string.Concat(Cases.Select(one => $"{one.Name}{{{Fields(one)}}}\n"));

    private static string Fields(EventSourcedCase one) => string.Join(',', one.Fields.Select(field => $"{field.Name}:{Word(field.Kind)}"));

    internal static string Word(EventSourcedScalar kind) =>
        kind switch { EventSourcedScalar.Int => "int", EventSourcedScalar.Bool => "bool", _ => "string" };
}

public enum EventSourcedOp { Add, Sub, Mul, Eq, Ne, Lt, Le, Gt, Ge, And, Or }

public abstract record EventSourcedExpr
{
    public sealed record Int(long Number) : EventSourcedExpr;
    public sealed record Bool(bool Flag) : EventSourcedExpr;
    public sealed record Text(string Value) : EventSourcedExpr;
    public sealed record Local(int Index) : EventSourcedExpr;
    /// <summary>Field number in the record's stored order.</summary>
    public sealed record Field(EventSourcedExpr Of, int Index) : EventSourcedExpr;
    /// <summary>Case number, and its values in stored order.</summary>
    public sealed record Make(int Type, int Case, IReadOnlyList<EventSourcedExpr> Values) : EventSourcedExpr;
    public sealed record Negate(EventSourcedExpr Of) : EventSourcedExpr;
    public sealed record Not(EventSourcedExpr Of) : EventSourcedExpr;
    /// <summary>The type is that of the operands.</summary>
    public sealed record Binary(EventSourcedOp Op, int Operands, EventSourcedExpr Left, EventSourcedExpr Right) : EventSourcedExpr;
}

/// <param name="Case">Null for the default arm.</param>
/// <param name="Binds">Field numbers, and the locals that they are bound to.</param>
public sealed record EventSourcedArm(int? Case, IReadOnlyList<(int Field, int Local)> Binds, IReadOnlyList<EventSourcedStmt> Body);

public abstract record EventSourcedStmt
{
    public sealed record Const(int Local, EventSourcedExpr Value) : EventSourcedStmt;
    public sealed record If(IReadOnlyList<(EventSourcedExpr Condition, IReadOnlyList<EventSourcedStmt> Body)> Branches,
        IReadOnlyList<EventSourcedStmt> Otherwise) : EventSourcedStmt;
    /// <summary>Covers every case, and each case once.</summary>
    public sealed record Match(EventSourcedExpr Subject, int Type, IReadOnlyList<EventSourcedArm> Arms) : EventSourcedStmt;
    public sealed record Return(EventSourcedExpr Value) : EventSourcedStmt;
    /// <summary>The events of <c>decide</c>, or the effects of <c>effects</c>.</summary>
    public sealed record List(IReadOnlyList<EventSourcedExpr> Values) : EventSourcedStmt;
    public sealed record Refuse(EventSourcedExpr Reason) : EventSourcedStmt;
}
