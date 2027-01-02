using System.Globalization;

namespace Ores.Net.Compiler;

/// <summary>
/// A pure int or bool expression over state words and the mail value. It has no
/// loop, call or effect, so evaluating it always ends and can only fail in
/// checked arithmetic.
/// </summary>
internal sealed record ActorScalarExpression(
    string Operation, bool IsBool, long Word, params ActorScalarExpression[] Operands)
{
    public static ActorScalarExpression Int(long value) => new("literal", false, value);
    public static ActorScalarExpression Field(int index) => new("field", false, index);
    public static readonly ActorScalarExpression Mail = new("mail", false, 0);

    /// <summary>C# over the locals <c>f0, f1, ...</c> and <c>mail</c>. Operators stay calls, so C# folds nothing.</summary>
    public string Emit()
    {
        string At(int index) => Operands[index].Emit();
        return Operation switch
        {
            "literal" when IsBool => Word != 0 ? "true" : "false",
            "literal" => Word == long.MinValue ? "long.MinValue"
                : Word < 0 ? $"({Word.ToString(CultureInfo.InvariantCulture)}L)"
                : Word.ToString(CultureInfo.InvariantCulture) + "L",
            "field" => "f" + Word.ToString(CultureInfo.InvariantCulture),
            "mail" => "mail",
            "if" => $"({At(0)} ? {At(1)} : {At(2)})",
            "!" => $"(!{At(0)})",
            "Neg" => $"Int64.Neg({At(0)})",
            "Add" or "Sub" or "Mul" or "DivTrunc" or "Rem" or "Mod" => $"Int64.{Operation}({At(0)}, {At(1)})",
            _ => $"({At(0)} {Operation} {At(1)})",
        };
    }

    /// <summary>The value for these fields; ArithmeticException where the compiled code would fail.</summary>
    public long Evaluate(Func<int, long> field)
    {
        long At(int index) => Operands[index].Evaluate(field);
        return Operation switch
        {
            "literal" => Word,
            "field" => field((int)Word),
            "if" => At(0) != 0 ? At(1) : At(2),
            "!" => 1 - At(0),
            "&&" => At(0) != 0 ? At(1) : 0,
            "||" => At(0) != 0 ? 1 : At(1),
            "Neg" => Runtime.StrictSigned64Arithmetic.Neg(At(0)),
            "Add" => Runtime.StrictSigned64Arithmetic.Add(At(0), At(1)),
            "Sub" => Runtime.StrictSigned64Arithmetic.Sub(At(0), At(1)),
            "Mul" => Runtime.StrictSigned64Arithmetic.Mul(At(0), At(1)),
            "DivTrunc" => Runtime.StrictSigned64Arithmetic.DivTrunc(At(0), At(1)),
            "Rem" => Runtime.StrictSigned64Arithmetic.Rem(At(0), At(1)),
            "Mod" => Runtime.StrictSigned64Arithmetic.Mod(At(0), At(1)),
            "&" => At(0) & At(1),
            "|" => At(0) | At(1),
            "^" => At(0) ^ At(1),
            "==" => At(0) == At(1) ? 1 : 0,
            "!=" => At(0) != At(1) ? 1 : 0,
            "<" => At(0) < At(1) ? 1 : 0,
            "<=" => At(0) <= At(1) ? 1 : 0,
            ">" => At(0) > At(1) ? 1 : 0,
            ">=" => At(0) >= At(1) ? 1 : 0,
            _ => throw new InvalidOperationException("no compile-time value for " + Operation),
        };
    }
}

/// <summary>A state field. <paramref name="Literal"/> is null when only <c>on_start</c> sets it.</summary>
public sealed record ActorScalarField(string Name, bool Mutable, long? Literal);

/// <summary>One <c>upgrade from</c> or <c>downgrade to</c> block, checked against the actor that has it.</summary>
public sealed class ActorScalarBlock
{
    internal ActorScalarBlock(bool reverse, IReadOnlyList<string> header, IReadOnlyList<ActorScalarExpression> values)
    {
        Reverse = reverse;
        Header = header;
        Values = values;
    }
    public bool Reverse { get; }
    /// <summary>The other version's fields, in source order.</summary>
    public IReadOnlyList<string> Header { get; }
    /// <summary>One value per field being built, over the fields being read.</summary>
    internal IReadOnlyList<ActorScalarExpression> Values { get; }

    public bool Names(VerifiedScalarActor actor) => Header.Count == actor.Fields.Count &&
        actor.Fields.All(field => Header.Contains(field.Name, StringComparer.Ordinal));
}

