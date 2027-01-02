using System.Globalization;

namespace Atto.Cil.Compiler;

// Closed, immutable scalar aggregates. Integer arithmetic stays in the CIL
// expression tree. Booleans and Option literals are closed at specialization.
internal sealed class ClosedStructs(List<string> tokens, List<int> offsets, string source)
{
    private sealed record Value(string Type, long? Constant = null, Expression? Scalar = null,
        Value[]? Fields = null, bool Absent = false);
    internal const int MaxStructLocals = 1024;
    private sealed record Fallback(Value? Literal, int Start = -1, int End = -1);
    private sealed record Param(string Type, string Name, Fallback? Omitted = null, Value? OnNone = null);
    private sealed record Member(string Owner, string Name, List<Param> Params, string Result, int Body);
    private readonly Dictionary<string, List<Param>> owners = [];
    private readonly Dictionary<(string, string), Dictionary<string, Member>> groups = [];
    private readonly Dictionary<string, string> variables = [];
    private readonly HashSet<string> generic = [];
    private readonly HashSet<int> active = [];
    private readonly List<Statement> code = [];
    private int pos, work, depth, members;
    private bool checking;

    private string Current => tokens[pos];
    private CompilerError Error(string code, string why) => new(code, $"{why} at offset {offsets[pos]}");
    private void Charge()
    {
        if (++work > 262144) throw Error("E_SOURCE_LIMIT", "struct resolution budget");
    }
    private void Advance()
    {
        Charge();
        if (Current == "<eof>") throw Error("E_SYNTAX", "unexpected end of input");
        pos++;
    }
    private bool Eat(string word)
    {
        if (Current != word) return false;
        Advance();
        return true;
    }
    private void Need(string word)
    {
        if (!Eat(word)) throw Error("E_SYNTAX", "expected " + word);
    }
    private bool Pair(string a, string b) => Current == a && tokens[pos + 1] == b
        && offsets[pos] + a.Length == offsets[pos + 1];
    private string Name()
    {
        string n = Current;
        if (n.Length > 128 || !(char.IsAsciiLetter(n[0]) || n[0] == '_')
            || n.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '_')
            || Ores.Net.Compiler.PrimitiveSpelling.IsSized(n)
            || n is "int" or "bool" or "boolean" or "true" or "false" or "void" or "self"
                or "None" or "Some" or "Option" or "_" or "omit" or "main" or "constructor"
                or "define" or "with" or "pub" or "private" or "mtd" or "fnc" or "let" or "const"
                or "as" or "end" or "if" or "else" or "struct" or "return" or "Pointer" or "Arc"
                or "Mutex" or "Atomic" or "Weak" or "Rc" or "Channel" or "ActorRef" or "string"
                or "String" or "Record" or "Tuple" or "Result" or "List" or "Array")
            throw Error("E_SYNTAX", "nonreserved identifier required");
        Advance();
        return n;
    }
    private static bool Scalar(string t) => t is "int" or "bool";
    private static bool Option(string t) => t is "int?" or "bool?";
    private string Specialize(string n)
    {
        if (!generic.Contains(n)) return n;
        Need("<");
        string arg = Current;
        if (!Scalar(arg)) throw Error("E_TYPE", "scalar type argument required");
        Advance(); Need(">");
        return $"{n}<{arg}>";
    }
    private string ReadType()
    {
        if (Eat("int")) return "int";
        if (Eat("bool") || Eat("boolean")) return "bool";
        string n = Name();
        return variables.TryGetValue(n, out var t) ? t : Specialize(n);
    }
    private Value Require(Value v, string type)
    {
        if (v.Type != type) throw Error("E_TYPE", $"expected {type}, found {v.Type}");
        return v;
    }
    private Value Bind(Expression expr)
    {
        if (checking) return new("int");
        if (code.Count >= MaxStructLocals) throw Error("E_SOURCE_LIMIT", "struct scalar local limit");
        string name = "$field" + code.Count;
        code.Add(new LocalBinding(name, expr));
        return new("int", Scalar: new Arg(name));
    }
    private Value Constant()
    {
        if (Eat("true")) return new("bool", 1);
        if (Eat("false")) return new("bool", 0);
        bool minus = Eat("-");
        if (!long.TryParse((minus ? "-" : "") + Current, NumberStyles.AllowLeadingSign,
            CultureInfo.InvariantCulture, out long n)) throw Error("E_TYPE", "expected i64 literal");
        Advance();
        return new("int", n);
    }
    private Value Emit(Value v) => v.Type == "int" && v.Constant is long n ? Bind(new Literal(n)) : v;
    private Value OptionLiteral(string? type, bool bare)
    {
        if (Eat("None")) return new(type ?? "None");
        bool some = Eat("Some");
        if (some) Need("(");
        else if (!bare) throw Error("E_TYPE", "expected Some or None");
        var v = Constant();
        if (some) Need(")");
        var result = new Value(v.Type + "?", v.Constant);
        return type == null ? result : Require(result, type);
    }
    private Value Default(string type) => Option(type) ? OptionLiteral(type, true) : Require(Constant(), type);
    private Fallback CheckDefault(string type, List<Param> prior)
    {
        if (Option(type)) return new(Default(type));
        if (!Scalar(type)) throw Error("E_TYPE", "scalar default required");
        var env = prior.ToDictionary(f => f.Name, f => new Value(f.Type));
        int begin = pos;
        bool old = checking;
        checking = true;
        Require(Expr(env, false), type);
        checking = old;
        return new(null, begin, pos);
    }
    private Value EvaluateDefault(Param f, Dictionary<string, Value> bound)
    {
        var fallback = f.Omitted!;
        if (fallback.Literal is Value v) return v;
        int saved = pos;
        pos = fallback.Start;
        var value = Require(Expr(bound, false), f.Type);
        if (pos != fallback.End) throw Error("E_SYNTAX", "invalid default");
        pos = saved;
        return value;
    }
    private Param Parameter(List<Param> prior, bool formal, HashSet<string>? inferred = null)
    {
        if (prior.Count >= 32) throw Error("E_SOURCE_LIMIT", "parameter or field budget");
        string? name = null;
        bool optional = false;
        if (formal && pos + 1 < tokens.Count &&
            (tokens[pos + 1] == ":" || (tokens[pos + 1] == "?" && pos + 2 < tokens.Count && tokens[pos + 2] == ":")))
        {
            name = Name();
            optional = Eat("?");
            Need(":");
        }
        inferred?.Add(Current);
        string type;
        if (formal && Eat("Option"))
        {
            Need("<"); type = ReadType(); Need(">");
            if (!Scalar(type)) throw Error("E_TYPE", "scalar Option required");
            type += "?";
        }
        else
        {
            type = ReadType();
            if (formal && Scalar(type) && !Pair("?", "?") && Eat("?")) type += "?";
        }
        if (name == null)
        {
            name = Name();
            optional = formal && !Pair("?", "?") && !Pair("?", "=") && Eat("?");
        }
        if (prior.Any(f => f.Name == name)) throw Error("E_DUPLICATE", "duplicate slot");
        if (!formal) return new(type, name);
        Fallback? omitted = null;
        Value? none = null;
        if (Option(type) && (Pair("?", "=") || (Pair("?", "?") && tokens[pos + 2] != "=")))
        {
            Advance(); Advance();
            none = Default(type);
        }
        if (optional)
        {
            if (Pair("?", "?") && tokens[pos + 2] == "=" && offsets[pos + 2] == offsets[pos] + 2)
            {
                Advance(); Advance(); Advance();
                omitted = CheckDefault(type, prior);
            }
            else if (Option(type)) omitted = new(new Value(type));
            else throw Error("E_TYPE", "scalar omission requires a default");
        }
        return new(type, name, omitted, none);
    }

    private void Declaration()
    {
        if (!Eat("define"))
        {
            Need("constructor"); Need("("); var receiver = ReadType(); Need(")");
            Signature(receiver, "", [], true);
            return;
        }
        Eat("pub");
        if (!Eat("struct")) { ReadMember(null); return; }
        string owner = Name();
        if (owners.ContainsKey(owner) || generic.Contains(owner)) throw Error("E_DUPLICATE", "duplicate owner");
        if (!Eat("<")) { Shape(owner); return; }
        string variable = Name(); Need(">");
        if (owner == variable || owners.ContainsKey(variable) || generic.Contains(variable))
            throw Error("E_TYPE", "ambiguous type parameter");
        generic.Add(owner);
        int start = pos;
        foreach (string t in new[] { "int", "bool" })
        {
            pos = start;
            variables.Add(variable, t);
            Shape($"{owner}<{t}>");
            variables.Remove(variable);
        }
    }
    private void Shape(string owner)
    {
        if (owners.Count >= 32) throw Error("E_SOURCE_LIMIT", "owner budget");
        string close = Eat("as") ? "end" : "}";
        if (close == "}") Need("{");
        List<Param> fields = [];
        while (Current != close)
        {
            var f = Parameter(fields, false);
            if (!Scalar(f.Type) && !owners.ContainsKey(f.Type))
                throw Error("E_TYPE", "unknown or recursive field type");
            fields.Add(f);
            if (!Eat(";") && Current != close && !source.AsSpan(offsets[pos-1], offsets[pos]-offsets[pos-1]).Contains('\n'))
                throw Error("E_SYNTAX", "expected field separator");
        }
        Advance();
        owners.Add(owner, fields);
        if (Eat("with"))
        {
            Need("{");
            while (!Eat("}")) { Eat("pub"); ReadMember(owner); }
        }
    }
    private void ReadMember(string? owner)
    {
        bool constructor = Eat("constructor");
        if (!constructor) Need("mtd");
        if (owner == null) { Need("on"); owner = ReadType(); if (constructor) Eat("with"); }
        string name = constructor ? "" : Name();
        List<string> vars = [];
        if (!constructor && Eat("<"))
        {
            do
            {
                string v = Name();
                if (vars.Count == 2 || variables.ContainsKey(v) || owners.ContainsKey(v)
                    || generic.Contains(v) || vars.Contains(v))
                    throw Error("E_TYPE", "invalid scalar type parameter");
                vars.Add(v);
            } while (Eat(","));
            Need(">");
        }
        // Specialize at most four type vectors per declaration. An overlap
        // is a duplicate independent of declaration or source file order.
        int start = pos;
        for (int mask = 0; mask < 1 << vars.Count; mask++)
        {
            pos = start;
            for (int i = 0; i < vars.Count; i++) variables.Add(vars[i], (mask & (1 << i)) == 0 ? "int" : "bool");
            Signature(owner, name, vars, false);
            foreach (var v in vars) variables.Remove(v);
        }
    }
    private void Signature(string owner, string name, List<string> vars, bool explicitOwner)
    {
        if (++members > 128) throw Error("E_SOURCE_LIMIT", "member budget");
        Need("(");
        List<Param> ps = [];
        HashSet<string> inferred = [];
        if (!Eat(")"))
        {
            do { ps.Add(Parameter(ps, true, inferred)); } while (Eat(","));
            Need(")");
        }
        if (!inferred.IsSupersetOf(vars)) throw Error("E_TYPE", "uninferable type parameter");
        string result = owner;
        if (name != "")
        {
            Need(":"); result = ReadType();
            if (!Scalar(result)) throw Error("E_TYPE", "scalar method result required");
        }
        else if (explicitOwner) { Need(":"); Need("self"); }
        if (!groups.TryGetValue((owner, name), out var group)) groups.Add((owner, name), group = []);
        if (!group.TryAdd(string.Join(",", ps.Select(f => f.Type)), new(owner, name, ps, result, pos)))
            throw Error("E_DUPLICATE", "overlapping signatures");
        Need("{");
        int balance = 1;
        while (balance > 0)
        {
            if (Current == "{") balance++;
            if (Current == "}") balance--;
            Advance();
        }
    }

    private Value Product(string type, Value[] fields)
    {
        var layout = owners[type];
        if (fields.Length != layout.Count) throw Error("E_ARITY", "field count mismatch");
        for (int i = 0; i < fields.Length; i++) Require(fields[i], layout[i].Type);
        return new(type, Fields: fields);
    }
    private Value Assignments(string type, Dictionary<string, Value> env)
    {
        var layout = owners[type];
        var fields = new Value[layout.Count];
        while (Current != "}")
        {
            Need("self"); Need(".");
            string name = Name();
            int i = layout.FindIndex(f => f.Name == name);
            if (i < 0) throw Error("E_TYPE", "unknown field");
            if (fields[i] != null) throw Error("E_STRUCT_INIT", "duplicate initialization");
            Need("=");
            fields[i] = Require(Expr(env, false), layout[i].Type);
            if (!Eat(";") && Current != "}") throw Error("E_SYNTAX", "expected semicolon");
        }
        if (fields.Any(f => f == null)) throw Error("E_STRUCT_INIT", "missing initialization");
        return Product(type, fields);
    }
    private Value Body(Member m, Value receiver, Dictionary<string, Value> env)
    {
        int saved = pos;
        pos = m.Body;
        if (!active.Add(m.Body)) throw Error("E_STRUCT_INIT", "cyclic delegation");
        if (active.Count > 32) throw Error("E_SOURCE_LIMIT", "delegation depth");
        Need("{");
        Value result;
        if (m.Name != "")
        {
            env.Add("self", receiver);
            Need("return"); result = Expr(env, false); Need(";");
        }
        else if (Eat("constructor"))
        {
            result = Call(receiver, "", env, false);
            Need(";");
        }
        else if (Eat("if"))
        {
            Need("(");
            var v = Expr(env, false);
            bool condition;
            if (Eat("is")) { Need("omitted"); condition = v.Absent; }
            else if (Eat("=="))
            {
                if (!Option(v.Type)) throw Error("E_TYPE", "expected Option comparison");
                condition = v.Constant == OptionLiteral(v.Type, false).Constant;
            }
            else condition = Require(v, "bool").Constant == 1;
            Need(")");
            // Validate both arms before committing a closed branch to CIL.
            bool before = checking;
            checking = before || !condition;
            Need("{"); var yes = Assignments(m.Owner, env); Need("}");
            checking = before || condition;
            Need("else"); Need("{"); var no = Assignments(m.Owner, env); Need("}");
            checking = before;
            result = condition ? yes : no;
        }
        else result = Assignments(m.Owner, env);
        Need("}");
        Require(result, m.Result);
        active.Remove(m.Body);
        pos = saved;
        return result;
    }

    private Value Call(Value receiver, string method, Dictionary<string, Value> env, bool main)
    {
        if (!groups.TryGetValue((receiver.Type, method), out var group))
            throw Error("E_TYPE", "unknown constructor or method");
        Need("(");
        List<(string? Label, Value? Value)> args = [];
        bool named = false;
        if (!Eat(")"))
        {
            do
            {
                if (args.Count == 32) throw Error("E_ARITY", "argument limit");
                string? label = null;
                if (char.IsAsciiLetter(Current[0]) || Current[0] == '_')
                {
                    // An owner followed by ::make starts a positional value.
                    if (tokens[pos + 1] == "=" || (tokens[pos + 1] == ":" && tokens[pos + 2] != ":"))
                    {
                        label = Name(); Advance(); named = true;
                    }
                }
                if (label == null && named) throw Error("E_SYNTAX", "positional after named");
                Value? value = Eat("_") || Eat("omit") ? null :
                    Current is "Some" or "None" ? OptionLiteral(null, false) : Expr(env, main);
                args.Add((label, value));
            } while (Eat(","));
            Need(")");
        }
        // Arguments were evaluated once in source order. Explicit holes
        // reserve their slot without contributing a static type.
        var slots = new Value?[32];
        var used = new bool[32];
        int width = 0, supplied = 0;
        for (int i = 0; i < args.Count; i++)
        {
            var (label, v) = args[i];
            int slot = i;
            if (label != null)
            {
                slot = -1;
                foreach (var m in group.Values)
                {
                    Charge();
                    slot = m.Params.FindIndex(f => f.Name == label);
                    if (slot >= 0) break;
                }
                if (slot < 0) throw Error("E_ARGUMENT_LABEL", "unknown argument");
                foreach (var m in group.Values)
                {
                    Charge();
                    if (slot < m.Params.Count && m.Params[slot].Name != label)
                        throw Error("E_ARGUMENT_LABEL", "inconsistent labels");
                }
            }
            if (used[slot]) throw Error("E_DUPLICATE", "argument supplied twice");
            used[slot] = true;
            slots[slot] = v;
            if (v != null) supplied++;
            width = Math.Max(width, slot + 1);
        }
        Member? best = null;
        bool exact = false, tie = false, mismatch = false;
        // Exact complete typed vectors win without scanning the overload family.
        if (supplied == width)
            group.TryGetValue(string.Join(",", slots.Take(width).Select(v => v!.Type)), out best);
        if (best == null) foreach (var m in group.Values)
        {
            Charge();
            if (width > m.Params.Count) continue;
            bool legal = true, typed = true;
            for (int i = 0; i < m.Params.Count; i++)
            {
                Param f = m.Params[i];
                var v = slots[i];
                if (v == null) { if (f.Omitted == null) legal = false; }
                else if (v.Type != f.Type && !(v.Type == "None" && Option(f.Type))) typed = false;
            }
            if (!legal) continue;
            if (!typed) { mismatch = true; continue; }
            bool full = supplied == m.Params.Count;
            if (best == null || (full && !exact)) { best = m; exact = full; tie = false; }
            else if (full == exact) tie = true;
        }
        if (best == null) throw Error(mismatch ? "E_TYPE" : "E_ARITY", "no compatible overload");
        if (tie) throw Error("E_AMBIGUOUS", "ambiguous overload");
        Dictionary<string, Value> bound = [];
        for (int i = 0; i < best.Params.Count; i++)
        {
            var f = best.Params[i];
            var v = slots[i];
            // Only the selected omission evaluates its expression. Explicit None
            // uses a separate fallback and keeps the supplied argument present.
            bound.Add(f.Name, v == null ? EvaluateDefault(f, bound) with { Absent = true }
                : v.Type == "None" ? f.OnNone ?? new Value(f.Type) : v with { Absent = false });
        }
        return Body(best, receiver, bound);
    }
    private Value Atom(Dictionary<string, Value> env, bool main)
    {
        if (char.IsAsciiDigit(Current[0]) || Current is "-" or "true" or "false") return Emit(Constant());
        if (Eat("(")) { var inner = Expr(env, main); Need(")"); return inner; }
        string name = Eat("self") ? "self" : Name();
        if (main) name = Specialize(name);
        if (main && owners.ContainsKey(name))
        {
            if (!Pair(":", ":")) throw Error("E_SYNTAX", "expected ::");
            Advance(); Advance(); Need("make");
            if (!Eat("{")) return Call(new(name), "", env, true);
            List<Value> fields = [];
            if (!Eat("}"))
            {
                do
                {
                    if (fields.Count == 32) throw Error("E_ARITY", "field limit");
                    fields.Add(Expr(env, true));
                } while (Eat(","));
                Need("}");
            }
            return Product(name, fields.ToArray());
        }
        if (name == "self" && !env.ContainsKey(name))
            throw Error("E_STRUCT_INIT", "self unavailable during construction");
        if (!env.TryGetValue(name, out var v)) throw Error("E_TYPE", "unknown or uninitialized value");
        if (!Eat(".")) return v;
        if (!owners.TryGetValue(v.Type, out var layout)) throw Error("E_TYPE", "expected struct receiver");
        string field = Name();
        if (main && Current == "(") return Call(v, field, env, true);
        int i = layout.FindIndex(f => f.Name == field);
        if (i < 0) throw Error("E_TYPE", "unknown field");
        return checking ? new(layout[i].Type) : v.Fields![i];
    }
    private Value Expr(Dictionary<string, Value> env, bool main, int priority = 0)
    {
        if (++depth > 48) throw Error("E_SOURCE_LIMIT", "expression depth");
        var value = Atom(env, main);
        for (;;)
        {
            string op = Current;
            int prec = op == "*" ? 2 : op is "+" or "-" ? 1 : 0;
            if (prec <= priority) break;
            Advance();
            var rhs = Expr(env, main, prec);
            Require(value, "int"); Require(rhs, "int");
            value = checking ? new("int") : Bind(new Binary(op, value.Scalar!, rhs.Scalar!));
        }
        depth--;
        return value;
    }
    internal List<Function> Parse()
    {
        while (Current is "define" or "constructor") Declaration();
        if (owners.Count == 0) throw Error("E_TYPE", "missing struct declaration");
        checking = true;
        foreach (var group in groups.Values)
        foreach (var m in group.Values)
        {
            if (!owners.TryGetValue(m.Owner, out var layout)) throw Error("E_TYPE", "unknown member owner");
            if (layout.Any(f => f.Name == m.Name)) throw Error("E_DUPLICATE", "method shadows field");
            Dictionary<string, Value> formal = [];
            foreach (var f in m.Params)
            {
                if (!Scalar(f.Type) && !Option(f.Type) && !owners.ContainsKey(f.Type))
                    throw Error("E_TYPE", "unknown parameter type");
                formal.Add(f.Name, new(f.Type));
            }
            Body(m, new(m.Owner), formal);
        }
        checking = false;
        Eat("pub");
        Need("fnc"); Need("main"); Need("("); Need(")"); Need(":"); Need("int"); Need("{");
        Dictionary<string, Value> locals = [];
        while (Eat("const"))
        {
            string type = ReadType(), name = Name();
            if (!owners.ContainsKey(type)) throw Error("E_TYPE", "unknown local type");
            if (owners.ContainsKey(name) || generic.Contains(name) || locals.ContainsKey(name))
                throw Error("E_DUPLICATE", "ambiguous local");
            Need("="); locals.Add(name, Require(Expr(locals, true), type)); Need(";");
        }
        Need("return"); var value = Require(Expr(locals, true), "int"); Need(";"); Need("}");
        if (Current != "<eof>") throw Error("E_SYNTAX", "trailing source");
        code.Add(new ReturnStmt(value.Scalar!));
        return [new Function("main", [], CheckedType.Int, code) { StructLocals = code.Count - 1 }];
    }
}
