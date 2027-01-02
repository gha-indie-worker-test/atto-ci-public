// Port of select_arms_v1.rs (canonical source: atto-common-source,
// shared/select_arms_v1). Same source in, same bytes out, rejections included.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

internal sealed class SelectArmsError : Exception
{
    internal SelectArmsError(string code, string message, int line, int col)
        : base($"E_SELECT_ARMS_{code}: {message} at {line}:{col}") { }
}

internal sealed class SelectArmsV1
{
    private enum Ty { Int, Bool }
    private enum Kind { Word, Int, Sym, End }
    private enum Op { Lit, Flag, Local, Input, Selected, Neg, Not, Arith, Compare, And, Or, If }
    private enum Holds { Value, Channel, Future }

    private readonly record struct Token(Kind Kind, string Text, int Line, int Col, bool Joined);
    // C is the condition of If.
    private sealed record Expr(Op Op, string Text = "", int Id = 0, Ty Type = Ty.Int, bool Flag = false,
        Expr? A = null, Expr? B = null, Expr? C = null);
    private sealed record Channel(Ty Type, int Capacity, Queue<int> Queue);
    // Limit is how often the arm may win in one loop activation, Wins its counter.
    private sealed record Arm(List<int> Channels, int Take, Expr Body, int Limit, int Wins);
    private sealed record Input(string Name, Ty Type);
    private sealed record Code(string Text, SortedSet<int> Vars);
    private sealed record Typed(Code Code, long? Known, Ty Type);
    private sealed class Site
    {
        internal readonly List<Arm> Arms = new();
        internal Ty? Type;
        internal Arm? Winner;
        internal int?[] Taken = [];
        // First always scans from the top. Otherwise the scan starts at Turn.
        internal bool First;
        // Live counts the arms before the default.
        internal int Turn, Live;
    }
    private sealed record Slot(Holds Holds, int Id, Ty Type = Ty.Int, int Line = 0, int Col = 0, int Nest = 0, bool Mutable = false) { internal bool Used; }
    // One run of a loop. Names from From on belong to the current pass.
    private sealed record Activation(int From) { internal readonly Dictionary<int, int> Counters = new(); }
    private enum Exit { None, Continue, Break }
    private sealed record Scope(List<Input> Inputs, bool Partial) { internal SortedSet<int> Proven = new(); }

    private static readonly HashSet<string> Wide = [">>", "<<", "->", "=>", "&&", "||", "==", "!=", "<=", ">="];
    private static readonly string[] Comparisons = ["==", "!=", "<=", ">=", "<", ">"];
    private static readonly HashSet<string> Reserved = ["pub", "susp", "suspends", "fnc", "int", "i64", "int64", "bool",
        "if", "then", "else", "fi", "true", "false", "val", "let", "const", "mut", "select", "await", "writech", "readch",
        "return", "nb", "try", "do", "Channel", "Future", "over", "end", "default",
        "loop", "while", "for", "break", "continue", "set"];
    private static readonly Dictionary<string, ulong> Units = new() { ["ns"] = 1, ["us"] = 1_000, ["ms"] = 1_000_000,
        ["s"] = 1_000_000_000, ["m"] = 60_000_000_000, ["h"] = 3_600_000_000_000 };
    private const ulong Max = long.MaxValue;
    private static readonly System.Globalization.CultureInfo Invariant = System.Globalization.CultureInfo.InvariantCulture;

    private readonly List<Token> tokens;
    private readonly Dictionary<string, Slot> slots = new(StringComparer.Ordinal);
    private readonly List<Channel> channels = new();
    private readonly List<Site> sites = new();
    private readonly List<string> helpers = new();
    private readonly StringBuilder body = new();
    private Scope? scope;
    private int at, depth, operators, values, steps;
    // What each stored value computes, or null after an overflow.
    private readonly List<long?> computed = new();
    // Declared names in order, so that a loop pass can drop its own.
    private readonly List<string> names = new();
    private readonly List<int> counters = new();
    private readonly List<Activation> loops = new();
    // Dry means check only: no commits, writes or output.
    private bool dry, selects;
    // Inside a guard, where a bare > closes the policy list.
    private bool angle;

    private SelectArmsV1(List<Token> tokens) { this.tokens = tokens; }

    /// <summary>Checks the source and lowers it to scalar Atto, or throws SelectArmsError.</summary>
    internal static string Lower(string source) => new SelectArmsV1(Lex(source)).Program();

    private static bool Letter(char c) => c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_';
    private static bool Digit(char c) => c is >= '0' and <= '9';

