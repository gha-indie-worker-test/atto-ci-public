using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

using Expr = EventSourcedExpr;
using Op = EventSourcedOp;
using Scalar = EventSourcedScalar;
using Stmt = EventSourcedStmt;

/// <summary>Reads and checks the source of one <see cref="EventSourcedActor"/>.</summary>
internal sealed class EventSourcedActorReader
{
    private const int MaxSource = 65_536, MaxName = 48, MaxNamespace = 128, MaxFields = 64, MaxCases = 256,
        MaxItems = 256, MaxNesting = 64;
    private const int IntType = (int)Scalar.Int, BoolType = (int)Scalar.Bool, TextType = (int)Scalar.Text;
    private static readonly string[] Reserved =
    [
        "as", "const", "default", "define", "do", "elif", "else", "end", "enum", "eq", "false", "if", "let", "match",
        "neq", "on", "over", "pub", "pure", "record", "return", "state", "true", "val",
    ];

    /// <summary>A checked expression with its type and, for an int, its value if it is known here.</summary>
    private sealed record Checked(Expr Expr, int Type, long? Constant = null);

    /// <summary>What a <c>return</c> in the current method gives back: one value, a list, or a list or a reason.</summary>
    private enum Gives { Value, List, Decision }
    private readonly record struct Returns(Gives Gives, int Type);

    private sealed class Local(int type, long? constant)
    {
        public readonly int Type = type;
        public readonly long? Constant = constant;
        /// <summary>A record that got another name or went into a list can no longer be used. Enums are copied.</summary>
        public bool Moved;
    }

    private readonly List<EventSourcedToken> _tokens;
    private int _at, _nesting;
    private readonly List<EventSourcedType> _types =
        [.. Enum.GetValues<Scalar>().Select(kind => new EventSourcedType(EventSourcedType.Word(kind), kind, false, []))];
    private readonly List<Local> _locals = [];
    private Dictionary<string, int> _scope = [];

    public EventSourcedActorReader(string source)
    {
        if (Encoding.UTF8.GetByteCount(source) > MaxSource)
            throw new FormatException("E_EVENT_SOURCED_ACTOR: the file is larger than 64 KiB");
        _tokens = EventSourcedToken.Split(source);
    }

    private EventSourcedToken Here => _tokens[_at];
    private EventSourcedToken Peek(int ahead) => _tokens[Math.Min(_at + ahead, _tokens.Count - 1)];
    private bool IsMark(string mark, int ahead = 0) => Peek(ahead) is { Kind: EventSourcedTokenKind.Mark } token && token.Text == mark;
    private bool IsWord(string word, int ahead = 0) => Peek(ahead) is { Kind: EventSourcedTokenKind.Word } token && token.Text == word;
    private FormatException Fail(string why) => Here.Refuse(why);

    private void Skip()
    {
        if (_at + 1 < _tokens.Count) _at++;
    }
    private bool Eat(string mark)
    {
        if (!IsMark(mark)) return false;
        Skip();
        return true;
    }
    private bool EatWord(string word)
    {
        if (!IsWord(word)) return false;
        Skip();
        return true;
    }
    private void Need(string mark, string? what = null)
    {
        if (!Eat(mark)) throw Fail($"expected {what ?? $"'{mark}'"}");
    }
    private void Words(params ReadOnlySpan<string> words)
    {
        foreach (var word in words)
            if (!EatWord(word)) throw Fail($"expected '{word}'");
    }

    /// <summary>A name that can be stored in type text or declared.</summary>
    private string Name()
    {
        if (Here.Kind != EventSourcedTokenKind.Word) throw Fail("expected a name");
        var name = Here.Text;
        if (name.Length > MaxName) throw Fail($"a name has at most {MaxName} ASCII letters, digits and underscores");
        if (Reserved.Contains(name)) throw Fail($"'{name}' is a keyword");
        Skip();
        return name;
    }
    private int TypeId()
    {
        var here = Here;
        var name = Name();
        var found = _types.FindIndex(type => type.Name == name);
        return found >= 0 ? found : throw here.Refuse($"unknown type '{name}'; define it as a record or enum above the actor");
    }

    public EventSourcedActor File()
    {
        var name = Namespace();
        while (true)
        {
            var early = EatWord("pub");
            Words("define");
            var twice = EatWord("pub") && early;
            if (EatWord("record")) Record();
            else if (EatWord("enum")) Enumeration();
            else if (!twice && IsWord("durable"))
            {
                var actor = Actor(name);
                return Here.Kind == EventSourcedTokenKind.End ? actor : throw Fail("expected nothing after the actor");
            }
            else throw Fail("only records, enums and one durable actor can be defined in this file");
        }
    }