/// <summary>
/// Source-checked IR of an actor with int state and <c>receive(ActorMail&lt;int>)</c>.
/// The same .atto source compiles with LLVM, Cranelift and Java.
/// </summary>
public sealed class VerifiedScalarActor
{
    internal VerifiedScalarActor(string name, IReadOnlyList<ActorScalarField> fields, IReadOnlyList<long> initial,
        IReadOnlySet<string> literals, IReadOnlyList<(int Field, ActorScalarExpression Value)> receive,
        ActorScalarExpression? reply, IReadOnlyList<ActorScalarBlock> blocks)
    {
        ActorName = name;
        Fields = fields;
        Initial = initial;
        Literals = literals;
        Receive = receive;
        Reply = reply;
        Blocks = blocks;
    }
    public string ActorName { get; }
    public IReadOnlyList<ActorScalarField> Fields { get; }
    /// <summary>State of a new actor, after <c>on_start</c>.</summary>
    public IReadOnlyList<long> Initial { get; }
    /// <summary>Fields a live actor may start from their literal: <c>on_start</c>, which an upgrade does not run, keeps it.</summary>
    public IReadOnlySet<string> Literals { get; }
    internal IReadOnlyList<(int Field, ActorScalarExpression Value)> Receive { get; }
    internal ActorScalarExpression? Reply { get; }
    public IReadOnlyList<ActorScalarBlock> Blocks { get; }
}

/// <summary>
/// The scalar actor profile:
/// <code>
/// define [serial] actor T as
///   let int f [= literal];            // 1..16 fields, let or val
///   [on_start(): void { write-guard... return; }]
///   receive(ActorMail&lt;int> mail): void { write-guard... [self.send(expr);] return; }
///   [upgrade from (int f, ...) as |old, s| -> { s.f = expr; ... drop! old.g; ... }]
///   [downgrade to (int f, ...) as |cur, s| -> { ... }]
/// end
/// [pub routine main(): void { return; }]
/// </code>
/// State is reached only through <c>self.handle_state(critical-write |s| -> { s.f = expr; ... });</c>
/// and <c>self.handle_state(critical-read |s| -> expr)</c>. Rules and diagnostics of the
/// migration blocks are those of atto-spec proposals/actor-upgrade-from-syntax-v1.md,
/// shared with the LLVM, Cranelift and Java compilers.
/// A hook may declare its guards, as in <c>on_start(): void using state.write {</c>.
/// </summary>
public static partial class OresParser
{
    /// <summary>Whether the source declares an actor of the scalar profile rather than an isolated one.</summary>
    public static bool IsScalarActor(string source)
    {
        var lexer = new Lexer(source, false);
        if (lexer.Read().Text != "define") return false;
        return lexer.Read().Text is "actor" or "serial";
    }

    public static VerifiedScalarActor InspectScalarActor(string source) =>
        new ScalarActorReader(Tokenize(source)).Actor();

    private sealed class ScalarActorReader(List<Token> tokens)
    {
        private const string Impure = "E_UPGRADE_MIGRATE_IMPURE: a migration block may only use constants, " +
            "arithmetic and the fields it is given, not calls or the new state";
        private const int MaxNodes = 256;
        private const int MaxDepth = 32;
        private static readonly string[] Reserved = ["self", "define", "actor", "serial", "as", "end", "let", "val",
            "int", "void", "bool", "receive", "on_start", "return", "if", "then", "elif", "else", "fi", "eq", "neq",
            "and", "or", "not", "true", "false", "drop", "critical", "handle_state", "send", "Integer"];

        private int _at;
        private int _nodes;
        private int _depth;
        /// <summary>What a name, with the member after it, means in the expression being read.</summary>
        private Func<string, ActorScalarExpression> _name = _ => throw new InvalidOperationException();

        private Token At(int ahead = 0) => tokens[Math.Min(_at + ahead, tokens.Count - 1)];
        private FormatException Error(string message) => new($"{message} at offset {At().Offset}");

        private bool Take(string text)
        {
            if (At().Text != text) return false;
            _at++;
            return true;
        }

        private void Expect(params string[] texts)
        {
            foreach (var text in texts)
                if (!Take(text)) throw Error($"scalar actor: expected '{text}'");
        }

        private static bool IsName(string text) => text.Length != 0 && (char.IsAsciiLetter(text[0]) || text[0] == '_') &&
            text.All(c => char.IsAsciiLetterOrDigit(c) || c == '_');