    private static List<Token> Lex(string source)
    {
        // One char per UTF-8 byte, so columns match the native ports.
        string b = Encoding.Latin1.GetString(Encoding.UTF8.GetBytes(source));
        if (b.Length > 65536) throw new SelectArmsError("LIMIT", "source exceeds 65536 bytes", 1, 1);
        var result = new List<Token>();
        int i = 0, line = 1, start = 0, last = -1;
        while (i < b.Length)
        {
            char c = b[i];
            int col = i - start + 1;
            if (c == '\n') { i++; line++; start = i; continue; }
            if (c is ' ' or '\t' or '\r') { i++; continue; }
            if (c == '/' && i + 1 < b.Length && b[i + 1] == '/')
            {
                while (i < b.Length && b[i] != '\n') i++;
                continue;
            }
            int from = i;
            var kind = Kind.Sym;
            if (Letter(c)) { while (i < b.Length && (Letter(b[i]) || Digit(b[i]))) i++; kind = Kind.Word; }
            else if (Digit(c)) { while (i < b.Length && (Digit(b[i]) || b[i] == '_')) i++; kind = Kind.Int; }
            else if (i + 1 < b.Length && Wide.Contains(b.Substring(i, 2))) i += 2;
            else if ("(){}<>,;:.=+-*!^".Contains(c)) i++;
            else throw new SelectArmsError("SYNTAX", "unsupported character", line, col);
            string text = b[from..i];
            if (text is "and" or "or") { kind = Kind.Sym; text = text == "and" ? "&&" : "||"; }
            result.Add(new(kind, text, line, col, from == last));
            last = i;
        }
        result.Add(new(Kind.End, "", line, b.Length - start + 1, false));
        return result;
    }

    private static Ty TypeOf(Expr e) => e.Op switch
    {
        Op.Lit or Op.Neg or Op.Arith => Ty.Int,
        Op.Local or Op.Input => e.Type,
        Op.If => TypeOf(e.A!),
        _ => Ty.Bool,
    };
    private static SortedSet<int> Join(params SortedSet<int>[] sets) => new(sets.SelectMany(s => s));
    // Ordinals proven present when `e` evaluates to `value`.
    private static SortedSet<int> Facts(Expr e, bool value) => e.Op switch
    {
        Op.Selected when value => [e.Id],
        Op.Not => Facts(e.A!, !value),
        Op.And when value => Join(Facts(e.A!, true), Facts(e.B!, true)),
        Op.Or when !value => Join(Facts(e.A!, false), Facts(e.B!, false)),
        _ => [],
    };

    private Token Now => tokens[at];
    private bool NextIs(int ahead, string text)
    {
        var t = tokens[Math.Min(at + ahead, tokens.Count - 1)];
        return t.Kind != Kind.End && t.Kind != Kind.Int && t.Text == text;
    }
    private bool Is(string text) => NextIs(0, text);
    private bool Any(params string[] words) => words.Any(Is);
    private bool Eat(string text) { bool found = Is(text); if (found) at++; return found; }
    private SelectArmsError FailAt(int where, string code, string message) => new(code, message, tokens[where].Line, tokens[where].Col);
    private SelectArmsError Fail(string code, string message) => FailAt(at, code, message);
    // Two symbols written without a space, such as `+=` or `..`.
    private bool Pair(string a, string b)
    {
        bool found = Is(a) && NextIs(1, b) && tokens[at + 1].Joined;
        if (found) at += 2;
        return found;
    }
    private void Need(params string[] words) { foreach (string w in words) if (!Eat(w)) throw Fail("SYNTAX", "expected " + w); }
    private string Name()
    {
        if (Now.Kind != Kind.Word || Now.Text == "_" || Reserved.Contains(Now.Text)) throw Fail("SYNTAX", "expected a name");
        return tokens[at++].Text;
    }
    private void Enter() { if (++depth > 64) throw Fail("LIMIT", "nesting exceeds 64"); }
    private void Operator()
    {
        if (++operators > 256) throw Fail("LIMIT", "expression exceeds 256 operators");
        at++;
    }
    private ulong Number(ulong max, string code)
    {
        if (Now.Kind != Kind.Int) throw Fail("SYNTAX", "expected an integer literal");
        ulong n = 0;
        foreach (char c in Now.Text)
        {
            if (c == '_') continue;
            ulong digit = (ulong)(c - '0');
            if (n > (max - Math.Min(digit, max)) / 10) throw Fail(code, "integer out of range");
            n = n * 10 + digit;
        }
        at++;
        return n;
    }
    private Ty? TryType() => Eat("int") || Eat("i64") || Eat("int64") ? Ty.Int : Eat("bool") ? Ty.Bool : null;
    private Ty ScalarType() => TryType() ?? throw Fail("TYPE", "expected int or bool");
    private Ty TypeArgument() { Need("<"); var t = ScalarType(); Need(">"); return t; }
    private void ExpectType(int where, Ty got, Ty want)
    {
        if (got != want) throw FailAt(where, "TYPE", $"expected {(want == Ty.Int ? "int" : "bool")}, got {(got == Ty.Int ? "int" : "bool")}");
    }