    /// <summary><c>use namespace demo.bank;</c></summary>
    private string Namespace()
    {
        var here = Here;
        // Not taken from the folder, because moving the file would then lose the data.
        if (!(EatWord("use") && EatWord("namespace")))
            throw here.Refuse("start the file with its namespace, such as 'use namespace demo.bank;'. It is stored with every actor");
        var name = Name();
        if (name is "atto" or "core" or "alloc" or "std") throw here.Refuse($"the namespace {name} is reserved");
        while (Eat(".")) name += "." + Name();
        if (name.Length > MaxNamespace) throw here.Refuse($"a namespace has at most {MaxNamespace} bytes");
        Need(";");
        return name;
    }

    private void Declare(EventSourcedToken here, string name, bool isRecord, List<EventSourcedCase> cases)
    {
        if (_types.Exists(type => type.Name == name)) throw here.Refuse($"the type {name} is defined twice");
        _types.Add(new EventSourcedType(name, null, isRecord, cases));
    }

    private Scalar FieldType()
    {
        foreach (var kind in Enum.GetValues<Scalar>())
            if (EatWord(EventSourcedType.Word(kind))) return kind;
        throw Fail("a field can only be an int, bool or string");
    }

    private static void AddField(EventSourcedToken here, List<(string Name, Scalar Kind)> fields, string name, Scalar kind)
    {
        if (fields.Exists(field => field.Name == name)) throw here.Refuse($"the field {name} is defined twice");
        if (fields.Count == MaxFields) throw here.Refuse($"more than {MaxFields} fields");
        fields.Add((name, kind));
    }

    /// <summary>Stored order: by the text <c>name:type</c>, so <c>line1</c> comes before <c>line</c>.</summary>
    private static EventSourcedCase Sorted(string name, List<(string Name, Scalar Kind)> fields) => new(name,
        [.. fields.OrderBy(field => $"{field.Name}:{EventSourcedType.Word(field.Kind)}", StringComparer.Ordinal)]);

    private void Record()
    {
        var here = Here;
        var name = Name();
        Words("as");
        var fields = new List<(string, Scalar)>();
        while (!EatWord("end"))
        {
            // `int balance;` or `balance: int;`
            var start = Here;
            if (IsMark(":", 1))
            {
                var field = Name();
                Skip();
                AddField(start, fields, field, FieldType());
            }
            else
            {
                var kind = FieldType();
                AddField(start, fields, Name(), kind);
            }
            if (!Eat(";") && !Eat(",") && !IsWord("end")) throw Fail("expected ';' after the field");
        }
        if (fields.Count == 0) throw here.Refuse("a record needs a field");
        Declare(here, name, true, [Sorted("", fields)]);
    }

    private void Enumeration()
    {
        var here = Here;
        var name = Name();
        Need("{");
        var cases = new List<EventSourcedCase>();
        while (!Eat("}"))
        {
            var start = Here;
            var one = Name();
            var fields = new List<(string, Scalar)>();
            if (Eat("{"))
            {
                do
                {
                    var at = Here;
                    var field = Name();
                    Need(":");
                    AddField(at, fields, field, FieldType());
                } while (Eat(","));
                Need("}");
            }
            if (cases.Exists(other => other.Name == one)) throw start.Refuse($"the case {one} is defined twice");
            if (cases.Count == MaxCases) throw start.Refuse($"more than {MaxCases} cases");
            cases.Add(Sorted(one, fields));
            if (!Eat(",") && !IsMark("}")) throw Fail("expected ',' after the case");
        }
        if (cases.Count == 0) throw here.Refuse("an enum needs a case");
        Declare(here, name, false, cases);
    }

