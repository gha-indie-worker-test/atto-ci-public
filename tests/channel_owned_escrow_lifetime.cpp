// HOST_ONLY: two-slot move-only escrow and fixed FIFO reference.
// Mutex linearization, not a nonparking production actor implementation.
#include <algorithm>
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <mutex>
#include <optional>
#include <thread>
#include <tuple>
#include <utility>
#ifdef NDEBUG
#error Assertions must be enabled
#endif
struct Audit {
    std::array<std::atomic<unsigned>, 8> born{}, dead{}, moved{};
    std::atomic<unsigned> pause_id{0};
    std::atomic<bool> entered{false}, resume{false};
};
struct Payload {
    Audit* audit;
    unsigned id;
    Payload(Audit& a, unsigned i):audit(&a),id(i) { assert(i>0&&i<8);assert(++a.born[i]==1); }
    Payload(const Payload&)=delete;
    Payload& operator=(const Payload&)=delete;
    Payload(Payload&& p) noexcept:audit(std::exchange(p.audit,nullptr)),id(p.id) { assert(audit);++audit->moved[id]; }
    Payload& operator=(Payload&&)=delete;
    ~Payload(){
        if(!audit)return;
        if(audit->pause_id==id){audit->entered=true;while(!audit->resume)std::this_thread::yield();}
        assert(++audit->dead[id]==1);
    }
};
enum class Status { ok, busy, exhausted, stale, invalid, full, closed, empty, eof, some };
class Channel;
struct Ticket { const Channel* channel=nullptr; unsigned slot=0, generation=0; };
class Channel {
    enum Phase { vacant, prepared, pending, rejected, destroying, settled };
    struct Slot { unsigned generation=0, issued=0, active=0;Phase phase=vacant;std::optional<Payload> payload; };
    std::mutex mu;
    std::array<Slot,2> slots;
    std::array<std::optional<Payload>,2> queue;
    unsigned head=0,count=0;
    bool closed=false;
    Slot* lookup(Ticket t){
        if(t.channel!=this||t.slot>=slots.size())return nullptr;
        auto& s=slots[t.slot];return s.generation==t.generation&&s.phase!=vacant?&s:nullptr;
    }
public:
    ~Channel(){for(auto& s:slots)assert(s.phase==vacant);assert(count==0);}
    std::pair<Status,Ticket> prepare(unsigned slot,Payload& p){
        std::lock_guard l(mu);assert(p.audit);
        if(slot>=slots.size())return {Status::invalid,{}};
        auto& s=slots[slot];
        if(s.phase!=vacant)return {Status::busy,{}};
        if(s.generation==3)return {Status::exhausted,{}};
        assert(!s.payload);s.payload.emplace(std::move(p));++s.generation;s.phase=prepared;s.issued=s.active=0;
        return {Status::ok,{this,slot,s.generation}};
    }
    Status reg(Ticket t){std::lock_guard l(mu);auto s=lookup(t);if(!s)return Status::stale;
        if(s->phase!=prepared)return Status::invalid;
        s->phase=closed?rejected:pending;return closed?Status::closed:Status::ok;}
    Status begin(Ticket t,unsigned bit){std::lock_guard l(mu);auto s=lookup(t);if(!s)return Status::stale;
        if(bit>=2||s->phase!=pending||(s->issued&(1u<<bit)))return Status::invalid;
        s->issued|=1u<<bit;s->active|=1u<<bit;return Status::ok;}
    Status finish(Ticket t,unsigned bit){std::lock_guard l(mu);auto s=lookup(t);if(!s)return Status::stale;
        if(bit>=2)return Status::invalid;
        if(!(s->active&(1u<<bit)))return Status::stale;
        s->active&=~(1u<<bit);if(s->phase!=pending)return Status::stale;
        if(count==queue.size())return Status::full;
        auto& dest=queue[(head+count)%queue.size()];assert(!dest&&s->payload);
        dest.emplace(std::move(*s->payload));s->payload.reset();++count;s->phase=settled;return Status::ok;}
    Status cancel(Ticket t){std::lock_guard l(mu);auto s=lookup(t);if(!s)return Status::stale;
        if(s->phase!=pending)return Status::invalid;
        s->phase=rejected;return Status::ok;}
    void close(){std::lock_guard l(mu);closed=true;for(auto& s:slots)if(s.phase==pending)s.phase=rejected;}
    Status read(std::optional<Payload>& out){std::lock_guard l(mu);assert(!out);
        if(!count)return closed?Status::eof:Status::empty;
        auto& src=queue[head];assert(src);out.emplace(std::move(*src));src.reset();head=(head+1)%queue.size();--count;return Status::some;}
    Status recover(Ticket t,std::optional<Payload>& out){std::lock_guard l(mu);assert(!out);auto s=lookup(t);if(!s)return Status::stale;
        if(s->phase!=rejected)return Status::invalid;
        assert(s->payload);out.emplace(std::move(*s->payload));s->payload.reset();s->phase=settled;return Status::ok;}
    Status dispose(Ticket t){
        std::optional<Payload> local;
        {std::lock_guard l(mu);auto s=lookup(t);if(!s)return Status::stale;
         if(s->phase!=rejected)return Status::invalid;
         s->phase=destroying;assert(s->payload);local.emplace(std::move(*s->payload));s->payload.reset();}
        local.reset(); // Actual destructor outside the lock; phase still destroying.
        {std::lock_guard l(mu);auto s=lookup(t);assert(s&&s->phase==destroying);s->phase=settled;}
        return Status::ok;
    }
    Status retire(Ticket t){std::lock_guard l(mu);auto s=lookup(t);if(!s)return Status::stale;
        if(s->phase!=settled||s->active)return Status::busy;
        assert(!s->payload);s->phase=vacant;s->issued=0;return Status::ok;}
};
Ticket prepare(Channel& c,Audit& a,unsigned slot,unsigned id){Payload p(a,id);auto [s,t]=c.prepare(slot,p);assert(s==Status::ok&&!p.audit);return t;}
void complete(Audit& a,unsigned n){for(unsigned id=1;id<=n;id++){assert(a.born[id]==1&&a.dead[id]==1&&a.moved[id]>0);}}
void deterministic(){
    {Audit a;Channel c;auto x=prepare(c,a,0,1),y=prepare(c,a,1,2);
     for(auto t:{x,y}){assert(c.reg(t)==Status::ok);assert(c.begin(t,0)==Status::ok);}
     assert(c.begin(x,1)==Status::ok);assert(c.finish(x,0)==Status::ok);assert(c.retire(x)==Status::busy);
     assert(c.finish(x,1)==Status::stale);assert(c.retire(x)==Status::ok);
     auto z=prepare(c,a,0,3);assert(c.reg(z)==Status::ok);assert(c.begin(z,0)==Status::ok);
     assert(c.finish(x,0)==Status::stale);assert(c.finish(y,0)==Status::ok);assert(c.finish(z,0)==Status::full);
     assert(c.begin(z,0)==Status::invalid);assert(c.retire(y)==Status::ok);assert(a.dead[1]==0&&a.dead[2]==0&&a.dead[3]==0);
     std::optional<Payload> out;assert(c.read(out)==Status::some&&out->id==1);out.reset();
     assert(c.begin(z,1)==Status::ok);assert(c.finish(z,1)==Status::ok);assert(c.retire(z)==Status::ok);
     c.close();assert(c.read(out)==Status::some&&out->id==2);out.reset();assert(c.read(out)==Status::some&&out->id==3);out.reset();assert(c.read(out)==Status::eof);complete(a,3);}
    {Audit a;Channel c;auto t=prepare(c,a,0,1);assert(c.reg(t)==Status::ok);assert(c.begin(t,0)==Status::ok);
     assert(c.cancel(t)==Status::ok);a.pause_id=1;std::thread destroy([&]{assert(c.dispose(t)==Status::ok);});
     while(!a.entered)std::this_thread::yield();
     assert(c.retire(t)==Status::busy);std::optional<Payload> out;assert(c.recover(t,out)==Status::invalid&&!out);
     assert(c.dispose(t)==Status::invalid);assert(c.finish(t,0)==Status::stale);assert(c.retire(t)==Status::busy);
     Payload other(a,2);auto blocked=c.prepare(0,other);assert(blocked.first==Status::busy&&other.audit);assert(a.dead[1]==0);
     a.resume=true;destroy.join();assert(a.dead[1]==1);assert(c.retire(t)==Status::ok);
     auto [s,u]=c.prepare(0,other);assert(s==Status::ok&&!other.audit);assert(c.reg(u)==Status::ok);assert(c.cancel(u)==Status::ok);
     assert(c.recover(u,out)==Status::ok&&out->id==2);assert(c.retire(u)==Status::ok);assert(a.dead[2]==0);out.reset();complete(a,2);}
    {Audit a;Channel c,other;auto x=prepare(c,a,0,1),y=prepare(other,a,0,2);
     assert(c.reg(y)==Status::stale&&other.reg(x)==Status::stale);
     assert(c.reg(x)==Status::ok&&other.reg(y)==Status::ok);
     for(auto [ch,t]:{std::pair{&c,x},std::pair{&other,y}}){assert(ch->cancel(t)==Status::ok);assert(ch->dispose(t)==Status::ok);assert(ch->retire(t)==Status::ok);}
     for(unsigned id=3;id<=4;id++){auto t=prepare(c,a,0,id);assert(c.reg(t)==Status::ok);assert(c.cancel(t)==Status::ok);assert(c.dispose(t)==Status::ok);assert(c.retire(t)==Status::ok);}
     {Payload p(a,5);assert(c.prepare(0,p).first==Status::exhausted&&p.audit);assert(c.prepare(2,p).first==Status::invalid&&p.audit);}
     complete(a,4);assert(a.born[5]==1&&a.dead[5]==1&&a.moved[5]==0);}
}
// Independent sequential history oracle: accept a concurrent observation only
// if one of all 24 orders of the four overlapping calls explains its results
// AND the exact observed FIFO owner sequence, respecting recorded call precedence.
struct Stamp { unsigned begin=0,end=0; };
bool linearizable(Status sx,Status sy,Status ca,const std::array<unsigned,2>& actual,
                  const std::array<Stamp,4>& stamps={}){
    std::array<unsigned,4> order{0,1,2,3};
    do{
        std::array<unsigned,4> position{};for(unsigned i=0;i<4;i++)position[order[i]]=i;
        bool respects=true;for(unsigned i=0;i<4;i++)for(unsigned j=0;j<4;j++)
            if(stamps[i].end&&stamps[j].begin&&stamps[i].end<stamps[j].begin&&position[i]>position[j])respects=false;
        if(!respects)continue;
        std::array<bool,2> pending{true,true};std::array<unsigned,2> fifo{};unsigned count=0;
        std::array<Status,3> result{Status::invalid,Status::invalid,Status::invalid};
        for(unsigned op:order){
            if(op<2){result[op]=pending[op]?Status::ok:Status::stale;
                if(pending[op]){pending[op]=false;fifo[count++]=op+1;}}
            else if(op==2){if(pending[0]){pending[0]=false;result[2]=Status::ok;}}
            else pending={false,false};
        }
        if(result==std::array{sx,sy,ca}&&fifo==actual)return true;
    }while(std::next_permutation(order.begin(),order.end()));
    return false;
}
void races(){
    for(unsigned i=0;i<200;i++){
        Audit a;Channel c;auto x=prepare(c,a,0,1),y=prepare(c,a,1,2);
        for(auto t:{x,y}){assert(c.reg(t)==Status::ok);assert(c.begin(t,0)==Status::ok);}
        std::atomic<bool> go{false};Status sx=Status::invalid,sy=Status::invalid,ca=Status::invalid;
        auto wait=[&]{while(!go)std::this_thread::yield();};
        std::atomic<unsigned> seq{0};std::array<Stamp,4> stamps{};
        auto call=[&](unsigned i,auto operation){wait();stamps[i].begin=++seq;operation();stamps[i].end=++seq;};
        std::thread one([&]{call(0,[&]{sx=c.finish(x,0);});});std::thread two([&]{call(1,[&]{sy=c.finish(y,0);});});
        std::thread cancel([&]{call(2,[&]{ca=c.cancel(x);});});std::thread close([&]{call(3,[&]{c.close();});});
        go=true;one.join();two.join();cancel.join();close.join();
        if(sx==Status::ok)assert(ca==Status::invalid);else assert(sx==Status::stale);
        assert(sy==Status::ok||sy==Status::stale);
        std::optional<Payload> out;
        unsigned mask=0;
        for(auto [t,s,id]:{std::tuple{x,sx,1u},std::tuple{y,sy,2u}}){
            if(s==Status::stale){assert(c.recover(t,out)==Status::ok&&out->id==id);out.reset();}
            else mask|=1u<<id;
            assert(c.retire(t)==Status::ok);
        }
        std::array<unsigned,2> observed{};unsigned count=0;
        while(c.read(out)==Status::some){assert(mask&(1u<<out->id));mask&=~(1u<<out->id);assert(count<observed.size());observed[count++]=out->id;out.reset();}
        assert(linearizable(sx,sy,ca,observed,stamps));
        assert(mask==0);assert(c.read(out)==Status::eof);complete(a,2);
    }
}
int main(){assert(linearizable(Status::ok,Status::ok,Status::invalid,{1,2}));assert(!linearizable(Status::ok,Status::ok,Status::ok,{1,2}));assert(!linearizable(Status::ok,Status::stale,Status::invalid,{2,0}));assert(!linearizable(Status::stale,Status::stale,Status::invalid,{1,0}));assert(!linearizable(Status::ok,Status::ok,Status::invalid,{1,2},{{{3,4},{1,2},{5,6},{7,8}}}));deterministic();races();std::puts("OWNED_ESCROW_LIFETIME_PASS deterministic=3 four_thread_trials=200 HOST_ONLY");}
