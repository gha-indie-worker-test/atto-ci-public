using System;
using System.Buffers.Binary;
using Ores.Net.Runtime;

namespace AttoSequenceHeap32Host;
// Trusted synchronous single-turn qualification adapter. Never retain a Span
// across Allocate (native slab memory can relocate). No raw word leaves here.
public static class Storage
{
    private static ActorSlabHeap? heap;
    private static uint active,left,right,full;
    private static int extent,lastExtent;
    private static nuint baseline;
    private static ActorSlabHeap H => heap ?? throw new InvalidOperationException("not admitted");
    private static void Check(bool ok){if(!ok)throw new InvalidOperationException("Heap32 qualification invariant");}
    private static Span<byte> Bytes(uint word,int length){
        Check(H.Bytes(word,length,out var bytes)==SlabStatus.Ok);return bytes;
    }
    public static void Initialize(bool exhausted){
        Check(heap is null);
        heap=new ActorSlabHeap(new ActorSlabHeapConfig(exhausted?4096u:32768u,exhausted?4096u:32768u));
        if(exhausted){Check(H.Allocate(4032,8,out full)==SlabStatus.Ok);Bytes(full,8).Fill(0xa5);}
        else{
            Check(H.Allocate(8,8,out left)==SlabStatus.Ok);
            Check(H.Allocate(8,8,out right)==SlabStatus.Ok);
            Bytes(left,8).Fill(0xa5);Bytes(right,8).Fill(0x5a);
        }
        baseline=H.Stats.LiveObjects;
    }
    public static bool Acquire(int bytes){
        Check(active==0&&extent==0&&bytes>0&&bytes<=128&&bytes%8==0);
        var s=H.Allocate((nuint)bytes,8,out var word);
        if(s!=SlabStatus.Ok){
            Check((s==SlabStatus.OutOfMemory||s==SlabStatus.BudgetExceeded)&&word==0&&H.Stats.LiveObjects==baseline);
            return false;
        }
        Check(word!=0&&H.Stats.LiveObjects==baseline+1);
        foreach(byte b in Bytes(word,bytes))Check(b==0);
        active=word;extent=bytes;lastExtent=bytes;return true;
    }
    private static Span<byte> Cell(int i){
        Check(active!=0&&i>=0&&i<extent/8);
        return Bytes(active,extent).Slice(i*8,8);
    }
    public static long Read(int i)=>BinaryPrimitives.ReadInt64LittleEndian(Cell(i));
    public static void Write(int i,long value)=>BinaryPrimitives.WriteInt64LittleEndian(Cell(i),value);
    public static void Release(){
        Check(active!=0&&extent>0);
        uint old=active;
        Check(H.Free(old)==SlabStatus.Ok);
        Check(H.Bytes(old,extent,out _)==SlabStatus.InvalidRef);
        active=0;extent=0;Check(H.Stats.LiveObjects==baseline);
    }
    public static void Finish(int status,bool expectHeap,bool exhausted){
        Check(active==0&&extent==0&&H.Stats.LiveObjects==baseline);
        if(exhausted){Check(status==12&&lastExtent==0);foreach(byte b in Bytes(full,8))Check(b==0xa5);Check(H.Free(full)==SlabStatus.Ok);}
        else{
            Check(status==0||status==10);Check((lastExtent!=0)==expectHeap);
            foreach(byte b in Bytes(left,8))Check(b==0xa5);
            foreach(byte b in Bytes(right,8))Check(b==0x5a);
            // Freed small blocks may contain trusted free-list metadata;
            // zero-on-reuse, not zero across allocator metadata, is the gate.
            if(expectHeap){
                Check(H.Allocate((nuint)lastExtent,8,out var reused)==SlabStatus.Ok);
                foreach(byte b in Bytes(reused,lastExtent))Check(b==0);
                Check(H.Free(reused)==SlabStatus.Ok);
            }
            Check(H.Free(left)==SlabStatus.Ok&&H.Free(right)==SlabStatus.Ok);
        }
        Check(H.Stats.LiveObjects==0);H.Dispose();heap=null;
    }
}