        private string Name()
        {
            var text = At().Text;
            if (!IsName(text) || Reserved.Contains(text, StringComparer.Ordinal)) throw Error("scalar actor: expected a name");
            _at++;
            return text;
        }

        public VerifiedScalarActor Actor()
        {
            Expect("define");
            _ = Take("serial");
            Expect("actor");
            var name = Name();
            Expect("as");
            var fields = new List<ActorScalarField>();
            if (At().Text is "let" or "val")
                throw Error("E_ACTOR_FIELD: an actor keeps its fields in a state block: state { let int count = 0; }");
            Expect("state", "{");
            while (!Take("}"))
            {
                var mutable = Take("let");
                if (!mutable) Expect("val");
                Expect("int");
                var field = Name();
                if (fields.Any(known => known.Name == field)) throw Error($"scalar actor: duplicate field '{field}'");
                long? literal = null;
                if (Take("="))
                {
                    var negative = Take("-");
                    literal = Number(negative);
                }
                Expect(";");
                fields.Add(new(field, mutable, literal));
            }
            if (fields.Count is < 1 or > 16) throw Error("scalar actor: an actor needs 1..16 int fields");

            // Blocks are read last: whether a literal counts depends on on_start.
            var blocks = new List<int>();
            SkipBlocks(blocks);
            var start = new List<(int, ActorScalarExpression)>();
            if (Take("on_start"))
            {
                Expect("(", ")", ":", "void");
                var declared = StateEffects();
                var body = _at;
                Expect("{");
                while (At().Text == "self") WriteGuard(fields, null, start);
                Expect("return", ";", "}");
                CheckStateEffects(declared, body, "on_start");
            }
            SkipBlocks(blocks);
            Expect("receive", "(", "ActorMail", "<", "int", ">");
            var mail = Name();
            Expect(")", ":", "void");
            var effects = StateEffects();
            var receiveBody = _at;
            Expect("{");
            var receive = new List<(int Field, ActorScalarExpression)>();
            ActorScalarExpression? reply = null;
            while (At().Text == "self")
            {
                if (At(1).Text == "." && At(2).Text == "send")
                {
                    Expect("self", ".", "send", "(");
                    reply = Typed(Expression(name => Sent(name, mail, fields)), false, "self.send");
                    Expect(")", ";");
                    break;
                }
                WriteGuard(fields, mail, receive);
            }
            Expect("return", ";", "}");
            CheckStateEffects(effects, receiveBody, "receive");
            if (receive.Find(write => !fields[write.Field].Mutable) is { Item2: not null } constant)
                throw Error($"scalar actor: val field '{fields[constant.Field].Name}' cannot be reassigned in receive");
            SkipBlocks(blocks);
            var rest = _at;

            var literals = Enumerable.Range(0, fields.Count)
                .Where(i => fields[i].Literal is not null && start.All(write => write.Item1 != i))
                .Select(i => fields[i].Name).ToHashSet(StringComparer.Ordinal);
            var checkedBlocks = new List<ActorScalarBlock>();
            foreach (var block in blocks)
            {
                _at = block;
                checkedBlocks.Add(Block(fields, literals, checkedBlocks));
            }
            _at = rest;
            Expect("end");
            if (Take("pub")) Expect("routine", "main", "(", ")", ":", "void", "{", "return", ";", "}");
            if (At().Text.Length != 0) throw Error("scalar actor: unexpected source after the actor");
            return new(name, fields, Initial(fields, start), literals, receive, reply, checkedBlocks);
        }

        /// <summary>on_start has no input, so a new actor's state is known now.</summary>
        private static long[] Initial(List<ActorScalarField> fields, List<(int Field, ActorScalarExpression Value)> start)
        {
            var state = fields.Select(field => field.Literal).ToArray();
            foreach (var (field, value) in start)
            {
                try
                {
                    state[field] = value.Evaluate(read => state[read]
                        ?? throw new FormatException($"scalar actor: on_start reads '{fields[read].Name}' before it is set"));
                }
                catch (ArithmeticException e)
                {
                    throw new FormatException($"scalar actor: on_start cannot compute '{fields[field].Name}': {e.Message}", e);
                }
            }
            return state.Select((word, i) => word ?? throw new FormatException(
                $"scalar actor: field '{fields[i].Name}' needs a literal or an assignment in on_start")).ToArray();
        }

