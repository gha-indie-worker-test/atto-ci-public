namespace Ores.Net.Runtime;

// Compiler-host planning only. Typed producer authenticates independent affine
// identities, complete effects/edges and fixed type/range. Not runtime authority.
public static class TemporalIdentityPlanV2
{
    public enum Op { Read, Write, AcquireR, AcquireW, Release, Pure, Unknown, Suspend, Stop }
    public readonly record struct Edge(int To, bool Exceptional);
    public sealed record Node(Op Operation, int Id, Edge[] Edges);
    public readonly record struct Decision(int Facts, bool Omit); // -1 = unreachable
    private static bool Local(Op op) => op >= Op.Read && op <= Op.Release;
    private static ArgumentException Bad() => new("E_TEMPORAL_CFG_V2_INPUT");
    private static int Transfer(int facts, Node v)
    {
        if (v.Operation is Op.Unknown or Op.Suspend) return 0;
        if (!Local(v.Operation)) return facts;
        int shift=2*v.Id, old=(facts>>shift)&3;
        int next=v.Operation switch { Op.Release=>0, Op.AcquireR=>1, Op.Read=>old|1, _=>3 };
        return (facts&~(3<<shift))|(next<<shift);
    }
    public static Decision[] Plan(int count, Node[] nodes)
    {
        if(count<1||count>8||nodes is null||nodes.Length<1||nodes.Length>64)throw Bad();
        int n=nodes.Length;
        var graph=new Node[n];
        for(int i=0;i<n;i++){
            var v=nodes[i];
            if(v is null||v.Operation<Op.Read||v.Operation>Op.Stop||v.Edges is null||v.Edges.Length>2*n||
               (Local(v.Operation)?v.Id<0||v.Id>=count:v.Id!=-1))throw Bad();
            var edges=(Edge[])v.Edges.Clone();var seen=new bool[2*n];
            foreach(var e in edges){
                if(e.To<0||e.To>=n)throw Bad();
                int key=2*e.To+(e.Exceptional?1:0);
                if(seen[key])throw Bad();seen[key]=true;
            }
            graph[i]=new(v.Operation,v.Id,edges);
        }
        var facts=new int[n];Array.Fill(facts,-1);facts[0]=0;
        var queued=new bool[n];queued[0]=true;
        var q=new Queue<int>();q.Enqueue(0);int enqueues=1;
        while(q.Count!=0){
            int p=q.Dequeue();queued[p]=false;
            int normal=Transfer(facts[p],graph[p]);
            foreach(var e in graph[p].Edges){
                int v=e.To,output=e.Exceptional?0:normal,next=facts[v]<0?output:facts[v]&output;
                if(next!=facts[v]){
                    facts[v]=next;
                    if(!queued[v]){
                        queued[v]=true;q.Enqueue(v);
                        if(++enqueues>(2*count+1)*n+1)throw new InvalidOperationException("E_TEMPORAL_CFG_V2_NONCONVERGENT");
                    }
                }
            }
        }
        var result=new Decision[n];
        for(int i=0;i<n;i++){
            var v=graph[i];int need=v.Operation==Op.Read?1:v.Operation==Op.Write?2:0;
            result[i]=new(facts[i],facts[i]>=0&&need!=0&&(facts[i]&(need<<(2*v.Id)))!=0);
        }
        return result;
    }
}
