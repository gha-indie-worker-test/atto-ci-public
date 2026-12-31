#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <limits>
#include <new>
#include <type_traits>
#include <utility>

// Trusted single-owner reference. Explicit settlement; no guest authority.
static std::size_t allocations=0;
void* operator new(std::size_t n){++allocations;if(auto p=std::malloc(n?n:1))return p;throw std::bad_alloc();}
void* operator new[](std::size_t n){return ::operator new(n);}
void operator delete(void* p) noexcept{std::free(p);}
void operator delete[](void* p) noexcept{std::free(p);}
void operator delete(void* p,std::size_t) noexcept{std::free(p);}
void operator delete[](void* p,std::size_t) noexcept{std::free(p);}
static void check(bool x){if(!x)std::abort();}
static std::uint64_t take_id(std::atomic<std::uint64_t>& next) noexcept{
    auto n=next.load(std::memory_order_relaxed);
    while(n&&n!=std::numeric_limits<std::uint64_t>::max()){
        if(next.compare_exchange_weak(n,n+1,std::memory_order_relaxed))return n;
    }
    return 0;
}
static std::atomic<std::uint64_t> next_pool{1};

template<std::uint64_t EpochMax=std::numeric_limits<std::uint64_t>::max()>
class Pool final{
    static_assert(EpochMax>0);
    static constexpr unsigned slots=2,extent=8,recipients=3;
    struct Slot{std::array<std::byte,extent> data{};std::uint64_t epoch=0;unsigned size=0,ready=0,active=0;};
    const std::uint64_t id_=take_id(next_pool);
    std::array<Slot,slots> storage_{};
    bool closed_=false;
    static void retire(Slot& s) noexcept{if(!(s.ready|s.active)){s.data.fill(std::byte{0});s.size=0;}}
public:
    class Ticket final{
        friend class Pool;
        std::uint64_t pool_=0,epoch_=0;unsigned slot_=0;
    public:
        Ticket()=default;
    };
    class Lease final{
        friend class Pool;
        Ticket ticket_{};unsigned recipient_=0;
    public:
        Lease()=default;
        Lease(const Lease&)=delete;
        Lease& operator=(const Lease&)=delete;
        Lease(Lease&& other) noexcept:ticket_(std::exchange(other.ticket_,Ticket{})),recipient_(other.recipient_){}
        Lease& operator=(Lease&&)=delete;
        bool active() const noexcept{return ticket_.pool_!=0;}
        // Explicit settlement is mandatory; abandonment fails fast, not silently leaking credit.
        ~Lease(){if(active())std::abort();}
    };
    Pool()=default;
    Pool(const Pool&)=delete;
    Pool& operator=(const Pool&)=delete;
    ~Pool(){close();for(const auto& s:storage_)if(s.active)std::abort();}
    bool publish(const std::byte* data,unsigned n,unsigned mask,Ticket& out) noexcept{
        out={};if(!id_||closed_||!data||!n||n>extent||!mask||mask>=(1u<<recipients))return false;
        for(unsigned i=0;i<slots;++i){auto& s=storage_[i];if(s.ready||s.active||s.epoch==EpochMax)continue;
            ++s.epoch;s.size=n;s.ready=mask;std::memcpy(s.data.data(),data,n);
            out.pool_=id_;out.slot_=i;out.epoch_=s.epoch;return true;}
        return false;
    }
    bool claim(const Ticket& t,unsigned r,Lease& out) noexcept{
        if(out.active()||closed_||r>=recipients)return false;
        auto* s=lookup(t);if(!s||!(s->ready&(1u<<r)))return false;
        s->ready&=~(1u<<r);s->active|=1u<<r;out.ticket_=t;out.recipient_=r;return true;
    }
    bool read(const Lease& l,unsigned offset,std::byte& out) noexcept{
        auto* s=lookup(l.ticket_);if(!s||!(s->active&(1u<<l.recipient_))||offset>=s->size)return false;
        out=s->data[offset];return true;
    }
    bool finish(Lease& l) noexcept{
        auto* s=lookup(l.ticket_);if(!s||!(s->active&(1u<<l.recipient_)))return false;
        s->active&=~(1u<<l.recipient_);l.ticket_={};retire(*s);return true;
    }
    void close() noexcept{closed_=true;for(auto& s:storage_){s.ready=0;retire(s);}}
    unsigned live_bytes() const noexcept{unsigned n=0;for(const auto& s:storage_)n+=s.size;return n;}
private:
    Slot* lookup(const Ticket& t) noexcept{
        if(!id_||t.pool_!=id_||t.slot_>=slots||!t.epoch_)return nullptr;
        auto& s=storage_[t.slot_];return s.epoch==t.epoch_&&s.size?&s:nullptr;
    }
};
int main(){
    using P=Pool<2>;using L=P::Lease;using T=P::Ticket;
    static_assert(!std::is_copy_constructible_v<L>&&std::is_move_constructible_v<L>);
    static_assert(!std::is_move_assignable_v<L>);
    const std::array<std::byte,8> data{std::byte{1},std::byte{2},std::byte{3}};
    const auto before=allocations;
    for(unsigned round=0;round<4096;++round){
        P p,foreign;T a,b,c,f;L x,y,z;
        check(p.publish(data.data(),3,7,a)&&p.publish(data.data(),8,1,b));
        check(foreign.publish(data.data(),1,1,f));
        check(!p.publish(data.data(),1,1,c)&&p.live_bytes()==11);
        check(!p.claim(f,0,x)&&p.claim(a,0,x)&&!p.claim(a,1,x));
        check(!foreign.finish(x)&&x.active()&&p.claim(a,1,y));
        L moved(std::move(x));std::byte value=std::byte{99};
        check(!x.active()&&!p.read(x,0,value)&&value==std::byte{99});
        check(p.read(moved,2,value)&&value==std::byte{3}&&!p.read(moved,3,value));
        check(p.finish(moved)&&!p.finish(moved)&&p.live_bytes()==11);
        check(p.claim(a,2,z)&&p.finish(z)&&p.finish(y)&&p.live_bytes()==8);
        check(p.publish(data.data(),2,1,c)&&!p.claim(a,0,x)&&p.claim(c,0,x));
        check(p.finish(x)&&!p.publish(data.data(),1,1,c)); // slot 0 exhausted, slot 1 occupied
        check(p.claim(b,0,x)&&p.finish(x)&&p.publish(data.data(),3,3,c));
        check(p.claim(c,0,x));p.close();p.close();
        check(p.live_bytes()==3&&!p.claim(c,1,y)&&p.read(x,1,value)&&value==std::byte{2});
        check(p.finish(x)&&p.live_bytes()==0&&!p.publish(data.data(),1,1,b));
        alignas(P) std::byte space[sizeof(P)];T old,fresh;
        auto* first=new(space) P;check(first->publish(data.data(),1,1,old));first->~P();
        auto* second=new(space) P;check(second->publish(data.data(),1,1,fresh));
        check(!second->claim(old,0,x)&&second->claim(fresh,0,x)&&second->finish(x));second->~P();
    }
    std::atomic<std::uint64_t> edge{std::numeric_limits<std::uint64_t>::max()-1};
    check(take_id(edge)==std::numeric_limits<std::uint64_t>::max()-1&&take_id(edge)==0&&take_id(edge)==0);
    check(allocations==before);
    std::cout<<"POOL_V2_PASS cycles=4096 address_reuse=4096 ordinary_new_calls=0\n";
}
