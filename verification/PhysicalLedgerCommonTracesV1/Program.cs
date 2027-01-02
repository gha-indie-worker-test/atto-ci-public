using Ores.Net.Runtime;
static void Check(bool ok){if(!ok)throw new Exception("ledger oracle mismatch");}
int admits=0,denies=0,refunds=0,empty=0;
for(int cap=0;cap<=8;cap++)for(int trace=0;trace<3125;trace++){
 var l=new PhysicalReservationLedgerV1((ulong)cap,2);var foreign=new PhysicalReservationLedgerV1((ulong)cap,2);
 var slots=new PhysicalReservationLedgerV1.Receipt?[2];int[] model=new int[2];int q=trace;
 for(int j=0;j<5;j++){
  int op=q%5;q/=5;
  if(op<3){
   int n=1<<op,i=model[0]==0?0:model[1]==0?1:2;
   bool expected=i<2&&n<=cap-model[0]-model[1];
   var r=l.Reserve((ulong)n);Check((r!=null)==expected);
   if(expected){Check(!foreign.AcknowledgeReclaim(r));Check(foreign.Used==0);slots[i]=r;model[i]=n;admits++;}else denies++;
  }else{
   int i=op-3;
   if(slots[i]!=null){Check(l.AcknowledgeReclaim(slots[i]));Check(!l.AcknowledgeReclaim(slots[i]));slots[i]=null;model[i]=0;refunds++;}
   else{Check(model[i]==0);empty++;}
  }
  Check(l.Used==(ulong)(model[0]+model[1]));
 }
 foreach(var receipt in slots)if(receipt!=null)Check(l.AcknowledgeReclaim(receipt));
 Check(l.Used==0);
}
Check(admits==43613&&denies==40762&&refunds==16651&&empty==39599);
Console.WriteLine("COMMON_LEDGER_PASS traces=28125 steps=140625 admits=43613 denies=40762 refunds=16651 empty=39599");