    private EventSourcedActor Actor(string @namespace)
    {
        Words("durable", "actor");
        var name = Name();
        Words("implements", "EventSourced");
        Need("<");
        var state = TypeId();
        Need(",");
        var command = TypeId();
        Need(",");
        var @event = TypeId();
        Need(">");
        int? effect = null;
        if (Eat(","))
        {
            Words("Publishes");
            Need("<");
            foreach (var wanted in (int[])[state, @event])
            {
                var at = Here;
                if (TypeId() != wanted) throw at.Refuse($"expected {_types[wanted].Name}, as in EventSourced");
                Need(",");
            }
            effect = TypeId();
            Need(">");
        }
        Words("as", "state");
        Need("{");
        Words("let");
        var here = Here;
        if (TypeId() != state) throw here.Refuse($"the state must be a {_types[state].Name}");
        var field = Name();
        if (!Eat("=")) Need(":", "'='");
        var initial = Value(state).Expr;
        Need(";");
        Need("}", "'}'; an event-sourced actor has one state field");

        IReadOnlyList<Stmt>? decide = null, apply = null, effects = null;
        while (!EatWord("end"))
        {
            EatWord("pure");
            here = Here;
            if (EatWord("decide")) Define(ref decide, command, new(Gives.Decision, @event));
            else if (EatWord("apply_event")) Define(ref apply, @event, new(Gives.Value, state));
            else if (EatWord("effects"))
                Define(ref effects, @event, new(Gives.List, effect ?? throw here.Refuse(
                    $"effects needs 'Publishes<{_types[state].Name}, {_types[@event].Name}, Effect>' after EventSourced")));
            else throw Fail("expected decide, apply_event, effects or 'end'");
        }
        if (effect is not null && effects is null) throw Fail("an actor that implements Publishes must define effects");
        if (decide is null || apply is null) throw Fail("the actor must define both decide and apply_event");
        return new(@namespace, name, field, _types, state, command, @event, initial, decide, apply, effect, effects);

        void Define(ref IReadOnlyList<Stmt>? slot, int second, Returns returns)
        {
            if (slot is not null) throw here.Refuse("the method is defined twice");
            slot = Method([state, second], returns);
        }
    }

    private List<Stmt> Method(int[] parameters, Returns returns)
    {
        _locals.Clear();
        _scope = [];
        Need("(");
        for (var i = 0; i < parameters.Length; i++)
        {
            if (i > 0) Need(",");
            // `Account account` or `account: Account`
            var at = Here;
            var named = IsMark(":", 1);
            var name = named ? Name() : "";
            if (named) Skip();
            var type = TypeId();
            if (!named) name = Name();
            if (type != parameters[i]) throw at.Refuse($"this parameter must be a {_types[parameters[i]].Name}");
            Bind(at, name, type, null);
        }
        Need(")");
        if (!Eat(":")) Need("->", "':'");
        var here = Here;
        int found;
        if (returns.Gives == Gives.Value) found = TypeId();
        else
        {
            if (returns.Gives == Gives.Decision)
            {
                Words("Result");
                Need("<");
            }
            Words("Array");
            Need("<");
            found = TypeId();
            Need(">");
            if (returns.Gives == Gives.Decision)
            {
                Need(",");
                Words("string");
                Need(">");
            }
        }
        if (found != returns.Type) throw here.Refuse($"expected the type {_types[returns.Type].Name}");
        here = Here;
        var (body, returned) = Block(returns);
        return returned ? body : throw here.Refuse("every path must return a value");
    }

    private int Bind(EventSourcedToken here, string name, int type, long? constant)
    {
        if (_types.Exists(other => other.Name == name) || !_scope.TryAdd(name, _locals.Count))
            throw here.Refuse($"'{name}' hides another name");
        _locals.Add(new Local(type, constant));
        return _locals.Count - 1;
    }

    /// <summary>The value goes to a new name or into a list.</summary>
    private void GiveAway(Checked value)
    {
        if (value.Expr is Expr.Local(var from) && _types[value.Type].IsRecord) _locals[from].Moved = true;
    }

    private bool[] Moves() => [.. _locals.Select(local => local.Moved)];

    /// <summary>
    /// Goes back to the moves before a branch, and keeps those that the branch made. If it
    /// returned, no later code sees them.
    /// </summary>
    private void LeaveBranch(bool[] before, bool returned, List<int> made)
    {
        for (var i = 0; i < before.Length; i++)
        {
            if (_locals[i].Moved && !before[i] && !returned) made.Add(i);
            _locals[i].Moved = before[i];
        }
    }
    private void MarkMoved(List<int> moved)
    {
        foreach (var i in moved) _locals[i].Moved = true;
    }

    private void Deeper()
    {
        if (++_nesting > MaxNesting) throw Fail("nested too deeply");
    }

