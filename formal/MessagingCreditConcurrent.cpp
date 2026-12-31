// Host-only bounded mailbox reference: serialized admission and completion.
// Fixed slots, charged payload bytes, one selected physical turn. No compiler claim.
#include <algorithm>
#include <array>
#include <atomic>
#include <barrier>
#include <cstdint>
#include <iostream>
#include <limits>
#include <mutex>
#include <stdexcept>
#include <thread>
struct Ticket { std::uint64_t id=0; unsigned bytes=0; bool control=false; };
struct Mailbox {
    std::mutex m;
    std::array<Ticket,3> queue{};
    unsigned count=0, used=0;
    Ticket reserved{}, active{};
    std::uint64_t next=1;
    bool invariant() const {
        unsigned n=count, b=0;
        for(unsigned i=0;i<count;i++) b+=queue[i].bytes;
        if(active.id&&!active.control){++n;b+=active.bytes;}
        return count<=queue.size() && n<=3 && b==used && used<=6 &&
               (!reserved.id||reserved.control) && reserved.bytes<=2 &&
               (!active.control||(!reserved.id&&active.bytes<=2));
    }
    void verify() const {if(!invariant())throw std::logic_error("accounting");}
    Ticket admit(unsigned bytes, bool control=false){
        std::lock_guard lock(m);verify();
        if(!bytes||next==std::numeric_limits<std::uint64_t>::max())return {};
        if(control){if(bytes>2||reserved.id||active.control)return {};}
        else if(count+unsigned(active.id&&!active.control)>=3||bytes>6-used)return {};
        Ticket t{next++,bytes,control};
        if(control)reserved=t;else{queue[count++]=t;used+=bytes;}
        verify();return t;
    }
    Ticket start(){
        std::lock_guard lock(m);verify();
        if(active.id)return {};
        if(reserved.id){active=reserved;reserved={};}
        else if(count){active=queue[0];for(unsigned i=1;i<count;i++)queue[i-1]=queue[i];queue[--count]={};}
        verify();return active;
    }
    bool complete(Ticket t){
        std::lock_guard lock(m);verify();
        if(!t.id||t.id!=active.id||t.bytes!=active.bytes||t.control!=active.control)return false;
        if(!active.control)used-=active.bytes;
        active={};verify();return true;
    }
};
static unsigned checks=0;
void check(bool v){++checks;if(!v)throw std::runtime_error("check failed "+std::to_string(checks));}
// Four overlapping calls; enumerate all real-time-respecting serial orders.
struct Call { unsigned op=0; unsigned long long begin=0,end=0; std::uint64_t result=0; };
struct View { std::uint64_t active=1, control=0; unsigned queued=2,used=6; bool operator==(const View&) const=default; };
bool linearizable(const std::array<Call,4>& h, View actual){
    std::array<unsigned,4> order{0,1,2,3};
    do {
        std::array<unsigned,4> rank{};
        for(unsigned i=0;i<4;i++)rank[order[i]]=i;
        bool valid=true;
        for(unsigned i=0;i<4;i++)for(unsigned j=0;j<4;j++)
            if(h[i].end<h[j].begin&&rank[i]>=rank[j])valid=false;
        if(!valid)continue;
        View v;
        for(unsigned i:order){
            std::uint64_t expected=0;
            switch(h[i].op){
            case 0: case 1:
                if(v.active==1){v.active=0;v.used-=2;expected=1;}break;
            case 2: // dedicated CONTROL admission; one request in this history
                v.control=4;expected=4;break;
            case 3:
                if(!v.active){if(v.control){v.active=v.control;v.control=0;}
                    else if(v.queued){v.active=2;--v.queued;}
                    expected=v.active;
                }break;
            default: valid=false;
            }
            if(expected!=h[i].result){valid=false;break;}
        }
        if(valid&&v==actual)return true;
    }while(std::next_permutation(order.begin(),order.end()));
    return false;
}
void completion_histories(){
    for(unsigned round=0;round<256;round++){
        Mailbox m;auto first=m.admit(2);check(first.id==1);check(m.admit(2).id==2);check(m.admit(2).id==3);check(m.start().id==1);
        std::atomic<unsigned long long> clock{0};
        std::array<Call,4> h{};std::array<std::thread,4> workers;std::barrier gate(4);
        for(unsigned i=0;i<4;i++)workers[i]=std::thread([&,i]{
            gate.arrive_and_wait();h[i].op=i;h[i].begin=++clock;
            if(i<2)h[i].result=m.complete(first);
            else if(i==2)h[i].result=m.admit(2,true).id;
            else h[i].result=m.start().id;
            h[i].end=++clock;
        });
        for(auto& w:workers)w.join();
        check(linearizable(h,{m.active.id,m.reserved.id,m.count,m.used}));
        check(h[0].result+h[1].result==1);check(h[2].result==4);check(m.invariant());
    }
    const std::array<Call,4> valid{{{0,1,2,1},{1,3,4,0},{2,5,6,4},{3,7,8,4}}};
    check(linearizable(valid,{4,0,2,4}));
    auto bad=valid;bad[1].result=1;check(!linearizable(bad,{4,0,2,2}));
    bad=valid;bad[3].result=2;check(!linearizable(bad,{2,4,1,4}));
    check(!linearizable(valid,{4,0,2,2}));
    std::cout<<"HISTORY_PASS histories=256 operations=1024 negative_controls=3 positive_controls=1\n";
}
int main(){
    completion_histories();
    for(unsigned round=0;round<128;round++){
        Mailbox m;
        std::array<Ticket,4> tickets{};
        std::barrier gate(4);
        std::array<std::thread,4> threads;
        for(unsigned i=0;i<4;i++)threads[i]=std::thread([&,i]{gate.arrive_and_wait();tickets[i]=m.admit(round%2?3:1);});
        for(auto& t:threads)t.join();
        unsigned accepted=0;for(auto t:tickets)accepted+=bool(t.id);
        check(accepted==(round%2?2u:3u));
        check(!m.admit(1).id);
        Ticket first=m.start();check(first.id&&!first.control);
        check(!m.admit(1).id); // active DATA retains charge and count
        check(!m.start().id);
        Ticket c=m.admit(2,true);check(c.id&&c.control);
        check(!m.admit(1,true).id);check(!m.start().id);
        check(!m.complete(c));check(m.complete(first));
        Ticket next=m.start();check(next.id==c.id);check(!m.admit(1,true).id);
        check(!m.complete(first));check(m.complete(next));check(!m.complete(next));
        unsigned drained=1;
        for(Ticket t=m.start();t.id;t=m.start()){check(!t.control);check(m.complete(t));++drained;}
        check(drained==accepted);check(m.used==0&&m.count==0&&m.invariant());
        auto last=m.admit(6);check(last.id&&m.start().id==last.id);check(!m.complete(first));check(m.complete(last));
        check(!m.admit(0).id);check(!m.admit(7).id);check(!m.admit(3,true).id);
    }
    Mailbox exhausted;exhausted.next=std::numeric_limits<std::uint64_t>::max()-1;
    auto t=exhausted.admit(1);check(t.id!=0);check(exhausted.start().id==t.id);check(exhausted.complete(t));check(!exhausted.admit(1).id);check(!exhausted.admit(1,true).id);
    std::cout<<"PASS checks="<<checks<<" producer_races=128 producer_attempts=512\n";
}