        /// <summary><c>using state.read, state.write</c> after a hook's result: the guard kinds it allows.</summary>
        private HashSet<string>? StateEffects()
        {
            if (!Take("using")) return null;
            var declared = new HashSet<string>(StringComparer.Ordinal);
            do
            {
                Expect("state", ".");
                var mode = At().Text;
                if (mode is not ("read" or "write")) throw Error($"unknown function effect 'state.{mode}'");
                if (!declared.Add(mode)) throw Error($"duplicate function effect 'state.{mode}'");
                _at++;
            } while (Take(","));
            return declared;
        }

        /// <summary>A hook that declares its effects declares every guard kind used since <paramref name="body"/>.</summary>
        private void CheckStateEffects(HashSet<string>? declared, int body, string hook)
        {
            if (declared is null) return;
            foreach (var mode in new[] { "write", "read" })
                if (!declared.Contains(mode) && Enumerable.Range(body, _at - body).Any(i =>
                        tokens[i].Text == "critical" && tokens[i + 2].Text == mode))
                    throw new FormatException(
                        $"E_STATE_EFFECT: {hook} uses critical-{mode} and must declare 'using state.{mode}'");
        }

        private static FormatException Sealed(string member) => new($"E_SEALED: actor state '{member}' cannot be read or " +
            "written directly; use self.handle_state(critical-read |s| -> ...) or critical-write");

        /// <summary><c>self.handle_state(critical-write |s| -></c>; returns the loan's name.</summary>
        private string GuardHead(string effect)
        {
            Expect("self", ".");
            if (At().Text != "handle_state") throw Sealed(At().Text);
            _at++;
            Expect("(");
            var critical = At().Offset;
            // One contiguous word, as in the other actor profiles.
            if (!Take("critical") || At().Text != "-" || At().Offset != critical + 8 ||
                At(1).Text != effect || At(1).Offset != critical + 9)
                throw Error($"scalar actor: expected 'critical-{effect}'");
            _at += 2;
            Expect("|");
            var loan = Name();
            Expect("|", "->");
            return loan;
        }

        private void WriteGuard(List<ActorScalarField> fields, string? mail, List<(int, ActorScalarExpression)> writes)
        {
            var loan = GuardHead("write");
            Expect("{");
            while (!Take("}"))
            {
                if (!Take(loan)) throw Error("scalar actor: a write guard may only assign state fields");
                Expect(".");
                var field = Index(fields, At().Text);
                _at++;
                Expect("=");
                writes.Add((field, Typed(Expression(name => Loaned(name, loan, mail, fields)), false,
                    $"actor field '{fields[field].Name}'")));
                Expect(";");
            }
            Expect(")", ";");
        }

        private static int Index(IReadOnlyList<ActorScalarField> fields, string name)
        {
            for (var i = 0; i < fields.Count; i++) if (fields[i].Name == name) return i;
            throw new FormatException($"unknown actor field '{name}'");
        }

        private string Member()
        {
            Expect(".");
            var member = At().Text;
            if (!IsName(member)) throw Error("scalar actor: expected a field name");
            _at++;
            return member;
        }

        private ActorScalarExpression Loaned(string name, string loan, string? mail, List<ActorScalarField> fields)
        {
            if (name == loan) return ActorScalarExpression.Field(Index(fields, Member()));
            if (name == mail && Member() == "value") return ActorScalarExpression.Mail;
            throw name == "self" ? new FormatException("actor state guard may not use self")
                : Error($"scalar actor: unknown name '{name}'");
        }

        private ActorScalarExpression Sent(string name, string mail, List<ActorScalarField> fields)
        {
            if (name == mail && Member() == "value") return ActorScalarExpression.Mail;
            if (name != "self") throw Error($"scalar actor: unknown name '{name}'");
            _at--;
            var loan = GuardHead("read");
            var value = Expression(inner => Loaned(inner, loan, mail, fields));
            Expect(")");
            return value;
        }

        private bool AtBlock => (At().Text, At(1).Text) is ("upgrade", "from") or ("downgrade", "to");

        private void SkipBlocks(List<int> blocks)
        {
            while (AtBlock)
            {
                blocks.Add(_at);
                while (At().Text is not ("}" or "")) _at++;
                Expect("}");
            }
        }

