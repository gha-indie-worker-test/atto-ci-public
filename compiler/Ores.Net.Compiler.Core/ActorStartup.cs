using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresActorDeclarationParser
{
    // Closed String workers, one int field and one response per child.
    // Reuse the actor lexer. No user identifiers or unchecked source text
    // are pasted into generated C#.
    public static string? TryEmitStartup(string source)
    {
        ValidateInput(source);
        var tokens = Lex(source);
        if (tokens.Count < 6 || tokens[0].Text != "define" ||
            tokens[1].Text is not ("actor" or "isoactor") ||
            tokens[3].Text != "as" || tokens[4].Text != "init") return null;

        int i = 2;
        string Next() => tokens[i].Text;
        FormatException Error(string code) => new($"{code} at offset {tokens[i].Start}");
        bool Take(string word)
        {
            if (Next() != word) return false;
            i++;
            return true;
        }
        void Need(string word)
        {
            if (!Take(word)) throw Error("E_INIT_SYNTAX expected " + word);
        }
        void Sequence(string words)
        {
            foreach (var word in words.Split(' ')) Need(word);
        }
        string Name()
        {
            var name = Next();
            if (name.Length == 0 || !IsIdentifierStart(name[0]) ||
                PrimitiveSpelling.IsSized(name) ||
                name is "self" or "int" or "true" or "false" or "return" or "spawn" or "val" or "let" or "const")
                throw Error("E_INIT_IDENTIFIER");
            i++;
            return name;
        }
        string Expr(Func<string> operand)
        {
            var text = operand();
            int n = 1;
            while (Next() is "+" or "-")
            {
                if (++n > 64) throw Error("E_INIT_LIMIT");
                var op = tokens[i++].Text;
                text += op + "(" + operand() + ")";
            }
            return "checked(" + text + ")";
        }
        var kind = tokens[1].Text == "isoactor" ? "Private" : "Shared";
        var actor = Name();
        Sequence("as init {");
        var schema = new Dictionary<string,int>(StringComparer.Ordinal);
        while (!Take("}"))
        {
            if (!Take("int")) throw Error("E_INIT_TYPE");
            if (!schema.TryAdd(Name(),schema.Count)) throw Error("E_INIT_DUPLICATE");
            if (schema.Count > 256) throw Error("E_INIT_LIMIT");
            Need(";");
        }
        if (schema.Count == 0) throw Error("E_INIT_SCHEMA");
        Sequence("state { let int");
        var field = Name();
        // Every actor reaches its state through handle_state, on_start included.
        for (int k = i; k + 2 < tokens.Count; k++)
            if (tokens[k].Text == "self" && tokens[k + 1].Text == "." && tokens[k + 2].Text == field)
                throw new FormatException($"E_SEALED: state '{field}' of actor '{actor}' cannot be read or written " +
                    $"directly at {tokens[k].Start}; use self.handle_state");
        // self.handle_state(critical-MODE |s| -> ; the guarded field must follow.
        string Guard(string mode, string taken)
        {
            Sequence("self . handle_state ( critical - " + mode + " |");
            var loan = Name();
            if (loan == taken || loan == field) throw Error("E_DUPLICATE");
            Need("|");
            if (!Take("->")) Sequence("- >");
            return loan;
        }
        void GuardedField(string loan) { Need(loan); Need("."); Need(field); }
        Sequence("; } on_start ( ) : void {");
        if (!Take("const") && !Take("val")) throw Error("E_INIT_TAKE");
        var data = Name();
        Sequence("= self . take_init ( ) ;");
        var write = Guard("write", data);
        Need("{");
        GuardedField(write);
        Need("=");
        var initial = Expr(() =>
        {
            Need(data);
            Need(".");
            if (!schema.TryGetValue(Name(),out var slot)) throw Error("E_INIT_UNKNOWN");
            return $"data[{slot}]";
        });
        Sequence("; } ) ; return ; } receive ( ActorMail < String >");
        var mail = Name();
        Sequence(") : void { self . send (");
        GuardedField(Guard("read", mail));
        Sequence(") ) ; self . end ( ) ; return ; } end pub async routine main ( ) : void {");
        var body = new StringBuilder();
        var locals = new Dictionary<string,string>();
        var actors = new List<string>();
        var names = new HashSet<string>();
        string Declare()
        {
            var name = Name();
            if (!names.Add(name)) throw Error("E_DUPLICATE");
            return name;
        }
        string Scalar()
        {
            if (locals.TryGetValue(Next(),out var local)) { i++; return local; }
            var sign = Take("-") ? "-" : "";
            if (!long.TryParse(sign+Next(), NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out long n))
                throw Error("E_INIT_TYPE");
            i++;
            return n.ToString(CultureInfo.InvariantCulture)+"L";
        }
        while (Next() != "await")
        {
            if (Take("let"))
            {
                Need("int");
                var name = Declare();
                Need("=");
                var local = "v"+locals.Count;
                body.AppendLine($"long {local}={Expr(Scalar)};");
                locals.Add(name,local);
            }
            else if (Take("set"))
            {
                if (!locals.TryGetValue(Next(),out var local)) throw Error("E_INIT_IDENTIFIER");
                i++; Sequence("< -");
                body.AppendLine($"{local}={Expr(Scalar)};");
            }
            else if (locals.TryGetValue(Next(),out var local))
            {
                i++; Need("=");
                body.AppendLine($"{local}={Expr(Scalar)};");
            }
            else
            {
                if (!Take("const")) Need("val");
                Take("ActorRef");
                int k = actors.Count;
                if (k >= 16) throw Error("E_INIT_LIMIT");
                actors.Add(Declare());
                Sequence("= spawn"); Need(actor); Sequence("( )");
                if (!Take("with")) throw Error("E_INIT_MISSING");
                Sequence("{ init {");
                var seen = new HashSet<int>();
                body.AppendLine($"var s{k}=new long[{schema.Count}];");
                while (!Take("}"))
                {
                    if (!schema.TryGetValue(Name(),out int slot)) throw Error("E_INIT_UNKNOWN");
                    if (!seen.Add(slot)) throw Error("E_SPAWN_OPTION_DUPLICATE");
                    Need("=");
                    body.AppendLine($"s{k}[{slot}]={Expr(Scalar)};");
                    Need(";");
                }
                if (seen.Count != schema.Count) throw Error("E_INIT_MISSING");
                Need("}");
                body.AppendLine($"var a{k}=Spawn(s{k});");
            }
            Need(";");
        }
        foreach (var name in actors) { Need("await"); Need(name); Sequence(". get_ready ( ) ;"); }
        foreach (var name in actors)
        {
            Need(name); Sequence(". send ("); Need("\"go\""); Sequence(") ;");
            body.AppendLine($"var task{actors.IndexOf(name)}=Send(a{actors.IndexOf(name)});");
        }
        var replies = new Dictionary<string,int>();
        for (int k=0;k<actors.Count;k++)
        {
            Need("val"); replies.Add(Declare(),k);
            Sequence("= ( await"); Need(actors[k]); Sequence(". outputs . next ( ) ) . value . unwrap ( ) ;");
            body.AppendLine($"var r{k}=await task{k};await runtime.DrainAndStop(a{k});");
        }
        while (Take("stdio"))
        {
            Sequence(". stdout . write (");
            if (Take("\"|\"")) body.AppendLine("Console.Write(\"|\");");
            else
            {
                if (!replies.TryGetValue(Name(),out int k)) throw Error("E_INIT_TYPE");
                Sequence(". value"); body.AppendLine($"Console.Write(r{k});");
            }
            Sequence(") ;");
        }
        foreach (var name in actors) { Need("await"); Need(name); Sequence(". get_done ( ) ;"); }
        Sequence("return ; }");
        if (Next() != "" || actors.Count == 0) throw Error("E_INIT_SYNTAX");
        return $$"""
using System;
using System.Threading.Tasks;
using Ores.Net.Runtime;
using var runtime = new ActorRuntime(new ActorRuntimeOptions {
    MaxActors=32, ActorPersistentBytes=256, ActorScratchBytes=64,
    ActorStackBytes=16, NativeBudgetBytes=131072 });
var deadline = TimeSpan.FromSeconds(10);
var replies = new System.Collections.Concurrent.ConcurrentDictionary<ActorRef,TaskCompletionSource<long>>();
ActorRef Spawn(long[] snapshot) {
    long[]? init = snapshot;
    ActorNativeScalarState? state = null;
    var ready = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
    var actor = runtime.Spawn(ActorKind.{{kind}}, (context,mail) => {
        if(state == null) {
            var data = init!;
            init = null;
            try {
                long initial = {{initial}};
                state = new ActorNativeScalarState(new long[]{initial},new byte[]{1});
                state.AddInt64(context,0,0);
                Array.Clear(data);
                ready.SetResult(true);
            } catch(Exception ex) { Array.Clear(data); ready.SetException(ex); throw; }
            return;
        }
        if (!replies.TryRemove(context.Self, out var reply)) throw new InvalidOperationException("missing reply");
        try { reply.SetResult(state.AddInt64(context,0,0)); }
        catch(Exception ex) { reply.SetException(ex); throw; }
    });
    runtime.Send(actor,ReadOnlySpan<byte>.Empty);
    ready.Task.WaitAsync(deadline).GetAwaiter().GetResult();
    return actor;
}
Task<long> Send(ActorRef dest) {
    var reply = new TaskCompletionSource<long>(TaskCreationOptions.RunContinuationsAsynchronously);
    replies[dest]=reply;
    runtime.Send(dest,ReadOnlySpan<byte>.Empty);
    return reply.Task.WaitAsync(deadline);
}
{{body}}
""";
    }
}