    /// <summary>Reads <c>{ ... }</c>. The flag says whether it always returns.</summary>
    private (List<Stmt> Body, bool Returned) Block(Returns returns)
    {
        Deeper();
        Need("{");
        var outer = new Dictionary<string, int>(_scope);
        var body = new List<Stmt>();
        var returned = false;
        while (!Eat("}"))
        {
            if (returned) throw Fail("code after a return can never run");
            returned = Statement(returns, body);
        }
        _scope = outer;
        _nesting--;
        return (body, returned);
    }

    private bool Statement(Returns returns, List<Stmt> body)
    {
        if (EatWord("return") || Eat("^"))
        {
            var always = true;
            if (EatWord("match"))
            {
                (var match, always) = MatchArms(returns, value: true);
                body.Add(match);
            }
            else body.Add(Returned(returns));
            if (!Eat(";") && !IsMark("}")) throw Fail("expected ';'");
            return always;
        }
        if (EatWord("const"))
        {
            // `const int x = 1;`, `const x: int = 1;` or `const x = 1;`
            var typed = Peek(1).Kind == EventSourcedTokenKind.Word;
            int? type = typed ? TypeId() : null;
            var here = Here;
            var name = Name();
            if (!typed && Eat(":")) type = TypeId();
            Need("=");
            var at = Here;
            var value = type is { } wanted ? Value(wanted) : Expression(null);
            if (type is null && _types[value.Type].IsRecord && value.Expr is Expr.Make) throw at.Refuse("declare the type of a local record");
            Need(";");
            GiveAway(value);
            body.Add(new Stmt.Const(Bind(here, name, value.Type, value.Constant), value.Expr));
            return false;
        }
        if (EatWord("if"))
        {
            var branches = new List<(Expr, IReadOnlyList<Stmt>)>();
            List<Stmt> otherwise = [];
            List<int> moved = [];
            var (before, all, more) = (Moves(), true, true);
            while (more)
            {
                var condition = Value(BoolType).Expr;
                var (then, returned) = Block(returns);
                LeaveBranch(before, returned, moved);
                branches.Add((condition, then));
                all &= returned;
                more = EatWord("elif");
                if (!more && IsWord("else") && IsWord("if", 1))
                {
                    Skip();
                    Skip();
                    more = true;
                }
            }
            if (EatWord("else"))
            {
                (otherwise, var returned) = Block(returns);
                LeaveBranch(before, returned, moved);
                all &= returned;
            }
            else all = false;
            MarkMoved(moved);
            body.Add(new Stmt.If(branches, otherwise));
            return all;
        }
        if (EatWord("do"))
        {
            Words("match");
            var (match, all) = MatchArms(returns, value: false);
            body.Add(match);
            return all;
        }
        throw Fail("only const, if, do match and return are supported here");
    }

    /// <summary>What follows <c>return</c>, or the arrow of a value match.</summary>
    private Stmt Returned(Returns returns)
    {
        if (returns.Gives == Gives.Value) return new Stmt.Return(Value(returns.Type).Expr);
        if (returns.Gives == Gives.List) return List(returns.Type);
        if (EatWord("Err"))
        {
            Need("(");
            var reason = Value(TextType).Expr;
            Need(")");
            return new Stmt.Refuse(reason);
        }
        if (!EatWord("Ok")) throw Fail("return Ok([event, ...]) or Err(reason)");
        Need("(");
        var events = List(returns.Type);
        Need(")");
        return events;
    }

    /// <summary><c>[value, ...]</c></summary>
    private Stmt.List List(int type)
    {
        Need("[");
        var items = new List<Expr>();
        if (Eat("]")) return new(items);
        do
        {
            if (items.Count == MaxItems) throw Fail($"more than {MaxItems} values");
            var value = Value(type);
            GiveAway(value);
            items.Add(value.Expr);
        } while (Eat(","));
        Need("]");
        return new(items);
    }