    private Expr ParseExpr()
    {
        Enter();
        var left = Conjunction();
        while (Is("||")) left = Logic(left, false);
        depth--;
        return left;
    }
    private Expr Conjunction()
    {
        var left = Comparison();
        while (Is("&&")) left = Logic(left, true);
        return left;
    }
    private Expr Logic(Expr left, bool and)
    {
        int where = at;
        Operator();
        ExpectType(where, TypeOf(left), Ty.Bool);
        // The right side runs only when the left side did not decide.
        var saved = Assume(left, and);
        int start = at;
        var right = and ? Comparison() : Conjunction();
        Restore(saved);
        ExpectType(start, TypeOf(right), Ty.Bool);
        return new(and ? Op.And : Op.Or, A: left, B: right);
    }
    private SortedSet<int>? Assume(Expr e, bool value)
    {
        if (scope is null) return null;
        var saved = scope.Proven;
        scope.Proven = Join(saved, Facts(e, value));
        return saved;
    }
    private void Restore(SortedSet<int>? saved) { if (scope is not null && saved is not null) scope.Proven = saved; }
    private bool Relation(string op) => Is(op) && !(angle && op == ">");
    private Expr Comparison()
    {
        int start = at;
        var left = Sum();
        foreach (string op in Comparisons)
        {
            if (!Relation(op)) continue;
            Operator();
            int from = at;
            var right = Sum();
            if (op is not ("==" or "!=")) ExpectType(start, TypeOf(left), Ty.Int);
            ExpectType(from, TypeOf(right), TypeOf(left));
            if (Comparisons.Any(Relation)) throw Fail("SYNTAX", "comparisons do not chain");
            return new(Op.Compare, op, A: left, B: right);
        }
        return left;
    }
    private Expr Sum()
    {
        int start = at;
        var left = Product();
        while (Any("+", "-"))
        {
            string op = Now.Text;
            Operator();
            left = Arith(op, start, left, false);
        }
        return left;
    }
    private Expr Product()
    {
        int start = at;
        var left = Unary();
        while (Is("*")) { Operator(); left = Arith("*", start, left, true); }
        return left;
    }
    private Expr Arith(string op, int start, Expr left, bool tight)
    {
        int from = at;
        var right = tight ? Unary() : Product();
        ExpectType(start, TypeOf(left), Ty.Int);
        ExpectType(from, TypeOf(right), Ty.Int);
        return new(Op.Arith, op, A: left, B: right);
    }
    private Expr Unary()
    {
        Enter();
        Expr e;
        if (Eat("-"))
        {
            if (Now.Kind == Kind.Int)
            {
                ulong n = Number(Max + 1, "TYPE");
                e = new(Op.Lit, n == 0 ? "0" : "-" + n);
            }
            else
            {
                int from = at;
                var a = Unary();
                ExpectType(from, TypeOf(a), Ty.Int);
                e = new(Op.Neg, A: a);
            }
        }
        else if (Eat("!"))
        {
            int from = at;
            var a = Unary();
            ExpectType(from, TypeOf(a), Ty.Bool);
            e = new(Op.Not, A: a);
        }
        else e = Primary();
        depth--;
        return e;
    }
    private int FindInput(string name) => scope is null ? -1 : scope.Inputs.FindIndex(x => x.Name == name);
    private bool Unproven(int i) => scope!.Partial && !scope.Proven.Contains(i);
    private Slot Known(int where, string name) => slots.TryGetValue(name, out var slot) ? slot : throw FailAt(where, "SCOPE", "unknown name " + name);
    private Expr Primary()
    {
        if (Now.Kind == Kind.Int) return new(Op.Lit, Number(Max, "TYPE").ToString(Invariant));
        if (Eat("true")) return new(Op.Flag, Flag: true);
        if (Eat("false")) return new(Op.Flag);
        if (Eat("("))
        {
            bool outer = angle;
            angle = false;
            var e = ParseExpr();
            angle = outer;
            Need(")");
            return e;
        }
        if (Eat("if"))
        {
            var c = Condition();
            Need("then");
            var saved = Assume(c, true);
            var a = ParseExpr();
            Restore(saved);
            Need("else");
            saved = Assume(c, false);
            int from = at;
            var b = ParseExpr();
            Restore(saved);
            ExpectType(from, TypeOf(b), TypeOf(a));
            Need("fi");
            return new(Op.If, A: a, B: b, C: c);
        }
        if (Any("await", "select", "readch")) throw Fail("UNSUPPORTED", "await, select and readch must be a whole initializer");
        if (Is("selected") && NextIs(1, "("))
        {
            at += 2;
            int spot = at, k = FindInput(Name());
            Need(")");
            if (k >= 0 && Unproven(k)) return new(Op.Selected, Id: k);
            throw FailAt(spot, "UNPROVEN", "selected() needs an unresolved binding of this arm");
        }
        int where = at;
        string name = Name();
        int i = FindInput(name);
        if (i >= 0)
        {
            if (Unproven(i)) throw FailAt(where, "UNPROVEN", $"{name} may be absent, guard it with selected({name})");
            return new(Op.Input, Id: i, Type: scope!.Inputs[i].Type);
        }
        var slot = Known(where, name);
        if (slot.Holds != Holds.Value) throw FailAt(where, "TYPE", name + " is not an int or bool value");
        return new(Op.Local, Id: slot.Id, Type: slot.Type);
    }
    private Expr Condition()
    {
        int from = at;
        var e = ParseExpr();
        ExpectType(from, TypeOf(e), Ty.Bool);
        return e;
    }
    private Expr Block()
    {
        Enter();
        Expr e;
        if (Eat("return") || Eat("^")) { e = ParseExpr(); Need(";"); }
        else if (Eat("if"))
        {
            var c = Condition();
            Need("then");
            var saved = Assume(c, true);
            var a = Block();
            Restore(saved);
            bool hasElse = Eat("else");
            if (!hasElse) Need("fi");
            saved = Assume(c, false);
            int from = at;
            var b = Block();
            Restore(saved);
            ExpectType(from, TypeOf(b), TypeOf(a));
            if (hasElse) Need("fi");
            e = new(Op.If, A: a, B: b, C: c);
        }
        else throw Fail("SYNTAX", "arm block must end every path with ^ value or return value");
        depth--;
        return e;
    }

