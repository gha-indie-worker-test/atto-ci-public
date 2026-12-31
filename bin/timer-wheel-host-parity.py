#!/usr/bin/env python3
"""Host timer-wheel differential qualification; no scheduler/guest claim."""
import argparse
import pathlib
import random
import subprocess
import tempfile

C = r'''#include "oreslang/runtime/NativeTimerWheel.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#define N 100000
#define CHECK(x) do { if (!(x)) abort(); } while (0)
int main(void) {
    OresTimerWheel w; uint64_t handles[N] = {0}; OresTimerExpired out[8];
    char op; uint64_t a,b; int initialized=0;
    while (scanf(" %c %" SCNu64 " %" SCNu64,&op,&a,&b)==3) {
        if (op=='R') { if(initialized) ores_timer_wheel_destroy(&w); CHECK(ores_timer_wheel_init(&w,8,a,b)); initialized=1; }
        else if(op=='A') { CHECK(a<N); handles[a]=ores_timer_wheel_arm(&w,b,a); printf("A %" PRIu64,handles[a]); }
        else if(op=='C') { CHECK(a<N); printf("C %d",ores_timer_wheel_cancel(&w,handles[a])); }
        else if(op=='L') { CHECK(a<N); printf("L %d",ores_timer_wheel_is_live(&w,handles[a])); }
        else if(op=='P') { CHECK(b<=8); size_t n=ores_timer_wheel_poll(&w,a,out,(size_t)b); printf("P %zu",n); for(size_t i=0;i<n;i++) printf(" %" PRIu64,out[i].payload); }
        else abort();
        if(op=='R') printf("R");
        uint64_t next=ores_timer_wheel_next_deadline_ns(&w);
        printf(" %u %" PRIu64 " ",w.size,w.now_ns);
        if(next==ORES_TIMER_NO_DEADLINE) puts("empty"); else printf("%" PRIu64 "\n",next);
    }
    if(initialized) ores_timer_wheel_destroy(&w);
    return 0;
}
'''
JAVA = r'''import dev.oreslang.runtime.OresTimerWheel;
import java.util.Scanner;
public final class TimerParity {
    public static void main(String[] args) {
        var input=new Scanner(System.in); long[] handles=new long[100000];
        long[] out=new long[8]; Object[] values=new Object[8]; OresTimerWheel<Long> w=null;
        while(input.hasNext()) {
            String op=input.next(); long a=input.nextLong(),b=input.nextLong();
            switch(op) {
                case "R": w=new OresTimerWheel<>(8,8,a,b); System.out.print("R"); break;
                case "A": handles[(int)a]=w.arm(b,a); System.out.print("A "+Long.toUnsignedString(handles[(int)a])); break;
                case "C": System.out.print("C "+(w.cancel(handles[(int)a])?1:0)); break;
                case "L": System.out.print("L "+(w.isLive(handles[(int)a])?1:0)); break;
                case "P": int n=w.poll(a,(int)b,out,values); System.out.print("P "+n); for(int i=0;i<n;i++) System.out.print(" "+values[i]); break;
                default: throw new AssertionError(op);
            }
            long next=w.nextDeadlineNanos();
            System.out.println(" "+w.size()+" "+w.lastNowNanos()+" "+(next==OresTimerWheel.NO_DEADLINE?"empty":Long.toString(next)));
        }
    }
}
'''
LIMIT = (1 << 63) - 2


def trace():
    rng = random.Random(20261130)
    commands = []
    ident = 0
    for tick, start in [(1,0),(7,0),(1000,0),(1,1<<36),(17,LIMIT-(1<<20))]:
        commands.append(('R',tick,start))
        now = start
        ids = []
        for _ in range(20000):
            op = rng.randrange(10)
            if op < 4 or not ids:
                ident += 1
                d = max(0,min(LIMIT,now+rng.choice([-100,0,1,63,64,4096,1<<36,1<<42])))
                ids.append(ident)
                commands.append(('A',ident,d))
            elif op < 6:
                commands.append(('C',rng.choice(ids),0))
            elif op < 7:
                commands.append(('L',rng.choice(ids),0))
            else:
                sample=max(0,min(LIMIT,now+rng.choice([-1000,0,1,63,4096,1<<36])))
                now=max(now,sample)
                commands.append(('P',sample,rng.randrange(9)))
        commands.append(('P',LIMIT,8))
    return commands


def oracle(commands, lines):
    if len(commands)!=len(lines): raise AssertionError('line count')
    live={}; now=0; accepted=cancelled=emitted=denied=0
    for index, ((op,a,b),line) in enumerate(zip(commands,lines)):
        parts=line.split(); result=parts[1:-3]; size,clock,next_deadline=parts[-3:]
        def check(condition):
            if not condition: raise AssertionError((index,op,a,b,line))
        check(parts[0]==op)
        if op=='R':
            check(not live); live.clear(); now=b
        elif op=='A':
            success=len(live)<8
            check((int(result[0])!=0)==success)
            if success: live[a]=b; accepted+=1
            else: denied+=1
        elif op=='C':
            success=a in live; check(int(result[0])==success)
            if success: del live[a]; cancelled+=1
        elif op=='L': check(int(result[0])==(a in live))
        else:
            now=max(now,a); due={i for i,d in live.items() if d<=now}
            ids=list(map(int,result[1:])); check(int(result[0])==len(ids)==min(b,len(due)))
            check(len(set(ids))==len(ids) and set(ids)<=due)
            for ident in ids: del live[ident]; emitted+=1
        check(int(size)==len(live) and int(clock)==now)
        if not live: check(next_deadline=='empty')
        else: check(next_deadline!='empty' and int(next_deadline)<=max(now,min(live.values())))
    if live or accepted!=cancelled+emitted: raise AssertionError('final accounting')
    return accepted,cancelled,emitted,denied


def main():
    p=argparse.ArgumentParser(); p.add_argument('--llvm-root',type=pathlib.Path,required=True); p.add_argument('--java-source',type=pathlib.Path,required=True); p.add_argument('--cc',default='gcc'); p.add_argument('--sanitize',action='store_true'); a=p.parse_args()
    commands=trace(); data=''.join(f'{op} {x} {y}\n' for op,x,y in commands)
    def run(argv,**kwargs): return subprocess.run(argv,check=True,text=True,capture_output=True,timeout=120,**kwargs).stdout
    with tempfile.TemporaryDirectory() as td:
        t=pathlib.Path(td); c=t/'timer.c'; c.write_text(C); j=t/'TimerParity.java'; j.write_text(JAVA)
        flags=['-O1','-g','-fsanitize=address,undefined','-fno-sanitize-recover=all'] if a.sanitize else ['-O2']
        root=a.llvm_root.resolve()
        run([a.cc,'-std=c11','-Wall','-Wextra','-Werror','-pedantic',*flags,'-I',str(root),str(c),str(root/'oreslang/runtime/NativeTimerWheel.c'),'-o',str(t/'timer')])
        run(['javac','-d',str(t),str(a.java_source.resolve()),str(j)])
        native=run([str(t/'timer')],input=data).splitlines(); java=run(['java','-cp',str(t),'TimerParity'],input=data).splitlines()
        if len(native)!=len(java): raise AssertionError('backend line count')
        for i,(x,y) in enumerate(zip(native,java)):
            if x!=y: raise AssertionError(('backend mismatch',i,commands[i],x,y))
        accepted,cancelled,emitted,denied=oracle(commands,native)
        print(f'TIMER_PARITY_PASS operations={len(commands)} accepted={accepted} cancelled={cancelled} emitted={emitted} denied={denied}')

if __name__=='__main__': main()
