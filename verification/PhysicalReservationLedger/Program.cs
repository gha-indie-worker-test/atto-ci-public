using Ores.Net.Runtime;
using Receipt=Ores.Net.Runtime.PhysicalReservationLedgerV1.Receipt;
static class Program {
 static void Require(bool b){if(!b)throw new Exception("ledger mismatch");}
 static void Main(){
  long histories=0,steps=0,admissions=0,refunds=0,denials=0;
  for(int word=0;word<32768;word++){
   var l=new PhysicalReservationLedgerV1(7,2);var foreign=new PhysicalReservationLedgerV1(7,2);
   var outsider=foreign.Reserve(1);var receipts=new Receipt?[2];var stale=new Receipt?[2];var charges=new ulong[2];
   int digits=word;
   for(int d=0;d<5;d++){
    int op=digits%8;digits/=8;int i=op%2;
    if(op<4){
     ulong size=op<2?3UL:5UL;
     if(receipts[i] is null){
      bool accepted=charges[0]+charges[1]+size<=7;var r=l.Reserve(size);Require((r is not null)==accepted);
      if(accepted){receipts[i]=r;charges[i]=size;admissions++;}else denials++;
     }
    }else if(op<6){
     bool expected=receipts[i] is not null;Require(l.AcknowledgeReclaim(receipts[i])==expected);
     if(expected){stale[i]=receipts[i];receipts[i]=null;charges[i]=0;refunds++;}else denials++;
    }else{Require(!l.AcknowledgeReclaim(stale[i]??outsider));denials++;}
    Require(l.Used==charges[0]+charges[1]&&foreign.Used==1);steps++;
   }
   foreach(var r in receipts)if(r is not null)Require(l.AcknowledgeReclaim(r));
   Require(l.Used==0);histories++;
  }
  Require(histories==32768&&steps==163840);
  Console.WriteLine($"LEDGER_PASS histories={histories} steps={steps} admissions={admissions} refunds={refunds} denials={denials}");
  var full=new PhysicalReservationLedgerV1(ulong.MaxValue,1);var peer=new PhysicalReservationLedgerV1(ulong.MaxValue,1);
  var r0=full.Reserve(ulong.MaxValue);Require(r0 is not null&&full.Used==ulong.MaxValue&&full.Reserve(1) is null&&!peer.AcknowledgeReclaim(r0)&&!full.AcknowledgeReclaim(new Receipt()));
  Require(full.AcknowledgeReclaim(r0)&&!full.AcknowledgeReclaim(r0));var next=full.Reserve(1);
  Require(next is not null&&!full.AcknowledgeReclaim(r0)&&full.Used==1&&full.AcknowledgeReclaim(next));
  try{full.Reserve(0);throw new Exception("zero accepted");}catch(ArgumentOutOfRangeException){}
  for(int round=0;round<128;round++){
   var ledger=new PhysicalReservationLedgerV1(7,2);using var barrier=new Barrier(2);
   var results=new Receipt?[2];var tasks=new Task[2];
   for(int i=0;i<2;i++){int k=i;tasks[i]=Task.Factory.StartNew(()=>{barrier.SignalAndWait();results[k]=ledger.Reserve(4);barrier.SignalAndWait();},CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);}
   Require(Task.WaitAll(tasks,TimeSpan.FromSeconds(10)));
   Require((results[0] is not null)^(results[1] is not null));Require(ledger.Used==4);
   foreach(var r in results)if(r is not null)Require(ledger.AcknowledgeReclaim(r));
   Require(ledger.Used==0);
  }
  Console.WriteLine("CONCURRENT_LEDGER_PASS rounds=128 competitors=2");
 }
}
