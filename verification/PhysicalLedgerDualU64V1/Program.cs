using Ores.Net.Runtime;
static void Check(bool b){if(!b)throw new Exception("dual ledger oracle");}
static void Invalid(Action f){try{f();}catch(ArgumentOutOfRangeException){return;}throw new Exception("invalid reservation accepted");}
ulong h=1UL<<63,m=ulong.MaxValue;
ulong[] v={0,1,2,h-1,h,h+1,m-1,m};
(ulong,ulong)[] pairs={(1,1),(1,2),(2,h-1),(h-1,h),(h,h),(h,h+1),(1,m),(m,m),(h-1,m-1)};
int cases=0,admits=0,denies=0,physical=0,charged=0;
foreach(ulong cap in v)foreach(ulong backing in v)foreach(var a in pairs)foreach(var b in pairs)for(int order=0;order<2;order++){
 var l=new PhysicalReservationLedgerV1(cap,backing,2);var peer=new PhysicalReservationLedgerV1(cap,backing,2);
 var objects=new PhysicalReservationLedgerV1.Receipt?[2];ulong[] tickets=new ulong[2];var sizes=new[]{a,b};
 UInt128 u=0,p=0;
 for(int i=0;i<2;i++){
  var(x,y)=sizes[i];bool c=u+x<=cap,r=p+y<=backing;
  bool scalar=i==order;
  if(scalar)tickets[i]=l.ReserveToken(x,y);else objects[i]=l.Reserve(x,y);
  bool ok=scalar?tickets[i]!=0:objects[i]!=null;Check(ok==(c&&r));
  if(ok){if(scalar)Check(!peer.AcknowledgeReclaimToken(tickets[i]));else Check(!peer.AcknowledgeReclaim(objects[i]));u+=x;p+=y;admits++;}
  else{denies++;if(c&&!r)physical++;if(!c&&r)charged++;}
  Check(l.Usage()==((ulong)u,(ulong)p));
  Check(peer.Usage()==(0UL,0UL));
  Invalid(()=>l.Reserve(0,1));Invalid(()=>l.ReserveToken(2,1));
  Check(l.Usage()==((ulong)u,(ulong)p));
 }
 foreach(int i in new[]{order,1-order}){
  if(tickets[i]!=0){Check(l.AcknowledgeReclaimToken(tickets[i]));Check(!l.AcknowledgeReclaimToken(tickets[i]));}
  else if(objects[i]!=null){Check(l.AcknowledgeReclaim(objects[i]));Check(!l.AcknowledgeReclaim(objects[i]));}
  else continue;
  u-=sizes[i].Item1;p-=sizes[i].Item2;Check(l.Usage()==((ulong)u,(ulong)p));
 }
 Check(l.Usage()==(0UL,0UL));cases++;
}
Check((cases,admits,denies,physical,charged)==(10368,5442,15294,6910,2710));
Console.WriteLine("DUAL_U64_PASS cases=10368 admits=5442 denies=15294 physical_only=6910 charge_only=2710");
for(int round=0;round<64;round++){
 var l=new PhysicalReservationLedgerV1(10,7,2);
 using var gate=new Barrier(3);using var hold=new Barrier(3);
 bool Worker(){gate.SignalAndWait();var t=l.ReserveToken(1,4);hold.SignalAndWait();if(t==0)return false;Check(l.AcknowledgeReclaimToken(t));return true;}
 var a=Task.Run(Worker);var b=Task.Run(Worker);gate.SignalAndWait();hold.SignalAndWait();Check(Task.WaitAll(new Task[]{a,b},TimeSpan.FromSeconds(10)));Check(a.Result^b.Result);Check(l.Usage()==(0UL,0UL));
}
Console.WriteLine("BACKING_CONTENTION_PASS rounds=64");
