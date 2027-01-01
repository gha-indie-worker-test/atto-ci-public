using Ores.Net.Runtime;
using H=Ores.Net.Runtime.ActorSlabTemporalHeap;
static void Check(bool b){if(!b)throw new Exception("assert");}
static void Deny(Action f){try{f();throw new Exception("accepted");}catch(InvalidOperationException){}}
static H Heap()=>new(new ActorSlabHeapConfig(65536,65536){CommitGranule=4096,HandleCapacity=2,HandleGenerationBits=2},2,2);
using(var a=Heap())using(var b=Heap()){
    var x=a.Allocate(1);var y=b.Allocate(1);Check(x.Word==y.Word);Deny(()=>a.Acquire(y,H.Mode.Read));
    using(var w=a.Acquire(x,H.Mode.Write)){
        w.Write(new byte[]{42});Deny(()=>w.Write(new byte[2]));Deny(()=>a.Acquire(x,H.Mode.Read));
        a.Allocate(8192);var data=new byte[1];w.Read(data);Check(data[0]==42);
    }
    using(var r=a.Acquire(x,H.Mode.Read)){a.Destroy(x);Deny(()=>a.Acquire(x,H.Mode.Read));var data=new byte[1];r.Read(data);Check(data[0]==42);}
    var n=a.Allocate(1);Deny(()=>a.Acquire(x,H.Mode.Read));
    var lease=a.Acquire(n,H.Mode.Read);a.Dispose();var output=new byte[1];lease.Read(output);Check(output[0]==0);
    lease.Dispose();lease.Dispose();Deny(()=>lease.Read(output));Check(a.Counts()==((nuint)0,0));
}
for(int i=0;i<100;i++){
    using var h=Heap();var x=h.Allocate(1);h.Allocate(1);
    using(var w=h.Acquire(x,H.Mode.Write))w.Write(new byte[]{9});
    using var pinned=new CountdownEvent(2);using var stopped=new ManualResetEventSlim();using var first=new ManualResetEventSlim();using var last=new ManualResetEventSlim();
    var a=Task.Run(()=>{try{using var r=h.Acquire(x,H.Mode.Read);pinned.Signal();stopped.Wait();var data=new byte[1];r.Read(data);Check(data[0]==9);}finally{first.Set();}});
    var b=Task.Run(()=>{using var r=h.Acquire(x,H.Mode.Read);pinned.Signal();stopped.Wait();var data=new byte[1];r.Read(data);Check(data[0]==9);last.Wait();});
    if(!pinned.Wait(TimeSpan.FromSeconds(10)))throw new Exception("pin timeout");
    try{Deny(()=>h.Acquire(x,H.Mode.Write));h.Dispose();Check(h.Counts()==((nuint)1,2));stopped.Set();if(!first.Wait(TimeSpan.FromSeconds(10)))throw new Exception("release timeout");Check(h.Counts()==((nuint)1,1));}
    finally{stopped.Set();last.Set();Task.WaitAll(a,b);}
    Check(h.Counts()==((nuint)0,0));
}
for(int i=0;i<128;i++){
    using var h=Heap();var a=h.Allocate(4);var b=h.Allocate(4);
    H.LoanView? escaped=null;
    Check(h.WithLoan(a,H.Mode.Write,v=>{escaped=v;v.Write(new byte[]{(byte)i});return 7;})==7);
    Check(h.Counts()==((nuint)2,0));Deny(()=>escaped!.Read(new byte[1]));
    var marker=new Exception("unwind");
    try{
        h.WithLoan(a,H.Mode.Write,x=>{
            Deny(()=>h.WithLoan(a,H.Mode.Read,_=>0));
            Check(h.Counts()==((nuint)2,1));
            return h.WithLoan<int>(b,H.Mode.Read,y=>{
                h.Dispose();Check(h.Counts()==((nuint)2,2));
                var outA=new byte[1];var outB=new byte[1];x.Read(outA);y.Read(outB);
                Check(outA[0]==i && outB[0]==0);
                throw marker;
            });
        });
        throw new Exception("missing unwind");
    }catch(Exception e) when(ReferenceEquals(e,marker)){}
    Check(h.Counts()==((nuint)0,0));Deny(()=>escaped!.Write(new byte[]{0}));
}
Console.WriteLine("NET_TEMPORAL_PASS dual_reader_stop=100 nested_stop_unwind=128");


