#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>

// Trusted host reference: fixed profiles, mutex serialization, no scheduler integration.
static void check(bool b) { if (!b) std::abort(); }
class Gate final {
    struct Profile { unsigned size, mask; };
    inline static constexpr std::array<Profile,3> profiles{{{1,3},{2,1},{2,2}}};
    struct Request { std::uint64_t epoch=0; bool waiting=false; unsigned slot=2; };
    struct Slot { unsigned owner=3, reserved=0, ready=0, active=0; std::array<unsigned char,2> data{}; };
    inline static std::atomic<std::uint64_t> next_{1};
    static std::uint64_t take_id() noexcept {
        auto n=next_.load(std::memory_order_relaxed);
        while(n!=std::numeric_limits<std::uint64_t>::max())
            if(next_.compare_exchange_weak(n,n+1,std::memory_order_relaxed)) return n;
        return 0;
    }
    const std::uint64_t id_=take_id();
    std::mutex mu_; std::array<Request,3> req_{}; std::array<Slot,2> slots_{};
    std::array<unsigned,3> queue_{}; unsigned len_=0, bytes_=0;
    std::array<unsigned,2> logical_{}; bool closed_=false;
public:
    struct Ticket { std::uint64_t pool=0, epoch=0; unsigned producer=3; };
    Gate()=default; Gate(const Gate&)=delete; Gate& operator=(const Gate&)=delete;
    bool request(unsigned p,Ticket& out) {
        std::lock_guard<std::mutex> l(mu_); out={};
        if(!id_||closed_||p>=3||req_[p].waiting||req_[p].slot<2||req_[p].epoch==std::numeric_limits<std::uint64_t>::max())return false;
        auto& q=req_[p]; ++q.epoch; q.waiting=true; queue_[len_++]=p; out={id_,q.epoch,p}; return true;
    }
    bool grant(Ticket t) {
        std::lock_guard<std::mutex> l(mu_);
        if(closed_||!valid(t)||!req_[t.producer].waiting||!len_||queue_[0]!=t.producer)return false;
        auto p=t.producer; auto f=profiles[p]; unsigned at=0;
        while(at<2&&slots_[at].owner<3)++at;
        if(at==2||bytes_+f.size>3)return false;
        for(unsigned r=0;r<2;++r)if((f.mask&(1u<<r))&&logical_[r]+f.size>2)return false;
        erase(0); req_[p].waiting=false; req_[p].slot=at; slots_[at].owner=p; slots_[at].reserved=f.mask;
        bytes_+=f.size; for(unsigned r=0;r<2;++r)if(f.mask&(1u<<r))logical_[r]+=f.size;
        return true;
    }
    bool publish(Ticket t,const unsigned char* data,unsigned n) {
        std::lock_guard<std::mutex> l(mu_); auto* s=lookup(t);
        if(closed_||!s||!s->reserved||!data||n!=profiles[t.producer].size)return false;
        for(unsigned i=0;i<n;++i)s->data[i]=data[i];
        s->ready=s->reserved; s->reserved=0; return true;
    }
    bool cancel(Ticket t) {
        std::lock_guard<std::mutex> l(mu_); if(!valid(t))return false;
        auto& q=req_[t.producer];
        if(q.waiting){unsigned at=0;while(at<len_&&queue_[at]!=t.producer)++at;check(at<len_);erase(at);q.waiting=false;return true;}
        auto* s=lookup(t);if(!s||!s->reserved)return false;
        auto mask=s->reserved;s->reserved=0;refund(*s,mask);return true;
    }
    bool claim(Ticket t,unsigned r) {
        std::lock_guard<std::mutex> l(mu_);auto* s=lookup(t);
        if(closed_||!s||r>=2||!(s->ready&(1u<<r)))return false;
        s->ready&=~(1u<<r);s->active|=1u<<r;return true;
    }
    bool read(Ticket t,unsigned r,unsigned i,unsigned char& out) {
        std::lock_guard<std::mutex> l(mu_);auto* s=lookup(t);
        if(!s||r>=2||!(s->active&(1u<<r))||i>=s->data.size()||i>=profiles[t.producer].size)return false;
        out=s->data[i];return true;
    }
    bool finish(Ticket t,unsigned r) {
        std::lock_guard<std::mutex> l(mu_);auto* s=lookup(t);
        if(!s||r>=2||!(s->active&(1u<<r)))return false;
        s->active&=~(1u<<r);refund(*s,1u<<r);return true;
    }
    void close() {
        std::lock_guard<std::mutex> l(mu_);closed_=true;
        while(len_)req_[queue_[--len_]].waiting=false;
        for(auto& s:slots_){auto mask=s.reserved|s.ready;s.reserved=s.ready=0;if(mask)refund(s,mask);}
    }
    std::array<unsigned,4> snapshot(){std::lock_guard<std::mutex> l(mu_);return {unsigned(slots_[0].owner<3)+unsigned(slots_[1].owner<3),bytes_,logical_[0],logical_[1]};}
private:
    bool valid(Ticket t) const noexcept{return id_&&t.pool==id_&&t.producer<3&&t.epoch&&req_[t.producer].epoch==t.epoch;}
    Slot* lookup(Ticket t) noexcept{if(!valid(t)||req_[t.producer].slot>=2)return nullptr;auto& s=slots_[req_[t.producer].slot];return s.owner==t.producer?&s:nullptr;}
    void erase(unsigned at) noexcept{for(unsigned i=at+1;i<len_;++i)queue_[i-1]=queue_[i];--len_;}
    void refund(Slot& s,unsigned mask) noexcept{
        auto p=s.owner;auto size=profiles[p].size;
        for(unsigned r=0;r<2;++r)if(mask&(1u<<r)){check(logical_[r]>=size);logical_[r]-=size;}
        if(!(s.reserved|s.ready|s.active)){check(bytes_>=size);bytes_-=size;req_[p].slot=2;s=Slot{};}
    }
};
int main(){
    const unsigned char data[]={11,22};const std::array<unsigned,4> zero{};
    constexpr unsigned rounds=256;unsigned grants=0,cancels=0;
    for(unsigned i=0;i<rounds;++i){
        Gate g,foreign;Gate::Ticket a,b,c,fresh,f;
        check(g.request(0,a)&&g.request(1,b)&&g.request(2,c)&&foreign.request(0,f));
        check(!g.grant(f)&&!g.grant(c)&&g.grant(a));
        check((g.snapshot()==std::array<unsigned,4>{1,1,1,1}));
        check(!g.grant(b)&&!g.grant(c)); // logical quota blocks head
        check(!g.publish(a,data,2)&&g.publish(a,data,1)&&g.claim(a,0)&&g.claim(a,1));
        check(g.finish(a,0)&&!g.finish(a,0));
        check((g.snapshot()==std::array<unsigned,4>{1,1,0,1}));
        check(g.grant(b)&&!g.grant(c)&&g.cancel(b)&&!g.cancel(b));
        check(g.finish(a,1)&&g.grant(c)&&g.publish(c,data,2)&&g.claim(c,1));
        check(g.request(0,fresh)&&!g.cancel(a)&&!g.grant(fresh)); // recipient 1 still full
        g.close();unsigned char v=0;check(g.read(c,1,1,v)&&v==22&&!g.read(c,1,2,v));
        check((g.snapshot()==std::array<unsigned,4>{1,2,0,2}));
        check(g.finish(c,1)&&g.snapshot()==zero&&!g.grant(fresh));
    }
    for(unsigned i=0;i<rounds;++i){
        Gate g;Gate::Ticket a,b;check(g.request(0,a)&&g.request(1,b));
        std::atomic<bool> go{false};bool grant=false,cancel=false;
        std::thread x([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();grant=g.grant(a);});
        std::thread y([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();cancel=g.cancel(a);});
        go.store(true,std::memory_order_release);x.join();y.join();
        // Cancel may follow a successful grant (reserved, not published).
        check(grant||cancel);grants+=grant;cancels+=cancel;
        if(grant&&!cancel)check(g.cancel(a));
        check(g.snapshot()==zero&&g.grant(b)&&g.cancel(b)&&g.snapshot()==zero);
    }
    for(unsigned i=0;i<rounds;++i){
        Gate g;Gate::Ticket a;check(g.request(0,a)&&g.grant(a)&&g.publish(a,data,1)&&g.claim(a,0)&&g.claim(a,1));
        std::atomic<bool> go{false};
        auto run=[&](unsigned r){while(!go.load(std::memory_order_acquire))std::this_thread::yield();unsigned char v=0;check(g.read(a,r,0,v)&&v==11&&g.finish(a,r)&&!g.finish(a,r));};
        std::thread x([&]{run(0);}),y([&]{run(1);});go.store(true,std::memory_order_release);g.close();x.join();y.join();check(g.snapshot()==zero);
    }
    std::cout<<"WEIGHTED_FIFO_PASS deterministic="<<rounds<<" grant_cancel="<<rounds<<" grant="<<grants<<" cancel="<<cancels<<" final_release="<<rounds<<'\n';
}
