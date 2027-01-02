namespace Atto.Cil.Compiler;

// Closed, nonescaping receiver profile. A fresh nonescaping instance is
// represented by its integer fields in declaration order. Method symbols
// cannot be spelled by source code. No runtime lookup or dynamic loading.
internal sealed partial class Parser
{
    private sealed record ReceiverSlot(string Name, bool Instance, bool Public, string Receiver, string? WrittenField,
        List<string> Parameters, int Start, int End)
    {
        internal bool Writer => WrittenField != null;
        internal string Symbol => Instance ? $"$self_{Name}_{Parameters.Count}" : Name;
    }

    private List<Function> ParseReceiverUnit()
    {
        string? type = null;
        var fields = new Dictionary<string, long>(StringComparer.Ordinal);
        List<ReceiverSlot> slots = [];
        string Identifier()
        {
            var name = Name();
            if (name is "self" or "new" or "class" or "end" or "for" or "if" or "do" or "else" or "fi"
                or "init" or "receive" or "constructor" or "handle_state" or "print")
                throw new CompilerError("E_RECEIVER_NAME", name);
            return name;
        }
        long Number()
        {
            bool negative = Eat("-");
            if (!long.TryParse(Peek, System.Globalization.NumberStyles.None,
                    System.Globalization.CultureInfo.InvariantCulture, out var value))
                throw new CompilerError("E_RECEIVER_LITERAL", "expected an integer literal");
            _position++;
            return negative ? -value : value;
        }
        void UpdateOperator(bool directional)
        {
            if (!directional || Peek == "=") { Require("="); return; }
            int start = _offsets[_position];
            Require("<");
            if (_offsets[_position] != start + 1) throw new CompilerError("E_PARSE", "expected contiguous <-");
            Require("-");
        }
        void Declare(bool instance)
        {
            bool exported = Eat("pub");
            if (!instance) Require("fnc");
            string name = Identifier();
            Require("(");
            bool explicitMut = instance && Eat("mut");
            bool written = instance && (explicitMut || Peek is "self" or "this");
            string receiver = written && Eat("this") ? "this" : "self";
            if (written)
            {
                if (receiver == "self") Require("self");
                if (!Eat(",")) { Require(")"); Require("("); }
                else if (Peek == ")") throw new CompilerError("E_PARSE", "expected a method parameter");
            }
            List<string> args = [];
            if (Peek != ")") do
            {
                Require("int");
                var arg = Identifier();
                if (args.Contains(arg) || (instance && arg == receiver)) throw new CompilerError("E_DUP_PARAM", arg);
                args.Add(arg);
                if (args.Count > 8) throw new CompilerError("E_LIMIT", "receiver parameters");
            } while (Eat(","));
            Require(")"); Require(":");
            bool returnsVoid = Eat("void");
            if (!returnsVoid) Require("int");
            if (explicitMut && !returnsVoid) throw new CompilerError("E_RECEIVER_CONTEXT", "writer must return void");
            Require("{");
            // Only straight-line, single-assignment void writers are representable.
            // Record the exact field in the slot before checking any callers.
            string? writtenField = null;
            if (returnsVoid)
            {
                if (!instance) throw new CompilerError("E_RECEIVER_CONTEXT", "void requires a writer");
                if (written && !explicitMut) throw new CompilerError("E_RECEIVER_MUT", "read-only receiver");
                int target = _position + (Peek == "set" ? 1 : 0);
                if (target + 2 >= _tokens.Count || _tokens[target] != receiver || _tokens[target + 1] != "."
                    || !fields.ContainsKey(_tokens[target + 2]))
                    throw new CompilerError("E_RECEIVER_VALUE", "expected a write to a declared receiver field");
                writtenField = _tokens[target + 2];
            }
            if ((instance && fields.ContainsKey(name)) || slots.Any(m =>
                    m.Instance == instance && m.Name == name && (!instance || m.Parameters.Count == args.Count)))
                throw new CompilerError("E_DUPLICATE", name);
            int start = _position, braces = 1;
            while (braces != 0)
            {
                if (Peek == "<eof>") throw new CompilerError("E_PARSE", "unclosed body");
                if (Eat("{")) braces++;
                else if (Eat("}")) braces--;
                else _position++;
            }
            slots.Add(new(name, instance, exported, receiver, writtenField, args, start, _position - 1));
            if (slots.Count > 64) throw new CompilerError("E_LIMIT", "receiver slots");
        }
        while (Peek != "<eof>")
        {
            if (!Eat("define")) { Declare(false); continue; }
            Require("class");
            if (type != null || Peek.Length == 0 || !char.IsAsciiLetterUpper(Peek[0])
                || !Peek.All(c => char.IsAsciiLetterOrDigit(c) || c == '_')
                || Peek is "Actor" or "Error" or "Result" or "Option" or "Future" or "String")
                throw new CompilerError("E_RECEIVER_TYPE", "one ordinary class required");
            type = _tokens[_position++];
            Require("as");
            while (Eat("let"))
            {
                Require("int"); var field = Identifier(); Require("=");
                if (!fields.TryAdd(field, Number())) throw new CompilerError("E_DUPLICATE", field);
                Require(";");
                if (fields.Count > 8) throw new CompilerError("E_LIMIT", "receiver fields");
            }
            while (!Eat("end")) Declare(true);
        }
        if (type == null) throw new CompilerError("E_RECEIVER_TYPE", "missing class");
        List<Function> result = [];
        foreach (var slot in slots)
        {
            _position = slot.Start;
            var parameters = new List<string>(slot.Parameters);
            if (slot.Instance) parameters.InsertRange(0, fields.Keys.Select(k => "$field_" + k));
            if (parameters.Count > 8) throw new CompilerError("E_LIMIT", "receiver ABI exceeds eight slots");
            List<Statement> body = [];
            // Each fresh local owns its own field versions. An update replaces
            // only the target field after evaluating the call on the old values.
            var owners = new Dictionary<string, bool>(StringComparer.Ordinal);
            var versions = new Dictionary<(string Owner, string Field), Expression>();
            (string Owner, string Field)? destination = null;
            if (!slot.Instance && slot.Name == "main")
            {
                do
                {
                    Require("let"); bool mutable = Eat("mut"); Require(type); var local = Identifier();
                    if (owners.Count >= 8) throw new CompilerError("E_LIMIT", "receiver locals");
                    if (slot.Parameters.Contains(local) || !owners.TryAdd(local, mutable))
                        throw new CompilerError("E_DUP_LOCAL", local);
                    Require("="); Require("new"); Require(type); Require("("); Require(")"); Require(";");
                } while (Peek == "let");
            }
            var bindings = new Dictionary<string, Expression>(StringComparer.Ordinal);
            foreach (var p in slot.Parameters) bindings.Add(p, new Arg(p));
            Expression Atom(int depth, bool update = false)
            {
                if (depth > 6) throw new CompilerError("E_LIMIT", "receiver expression depth");
                if (update && !owners.ContainsKey(Peek)) throw new CompilerError("E_RECEIVER_BODY", "expected receiver call");
                if (Peek == "-" || char.IsAsciiDigit(Peek[0])) return new Literal(Number());
                bool self = slot.Instance ? Eat(slot.Receiver) : Eat("self");
                if (self && !slot.Instance) throw new CompilerError("E_RECEIVER_SCOPE", "no self");
                string owner = Peek;
                bool external = !self && owners.ContainsKey(owner) && Eat(owner);
                if (self || external) Require(".");
                string name = Identifier();
                if (Peek != "(")
                {
                    if (self && fields.ContainsKey(name)) return new Arg("$field_" + name);
                    if (!self && !external && bindings.TryGetValue(name, out var bound)) return bound;
                    throw new CompilerError("E_RECEIVER_VALUE", name);
                }
                if (!self && !external && bindings.ContainsKey(name))
                    throw new CompilerError("E_RECEIVER_SHADOW", "unqualified method call is shadowed: " + name);
                Require("(");
                List<Expression> actuals = [];
                if (Peek != ")") do
                {
                    actuals.Add(update ? new Literal(Number()) : Sum(depth + 1));
                    if (actuals.Count > 8) throw new CompilerError("E_LIMIT", "call arity");
                } while (Eat(","));
                Require(")");
                bool instance = external || self || (slot.Instance && slots.Any(m => m.Instance && m.Name == name));
                var target = slots.Find(m => m.Name == name && m.Instance == instance && m.Parameters.Count == actuals.Count);
                if (target == null) throw new CompilerError("E_RECEIVER_ARITY", "no matching method or function: " + name);
                if (external && !target.Public) throw new CompilerError("E_PRIVATE", name);
                if (target.Writer && external && !owners[owner])
                    throw new CompilerError("E_RECEIVER_MUT", "write requires mutable receiver");
                if (target.Writer != update)
                    throw new CompilerError("E_RECEIVER_CONTEXT", "writer requires a standalone call on a fresh receiver");
                if (target.WrittenField is string destinationField) destination = (owner, destinationField);
                if (instance)
                    actuals.InsertRange(0, fields.Select(f => external
                        ? versions.GetValueOrDefault((owner, f.Key)) ?? (Expression)new Literal(f.Value)
                        : new Arg("$field_" + f.Key)));
                return new Call(target.Symbol, actuals);
            }
            Expression Sum(int depth)
            {
                var value = Atom(depth);
                int ops = 0;
                while (Peek is "+" or "-")
                {
                    if (++ops > 8) throw new CompilerError("E_LIMIT", "receiver arithmetic");
                    value = new Binary(_tokens[_position++], value, Atom(depth));
                }
                return value;
            }

            // The internal scalar result is only materialized for a standalone call.
            if (slot.WrittenField is string fieldName)
            {
                bool directional = Eat("set");
                Require(slot.Receiver); Require("."); Require(fieldName);
                UpdateOperator(directional);
                var next = Sum(0);
                Require(";"); Require("return"); Require(";");
                if (_position != slot.End) throw new CompilerError("E_RECEIVER_BODY", "one assignment required");
                result.Add(new Function(slot.Symbol, parameters, CheckedType.Int, [new ReturnStmt(next)],
                    CompilerGenerated: true));
                continue;
            }
            while (owners.ContainsKey(Peek))
            {
                if (body.Count == 4) throw new CompilerError("E_LIMIT", "four receiver updates");
                var call = Atom(0, update: true);
                Require(";");
                var name = "$receiver_" + body.Count;
                body.Add(new LocalBinding(name, call));
                versions[destination ?? throw new CompilerError("E_RECEIVER_BODY", "missing writer target")] = new Arg(name);
                destination = null;
            }

            // Both branches must typecheck even when their predicate is literal.
            // Local initializers are closed literals, so dropping a dead binding
            // cannot drop guest effects. No mutable or escaping aliases.
            Expression? Block(int depth)
            {
                if (depth > 16) throw new CompilerError("E_LIMIT", "receiver block depth");
                var saved = bindings;
                bindings = new(saved, StringComparer.Ordinal);
                List<Expression> prefix = [];
                Expression? returned = null;
                while (Peek is not ("}" or "fi" or "else"))
                {
                    if (returned != null) throw new CompilerError("E_RECEIVER_BODY", "after return");
                    if (Eat("return")) { returned = Sum(0); Require(";"); }
                    else if (slot.Instance && Eat("let"))
                    {
                        Require("int"); string name = Identifier(); Require("=");
                        if (!bindings.TryAdd(name, new Literal(Number()))) throw new CompilerError("E_DUP_LOCAL", name);
                        Require(";");
                    }
                    else if (slot.Instance && Eat("if"))
                    {
                        bool condition = Eat("true");
                        if (!condition) Require("false");
                        Require("do");
                        var yes = Block(depth + 1);
                        var no = Eat("else") ? Block(depth + 1) : null;
                        Require("fi");
                        if ((yes == null) != (no == null)) throw new CompilerError("E_RECEIVER_BODY", "partial return");
                        returned = condition ? yes : no;
                    }
                    else if (slot.Instance && depth == 0 && Eat("for"))
                    {
                        Require("("); Require("let"); Require("int"); var index = Identifier();
                        Require("="); Require("0"); Require(";"); Require(index); Require("<");
                        var count = Number();
                        if (count is < 1 or > 16 || bindings.ContainsKey(index) || prefix.Count + count > 32)
                            throw new CompilerError("E_LIMIT", "receiver loop");
                        Require(";"); bool directional = Eat("set");
                        Require(index); UpdateOperator(directional); Require(index); Require("+"); Require("1");
                        Require(")"); Require("{");
                        int body = _position;
                        for (int i = 0; i < count; i++)
                        {
                            _position = body;
                            bindings[index] = new Literal(i);
                            var item = Atom(0);
                            if (item is not Call) throw new CompilerError("E_RECEIVER_BODY", "call required");
                            prefix.Add(item);
                            Require(";"); Require("}");
                        }
                        bindings.Remove(index);
                    }
                    else throw new CompilerError("E_RECEIVER_BODY", "unsupported receiver statement");
                }
                bindings = saved;
                if (prefix.Count == 0) return returned;
                if (returned == null) throw new CompilerError("E_RECEIVER_BODY", "loop requires a result");
                prefix.Add(returned);
                return new Sequence(prefix);
            }
            var value = Block(0);
            if (_position != slot.End || value == null) throw new CompilerError("E_RECEIVER_BODY", "missing return");
            body.Add(new ReturnStmt(value));
            result.Add(new Function(slot.Symbol, parameters, CheckedType.Int, body,
                CompilerGenerated: slot.Instance || (!slot.Public && slot.Name != "main")));
        }
        return result;
    }
}
