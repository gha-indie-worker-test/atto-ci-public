using Ores.Net.Runtime;
static void Check(bool x){if(!x)throw new Exception("primitive ticket invariant");}
var a=new PhysicalReservationLedgerV1(12,2);var b=new PhysicalReservationLedgerV1(12,2);
ulong x=a.ReserveToken(4),y=a.ReserveToken(8);Check(x!=0&&y!=0&&x!=y&&a.Used==12);
ulong foreign=b.ReserveToken(2);Check(foreign!=0&&foreign!=x&&b.Used==2);
Check(!b.AcknowledgeReclaimToken(x)&&b.Used==2);
Check(b.AcknowledgeReclaimToken(foreign)&&b.Used==0);
Check(a.AcknowledgeReclaimToken(x)&&a.Used==8);
Check(!a.AcknowledgeReclaimToken(x)&&a.Used==8);
ulong z=a.ReserveToken(4);Check(z!=0&&z!=x&&z!=y&&a.Used==12);
Check(a.AcknowledgeReclaimToken(y)&&a.AcknowledgeReclaimToken(z)&&a.Used==0);
Check(!a.AcknowledgeReclaimToken(y)&&!a.AcknowledgeReclaimToken(0)&&!a.AcknowledgeReclaimToken(ulong.MaxValue));
// Simultaneously live ledgers must never mint colliding scalar tokens.
var unique=new HashSet<ulong>();
var owners=new List<(PhysicalReservationLedgerV1 Ledger,ulong Token)>();
for(int i=0;i<4096;i++){
 var ledger=new PhysicalReservationLedgerV1(1,1);ulong token=ledger.ReserveToken(1);
 Check(token!=0&&unique.Add(token));owners.Add((ledger,token));
}
foreach(var owner in owners)Check(owner.Ledger.AcknowledgeReclaimToken(owner.Token));
// The main bulk ledger remains preallocated and reuses slots without reusing ticket IDs.
var many=new PhysicalReservationLedgerV1(4096,4096);var tickets=new ulong[4096];
for(int i=0;i<tickets.Length;i++){tickets[i]=many.ReserveToken(1);Check(tickets[i]!=0);}
foreach(var ticket in tickets)Check(many.AcknowledgeReclaimToken(ticket));
Check(many.Used==0);
// Object and primitive APIs must not alias a slot.
var mixed=new PhysicalReservationLedgerV1(8,1);var objectReceipt=mixed.Reserve(4);
Check(objectReceipt is not null);Check(mixed.ReserveToken(4)==0&&mixed.Used==4);
Check(mixed.AcknowledgeReclaim(objectReceipt));ulong afterObject=mixed.ReserveToken(4);
Check(afterObject!=0&&mixed.Reserve(4) is null);
Check(mixed.AcknowledgeReclaimToken(afterObject)&&mixed.Used==0);
// Contended admission: cap 7, two simultaneous four-byte requests.
for(int round=0;round<64;round++){
 var contended=new PhysicalReservationLedgerV1(7,2);
 using var ready=new CountdownEvent(2);using var start=new ManualResetEventSlim(false);
 ulong[] results=new ulong[2];Exception?[] failures=new Exception?[2];
 var workers=Enumerable.Range(0,2).Select(i=>new Thread(()=>{
  try{ready.Signal();start.Wait();results[i]=contended.ReserveToken(4);}
  catch(Exception e){failures[i]=e;}
 })).ToArray();
 foreach(var worker in workers)worker.Start();
 ready.Wait();start.Set();foreach(var worker in workers)worker.Join();
 Check(failures.All(e=>e is null));
 Check((results[0]!=0)^(results[1]!=0));Check(contended.Used==4);
 Check(contended.AcknowledgeReclaimToken(results[0]!=0?results[0]:results[1]));
 Check(contended.Used==0);ulong reused=contended.ReserveToken(7);
 Check(reused!=0&&contended.AcknowledgeReclaimToken(reused)&&contended.Used==0);
}
// Sequence exhaustion never wraps or reissues a prior ticket.
var exhausted=new PhysicalReservationLedgerV1(1,1);
var sequenceField=typeof(PhysicalReservationLedgerV1).GetField("nextTicketSequence",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Instance)!;
sequenceField.SetValue(exhausted,(1UL<<40)-2UL);
ulong last=exhausted.ReserveToken(1);Check(last!=0&&last!=ulong.MaxValue);
Check(exhausted.ReserveToken(1)==0);
Check(exhausted.AcknowledgeReclaimToken(last));
Check(exhausted.ReserveToken(1)==0);
// Namespace exhaustion is fail-closed and cannot wrap to an old ledger namespace.
var namespaceField=typeof(PhysicalReservationLedgerV1).GetField("nextLedgerNamespace",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Static)!;
int savedNamespace=(int)namespaceField.GetValue(null)!;
namespaceField.SetValue(null,0x01000000);
bool namespaceExhausted=false;
try{_ = new PhysicalReservationLedgerV1(1,1);}catch(InvalidOperationException){namespaceExhausted=true;}
finally{namespaceField.SetValue(null,savedNamespace);}
Check(namespaceExhausted);
// Warm, then measure current-thread allocation only around primitive ticket calls.
var measured=new PhysicalReservationLedgerV1(1,1);
for(int i=0;i<20000;i++){ulong token=measured.ReserveToken(1);Check(token!=0);Check(measured.AcknowledgeReclaimToken(token));}
long before=GC.GetAllocatedBytesForCurrentThread();
for(int i=0;i<100000;i++){ulong token=measured.ReserveToken(1);Check(token!=0);Check(measured.AcknowledgeReclaimToken(token));}
long allocated=GC.GetAllocatedBytesForCurrentThread()-before;Check(allocated==0);
Console.WriteLine($"NET_PRIMITIVE_TICKET_PASS operations=208204 measured_cycles=100000 allocated_bytes={allocated} stale_foreign_duplicate=3 contention_rounds=64");