        private ActorScalarBlock Block(List<ActorScalarField> fields, IReadOnlySet<string> literals,
            List<ActorScalarBlock> earlier)
        {
            var reverse = At().Text == "downgrade";
            _at += 2;
            var title = reverse ? "downgrade to" : "upgrade from";
            var header = new List<string>();
            Expect("(");
            do
            {
                if (!Take("int")) throw Error($"{title}: native actor fields are int-only; write 'int name'");
                var field = Name();
                if (header.Contains(field)) throw Error($"{title}: duplicate field '{field}'");
                header.Add(field);
            } while (Take(","));
            Expect(")");
            if (header.Count > 16) throw Error("scalar actor: an actor needs 1..16 int fields");
            var own = fields.Select(field => field.Name).ToList();
            if (header.ToHashSet(StringComparer.Ordinal).SetEquals(own))
                throw Error($"{title}: these are the actor's own fields, so there is nothing to migrate");
            if (earlier.Any(block => block.Reverse == reverse &&
                    block.Header.ToHashSet(StringComparer.Ordinal).SetEquals(header)))
                throw Error($"{title}: two blocks name the same fields");
            var (source, target) = reverse ? (own, header) : (header, own);

            Expect("as", "|");
            var from = Name();
            Expect(",");
            var to = Name();
            Expect("|");
            if (from == to || new[] { from, to }.Any(name => source.Contains(name) || target.Contains(name)))
                throw Error($"{title}: the two binders need names of their own");
            Expect("->", "{");
            var values = new ActorScalarExpression?[target.Count];
            var read = new HashSet<string>(StringComparer.Ordinal);
            var dropped = new HashSet<string>(StringComparer.Ordinal);
            while (!Take("}"))
            {
                if (Take("drop!") || (At().Text == "drop" && At(1).Text == "!"))
                {
                    if (Take("drop")) Expect("!");
                    if (!Take(from)) throw Error($"{title}: drop! takes a field of '{from}'");
                    var field = Member();
                    if (!source.Contains(field)) throw Error($"unknown actor field '{field}'");
                    if (!dropped.Add(field)) throw Error($"field '{field}' is dropped twice");
                }
                else if (Take(to))
                {
                    var field = Member();
                    var index = target.IndexOf(field);
                    if (index < 0) throw Error($"unknown actor field '{field}'");
                    if (values[index] is not null)
                        throw Error($"E_UPGRADE_STATE_DUPLICATED: field '{field}' is assigned twice");
                    Expect("=");
                    values[index] = Typed(Expression(name =>
                    {
                        if (name == "self") throw Error("actor state guard may not use self");
                        if (name != from) throw Error(Impure);
                        var old = Member();
                        if (!source.Contains(old)) throw Error($"unknown actor field '{old}'");
                        if (dropped.Contains(old))
                            throw Error($"E_UPGRADE_STATE_DUPLICATED: field '{old}' is read after drop!");
                        read.Add(old);
                        return ActorScalarExpression.Field(source.IndexOf(old));
                    }, block: true), false, $"migration of actor field '{field}'");
                }
                else throw Error($"E_UPGRADE_MIGRATE_IMPURE: a migration block may only assign fields of '{to}' " +
                    $"and drop! fields of '{from}'");
                Expect(";");
            }
            // Nothing disappears unless the source says so.
            foreach (var field in source)
                if (!(target.IndexOf(field) is >= 0 and var carried && values[carried] is null) &&
                    !read.Contains(field) && !dropped.Contains(field))
                    throw Error($"E_UPGRADE_FIELD_UNDISPOSED: {title}: field '{field}' is neither read nor " +
                        $"carried; use it or write 'drop! {from}.{field};'");
            for (var i = 0; i < values.Length; i++)
            {
                var field = target[i];
                values[i] ??= source.IndexOf(field) is >= 0 and var carried && !dropped.Contains(field)
                    ? ActorScalarExpression.Field(carried)
                    : !reverse && literals.Contains(field)
                        ? ActorScalarExpression.Int(fields[i].Literal!.Value)
                        : throw Error($"E_UPGRADE_FIELD_UNSOURCED: {title}: field '{field}' is neither assigned nor carried");
            }
            return new(reverse, header, values!);
        }

        // ---- expressions ----

        private bool _block;

        private ActorScalarExpression Expression(Func<string, ActorScalarExpression> name, bool block = false)
        {
            var outer = (_name, _block, _nodes);
            (_name, _block, _nodes) = (name, block, 0);
            try { return Or(); }
            finally { (_name, _block, _nodes) = outer; }
        }

        private FormatException NotArithmetic() => Error(_block ? Impure : "scalar actor: unsupported expression");

        private static ActorScalarExpression Typed(ActorScalarExpression value, bool isBool, string what) =>
            value.IsBool == isBool ? value : throw new FormatException(
                $"{what}: value has type {(value.IsBool ? "bool" : "int")} but expected {(isBool ? "bool" : "int")}");

