using Ores.Net.Runtime;
using Receipt=Ores.Net.Runtime.PhysicalReservationLedgerV1.Receipt;
static class Program {
 sealed class Issued {
  public int Owner;public ulong Charge,Reserved,Token;public Receipt? Object;public bool Live=true;
 }
 static void Require(bool b){if(!b)throw new Exception("issued history mismatch");}
 static void Main(){
  long[] counts=new long[8];
  for(int slots=1;slots<=2;slots++)for(int word=0;word<32768;word++){
   var owners=new[]{new PhysicalReservationLedgerV1(3,4,slots),new PhysicalReservationLedgerV1(4,5,slots)};
   var issued=new List<Issued>();int code=word;
   for(int depth=0;depth<5;depth++){
    int op=code%8;code/=8;
    if(op<4){
     int i=op/2;bool scalar=(op&1)!=0;ulong c=scalar?2UL:1UL,p=c+1,used=0,reserved=0;int count=0;
     foreach(var r in issued)if(r.Owner==i&&r.Live){used+=r.Charge;reserved+=r.Reserved;count++;}
     bool ok=count<slots&&used+c<=(ulong)(3+i)&&reserved+p<=(ulong)(4+i);
     ulong token=scalar?owners[i].ReserveToken(c,p):0;var obj=scalar?null:owners[i].Reserve(c,p);
     Require((scalar?token!=0:obj!=null)==ok);
     if(ok){foreach(var r in issued)Require(scalar?r.Token!=token:!ReferenceEquals(r.Object,obj));issued.Add(new Issued{Owner=i,Charge=c,Reserved=p,Token=token,Object=obj});counts[2]++;}else counts[3]++;
    }else{
     int i=(op-4)/2;var r=issued.Count==0?null:issued[(op&1)!=0?issued.Count-1:0];
     bool ok=r!=null&&r.Live&&r.Owner==i;
     bool result=r==null?owners[i].AcknowledgeReclaimToken(0):r.Token!=0?owners[i].AcknowledgeReclaimToken(r.Token):owners[i].AcknowledgeReclaim(r.Object);
     Require(result==ok);
     if(ok){r!.Live=false;counts[4]++;}else{counts[5]++;if(r!=null&&r.Owner!=i)counts[6]++;if(r!=null&&!r.Live)counts[7]++;}
    }
    for(int i=0;i<2;i++){ulong c=0,p=0;foreach(var r in issued)if(r.Owner==i&&r.Live){c+=r.Charge;p+=r.Reserved;}Require(owners[i].Usage()==(c,p)&&owners[i].Used==c);}
    counts[1]++;
   }
   foreach(var r in issued)if(r.Live)Require(r.Token!=0?owners[r.Owner].AcknowledgeReclaimToken(r.Token):owners[r.Owner].AcknowledgeReclaim(r.Object));
   foreach(var l in owners)Require(l.Usage()==(0UL,0UL));
   counts[0]++;
  }
  Require(counts.SequenceEqual(new long[]{65536,327680,122369,41471,39362,124478,50176,21628}));
  Console.WriteLine("NET_DUAL_ISSUED_HISTORY_PASS "+string.Join(",",counts));
  Boundaries();
 }
 static void Boundaries(){
  ulong m=ulong.MaxValue,h=1UL<<63;
  ulong[] v={1,2,h-1,h,h+1,m-1,m};
  int cases=0;
  foreach(ulong cap in v)foreach(ulong pc in v)foreach(ulong c in v)foreach(ulong p in v){
   if(p<c)continue;
   var l=new PhysicalReservationLedgerV1(cap,pc,2);
   var token=l.ReserveToken(c,p);bool ok=c<=cap&&p<=pc;
   Require((token!=0)==ok);
   var r=l.Reserve(1,1);bool ok2=(UInt128)(ok?c:0)+1<=cap&&(UInt128)(ok?p:0)+1<=pc;
   Require((r!=null)==ok2);
   Require(l.Usage()==((ok?c:0)+(ok2?1UL:0),(ok?p:0)+(ok2?1UL:0)));
   if(ok){Require(l.AcknowledgeReclaimToken(token));Require(!l.AcknowledgeReclaimToken(token));}
   if(ok2){Require(l.AcknowledgeReclaim(r));Require(!l.AcknowledgeReclaim(r));}
   Require(l.Usage()==(0UL,0UL));cases++;
  }
  Require(cases==1372);
  var invalid=new PhysicalReservationLedgerV1(m,m,2);
  try{invalid.Reserve(2,1);throw new Exception("invalid reserve accepted");}catch(ArgumentOutOfRangeException){}
  try{invalid.ReserveToken(0,1);throw new Exception("zero charge accepted");}catch(ArgumentOutOfRangeException){}
  Require(invalid.Usage()==(0UL,0UL));
  for(int round=0;round<128;round++){
   var l=new PhysicalReservationLedgerV1(8,7,2);
   using var barrier=new Barrier(2);
   var a=Task.Run(()=>{barrier.SignalAndWait();return l.ReserveToken(3,4);});
   var b=Task.Run(()=>{barrier.SignalAndWait();return l.Reserve(3,4);});
   Require(Task.WaitAll(new Task[]{a,b},TimeSpan.FromSeconds(10)));
   Require((a.Result!=0)^(b.Result!=null));Require(l.Usage()==(3UL,4UL));
   if(a.Result!=0)Require(l.AcknowledgeReclaimToken(a.Result));
   if(b.Result!=null)Require(l.AcknowledgeReclaim(b.Result));
   Require(l.Usage()==(0UL,0UL));
  }
  Console.WriteLine("NET_DUAL_BOUNDARY_PASS cases=1372 contention=128");
 }
}
