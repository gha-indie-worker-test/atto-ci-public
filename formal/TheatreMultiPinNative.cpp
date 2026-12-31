// Host witness: metadata is mutex protected; payload is accessed outside the lock.
#include <array>
#include <barrier>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <thread>
struct Ticket { unsigned domain=0, epoch=0; };
struct Slot {
    std::mutex mu;
    unsigned domain=1, epoch=0, phase=0, issued=0, pins=0;
    bool closed=false, revoked=false;
    std::array<std::uint64_t,8> payload{};
    static void check(bool b){if(!b)std::abort();}
    bool exact(Ticket t) const { return t.domain==domain&&t.epoch==epoch; }
    Ticket reserve(){std::lock_guard l(mu);if(closed||phase||epoch==2)return {};phase=1;return {domain,++epoch};}
    bool cancel(Ticket t){std::lock_guard l(mu);if(!exact(t)||phase!=1||revoked)return false;revoked=true;return true;}
    bool finish(Ticket t){std::lock_guard l(mu);check(exact(t)&&phase==1);if(revoked||closed){phase=0;revoked=false;return false;}phase=2;return true;}
    bool pin(Ticket t,unsigned i){std::lock_guard l(mu);if(i>=2||!exact(t)||closed||phase!=2||(issued&(1u<<i)))return false;issued|=1u<<i;pins|=1u<<i;return true;}
    bool release(Ticket t,unsigned i){std::lock_guard l(mu);if(i>=2||!exact(t)||phase!=2||!(pins&(1u<<i)))return false;pins&=~(1u<<i);return true;}
    void close(){std::lock_guard l(mu);closed=true;if(phase==1)revoked=true;}
    bool retire(Ticket t){std::lock_guard l(mu);if(!exact(t)||phase!=2||pins||(!closed&&issued!=3))return false;phase=issued=0;return true;}
    bool rotate(){std::lock_guard l(mu);if(!closed||phase||pins||domain==2)return false;++domain;epoch=0;closed=false;return true;}
};
void check(bool b){Slot::check(b);}
int main(){
    constexpr unsigned rounds=2000; unsigned reads=0;
    for(unsigned n=0;n<rounds;++n){
        Slot s; auto old=s.reserve(); check(old.domain==1&&old.epoch==1);
        std::barrier gate(2);
        std::jthread writer([&]{gate.arrive_and_wait();gate.arrive_and_wait();for(auto& x:s.payload)x=17;check(!s.finish(old));});
        gate.arrive_and_wait();check(s.cancel(old));s.close();check(!s.rotate());check(s.reserve().domain==0);gate.arrive_and_wait();writer.join();
        check(s.rotate());auto t=s.reserve();check(t.domain==2&&t.epoch==1);check(!s.cancel(old));
        for(unsigned i=0;i<8;++i)s.payload[i]=std::uint64_t(n)*8+i;
        check(s.finish(t));std::barrier pins(3),drain(3);std::array<std::jthread,2> readers;
        for(unsigned j=0;j<2;++j)readers[j]=std::jthread([&,j]{check(s.pin(t,j));pins.arrive_and_wait();drain.arrive_and_wait();for(unsigned i=0;i<8;++i)check(s.payload[i]==std::uint64_t(n)*8+i);check(s.release(t,j));});
        pins.arrive_and_wait();s.close();check(!s.retire(t));check(!s.rotate());check(!s.release(old,0));drain.arrive_and_wait();
        for(auto& r:readers){r.join();}check(!s.release(t,0));check(!s.release(t,1));check(s.retire(t));check(!s.rotate());reads+=16;
    }
    std::cout<<"rounds="<<rounds<<" writer_aborts="<<rounds<<" dual_reader_publications="<<rounds<<" payload_words="<<reads<<"\n";
}
