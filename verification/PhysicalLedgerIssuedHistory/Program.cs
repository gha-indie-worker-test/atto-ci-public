using Ores.Net.Runtime;
using Receipt=Ores.Net.Runtime.PhysicalReservationLedgerV1.Receipt;
static class Program {
 sealed class Issued {
  public int Owner;public ulong Charge,Token;public Receipt? Object;public bool Live=true;
 }
 static void Require(bool b){if(!b)throw new Exception("issued history mismatch");}
 static void Main(){
  long[] counts=new long[8];
  for(int slots=1;slots<=2;slots++)for(int word=0;word<32768;word++){
   var owners=new[]{new PhysicalReservationLedgerV1(3,slots),new PhysicalReservationLedgerV1(4,slots)};
   var issued=new List<Issued>();int code=word;
   for(int depth=0;depth<5;depth++){
    int op=code%8;code/=8;
    if(op<4){
     int i=op/2;bool scalar=(op&1)!=0;ulong c=scalar?2UL:1UL,used=0;int count=0;
     foreach(var r in issued)if(r.Owner==i&&r.Live){used+=r.Charge;count++;}
     bool ok=count<slots&&used+c<=(ulong)(3+i);
     ulong token=scalar?owners[i].ReserveToken(c):0;var obj=scalar?null:owners[i].Reserve(c);
     Require((scalar?token!=0:obj!=null)==ok);
     if(ok){foreach(var r in issued)Require(scalar?r.Token!=token:!ReferenceEquals(r.Object,obj));issued.Add(new Issued{Owner=i,Charge=c,Token=token,Object=obj});counts[2]++;}else counts[3]++;
    }else{
     int i=(op-4)/2;var r=issued.Count==0?null:issued[(op&1)!=0?issued.Count-1:0];
     bool ok=r!=null&&r.Live&&r.Owner==i;
     bool result=r==null?owners[i].AcknowledgeReclaimToken(0):r.Token!=0?owners[i].AcknowledgeReclaimToken(r.Token):owners[i].AcknowledgeReclaim(r.Object);
     Require(result==ok);
     if(ok){r!.Live=false;counts[4]++;}else{counts[5]++;if(r!=null&&r.Owner!=i)counts[6]++;if(r!=null&&!r.Live)counts[7]++;}
    }
    for(int i=0;i<2;i++){ulong c=0;foreach(var r in issued)if(r.Owner==i&&r.Live)c+=r.Charge;Require(owners[i].Used==c);}
    counts[1]++;
   }
   foreach(var r in issued)if(r.Live)Require(r.Token!=0?owners[r.Owner].AcknowledgeReclaimToken(r.Token):owners[r.Owner].AcknowledgeReclaim(r.Object));
   foreach(var l in owners)Require(l.Used==0);
   counts[0]++;
  }
  Require(counts[0]==65536&&counts[1]==327680&&counts.Skip(2).All(x=>x>0));
  Console.WriteLine("NET_MIXED_ISSUED_HISTORY_PASS "+string.Join(",",counts));
 }
}
