// Host-only shape planner, not declaration provenance or guest admission.
using System;
enum Kind { I64, Boolean, String }
enum Status { Ok, Limit, Schema, Unknown, Duplicate, Type, Missing }
readonly record struct Slot(string Name, Kind Type, bool HasDefault);
readonly record struct Item(string Name, Kind Type);
sealed class Plan
{
    private readonly int[] mapping;
    public Status Status { get; }
    public int Supplied => mapping.Length;
    public uint Defaults { get; }
    public ReadOnlySpan<int> Mapping => mapping;
    private Plan(Status status, uint defaults, int[] slots)
    { Status = status; Defaults = defaults; mapping = slots; }
    private static Plan Fail(Status s) => new(s, 0, Array.Empty<int>());
    private static bool Alpha(char c) => c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_';
    private static bool Name(string? s)
    {
        if (string.IsNullOrEmpty(s) || s.Length > 128 || !Alpha(s[0]) || s is "self" or "this") return false;
        for (int i = 1; i < s.Length; i++) if (!Alpha(s[i]) && s[i] is not (>= '0' and <= '9')) return false;
        return true;
    }
    private static bool Type(Kind k) => k is Kind.I64 or Kind.Boolean or Kind.String;
    // Trusted compiler inputs, never externally supplied mutable guest state.
    public static Plan Build(ReadOnlySpan<Slot> schema, ReadOnlySpan<Item> items, ReadOnlySpan<string> ordinary)
    {
        const int cap = 16;
        if (schema.Length > cap || items.Length > cap || ordinary.Length > cap) return Fail(Status.Limit);
        if (schema.IsEmpty) return Fail(Status.Schema);
        for (int i = 0; i < schema.Length; i++)
        {
            var s = schema[i];
            if (!Name(s.Name) || !Type(s.Type)) return Fail(Status.Schema);
            for (int j = 0; j < i; j++) if (schema[j].Name == s.Name) return Fail(Status.Schema);
            foreach (string n in ordinary) if (n == s.Name) return Fail(Status.Schema);
        }
        uint seen = 0, defaults = 0;
        Span<int> map = stackalloc int[cap];
        for (int i = 0; i < items.Length; i++)
        {
            int j = 0;
            while (j < schema.Length && schema[j].Name != items[i].Name) j++;
            if (j == schema.Length) return Fail(Status.Unknown);
            uint bit = 1u << j;
            if ((seen & bit) != 0) return Fail(Status.Duplicate);
            if (!Type(items[i].Type) || schema[j].Type != items[i].Type) return Fail(Status.Type);
            seen |= bit; map[i] = j;
        }
        for (int j = 0; j < schema.Length; j++)
        {
            uint bit = 1u << j;
            if ((seen & bit) != 0) continue;
            if (!schema[j].HasDefault) return Fail(Status.Missing);
            defaults |= bit;
        }
        return new Plan(Status.Ok, defaults, map[..items.Length].ToArray());
    }
}
static class Program
{
    private static void Check(bool b) { if (!b) throw new Exception("metadata planner mismatch"); }
    public static void Main()
    {
        const int cap = 16;
        var names = Enumerable.Range(0, cap).Select(i => "s" + i).ToArray();
        var types = new[] { Kind.I64, Kind.Boolean, Kind.String };
        var schema = new Slot[cap];
        var items = new Item[cap];
        var expected = new int[cap];
        int checks = 0, denied = 0;
        for (int mode = 0; mode < 2; mode++)
        for (uint mask = 0; mask < 65536u; mask++)
        {
            uint required = mode == 0 ? 0 : 1u << (int)(mask % cap);
            for (int j = 0; j < cap; j++) schema[j] = new(names[j], types[j % 3], (required & (1u << j)) == 0);
            for (int rev = 0; rev < 2; rev++)
            {
                int n = 0;
                for (int i = 0; i < cap; i++)
                {
                    int j = rev == 0 ? i : cap - 1 - i;
                    if ((mask & (1u << j)) == 0) continue;
                    items[n] = new(names[j], types[j % 3]); expected[n++] = j;
                }
                var p = Plan.Build(schema, items.AsSpan(0, n), new[] { "args" });
                if ((mask & required) != required)
                { Check(p.Status == Status.Missing && p.Supplied == 0 && p.Defaults == 0); denied++; }
                else
                { Check(p.Status == Status.Ok && p.Supplied == n && p.Defaults == (65535u ^ mask)); Check(p.Mapping.SequenceEqual(expected.AsSpan(0, n))); }
                checks++;
            }
        }
        var one = new[] { new Slot("s0", Kind.I64, true) };
        var valid = new Item("s0", Kind.I64);
        foreach (var (list, status) in new (Item[], Status)[] {
            (new[] {valid, valid}, Status.Duplicate),
            (new[] {valid, new Item("x", Kind.I64)}, Status.Unknown),
            (new[] {new Item("s0", Kind.Boolean)}, Status.Type)
        }) {
            var p = Plan.Build(one, list, Array.Empty<string>());
            Check(p.Status == status && p.Supplied == 0 && p.Defaults == 0);
        }
        // Same noncontiguous 8-slot ordered subsets as the Java/native/JS
        // host tests. Every late failure must publish an empty plan.
        int[] active = {0,2,4,6,9,11,13,15};
        int paths = 0, permutations = 0, rejected = 0;
        string[] ordinary = {"args"};
        for (int j = 0; j < cap; j++) schema[j] = new(names[j],types[j%3],true);
        void Verify(int size, Status status, int n, uint mask)
        {
            var p = Plan.Build(schema,items.AsSpan(0,size),ordinary);
            Check(p.Status == status);
            permutations++;
            if (status != Status.Ok)
            {
                rejected++;
                Check(p.Supplied == 0 && p.Defaults == 0 && p.Mapping.IsEmpty);
            }
            else
            {
                Check(p.Supplied == n && p.Defaults == (65535u^mask));
                Check(p.Mapping.SequenceEqual(expected.AsSpan(0,n)));
            }
        }
        void Visit(int n, uint mask)
        {
            paths++;
            Verify(n,Status.Ok,n,mask);
            schema[0] = schema[0] with {HasDefault=false};
            schema[15] = schema[15] with {HasDefault=false};
            Verify(n,(mask&0x8001u)==0x8001u?Status.Ok:Status.Missing,n,mask);
            schema[0] = schema[0] with {HasDefault=true};
            schema[15] = schema[15] with {HasDefault=true};
            items[n] = new("unknown",Kind.I64);
            Verify(n+1,Status.Unknown,n,mask);
            if(n>0)
            {
                items[n]=items[0]; Verify(n+1,Status.Duplicate,n,mask);
                var old=items[n-1]; items[n-1]=old with {Type=types[(expected[n-1]+1)%3]};
                Verify(n,Status.Type,n,mask); items[n-1]=old;
            }
            foreach(int j in active)
            {
                uint bit=1u<<j; if((mask&bit)!=0)continue;
                expected[n]=j;items[n]=new(names[j],types[j%3]);Visit(n+1,mask|bit);
            }
        }
        Visit(0,0);
        Check(paths==109601 && permutations==548003 && rejected==354244);
        Console.WriteLine($"METADATA_PERMUTATION_HOST_ONLY paths={paths} checks={permutations} denied={rejected}");
        // Match the other backend host planner schema boundary matrix.
        int schemaChecks=0;
        void CheckName(string name, Status status)
        {
            var p=Plan.Build(new[]{new Slot(name,Kind.I64,true)},Array.Empty<Item>(),Array.Empty<string>());
            Check(p.Status==status && p.Supplied==0 && p.Mapping.IsEmpty && p.Defaults==(status==Status.Ok?1u:0u));
            schemaChecks++;
        }
        for(int c=0;c<256;c++)
        {
            bool alpha=(c>=65&&c<=90)||(c>=97&&c<=122)||c==95;
            bool digit=c>=48&&c<=57;
            CheckName(((char)c).ToString(),alpha?Status.Ok:Status.Schema);
            CheckName("x"+(char)c,alpha||digit?Status.Ok:Status.Schema);
        }
        foreach(int n in new[]{127,128,129})CheckName(new string('a',n),n<=128?Status.Ok:Status.Schema);
        foreach(string name in new[]{"","self","this"})CheckName(name,Status.Schema);
        foreach(string name in new[]{"Self","This","self_","this1"})CheckName(name,Status.Ok);
        Check(schemaChecks==522);
        Console.WriteLine($"METADATA_SCHEMA_HOST_ONLY {schemaChecks}");
        Check(checks == 262144 && denied == 81920);
        Console.WriteLine($"METADATA_NET_HOST_ONLY {checks} denied={denied} late_negatives=3");
    }
}
