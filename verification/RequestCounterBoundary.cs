// Standalone reference; not Atto runtime code.
using System;
using System.Numerics;
public static class RequestCounterBoundary {
 static ulong? Increment(ulong x,ulong cap)=>x<cap?checked(x+1):null;
 static (ulong,ulong)? Release(ulong i,ulong r)=>r<i?(checked(r+1),checked(i-r-1)):null;
 static void Require(bool x){if(!x)throw new Exception("counter invariant");}
 public static void Main(){
  ulong[] b={0,1,2,(1UL<<32)-1,1UL<<32,(1UL<<53)-1,1UL<<53,(1UL<<53)+1,(1UL<<63)-1,1UL<<63,ulong.MaxValue-2,ulong.MaxValue-1,ulong.MaxValue};
  int count=0;
  foreach(ulong x in b)foreach(ulong cap in b){
   var n=Increment(x,cap);var r=Release(cap,x);
   if(x<cap){Require(n.HasValue&&new BigInteger(n.Value)==new BigInteger(x)+1);Require(r.HasValue&&new BigInteger(r.Value.Item1)==new BigInteger(x)+1&&new BigInteger(r.Value.Item2)==new BigInteger(cap)-x-1);}
   else Require(!n.HasValue&&!r.HasValue);
   count++;
  }
  Require(Increment(ulong.MaxValue,ulong.MaxValue)==null);
  Require(Release(ulong.MaxValue,ulong.MaxValue-1)==(ulong.MaxValue,0UL));
  Require(unchecked(ulong.MaxValue+1UL)==0);
  Console.WriteLine($"COUNTER_NATIVE_PASS issues={count} releases={count} controls=3 HOST_REFERENCE_ONLY");
 }
}
