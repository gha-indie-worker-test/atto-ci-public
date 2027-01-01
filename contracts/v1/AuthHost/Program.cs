using System.Buffers.Binary;

enum Decision { Invalid, CheckAuthority, ClaimsEligible }
readonly record struct Floor(int Scope, ulong Id, ulong Version);
readonly record struct Certificate(ulong Generation, ulong Cursor, ulong Issued, ulong Expires, bool Authenticated);
sealed class Cache
{
    private readonly int capacity;
    private Dictionary<(int, ulong), ulong> floors = new();
    private ulong generation, cursor, lastNow;
    private bool ready;
    public Cache(ulong generation, ulong cursor, int capacity, Floor[] entries, bool verified)
    {
        this.generation = generation; this.cursor = cursor; this.capacity = capacity;
        ready = verified && cursor != ulong.MaxValue && capacity >= 0 && entries.Length <= capacity;
        if (ready) foreach (var f in entries)
            if (f.Scope is < 0 or > 3 || !floors.TryAdd((f.Scope, f.Id), f.Version)) { ready = false; break; }
    }
    public bool Apply(ulong gen, ulong seq, Floor f, bool authenticated)
    {
        var key = (f.Scope, f.Id);
        if (!ready || !authenticated || gen != generation || cursor == ulong.MaxValue || seq != cursor + 1 ||
            f.Scope is < 0 or > 3 || f.Version < floors.GetValueOrDefault(key) ||
            (!floors.ContainsKey(key) && floors.Count >= capacity))
        { ready = false; return false; }
        try { floors[key] = f.Version; }
        catch (OutOfMemoryException) { ready = false; throw; }
        cursor = seq; if (seq == ulong.MaxValue) ready = false;
        return true;
    }
    public bool Recover(ulong gen, ulong seq, Floor[] entries, bool verified, bool clockTrusted, ulong now)
    {
        if (ready || !verified || !clockTrusted || now < lastNow || gen <= generation) return false;
        var candidate = new Cache(gen, seq, capacity, entries, true);
        if (!candidate.ready) return false;
        foreach (var pair in floors)
            if (!candidate.floors.TryGetValue(pair.Key, out var v) || v < pair.Value) return false;
        floors = candidate.floors; generation = gen; cursor = seq; lastNow = now; ready = true;
        return true;
    }
    public Decision Check(ulong[] ids, ulong[] versions, bool envelope, bool strong, Certificate cert, ulong now)
    {
        if (now < lastNow) ready = false; else lastNow = now;
        if (!envelope || ids.Length != 4 || versions.Length != 4) return Decision.Invalid;
        if (strong || !ready || !cert.Authenticated || cert.Generation != generation ||
            cert.Cursor != cursor || now < cert.Issued || now >= cert.Expires) return Decision.CheckAuthority;
        for (int i = 0; i < 4; i++)
            if (versions[i] < floors.GetValueOrDefault((i, ids[i]))) return Decision.CheckAuthority;
        return Decision.ClaimsEligible;
    }
}
static class Program
{
    static int checks;
    static void Require(bool ok) { checks++; if (!ok) throw new InvalidOperationException("auth regression"); }
    static Certificate Cert(ulong gen, ulong seq) => new(gen, seq, 10, 20, true);
    static byte[] Encode(ulong value) { var bytes = new byte[8]; BinaryPrimitives.WriteUInt64BigEndian(bytes, value); return bytes; }
    static ulong Decode(byte[] bytes) => bytes.Length == 8 ? BinaryPrimitives.ReadUInt64BigEndian(bytes) : throw new ArgumentException("width");
    static void Main()
    {
        ulong[] ids = [7,7,7,7], zero = [0,0,0,0];
        for (int mask = 0; mask < 16; mask++)
        for (int omitted = 0; omitted < 4; omitted++)
        {
            var versions = Enumerable.Range(0,4).Select(i => (mask & (1 << i)) != 0 ? ulong.MaxValue : 1UL << 63).ToArray();
            var fs = Enumerable.Range(0,4).Select(i => new Floor(i,7,versions[i])).ToArray();
            var c = new Cache(1,0,4,fs,true);
            Require(!c.Apply(1,2,new Floor(omitted,7,ulong.MaxValue),true));
            Require(!c.Recover(2,0,fs.Where((_,i) => i != omitted).ToArray(),true,true,10));
            Require(!c.Recover(2,0,fs.Select((f,i) => i == omitted ? f with { Version = f.Version - 1 } : f).ToArray(),true,true,10));
            Require(c.Recover(2,0,fs,true,true,10));
            var stale = (ulong[])versions.Clone(); stale[omitted]--;
            Require(c.Check(ids,stale,true,false,Cert(2,0),10) == Decision.CheckAuthority);
            Require(c.Check(ids,versions,true,false,Cert(2,0),10) == Decision.ClaimsEligible);
        }
        for (ulong now = 9; now <= 21; now++)
        {
            var c = new Cache(1,0,4,[],true);
            Require((c.Check(ids,zero,true,false,Cert(1,0),now) == Decision.ClaimsEligible) == (now >= 10 && now < 20));
        }
        var terminal = new Cache(1,ulong.MaxValue-1,4,[],true);
        Require(terminal.Apply(1,ulong.MaxValue,new Floor(0,7,1),true));
        Require(terminal.Check(ids,zero,true,false,Cert(1,ulong.MaxValue),10) == Decision.CheckAuthority);
        ulong[] values = [0,1,(1UL<<63)-1,1UL<<63,ulong.MaxValue-1,ulong.MaxValue];
        string[] hex = ["0000000000000000","0000000000000001","7FFFFFFFFFFFFFFF","8000000000000000","FFFFFFFFFFFFFFFE","FFFFFFFFFFFFFFFF"];
        for (int i=0;i<values.Length;i++)
        {
            Require(Convert.ToHexString(Encode(values[i])) == hex[i]);
            Require(Decode(Encode(values[i])) == values[i]);
            foreach (var b in values) Require(Math.Sign(Encode(values[i]).AsSpan().SequenceCompareTo(Encode(b))) == values[i].CompareTo(b));
        }
        foreach (int n in new[] {0,7,9})
        {
            bool rejected=false; try { Decode(new byte[n]); } catch (ArgumentException) { rejected=true; }
            Require(rejected);
        }
        Console.WriteLine($"SPARSE_AUTH_NET_HOST_PASS checks={checks}");
    }
}