    /// <summary>Every case must be covered once, so a case added later cannot be forgotten.</summary>
    private (Stmt.Match Match, bool Returned) MatchArms(Returns returns, bool value)
    {
        var here = Here;
        var subject = Expression(null);
        var type = subject.Type;
        if (_types[type] is not { Scalar: null, IsRecord: false } || subject.Expr is not Expr.Local)
            throw here.Refuse("match needs a parameter or local that holds an enum");
        Words("over");
        var count = _types[type].Cases.Count;
        var arms = new List<EventSourcedArm>();
        List<int> moved = [];
        var (before, all) = (Moves(), true);
        while (!EatWord("end"))
        {
            var start = Here;
            if (arms.Count == count || arms is [.., { Case: null }]) throw Fail("this arm can never run");
            var outer = new Dictionary<string, int>(_scope);
            int? covered = null;
            var binds = new List<(int, int)>();
            if (!EatWord("default"))
            {
                Words("on");
                if (!EatWord("_")) covered = Pattern(type, binds);
            }
            if (covered is not null && arms.Exists(arm => arm.Case == covered)) throw start.Refuse("this case is already covered");
            Need("->");
            List<Stmt> body;
            var returned = true;
            if (IsMark("{") && (!value || !IsMark(":", 2)))
            {
                (body, returned) = Block(returns);
                if (value && (!returned || body.SkipLast(1).Any(stmt => stmt is not Stmt.Const)))
                    throw start.Refuse("an arm of 'return match' holds consts and then one return");
                all &= returned;
            }
            else if (value)
            {
                body = [Returned(returns)];
                if (!Eat(";") && !Eat(",") && !IsWord("end")) throw Fail("expected ';' after the arm");
            }
            else throw Fail("expected '{'");
            _scope = outer;
            LeaveBranch(before, returned, moved);
            arms.Add(new(covered, binds, body));
        }
        MarkMoved(moved);
        if (arms.Count != count && arms is not [.., { Case: null }]) throw here.Refuse("match must cover every case");
        return (new(subject.Expr, type, arms), all);
    }

    /// <summary><c>Type.Case</c> or <c>Type.Case { field, other }</c></summary>
    private int Pattern(int type, List<(int Field, int Local)> binds)
    {
        var here = Here;
        if (TypeId() != type) throw here.Refuse($"expected a case of {_types[type].Name}");
        Need(".");
        var found = CaseName(type);
        var fields = _types[type].Cases[found].Fields;
        if (fields.Count == 0) return found;
        Need("{", "'{' and the fields of the case");
        do
        {
            var at = Here;
            var name = Name();
            var field = IndexOf(fields, name);
            if (field < 0) throw at.Refuse($"the case has no field {name}");
            binds.Add((field, Bind(at, name, (int)fields[field].Kind, null)));
        } while (Eat(","));
        Need("}");
        return found;
    }

    private static int IndexOf(IReadOnlyList<(string Name, Scalar Kind)> fields, string name)
    {
        for (var i = 0; i < fields.Count; i++)
            if (fields[i].Name == name) return i;
        return -1;
    }

    private int CaseName(int type)
    {
        var here = Here;
        var name = Name();
        for (var i = 0; i < _types[type].Cases.Count; i++)
            if (_types[type].Cases[i].Name == name) return i;
        throw here.Refuse($"{_types[type].Name} has no case {name}");
    }

    private Checked Value(int wanted)
    {
        var here = Here;
        var value = Expression(wanted);
        return value.Type == wanted ? value : throw here.Refuse($"expected {_types[wanted].Name}, found {_types[value.Type].Name}");
    }

    private Checked Expression(int? wanted)
    {
        Deeper();
        var value = Binary(0, wanted);
        _nesting--;
        return value;
    }

    /// <summary>The operator at this precedence, and how many tokens it has.</summary>
    private (Op Op, int Length)? Operator(int level)
    {
        bool Twice(string mark) => IsMark(mark) && IsMark(mark, 1) && Peek(1).Start == Here.Start + 1;
        return level switch
        {
            0 when Twice("|") => (Op.Or, 2),
            1 when Twice("&") => (Op.And, 2),
            2 when IsMark("==") || IsWord("eq") => (Op.Eq, 1),
            2 when IsMark("!=") || IsWord("neq") => (Op.Ne, 1),
            3 when IsMark("<") => (Op.Lt, 1),
            3 when IsMark("<=") => (Op.Le, 1),
            3 when IsMark(">") => (Op.Gt, 1),
            3 when IsMark(">=") => (Op.Ge, 1),
            4 when IsMark("+") => (Op.Add, 1),
            4 when IsMark("-") => (Op.Sub, 1),
            5 when IsMark("*") => (Op.Mul, 1),
            _ => null,
        };
    }

