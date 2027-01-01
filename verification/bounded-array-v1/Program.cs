using System;
using System.Collections.Generic;

// Host-only: fixed backing, no replacement allocation, serialized caller.
sealed class BoundedArray {
    readonly long[] cells = new long[31];
    readonly int budget;
    int len, cap, start, used;
    public BoundedArray(int budget){this.budget=budget;Reset();}
    public int Length=>len;
    public int Capacity=>cap;
    public int ChargedBytes=>used*8;
    public int Add(long value){
        if(cap==0)return 12;
        if(len==cap){
            if(cap==16)return 12;
            int next=cap*2;
            if(used+next>cells.Length || (used+next)*8>budget)return 12;
            Array.Copy(cells,start,cells,used,len);
            Array.Clear(cells,start,cap);
            start=used;used+=next;cap=next;
        }
        cells[start+len++]=value;return 0;
    }
    public bool TryGet(long i,out long value){
        if(i<0||i>=len){value=0;return false;}
        value=cells[start+(int)i];return true;
    }
    public int Set(long i,long value){
        if(i<0||i>=len)return 10;
        cells[start+(int)i]=value;return 0;
    }
    public void Reset(){Array.Clear(cells);len=start=0;cap=used=budget>=8&&budget<=248?1:0;}
}
static class Program {
    static void Require(bool ok){if(!ok)throw new Exception("array oracle mismatch");}
    static void Main(){
        long attempts=0,denials=0,checks=0;
        for(int budget=-1;budget<=249;budget++)for(int history=0;history<32;history++){
            var a=new BoundedArray(budget);var oracle=new List<long>();
            bool valid=budget>=8&&budget<=248;int cap=valid?1:0,used=cap;
            for(int i=0;i<20;i++){
                long value=i%3==0?long.MinValue:history*100L+i;
                bool ok=valid;
                if(ok&&oracle.Count==cap){
                    if(cap==16||(used+2*cap)*8>budget)ok=false;
                    else{used+=2*cap;cap*=2;}
                }
                Require(a.Add(value)==(ok?0:12));attempts++;
                if(ok)oracle.Add(value);else denials++;
                Require(a.Length==oracle.Count&&a.Capacity==cap&&a.ChargedBytes==used*8);
                if(oracle.Count>0){int slot=(history+i)%oracle.Count;Require(a.Set(slot,-42)==0);oracle[slot]=-42;}
                for(int k=0;k<oracle.Count;k++){Require(a.TryGet(k,out long x)&&x==oracle[k]);checks++;}
                foreach(long k in new long[]{-1,4294967296L,long.MinValue,long.MaxValue,oracle.Count}){
                    Require(!a.TryGet(k,out _));Require(a.Set(k,99)==10);checks+=2;
                }
                for(int k=0;k<oracle.Count;k++){Require(a.TryGet(k,out long x)&&x==oracle[k]);checks++;}
            }
            a.Reset();Require(a.Length==0&&a.Capacity==(valid?1:0)&&a.ChargedBytes==(valid?8:0));
            Require(a.Add(42)==(valid?0:12));if(valid)Require(a.TryGet(0,out long x)&&x==42);
        }
        Require(attempts==160640&&denials==116608&&checks==3104000);
        Console.WriteLine($"NATIVE_BOUNDED_ARRAY_PASS attempts={attempts} denials={denials} checks={checks}");
    }
}
