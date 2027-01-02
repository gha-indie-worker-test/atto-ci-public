namespace Atto.Cil.Compiler;

// Methods declared outside their class, as in `pub mtd (X self) name(...)`, in
// --typed-scalar-v1. Only a class without fields is accepted. Its instances have
// no state, so a method is an ordinary static function and no receiver is passed.
internal sealed partial class Parser
{
    private sealed record MethodCall(string ClassName, string Name, string Symbol, string? CallerClass);
    private readonly HashSet<string> _typedClasses = new(StringComparer.Ordinal);
    private readonly Dictionary<string, bool> _typedMethods = new(StringComparer.Ordinal);
    private readonly List<MethodCall> _typedMethodCalls = [];
    // The class of each local instance, and of `self`, in the callable being read.
    private readonly Dictionary<string, string> _instances = new(StringComparer.Ordinal);
    private string? _methodClass;

    // No function name can contain '.', so a method never collides with a function.
    private static string MethodSymbol(string className, string name, int arity) => $"{className}.{name}/{arity}";

    // A class may follow its methods, so find every one before reading a callable.
    private void FindTypedClasses(Func<string, bool> validName, IReadOnlyDictionary<string, string> aliases)
    {
        for (int at = 1; at + 1 < _tokens.Count; at++)
        {
            if (_tokens[at] != "class" || !(_tokens[at - 1] == "define" ||
                at > 1 && _tokens[at - 1] == "pub" && _tokens[at - 2] == "define")) continue;
            string name = _tokens[at + 1];
            if (!validName(name)) throw new CompilerError("E_RECEIVER_TYPE", $"invalid class name {name}");
            if (aliases.ContainsKey(name) || !_typedClasses.Add(name))
                throw new CompilerError("E_DUPLICATE", $"class {name}");
        }
    }

    // define class X as end, with `pub` on either side of `define`.
    private bool EatTypedClass()
    {
        int at = _position;
        if (_tokens[at] == "pub") at++;
        if (_tokens[at] != "define") return false;
        _position = at + 1;
        Eat("pub");
        Require("class");
        ClassName();
        Require("as");
        if (!Eat("end")) throw new CompilerError("E_RECEIVER_FIELDS", "only a class without a body is lowered");
        return true;
    }

    private string ClassName()
    {
        if (!_typedClasses.Contains(Peek))
            throw new CompilerError("E_RECEIVER_TYPE", $"{Peek} is not a class in this file");
        return _tokens[_position++];
    }

    // (X self), (self: X), (X) or (X _). The last two give the body no `self`.
    private void ReadReceiver()
    {
        Require("(");
        if (Peek == "mut" || Peek != "<eof>" && _tokens[_position + 1] == "mut")
            throw new CompilerError("E_RECEIVER_MUT", "a mut receiver needs a class with fields");
        bool named = NameFirst;
        if (named) { Require("self"); Require(":"); }
        _methodClass = ClassName();
        if (!named && !Eat("_")) named = Eat("self");
        Require(")");
        if (named) _instances.Add("self", _methodClass);
    }

    private bool AtNewInstance => Peek == "new" && _position + 1 < _tokens.Count && _typedClasses.Contains(_tokens[_position + 1]);

    private string NewInstance()
    {
        Require("new");
        string className = ClassName();
        Require("(");
        if (!Eat(")")) throw new CompilerError("E_ARITY", $"{className} has no constructor and takes no arguments");
        return className;
    }

    private bool AtInstanceLocal()
    {
        if (Peek is not ("val" or "let" or "const")) return false;
        bool Is(int ahead, string text) => _position + ahead < _tokens.Count && _tokens[_position + ahead] == text;
        int equals = Is(2, "=") ? 2 : Is(3, "=") ? 3 : Is(2, ":") && Is(4, "=") ? 4 : 0;
        return equals != 0 && Is(equals + 1, "new");
    }

    // val x = new X(); val X x = new X(); or val x: X = new X();
    private void ReadInstanceLocal(Func<string> identifier, Func<string, bool> taken)
    {
        _position++;
        string? declared = _tokens[_position + 1] is "=" or ":" ? null : ClassName();
        string name = identifier();
        if (Eat(":")) declared = ClassName();
        if (taken(name)) throw new CompilerError("E_DUP_LOCAL", name);
        Require("=");
        string className = NewInstance();
        if (declared is not null && declared != className)
            throw new CompilerError("E_TYPE", $"{name} is a {declared} but is given a new {className}");
        Require(";");
        _instances.Add(name, className);
    }

    // .name(arguments), after the receiver.
    private Call ReadMethodCall(string className, Func<string> identifier, Func<List<Expression>> arguments)
    {
        if (!Eat("."))
            throw new CompilerError("E_RECEIVER_VALUE", $"an instance of {className} can only be used to call its methods");
        string name = identifier();
        Require("(");
        var values = arguments();
        string symbol = MethodSymbol(className, name, values.Count);
        _typedMethodCalls.Add(new MethodCall(className, name, symbol, _methodClass));
        return new Call(symbol, values);
    }

    // A call may precede the method, so this runs once the whole file is read.
    private void CheckMethodAccess()
    {
        foreach (var call in _typedMethodCalls)
            if (_typedMethods.TryGetValue(call.Symbol, out bool exposed) && !exposed && call.CallerClass != call.ClassName)
                throw new CompilerError("E_METHOD_PRIVATE", $"{call.ClassName}.{call.Name} is not marked pub");
    }
}