    private Checked Binary(int level, int? wanted)
    {
        if (level == 6) return Unary(wanted);
        var left = Binary(level + 1, wanted);
        while (Operator(level) is var (op, length))
        {
            var here = Here;
            for (var i = 0; i < length; i++) Skip();
            var right = Binary(level + 1, null);
            var (operands, result) = op switch
            {
                Op.Add or Op.Sub or Op.Mul => (IntType, IntType),
                Op.Lt or Op.Le or Op.Gt or Op.Ge => (IntType, BoolType),
                Op.And or Op.Or => (BoolType, BoolType),
                _ => (left.Type, BoolType),
            };
            if (_types[operands].Scalar is null) throw here.Refuse("compare fields, not whole records or enums");
            if (left.Type != operands || right.Type != operands) throw here.Refuse($"this operator needs two {_types[operands].Name} values");
            long? constant = null;
            if (result == IntType && left.Constant is { } a && right.Constant is { } b)
                constant = Known(here, op switch { Op.Add => (Int128)a + b, Op.Sub => (Int128)a - b, _ => (Int128)a * b });
            left = new(new Expr.Binary(op, operands, left.Expr, right.Expr), result, constant);
        }
        return left;
    }

    private Checked Unary(int? wanted)
    {
        var here = Here;
        if (Eat("-"))
        {
            // The smallest int can only be written directly after its minus sign.
            if (Here is { Kind: EventSourcedTokenKind.Int, Number: 1UL << 63 })
            {
                Skip();
                return new(new Expr.Int(long.MinValue), IntType, long.MinValue);
            }
            Deeper();
            var of = Unary(null);
            _nesting--;
            if (of.Type != IntType) throw here.Refuse("'-' needs an int");
            return new(new Expr.Negate(of.Expr), IntType, of.Constant is { } constant ? Known(here, -(Int128)constant) : null);
        }
        if (Eat("!"))
        {
            Deeper();
            var of = Unary(null);
            _nesting--;
            if (of.Type != BoolType) throw here.Refuse("'!' needs a bool");
            return new(new Expr.Not(of.Expr), BoolType);
        }
        var value = Primary(wanted);
        while (Eat("."))
        {
            var at = Here;
            var name = Name();
            if (value.Expr is Expr.Make) throw at.Refuse("give the record a name before reading its fields");
            var type = _types[value.Type];
            var field = type.IsRecord ? IndexOf(type.Cases[0].Fields, name) : -1;
            if (field < 0) throw at.Refuse($"{type.Name} has no field {name}");
            value = new(new Expr.Field(value.Expr, field), (int)type.Cases[0].Fields[field].Kind);
        }
        return value;
    }

    private Checked Primary(int? wanted)
    {
        var here = Here;
        switch (here.Kind)
        {
            case EventSourcedTokenKind.Int:
                if (here.Number > long.MaxValue) throw Fail("the number does not fit in an int");
                Skip();
                return new(new Expr.Int((long)here.Number), IntType, (long)here.Number);
            case EventSourcedTokenKind.Text:
                Skip();
                return new(new Expr.Text(here.Text), TextType);
            case EventSourcedTokenKind.Mark when Eat("("):
                var inner = Expression(wanted);
                Need(")");
                return inner;
            // A record without its type's name, where the type is known.
            case EventSourcedTokenKind.Mark when IsMark("{"):
                return wanted is { } record && _types[record].IsRecord ? Make(record, 0) : throw Fail("declare the type of a record");
            case EventSourcedTokenKind.Word:
                break;
            default:
                throw Fail("expected a value");
        }
        if (here.Text is "true" or "false")
        {
            Skip();
            return new(new Expr.Bool(here.Text == "true"), BoolType);
        }
        if (_scope.TryGetValue(here.Text, out var index))
        {
            Skip();
            var local = _locals[index];
            if (local.Moved) throw here.Refuse($"E_MOVED: '{here.Text}' was moved");
            return new(new Expr.Local(index), local.Type, local.Constant);
        }
        var type = _types.FindIndex(other => other.Name == here.Text);
        if (type < 0) throw Fail($"unknown name '{here.Text}'");
        Skip();
        if (_types[type].Scalar is not null) throw here.Refuse("a type is not a value");
        if (_types[type].IsRecord) return Make(type, 0);
        Need(".", "'.' and a case");
        var found = CaseName(type);
        if (_types[type].Cases[found].Fields.Count == 0) return new(new Expr.Make(type, found, []), type);
        Need("(", "the fields of the case as ({ field: value })");
        var made = Make(type, found);
        Need(")");
        return made;
    }