int matrixCases=0,matrixDenied=0,matrixUnwind=0,staleViews=0;
foreach(int cap in new[]{1,2,3})foreach(bool same in new[]{false,true})
foreach(var outer in new[]{H.Mode.Read,H.Mode.Write})foreach(var inner in new[]{H.Mode.Read,H.Mode.Write})
foreach(int action in new[]{0,1,2})foreach(bool unwind in new[]{false,true}){
    using var h=new H(new ActorSlabHeapConfig(65536,65536){CommitGranule=4096,HandleCapacity=2,HandleGenerationBits=2},2,cap);
    var a=h.Allocate(4);var b=h.Allocate(4);var target=same?a:b;
    bool admit=cap>=2&&(!same||(outer==H.Mode.Read&&inner==H.Mode.Read));
    var marker=new Exception("matrix unwind");
    var views=new List<H.LoanView>();
    int result=-1;bool caught=false;
    try{
        result=h.WithLoan(a,outer,x=>{
            views.Add(x);
            if(outer==H.Mode.Write)x.Write(new byte[]{19});
            Func<int> nested=()=>h.WithLoan(target,inner,y=>{
                Check(admit);views.Add(y);
                if(inner==H.Mode.Write)y.Write(new byte[]{23});
                if(action==1)h.Destroy(target);
                if(action==2)h.Dispose();
                Check(h.Counts()==((nuint)(same&&action==2?1:2),2));
                var p=new byte[1];x.Read(p);Check(p[0]==(outer==H.Mode.Write?19:0));
                y.Read(p);Check(p[0]==(inner==H.Mode.Write?23:0));
                if(unwind)throw marker;
                return 42;
            });
            if(!admit){Deny(()=>nested());Check(h.Counts()==((nuint)2,1));return 0;}
            return nested();
        });
    }catch(Exception e)when(ReferenceEquals(e,marker)){caught=true;}
    if(!admit){Check(!caught&&result==0);matrixDenied++;}
    else if(unwind){Check(caught);matrixUnwind++;}
    else Check(!caught&&result==42);
    nuint live=(nuint)(admit&&action==2?0:admit&&action==1?1:2);
    Check(h.Counts()==(live,0));
    foreach(var v in views){Deny(()=>v.Read(new byte[1]));Deny(()=>v.Write(new byte[]{0}));staleViews+=2;}
    if(admit&&action!=0)Deny(()=>h.Acquire(target,H.Mode.Read));
    if(!(admit&&(action==2||(action==1&&same))))
        Check(h.WithLoan(a,H.Mode.Read,v=>{var p=new byte[1];v.Read(p);return p[0];})==(outer==H.Mode.Write?19:0));
    h.Dispose();Check(h.Counts()==((nuint)0,0));matrixCases++;
}
Check(matrixCases==144&&matrixDenied==84&&matrixUnwind==30&&staleViews==408);
Console.WriteLine("TEMPORAL_NATIVE_MATRIX_PASS cases=144 denied=84 unwind=30");
Console.WriteLine("TEMPORAL_REVOKED_VIEWS_PASS accesses=408");


for(int v=0;v<64;v++){
    using var h=Heap();byte[] value=Enumerable.Repeat((byte)v,16).ToArray();
    byte[]? input=(byte[])value.Clone();var a=h.PromoteBytes(ref input);Check(input is null);
    Deny(()=>h.PromoteBytes(ref input));
    var peer=h.Allocate(16);byte[]? denied=(byte[])value.Clone();
    Deny(()=>h.PromoteBytes(ref denied));Check(denied!.SequenceEqual(value)&&h.Counts()==((nuint)2,0));
    using var r=h.Acquire(a,H.Mode.Read);var output=new byte[16];r.Read(output);Check(output.SequenceEqual(value));
    h.Destroy(peer);var b=h.PromoteBytes(ref denied);Check(denied is null);
    h.Dispose();Check(h.Counts()==((nuint)1,1));Deny(()=>h.Acquire(b,H.Mode.Read));
    r.Read(output);Check(output.SequenceEqual(value));byte[]? closed=(byte[])value.Clone();
    Deny(()=>h.PromoteBytes(ref closed));Check(closed!.SequenceEqual(value));
    r.Dispose();Check(h.Counts()==((nuint)0,0));
}
using(var h=Heap()){
    byte[]? big=Enumerable.Repeat((byte)91,65536).ToArray();
    Deny(()=>h.PromoteBytes(ref big));Check(big!.Length==65536&&big.All(x=>x==91)&&h.Counts()==((nuint)0,0));
    byte[]? empty=Array.Empty<byte>();Deny(()=>h.PromoteBytes(ref empty));Check(empty is {Length:0});
}
Console.WriteLine("NET_PROMOTE_BYTES_PASS success_retry=64 full_denials=64 closed_denials=64 size_budget_denial=1 empty_denial=1");
