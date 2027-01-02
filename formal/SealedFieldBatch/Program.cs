using System;
using System.Collections.Generic;
using System.Linq;

// Typed static metadata reference; no parser, manifest or runtime authority.
static class Program
{
    enum Scalar { Int, Bool }
    enum Binding { Let, Val }
    sealed record Identity(string Package, string Namespace, string Actor);
    sealed record Req(string Name, Scalar Type, Binding Binding, bool Borrowed = false, bool Generic = false, bool Mut = false);
    sealed record Field(string Name, Scalar Type, Binding Binding, bool Init);
    static readonly Identity Owner = new("pkg", "billing", "Worker");
    static bool Blank(string? s) => s is null || s.All(c => c is >= '\u0009' and <= '\u000d' or >= '\u001c' and <= '\u0020' or '\u1680' or >= '\u2000' and <= '\u2006' or >= '\u2008' and <= '\u200a' or '\u2028' or '\u2029' or '\u205f' or '\u3000');
    static bool Shape(string n, Scalar t, Binding b) => !Blank(n) && Enum.IsDefined(t) && Enum.IsDefined(b);
    static IReadOnlyList<string>? Verify(Identity a, Identity b, bool actor, bool sealedAttachment, IReadOnlyList<Req> rs, IReadOnlyList<Field> ss, IReadOnlyList<string> ms)
    {
        if (a is null || a != b || Blank(a.Package) || Blank(a.Namespace) || Blank(a.Actor) || !actor || !sealedAttachment || rs is null || rs.Count == 0 || ss is null || ms is null) return null;
        var methods = new HashSet<string>(StringComparer.Ordinal);
        foreach (var m in ms) { if (Blank(m)) return null; methods.Add(m); }
        var storage = new Dictionary<string,Field>(StringComparer.Ordinal);
        foreach (var s in ss) if (s is null || !Shape(s.Name,s.Type,s.Binding) || !storage.TryAdd(s.Name,s)) return null;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var result = new List<string>();
        foreach (var r in rs)
        {
            if (r is null || !Shape(r.Name,r.Type,r.Binding) || r.Borrowed || r.Generic || (r.Binding == Binding.Let && r.Mut) || !seen.Add(r.Name) || methods.Contains(r.Name)) return null;
            if (!storage.TryGetValue(r.Name,out var s) || !s.Init || s.Type != r.Type || s.Binding != r.Binding) return null;
            result.Add(r.Name);
        }
        return result.AsReadOnly();
    }
    static string[]? Oracle(Identity b,bool actor,bool sealedAttachment,IReadOnlyList<Req> rs,IReadOnlyList<Field> ss,IReadOnlyList<string> ms)
    {
        if (b != Owner || !actor || !sealedAttachment || rs.Count == 0) return null;
        if (ss.Any(s => ss.Count(t => t.Name == s.Name) != 1)) return null;
        if (rs.Any(r => r.Borrowed || r.Generic || (r.Binding == Binding.Let && r.Mut) || rs.Count(t => t.Name == r.Name) != 1 ||
            ms.Contains(r.Name) || ss.Count(s => s == new Field(r.Name,r.Type,r.Binding,true)) != 1)) return null;
        return rs.Select(r => r.Name).ToArray();
    }
    static IEnumerable<T[]> Sequences<T>(IReadOnlyList<T> alphabet,int depth)
    {
        yield return [];
        if(depth > 0) foreach(var x in alphabet) foreach(var tail in Sequences(alphabet,depth-1)) yield return [x,..tail];
    }
    static void Require(bool ok) { if (!ok) throw new InvalidOperationException("sealed-field batch mismatch"); }
    static void Main()
    {
        var reqs = new List<Req>(); var fields = new List<Field>();
        foreach (var n in new[]{"x","y"}) foreach(var t in Enum.GetValues<Scalar>()) foreach(var b in Enum.GetValues<Binding>()) {
            reqs.Add(new(n,t,b)); foreach(bool init in new[]{false,true}) fields.Add(new(n,t,b,init));
        }
        long cases=0,accepted=0;
        void Check(Identity b,bool actor,bool sealedAttachment,Req[] rs,Field[] ss,string[] ms)
        {
            var actual=Verify(Owner,b,actor,sealedAttachment,rs,ss,ms); var expected=Oracle(b,actor,sealedAttachment,rs,ss,ms);
            Require(actual is null ? expected is null : expected is not null && actual.SequenceEqual(expected)); cases++; if(actual is not null) accepted++;
        }
        var schemas=Sequences(fields,2).ToArray();
        foreach(var rs in Sequences(reqs,3)) foreach(var ss in schemas) Check(Owner,true,true,rs,ss,[]);
        var x=new Req("x",Scalar.Int,Binding.Let); var y=new Req("y",Scalar.Bool,Binding.Val);
        Field[] good=[new("x",Scalar.Int,Binding.Let,true),new("y",Scalar.Bool,Binding.Val,true)];
        foreach(Req[] rs in new Req[][]{[x,y],[y,x],[x,x],[x,y with {Borrowed=true}],[x,y with {Generic=true}],[x with {Mut=true},y]})
            foreach(string[] ms in new string[][]{[],["x"],["y"]}) foreach(bool actor in new[]{true,false}) foreach(bool sa in new[]{true,false})
                foreach(var a in new[]{Owner,Owner with {Package="foreign"},Owner with {Namespace="foreign"},Owner with {Actor="Other"}}) Check(a,actor,sa,rs,good,ms);
        Require(cases==159993 && accepted==202);
        var proof=Verify(Owner,Owner,true,true,[x,y],good,[])!;
        Require(proof.SequenceEqual(new[]{"x","y"}));
        try { ((IList<string>)proof).Add("forged"); throw new InvalidOperationException("mutable proof"); } catch(NotSupportedException) {}
        Require(Verify(Owner,Owner,true,true,[x,y],[good[0]],[]) is null);
        Require(Verify(Owner,Owner,true,true,[x],good,[" "]) is null);
        Require(Verify(Owner,Owner,true,true,[x,null!],good,[]) is null);
        Require(Verify(Owner,Owner,true,true,[x],[good[0],null!],[]) is null);
        Require(Verify(Owner,Owner,true,true,[x],[good[0],good[1] with {Type=(Scalar)99}],[]) is null);
        foreach(var bad in new[]{""," ","\t\r\n","\u001c","\u1680","\u2028","\u3000"}) {
            var a=Owner with {Package=bad}; Require(Verify(a,a,true,true,[x],good,[]) is null);
            Require(Verify(Owner,Owner,true,true,[x],[good[0],good[1] with {Name=bad}],[]) is null);
        }
        Console.WriteLine($"SEALED_FIELD_NET_BATCH cases={cases} accepted={accepted} rejected={cases-accepted}");
    }
}
