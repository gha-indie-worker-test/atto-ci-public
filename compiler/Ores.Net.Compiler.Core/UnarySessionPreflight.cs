namespace Ores.Net.Compiler;

// Consumes tokens from either shipping lexer after 'define protocol'.
// No path returns a lowered actor or an authority-bearing object.
internal sealed class UnarySessionPreflight(Func<string> read, int offset)
{
    private string current = "";
    private int remaining = 65536;
    private readonly HashSet<string> used = new();
    private sealed record Edge(string Target, string Reply);

    private FormatException Error(string code) =>
        new($"E_PROTOCOL_{code}: protocol session at offset {offset}");

    private void Advance()
    {
        if (--remaining < 0) throw Error("BUDGET");
        current = read();
    }

    private bool Take(string word)
    {
        if (current != word) return false;
        Advance();
        return true;
    }

    private void Need(string word)
    {
        if (!Take(word)) throw Error("CFG_UNSUPPORTED");
    }

    private string Name()
    {
        string value = current;
        if (value.Length is 0 or > 80 || char.IsAsciiDigit(value[0]) ||
            value.Any(c => c != '_' && !char.IsAsciiLetterOrDigit(c)))
            throw Error("CFG_UNSUPPORTED");
        Advance();
        return value;
    }

    private HashSet<string> Inventory()
    {
        var names = new HashSet<string>();
        do
        {
            if (!names.Add(Name())) throw Error("HEADER_MISMATCH");
            if (names.Count > 256) throw Error("BUDGET");
        } while (Take(","));
        return names;
    }

    private string Fresh()
    {
        string id = Name();
        if (id == "_" || !used.Add(id)) throw Error("AFFINE_HANDLE");
        if (used.Count > 4096) throw Error("BUDGET");
        return id;
    }

    internal FormatException Denial()
    {
        Advance();
        string protocol = Name();
        HashSet<string>? sends = null, receives = null;
        if (Take("sends"))
        {
            sends = Inventory();
            Need("receives");
            receives = Inventory();
        }
        Need("as");
        if (!Take("initial")) return Error("RUNTIME_UNSUPPORTED");
        string initial = Name();
        var states = new HashSet<string>();
        var terminals = new HashSet<string>();
        var edges = new Dictionary<(string State, string Request), Edge>();
        while (!Take("end"))
        {
            bool legacy = Take("terminal");
            Need("state");
            string state = Name();
            if (!states.Add(state)) throw Error("STATE");
            if (states.Count > 64) throw Error("BUDGET");
            if (legacy) { terminals.Add(state); continue; }
            Need("as");
            if (Take("terminal"))
            {
                if (!Take("end")) throw Error("STATE");
                terminals.Add(state);
                continue;
            }
            if (current != "on") throw Error("STATE");
            while (Take("on"))
            {
                string message = Name();
                Need("->");
                string target = Name();
                Need("replies");
                if (!edges.TryAdd((state, message), new Edge(target, Name()))) throw Error("STATE");
                if (edges.Count > 256) throw Error("BUDGET");
            }
            if (!Take("end")) throw Error("STATE");
        }
        if (!states.Contains(initial) || terminals.Count == 0 || terminals.Contains(initial)
            || edges.Values.Any(e => !states.Contains(e.Target))) throw Error("STATE");
        if (sends != null && receives != null && (!sends.SetEquals(edges.Keys.Select(k => k.Request))
            || !receives.SetEquals(edges.Values.Select(e => e.Reply)))) throw Error("HEADER_MISMATCH");

        if (current == "") return Error("RUNTIME_UNSUPPORTED");
        Need("define"); Need("actor");
        string actor = Name();
        Need("implements"); Need(protocol); Need("as"); Need("end");
        Need("pub"); Need("fnc"); Need("main"); Need("("); Need(")");
        if (!Take(":")) Need("->");
        Need("int"); Need("{");
        var live = new Dictionary<string, string>();
        var pending = new Dictionary<string, Edge>();
        while (!Take("return"))
        {
            if (!Take("val"))
            {
                string owner = Name();
                if (!used.Contains(owner)) throw Error("CFG_UNSUPPORTED");
                Need("."); Need("complete_protocol"); Need("("); Need(")"); Need(";");
                if (!live.Remove(owner, out var last)) throw Error("AFFINE_HANDLE");
                if (!terminals.Contains(last)) throw Error("TERMINAL_INCOMPLETE");
                continue;
            }
            if (Take("("))
            {
                if (!Take("_")) Fresh();
                string? annotation = Take(":") ? Name() : null;
                Need(",");
                string next = Fresh();
                Need(")"); Need("="); Need("await");
                if (!pending.Remove(Name(), out var issued) || !Take("?")) throw Error("REPLY_REQUIRED");
                Need(";");
                if (annotation != null && annotation != issued.Reply) throw Error("REPLY_MISMATCH");
                live.Add(next, issued.Target);
                continue;
            }
            string binding = Fresh();
            Need("=");
            if (Take("await"))
            {
                Need("spawn"); Need(actor); Need("("); Need(")"); Need(";");
                live.Add(binding, initial);
                continue;
            }
            string sender = Name();
            Need("."); Need("call"); Need("(");
            string request = Name();
            Need("("); Need(")"); Need(")"); Need(";");
            if (!live.Remove(sender, out var from)) throw Error("AFFINE_HANDLE");
            if (!edges.TryGetValue((from, request), out var edge)) throw Error("ILLEGAL_MESSAGE_STATE");
            pending.Add(binding, edge);
        }
        if (pending.Count > 0) throw Error("REPLY_REQUIRED");
        if (live.Count > 0) throw Error("TERMINAL_INCOMPLETE");
        if (current.Length == 0 || !current.All(char.IsAsciiDigit)) throw Error("CFG_UNSUPPORTED");
        Advance(); Need(";"); Need("}");
        return Error(current == "" ? "RUNTIME_UNSUPPORTED" : "CFG_UNSUPPORTED");
    }
}