    private void Duration()
    {
        int where = at;
        ulong n = Number(Max, "POLICY");
        if (!Now.Joined || !Units.TryGetValue(Now.Text, out ulong scale))
            throw FailAt(where, "POLICY", "duration needs a unit: ns, us, ms, s, m or h");
        at++;
        if (n == 0 || n > Max / scale) throw FailAt(where, "POLICY", "duration out of range");
    }
    // Group is null without a combination, otherwise the count to take; 0 means
    // every input. Limit is how often the arm may win in one loop activation.
    private (int? Group, int Limit) Policies(bool once)
    {
        int? group = null;
        int usual = once ? 1 : int.MaxValue;
        if (!Eat("<")) return (group, usual);
        int open = at;
        var seen = new Dictionary<string, int>(StringComparer.Ordinal);
        do
        {
            int where = at;
            string key = Now.Text;
            if (Now.Kind != Kind.Word) throw Fail("POLICY", "expected an arm policy");
            at++;
            bool combination = key is "all" or "any" or "quorum";
            if (seen.ContainsKey(key)) throw FailAt(where, "POLICY", "duplicate policy " + key);
            if (combination && group is not null) throw FailAt(where, "POLICY", "use one of all, any or quorum");
            if ((key == "count" && !once) || (key == "limit" && once)) throw FailAt(where, "POLICY", "once takes count, other arms take limit");
            if (loops.Count > 0 && (key is "rl" or "cooldown"))
                throw FailAt(where, "UNSUPPORTED", key + " in a loop depends on time, which this profile does not know");
            int n = 0;
            if (key is "quorum" or "limit" or "count" or "rl" or "burst")
            {
                Need("=");
                n = (int)Number(int.MaxValue, "POLICY");
                if (n == 0) throw FailAt(where, "POLICY", key + " must be positive");
            }
            else if (key is "per" or "cooldown") { Need("="); Duration(); }
            else if (key == "guard") { Need("="); n = Guard(); }
            else if (!combination) throw FailAt(where, "POLICY", "unknown policy " + key);
            if (combination) group = key == "all" ? 0 : key == "any" ? 1 : n;
            seen[key] = n;
        } while (Eat(","));
        Need(">");
        int rl = seen.GetValueOrDefault("rl");
        if (rl == 0 && (seen.ContainsKey("per") || seen.ContainsKey("burst"))) throw FailAt(open, "POLICY", "per and burst require rl");
        if (seen.GetValueOrDefault("burst") > rl) throw FailAt(open, "POLICY", "burst cannot exceed rl");
        if (seen.GetValueOrDefault("guard", 1) == 0) return (group, 0);
        return (group, seen.TryGetValue("count", out int limit) || seen.TryGetValue("limit", out limit) ? limit : usual);
    }
    // The value of a guard, read once when the select starts.
    private int Guard()
    {
        operators = 0;
        angle = true;
        int where = at;
        var e = ParseExpr();
        angle = false;
        if (TypeOf(e) != Ty.Bool) throw FailAt(where, "TYPE", "a guard is a bool, and a comparison with > needs parentheses");
        return (int)Decide(where, e, "guard is not known");
    }
    private int FindChannel()
    {
        int where = at;
        string name = Name();
        var slot = Known(where, name);
        if (slot.Holds != Holds.Channel) throw FailAt(where, "TYPE", name + " is not a Channel");
        return slot.Id;
    }
    private (int From, int Id) Receive(List<Input> inputs)
    {
        bool legacy = Eat("readch");
        if (Any("await", "writech")) throw Fail("UNSUPPORTED", "only channel receives are in this profile");
        int from = at, id = FindChannel();
        var type = channels[id].Type;
        if (Is("<<")) throw Fail("UNSUPPORTED", "only channel receives are in this profile");
        Need(legacy ? ":" : ">>");
        if (Eat("_")) { inputs.Add(new("", type)); return (from, id); }
        if (Is("const") && !legacy) throw Fail("SYNTAX", "a received value binds with val or let");
        bool bound = Eat("val") || Eat("let") || (legacy && Eat("const"));
        if (!bound && !legacy) throw Fail("SYNTAX", "expected val, let or _");
        int typeAt = at;
        var declared = TryType();
        int nameAt = at;
        string name = Name();
        if (declared is null && !legacy && Eat(":")) { typeAt = at; declared = ScalarType(); }
        if (declared is Ty want) ExpectType(typeAt, want, type);
        if (slots.ContainsKey(name) || inputs.Any(x => x.Name == name)) throw FailAt(nameAt, "SCOPE", name + " is already declared");
        inputs.Add(new(name, type));
        return (from, id);
    }
    private Expr ArmBody(Scope inner)
    {
        if (Is("=>")) throw Fail("SYNTAX", "select arms use ->");
        Need("->");
        scope = inner;
        operators = 0;
        bool braced = Eat("{");
        var result = braced ? Block() : ParseExpr();
        scope = null;
        if (braced) Need("}");
        return result;
    }
    private int Select()
    {
        int start = at;
        Need("select");
        if (Any("(", "from", "live", "random")) throw Fail("UNSUPPORTED", "counted, random and dynamic selection are not in this profile");
        var site = new Site();
        if (Is("<"))
        {
            if (NextIs(1, "void")) throw Fail("UNSUPPORTED", "select<void> is not in this profile");
            site.Type = TypeArgument();
        }
        site.First = Eat("first");
        if (!site.First) Eat("fair");
        string close = Eat("over") ? "end" : "}";
        if (close == "}") Need("{");
        bool fallback = false;
        int endpoints = 0;
        while (!Is(close))
        {
            if (fallback) throw Fail("SYNTAX", "default must be the last arm");
            int where = at, take = 0;
            if (site.Arms.Count >= 64) throw Fail("LIMIT", "select exceeds 64 arms");
            var sources = new List<int>();
            var inputs = new List<Input>();
            bool partial = false;
            int limit = int.MaxValue;
            if (Eat("default")) { Eat(":"); fallback = true; }
            else
            {
                bool once = Is("once");
                if (!Any("case", "when", "upon", "ready", "once")) throw Fail("SYNTAX", "expected case, when, upon, ready, once or default");
                at++;
                (int? group, limit) = Policies(once);
                if (group is null && Is("(")) throw Fail("GROUP", "a combination needs all, any or quorum=N");
                if (group is not null) Need("(");
                do
                {
                    var (from, id) = Receive(inputs);
                    if (sources.Contains(id)) throw FailAt(from, "GROUP", "a combination cannot repeat a channel");
                    sources.Add(id);
                    endpoints++;
                    if (sources.Count > 16) throw FailAt(from, "LIMIT", "combination exceeds 16 inputs");
                    if (endpoints > 256) throw FailAt(from, "LIMIT", "select exceeds 256 inputs");
                } while (group is not null && Eat(","));
                take = sources.Count;
                if (group is int count)
                {
                    Need(")");
                    if (sources.Count < 2) throw FailAt(where, "GROUP", "a combination needs at least two inputs");
                    if (count > sources.Count) throw FailAt(where, "GROUP", "quorum exceeds the number of inputs");
                    if (count > 0) take = count;
                    partial = take < sources.Count;
                }
            }
            var result = ArmBody(new(inputs, partial));
            if (site.Type is Ty want) ExpectType(where, TypeOf(result), want); else site.Type = TypeOf(result);
            site.Arms.Add(new(sources, take, result, limit, Counter(where)));
            bool ended = tokens[at - 1].Text == "}";
            if (!Eat(";") && !Eat(",") && !ended && !Is(close)) throw Fail("SYNTAX", "expected ; or , between arms");
        }
        at++;
        if (site.Arms.Count == 0) throw FailAt(start, "SYNTAX", "select needs at least one arm");
        selects = true;
        site.Turn = Counter(start);
        site.Live = site.Arms.Count - (fallback ? 1 : 0);
        sites.Add(site);
        Commit(site);
        return sites.Count - 1;
    }
    // The commit counter of an arm, or the turn of a select. The nearest loop
    // activation owns it, so every pass through that loop shares it.
    private int Counter(int key)
    {
        var home = loops.Count > 0 ? loops[^1].Counters : null;
        if (home is not null && home.TryGetValue(key, out int id)) return id;
        counters.Add(0);
        if (home is not null) home[key] = counters.Count - 1;
        return counters.Count - 1;
    }
    // First arm, from this select's turn on, that is under its limit and can take
    // all it needs. A group takes its first ready inputs in source order, or nothing.
    private void Commit(Site site)
    {
        if (dry || site.Winner is not null) return;
        int turn = site.First ? 0 : counters[site.Turn];
        for (int n = 0; n < site.Arms.Count; n++)
        {
            int index = n < site.Live ? (turn + n) % site.Live : n;
            var arm = site.Arms[index];
            if (counters[arm.Wins] >= arm.Limit) continue;
            int left = arm.Take;
            var chosen = new bool[arm.Channels.Count];
            for (int k = 0; k < chosen.Length; k++)
                if (left > 0 && channels[arm.Channels[k]].Queue.Count > 0) { chosen[k] = true; left--; }
            if (left > 0) continue;
            site.Taken = new int?[chosen.Length];
            for (int k = 0; k < chosen.Length; k++)
                if (chosen[k]) site.Taken[k] = channels[arm.Channels[k]].Queue.Dequeue();
            if (index < site.Live) { counters[arm.Wins]++; counters[site.Turn] = index + 1; }
            site.Winner = arm;
            return;
        }
    }

