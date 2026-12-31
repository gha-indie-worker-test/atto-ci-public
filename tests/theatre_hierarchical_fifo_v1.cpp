#include <array>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <mutex>
#include <thread>
// Trusted host reference, fixed topology, serialized operations.
static void check(bool b){if(!b)std::abort();}
class Gate final {
    struct Profile{unsigned group,size,mask;};
    inline static constexpr std::array<Profile,3> profiles{{{0,1,3},{0,2,1},{1,2,2}}};
    struct Request{std::uint64_t epoch=0;bool waiting=false;unsigned slot=2;};
    struct Slot{unsigned owner=3,reserved=0,ready=0,active=0;std::array<unsigned char,2> data{};};
    inline static std::atomic<std::uint64_t> next{1};
    static std::uint64_t identity(){auto n=next.load();while(n!=std::numeric_limits<std::uint64_t>::max()){if(next.compare_exchange_weak(n,n+1))return n;}return 0;}
    const std::uint64_t id=identity();
    std::mutex mu;std::array<Request,3> req{};std::array<Slot,2> slots{};
    std::array<unsigned,3> queue{};unsigned len=0,root=0;
    std::array<unsigned,2> group{},logical{};std::array<bool,2> sealed{};bool closed=false;
public:
    struct Ticket{std::uint64_t pool=0,epoch=0;unsigned p=3;};
    bool request(unsigned p,Ticket& out){std::lock_guard<std::mutex> l(mu);out={};
        if(!id||p>=3||!open(p)||req[p].waiting||req[p].slot<2||req[p].epoch==std::numeric_limits<std::uint64_t>::max())return false;
        auto& q=req[p];++q.epoch;q.waiting=true;queue[len++]=p;out={id,q.epoch,p};return true;}
    bool grant(Ticket t){std::lock_guard<std::mutex> l(mu);
        if(!valid(t)||!open(t.p)||!req[t.p].waiting||!len||queue[0]!=t.p)return false;
        auto f=profiles[t.p];unsigned at=0;while(at<2&&slots[at].owner<3)++at;
        if(at==2||root+f.size>3||group[f.group]+f.size>2)return false;
        for(unsigned r=0;r<2;++r)if((f.mask&(1u<<r))&&logical[r]+f.size>2)return false;
        erase(0);req[t.p].waiting=false;req[t.p].slot=at;slots[at].owner=t.p;slots[at].reserved=f.mask;
        root+=f.size;group[f.group]+=f.size;for(unsigned r=0;r<2;++r)if(f.mask&(1u<<r))logical[r]+=f.size;return true;}
    bool publish(Ticket t,const unsigned char* data,unsigned n){std::lock_guard<std::mutex> l(mu);auto* s=lookup(t);
        if(!s||!open(t.p)||!s->reserved||!data||n!=profiles[t.p].size)return false;
        for(unsigned i=0;i<n;++i)s->data[i]=data[i];
        s->ready=s->reserved;s->reserved=0;return true;}
    bool cancel(Ticket t){std::lock_guard<std::mutex> l(mu);if(!valid(t))return false;
        if(req[t.p].waiting){unsigned at=0;while(at<len&&queue[at]!=t.p)++at;check(at<len);erase(at);req[t.p].waiting=false;return true;}
        auto* s=lookup(t);if(!s||!s->reserved)return false;auto m=s->reserved;s->reserved=0;refund(*s,m);return true;}
    bool claim(Ticket t,unsigned r){std::lock_guard<std::mutex> l(mu);auto* s=lookup(t);
        if(!s||!open(t.p)||r>=2||!(s->ready&(1u<<r)))return false;
        s->ready&=~(1u<<r);s->active|=1u<<r;return true;}
    bool read(Ticket t,unsigned r,unsigned i,unsigned char& out){std::lock_guard<std::mutex> l(mu);auto* s=lookup(t);
        if(!s||r>=2||!(s->active&(1u<<r))||i>=profiles[t.p].size)return false;
        out=s->data[i];return true;}
    bool finish(Ticket t,unsigned r){std::lock_guard<std::mutex> l(mu);auto* s=lookup(t);
        if(!s||r>=2||!(s->active&(1u<<r)))return false;
        s->active&=~(1u<<r);refund(*s,1u<<r);return true;}
    void close_group(unsigned g){std::lock_guard<std::mutex> l(mu);if(g<2)seal(g);}
    void close_root(){std::lock_guard<std::mutex> l(mu);closed=true;seal(0);seal(1);}
    std::array<unsigned,6> snapshot(){std::lock_guard<std::mutex> l(mu);
        return {unsigned(slots[0].owner<3)+unsigned(slots[1].owner<3),root,group[0],group[1],logical[0],logical[1]};}
private:
    bool open(unsigned p)const{return !closed&&!sealed[profiles[p].group];}
    bool valid(Ticket t)const{return id&&t.pool==id&&t.p<3&&t.epoch&&req[t.p].epoch==t.epoch;}
    Slot* lookup(Ticket t){if(!valid(t)||req[t.p].slot>=2)return nullptr;auto& s=slots[req[t.p].slot];return s.owner==t.p?&s:nullptr;}
    void erase(unsigned at){for(unsigned i=at+1;i<len;++i)queue[i-1]=queue[i];--len;}
    void refund(Slot& s,unsigned mask){auto p=s.owner;auto f=profiles[p];
        for(unsigned r=0;r<2;++r)if(mask&(1u<<r)){check(logical[r]>=f.size);logical[r]-=f.size;}
        if(!(s.reserved|s.ready|s.active)){check(root>=f.size&&group[f.group]>=f.size);root-=f.size;group[f.group]-=f.size;req[p].slot=2;s=Slot{};}}
    void seal(unsigned g){sealed[g]=true;for(unsigned i=0;i<len;){auto p=queue[i];if(profiles[p].group==g){req[p].waiting=false;erase(i);}else ++i;}
        for(auto& s:slots)if(s.owner<3&&profiles[s.owner].group==g){auto m=s.reserved|s.ready;s.reserved=s.ready=0;if(m)refund(s,m);}}
};
int main(){
    const unsigned char data[]={11,22};const std::array<unsigned,6> zero{};constexpr unsigned rounds=256;
    for(unsigned i=0;i<rounds;++i){
        Gate g;Gate::Ticket a,b,c,tmp;check(g.request(0,a)&&g.request(1,b)&&g.request(2,c)&&g.grant(a));
        check(g.publish(a,data,1)&&g.claim(a,0)&&g.finish(a,0));
        check((g.snapshot()==std::array<unsigned,6>{1,1,1,0,0,1}));
        check(!g.grant(b)); // group quota denies even though root and recipient 0 fit
        g.close_group(0);check(!g.grant(b)&&!g.request(0,tmp));
        check(g.snapshot()==zero&&g.grant(c)&&g.publish(c,data,2)&&g.claim(c,1));
        g.close_group(0);check((g.snapshot()==std::array<unsigned,6>{1,2,0,2,0,2}));
        unsigned char v=0;check(g.read(c,1,1,v)&&v==22);g.close_root();check(g.finish(c,1)&&g.snapshot()==zero);
    }
    for(unsigned i=0;i<rounds;++i){
        Gate g;Gate::Ticket a,c;check(g.request(0,a)&&g.grant(a)&&g.publish(a,data,1)&&g.claim(a,0)&&g.claim(a,1));
        check(g.request(2,c)&&!g.grant(c)&&g.finish(a,1)&&g.grant(c)&&g.publish(c,data,2)&&g.claim(c,1));
        std::atomic<bool> go{false};
        std::thread x([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();g.close_group(0);});
        std::thread y([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();unsigned char v=0;check(g.read(a,0,0,v)&&v==11&&g.finish(a,0));});
        go.store(true,std::memory_order_release);x.join();y.join();
        check((g.snapshot()==std::array<unsigned,6>{1,2,0,2,0,2}));
        g.close_root();unsigned char v=0;check(g.read(c,1,1,v)&&v==22&&g.finish(c,1)&&g.snapshot()==zero);
    }
    for(unsigned i=0;i<rounds;++i){
        Gate g;Gate::Ticket a,b,c;check(g.request(0,a)&&g.grant(a)&&g.request(1,b)&&g.request(2,c));
        std::atomic<bool> go{false};
        std::thread x([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();g.close_group(0);});
        std::thread y([&]{while(!go.load(std::memory_order_acquire))std::this_thread::yield();(void)g.cancel(a);});
        go.store(true,std::memory_order_release);x.join();y.join();check(g.snapshot()==zero&&!g.grant(b)&&g.grant(c));
        g.close_root();check(g.snapshot()==zero&&!g.cancel(c));
    }
    std::cout<<"HIERARCHICAL_PASS deterministic="<<rounds<<" close_finish="<<rounds<<" close_cancel="<<rounds<<'\n';
}
