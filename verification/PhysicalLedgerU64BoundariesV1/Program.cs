using Ores.Net.Runtime;
static void Check(bool ok){if(!ok)throw new Exception("boundary oracle");}
ulong h=1UL<<63,m=ulong.MaxValue;
ulong[] v={0,1,2,h-1,h,h+1,m-1,m};
int cases=0,admit=0,deny=0;
foreach(ulong cap in v)for(int a=1;a<v.Length;a++)for(int b=1;b<v.Length;b++)for(int order=0;order<2;order++){
 var l=new PhysicalReservationLedgerV1(cap,2);
 var receipts=new PhysicalReservationLedgerV1.Receipt?[2];
 ulong[] sizes={v[a],v[b]};UInt128 used=0;
 for(int i=0;i<2;i++){
  bool expected=used+sizes[i]<=cap;var r=l.Reserve(sizes[i]);Check((r!=null)==expected);
  if(r!=null){receipts[i]=r;used+=sizes[i];admit++;}else deny++;
  Check((UInt128)l.Used==used);
 }
 foreach(int i in new[]{order,1-order})if(receipts[i]!=null){
  Check(l.AcknowledgeReclaim(receipts[i]));used-=sizes[i];
  Check(!l.AcknowledgeReclaim(receipts[i]));Check((UInt128)l.Used==used);
 }
 Check(l.Used==0);cases++;
}
Check(cases==784&&admit==622&&deny==946);
Console.WriteLine("LEDGER_U64_PASS cases=784 admits=622 denies=946");


 // Reuse a physical slot, then attempt a stale or foreign receipt.
 foreach(ulong cap in v.Skip(1)){
  var ledger=new PhysicalReservationLedgerV1(cap,1);
  var other=new PhysicalReservationLedgerV1(cap,1);
  var stale=ledger.Reserve(cap);
  var foreign=other.Reserve(cap);
  Check(stale!=null&&foreign!=null);
  Check(ledger.Reserve(1)==null&&ledger.Used==cap);
  Check(ledger.AcknowledgeReclaim(stale)&&ledger.Used==0);
  var current=ledger.Reserve(cap);
  Check(current!=null&&!ReferenceEquals(stale,current));
  Check(!ledger.AcknowledgeReclaim(stale)&&ledger.Used==cap);
  Check(!ledger.AcknowledgeReclaim(foreign)&&ledger.Used==cap&&other.Used==cap);
  Check(!ledger.AcknowledgeReclaim(null)&&ledger.Used==cap);
  Check(ledger.AcknowledgeReclaim(current)&&other.AcknowledgeReclaim(foreign));
  Check(ledger.Used==0&&other.Used==0);
 }
 Console.WriteLine("LEDGER_RECEIPT_IDENTITY_PASS caps=7");

// Both independent final-generation refunds and duplicate refunds race against the
// same production lock. The test-only seed avoids reflection in Native AOT.
for(int round=0;round<128;round++){
 var ledger=new PhysicalReservationLedgerV1(m,2);
 var foreign=new PhysicalReservationLedgerV1(m,2);
 ledger.SeedFinalGenerationForTest();
 var first=ledger.Reserve(h);
 var second=ledger.Reserve(h-1);
 Check(first!=null&&second!=null&&ledger.Used==m);
 Check(ledger.Reserve(1)==null&&!foreign.AcknowledgeReclaim(first));
 using var start=new System.Threading.Barrier(2);
 var a=Task.Run(()=>{start.SignalAndWait();return ledger.AcknowledgeReclaim(first);});
 var b=Task.Run(()=>{start.SignalAndWait();return ledger.AcknowledgeReclaim(second);});
 Check(Task.WaitAll(new Task[]{a,b},TimeSpan.FromSeconds(10)));
 Check(a.Result&&b.Result&&ledger.Used==0&&foreign.Used==0);
 Check(ledger.Reserve(1)==null&&!ledger.AcknowledgeReclaim(first)&&!ledger.AcknowledgeReclaim(second));
}
for(int round=0;round<128;round++){
 var ledger=new PhysicalReservationLedgerV1(m,1);
 ledger.SeedFinalGenerationForTest();
 var receipt=ledger.Reserve(m);
 Check(receipt!=null);
 using var start=new System.Threading.Barrier(2);
 var a=Task.Run(()=>{start.SignalAndWait();return ledger.AcknowledgeReclaim(receipt);});
 var b=Task.Run(()=>{start.SignalAndWait();return ledger.AcknowledgeReclaim(receipt);});
 Check(Task.WaitAll(new Task[]{a,b},TimeSpan.FromSeconds(10)));
 Check((a.Result^b.Result)&&ledger.Used==0&&ledger.Reserve(1)==null);
}
Console.WriteLine("LEDGER_FINAL_GENERATION_PASS sibling_rounds=128 duplicate_rounds=128");
