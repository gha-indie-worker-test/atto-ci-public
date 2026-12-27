using static Ores.Net.Runtime.TemporalIdentityPlanV2;
using static Ores.Net.Runtime.TemporalIdentityPlanV2.Op;
static Edge E(int to,bool ex=false)=>new(to,ex);
static Node N(Op op,int id,params Edge[] es)=>new(op,id,es);
static void Check(bool b){if(!b)throw new Exception("assertion");}
static void Deny(Action a){try{a();throw new Exception("accepted");}catch(ArgumentException){}}
var a=Plan(2,[N(AcquireW,0,E(1)),N(AcquireR,1,E(2)),N(Release,0,E(3)),N(Read,1,E(4)),N(Write,0)]);
Check(a[3].Omit&&!a[4].Omit);
var b=Plan(2,[N(AcquireW,0,E(1),E(2,true)),N(Read,0,E(3)),N(Pure,-1,E(3)),N(Write,0)]);
Check(b[1].Omit&&!b[3].Omit);
var c=Plan(2,[N(AcquireW,0,E(1)),N(Read,0,E(2),E(2,true)),N(Read,0,E(1))]);Check(c[1].Omit&&!c[2].Omit);
var d=Plan(2,[N(AcquireW,0,E(1)),N(Read,0,E(2),E(2,true)),N(Pure,-1,E(1))]);Check(!d[1].Omit&&d[2].Facts==0);
var w=Plan(2,[N(AcquireW,0,E(1)),N(Write,0,E(2),E(2,true)),N(Read,0,E(1))]);Check(!w[1].Omit&&!w[2].Omit);
var hi=Plan(8,[N(AcquireW,7,E(1)),N(Read,7),N(Write,7)]);Check(hi[1].Facts==49152&&hi[1].Omit&&hi[2].Facts==-1&&!hi[2].Omit);
Deny(()=>Plan(0,[N(Pure,-1)]));Deny(()=>Plan(9,[N(Pure,-1)]));Deny(()=>Plan(2,[]));Deny(()=>Plan(2,[N(Read,2)]));
Deny(()=>Plan(2,[N(Unknown,0)]));Deny(()=>Plan(2,[N((Op)99,-1)]));Deny(()=>Plan(2,[N(Pure,-1,E(1))]));Deny(()=>Plan(2,[N(Pure,-1,E(0),E(0))]));
var labels=new List<Node>();
foreach(Op op in Enum.GetValues<Op>()){if(op<=Release){labels.Add(N(op,0));labels.Add(N(op,1));}else labels.Add(N(op,-1));}
long graphs=0,states=0,checks=0,omitted=0,retained=0,exceptionEdges=0;
for(int bits=0;bits<256;bits++){
    var edges=new Edge[2][];
    for(int i=0;i<2;i++){var es=new List<Edge>();for(int j=0;j<2;j++)for(int k=0;k<2;k++)if((bits&(1<<(4*i+2*j+k)))!=0)es.Add(E(j,k==1));edges[i]=es.ToArray();}
    foreach(var x in labels)foreach(var y in labels){
        Node[] nodes=[N(x.Operation,x.Id,edges[0]),N(y.Operation,y.Id,edges[1])];var decisions=Plan(2,nodes);graphs++;
        var q=new int[18];for(int i=0;i<9;i++)q[i]=i;int tail=9,seen=511;
        for(int k=0;k<tail;k++){
            int v=q[k]/9,s=q[k]%9;var z=nodes[v];int power=z.Id==1?3:1,loan=(s/power)%3;states++;
            if(z.Operation is Read or Write){checks++;if(decisions[v].Omit){omitted++;Check(z.Operation==Read?loan>0:loan==2);}else retained++;}
            int normal=z.Operation switch{
                Read=>loan==0?0:1<<s,Write=>loan!=2?0:1<<s,
                AcquireR=>loan!=0?0:1<<(s+power),AcquireW=>loan!=0?0:1<<(s+2*power),
                Release=>1<<(s-loan*power),Unknown or Suspend=>511,_=>1<<s};
            foreach(var edge in edges[v]){
                int values=edge.Exceptional?511:normal;if(edge.Exceptional)exceptionEdges++;
                for(int t=0;t<9;t++)if((values&(1<<t))!=0){int dest=edge.To*9+t;if((seen&(1<<dest))==0){seen|=1<<dest;q[tail++]=dest;}}
            }
        }
    }
}
Check(graphs==50176&&states==768384&&checks==218880&&omitted==1344&&retained==217536&&exceptionEdges==779328);
Console.WriteLine($"TEMPORAL_IDENTITY_V2_PASS graphs={graphs} states={states} checks={checks} omitted={omitted} retained={retained} exceptionEdges={exceptionEdges}");