    /// <summary><c>{ field: value, ... }</c> with every field once, in any order.</summary>
    private Checked Make(int type, int @case)
    {
        var here = Here;
        Need("{");
        var fields = _types[type].Cases[@case].Fields;
        var values = new Expr?[fields.Count];
        do
        {
            var at = Here;
            var name = Name();
            var field = IndexOf(fields, name);
            if (field < 0) throw at.Refuse($"unexpected field '{name}'");
            if (values[field] is not null) throw at.Refuse($"the field '{name}' is given twice");
            Need(":");
            values[field] = Value((int)fields[field].Kind).Expr;
        } while (Eat(","));
        Need("}");
        var missing = Array.IndexOf(values, null);
        if (missing >= 0) throw here.Refuse($"missing field '{fields[missing].Name}'");
        return new(new Expr.Make(type, @case, values!), type);
    }

    private static long Known(EventSourcedToken here, Int128 value) => value >= long.MinValue && value <= long.MaxValue
        ? (long)value : throw new FormatException($"E_CONST_OVERFLOW: {here.Line}:{here.Column}: the result does not fit in an int");
}

internal enum EventSourcedTokenKind { End, Word, Int, Text, Mark }

/// <summary>
/// One token. Words, numbers, strings and comments are read as the lexer of the other
/// compilers reads them (frontend/src/lexer.rs in atto-source.llvm), because names and
/// strings are stored. Characters that these programs cannot use are refused here.
/// </summary>
internal sealed record EventSourcedToken(EventSourcedTokenKind Kind, string Text, ulong Number, int Start, int Line, int Column)
{
    private const int MaxTokens = 32_768, MaxString = 4_096;
    /// <summary>Longer ones first. Those of other programs are here so that they are not read as two.</summary>
    private static readonly string[] Marks =
    [
        "::", "->", "--", "++", "+=", "==", "!=", "<|", "<=", ">=", "|>",
        "(", ")", "{", "}", "[", "]", ";", ",", ":", "-", "+", ".", "=", "!", "<", ">", "*", "|", "&", "^",
    ];

    public FormatException Refuse(string why) => Refuse(Line, Column, why);
    private static FormatException Refuse(int line, int column, string why) =>
        new(string.Create(CultureInfo.InvariantCulture, $"E_EVENT_SOURCED_ACTOR: {line}:{column}: {why}"));