    private static string List(string prefix, SortedSet<int> vars) => string.Join(", ", vars.Select(v => $"{prefix}s{v}"));
    private Code Helper(string text, SortedSet<int> vars)
    {
        if (helpers.Count >= 1024) throw Fail("LIMIT", "lowering exceeds 1024 helpers");
        if (vars.Count > 8) throw Fail("LIMIT", "conditional captures more than 8 values");
        string h = "h" + helpers.Count;
        helpers.Add($"fnc {h}({List("int ", vars)}): int {{\n{text}}}\n");
        return new($"{h}({List("", vars)})", vars);
    }
    private Code Share(Code c) => !c.Text.Contains(' ') || c.Text[0] == 'h' ? c : Helper($"  return {c.Text};\n", c.Vars);
    private Code Branch(Code l, string op, Code r, Code yes, Code no) =>
        Helper($"  if {l.Text} {op} {r.Text} then return {yes.Text}; fi\n  return {no.Text};\n", Join(l.Vars, r.Vars, yes.Vars, no.Vars));
    private Code Choose(Expr e, int?[] taken, Code yes, Code no)
    {
        switch (e.Op)
        {
            case Op.Flag: return e.Flag ? yes : no;
            case Op.Selected: return taken[e.Id] is not null ? yes : no;
            case Op.Not: return Choose(e.A!, taken, no, yes);
            case Op.And: { no = Share(no); var inner = Choose(e.B!, taken, yes, no); return Choose(e.A!, taken, inner, no); }
            case Op.Or: { yes = Share(yes); var inner = Choose(e.B!, taken, yes, no); return Choose(e.A!, taken, yes, inner); }
            case Op.If:
                {
                    yes = Share(yes);
                    no = Share(no);
                    var then = Choose(e.A!, taken, yes, no);
                    var other = Choose(e.B!, taken, yes, no);
                    return Choose(e.C!, taken, then, other);
                }
            case Op.Compare:
                {
                    var l = Value(e.A!, taken);
                    var r = Value(e.B!, taken);
                    return e.Text switch
                    {
                        "!=" => Branch(l, "==", r, no, yes),
                        "<=" => Branch(l, ">", r, no, yes),
                        ">=" => Branch(l, "<", r, no, yes),
                        _ => Branch(l, e.Text, r, yes, no),
                    };
                }
            default: return Branch(Value(e, taken), "==", new("1", []), yes, no);
        }
    }
    // The int literal for n. Negative literals are spelled as a subtraction.
    private static string Literal(long n) => n >= 0 ? n.ToString(Invariant)
        : n == long.MinValue ? "(0 - 9223372036854775807 - 1)" : $"(0 - {-n})";
    private static Code Held(int id) => new("s" + id, [id]);
    private Code Value(Expr e, int?[] taken)
    {
        switch (e.Op)
        {
            case Op.Lit: return new(Literal(long.Parse(e.Text, Invariant)), []);
            case Op.Local: return Held(e.Id);
            case Op.Input: return taken[e.Id] is int id ? Held(id) : new("0", []);
            case Op.Neg: { var a = Value(e.A!, taken); return new($"(0 - {a.Text})", a.Vars); }
            case Op.Arith:
                {
                    var a = Value(e.A!, taken);
                    var b = Value(e.B!, taken);
                    // A left operand of the same precedence needs no parentheses of its own, so a
                    // long sum stays shallow.
                    bool chain = e.A!.Op == Op.Arith && e.A.Text == "*" == (e.Text == "*");
                    string left = chain ? a.Text[1..^1] : a.Text;
                    return new($"({left} {e.Text} {b.Text})", Join(a.Vars, b.Vars));
                }
            case Op.If: { var a = Value(e.A!, taken); var b = Value(e.B!, taken); return Choose(e.C!, taken, a, b); }
            default: return Choose(e, taken, new("1", []), new("0", []));
        }
    }
    // What e computes, with a bool as 0 or 1, or null when it overflows. Only loop
    // exits and ranges use this. The guest still computes every value.
    private long? Evaluate(Expr e, int?[] taken)
    {
        static long Flag(bool b) => b ? 1 : 0;
        switch (e.Op)
        {
            case Op.Lit: return long.Parse(e.Text, Invariant);
            case Op.Flag: return Flag(e.Flag);
            case Op.Local: return computed[e.Id];
            case Op.Input: return taken[e.Id] is int id ? computed[id] : 0;
            case Op.Selected: return Flag(taken[e.Id] is not null);
            case Op.If: return Evaluate(e.C!, taken) is long c ? Evaluate(c != 0 ? e.A! : e.B!, taken) : null;
        }
        if (Evaluate(e.A!, taken) is not long a) return null;
        if (e.Op == Op.Not) return Flag(a == 0);
        if ((e.Op == Op.And && a == 0) || (e.Op == Op.Or && a != 0)) return a;
        long? right = e.Op == Op.Neg ? 0 : Evaluate(e.B!, taken);
        if (right is not long b || e.Op is Op.And or Op.Or) return right;
        if (e.Op == Op.Compare)
            return Flag(e.Text switch { "==" => a == b, "!=" => a != b, "<=" => a <= b, ">=" => a >= b, "<" => a < b, _ => a > b });
        try { return checked(e.Op == Op.Neg ? -a : e.Text switch { "+" => a + b, "-" => a - b, _ => a * b }); }
        catch (OverflowException) { return null; }
    }
    private Typed Lower(Expr? e, int?[] taken, Ty type) =>
        dry ? new(new("0", []), null, type) : new(Value(e!, taken), Evaluate(e!, taken), type);
    private int Store(Typed value)
    {
        if (dry) return 0;
        body.Append($"  val int s{values} = {value.Code.Text};\n");
        computed.Add(value.Known);
        return values++;
    }