        private ActorScalarExpression Node(string operation, bool operandsAreBool, bool isBool,
            params ActorScalarExpression[] operands)
        {
            if (++_nodes > MaxNodes) throw Error("scalar actor: expression is too large");
            foreach (var operand in operands) Typed(operand, operandsAreBool, $"operand of '{operation}'");
            return new(operation, isBool, 0, operands);
        }

        private ActorScalarExpression Or()
        {
            var left = And();
            while (Take("or") || Take("||")) left = Node("||", true, true, left, And());
            return left;
        }

        private ActorScalarExpression And()
        {
            var left = Comparison();
            while (Take("and") || Take("&&")) left = Node("&&", true, true, left, Comparison());
            return left;
        }

        private ActorScalarExpression Comparison()
        {
            var left = Sum();
            var operation = At().Text switch
            {
                "eq" or "==" => "==",
                "neq" or "!=" => "!=",
                "<" or "<=" or ">" or ">=" => At().Text,
                _ => null,
            };
            if (operation is null) return left;
            _at++;
            var right = Sum();
            return Node(operation, left.IsBool && operation is ("==" or "!="), true, left, right);
        }

        private ActorScalarExpression Sum()
        {
            var left = Product();
            while (At().Text is "+" or "-")
                left = Node(Take("+") ? "Add" : Take("-") ? "Sub" : "", false, false, left, Product());
            return left;
        }

        private ActorScalarExpression Product()
        {
            var left = Unary();
            while (Take("*")) left = Node("Mul", false, false, left, Unary());
            // int / int is not an int in AttoLang.
            if (At().Text == "/") throw Error("scalar actor: '/' does not give an int; use Integer.div_trunc");
            return left;
        }

        private ActorScalarExpression Unary()
        {
            if (++_depth > MaxDepth) throw Error("scalar actor: expression is nested too deeply");
            try
            {
                if (Take("!") || Take("not")) return Node("!", true, true, Unary());
                if (!Take("-")) return Primary();
                return At().Text is { Length: > 0 } digits && char.IsAsciiDigit(digits[0])
                    ? ActorScalarExpression.Int(Number(negative: true))
                    : Node("Neg", false, false, Unary());
            }
            finally { _depth--; }
        }

        private ActorScalarExpression Primary()
        {
            var text = At().Text;
            if (text.Length != 0 && char.IsAsciiDigit(text[0])) return ActorScalarExpression.Int(Number(negative: false));
            if (Take("("))
            {
                var inner = Or();
                Expect(")");
                return inner;
            }
            if (Take("true")) return new("literal", true, 1);
            if (Take("false")) return new("literal", true, 0);
            if (Take("if")) return Conditional();
            if (text == "Integer" && At(1).Text == ".")
            {
                var operation = At(2).Text switch
                {
                    "div_trunc" => "DivTrunc",
                    "rem" => "Rem",
                    "mod" => "Mod",
                    "bit_and" => "&",
                    "bit_or" => "|",
                    "bit_xor" => "^",
                    _ => throw NotArithmetic(),
                };
                _at += 3;
                Expect("(");
                var left = Or();
                Expect(",");
                var right = Or();
                Expect(")");
                return Node(operation, false, false, left, right);
            }
            if (!IsName(text) || (text != "self" && Reserved.Contains(text, StringComparer.Ordinal))) throw NotArithmetic();
            _at++;
            return _name(text);
        }

        private ActorScalarExpression Conditional()
        {
            var condition = Typed(Or(), true, "condition of 'if'");
            Expect("then");
            var yes = Or();
            ActorScalarExpression no;
            if (Take("elif")) no = Conditional();
            else
            {
                Expect("else");
                no = Or();
                Expect("fi");
            }
            if (++_nodes > MaxNodes) throw Error("scalar actor: expression is too large");
            return new("if", yes.IsBool, 0, condition, yes, Typed(no, yes.IsBool, "branch of 'if'"));
        }

        private long Number(bool negative)
        {
            var digits = At().Text.Replace("_", "", StringComparison.Ordinal);
            if (digits.Length == 0 || !digits.All(char.IsAsciiDigit) ||
                !long.TryParse((negative ? "-" : "") + digits, NumberStyles.AllowLeadingSign,
                    CultureInfo.InvariantCulture, out var value))
                throw Error("scalar actor: expected an int literal");
            _at++;
            return value;
        }
    }
}
