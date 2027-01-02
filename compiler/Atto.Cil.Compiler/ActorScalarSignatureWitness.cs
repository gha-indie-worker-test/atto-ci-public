using System.Runtime.CompilerServices;
[assembly: InternalsVisibleTo("ActorScalarSignatureWitnessProbe")]

namespace Atto.Cil.Compiler;

// Narrow metadata audit over the actual CIL parser's token ledger. Neither
// this result nor a successfully framed body grants executable authority.
internal static class ActorScalarSignatureWitness
{
    internal enum Admission { MetadataOnly, SignatureMismatch }
    private enum Scalar { Int, Bool, Void }
    private readonly record struct Param(Scalar Type, bool Mutable);
    private sealed record Signature(string Name, List<Param> Params, Scalar Result);
    private static readonly HashSet<string> Reserved = new(StringComparer.Ordinal) {
        "actor","as","async","await","bool","borrow","break","case","catch","class",
        "const","continue","contract","copy","critical","declare","define","defer",
        "else","end","enum","false","fnc","for","guard","if","implements","import",
        "int","let","match","mtd","mut","namespace","null","pub","private","receive",
        "recover","return","routine","rt","select","self","share","state","struct",
        "suspends","take","then","trait","true","type","use","val","void","while",
        "panic","raise","throw","trap","init","send","end_with_cleanup","tear_down",
        "handle_state","on_panic","on_throw","on_throws","on_raise","on_recover",
        "on_start","on_stop","on_restart","unsafe","and","or","xor","in","dyn",
        "set","drop","pin","susp","io","stdio","process","spawn","module",
        "pipe","rpipe","sync","task","yield","ref","deref","unref","float"
    };
    private sealed class Cursor
    {
        private readonly IReadOnlyList<string> tokens;
        private int at;
        internal Cursor(string source)
        {
            if (string.IsNullOrEmpty(source)) throw Deny("empty source");
            tokens = new Parser(source).CountedTokens;
        }
        private string Peek => tokens[at];
        internal static CompilerError Deny(string why) => new("E_ACTOR_SCALAR_HEADER",why);
        internal bool Eat(string token)
        {
            if (token == "<eof>" || Peek != token) return false;
            at++; return true;
        }
        internal void Need(string token)
        {
            if (!Eat(token)) throw Deny("expected " + token);
        }
        internal string Name()
        {
            var name = Peek;
            if (name.Length == 0 || !(char.IsAsciiLetter(name[0]) || name[0]=='_') ||
                name.Any(c=>!(char.IsAsciiLetterOrDigit(c)||c=='_')) || Reserved.Contains(name))
                throw Deny("invalid or reserved identifier");
            at++; return name;
        }
        internal string NamespaceName()
        {
            Eat("use"); Need("namespace"); var name=Name(); Need(";"); return name;
        }
        internal void Finish()
        {
            if (Peek != "<eof>") throw Deny("trailing declarations");
        }
        private Scalar Type(bool result)
        {
            if (Eat("int")) return Scalar.Int;
            if (Eat("bool")) return Scalar.Bool;
            if (result && Eat("void")) return Scalar.Void;
            throw Deny("unsupported scalar type or ownership");
        }
        internal Signature ReadSignature()
        {
            var name=Name(); Need("(");
            List<Param> parameters=[];
            HashSet<string> names=new(StringComparer.Ordinal);
            if (!Eat(")"))
            {
                while (true)
                {
                    if (parameters.Count>=32) throw Deny("parameter budget");
                    var type=Type(false); var mutable=Eat("mut");
                    if (!names.Add(Name())) throw Deny("duplicate parameter");
                    parameters.Add(new(type,mutable));
                    if (Eat(")")) break;
                    Need(",");
                }
            }
            Need(":"); return new(name,parameters,Type(true));
        }
        internal void Body()
        {
            Need("{"); int depth=1;
            while(depth!=0)
            {
                if(Peek=="<eof>")throw Deny("unclosed body");
                if(Eat("{")){if(++depth>128)throw Deny("body nesting budget");}
                else if(Eat("}"))depth--;
                else at++;
            }
        }
    }
    internal static Admission Verify(string actor,string contract,string method)
    {
        var a=new Cursor(actor);var ns=a.NamespaceName();
        a.Need("declare");a.Need("pub");a.Need("actor");var owner=a.Name();
        a.Need("implements");var api=a.Name();a.Need(";");a.Finish();
        var c=new Cursor(contract);
        if(c.NamespaceName()!=ns)throw Cursor.Deny("contract namespace mismatch");
        c.Need("define");c.Need("pub");c.Need("contract");
        if(c.Name()!=api)throw Cursor.Deny("contract identity mismatch");
        c.Need("for");c.Need("actor");c.Need("as");c.Need("mtd");
        var required=c.ReadSignature();c.Need(";");c.Need("end");c.Finish();
        var m=new Cursor(method);
        if(m.NamespaceName()!=ns)throw Cursor.Deny("method namespace mismatch");
        m.Need("pub");m.Need("mtd");m.Need("(");
        if(m.Name()!=owner)throw Cursor.Deny("actor identity mismatch");
        m.Need("self");m.Need(")");var actual=m.ReadSignature();m.Body();m.Finish();
        return required.Name==actual.Name && required.Result==actual.Result &&
               required.Params.SequenceEqual(actual.Params) ? Admission.MetadataOnly : Admission.SignatureMismatch;
    }
}