    private Typed Initializer()
    {
        if (!Is("await")) { var e = ParseExpr(); return Lower(e, [], TypeOf(e)); }
        int where = at++;
        Site site;
        if (Is("select")) site = sites[Select()];
        else
        {
            int from = at;
            string name = Name();
            var slot = Known(from, name);
            if (slot.Holds != Holds.Future) throw FailAt(from, "TYPE", name + " is not a Future");
            if (slot.Nest != loops.Count) throw FailAt(from, "SCOPE", name + " would be awaited on every pass of this loop");
            if (slot.Used) throw FailAt(from, "SCOPE", name + " was already awaited");
            slot.Used = true;
            site = sites[slot.Id];
        }
        if (dry) return Lower(null, [], site.Type!.Value);
        if (site.Winner is null && site.Arms.All(arm => counters[arm.Wins] >= arm.Limit))
            throw FailAt(where, "EXHAUSTED", site.Arms.Any(arm => arm.Limit == 0)
                ? "every arm of this select has a false guard or has reached its limit" : "every arm of this select has reached its limit");
        if (site.Winner is null) throw FailAt(where, "NEVER_READY", "no arm of this select can ever commit");
        return Lower(site.Winner.Body, site.Taken, site.Type!.Value);
    }
    private string Fresh()
    {
        int where = at;
        string name = Name();
        return slots.ContainsKey(name) ? throw FailAt(where, "SCOPE", name + " is already declared") : name;
    }
    private void Bind(string name, Slot slot) { slots.Add(name, slot); names.Add(name); }
    // Every Future declared since start must have been awaited.
    private void Settled(int start)
    {
        foreach (string name in names.Skip(start))
            if (slots[name] is { Holds: Holds.Future, Used: false } s) throw new SelectArmsError("UNUSED_FUTURE", "this Future is never awaited", s.Line, s.Col);
    }
    private void Declare()
    {
        bool constant = Eat("const"), writable = !constant || Eat("mut");
        bool mutable = !constant && !Eat("val");
        if (mutable) Need("let");
        if (Is("Channel"))
        {
            if (!writable) throw Fail("TYPE", "a Channel binds with val");
            at++;
            var type = TypeArgument();
            string channel = Fresh();
            Need("=", "Channel", ".", "new");
            int where = at;
            ExpectType(where + 1, TypeArgument(), type);
            Need("(");
            if (Now.Text == "0") throw Fail("UNSUPPORTED", "unbuffered channels are not in this profile");
            int capacity = (int)Number(256, "LIMIT");
            Need(")");
            Bind(channel, new(Holds.Channel, channels.Count));
            channels.Add(new(type, capacity, new()));
            return;
        }
        bool future = Eat("Future");
        Ty? declared = !future ? TryType() : Is("<") ? TypeArgument() : null;
        var named = Now;
        string name = Fresh();
        if (declared is null && !future && Eat(":")) declared = ScalarType();
        Need("=");
        if (Any("nb", "try", "do")) throw WaitMode();
        int from = at;
        if (Is("select") && (future || declared is null))
        {
            int id = Select();
            if (declared is Ty result) ExpectType(from, sites[id].Type!.Value, result);
            Bind(name, new(Holds.Future, id, Line: named.Line, Col: named.Col, Nest: loops.Count));
            return;
        }
        if (future) throw Fail("TYPE", "a Future is initialized by select");
        if (Is("select")) throw Fail("TYPE", "select yields a Future, use await select");
        var value = Initializer();
        if (declared is Ty want) ExpectType(from, value.Type, want);
        Bind(name, new(Holds.Value, Store(value), value.Type, Mutable: mutable));
    }
    private SelectArmsError WaitMode() => Is("nb")
        ? Fail("SYNTAX", "nb select is retired, use select or await select")
        : Fail("UNSUPPORTED", "try select and do select are not in this profile");
    // `++` or `--`, as the operator it applies.
    private string? Counting() => Pair("+", "+") ? "+" : Pair("-", "-") ? "-" : null;
    private void Assign()
    {
        string? by = Counting();
        int where = at;
        string name = Name();
        var slot = Known(where, name);
        if (!slot.Mutable) throw FailAt(where, "TYPE", name + " is not a let value");
        by ??= Counting();
        Typed value;
        if (by is null && Pair("<", "-"))
        {
            int from = at;
            value = Initializer();
            ExpectType(from, value.Type, slot.Type);
        }
        else
        {
            ExpectType(where, slot.Type, Ty.Int);
            Expr right = new(Op.Lit, "1");
            if (by is null)
            {
                by = new[] { "+", "-", "*" }.FirstOrDefault(op => Pair(op, "="));
                if (by is null) throw Fail("SYNTAX", "set needs <-, +=, -=, *=, ++ or --");
                int from = at;
                var given = Initializer();
                ExpectType(from, given.Type, Ty.Int);
                right = new(Op.Local, Id: Store(given));
            }
            value = Lower(new(Op.Arith, by, A: new(Op.Local, Id: slot.Id), B: right), [], Ty.Int);
        }
        int id = Store(value);
        if (!dry) slots[name] = slot with { Id = id };
    }

