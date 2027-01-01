namespace Ores.Net.Runtime;

// Trusted host accounting only. Reclaim acknowledgement requires actual free.
public sealed class PhysicalReservationLedgerV1 {
 public sealed class Receipt { internal Receipt() {} }
 private readonly object gate=new();
 private readonly ulong cap,physicalCap;
 private readonly Receipt?[] receipts;
 private readonly ulong[] charges,reservations,generations,tickets;
 // Process-wide namespace + per-ledger sequence makes scalar tokens foreign-safe.
 private const int MaxLedgerNamespace=0x00ff_ffff;
 private const ulong TicketSequenceLimit=(1UL<<40)-1UL;
 private static int nextLedgerNamespace=1;
 private readonly ulong ticketPrefix;
 private ulong nextTicketSequence=1;
 private static int MintLedgerNamespace(){
  while(true){
   int current=Volatile.Read(ref nextLedgerNamespace);
   if(current<=0||current>MaxLedgerNamespace)throw new InvalidOperationException("primitive ticket ledger namespace exhausted");
   if(Interlocked.CompareExchange(ref nextLedgerNamespace,current+1,current)==current)return current;
  }
 }
 private ulong used,physicalUsed;
 public PhysicalReservationLedgerV1(ulong cap,int capacity):this(cap,cap,capacity){}
 public PhysicalReservationLedgerV1(ulong cap,ulong physicalCap,int capacity){
  if(capacity<1||capacity>65536)throw new ArgumentOutOfRangeException(nameof(capacity));
  this.cap=cap;this.physicalCap=physicalCap;receipts=new Receipt?[capacity];charges=new ulong[capacity];reservations=new ulong[capacity];generations=new ulong[capacity];tickets=new ulong[capacity];
  ticketPrefix=((ulong)MintLedgerNamespace())<<40;
  Array.Fill(generations,1UL);
 }
#if ATTO_LEDGER_FINAL_GENERATION_TEST
 // Test-only seeding before publication. Not compiled into production.
 internal void SeedFinalGenerationForTest(){
  lock(gate){
   if(used!=0||physicalUsed!=0||receipts.Any(r=>r is not null))throw new InvalidOperationException("nonempty test ledger");
   Array.Fill(generations,ulong.MaxValue-1);
  }
 }
#endif
 public ulong Used {get {lock(gate)return used;}}
 public (ulong Charged,ulong Reserved) Usage(){lock(gate)return (used,physicalUsed);}
 private bool Fits(ulong bytes,ulong reserved){
  if(bytes==0||reserved<bytes)throw new ArgumentOutOfRangeException(nameof(bytes),"invalid charge/reservation");
  return bytes<=cap-used&&reserved<=physicalCap-physicalUsed;
 }
 public Receipt? Reserve(ulong bytes)=>Reserve(bytes,bytes);
 public Receipt? Reserve(ulong bytes,ulong reserved){
  lock(gate){
   if(!Fits(bytes,reserved))return null;
   for(int i=0;i<receipts.Length;i++)if(receipts[i] is null&&tickets[i]==0&&generations[i]!=ulong.MaxValue){
    var r=new Receipt();receipts[i]=r;charges[i]=bytes;reservations[i]=reserved;used+=bytes;physicalUsed+=reserved;return r;
   }
   return null;
  }
 }
 // Allocation-free primitive receipt path. Zero means denied or exhausted.
 public ulong ReserveToken(ulong bytes)=>ReserveToken(bytes,bytes);
 public ulong ReserveToken(ulong bytes,ulong reserved){
  lock(gate){
   if(!Fits(bytes,reserved)||nextTicketSequence==0||nextTicketSequence>=TicketSequenceLimit)return 0;
   for(int i=0;i<receipts.Length;i++)if(receipts[i] is null&&tickets[i]==0&&generations[i]!=ulong.MaxValue){
    ulong ticket=ticketPrefix|nextTicketSequence++;
    charges[i]=bytes;reservations[i]=reserved;tickets[i]=ticket;used+=bytes;physicalUsed+=reserved;
    return ticket;
   }
   return 0;
  }
 }
 // Process-unique namespace, single-use token; foreign and stale tokens cannot refund.
 public bool AcknowledgeReclaimToken(ulong ticket){
  if(ticket==0||ticket==ulong.MaxValue)return false;
  lock(gate){
   for(int i=0;i<tickets.Length;i++)if(tickets[i]==ticket){
    used-=charges[i];physicalUsed-=reservations[i];charges[i]=0;reservations[i]=0;tickets[i]=0;generations[i]++;
    return true;
   }
   return false;
  }
 }
 public bool AcknowledgeReclaim(Receipt? receipt){
  if(receipt is null)return false;
  lock(gate){
   for(int i=0;i<receipts.Length;i++)if(ReferenceEquals(receipts[i],receipt)){
    used-=charges[i];physicalUsed-=reservations[i];charges[i]=0;reservations[i]=0;receipts[i]=null;generations[i]++;return true;
   }
   return false;
  }
 }
}
