using Ores.Net.Runtime;
using L=Ores.Net.Runtime.MultiPoolReservationLedgerV1;
ulong?[][] charges = [[1,0],[0,2],[3,0],[0,4],[2,1],[1,2],[4,1],[1,4]];
string? line;
while((line=Console.ReadLine())!=null){
 var v=line.Split(' ').Select(int.Parse).ToArray();
 if(v.Length%3!=0)throw new InvalidOperationException();
 L[] ledgers=[new([8UL,8UL],2),new([8UL,8UL],2)];
 var handles=new L.ValueReceipt[8];var x=new ulong[2];var y=new ulong[2];
 for(int i=0;i<v.Length;i+=3){
  int kind=v[i],l=v[i+1],h=v[i+2];
  if(kind<0||kind>1||l<0||l>1||h<0||h>7)throw new InvalidOperationException();
  bool ok=kind==0?ledgers[l].TryReserveValue(charges[h],out handles[h]):ledgers[l].AcknowledgeReclaimValue(handles[h]);
  if(!ledgers[0].SnapshotInto(x)||!ledgers[1].SnapshotInto(y))throw new InvalidOperationException();
  Console.WriteLine($"{(ok?1:0)} {x[0]} {x[1]} {y[0]} {y[1]}");
 }
}