    // The value a loop depends on. A dry pass only checks, so any value will do.
    private long Decide(int where, Expr e, string problem = "loop cannot be followed") => dry ? 0
        : Evaluate(e, []) ?? throw FailAt(where, "UNSUPPORTED", "this value overflows, so the " + problem);
    private long Bound()
    {
        int where = at;
        var e = ParseExpr();
        ExpectType(where, TypeOf(e), Ty.Int);
        return Decide(where, e);
    }
    private void Step()
    {
        if (!dry && ++steps > 256)
            throw Fail("LIMIT", loops.Count > 0 ? "loops run more than 256 statements" : "main exceeds 256 statements");
    }
    // A loop is checked once without effects, then followed pass by pass.
    private void Loop()
    {
        Enter();
        string word = Now.Text;
        bool outer = dry;
        int count = sites.Count;
        at++;
        string? name = null;
        long low = 0, high = 0;
        bool more = true;
        if (word == "for")
        {
            if (Now.Kind != Kind.Word || !NextIs(1, "in")) throw Fail("UNSUPPORTED", "only for name in start..end is in this profile");
            name = Fresh();
            at++;
            low = Bound();
            if (!Pair(".", ".")) throw Fail("SYNTAX", "expected ..");
            bool inclusive = Eat("=");
            high = Bound();
            more = inclusive ? low <= high : low < high;
            if (more && !inclusive) high--;
        }
        int start = at;
        dry = true;
        loops.Add(new(names.Count));
        Pass(start, word, name, low);
        loops.RemoveAt(loops.Count - 1);
        sites.RemoveRange(count, sites.Count - count);
        dry = outer;
        int after = at;
        if (word == "loop" && Is("while")) throw Fail("UNSUPPORTED", "loop with a trailing while is not in this profile, end the loop with ;");
        if (!dry)
        {
            loops.Add(new(names.Count));
            while (more && Pass(start, word, name, low))
            {
                more = name is null || low < high;
                if (more && name is not null) low++;
            }
            loops.RemoveAt(loops.Count - 1);
        }
        at = after;
        depth--;
    }
    // One pass through a loop. False when the loop ends here.
    private bool Pass(int start, string word, string? name, long n)
    {
        at = start;
        Step();
        operators = 0;
        if (word == "while")
        {
            var c = Condition();
            if (Decide(start, c) == 0 && !dry) return false;
        }
        bool open = Eat("do"), braced = Eat("{");
        if (!open && !braced) Need("{");
        int from = loops[^1].From;
        if (name is not null) Bind(name, new(Holds.Value, Store(new(new(Literal(n), []), n, Ty.Int))));
        var exit = Exit.None;
        while (exit == Exit.None && !(braced ? Is("}") : Any("end", "done"))) exit = Statement();
        if (exit == Exit.None) at++;
        Settled(from);
        foreach (string gone in names.Skip(from)) slots.Remove(gone);
        names.RemoveRange(from, names.Count - from);
        return exit != Exit.Break;
    }
    // `break;` or `continue;`, when this pass takes it.
    private Exit Leave(bool taken)
    {
        var exit = Is("break") ? Exit.Break : Exit.Continue;
        if (loops.Count == 0) throw Fail("SYNTAX", Now.Text + " outside a loop");
        at++;
        Need(";");
        Settled(loops[^1].From);
        return taken && !dry ? exit : Exit.None;
    }
    // Runs one statement and its separator.
    private Exit Statement()
    {
        Step();
        operators = 0;
        if (Any("loop", "while", "for")) { Loop(); Eat(";"); return Exit.None; }
        if (Any("break", "continue")) return Leave(true);
        if (Is("if") || (Is("do") && NextIs(1, "if")))
        {
            Eat("do");
            int from = ++at;
            var c = Condition();
            string close = Eat("{") ? "}" : "fi";
            if (close == "fi") Need("then");
            if (!Any("break", "continue")) throw Fail("UNSUPPORTED", "a statement if can only break or continue in this profile");
            var exit = Leave(Decide(from, c) != 0);
            Need(close);
            Eat(";");
            return exit;
        }
        if (loops.Count > 0 && Any("return", "^")) throw Fail("UNSUPPORTED", "return inside a loop is not in this profile, use break");
        Simple();
        Need(";");
        return Exit.None;
    }
    private void Simple()
    {
        if (Eat("set")) { Assign(); return; }
        if (Any("val", "const", "let")) { Declare(); return; }
        if (Is("await")) { Store(Initializer()); return; }
        if (Is("select")) throw Fail("UNUSED_FUTURE", "bind this Future or use await select");
        if (Any("nb", "try", "do")) throw WaitMode();
        int where = at, id;
        if (Eat("writech")) { id = FindChannel(); Need(","); }
        else if (NextIs(1, "<<")) { id = FindChannel(); at++; }
        else throw Fail("SYNTAX", "expected a declaration, write, await or return");
        int from = at;
        var e = ParseExpr();
        var channel = channels[id];
        ExpectType(from, TypeOf(e), channel.Type);
        if (dry) return;
        if (channel.Queue.Count >= channel.Capacity) throw FailAt(where, "WOULD_BLOCK", "this write can never complete, the channel is full");
        channel.Queue.Enqueue(Store(Lower(e, [], channel.Type)));
        foreach (var site in sites) Commit(site);
    }
    private string Program()
    {
        Eat("pub");
        if (!Eat("susp")) Need("suspends");
        Need("fnc", "main", "(", ")", ":");
        if (!(Eat("int") || Eat("i64") || Eat("int64"))) throw Fail("TYPE", "main returns int");
        Need("{");
        while (!Any("return", "^")) Statement();
        at++;
        operators = 0;
        int from = at;
        var result = Initializer();
        ExpectType(from, result.Type, Ty.Int);
        Need(";", "}");
        if (Now.Kind != Kind.End) throw Fail("SYNTAX", "expected the end of the file");
        if (!selects) throw Fail("SYNTAX", "main has no select");
        Settled(0);
        return string.Concat(helpers) + "pub fnc main(): int {\n" + body + $"  return {result.Code.Text};\n}}\n";
    }
}