    public static List<EventSourcedToken> Split(string source)
    {
        var chars = source.EnumerateRunes().Select(rune => rune.Value).ToArray();
        var tokens = new List<EventSourcedToken>();
        var (at, line, column, afterReturn) = (0, 1, 1, false);

        int Char(int ahead = 0) => at + ahead < chars.Length ? chars[at + ahead] : -1;
        // CR, LF and CRLF each end one line.
        void Next(int count = 1)
        {
            for (; count > 0; count--, at++)
            {
                var c = chars[at];
                if (c == '\n' && afterReturn) { }
                else if (c is '\n' or '\r') (line, column) = (line + 1, 1);
                else column++;
                afterReturn = c == '\r';
            }
        }

        foreach (var c in chars)
            if (c is 0x061c or 0x200e or 0x200f or (>= 0x202a and <= 0x202e) or (>= 0x2066 and <= 0x2069))
                throw new FormatException("E_EVENT_SOURCED_ACTOR: bidirectional Unicode control in source");
        while (at < chars.Length)
        {
            var (c, start, tokenLine, tokenColumn) = (Char(), at, line, column);
            FormatException Refuse(string why) => EventSourcedToken.Refuse(tokenLine, tokenColumn, why);
            void Add(EventSourcedTokenKind kind, string text, ulong number = 0) =>
                tokens.Add(new(kind, text, number, start, tokenLine, tokenColumn));

            if (c is ' ' or '\t' or '\r' or '\n' or '\v' or '\f')
            {
                Next();
                continue;
            }
            if (c == '/' && Char(1) == '/')
            {
                while (Char() is not (-1 or '\r' or '\n')) Next();
                continue;
            }
            if (c == '/' && Char(1) == '*')
            {
                var depth = 0;
                do
                {
                    if (Char() == -1) throw Refuse("the comment does not end");
                    if (Char() == '/' && Char(1) == '*')
                    {
                        depth++;
                        Next(2);
                    }
                    else if (Char() == '*' && Char(1) == '/')
                    {
                        depth--;
                        Next(2);
                    }
                    else Next();
                } while (depth > 0);
                continue;
            }
            if (tokens.Count >= MaxTokens) throw Refuse("too many tokens");
            if (c is '⧖' or '∂')
            {
                Next();
                Add(EventSourcedTokenKind.Word, "suspends");
            }
            else if (IsLetter(c))
            {
                var word = new StringBuilder();
                for (; IsLetter(Char()) || IsDigit(Char()); Next()) word.Append((char)Char());
                var name = Spelling(word.ToString(), member: tokens is [.., { Kind: EventSourcedTokenKind.Mark, Text: "." }]);
                if (name == "yield" && Char() == '*') throw Refuse("'yield*' is not supported here");
                if (name == "fail" && tokens is [.., { Kind: EventSourcedTokenKind.Word, Text: "rt" }]) throw Refuse("'rt fail' was removed");
                Add(EventSourcedTokenKind.Word, name);
            }
            else if (IsDigit(c))
            {
                var digits = new StringBuilder();
                for (; IsDigit(Char()) || Char() == '_'; Next())
                    if (Char() != '_') digits.Append((char)Char());
                if (IsLetter(Char()) || (Char() == '.' && IsDigit(Char(1)))) throw Refuse("only decimal integers are supported");
                if (!ulong.TryParse(digits.ToString(), NumberStyles.None, CultureInfo.InvariantCulture, out var number) || number > 1UL << 63)
                    throw Refuse("the number does not fit in an int");
                Add(EventSourcedTokenKind.Int, "", number);
            }
            else if (c is '"' or '\'') Add(EventSourcedTokenKind.Text, String(c, Refuse));
            else
            {
                var mark = Array.Find(Marks, mark => c == mark[0] && (mark.Length == 1 || Char(1) == mark[1]))
                    ?? throw Refuse($"unexpected character '{char.ConvertFromUtf32(c)}'");
                Next(mark.Length);
                Add(EventSourcedTokenKind.Mark, mark);
            }
        }
        tokens.Add(new(EventSourcedTokenKind.End, "", 0, at, line, column));
        return tokens;

        string String(int quote, Func<string, FormatException> refuse)
        {
            var text = new StringBuilder();
            // The limit counts the UTF-8 bytes, and \u00eb as the five characters after its backslash.
            var size = 0;
            Next();
            while (Char() != quote)
            {
                if (Char() is -1 or '\n') throw refuse("the string does not end");
                if (Char() != '\\')
                {
                    size += new Rune(Char()).Utf8SequenceLength;
                    if (size > MaxString) throw refuse("the string is too long");
                    text.Append(char.ConvertFromUtf32(Char()));
                    Next();
                    continue;
                }
                Next();
                if (Char() == -1) throw refuse("the string does not end");
                if (Char() == 'u')
                {
                    var unit = 0;
                    for (var i = 1; i <= 4; i++)
                    {
                        if (Char(i) is not (-1 or > 127) && char.IsAsciiHexDigit((char)Char(i))) unit = unit * 16 + Convert.ToInt32(((char)Char(i)).ToString(), 16);
                        else throw refuse("write a Unicode escape as \\u and four hex digits");
                    }
                    size += 5;
                    if (size > MaxString) throw refuse("the string is too long");
                    text.Append((char)unit);
                    Next(5);
                    continue;
                }
                // Any other character after a backslash stands for itself.
                size += new Rune(Char()).Utf8SequenceLength;
                text.Append(Char() switch { 'n' => "\n", 'r' => "\r", 't' => "\t", var other => char.ConvertFromUtf32(other) });
                Next();
            }
            Next();
            for (var i = 0; i < text.Length; i++)
            {
                if (!char.IsSurrogate(text[i])) continue;
                if (i + 1 == text.Length || !char.IsSurrogatePair(text[i], text[i + 1])) throw refuse("the string contains half of a surrogate pair");
                i++;
            }
            return text.ToString();
        }
    }

    private static bool IsLetter(int c) => c is '_' or (>= 'a' and <= 'z') or (>= 'A' and <= 'Z');
    private static bool IsDigit(int c) => c is >= '0' and <= '9';

    /// <summary>Other names of the same type get one spelling, except after a dot.</summary>
    private static string Spelling(string word, bool member) => word switch
    {
        "susp" => "suspends",
        _ when member => word,
        "i64" or "int64" => "int",
        "int8" => "i8",
        "int16" => "i16",
        "int32" => "i32",
        "uint8" => "u8",
        "uint16" => "u16",
        "uint32" => "u32",
        "uint" or "uint64" => "u64",
        "boolean" => "bool",
        _ => word,
    };
}
