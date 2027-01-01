namespace Atto.Net.ActorRuntime;

// Advisory only: this type grants no authority to bind CPUs or allocate pages.
public sealed class CarrierTopologyPlan
{
    public const int MaxLanes = 512;
    public readonly record struct Location(int Cpu, int Package, int Core, int L2, int Llc, int Numa)
    {
        public static Location Unknown => new(-1,-1,-1,-1,-1,-1);
        public bool Valid => Cpu >= -1 && Package >= -1 && Core >= -1 && L2 >= -1 && Llc >= -1 && Numa >= -1
            && (Cpu >= 0 || (Package == -1 && Core == -1 && L2 == -1 && Llc == -1 && Numa == -1))
            && (Package >= 0 || (Core == -1 && L2 == -1 && Llc == -1));
    }
    private readonly int[][][] peers;
    private CarrierTopologyPlan(int[][][] peers) => this.peers = peers;
    public static int? Tier(Location a, Location b)
    {
        if (!a.Valid || !b.Valid) return null;
        bool pkg = a.Package >= 0 && a.Package == b.Package;
        if (pkg && a.Core >= 0 && a.Core == b.Core) return 0;
        if (pkg && a.L2 >= 0 && a.L2 == b.L2) return 1;
        if (pkg && a.Llc >= 0 && a.Llc == b.Llc) return 2;
        if (a.Numa >= 0 && a.Numa == b.Numa) return 3;
        return 4;
    }
    public static CarrierTopologyPlan? Build(ReadOnlySpan<Location> locations)
    {
        if (locations.Length < 1 || locations.Length > MaxLanes) return null;
        var snapshot = locations.ToArray();
        foreach (var l in snapshot) if (!l.Valid) return null;
        var rows = new int[snapshot.Length][][];
        for (int i=0; i<snapshot.Length; i++)
        {
            var groups = new List<int>[5];
            for (int g=0;g<5;g++) groups[g] = new();
            for (int j=0;j<snapshot.Length;j++)
                if (j!=i) groups[Tier(snapshot[i],snapshot[j])!.Value].Add(j);
            rows[i] = new int[5][];
            for (int g=0;g<5;g++) rows[i][g]=groups[g].ToArray();
        }
        return new CarrierTopologyPlan(rows);
    }
    private static int Wrap(int rotation,int rank,int count)
    {
        long x=((long)rotation+rank)%count;
        return (int)(x<0?x+count:x);
    }
    public int? Victim(int thief,int rank,int rotation)
    {
        if (thief<0 || thief>=peers.Length || rank<0 || rank>=peers.Length-1) return null;
        foreach (var group in peers[thief])
        {
            if (rank<group.Length) return group[Wrap(rotation,rank,group.Length)];
            rank-=group.Length;
        }
        return null;
    }
    public int? GlobalVictim(int thief,int rank,int rotation)
    {
        if (thief<0 || thief>=peers.Length || rank<0 || rank>=peers.Length-1) return null;
        int k=Wrap(rotation,rank,peers.Length-1);
        return k>=thief?k+1:k;
    }
}
